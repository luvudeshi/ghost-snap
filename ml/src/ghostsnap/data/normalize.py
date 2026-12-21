"""Coordinate normalization: every play is rotated so the offense moves toward +x.

NGS angle convention: 0 deg = +y, clockwise, so the heading unit vector is
(sin(theta), cos(theta)). A left-moving play is rotated 180 deg about the field
centre: x -> 120 - x, y -> 53.3 - y, angles -> angle + 180.
"""

from __future__ import annotations

import numpy as np
import polars as pl

from ghostsnap.config import FIELD_X, FIELD_Y


def parse_height(h: pl.Expr) -> pl.Expr:
    parts = h.cast(pl.Utf8).str.split("-")
    return (parts.list.get(0, null_on_oob=True).cast(pl.Float64, strict=False) * 12
            + parts.list.get(1, null_on_oob=True).cast(pl.Float64, strict=False))


def normalize_input(df: pl.DataFrame) -> pl.DataFrame:
    left = pl.col("play_direction") == "left"
    flip = lambda c, size: pl.when(left).then(size - pl.col(c)).otherwise(pl.col(c))  # noqa: E731
    rot = lambda c: pl.when(left).then((pl.col(c).fill_null(0) + 180) % 360).otherwise(pl.col(c).fill_null(0))  # noqa: E731
    out = df.with_columns(
        flip("x", FIELD_X).alias("x"),
        flip("y", FIELD_Y).alias("y"),
        flip("ball_land_x", FIELD_X).alias("ball_land_x"),
        flip("ball_land_y", FIELD_Y).alias("ball_land_y"),
        flip("absolute_yardline_number", FIELD_X).alias("los_x"),
        rot("o").alias("o"),
        rot("dir").alias("dir"),
        left.alias("flipped"),
        parse_height(pl.col("player_height")).alias("height_in"),
    )
    return out


def normalize_output(out: pl.DataFrame, flips: pl.DataFrame) -> pl.DataFrame:
    """`flips` has columns game_id, play_id, flipped."""
    o = out.join(flips, on=["game_id", "play_id"], how="left")
    return o.with_columns(
        pl.when(pl.col("flipped")).then(FIELD_X - pl.col("x")).otherwise(pl.col("x")).alias("x"),
        pl.when(pl.col("flipped")).then(FIELD_Y - pl.col("y")).otherwise(pl.col("y")).alias("y"),
    )


def unflip_xy(x: np.ndarray, y: np.ndarray, flipped: bool) -> tuple[np.ndarray, np.ndarray]:
    if flipped:
        return FIELD_X - x, FIELD_Y - y
    return x, y
