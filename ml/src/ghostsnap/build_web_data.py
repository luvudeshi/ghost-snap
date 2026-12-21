"""Export showcase plays + models + evidence for the web app -> artifacts/web/.

Only TEST-week plays (17-18) are exported, so every ghost/sample shown in the app comes
from a model that never trained on that play.

uv run python -m ghostsnap.build_web_data --name main --n 120
"""

from __future__ import annotations

import argparse
import json
import shutil

import numpy as np
import polars as pl
import torch

from ghostsnap.config import (
    ARTIFACTS,
    FIELD_X,
    FIELD_Y,
    FLOW_SIGMA,
    HIST_FEATURES,
    L_IN,
    PARQUET,
    T_IN,
    T_OUT_MAX,
    TEST_WEEKS,
)
from ghostsnap.data.build import load_weeks
from ghostsnap.data.featurize import MODEL_KEYS
from ghostsnap.data.normalize import normalize_input, normalize_output
from ghostsnap.eval.predict import features_np, load, predict_mean, predict_samples
from ghostsnap.models.outcome import FEATURES

OUT = ARTIFACTS / "web"
R = lambda a, n=2: np.round(np.asarray(a, dtype=np.float64), n).tolist()


def pick_plays(d: dict, sup: pl.DataFrame, n: int, seed: int = 0, featured_per: int = 2) -> np.ndarray:
    keys = pl.DataFrame({"game_id": d["game_id"], "play_id": d["play_id"], "i": np.arange(len(d["game_id"]))})
    j = keys.join(sup, on=["game_id", "play_id"]).filter(pl.col("pass_result").is_in(["C", "I", "IN"]))
    depth = (d["ball_land"][:, 0] - d["los_x"])[j["i"].to_numpy()]
    j = j.with_columns(pl.Series("depth", depth))
    rng = np.random.default_rng(seed)
    picks = set(j.filter(pl.col("pass_result") == "IN")["i"].to_list()[:12])
    picks |= set(j.sort("depth", descending=True)["i"].to_list()[:30])
    rest = [i for i in j["i"].to_list() if i not in picks]
    picks |= set(rng.choice(rest, max(0, n - len(picks)), replace=False).tolist())
    picks = set(sorted(picks)[:n])
    # featured: plays of the leaderboard's top/bottom defenders, so the Ghosts page can link to them
    lb_path = ARTIFACTS / "cog_leaderboard.json"
    if lb_path.exists() and featured_per > 0:
        lb = json.loads(lb_path.read_text())
        ids = [r["nfl_id"] for r in lb[:10] + lb[-10:]]
        ok = set(j["i"].to_list())
        for nid in ids:
            hits = [int(b) for b in np.nonzero(((d["nfl_ids"] == nid) & d["pred_mask"]).any(1))[0] if int(b) in ok]
            picks |= set(hits[:featured_per])
    return np.array(sorted(picks))


def derive_motion(xy: np.ndarray) -> np.ndarray:
    """[T,2] -> [T,5] (x,y,s,o,dir) with speed/heading from finite differences (NGS angles)."""
    v = np.gradient(xy, axis=0) * 10
    s = np.linalg.norm(v, axis=-1)
    d = np.degrees(np.arctan2(v[:, 0], v[:, 1])) % 360
    return np.concatenate([xy, s[:, None], d[:, None], d[:, None]], 1)


def _story_gain(play: dict) -> float:
    """Ghost-to-ball minus real-to-ball (yd) for the modelled defender nearest the catch, if he
    finished within 2.5 yd of it and more than 2 yd from his ghost; else -inf."""
    bl = np.array([play["meta"]["ball_land"]["x"], play["meta"]["ball_land"]["y"]])
    best = None
    for p in play["players"]:
        g = play["ghosts"].get(str(p["nfl_id"]))
        tr = play["tracks"].get(str(p["nfl_id"]))
        if p["side"] != "D" or not p.get("predicted") or not g or not tr:
            continue
        real = next((np.array(f[:2]) for f in reversed(tr) if f), None)
        if real is None:
            continue
        rb, gb, gap = np.linalg.norm(real - bl), np.linalg.norm(np.array(g[-1]) - bl), np.linalg.norm(real - np.array(g[-1]))
        if best is None or rb < best[0]:
            best = (rb, gb, gap)
    if best is None or best[0] >= 2.5 or best[2] <= 2.0:
        return float("-inf")
    return float(best[1] - best[0])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="main")
    ap.add_argument("--n", type=int, default=120)
    ap.add_argument("--samples", type=int, default=16)
    a = ap.parse_args()
    shutil.rmtree(OUT, ignore_errors=True)
    (OUT / "plays").mkdir(parents=True)
    (OUT / "models").mkdir()

    d = load_weeks(TEST_WEEKS)
    sup = pl.read_parquet(PARQUET / "analytics" / "supplementary_data.parquet")
    idx = pick_plays(d, sup, a.n)
    sub = {k: v[idx] for k, v in d.items()}
    model = load(a.name)
    mean, logvar, last = predict_mean(model, sub)
    S = predict_samples(model, sub, n=a.samples, steps=10)
    feats = features_np(sub, np.arange(len(idx)))
    # "Try this": move the modelled defender nearest the catch point 2 yd toward it (same as the
    # counterfactual test); used to order the play list and to pick the Story play.
    from ghostsnap.eval.report import load_outcome, nearest_defender_edit
    outcome = load_outcome().to(next(model.parameters()).device)
    try_this = []
    for j in range(len(idx)):
        outs, i = nearest_defender_edit(model, outcome.cpu(), sub, j, feats, j)
        try_this.append(None if outs is None else
                        {"nfl_id": int(sub["nfl_ids"][j][i]), "dp_complete": round(outs["closer"][0] - outs["base"][0], 4),
                         "d_arrival_yd": round(outs["closer"][1] - outs["base"][1], 2)})

    # full raw tracks (all pre-throw frames, not just the model window)
    raw_in = pl.concat([pl.read_parquet(PARQUET / "prediction" / f"input_2023_w{w:02d}.parquet") for w in TEST_WEEKS])
    raw_out = pl.concat([pl.read_parquet(PARQUET / "prediction" / f"output_2023_w{w:02d}.parquet") for w in TEST_WEEKS])
    keys = pl.DataFrame({"game_id": sub["game_id"], "play_id": sub["play_id"]})
    raw_in = normalize_input(raw_in.join(keys, on=["game_id", "play_id"]))
    raw_out = normalize_output(raw_out.join(keys, on=["game_id", "play_id"]),
                               raw_in.select("game_id", "play_id", "flipped").unique())
    in_by = {k: g for k, g in raw_in.group_by(["game_id", "play_id"])}
    out_by = {k: g for k, g in raw_out.group_by(["game_id", "play_id"])}
    sup_by = {(r["game_id"], r["play_id"]): r for r in sup.iter_rows(named=True)}

    index = []
    story_gain: dict[str, float] = {}
    for j in range(len(idx)):
        gid, pid = int(sub["game_id"][j]), int(sub["play_id"][j])
        gi = in_by[(gid, pid)].sort(["nfl_id", "frame_id"])
        go = out_by.get((gid, pid))
        info = sup_by[(gid, pid)]
        n_in = int(gi["frame_id"].max())
        nfo = int(sub["nfo"][j])
        players, tracks, ghosts = [], {}, {}
        rows = {int(n): i for i, n in enumerate(sub["nfl_ids"][j]) if n}
        for (nid,), g in gi.group_by("nfl_id", maintain_order=True):
            nid = int(nid)
            r0 = g.row(0, named=True)
            pre = g.select("x", "y", "s", "o", "dir").to_numpy()
            frames: list = [None] * (n_in + nfo)
            off = n_in - len(pre)
            for t, row in enumerate(pre):
                frames[off + t] = R(row)
            pred = bool(r0["player_to_predict"])
            if pred and go is not None:
                po = go.filter(pl.col("nfl_id") == nid).sort("frame_id").select("x", "y").to_numpy()
                if len(po):
                    full = np.concatenate([pre[-2:, :2], po], 0)
                    mot = derive_motion(full)[2:]
                    for t, row in enumerate(mot):
                        frames[n_in + t] = R(row)
            tracks[str(nid)] = frames
            i = rows.get(nid)
            if pred and i is not None:
                T = min(nfo, T_OUT_MAX)
                ghosts[str(nid)] = R(last[j, i] + mean[j, i, :T])
            players.append({"nfl_id": nid, "name": r0["player_name"],
                            "side": "O" if r0["player_side"] == "Offense" else "D",
                            "role": r0["player_role"], "position": r0["player_position"],
                            "height_in": None if r0["height_in"] is None else float(r0["height_in"]),
                            "weight": r0["player_weight"], "predicted": pred,
                            "model_row": i})
        samples = []
        for s in range(S.shape[0]):
            samples.append({str(int(sub["nfl_ids"][j][i])): R(last[j, i] + S[s, j, i, :min(nfo, T_OUT_MAX)])
                            for i in np.nonzero(sub["pred_mask"][j])[0]})
        yl_side, yl_num = info["yardline_side"], info["yardline_number"]
        yardline_100 = (100 - yl_num) if yl_side == info["possession_team"] else yl_num
        if yl_num == 50:
            yardline_100 = 50
        play = {
            "meta": {"game_id": gid, "play_id": pid, "description": info["play_description"],
                     "quarter": info["quarter"], "game_clock": info["game_clock"], "down": info["down"],
                     "yards_to_go": info["yards_to_go"], "offense": info["possession_team"],
                     "defense": info["defensive_team"], "pass_result": info["pass_result"],
                     "yards_gained": info["yards_gained"], "epa": info["expected_points_added"],
                     "coverage": info["team_coverage_type"], "route": info["route_of_targeted_receiver"],
                     "yardline_100": yardline_100, "los_x": float(sub["los_x"][j]),
                     "ball_land": {"x": float(sub["ball_land"][j][0]), "y": float(sub["ball_land"][j][1])},
                     "throw_frame": n_in - 1, "num_frames_output": nfo, "fps": 10, "week": int(sub["week"][j])},
            "players": players, "num_frames": n_in + nfo, "tracks": tracks, "ghosts": ghosts,
            "samples": samples,
            "ghost_sigma": {str(int(sub["nfl_ids"][j][i])): R(np.exp(0.5 * logvar[j, i, :min(nfo, T_OUT_MAX), 0]), 3)
                            for i in np.nonzero(sub["pred_mask"][j])[0]},
            "model_inputs": {k: R(feats[k][j], 5) if feats[k].dtype.kind == "f" else feats[k][j].astype(int).tolist()
                             for k in MODEL_KEYS + ["last_pos"]},
            "model_rows": [int(x) for x in sub["nfl_ids"][j]],
        }
        pid_s = f"{gid}_{pid}"
        story_gain[pid_s] = _story_gain(play)
        (OUT / "plays" / f"{pid_s}.json").write_text(json.dumps(play, separators=(",", ":")))
        dist = info["yards_to_go"]
        index.append({"id": pid_s, "title": f"Q{info['quarter']} {info['game_clock']} · {info['down']} & {dist} · "
                                            f"{info['possession_team']} vs {info['defensive_team']}",
                      "description": info["play_description"], "pass_result": info["pass_result"],
                      "depth": round(float(sub["ball_land"][j][0] - sub["los_x"][j]), 1),
                      "coverage": info["team_coverage_type"],
                      "defender_ids": [p["nfl_id"] for p in players if p["side"] == "D"],
                      **({"try_this": try_this[j]} if try_this[j] else {})})
    # order: biggest "Try this" effect first. Story = the downfield pass where the defender at the
    # catch beat his ghost by the most (clear telestrator moment on the landing page).
    index.sort(key=lambda e: (e.get("try_this") or {}).get("dp_complete", 0.0))
    best = max(index, key=lambda e: story_gain.get(e["id"], float("-inf")) if (e.get("depth") or 0) >= 8 else float("-inf"))
    if story_gain.get(best["id"], float("-inf")) > float("-inf"):
        best["story"] = True
    (OUT / "plays" / "index.json").write_text(json.dumps(index, indent=0))

    for f in ("encoder.onnx", "flow_step.onnx", "outcome.onnx"):
        src = ARTIFACTS / "onnx" / f
        if src.exists():
            shutil.copy(src, OUT / "models" / f)
    for f in ("ep_table.json", f"report_{a.name}.json", "cog_report.json", "cog_leaderboard.json",
              "outcome_report.json", f"train_{a.name}.json"):
        src = ARTIFACTS / f
        if src.exists():
            shutil.copy(src, OUT / f.replace(f"_{a.name}", ""))
    spec = {"T_IN": T_IN, "T_OUT": T_OUT_MAX, "L_IN": L_IN, "N_MAX": int(sub["seq_in"].shape[1]),
            "hist_features": HIST_FEATURES, "model_inputs": MODEL_KEYS, "flow_sigma": FLOW_SIGMA,
            "flow_steps": 10, "field": {"x": FIELD_X, "y": FIELD_Y}, "outcome_features": FEATURES,
            "scales": {"pos": 10.0, "vel": 10.0, "los": 20.0, "nfo": 30.0},
            "data_license": "NFL Big Data Bowl 2026 (NFL Next Gen Stats), CC BY-NC 4.0"}
    (OUT / "feature_spec.json").write_text(json.dumps(spec, indent=1))
    size = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file()) / 2**20
    print(f"exported {len(index)} plays, total {size:.1f} MB -> {OUT}")


_ = torch

if __name__ == "__main__":
    main()
