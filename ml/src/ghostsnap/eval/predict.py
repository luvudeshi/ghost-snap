"""Batched inference helpers (deterministic mean with mirror TTA, flow samples)."""

from __future__ import annotations

import numpy as np
import torch

from ghostsnap.models.scene import GhostNet
from ghostsnap.train import IN_KEYS, device, mirror


def _batch(d, idx, dev):
    out = {}
    for k in IN_KEYS:
        t = torch.from_numpy(np.ascontiguousarray(d[k][idx]))
        out[k] = (t.float() if t.dtype == torch.float64 else t).to(dev)
    # mirror() also touches target; give it a dummy
    out["target"] = torch.zeros(len(idx), d["hist"].shape[1], 1, 2, device=dev)
    return out


@torch.no_grad()
def predict_mean(model: GhostNet, d: dict, bs: int = 256, tta: bool = True) -> np.ndarray:
    dev = next(model.parameters()).device
    outs = []
    for i in range(0, len(d["hist"]), bs):
        b = _batch(d, np.arange(i, min(i + bs, len(d["hist"]))), dev)
        p, _, _ = model(*[b[k] for k in IN_KEYS])
        if tta:
            bm = mirror(b)
            pm, _, _ = model(*[bm[k] for k in IN_KEYS])
            pm[..., 1] = -pm[..., 1]
            p = (p + pm) / 2
        outs.append(p.cpu().numpy())
    return np.concatenate(outs)


@torch.no_grad()
def predict_samples(model: GhostNet, d: dict, n: int = 32, steps: int = 10, bs: int = 64) -> np.ndarray:
    """[n, B, N, T, 2] displacement samples."""
    dev = next(model.parameters()).device
    outs = []
    for i in range(0, len(d["hist"]), bs):
        b = _batch(d, np.arange(i, min(i + bs, len(d["hist"]))), dev)
        mean, tok, pf = model(*[b[k] for k in IN_KEYS])
        outs.append(model.sample(tok, pf, b["agent_mask"], mean, n=n, steps=steps).cpu().numpy())
    return np.concatenate(outs, 1)


def load(name: str) -> GhostNet:
    from ghostsnap.export_onnx import load_model
    return load_model(name).to(device())
