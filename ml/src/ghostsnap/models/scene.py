"""GhostNet: scene transformer over players with pairwise geometric attention bias.

Heads
- deterministic: displacement for every output frame = constant-velocity prior + residual
- flow: conditional flow matching over the JOINT deviation (all predicted players) from the
  deterministic mean -> mutually consistent stochastic what-if samples.

All ops are ONNX-friendly (no torch.nn.MultiheadAttention, no dynamic control flow), so
`export_onnx.py` can split it into `encoder` (inputs -> tokens, mean) and `flow_step`.
"""

from __future__ import annotations

import math

import torch
import torch.nn as nn
import torch.nn.functional as F

from ghostsnap.config import FLOW_SIGMA, N_MAX, POSITIONS, ROLES, T_IN, T_OUT_MAX
from ghostsnap.data.featurize import N_GLOBAL, N_HIST, N_STATIC

N_PAIR = 8


def sinusoid(t: torch.Tensor, dim: int) -> torch.Tensor:
    half = dim // 2
    freqs = torch.exp(-math.log(10000.0) * torch.arange(half, device=t.device, dtype=torch.float32) / half)
    a = t.float().unsqueeze(-1) * freqs
    return torch.cat([a.sin(), a.cos()], -1)


def pair_features(hist: torch.Tensor) -> torch.Tensor:
    """[B,N,T,F] -> [B,N,N,N_PAIR] from the last observed frame (scaled units)."""
    last = hist[:, :, -1]
    p, v = last[..., 0:2], last[..., 4:6]  # (x_ball, y_ball), (vx, vy)
    dp = p.unsqueeze(2) - p.unsqueeze(1)
    dv = v.unsqueeze(2) - v.unsqueeze(1)
    dist = torch.sqrt((dp ** 2).sum(-1, keepdim=True) + 1e-6)
    closing = (dp * dv).sum(-1, keepdim=True) / dist
    return torch.cat([dp, dv, dist, closing, torch.exp(-dist), torch.exp(-dist * 3)], -1)


class BiasedAttention(nn.Module):
    def __init__(self, d: int, heads: int):
        super().__init__()
        self.h, self.dk = heads, d // heads
        self.qkv = nn.Linear(d, 3 * d)
        self.o = nn.Linear(d, d)

    def forward(self, x, bias, key_mask):
        B, N, D = x.shape
        q, k, v = self.qkv(x).view(B, N, 3, self.h, self.dk).permute(2, 0, 3, 1, 4)
        s = (q @ k.transpose(-1, -2)) / math.sqrt(self.dk) + bias  # [B,h,N,N]
        s = s.masked_fill(~key_mask[:, None, None, :], -1e4)
        a = s.softmax(-1)
        return self.o((a @ v).transpose(1, 2).reshape(B, N, D))


class Block(nn.Module):
    def __init__(self, d: int, heads: int, use_pair: bool = True):
        super().__init__()
        self.n1, self.n2 = nn.LayerNorm(d), nn.LayerNorm(d)
        self.att = BiasedAttention(d, heads)
        self.ff = nn.Sequential(nn.Linear(d, 4 * d), nn.GELU(), nn.Linear(4 * d, d))
        self.pair = nn.Sequential(nn.Linear(N_PAIR, 32), nn.GELU(), nn.Linear(32, heads)) if use_pair else None

    def forward(self, x, pf, key_mask):
        bias = self.pair(pf).permute(0, 3, 1, 2) if self.pair is not None else 0.0
        x = x + self.att(self.n1(x), bias, key_mask)
        return x + self.ff(self.n2(x))


class GhostNet(nn.Module):
    def __init__(self, d: int = 192, heads: int = 6, layers: int = 5, flow_layers: int = 3,
                 t_out: int = T_OUT_MAX):
        super().__init__()
        self.d, self.t_out = d, t_out
        self.hist_in = nn.Sequential(nn.Linear(T_IN * N_HIST + N_STATIC, d), nn.GELU(), nn.Linear(d, d))
        self.side = nn.Embedding(3, d)
        self.role = nn.Embedding(len(ROLES) + 1, d)
        self.pos = nn.Embedding(len(POSITIONS) + 1, d)
        self.glob = nn.Sequential(nn.Linear(N_GLOBAL, d), nn.GELU(), nn.Linear(d, d))
        self.blocks = nn.ModuleList([Block(d, heads) for _ in range(layers)])
        self.norm = nn.LayerNorm(d)
        # deterministic decoder: token + time embedding (+ per-agent ball geometry) -> residual
        self.t_emb = nn.Sequential(nn.Linear(64, d), nn.GELU(), nn.Linear(d, d))
        self.dec = nn.Sequential(nn.Linear(d, d), nn.GELU(), nn.Linear(d, d), nn.GELU(), nn.Linear(d, 3))
        self.decay = nn.Linear(d, 1)  # learned per-agent fade of the constant-velocity prior
        # flow head
        self.f_in = nn.Linear(t_out * 2, d)
        self.f_tau = nn.Sequential(nn.Linear(64, d), nn.GELU(), nn.Linear(d, d))
        self.f_blocks = nn.ModuleList([Block(d, heads) for _ in range(flow_layers)])
        self.f_out = nn.Sequential(nn.LayerNorm(d), nn.Linear(d, t_out * 2))
        nn.init.zeros_(self.f_out[1].weight)
        nn.init.zeros_(self.f_out[1].bias)

    # ---------------------------------------------------------------- encoder + mean
    def encode(self, hist, static, cats, glob, agent_mask):
        B, N = hist.shape[:2]
        x = self.hist_in(torch.cat([hist.reshape(B, N, -1), static], -1))
        x = x + self.side(cats[..., 0]) + self.role(cats[..., 1]) + self.pos(cats[..., 2])
        x = x + self.glob(glob).unsqueeze(1)
        pf = pair_features(hist)
        for b in self.blocks:
            x = b(x, pf, agent_mask)
        return self.norm(x), pf

    def mean(self, tokens, last_vel):
        """Deterministic displacement [B,N,T,2] (yards) and log-variance [B,N,T,1]."""
        T = self.t_out
        t = torch.arange(1, T + 1, device=tokens.device)
        te = self.t_emb(sinusoid(t, 64))  # [T,d]
        h = tokens.unsqueeze(2) + te  # [B,N,T,d]
        out = self.dec(h)
        resid, logvar = out[..., :2], out[..., 2:3]
        tsec = (t.float() / 10.0).view(1, 1, T, 1)
        fade = torch.sigmoid(self.decay(tokens)).unsqueeze(2)  # [B,N,1,1]
        cv = last_vel.unsqueeze(2) * tsec * fade
        logvar = logvar + 2 * torch.log(tsec + 0.05)  # variance grows with horizon
        return cv + resid * tsec.clamp(max=3.0), logvar

    def forward(self, hist, static, cats, glob, agent_mask, last_vel):
        """-> mean [B,N,T,2], logvar [B,N,T,1], tokens [B,N,d], pair feats [B,N,N,P]"""
        tokens, pf = self.encode(hist, static, cats, glob, agent_mask)
        mean, logvar = self.mean(tokens, last_vel)
        return mean, logvar, tokens, pf

    # ---------------------------------------------------------------- flow head
    def flow_velocity(self, tokens, pf, agent_mask, x_tau, tau):
        """x_tau: [B,N,T*2] scaled deviation; tau: [B] in [0,1] -> velocity [B,N,T*2]."""
        h = tokens + self.f_in(x_tau) + self.f_tau(sinusoid(tau * 1000, 64)).unsqueeze(1)
        for b in self.f_blocks:
            h = b(h, pf, agent_mask)
        return self.f_out(h)

    def flow_loss(self, tokens, pf, agent_mask, mean, target, tmask):
        B, N, T, _ = target.shape
        x1 = ((target - mean.detach()) / FLOW_SIGMA) * tmask.unsqueeze(-1)
        x1 = x1.reshape(B, N, T * 2)
        x0 = torch.randn_like(x1)
        tau = torch.rand(B, device=x1.device)
        xt = (1 - tau.view(B, 1, 1)) * x0 + tau.view(B, 1, 1) * x1
        v = self.flow_velocity(tokens, pf, agent_mask, xt, tau)
        m = tmask.unsqueeze(-1).expand(B, N, T, 2).reshape(B, N, T * 2).float()
        return (((v - (x1 - x0)) ** 2) * m).sum() / m.sum().clamp(min=1)

    @torch.no_grad()
    def sample(self, tokens, pf, agent_mask, mean, n: int = 16, steps: int = 10):
        """Returns [n,B,N,T,2] displacement samples (Heun integration)."""
        B, N, T, _ = mean.shape
        out = []
        for _ in range(n):
            x = torch.randn(B, N, T * 2, device=mean.device)
            dt = 1.0 / steps
            for k in range(steps):
                tau = torch.full((B,), k * dt, device=mean.device)
                v1 = self.flow_velocity(tokens, pf, agent_mask, x, tau)
                xp = x + dt * v1
                v2 = self.flow_velocity(tokens, pf, agent_mask, xp, tau + dt)
                x = x + dt * 0.5 * (v1 + v2)
            out.append(mean + x.view(B, N, T, 2) * FLOW_SIGMA)
        return torch.stack(out)


def official_rmse(pred: torch.Tensor, target: torch.Tensor, tmask: torch.Tensor) -> torch.Tensor:
    """Kaggle metric: sqrt( sum(dx^2 + dy^2) / (2 * N_points) )."""
    se = ((pred - target) ** 2).sum(-1) * tmask
    return torch.sqrt(se.sum() / (2 * tmask.sum().clamp(min=1)))


def det_loss(pred, target, tmask):
    se = ((pred - target) ** 2).sum(-1) * tmask
    return se.sum() / (2 * tmask.sum().clamp(min=1))


def nll_loss(pred, logvar, target, tmask, aux_w: float = 0.8):
    """Isotropic 2-D Gaussian NLL + auxiliary velocity/acceleration matching (1st-place recipe)."""
    lv = logvar.squeeze(-1).clamp(-8, 6)
    se = ((pred - target) ** 2).sum(-1)
    nll = (0.5 * se * torch.exp(-lv) + lv) * tmask
    loss = nll.sum() / tmask.sum().clamp(min=1)
    m1 = tmask[..., 1:] & tmask[..., :-1]
    dv = ((pred.diff(dim=2) - target.diff(dim=2)) ** 2).sum(-1) * m1
    m2 = m1[..., 1:] & m1[..., :-1]
    da = ((pred.diff(n=2, dim=2) - target.diff(n=2, dim=2)) ** 2).sum(-1) * m2
    aux = dv.sum() / m1.sum().clamp(min=1) * 100 + da.sum() / m2.sum().clamp(min=1) * 100
    return loss + aux_w * aux


assert N_MAX >= 11
_ = F  # keep import for downstream modules
