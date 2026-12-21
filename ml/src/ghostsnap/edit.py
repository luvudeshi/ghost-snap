"""What-if edits applied directly in model-input space.

The browser receives each play's precomputed model inputs and applies the SAME edit
(`web/src/model/edit.ts`), so the TS port is a few lines instead of a full feature encoder.

Edit = move player `i` at the throw by (dx, dy) yards (whole pre-throw history translated
rigidly) and optionally set a new speed/heading for the final frames.
"""

from __future__ import annotations

import numpy as np

from ghostsnap.config import FIELD_Y, LOS_SCALE, POS_SCALE, VEL_SCALE


def apply_edit(inp: dict[str, np.ndarray], i: int, dx: float = 0.0, dy: float = 0.0,
               speed: float | None = None, heading_deg: float | None = None,
               blend_frames: int = 3) -> dict[str, np.ndarray]:
    """`inp` holds ONE play's arrays without batch dim: hist [N,T,9], static [N,6],
    last_pos [N,2], last_vel [N,2]. Returns edited copies."""
    out = {k: v.copy() for k, v in inp.items()}
    h, s = out["hist"], out["static"]
    h[i, :, 0] += dx / POS_SCALE
    h[i, :, 1] += dy / POS_SCALE
    out["last_pos"][i] += np.array([dx, dy], np.float32)
    s[i, 3] = out["last_pos"][i, 1] / FIELD_Y
    s[i, 4] += dx / LOS_SCALE
    if speed is not None or heading_deg is not None:
        vx, vy = out["last_vel"][i]
        cur_speed = float(np.hypot(vx, vy))
        cur_head = float(np.degrees(np.arctan2(vx, vy)) % 360)
        sp = cur_speed if speed is None else speed
        hd = cur_head if heading_deg is None else heading_deg
        r = np.deg2rad(hd)
        nvx, nvy = sp * np.sin(r), sp * np.cos(r)
        T = h.shape[1]
        for k in range(max(0, T - blend_frames), T):  # ramp into the new velocity
            w = (k - (T - blend_frames) + 1) / blend_frames
            h[i, k, 2] = (1 - w) * h[i, k, 2] + w * nvx / VEL_SCALE
            h[i, k, 3] = (1 - w) * h[i, k, 3] + w * nvy / VEL_SCALE
            h[i, k, 7], h[i, k, 8] = np.sin(r), np.cos(r)
        out["last_vel"][i] = [nvx, nvy]
    return out
