"""Turn one normalized play into fixed-size model tensors.

`encode_play` is THE reference encoder. The Kaggle inference notebook imports it and
the browser re-implements it in TypeScript (`web/src/model/encode.ts`), checked by a
golden parity test against fixtures exported from here.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import polars as pl

from ghostsnap.config import (
    ACC_SCALE, FIELD_Y, HEIGHT_MEAN, HEIGHT_STD, LOS_SCALE, N_MAX, NFO_SCALE,
    POS_SCALE, POSITIONS, ROLES, T_IN, T_OUT_MAX, VEL_SCALE, WEIGHT_MEAN, WEIGHT_STD,
)

ROLE_IDX = {r: i + 1 for i, r in enumerate(ROLES)}  # 0 = unknown/pad
POS_IDX = {p: i + 1 for i, p in enumerate(POSITIONS)}
N_HIST = 9
N_STATIC = 6  # height, weight, predicted, y_abs, x_from_los, valid_hist_frac
N_GLOBAL = 3  # nfo, ball_land_y_abs, ball_land_x_from_los


@dataclass
class PlayTensors:
    hist: np.ndarray       # [N, T_IN, N_HIST] float32
    static: np.ndarray     # [N, N_STATIC] float32
    cats: np.ndarray       # [N, 3] int64: side(1 off,2 def), role, position
    glob: np.ndarray       # [N_GLOBAL] float32
    agent_mask: np.ndarray  # [N] bool
    pred_mask: np.ndarray  # [N] bool: player_to_predict
    last_pos: np.ndarray   # [N, 2] float32, normalized-field yards
    last_vel: np.ndarray   # [N, 2] float32, yards / s
    nfo: int
    nfl_ids: np.ndarray    # [N] int64 (0 = pad)
    ball_land: np.ndarray  # [2] float32, normalized field yards
    los_x: float
    target: np.ndarray | None = None  # [N, T_OUT_MAX, 2] displacement from last_pos
    tmask: np.ndarray | None = None   # [N, T_OUT_MAX] bool


def encode_play(inp: pl.DataFrame, out: pl.DataFrame | None = None) -> PlayTensors:
    """`inp`: normalized input rows of ONE play (all players, all pre-throw frames).
    `out`: normalized output rows of the same play (optional, for training)."""
    inp = inp.sort(["nfl_id", "frame_id"])
    first = inp.row(0, named=True)
    bx, by = float(first["ball_land_x"]), float(first["ball_land_y"])
    los = float(first["los_x"])
    nfo = int(first["num_frames_output"])

    players = inp.group_by("nfl_id", maintain_order=True).agg(
        pl.col("player_to_predict").first(), pl.col("player_side").first(),
        pl.col("player_role").first(), pl.col("player_position").first(),
        pl.col("height_in").first(), pl.col("player_weight").first(),
    )
    # predicted players first so they always fit within N_MAX
    players = players.sort(["player_to_predict", "nfl_id"], descending=[True, False]).head(N_MAX)

    N = N_MAX
    hist = np.zeros((N, T_IN, N_HIST), np.float32)
    static = np.zeros((N, N_STATIC), np.float32)
    cats = np.zeros((N, 3), np.int64)
    agent_mask = np.zeros(N, bool)
    pred_mask = np.zeros(N, bool)
    last_pos = np.zeros((N, 2), np.float32)
    last_vel = np.zeros((N, 2), np.float32)
    nfl_ids = np.zeros(N, np.int64)

    by_player = {k[0]: g for k, g in inp.group_by("nfl_id")}
    for i, p in enumerate(players.iter_rows(named=True)):
        g = by_player[p["nfl_id"]].sort("frame_id")
        arr = g.select("x", "y", "s", "a", "o", "dir").to_numpy().astype(np.float64)
        arr = np.nan_to_num(arr)
        k = min(len(arr), T_IN)
        arr = arr[-k:]
        if k < T_IN:  # left-pad by repeating the earliest frame
            arr = np.concatenate([np.repeat(arr[:1], T_IN - k, 0), arr], 0)
        x, y, s, a, o, d = arr.T
        o_r, d_r = np.deg2rad(o), np.deg2rad(d)
        vx, vy = s * np.sin(d_r), s * np.cos(d_r)
        hist[i] = np.stack([
            (x - bx) / POS_SCALE, (y - by) / POS_SCALE, vx / VEL_SCALE, vy / VEL_SCALE,
            a / ACC_SCALE, np.sin(o_r), np.cos(o_r), np.sin(d_r), np.cos(d_r),
        ], -1)
        h = p["height_in"] if p["height_in"] is not None else HEIGHT_MEAN
        w = p["player_weight"] if p["player_weight"] is not None else WEIGHT_MEAN
        static[i] = [
            (h - HEIGHT_MEAN) / HEIGHT_STD, (w - WEIGHT_MEAN) / WEIGHT_STD,
            float(bool(p["player_to_predict"])), y[-1] / FIELD_Y, (x[-1] - los) / LOS_SCALE,
            k / T_IN,
        ]
        cats[i] = [1 if p["player_side"] == "Offense" else 2,
                   ROLE_IDX.get(p["player_role"], 0), POS_IDX.get(p["player_position"], 0)]
        agent_mask[i] = True
        pred_mask[i] = bool(p["player_to_predict"])
        last_pos[i] = [x[-1], y[-1]]
        last_vel[i] = [vx[-1], vy[-1]]
        nfl_ids[i] = p["nfl_id"]

    glob = np.array([nfo / NFO_SCALE, by / FIELD_Y, (bx - los) / LOS_SCALE], np.float32)
    pt = PlayTensors(hist, static, cats, glob, agent_mask, pred_mask, last_pos, last_vel,
                     nfo, nfl_ids, np.array([bx, by], np.float32), los)

    if out is not None:
        target = np.zeros((N, T_OUT_MAX, 2), np.float32)
        tmask = np.zeros((N, T_OUT_MAX), bool)
        idx = {int(n): i for i, n in enumerate(nfl_ids) if n}
        for (nid,), g in out.group_by("nfl_id"):
            i = idx.get(int(nid))
            if i is None:
                continue
            g = g.sort("frame_id")
            f = g["frame_id"].to_numpy() - 1
            keep = f < T_OUT_MAX
            xy = g.select("x", "y").to_numpy()[keep]
            target[i, f[keep]] = xy - last_pos[i]
            tmask[i, f[keep]] = True
        pt.target, pt.tmask = target, tmask
    return pt


def stack(plays: list[PlayTensors]) -> dict[str, np.ndarray]:
    keys = ["hist", "static", "cats", "glob", "agent_mask", "pred_mask", "last_pos", "last_vel",
            "nfl_ids"]
    d = {k: np.stack([getattr(p, k) for p in plays]) for k in keys}
    d["nfo"] = np.array([p.nfo for p in plays], np.int64)
    d["ball_land"] = np.stack([p.ball_land for p in plays])
    d["los_x"] = np.array([p.los_x for p in plays], np.float32)
    if plays and plays[0].target is not None:
        d["target"] = np.stack([p.target for p in plays])
        d["tmask"] = np.stack([p.tmask for p in plays])
    return d
