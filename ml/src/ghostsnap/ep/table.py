"""Expected Points lookup + pass-outcome expected EPA.

Reads ``ml/artifacts/ep_table.json`` (built by ``ghostsnap.ep.build`` from
nflverse play-by-play 2016-2022, CC-BY 4.0, attribution: the nflverse project,
https://github.com/nflverse/nflverse-data). Override the path with the
``GHOSTSNAP_EP_TABLE`` environment variable.

The browser should mirror ``ep`` and ``pass_outcome_epa`` exactly; this module
is the reference implementation.

Conventions (all from the offense's point of view):

* ``yardline_100``: yards from the opponent's end zone (1..99).
* ``ep(down, ydstogo, yardline_100)``: inputs are clamped -- down to 1..4,
  yardline_100 to 1..99, ydstogo to 1..min(30, yardline_100) (goal-to-go).
* Touchdown value = ``TD_POINTS + KICKOFF_EP`` = 7 - 0.6 = 6.4. ``TD_POINTS`` is
  7 (6 + ~1 PAT). ``KICKOFF_EP`` = -0.6 approximates the scoring team's EP once
  it kicks off (opponent ball after the kick). Note: nflverse's own ``epa``
  convention credits a TD with the full 7 (its EP is "next score", so the
  ensuing kickoff is not netted out); pass ``td_value=7.0`` to match that.
* Interception: the opponent takes over 1st & 10 at the catch point. Air
  yards are unknown, so the catch point is approximated by
  ``yardline_100 - exp_gain_if_complete`` unless ``int_gain`` is supplied
  (e.g. the target depth). No return yardage is modelled. A pick in the end
  zone is a touchback (opponent at its own 20, yardline_100 = 80).
* Incompletion: next down at the same spot; on 4th down it is a turnover on
  downs (opponent 1st & 10 at ``100 - yardline_100``).
* Completion: first down if gain >= ydstogo (ydstogo becomes
  min(10, new yardline)), TD if gain >= yardline_100, otherwise next down; a
  short 4th-down completion is a turnover on downs at the new spot.
  Fractional gains are linearly interpolated between the neighbouring
  integer-yard outcomes so the result is smooth in the expected gain.
* Sacks, penalties, fumbles and safeties are not modelled; ``1 - p_complete -
  p_int`` is treated as incomplete.
"""

from __future__ import annotations

import json
import math
import os
from functools import lru_cache
from pathlib import Path

DEFAULT_TABLE_PATH = Path(__file__).resolve().parents[3] / "artifacts" / "ep_table.json"

TD_POINTS = 7.0
KICKOFF_EP = -0.6
TD_VALUE = TD_POINTS + KICKOFF_EP
TOUCHBACK_YARDLINE_100 = 80


@lru_cache(maxsize=4)
def load_ep_table(path: str | os.PathLike | None = None) -> dict:
    """Load the EP table JSON (cached). Returns the parsed dict."""
    p = Path(path or os.environ.get("GHOSTSNAP_EP_TABLE", DEFAULT_TABLE_PATH))
    with open(p) as f:
        table = json.load(f)
    v = table["values"]
    if len(v) != 4 or len(v[0]) != table["ydstogo_max"] or len(v[0][0]) != 99:
        raise ValueError(f"unexpected EP table shape in {p}")
    return table


def ep(down: int, ydstogo: float, yardline_100: float) -> float:
    """Expected points for the offense in state (down, ydstogo, yardline_100)."""
    table = load_ep_table()
    d = min(max(int(down), 1), 4)
    y = min(max(int(round(yardline_100)), 1), 99)
    t = min(max(int(round(ydstogo)), 1), table["ydstogo_max"], y)
    return table["values"][d - 1][t - 1][y - 1]


def _turnover_value(opp_yardline_100: float) -> float:
    """Offense EP when the opponent gets 1st & 10 at ``opp_yardline_100``."""
    return -ep(1, 10, opp_yardline_100)


def _completion_value_int(
    down: int, ydstogo: int, yardline_100: int, gain: int, td_value: float
) -> float:
    if gain >= yardline_100:
        return td_value
    new_yl = yardline_100 - gain
    if new_yl >= 100:  # pushed back into own end zone: treat as safety-ish
        new_yl = 99
    if gain >= ydstogo:
        return ep(1, min(10, new_yl), new_yl)
    if down < 4:
        return ep(down + 1, ydstogo - gain, new_yl)
    return _turnover_value(100 - new_yl)


def completion_value(
    down: int, ydstogo: int, yardline_100: int, gain: float, td_value: float = TD_VALUE
) -> float:
    """Post-play offense EP after a completion gaining ``gain`` yards (interpolated)."""
    lo = math.floor(gain)
    frac = gain - lo
    v_lo = _completion_value_int(down, ydstogo, yardline_100, lo, td_value)
    if frac == 0:
        return v_lo
    v_hi = _completion_value_int(down, ydstogo, yardline_100, lo + 1, td_value)
    return (1 - frac) * v_lo + frac * v_hi


def interception_value(yardline_100: float, int_gain: float) -> float:
    """Offense EP after an interception at the catch point (no return)."""
    catch_yl = yardline_100 - int_gain
    if catch_yl <= 0:
        return _turnover_value(TOUCHBACK_YARDLINE_100)
    return _turnover_value(100 - catch_yl)


def incompletion_value(down: int, ydstogo: int, yardline_100: int) -> float:
    if down >= 4:
        return _turnover_value(100 - yardline_100)
    return ep(down + 1, ydstogo, yardline_100)


def pass_outcome_epa(
    down: int,
    ydstogo: int,
    yardline_100: int,
    p_complete: float,
    p_int: float,
    exp_gain_if_complete: float,
    *,
    int_gain: float | None = None,
    td_value: float = TD_VALUE,
) -> float:
    """Expected EPA of a pass attempt.

    E[EP after] - EP(now), where
    E[EP after] = p_c * EP(after completion of exp_gain_if_complete)
                + p_int * (-EP(opponent 1st&10 at catch point))
                + (1 - p_c - p_int) * EP(incompletion).
    """
    if not (0 <= p_complete <= 1 and 0 <= p_int <= 1 and p_complete + p_int <= 1 + 1e-9):
        raise ValueError("need 0 <= p_complete, p_int and p_complete + p_int <= 1")
    down = min(max(int(down), 1), 4)
    yardline_100 = min(max(int(round(yardline_100)), 1), 99)
    ydstogo = min(max(int(round(ydstogo)), 1), yardline_100)
    p_inc = max(0.0, 1.0 - p_complete - p_int)
    gain_for_int = exp_gain_if_complete if int_gain is None else int_gain

    after = (
        p_complete
        * completion_value(down, ydstogo, yardline_100, exp_gain_if_complete, td_value)
        + p_int * interception_value(yardline_100, gain_for_int)
        + p_inc * incompletion_value(down, ydstogo, yardline_100)
    )
    return after - ep(down, ydstogo, yardline_100)
