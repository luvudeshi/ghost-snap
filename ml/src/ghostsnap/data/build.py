"""Build per-week tensor files from Parquet: data/tensors/week_XX.npz (+ play index).

Usage: uv run python -m ghostsnap.data.build [--src data/parquet/prediction] [--workers 8]
"""

from __future__ import annotations

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import polars as pl

from ghostsnap.config import DATA, PARQUET
from ghostsnap.data.normalize import normalize_input, normalize_output
from ghostsnap.data.tensorize import encode_play, stack

TENSORS = DATA / "tensors"


def find(src: Path, kind: str, week: int) -> Path:
    hits = sorted(src.rglob(f"{kind}_2023_w{week:02d}.parquet"))
    if not hits:
        raise FileNotFoundError(f"{kind} week {week} under {src}")
    return hits[0]


def build_week(src: str, week: int) -> str:
    src_p = Path(src)
    inp = normalize_input(pl.read_parquet(find(src_p, "input", week)))
    flips = inp.select("game_id", "play_id", "flipped").unique()
    out = normalize_output(pl.read_parquet(find(src_p, "output", week)), flips)
    out_by = {k: g for k, g in out.group_by(["game_id", "play_id"])}
    plays, keys = [], []
    for (gid, pid), g in inp.group_by(["game_id", "play_id"], maintain_order=True):
        o = out_by.get((gid, pid))
        if o is None:
            continue
        plays.append(encode_play(g, o))
        keys.append((int(gid), int(pid), bool(g["flipped"][0])))
    d = stack(plays)
    d["game_id"] = np.array([k[0] for k in keys], np.int64)
    d["play_id"] = np.array([k[1] for k in keys], np.int64)
    d["flipped"] = np.array([k[2] for k in keys], bool)
    d["week"] = np.full(len(keys), week, np.int64)
    TENSORS.mkdir(parents=True, exist_ok=True)
    path = TENSORS / f"week_{week:02d}.npz"
    np.savez_compressed(path, **d)
    return f"week {week}: {len(keys)} plays"


def load_weeks(weeks: list[int]) -> dict[str, np.ndarray]:
    parts = [dict(np.load(TENSORS / f"week_{w:02d}.npz")) for w in weeks]
    return {k: np.concatenate([p[k] for p in parts]) for k in parts[0]}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=str(PARQUET / "prediction"))
    ap.add_argument("--weeks", default="1-18")
    ap.add_argument("--workers", type=int, default=8)
    a = ap.parse_args()
    lo, hi = map(int, a.weeks.split("-"))
    weeks = list(range(lo, hi + 1))
    with ProcessPoolExecutor(a.workers) as ex:
        for msg in ex.map(build_week, [a.src] * len(weeks), weeks):
            print(msg, flush=True)
    (TENSORS / "manifest.json").write_text(json.dumps({"weeks": weeks, "src": a.src}))


if __name__ == "__main__":
    main()
