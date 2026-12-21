"""Frozen held-out evaluation -> artifacts/report.json (consumed by the Evidence page).

uv run python -m ghostsnap.eval.report --name main
Splits: model trained on TRAIN_WEEKS, conformal calibrated on VAL_WEEKS, everything
reported on TEST_WEEKS (never used for any modelling choice).
"""

from __future__ import annotations

import argparse
import json
import math

import numpy as np
import torch

from ghostsnap.config import ARTIFACTS, FIELD_X, FIELD_Y, TEST_WEEKS, VAL_WEEKS
from ghostsnap.data.build import load_weeks
from ghostsnap.data.featurize import ROLE_TARGET, featurize, to_torch
from ghostsnap.edit import apply_edit
from ghostsnap.eval.predict import load, predict_mean, predict_samples
from ghostsnap.models.outcome import FEATURES, OutcomeNet, arrival_features

LEVELS = (0.5, 0.8, 0.9)
H_BUCKETS = [(1, 5), (6, 10), (11, 15), (16, 25), (26, 64)]


def targets(d):
    f = featurize(to_torch(d, np.arange(len(d["seq_in"])), torch.device("cpu")))
    return f["target"].numpy(), f["tmask"].numpy(), f["last_vel"].numpy(), f["last_pos"].numpy()


def rmse(pred, tgt, m):
    return float(np.sqrt((((pred - tgt) ** 2).sum(-1) * m).sum() / (2 * m.sum())))


def kinematic_baseline(d, last_pos, last_vel, T):
    """Receiver runs straight at the ball landing spot to arrive on time; others constant velocity."""
    t = np.arange(1, T + 1) / 10.0
    pred = last_vel[:, :, None, :] * t[None, None, :, None]
    rec = (d["cats"][..., 1] == ROLE_TARGET) & d["agent_mask"]
    for b, i in zip(*np.nonzero(rec)):
        nfo = max(int(d["nfo"][b]), 1)
        to_ball = d["ball_land"][b] - last_pos[b, i]
        frac = np.clip(np.arange(1, T + 1) / nfo, 0, 1)
        pred[b, i] = to_ball[None] * frac[:, None]
    return pred


def conformal(scores_val, h_val, scores_test, h_test):
    """Adaptive split conformal on r/sigma per horizon bucket."""
    out = {}
    for lo, hi in H_BUCKETS:
        sv = scores_val[(h_val >= lo) & (h_val <= hi)]
        st = scores_test[(h_test >= lo) & (h_test <= hi)]
        if len(sv) < 50 or len(st) == 0:
            continue
        row = {"n_cal": len(sv), "n_test": len(st)}
        for a in LEVELS:
            q = float(np.quantile(sv, min(1.0, math.ceil((len(sv) + 1) * a) / len(sv))))
            row[f"q{int(a * 100)}"] = q
            row[f"coverage{int(a * 100)}"] = float((st <= q).mean())
        out[f"{lo}-{hi}"] = row
    return out


def residual_scores(mean, logvar, tgt, m):
    r = np.linalg.norm(mean - tgt, axis=-1)
    sig = np.exp(0.5 * logvar[..., 0])
    T = mean.shape[2]
    h = np.broadcast_to(np.arange(1, T + 1), r.shape)
    return (r / sig)[m], h[m], r[m]


def load_outcome():
    m = OutcomeNet()
    m.load_state_dict(torch.load(ARTIFACTS / "outcome.pt", map_location="cpu"))
    return m.eval()


def arrival_from_pred(d, last_pos, disp, tm_any):
    """Positions at arrival from predicted displacements (predicted players); others static."""
    B = len(disp)
    ar = np.arange(B)
    T = disp.shape[2]
    li = np.clip(d["nfo"] - 1, 0, T - 1)
    pi = np.clip(d["nfo"] - 2, 0, T - 1)
    fin = last_pos + disp[ar, :, li]
    prv = last_pos + disp[ar, :, pi]
    keep = tm_any[..., None]
    return np.where(keep, fin, last_pos), np.where(keep, prv, last_pos)


@torch.no_grad()
def nearest_defender_edit(model, outcome, d, b, F, j, delta=2.0):
    """Move the modelled defender nearest the catch point `delta` yd toward (+) / away (-) from it
    at the throw. Returns {variant: (p_complete, his arrival distance to the catch point)}, row i."""
    from ghostsnap.data.featurize import MODEL_KEYS
    dev = next(model.parameters()).device
    defs = np.nonzero((F["cats"][j, :, 0] == 2) & d["pred_mask"][b] & F["agent_mask"][j])[0]
    if len(defs) == 0:
        return None, None
    bl = d["ball_land"][b]
    dist = np.linalg.norm(F["last_pos"][j, defs] - bl, axis=-1)
    i = int(defs[np.argmin(dist)])
    u = (bl - F["last_pos"][j, i]) / max(np.linalg.norm(bl - F["last_pos"][j, i]), 1e-3)
    step = min(delta, float(dist.min()))  # never past the catch point
    one = {k: F[k][j] for k in ("hist", "static", "cats", "glob", "agent_mask", "last_vel", "last_pos")}
    variants = {"base": one, "closer": apply_edit(one, i, *(u * step)), "farther": apply_edit(one, i, *(-u * delta))}
    outs = {}
    with torch.no_grad():
        for name, v in variants.items():
            x = [torch.from_numpy(np.ascontiguousarray(v[k][None])).to(dev) for k in MODEL_KEYS]
            mean, _, _, _ = model(*x)
            disp = mean.cpu().numpy()
            sub = {"nfo": d["nfo"][b:b + 1], "cats": v["cats"][None], "agent_mask": v["agent_mask"][None],
                   "ball_land": d["ball_land"][b:b + 1], "los_x": d["los_x"][b:b + 1]}
            fin, prv = arrival_from_pred(sub, v["last_pos"][None], disp, d["pred_mask"][b:b + 1])
            feats = arrival_features(fin, prv, sub["cats"], sub["agent_mask"], sub["ball_land"],
                                     sub["los_x"], sub["nfo"])
            p = outcome(torch.from_numpy(feats))[0, 0].item()
            outs[name] = (p, float(np.linalg.norm(fin[0, i] - bl)))
    return outs, i


def counterfactual_checks(model, outcome, d, n_plays=600, delta=2.0):
    """Move the modelled defender nearest the catch point `delta` yards toward / away from it at
    the throw. Expect: his arrival separation shrinks/grows and completion prob falls/rises."""
    rng = np.random.default_rng(0)
    idx = rng.choice(len(d["seq_in"]), min(n_plays, len(d["seq_in"])), replace=False)
    f = featurize(to_torch(d, idx, torch.device("cpu")))
    F = {k: v.numpy() for k, v in f.items()}
    res = {"closer": [], "farther": []}
    for j, b in enumerate(idx):
        outs, _ = nearest_defender_edit(model, outcome, d, b, F, j, delta)
        if outs is None:
            continue
        for name in ("closer", "farther"):
            res[name].append((outs[name][0] - outs["base"][0], outs[name][1] - outs["base"][1]))
    summ = {}
    for name, rows in res.items():
        a = np.array(rows)
        summ[name] = {"n": len(a), "mean_delta_p_complete": float(a[:, 0].mean()),
                      "share_p_complete_moved_expected_way": float(
                          ((a[:, 0] < 0) if name == "closer" else (a[:, 0] > 0)).mean()),
                      "mean_delta_arrival_dist_yd": float(a[:, 1].mean())}
    return summ


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="main")
    ap.add_argument("--samples-plays", type=int, default=400)
    a = ap.parse_args()
    model = load(a.name)
    te, va = load_weeks(TEST_WEEKS), load_weeks(VAL_WEEKS)
    tgt, m, lv, lp = targets(te)
    mean, logvar, _ = predict_mean(model, te)
    T = mean.shape[2]
    cv = lv[:, :, None, :] * (np.arange(1, T + 1) / 10.0)[None, None, :, None]
    kin = kinematic_baseline(te, lp, lv, T)
    rec = (te["cats"][..., 1] == ROLE_TARGET)[..., None] & m
    dfn = (te["cats"][..., 0] == 2)[..., None] & m
    rep = {"model": a.name, "test_weeks": TEST_WEEKS, "n_test_plays": len(te["seq_in"]),
           "n_test_points": int(m.sum()),
           "rmse": {"ghostnet": rmse(mean, tgt, m), "constant_velocity": rmse(cv, tgt, m),
                    "kinematic_receiver_to_ball": rmse(kin, tgt, m)},
           "rmse_by_role": {"targeted_receiver": rmse(mean, tgt, rec), "defenders": rmse(mean, tgt, dfn)},
           "rmse_by_horizon": {}}
    hh = np.broadcast_to(np.arange(1, T + 1), m.shape)
    for lo, hi in H_BUCKETS:
        mm = m & (hh >= lo) & (hh <= hi)
        if mm.sum():
            rep["rmse_by_horizon"][f"{lo}-{hi}"] = {"ghostnet": rmse(mean, tgt, mm), "cv": rmse(cv, tgt, mm),
                                                    "n": int(mm.sum())}
    # conformal
    vt, vm, _, _ = targets(va)
    vmean, vlog, _ = predict_mean(model, va)
    sv, hv, _ = residual_scores(vmean, vlog, vt, vm)
    st, ht, _ = residual_scores(mean, logvar, tgt, m)
    rep["conformal"] = conformal(sv, hv, st, ht)
    # flow samples (subset)
    k = min(a.samples_plays, len(te["seq_in"]))
    sub = {kk: v[:k] for kk, v in te.items()}
    S = predict_samples(model, sub, n=16, steps=10)  # [n,B,N,T,2]
    sm, stg = m[:k], tgt[:k]
    ade = np.linalg.norm(S - stg[None], axis=-1)  # [n,B,N,T]
    per_agent = (ade * sm[None]).sum(-1) / np.maximum(sm.sum(-1), 1)[None]
    has = sm.any(-1)
    rep["samples"] = {
        "n_plays": int(k), "n_samples": 16,
        "rmse_sample_mean": rmse(S.mean(0), stg, sm),
        "minADE16": float(per_agent.min(0)[has].mean()),
        "meanADE16": float(per_agent.mean(0)[has].mean()),
        "ade_det": float(((np.linalg.norm(mean[:k] - stg, axis=-1) * sm).sum(-1) /
                          np.maximum(sm.sum(-1), 1))[has].mean()),
    }
    # physical plausibility: implied speeds (yd/s) of samples vs real
    real_v = np.linalg.norm(np.diff(stg, axis=2), axis=-1) * 10
    smp_v = np.linalg.norm(np.diff(S, axis=3), axis=-1) * 10
    m2 = sm[..., 1:] & sm[..., :-1]
    rep["plausibility"] = {"real_speed_p99": float(np.percentile(real_v[m2], 99)),
                           "sample_speed_p99": float(np.percentile(smp_v[:, m2], 99)),
                           "real_speed_max": float(real_v[m2].max()),
                           "sample_speed_max": float(smp_v[:, m2].max())}
    # counterfactual sanity
    if (ARTIFACTS / "outcome.pt").exists():
        rep["counterfactual"] = counterfactual_checks(model, load_outcome(), te)
        rep["outcome_features"] = FEATURES
    out = ARTIFACTS / f"report_{a.name}.json"
    out.write_text(json.dumps(rep, indent=1))
    print(json.dumps({k: rep[k] for k in ("rmse", "rmse_by_role", "samples")}, indent=1))


_ = (FIELD_X, FIELD_Y)

if __name__ == "__main__":
    main()
