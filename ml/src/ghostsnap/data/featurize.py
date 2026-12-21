"""On-the-fly model features from raw aligned timelines (torch, batched).

shift k (per play) moves the cut k frames before the throw: the model sees the T_IN frames
before the cut and must predict the k remaining pre-throw frames + the ball-in-air frames
(predicted players only). k = 0 is the real task (Kaggle / app).
"""

from __future__ import annotations

import torch

from ghostsnap.config import (
    ACC_SCALE,
    FIELD_Y,
    L_IN,
    LOS_SCALE,
    MAX_SHIFT,
    NFO_SCALE,
    POS_SCALE,
    T_IN,
    T_OUT_MAX,
    VEL_SCALE,
)

N_HIST = 11
N_STATIC = 6  # height, weight, predicted, y_abs, x_from_los, valid_frac
N_GLOBAL = 3  # nfo_eff, ball_y_abs, ball_x_from_los
ROLE_TARGET = 2
MODEL_KEYS = ["hist", "static", "cats", "glob", "agent_mask", "last_vel"]


def _gather_t(x: torch.Tensor, idx: torch.Tensor) -> torch.Tensor:
    """x [B,N,L,...], idx [B,T] -> [B,N,T,...]"""
    B, N = x.shape[:2]
    extra = x.shape[3:]
    i = idx.view(B, 1, -1, *([1] * len(extra))).expand(B, N, idx.shape[1], *extra)
    return torch.gather(x, 2, i)


def mirror_raw(b: dict[str, torch.Tensor]) -> dict[str, torch.Tensor]:
    """Reflect across the long axis: y -> 53.3 - y, angle -> 180 - angle."""
    b = dict(b)
    s = b["seq_in"].clone()
    s[..., 1] = FIELD_Y - s[..., 1]
    s[..., 4] = (180.0 - s[..., 4]) % 360.0
    s[..., 5] = (180.0 - s[..., 5]) % 360.0
    b["seq_in"] = s
    if "xy_out" in b:
        o = b["xy_out"].clone()
        o[..., 1] = FIELD_Y - o[..., 1]
        b["xy_out"] = o
    bl = b["ball_land"].clone()
    bl[..., 1] = FIELD_Y - bl[..., 1]
    b["ball_land"] = bl
    return b


def sample_shift(n_in: torch.Tensor, p: float = 0.675) -> torch.Tensor:
    hi = torch.clamp(n_in - 2, min=0, max=MAX_SHIFT)
    k = (torch.rand(n_in.shape, device=n_in.device) * (hi + 1).float()).floor().long()
    use = torch.rand(n_in.shape, device=n_in.device) < p
    return torch.where(use, k, torch.zeros_like(k))


def featurize(b: dict[str, torch.Tensor], k: torch.Tensor | None = None) -> dict[str, torch.Tensor]:
    seq, cats = b["seq_in"], b["cats"]
    B, N = seq.shape[:2]
    dev = seq.device
    if k is None:
        k = torch.zeros(B, dtype=torch.long, device=dev)
    cut = L_IN - k  # exclusive end of history
    idx_h = cut[:, None] - T_IN + torch.arange(T_IN, device=dev)[None]
    sh = _gather_t(seq, idx_h)  # [B,N,T,6]
    vh = _gather_t(b["in_valid"], idx_h)
    x, y, s, a, o, d = sh.unbind(-1)
    bx = b["ball_land"][:, 0].view(B, 1, 1)
    by = b["ball_land"][:, 1].view(B, 1, 1)
    is_rec = (cats[..., 1] == ROLE_TARGET) & b["agent_mask"]
    rec_i = torch.where(is_rec.any(1), is_rec.float().argmax(1), torch.zeros(B, dtype=torch.long, device=dev))
    ar = torch.arange(B, device=dev)
    rx, ry = x[ar, rec_i].unsqueeze(1), y[ar, rec_i].unsqueeze(1)
    o_r, d_r = torch.deg2rad(o), torch.deg2rad(d)
    vx, vy = s * torch.sin(d_r), s * torch.cos(d_r)
    hist = torch.stack([
        (x - bx) / POS_SCALE, (y - by) / POS_SCALE, (x - rx) / POS_SCALE, (y - ry) / POS_SCALE,
        vx / VEL_SCALE, vy / VEL_SCALE, a / ACC_SCALE,
        torch.sin(o_r), torch.cos(o_r), torch.sin(d_r), torch.cos(d_r),
    ], -1) * b["agent_mask"][:, :, None, None]
    los = b["los_x"].view(B, 1)
    static = torch.stack([
        b["phys"][..., 0], b["phys"][..., 1], b["pred_mask"].float(),
        y[..., -1] / FIELD_Y, (x[..., -1] - los) / LOS_SCALE, vh.float().mean(-1),
    ], -1) * b["agent_mask"][..., None]
    nfo_eff = b["nfo"] + k
    glob = torch.stack([nfo_eff.float() / NFO_SCALE, b["ball_land"][:, 1] / FIELD_Y,
                        (b["ball_land"][:, 0] - b["los_x"]) / LOS_SCALE], -1)
    last_pos = torch.stack([x[..., -1], y[..., -1]], -1)
    last_vel = torch.stack([vx[..., -1], vy[..., -1]], -1)
    out = {"hist": hist, "static": static, "cats": cats, "glob": glob,
           "agent_mask": b["agent_mask"], "last_vel": last_vel, "last_pos": last_pos,
           "nfo_eff": nfo_eff, "shift": k}
    if "xy_out" in b:
        full = torch.cat([seq[..., :2], b["xy_out"]], 2)
        fvalid = torch.cat([b["in_valid"], b["out_valid"]], 2)
        idx_t = cut[:, None] + torch.arange(T_OUT_MAX, device=dev)[None]
        idx_c = idx_t.clamp(max=full.shape[2] - 1)
        tgt = _gather_t(full, idx_c) - last_pos.unsqueeze(2)
        tm = _gather_t(fvalid, idx_c) & (idx_t < full.shape[2])[:, None, :]
        tm = tm & b["pred_mask"][..., None] & (idx_t < (L_IN + b["nfo"])[:, None])[:, None, :]
        out["target"], out["tmask"] = tgt, tm
    return out


def to_torch(d: dict, idx, dev) -> dict[str, torch.Tensor]:
    out = {}
    for key, v in d.items():
        if key in ("game_id", "play_id", "flipped", "week"):
            continue
        t = torch.from_numpy(v[idx])
        out[key] = (t.float() if t.dtype == torch.float64 else t).to(dev)
    return out
