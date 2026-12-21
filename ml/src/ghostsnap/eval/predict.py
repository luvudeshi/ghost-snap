"""Batched inference helpers (k=0 cut = the real throw)."""

from __future__ import annotations

import numpy as np
import torch

from ghostsnap.data.featurize import MODEL_KEYS, featurize, to_torch
from ghostsnap.models.scene import GhostNet
from ghostsnap.train import device, predict_batch


@torch.no_grad()
def predict_mean(model: GhostNet, d: dict, bs: int = 256, tta: bool = True):
    """-> mean [B,N,T,2] displacement, logvar [B,N,T,1], last_pos [B,N,2]"""
    dev = next(model.parameters()).device
    ms, lvs, lps = [], [], []
    for i in range(0, len(d["seq_in"]), bs):
        b = to_torch(d, np.arange(i, min(i + bs, len(d["seq_in"]))), dev)
        mean, logvar, f = predict_batch(model, b, tta)
        ms.append(mean.cpu().numpy())
        lvs.append(logvar.cpu().numpy())
        lps.append(f["last_pos"].cpu().numpy())
    return np.concatenate(ms), np.concatenate(lvs), np.concatenate(lps)


@torch.no_grad()
def predict_samples(model: GhostNet, d: dict, n: int = 32, steps: int = 10, bs: int = 64) -> np.ndarray:
    """[n, B, N, T, 2] displacement samples (joint across players)."""
    dev = next(model.parameters()).device
    outs = []
    for i in range(0, len(d["seq_in"]), bs):
        b = to_torch(d, np.arange(i, min(i + bs, len(d["seq_in"]))), dev)
        f = featurize(b)
        mean, _, tok, pf = model(*[f[k] for k in MODEL_KEYS])
        outs.append(model.sample(tok, pf, f["agent_mask"], mean, n=n, steps=steps).cpu().numpy())
    return np.concatenate(outs, 1)


def features_np(d: dict, idx) -> dict[str, np.ndarray]:
    """Model inputs (k=0) as numpy, e.g. for the web export and edit tests."""
    b = to_torch(d, np.asarray(idx), torch.device("cpu"))
    f = featurize(b)
    return {k: v.numpy() for k, v in f.items()}


def load(name: str) -> GhostNet:
    from ghostsnap.export_onnx import load_model
    return load_model(name).to(device())
