"""Outcome model: arrival-moment geometry -> P(complete), P(interception), E[yards | complete].

The same `arrival_features` is applied to REAL arrival positions (training/eval) and to
SIMULATED ones (what-ifs), so a coach's edit flows through to completion prob and EPA.
Exported to ONNX (`outcome.onnx`) for the browser.

uv run python -m ghostsnap.models.outcome
"""

from __future__ import annotations

import json

import numpy as np
import polars as pl
import torch
import torch.nn as nn

from ghostsnap.config import ARTIFACTS, FIELD_Y, PARQUET, TEST_WEEKS, TRAIN_WEEKS, VAL_WEEKS
from ghostsnap.data.build import load_weeks

ROLE_TARGET, ROLE_COVER = 2, 1  # ROLE_IDX values from tensorize
FEATURES = ["rec_ball", "def_ball_min", "def_rec_min", "def_ball_2nd", "n_def_2yd", "n_def_5yd",
            "air_time", "depth", "sideline", "rec_speed", "def_close_min", "rec_ball_dy"]


def arrival_features(final: np.ndarray, prev: np.ndarray, cats: np.ndarray, mask: np.ndarray,
                     ball: np.ndarray, los: np.ndarray, nfo: np.ndarray) -> np.ndarray:
    """final/prev: [B,N,2] positions at the last and second-to-last ball-in-air frame.
    Returns [B, len(FEATURES)]."""
    B = final.shape[0]
    role = cats[..., 1]
    is_rec = (role == ROLE_TARGET) & mask
    is_def = (cats[..., 0] == 2) & mask
    rec_i = np.where(is_rec.any(1), is_rec.argmax(1), 0)
    ar = np.arange(B)
    rec = final[ar, rec_i]
    rec_prev = prev[ar, rec_i]
    d_def_ball = np.linalg.norm(final - ball[:, None], axis=-1)
    d_def_ball = np.where(is_def, d_def_ball, 99.0)
    srt = np.sort(d_def_ball, 1)
    d_def_rec = np.where(is_def, np.linalg.norm(final - rec[:, None], axis=-1), 99.0)
    v_def = (final - prev) * 10.0
    to_ball = ball[:, None] - final
    close = (v_def * to_ball).sum(-1) / np.maximum(np.linalg.norm(to_ball, axis=-1), 0.3)
    close = np.where(is_def, close, -99.0)
    nearest = np.argmin(d_def_ball, 1)
    f = np.stack([
        np.linalg.norm(rec - ball, axis=-1),
        np.minimum(srt[:, 0], 30), np.minimum(d_def_rec.min(1), 30), np.minimum(srt[:, 1], 30),
        (d_def_ball < 2).sum(1), (d_def_ball < 5).sum(1),
        nfo / 10.0, ball[:, 0] - los, np.minimum(ball[:, 1], FIELD_Y - ball[:, 1]),
        np.linalg.norm(rec - rec_prev, axis=-1) * 10.0,
        close[ar, nearest],
        np.abs(rec[:, 1] - ball[:, 1]),
    ], -1).astype(np.float32)
    return f


def actual_arrival(d: dict[str, np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
    """Real positions at the last and second-to-last output frame."""
    B, N = d["last_pos"].shape[:2]
    last = np.clip(d["nfo"] - 1, 0, d["target"].shape[2] - 1)
    prev = np.clip(d["nfo"] - 2, 0, d["target"].shape[2] - 1)
    ar = np.arange(B)
    fin = d["last_pos"] + d["target"][ar, :, last]
    prv = d["last_pos"] + d["target"][ar, :, prev]
    # players without output rows (not predicted) stay at their last pre-throw spot
    has = d["tmask"].any(-1)[..., None]
    fin = np.where(has, fin, d["last_pos"])
    prv = np.where(has, prv, d["last_pos"])
    return fin, prv


def load_labels() -> pl.DataFrame:
    hits = sorted(PARQUET.rglob("*supplement*.parquet"))
    if not hits:
        raise FileNotFoundError("supplementary parquet not found under data/parquet")
    s = pl.read_parquet(hits[0])
    ycol = next((c for c in ("yards_gained", "play_result", "yardage") if c in s.columns), None)
    cols = ["game_id", "play_id", "pass_result"] + ([ycol] if ycol else [])
    s = s.select(cols)
    if ycol:
        s = s.rename({ycol: "yards"})
    else:
        s = s.with_columns(pl.lit(None, pl.Float64).alias("yards"))
    return s


class OutcomeNet(nn.Module):
    def __init__(self, n_in: int = len(FEATURES), h: int = 64):
        super().__init__()
        self.register_buffer("mu", torch.zeros(n_in))
        self.register_buffer("sd", torch.ones(n_in))
        self.register_buffer("temp", torch.ones(1))
        self.net = nn.Sequential(nn.Linear(n_in, h), nn.GELU(), nn.Linear(h, h), nn.GELU(), nn.Linear(h, 3))

    def forward(self, f):
        z = self.net((f - self.mu) / self.sd)
        p_c = torch.sigmoid(z[:, 0] / self.temp)
        p_int = torch.sigmoid(z[:, 1] / self.temp) * (1 - p_c)
        yards = torch.nn.functional.softplus(z[:, 2]) + 0.0
        return torch.stack([p_c, p_int, yards], -1)


def dataset(weeks: list[int], labels: pl.DataFrame):
    d = load_weeks(weeks)
    fin, prv = actual_arrival(d)
    f = arrival_features(fin, prv, d["cats"], d["agent_mask"], d["ball_land"], d["los_x"], d["nfo"])
    keys = pl.DataFrame({"game_id": d["game_id"], "play_id": d["play_id"], "i": np.arange(len(f))})
    j = keys.join(labels, on=["game_id", "play_id"], how="inner").filter(
        pl.col("pass_result").is_in(["C", "I", "IN"])).sort("i")
    idx = j["i"].to_numpy()
    y_c = (j["pass_result"] == "C").to_numpy().astype(np.float32)
    y_i = (j["pass_result"] == "IN").to_numpy().astype(np.float32)
    yards = j["yards"].fill_null(np.nan).to_numpy().astype(np.float32)
    return f[idx], y_c, y_i, yards


def reliability(p: np.ndarray, y: np.ndarray, bins: int = 10) -> list[dict]:
    edges = np.linspace(0, 1, bins + 1)
    out = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (p >= lo) & (p < hi if hi < 1 else p <= hi)
        if m.sum():
            out.append({"lo": float(lo), "hi": float(hi), "n": int(m.sum()),
                        "pred": float(p[m].mean()), "obs": float(y[m].mean())})
    return out


def brier(p, y):
    return float(np.mean((p - y) ** 2))


def logloss(p, y):
    p = np.clip(p, 1e-5, 1 - 1e-5)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def train(epochs: int = 300) -> dict:
    labels = load_labels()
    Xtr, yc, yi, yd = dataset(TRAIN_WEEKS, labels)
    Xva, vc, vi, vd = dataset(VAL_WEEKS, labels)
    Xte, tc, ti, td = dataset(TEST_WEEKS, labels)
    torch.manual_seed(0)
    m = OutcomeNet()
    m.mu.copy_(torch.from_numpy(Xtr.mean(0)))
    m.sd.copy_(torch.from_numpy(Xtr.std(0) + 1e-3))
    opt = torch.optim.AdamW(m.parameters(), 3e-3, weight_decay=1e-3)
    X, C, I, D = map(torch.from_numpy, (Xtr, yc, yi, yd))
    bce = nn.BCELoss()
    best, best_state = 1e9, None
    for ep in range(epochs):
        out = m(X)
        loss = bce(out[:, 0].clamp(1e-5, 1 - 1e-5), C) + bce(
            (out[:, 1] / (1 - out[:, 0]).clamp(min=1e-3)).clamp(1e-5, 1 - 1e-5), I)
        comp = (C == 1) & torch.isfinite(D)
        if comp.any():
            loss = loss + 0.01 * ((out[comp, 2] - D[comp]) ** 2).mean()
        opt.zero_grad()
        loss.backward()
        opt.step()
        with torch.no_grad():
            pv = m(torch.from_numpy(Xva))[:, 0].numpy()
        ll = logloss(pv, vc)
        if ll < best:
            best, best_state = ll, {k: v.clone() for k, v in m.state_dict().items()}
    m.load_state_dict(best_state)
    # temperature calibration on validation weeks
    with torch.no_grad():
        Xv = torch.from_numpy(Xva)
        best_t, best_ll = 1.0, 1e9
        for t in np.linspace(0.5, 2.5, 41):
            m.temp.fill_(float(t))
            ll = logloss(m(Xv)[:, 0].numpy(), vc)
            if ll < best_ll:
                best_t, best_ll = float(t), ll
        m.temp.fill_(best_t)
        pt = m(torch.from_numpy(Xte)).numpy()
    # baseline: logistic on receiver separation only (fit on train)
    from sklearn.linear_model import LogisticRegression
    base = LogisticRegression().fit(Xtr[:, [2]], yc)
    pb = base.predict_proba(Xte[:, [2]])[:, 1]
    rep = {
        "n_train": len(Xtr), "n_val": len(Xva), "n_test": len(Xte), "temperature": best_t,
        "test_completion": {"brier": brier(pt[:, 0], tc), "logloss": logloss(pt[:, 0], tc),
                            "base_rate": float(tc.mean()),
                            "brier_separation_baseline": brier(pb, tc),
                            "brier_constant_baseline": brier(np.full_like(tc, yc.mean()), tc),
                            "reliability": reliability(pt[:, 0], tc)},
        "test_interception": {"brier": brier(pt[:, 1], ti), "base_rate": float(ti.mean())},
        "features": FEATURES,
    }
    torch.save(m.state_dict(), ARTIFACTS / "outcome.pt")
    onnx_dir = ARTIFACTS / "onnx"
    onnx_dir.mkdir(parents=True, exist_ok=True)
    torch.onnx.export(m, (torch.from_numpy(Xte[:4]),), onnx_dir / "outcome.onnx", input_names=["f"],
                      output_names=["out"], dynamic_axes={"f": {0: "B"}, "out": {0: "B"}},
                      opset_version=17, dynamo=False)
    (ARTIFACTS / "outcome_report.json").write_text(json.dumps(rep, indent=1))
    return rep


if __name__ == "__main__":
    r = train()
    print(json.dumps({k: v for k, v in r["test_completion"].items() if k != "reliability"}, indent=1))
