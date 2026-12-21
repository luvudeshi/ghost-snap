"""What-if edits applied directly in model-input space.

The browser receives each play's precomputed model inputs (k=0) and applies the SAME edit
(`web/src/model/edit.ts`), so the TS port is a few lines instead of a full feature encoder.

Edits
- move player i at the throw by (dx, dy) yards (pre-throw history translated rigidly),
  optionally with a new speed / heading blended into the final frames;
- move the ball landing spot by (dx, dy).
Hist feature order: x_ball, y_ball, x_rec, y_rec, vx, vy, a, sin_o, cos_o, sin_dir, cos_dir.
"""

from __future__ import annotations

import numpy as np

from ghostsnap.config import FIELD_Y, LOS_SCALE, POS_SCALE, VEL_SCALE
from ghostsnap.data.featurize import ROLE_TARGET


def apply_edit(inp: dict[str, np.ndarray], i: int, dx: float = 0.0, dy: float = 0.0,
               speed: float | None = None, heading_deg: float | None = None,
               blend_frames: int = 3) -> dict[str, np.ndarray]:
    """`inp`: ONE play (no batch dim) with hist [N,T,11], static [N,6], cats [N,3],
    agent_mask [N], last_pos [N,2], last_vel [N,2]. Returns edited copies."""
    out = {k: np.array(v, copy=True) for k, v in inp.items()}
    h, s = out["hist"], out["static"]
    h[i, :, 0] += dx / POS_SCALE
    h[i, :, 1] += dy / POS_SCALE
    if out["cats"][i, 1] == ROLE_TARGET:  # everyone's receiver-relative coords move
        m = out["agent_mask"].astype(bool)
        h[m, :, 2] -= dx / POS_SCALE
        h[m, :, 3] -= dy / POS_SCALE
        h[i, :, 2:4] = 0.0
    else:
        h[i, :, 2] += dx / POS_SCALE
        h[i, :, 3] += dy / POS_SCALE
    out["last_pos"][i] += np.array([dx, dy], np.float32)
    s[i, 3] = out["last_pos"][i, 1] / FIELD_Y
    s[i, 4] += dx / LOS_SCALE
    if speed is not None or heading_deg is not None:
        vx, vy = out["last_vel"][i]
        sp = float(np.hypot(vx, vy)) if speed is None else speed
        hd = float(np.degrees(np.arctan2(vx, vy)) % 360) if heading_deg is None else heading_deg
        r = np.deg2rad(hd)
        nvx, nvy = sp * np.sin(r), sp * np.cos(r)
        T = h.shape[1]
        for k in range(max(0, T - blend_frames), T):
            w = (k - (T - blend_frames) + 1) / blend_frames
            h[i, k, 4] = (1 - w) * h[i, k, 4] + w * nvx / VEL_SCALE
            h[i, k, 5] = (1 - w) * h[i, k, 5] + w * nvy / VEL_SCALE
            h[i, k, 9], h[i, k, 10] = np.sin(r), np.cos(r)
        out["last_vel"][i] = [nvx, nvy]
    return out


def move_ball(inp: dict[str, np.ndarray], dx: float, dy: float) -> dict[str, np.ndarray]:
    out = {k: np.array(v, copy=True) for k, v in inp.items()}
    m = out["agent_mask"].astype(bool)
    out["hist"][m, :, 0] -= dx / POS_SCALE
    out["hist"][m, :, 1] -= dy / POS_SCALE
    out["glob"][1] += dy / FIELD_Y
    out["glob"][2] += dx / LOS_SCALE
    return out
