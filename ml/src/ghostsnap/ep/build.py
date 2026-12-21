"""Build the Ghost Snap Expected Points (EP) lookup table.

Data
----
Play-by-play from nflverse (https://github.com/nflverse/nflverse-data), release
tag ``pbp``, seasons 2016-2022. 2023 is deliberately excluded: it is Ghost
Snap's evaluation season.

nflverse data is licensed CC-BY 4.0. Attribution: "Play-by-play data courtesy
of the nflverse project (nflfastR / nflverse-data), CC-BY 4.0,
https://github.com/nflverse/nflverse-data". The ``ep`` target used here is the
nflfastR expected-points model output shipped in that data.

Modelling choices
-----------------
* Target: nflverse ``ep`` (expected value of the next score in the half, from
  the offense's perspective, pre-snap). We distil it onto a 3-feature state
  (down, ydstogo, yardline_100), which averages out the time / timeout / roof /
  era terms that nflfastR conditions on. This is the "neutral situation" EP.
* Rows: regular season, plays from scrimmage with a valid down (play_type in
  pass / run / punt / field_goal -- punts and FGs are kept because EP is a
  pre-snap *state* value and dropping them would bias 4th-down states toward
  go-for-it situations), 1 <= yardline_100 <= 99, and non-garbage / non
  end-of-half situations: qtr 1-4 (no OT), half_seconds_remaining > 120 and
  0.05 <= wp <= 0.95.
* ydstogo is capped at 30.
* LightGBM with monotone constraints: EP is non-increasing in down, ydstogo
  and yardline_100 (holding the others fixed).
* Validation: fit on 2016-2021, MAE vs nflverse ``ep`` on held-out 2022 (same
  filters). The exported table is then refit on all of 2016-2022.
* Table cells with ydstogo > yardline_100 are impossible states; they are
  filled with the goal-to-go value (ydstogo clamped to yardline_100), which
  keeps monotonicity intact.

Run with:  ``uv run python -m ghostsnap.ep.build`` (from ``ml/``).
"""

from __future__ import annotations

import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import lightgbm as lgb
import numpy as np
import polars as pl

ML_ROOT = Path(__file__).resolve().parents[3]
DATA_DIR = ML_ROOT / "data" / "nflverse"
ARTIFACT_PATH = ML_ROOT / "artifacts" / "ep_table.json"

SEASONS = list(range(2016, 2023))  # 2016..2022 inclusive; NOT 2023
HOLDOUT_SEASON = 2022
YDSTOGO_MAX = 30
URL_TMPL = (
    "https://github.com/nflverse/nflverse-data/releases/download/pbp/"
    "play_by_play_{season}.parquet"
)
FEATURES = ["down", "ydstogo", "yardline_100"]
MONOTONE = [-1, -1, -1]
LGB_PARAMS = dict(
    objective="regression",
    n_estimators=600,
    learning_rate=0.03,
    num_leaves=63,
    min_child_samples=40,
    subsample=0.8,
    subsample_freq=1,
    monotone_constraints=MONOTONE,
    monotone_constraints_method="advanced",
    verbose=-1,
    random_state=0,
)
COLUMNS = [
    "season",
    "season_type",
    "play_type",
    "down",
    "ydstogo",
    "yardline_100",
    "qtr",
    "wp",
    "half_seconds_remaining",
    "ep",
]


def download(seasons: list[int] = SEASONS, data_dir: Path = DATA_DIR) -> list[Path]:
    data_dir.mkdir(parents=True, exist_ok=True)
    paths = []
    for s in seasons:
        p = data_dir / f"play_by_play_{s}.parquet"
        if not p.exists() or p.stat().st_size == 0:
            print(f"downloading {s} ...")
            urllib.request.urlretrieve(URL_TMPL.format(season=s), p)
        paths.append(p)
    return paths


def load_training_frame(paths: list[Path]) -> pl.DataFrame:
    df = pl.concat(
        [pl.read_parquet(p, columns=COLUMNS) for p in paths], how="vertical_relaxed"
    )
    return (
        df.filter(
            (pl.col("season_type") == "REG")
            & pl.col("play_type").is_in(["pass", "run", "punt", "field_goal"])
            & pl.col("down").is_between(1, 4)
            & pl.col("ydstogo").is_not_null()
            & pl.col("yardline_100").is_between(1, 99)
            & pl.col("qtr").is_between(1, 4)
            & (pl.col("half_seconds_remaining") > 120)
            & pl.col("wp").is_between(0.05, 0.95)
            & pl.col("ep").is_not_null()
        )
        .with_columns(
            pl.col("down").cast(pl.Int32),
            pl.col("ydstogo").clip(1, YDSTOGO_MAX).cast(pl.Int32),
            pl.col("yardline_100").cast(pl.Int32),
        )
        .select(["season", *FEATURES, "ep"])
    )


def fit(df: pl.DataFrame) -> lgb.LGBMRegressor:
    model = lgb.LGBMRegressor(**LGB_PARAMS)
    model.fit(df.select(FEATURES).to_numpy(), df["ep"].to_numpy())
    return model


def dense_grid() -> np.ndarray:
    """All (down, ydstogo, yardline_100) cells, ydstogo clamped to yardline_100."""
    d, t, y = np.meshgrid(
        np.arange(1, 5), np.arange(1, YDSTOGO_MAX + 1), np.arange(1, 100), indexing="ij"
    )
    t = np.minimum(t, y)
    return np.stack([d.ravel(), t.ravel(), y.ravel()], axis=1)


def predict_table(model: lgb.LGBMRegressor) -> np.ndarray:
    return model.predict(dense_grid()).reshape(4, YDSTOGO_MAX, 99)


def validate(df: pl.DataFrame) -> dict:
    train = df.filter(pl.col("season") != HOLDOUT_SEASON)
    test = df.filter(pl.col("season") == HOLDOUT_SEASON)
    model = fit(train)
    y = test["ep"].to_numpy()
    pred = model.predict(test.select(FEATURES).to_numpy())
    # Baseline: empirical cell mean from train (fallback to global mean).
    cell = train.group_by(FEATURES).agg(pl.col("ep").mean().alias("cell_mean"))
    base = (
        test.join(cell, on=FEATURES, how="left")
        .with_columns(pl.col("cell_mean").fill_null(train["ep"].mean()))["cell_mean"]
        .to_numpy()
    )
    return {
        "holdout_season": HOLDOUT_SEASON,
        "train_rows": train.height,
        "holdout_rows": test.height,
        "holdout_mae": float(np.mean(np.abs(pred - y))),
        "holdout_rmse": float(np.sqrt(np.mean((pred - y) ** 2))),
        "holdout_mae_cell_mean_baseline": float(np.mean(np.abs(base - y))),
        "holdout_mae_const_baseline": float(np.mean(np.abs(train["ep"].mean() - y))),
    }


def main() -> None:
    paths = download()
    df = load_training_frame(paths)
    print(f"training rows (all seasons, filtered): {df.height}")
    metrics = validate(df)
    print(json.dumps(metrics, indent=2))

    model = fit(df)
    values = np.round(predict_table(model), 3)
    out = {
        "meta": {
            "source": "nflverse-data pbp releases (nflfastR ep column), "
            "https://github.com/nflverse/nflverse-data",
            "seasons": SEASONS,
            "license": "CC-BY 4.0 (nflverse); attribution: nflverse project",
            "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "target": "nflverse ep (pre-snap expected next score, offense POV)",
            "filters": "REG; play_type in pass/run/punt/field_goal; qtr 1-4; "
            "half_seconds_remaining>120; 0.05<=wp<=0.95; ydstogo capped at 30",
            "model": "LightGBM, monotone non-increasing in down/ydstogo/yardline_100",
            "impossible_cells": "ydstogo>yardline_100 filled with goal-to-go value",
            "index": "values[down-1][ydstogo-1][yardline_100-1]",
            "train_rows": df.height,
            "validation": metrics,
        },
        "down": [1, 2, 3, 4],
        "ydstogo_max": YDSTOGO_MAX,
        "values": values.tolist(),
    }
    ARTIFACT_PATH.parent.mkdir(parents=True, exist_ok=True)
    ARTIFACT_PATH.write_text(json.dumps(out, separators=(",", ":")))
    print(
        f"wrote {ARTIFACT_PATH} ({ARTIFACT_PATH.stat().st_size / 1024:.1f} KB); "
        f"1st&10 own25={values[0, 9, 74]:.3f}, 1st&goal@2={values[0, 1, 1]:.3f}"
    )


if __name__ == "__main__":
    main()
