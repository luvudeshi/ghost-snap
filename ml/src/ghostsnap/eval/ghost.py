"""Closing Over Ghost (COG).

For every targeted pass, each coverage defender's REAL distance to the catch point when the
ball arrives is compared with his GHOST's: the model's league-average expectation from the
same throw-moment state, produced by an out-of-fold model that never saw that week.

  COG = ghost_dist - real_dist   (yards; positive = closed better than the league ghost)

Per-defender empirical-Bayes shrinkage, play-bootstrap CIs, split-half (odd/even week)
reliability with Spearman-Brown, and a forward test (weeks 1-9 -> 10-18).

uv run python -m ghostsnap.eval.ghost --folds oof_a:1-6 oof_b:7-12 oof_c:13-18
"""

from __future__ import annotations

import argparse
import json

import numpy as np
import polars as pl

from ghostsnap.config import ARTIFACTS, PARQUET
from ghostsnap.data.build import load_weeks
from ghostsnap.eval.predict import load, predict_mean
from ghostsnap.train import parse_weeks

MIN_PLAYS = 20


def ghost_rows(name: str, weeks: list[int]) -> pl.DataFrame:
    d = load_weeks(weeks)
    model = load(name)
    mean, _, last = predict_mean(model, d)
    B, N, T, _ = mean.shape
    rows = []
    for b in range(B):
        nfo = int(d["nfo"][b])
        t = min(nfo, T) - 1
        bl = d["ball_land"][b]
        for i in np.nonzero(d["pred_mask"][b] & (d["cats"][b, :, 0] == 2))[0]:
            if not d["out_valid"][b, i, nfo - 1]:
                continue
            real = d["xy_out"][b, i, nfo - 1]
            ghost = last[b, i] + mean[b, i, t]
            rows.append((int(d["game_id"][b]), int(d["play_id"][b]), int(d["week"][b]),
                         int(d["nfl_ids"][b, i]), float(np.linalg.norm(ghost - bl)),
                         float(np.linalg.norm(real - bl)), float(np.linalg.norm(last[b, i] - bl)), nfo))
    return pl.DataFrame(rows, schema=["game_id", "play_id", "week", "nfl_id", "ghost_dist", "real_dist",
                                      "throw_dist", "nfo"], orient="row")


def eb_shrink(df: pl.DataFrame) -> tuple[pl.DataFrame, dict]:
    g = df.group_by("nfl_id").agg(pl.col("cog").mean().alias("raw"), pl.col("cog").var().alias("var"),
                                  pl.len().alias("n"))
    sigma2 = float(df["cog"].var())  # within-player noise (upper bound)
    big = g.filter(pl.col("n") >= MIN_PLAYS)
    tau2 = max(float(big["raw"].var()) - float((sigma2 / big["n"]).mean()), 1e-4)
    mu = float(df["cog"].mean())
    g = g.with_columns(
        (pl.col("n") / (pl.col("n") + sigma2 / tau2)).alias("weight"),
    ).with_columns(
        (mu + pl.col("weight") * (pl.col("raw") - mu)).alias("cog_shrunk"),
        (1.0 / (pl.col("n") / sigma2 + 1.0 / tau2)).sqrt().alias("se"),  # EB posterior SD
    )
    return g, {"sigma2_within": sigma2, "tau2_between": tau2, "league_mean": mu,
               "prior_plays_equiv": sigma2 / tau2}


def split_half(df: pl.DataFrame) -> dict:
    a = df.filter(pl.col("week") % 2 == 1).group_by("nfl_id").agg(pl.col("cog").mean().alias("a"),
                                                                    pl.len().alias("na"))
    b = df.filter(pl.col("week") % 2 == 0).group_by("nfl_id").agg(pl.col("cog").mean().alias("b"),
                                                                    pl.len().alias("nb"))
    j = a.join(b, on="nfl_id").filter((pl.col("na") >= 10) & (pl.col("nb") >= 10))
    r = float(np.corrcoef(j["a"], j["b"])[0, 1])
    return {"n_players": j.height, "r_half": r, "spearman_brown": 2 * r / (1 + r) if r > -1 else None}


def forward_test(df: pl.DataFrame, labels: pl.DataFrame) -> dict:
    """Does early-season COG predict late-season completion rate when the defender was the
    closest at the throw (i.e. the primary defender)?"""
    first = df.filter(pl.col("week") <= 9).group_by("nfl_id").agg(pl.col("cog").mean().alias("cog_early"),
                                                                    pl.len().alias("n1"))
    late = df.filter(pl.col("week") >= 10).join(labels, on=["game_id", "play_id"])
    prim = late.sort("throw_dist").group_by(["game_id", "play_id"]).first()
    comp = prim.group_by("nfl_id").agg((pl.col("pass_result") == "C").mean().alias("comp_late"),
                                       pl.len().alias("n2"))
    j = first.join(comp, on="nfl_id").filter((pl.col("n1") >= 15) & (pl.col("n2") >= 10))
    if j.height < 10:
        return {"n_players": j.height}
    r = float(np.corrcoef(j["cog_early"], j["comp_late"])[0, 1])
    rng = np.random.default_rng(0)
    boots = []
    x, y = j["cog_early"].to_numpy(), j["comp_late"].to_numpy()
    for _ in range(2000):
        k = rng.integers(0, len(x), len(x))
        boots.append(np.corrcoef(x[k], y[k])[0, 1])
    lo, hi = np.percentile(boots, [2.5, 97.5])
    return {"n_players": j.height, "r": r, "ci95": [float(lo), float(hi)],
            "note": "negative r = defenders who beat their ghost early allow fewer completions later"}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--folds", nargs="+", required=True, help="model:weeks, e.g. oof_a:1-6")
    a = ap.parse_args()
    parts = []
    for spec in a.folds:
        name, wk = spec.split(":")
        parts.append(ghost_rows(name, parse_weeks(wk, [])))
    df = pl.concat(parts).with_columns((pl.col("ghost_dist") - pl.col("real_dist")).alias("cog"))
    df.write_parquet(ARTIFACTS / "cog_rows.parquet")

    inp = pl.scan_parquet(str(PARQUET / "prediction" / "input_2023_w*.parquet"))
    names = inp.select("nfl_id", "player_name", "player_position").unique("nfl_id").collect()
    sup = pl.read_parquet(PARQUET / "analytics" / "supplementary_data.parquet")
    team = df.join(sup.select("game_id", "play_id", "defensive_team"), on=["game_id", "play_id"]) \
        .group_by("nfl_id").agg(pl.col("defensive_team").mode().first().alias("team"))
    g, prior = eb_shrink(df)
    board = g.join(names, on="nfl_id", how="left").join(team, on="nfl_id", how="left") \
        .filter(pl.col("n") >= MIN_PLAYS).sort("cog_shrunk", descending=True)
    rep = {
        "definition": "COG = ghost distance to catch point at arrival - real distance (yards). "
                      "Positive = closed better than the league-average ghost.",
        "n_rows": df.height, "n_defenders": int(g.height), "min_plays_leaderboard": MIN_PLAYS,
        "prior": prior, "split_half": split_half(df),
        "forward_test": forward_test(df, sup.select("game_id", "play_id", "pass_result")),
        "league_mean_cog": float(df["cog"].mean()),
    }
    (ARTIFACTS / "cog_report.json").write_text(json.dumps(rep, indent=1))
    board.select("nfl_id", "player_name", "player_position", "team", "n", "raw", "cog_shrunk", "se") \
        .write_json(ARTIFACTS / "cog_leaderboard.json")
    print(json.dumps(rep, indent=1))
    print(board.head(10))


if __name__ == "__main__":
    main()
