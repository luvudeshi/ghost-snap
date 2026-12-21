"""Turn one normalized play into RAW aligned arrays; model features are computed on the fly
in torch by `ghostsnap.data.featurize` (needed for frame-shift augmentation).

Timeline per player (length L_IN + L_OUT):
  index 0 .. L_IN-1      : last L_IN pre-throw frames, LEFT-padded (index L_IN-1 = throw)
  index L_IN .. L_IN+nfo-1: ball-in-air frames (only for player_to_predict)
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import polars as pl

from ghostsnap.config import (
    HEIGHT_MEAN,
    HEIGHT_STD,
    L_IN,
    L_OUT,
    N_MAX,
    POSITIONS,
    ROLES,
    WEIGHT_MEAN,
    WEIGHT_STD,
)

ROLE_IDX = {r: i + 1 for i, r in enumerate(ROLES)}  # 0 = pad
POS_IDX = {p: i + 1 for i, p in enumerate(POSITIONS)}
RAW_IN = ["x", "y", "s", "a", "o", "dir"]


@dataclass
class PlayRaw:
    seq_in: np.ndarray     # [N, L_IN, 6] float32 (x, y, s, a, o, dir), left-padded by repetition
    in_valid: np.ndarray   # [N, L_IN] bool
    xy_out: np.ndarray     # [N, L_OUT, 2] float32
    out_valid: np.ndarray  # [N, L_OUT] bool
    cats: np.ndarray       # [N, 3] int64: side(1 off,2 def), role, position
    phys: np.ndarray       # [N, 2] float32: standardized height, weight
    agent_mask: np.ndarray  # [N] bool
    pred_mask: np.ndarray  # [N] bool
    nfl_ids: np.ndarray    # [N] int64
    ball_land: np.ndarray  # [2]
    los_x: float
    nfo: int
    n_in: int              # number of real pre-throw frames (before padding)


def encode_play(inp: pl.DataFrame, out: pl.DataFrame | None = None) -> PlayRaw:
    inp = inp.sort(["nfl_id", "frame_id"])
    first = inp.row(0, named=True)
    nfo = int(first["num_frames_output"])
    players = inp.group_by("nfl_id", maintain_order=True).agg(
        pl.col("player_to_predict").first(), pl.col("player_side").first(),
        pl.col("player_role").first(), pl.col("player_position").first(),
        pl.col("height_in").first(), pl.col("player_weight").first(),
    ).sort(["player_to_predict", "nfl_id"], descending=[True, False]).head(N_MAX)

    N = N_MAX
    seq_in = np.zeros((N, L_IN, 6), np.float32)
    in_valid = np.zeros((N, L_IN), bool)
    xy_out = np.zeros((N, L_OUT, 2), np.float32)
    out_valid = np.zeros((N, L_OUT), bool)
    cats = np.zeros((N, 3), np.int64)
    phys = np.zeros((N, 2), np.float32)
    agent_mask = np.zeros(N, bool)
    pred_mask = np.zeros(N, bool)
    nfl_ids = np.zeros(N, np.int64)
    by_player = {k[0]: g for k, g in inp.group_by("nfl_id")}
    n_in = 0
    for i, p in enumerate(players.iter_rows(named=True)):
        g = by_player[p["nfl_id"]].sort("frame_id")
        arr = np.nan_to_num(g.select(RAW_IN).to_numpy().astype(np.float32))
        k = min(len(arr), L_IN)
        n_in = max(n_in, len(arr))
        arr = arr[-k:]
        seq_in[i, L_IN - k:] = arr
        seq_in[i, :L_IN - k] = arr[0]
        in_valid[i, L_IN - k:] = True
        h = p["height_in"] if p["height_in"] is not None else HEIGHT_MEAN
        w = p["player_weight"] if p["player_weight"] is not None else WEIGHT_MEAN
        phys[i] = [(h - HEIGHT_MEAN) / HEIGHT_STD, (w - WEIGHT_MEAN) / WEIGHT_STD]
        cats[i] = [1 if p["player_side"] == "Offense" else 2,
                   ROLE_IDX.get(p["player_role"], 0), POS_IDX.get(p["player_position"], 0)]
        agent_mask[i] = True
        pred_mask[i] = bool(p["player_to_predict"])
        nfl_ids[i] = p["nfl_id"]

    if out is not None:
        idx = {int(n): i for i, n in enumerate(nfl_ids) if n}
        for (nid,), g in out.group_by("nfl_id"):
            i = idx.get(int(nid))
            if i is None:
                continue
            g = g.sort("frame_id")
            f = g["frame_id"].to_numpy() - 1
            keep = f < L_OUT
            xy_out[i, f[keep]] = g.select("x", "y").to_numpy()[keep]
            out_valid[i, f[keep]] = True

    return PlayRaw(seq_in, in_valid, xy_out, out_valid, cats, phys, agent_mask, pred_mask, nfl_ids,
                   np.array([first["ball_land_x"], first["ball_land_y"]], np.float32),
                   float(first["los_x"]), nfo, n_in)


def stack(plays: list[PlayRaw]) -> dict[str, np.ndarray]:
    keys = ["seq_in", "in_valid", "xy_out", "out_valid", "cats", "phys", "agent_mask", "pred_mask",
            "nfl_ids", "ball_land"]
    d = {k: np.stack([getattr(p, k) for p in plays]) for k in keys}
    d["los_x"] = np.array([p.los_x for p in plays], np.float32)
    d["nfo"] = np.array([p.nfo for p in plays], np.int64)
    d["n_in"] = np.array([p.n_in for p in plays], np.int64)
    return d
