"""Train GhostNet.

uv run python -m ghostsnap.train --name main                     # train w1-14, val w15-16
uv run python -m ghostsnap.train --name full --train-weeks 1-18 --val-weeks 17-18   # final/Kaggle
uv run python -m ghostsnap.train --name oof_a --train-weeks 7-18 --val-weeks 1-6    # out-of-fold ghosts
"""

from __future__ import annotations

import argparse
import json
import math
import time

import numpy as np
import torch

from ghostsnap.config import ARTIFACTS, FIELD_Y, TRAIN_WEEKS, VAL_WEEKS
from ghostsnap.data.build import load_weeks
from ghostsnap.models.scene import GhostNet, det_loss, official_rmse

IN_KEYS = ["hist", "static", "cats", "glob", "agent_mask", "last_vel"]


def device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def to_torch(d: dict[str, np.ndarray], idx: np.ndarray, dev) -> dict[str, torch.Tensor]:
    out = {}
    for k in IN_KEYS + ["target", "tmask"]:
        a = d[k][idx]
        t = torch.from_numpy(a)
        if t.dtype == torch.float64:
            t = t.float()
        out[k] = t.to(dev)
    return out


def mirror(b: dict[str, torch.Tensor]) -> dict[str, torch.Tensor]:
    """Reflect across the field's long axis (y -> 53.3 - y). See docs/method.md."""
    b = dict(b)
    h = b["hist"].clone()
    for i in (1, 3, 6, 8):  # y_rel, vy, cos_o, cos_dir
        h[..., i] = -h[..., i]
    b["hist"] = h
    s = b["static"].clone()
    s[..., 3] = 1 - s[..., 3]
    b["static"] = s
    g = b["glob"].clone()
    g[..., 1] = 1 - g[..., 1]
    b["glob"] = g
    lv = b["last_vel"].clone()
    lv[..., 1] = -lv[..., 1]
    b["last_vel"] = lv
    t = b["target"].clone()
    t[..., 1] = -t[..., 1]
    b["target"] = t
    return b


def parse_weeks(s: str | None, default: list[int]) -> list[int]:
    if not s:
        return default
    out: list[int] = []
    for part in s.split(","):
        lo, _, hi = part.partition("-")
        out += list(range(int(lo), int(hi or lo) + 1))
    return out


@torch.no_grad()
def evaluate(model, d, dev, bs=256, tta=True):
    model.eval()
    n = len(d["hist"])
    se, cnt = 0.0, 0.0
    for i in range(0, n, bs):
        b = to_torch(d, np.arange(i, min(i + bs, n)), dev)
        pred, _, _ = model(*[b[k] for k in IN_KEYS])
        if tta:
            bm = mirror(b)
            pm, _, _ = model(*[bm[k] for k in IN_KEYS])
            pm[..., 1] = -pm[..., 1]
            pred = (pred + pm) / 2
        m = b["tmask"].float()
        se += float((((pred - b["target"]) ** 2).sum(-1) * m).sum())
        cnt += float(m.sum())
    model.train()
    return math.sqrt(se / (2 * cnt))


def cv_baseline(d) -> float:
    t = np.arange(1, d["target"].shape[2] + 1) / 10.0
    pred = d["last_vel"][:, :, None, :] * t[None, None, :, None]
    m = d["tmask"]
    se = (((pred - d["target"]) ** 2).sum(-1) * m).sum()
    return float(np.sqrt(se / (2 * m.sum())))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="main")
    ap.add_argument("--train-weeks")
    ap.add_argument("--val-weeks")
    ap.add_argument("--epochs", type=int, default=60)
    ap.add_argument("--bs", type=int, default=64)
    ap.add_argument("--lr", type=float, default=4e-4)
    ap.add_argument("--d", type=int, default=192)
    ap.add_argument("--layers", type=int, default=5)
    ap.add_argument("--flow-weight", type=float, default=0.3)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--max-minutes", type=float, default=1e9)
    a = ap.parse_args()

    torch.manual_seed(a.seed)
    np.random.seed(a.seed)
    dev = device()
    tr = load_weeks(parse_weeks(a.train_weeks, TRAIN_WEEKS))
    va = load_weeks(parse_weeks(a.val_weeks, VAL_WEEKS))
    print(f"device={dev} train={len(tr['hist'])} val={len(va['hist'])} "
          f"cv_baseline_val={cv_baseline(va):.4f}", flush=True)

    model = GhostNet(d=a.d, layers=a.layers).to(dev)
    print(f"params={sum(p.numel() for p in model.parameters()) / 1e6:.2f}M", flush=True)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=0.02)
    steps_per_epoch = math.ceil(len(tr["hist"]) / a.bs)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, total_steps=a.epochs * steps_per_epoch,
                                                pct_start=0.05)
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    best, hist_log, t0 = 1e9, [], time.time()
    for ep in range(a.epochs):
        perm = np.random.permutation(len(tr["hist"]))
        tot, nb = 0.0, 0
        for i in range(0, len(perm), a.bs):
            b = to_torch(tr, perm[i:i + a.bs], dev)
            if np.random.rand() < 0.5:
                b = mirror(b)
            pred, tokens, pf = model(*[b[k] for k in IN_KEYS])
            loss = det_loss(pred, b["target"], b["tmask"].float())
            if a.flow_weight > 0:
                loss = loss + a.flow_weight * model.flow_loss(
                    tokens, pf, b["agent_mask"], pred, b["target"], b["tmask"].float())
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            tot += loss.item()
            nb += 1
        val = evaluate(model, va, dev)
        hist_log.append({"epoch": ep, "loss": tot / nb, "val_rmse": val})
        print(f"ep {ep:3d} loss {tot / nb:.4f} val_rmse {val:.4f} ({(time.time() - t0) / 60:.1f}m)", flush=True)
        if val < best:
            best = val
            torch.save({"state": model.state_dict(), "cfg": {"d": a.d, "layers": a.layers},
                        "val_rmse": val, "args": vars(a)}, ARTIFACTS / f"ghostnet_{a.name}.pt")
        if (time.time() - t0) / 60 > a.max_minutes:
            break
    (ARTIFACTS / f"train_{a.name}.json").write_text(json.dumps(
        {"best_val_rmse": best, "cv_baseline_val": cv_baseline(va), "log": hist_log,
         "args": vars(a)}, indent=1))
    print(f"best val rmse {best:.4f}")


_ = (FIELD_Y, official_rmse)

if __name__ == "__main__":
    main()
