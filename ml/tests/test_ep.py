import numpy as np
import pytest

from ghostsnap.ep.table import (
    TD_VALUE,
    ep,
    load_ep_table,
    pass_outcome_epa,
)


@pytest.fixture(scope="module")
def values():
    return np.asarray(load_ep_table()["values"])


def test_table_shape_and_meta():
    t = load_ep_table()
    assert t["down"] == [1, 2, 3, 4]
    assert t["ydstogo_max"] == 30
    v = np.asarray(t["values"])
    assert v.shape == (4, 30, 99)
    assert np.isfinite(v).all()
    for k in ("source", "seasons", "license", "built_at"):
        assert k in t["meta"]
    assert 2023 not in t["meta"]["seasons"]


def test_monotone_everywhere(values):
    eps = 1e-9
    # EP non-increasing as yardline_100 grows (further from opponent end zone)
    assert (np.diff(values, axis=2) <= eps).all()
    # non-increasing in ydstogo and down
    assert (np.diff(values, axis=1) <= eps).all()
    assert (np.diff(values, axis=0) <= eps).all()


def test_monotone_spot_checks():
    assert ep(1, 10, 20) > ep(1, 10, 50) > ep(1, 10, 80)
    assert ep(1, 10, 50) > ep(2, 10, 50) > ep(3, 10, 50) > ep(4, 10, 50)
    assert ep(3, 1, 40) > ep(3, 10, 40)


def test_sanity_values():
    assert 0.5 <= ep(1, 10, 75) <= 1.2
    assert 5.0 <= ep(1, 2, 2) <= 6.0
    assert ep(1, 10, 99) < 0  # backed up at own 1


def test_clamping_and_impossible_cells():
    assert ep(1, 10, 5) == ep(1, 5, 5)  # goal-to-go
    assert ep(2, 45, 80) == ep(2, 30, 80)
    assert ep(0, 10, 75) == ep(1, 10, 75)


def test_pass_epa_increases_with_completion_prob():
    for state in [(1, 10, 75), (3, 7, 40), (2, 5, 12), (4, 3, 60)]:
        lo = pass_outcome_epa(*state, p_complete=0.4, p_int=0.03, exp_gain_if_complete=9.0)
        hi = pass_outcome_epa(*state, p_complete=0.8, p_int=0.03, exp_gain_if_complete=9.0)
        assert hi > lo, state


def test_pass_epa_components():
    # Certain TD
    assert pass_outcome_epa(1, 10, 20, 1.0, 0.0, 25.0) == pytest.approx(TD_VALUE - ep(1, 10, 20))
    # Certain incompletion on 1st down = drop to 2nd & 10
    assert pass_outcome_epa(1, 10, 75, 0.0, 0.0, 8.0) == pytest.approx(ep(2, 10, 75) - ep(1, 10, 75))
    # Incomplete on 4th = turnover on downs
    assert pass_outcome_epa(4, 5, 60, 0.0, 0.0, 8.0) == pytest.approx(-ep(1, 10, 40) - ep(4, 5, 60))
    # Interceptions hurt; more expected gain helps
    base = pass_outcome_epa(1, 10, 75, 0.6, 0.0, 8.0)
    assert pass_outcome_epa(1, 10, 75, 0.6, 0.1, 8.0) < base
    assert pass_outcome_epa(1, 10, 75, 0.6, 0.0, 15.0) > base
    # Typical 1st&10 pass with league-average-ish inputs is roughly EPA-neutral
    assert -0.6 < pass_outcome_epa(1, 10, 75, 0.65, 0.025, 11.0) < 0.6


def test_pass_epa_smooth_in_gain():
    a = pass_outcome_epa(2, 8, 50, 0.6, 0.02, 7.5)
    b = pass_outcome_epa(2, 8, 50, 0.6, 0.02, 7.0)
    c = pass_outcome_epa(2, 8, 50, 0.6, 0.02, 8.0)
    assert min(b, c) <= a <= max(b, c)


def test_pass_epa_rejects_bad_probs():
    with pytest.raises(ValueError):
        pass_outcome_epa(1, 10, 75, 0.9, 0.2, 8.0)
