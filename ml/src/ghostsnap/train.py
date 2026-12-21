"""Train GhostNet (frame-shift augmentation, y-mirror, Gaussian NLL + aux, EMA).

uv run python -m ghostsnap.train --name main                                        # w1-14 / val w15-16
uv run python -m ghostsnap.train --name full --train-weeks 1-18 --val-weeks 17-18    # Kaggle model
uv run python -m ghostsnap.train --name oof_a --train-weeks 7-18 --val-weeks 1-6     # out-of-fold ghosts
"""

from __future__ import annotations

import argparse
import json
import math
import time

import numpy as np
import torch
from torch.optim.swa_utils import AveragedModel, get_ema_multi_avg_fn

from ghostsnap.config import ARTIFACTS, TRAIN_WEEKS, VAL_WEEKS
from ghostsnap.data.build import load_weeks
from ghostsnap.data.featurize import (
    MODEL_KEYS,
    featurize,
    mirror_raw,
    sample_shift,
    to_torch,
)
from ghostsnap.models.scene import GhostNet, det_loss, nll_loss

IN_KEYS = MODEL_KEYS  # backwards-compatible name used by export/eval


def device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def parse_weeks(s: str | None, default: list[int]) -> list[int]:
    if not s:
        return default
    out: list[int] = []
    for part in s.split(","):
        lo, _, hi = part.partition("-")
        out += list(range(int(lo), int(hi or lo) + 1))
    return out


@torch.no_grad()
def predict_batch(model, b, tta: bool = True):
    f = featurize(b)
    mean, logvar, _, _ = model(*[f[k] for k in MODEL_KEYS])
    if tta:
        fm = featurize(mirror_raw(b))
        mm, lm, _, _ = model(*[fm[k] for k in MODEL_KEYS])
        mm = mm.clone()
        mm[..., 1] = -mm[..., 1]
        mean, logvar = (mean + mm) / 2, (logvar + lm) / 2
    return mean, logvar, f


@torch.no_grad()
def evaluate(model, d, dev, bs=256, tta=True) -> float:
    model.eval()
    se, cnt = 0.0, 0.0
    n = len(d["seq_in"])
    for i in range(0, n, bs):
        b = to_torch(d, np.arange(i, min(i + bs, n)), dev)
        mean, _, f = predict_batch(model, b, tta)
        m = f["tmask"].float()
        se += float((((mean - f["target"]) ** 2).sum(-1) * m).sum())
        cnt += float(m.sum())
    model.train()
    return math.sqrt(se / (2 * max(cnt, 1)))


def cv_baseline(d, dev=torch.device("cpu")) -> float:
    b = to_torch(d, np.arange(len(d["seq_in"])), dev)
    f = featurize(b)
    t = torch.arange(1, f["target"].shape[2] + 1).float() / 10.0
    pred = f["last_vel"].unsqueeze(2) * t.view(1, 1, -1, 1)
    m = f["tmask"].float()
    return math.sqrt(float((((pred - f["target"]) ** 2).sum(-1) * m).sum()) / (2 * float(m.sum())))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="main")
    ap.add_argument("--train-weeks")
    ap.add_argument("--val-weeks")
    ap.add_argument("--epochs", type=int, default=80)
    ap.add_argument("--bs", type=int, default=64)
    ap.add_argument("--lr", type=float, default=5e-4)
    ap.add_argument("--d", type=int, default=192)
    ap.add_argument("--layers", type=int, default=4)
    ap.add_argument("--heads", type=int, default=6, help="attention heads (d must be divisible)")
    ap.add_argument("--flow-weight", type=float, default=0.3)
    ap.add_argument("--shift-p", type=float, default=0.675)
    ap.add_argument("--ema", type=float, default=0.999)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--max-minutes", type=float, default=1e9)
    ap.add_argument("--loss", choices=["nll", "mse"], default="nll")
    ap.add_argument("--decoder", choices=["mlp", "conv"], default="mlp")
    ap.add_argument("--save-last", action="store_true",
                    help="keep final EMA weights (no epoch selection on val) - for out-of-fold models")
    a = ap.parse_args()

    torch.manual_seed(a.seed)
    np.random.seed(a.seed)
    dev = device()
    tr = load_weeks(parse_weeks(a.train_weeks, TRAIN_WEEKS))
    va = load_weeks(parse_weeks(a.val_weeks, VAL_WEEKS))
    base = cv_baseline(va)
    print(f"device={dev} train={len(tr['seq_in'])} val={len(va['seq_in'])} cv_baseline_val={base:.4f}",
          flush=True)

    cfg = {"d": a.d, "layers": a.layers, "heads": a.heads}
    if a.decoder != "mlp":  # keep cfg of default runs identical to older checkpoints
        cfg["decoder"] = a.decoder
    model = GhostNet(**cfg).to(dev)
    ema = AveragedModel(model, multi_avg_fn=get_ema_multi_avg_fn(a.ema))
    print(f"params={sum(p.numel() for p in model.parameters()) / 1e6:.2f}M", flush=True)
    opt = torch.optim.RAdam(model.parameters(), lr=a.lr, weight_decay=1e-4)
    steps = a.epochs * math.ceil(len(tr["seq_in"]) / a.bs)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, total_steps=steps, pct_start=0.03,
                                                final_div_factor=20)
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    best, log, t0 = 1e9, [], time.time()
    for ep in range(a.epochs):
        perm = np.random.permutation(len(tr["seq_in"]))
        tot, nb = 0.0, 0
        for i in range(0, len(perm), a.bs):
            b = to_torch(tr, perm[i:i + a.bs], dev)
            if np.random.rand() < 0.5:
                b = mirror_raw(b)
            f = featurize(b, sample_shift(b["n_in"], a.shift_p))
            mean, logvar, tok, pf = model(*[f[k] for k in MODEL_KEYS])
            tm = f["tmask"]
            if a.loss == "nll":
                loss = nll_loss(mean, logvar, f["target"], tm)
            else:  # mse on the mean + nll on the variance head only
                loss = det_loss(mean, f["target"], tm.float()) + 0.1 * nll_loss(
                    mean.detach(), logvar, f["target"], tm, aux_w=0.0)
            if a.flow_weight > 0:
                loss = loss + a.flow_weight * model.flow_loss(tok, pf, f["agent_mask"], mean, f["target"],
                                                              tm.float())
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            ema.update_parameters(model)
            tot += loss.item()
            nb += 1
        val = evaluate(ema.module, va, dev)
        raw = evaluate(model, va, dev, tta=False) if ep % 3 == 0 else float("nan")
        log.append({"epoch": ep, "loss": tot / nb, "val_rmse": val, "raw_val_rmse": raw})
        print(f"ep {ep:3d} loss {tot / nb:.4f} val_rmse(ema,tta) {val:.4f} raw {raw:.4f} "
              f"({(time.time() - t0) / 60:.1f}m)", flush=True)
        if val < best or a.save_last:
            best = min(best, val)
            torch.save({"state": ema.module.state_dict(), "cfg": cfg,
                        "val_rmse": val, "args": vars(a)}, ARTIFACTS / f"ghostnet_{a.name}.pt")
        if (time.time() - t0) / 60 > a.max_minutes:
            break
    (ARTIFACTS / f"train_{a.name}.json").write_text(json.dumps(
        {"best_val_rmse": best, "cv_baseline_val": base, "log": log, "args": vars(a)}, indent=1))
    print(f"best val rmse {best:.4f}")


if __name__ == "__main__":
    main()
