"""Synthetic plays in the exact BDB 2026 CSV schema, for tests and pipeline dry-runs
before real data is available. Physics: receivers run toward the ball landing spot,
defenders chase the receiver with lag; noise added."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import polars as pl


def make_week(week: int, n_plays: int = 40, seed: int = 0) -> tuple[pl.DataFrame, pl.DataFrame]:
    rng = np.random.default_rng(seed + week)
    rows_in, rows_out = [], []
    for p in range(n_plays):
        gid, pid = 2023090000 + week * 100 + p // 10, 50 + p
        direction = "left" if rng.random() < 0.5 else "right"
        los = rng.uniform(25, 95)
        n_in = int(rng.integers(8, 30))
        nfo = int(rng.integers(8, 40))
        bl = np.array([los + rng.uniform(5, 30), rng.uniform(5, 48)])
        players = []
        for k in range(11):
            players.append(("Offense", "Passer" if k == 0 else ("Targeted Receiver" if k == 1 else "Other Route Runner"),
                            "QB" if k == 0 else "WR", k == 1))
        for k in range(11):
            players.append(("Defense", "Defensive Coverage", "CB" if k < 4 else "LB", k < 5))
        for j, (side, role, pos, pred) in enumerate(players):
            nid = 40000 + j
            start = np.array([los + rng.uniform(-8, 12), rng.uniform(3, 50)])
            vel = (bl - start) / np.linalg.norm(bl - start) * rng.uniform(3, 8)
            pos_t = start.copy()
            for f in range(1, n_in + 1):
                pos_t = pos_t + vel * 0.1 + rng.normal(0, 0.03, 2)
                s = float(np.linalg.norm(vel))
                d = float(np.rad2deg(np.arctan2(vel[0], vel[1])) % 360)
                x, y, dd = pos_t[0], pos_t[1], d
                blx, bly = bl
                if direction == "left":  # store in raw (un-normalized) coordinates
                    x, y, dd = 120 - x, 53.3 - y, (d + 180) % 360
                    blx, bly = 120 - bl[0], 53.3 - bl[1]
                rows_in.append(dict(
                    game_id=gid, play_id=pid, player_to_predict=pred, nfl_id=nid, frame_id=f,
                    play_direction=direction,
                    absolute_yardline_number=(120 - los) if direction == "left" else los,
                    player_name=f"P{nid}", player_height="6-1", player_weight=210,
                    player_birth_date="1998-01-01", player_position=pos, player_side=side,
                    player_role=role, x=x, y=y, s=s, a=float(rng.uniform(0, 3)), o=dd, dir=dd,
                    num_frames_output=nfo, ball_land_x=blx, ball_land_y=bly))
            if pred:
                for f in range(1, nfo + 1):
                    toward = bl - pos_t
                    pos_t = pos_t + toward / max(np.linalg.norm(toward), 1) * 0.7 + rng.normal(0, 0.05, 2)
                    x, y = pos_t
                    if direction == "left":
                        x, y = 120 - x, 53.3 - y
                    rows_out.append(dict(game_id=gid, play_id=pid, nfl_id=nid, frame_id=f, x=x, y=y))
    return pl.DataFrame(rows_in), pl.DataFrame(rows_out)


def write_synth(dest: Path, weeks: range = range(1, 19), n_plays: int = 40) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(7)
    sup = []
    for w in weeks:
        i, o = make_week(w, n_plays)
        i.write_parquet(dest / f"input_2023_w{w:02d}.parquet")
        o.write_parquet(dest / f"output_2023_w{w:02d}.parquet")
        for g, p in i.select("game_id", "play_id").unique().iter_rows():
            r = rng.random()
            sup.append(dict(game_id=g, play_id=p, pass_result="C" if r < 0.62 else ("IN" if r < 0.65 else "I"),
                            yards_gained=float(rng.integers(0, 30))))
    pl.DataFrame(sup).write_parquet(dest / "supplementary_data.parquet")
