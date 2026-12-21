import numpy as np
import polars as pl
import pytest
import torch

from ghostsnap.config import L_IN, T_IN, T_OUT_MAX
from ghostsnap.data.featurize import MODEL_KEYS, featurize, mirror_raw, sample_shift, to_torch
from ghostsnap.data.normalize import normalize_input, normalize_output
from ghostsnap.data.tensorize import encode_play, stack
from ghostsnap.edit import apply_edit, move_ball
from ghostsnap.models.scene import GhostNet, nll_loss
from ghostsnap.synth import make_week


def _raw(n=6, week=1):
    inp, out = make_week(week, n)
    inp = normalize_input(inp)
    out = normalize_output(out, inp.select("game_id", "play_id", "flipped").unique())
    plays = []
    for (g, p), gi in inp.group_by(["game_id", "play_id"], maintain_order=True):
        go = out.filter((pl.col("game_id") == g) & (pl.col("play_id") == p))
        plays.append(encode_play(gi, go))
    return stack(plays)


def _t(d):
    return to_torch(d, np.arange(len(d["seq_in"])), torch.device("cpu"))


def test_normalization_makes_offense_move_right():
    n = normalize_input(make_week(2, 20)[0])
    assert (n["ball_land_x"] > n["los_x"]).all()


def test_raw_shapes_and_padding():
    d = _raw()
    assert d["seq_in"].shape[2] == L_IN
    assert not (d["out_valid"].any(-1) & ~d["pred_mask"]).any()
    # left padding: valid frames are a suffix
    v = d["in_valid"][d["agent_mask"]]
    assert (np.diff(v.astype(int), axis=-1) >= 0).all()


def test_featurize_targets_match_output_at_k0():
    d = _raw()
    f = featurize(_t(d))
    assert f["hist"].shape[1:] == (16, T_IN, 11)
    b, i = np.argwhere(d["pred_mask"])[0]
    nfo = int(d["nfo"][b])
    want = d["xy_out"][b, i, :min(nfo, T_OUT_MAX)] - d["seq_in"][b, i, -1, :2]
    got = f["target"][b, i, :min(nfo, T_OUT_MAX)].numpy()
    assert np.allclose(want, got, atol=1e-4)
    assert f["tmask"][b, i].sum() == min(nfo, T_OUT_MAX)


def test_frame_shift_targets_include_remaining_input():
    d = _raw()
    k = torch.full((len(d["seq_in"]),), 5)
    f = featurize(_t(d), k)
    b, i = np.argwhere(d["pred_mask"])[0]
    want = d["seq_in"][b, i, L_IN - 5:L_IN, :2] - d["seq_in"][b, i, L_IN - 6, :2]
    assert np.allclose(f["target"][b, i, :5].numpy(), want, atol=1e-4)
    assert int(f["nfo_eff"][b]) == int(d["nfo"][b]) + 5
    s = sample_shift(torch.as_tensor(d["n_in"]))
    assert (s <= torch.as_tensor(d["n_in"]) - 2).all()


def test_mirror_involution_and_equivariance():
    b = _t(_raw())
    bb = mirror_raw(mirror_raw(b))
    for k in ("seq_in", "xy_out", "ball_land"):
        assert torch.allclose(b[k], bb[k], atol=1e-3)
    f, fm = featurize(b), featurize(mirror_raw(b))
    for j in (1, 3, 5, 8, 10):  # y-like features flip sign
        assert torch.allclose(f["hist"][..., j], -fm["hist"][..., j], atol=1e-4)
    for j in (0, 2, 4, 7, 9):
        assert torch.allclose(f["hist"][..., j], fm["hist"][..., j], atol=1e-4)


@pytest.mark.parametrize("who", ["defender", "receiver"])
def test_edit_matches_refeaturized_raw(who):
    """apply_edit in feature space == moving the raw track then featurizing."""
    d = _raw()
    b = 0
    roles = d["cats"][b, :, 1]
    side = d["cats"][b, :, 0]
    i = int(np.argmax(roles == 2)) if who == "receiver" else int(np.argmax(side == 2))
    dx, dy = 2.5, -1.5
    f0 = {k: v[b].numpy() for k, v in featurize(_t(d)).items() if v.dim() > 0}
    e = apply_edit({k: f0[k] for k in ("hist", "static", "cats", "agent_mask", "last_pos", "last_vel")},
                   i, dx, dy)
    d2 = {k: v.copy() for k, v in d.items()}
    d2["seq_in"][b, i, :, 0] += dx
    d2["seq_in"][b, i, :, 1] += dy
    f2 = {k: v[b].numpy() for k, v in featurize(_t(d2)).items() if v.dim() > 0}
    m = d["agent_mask"][b]
    assert np.allclose(e["hist"][m], f2["hist"][m], atol=1e-4)
    assert np.allclose(e["static"][m][:, :5], f2["static"][m][:, :5], atol=1e-4)
    assert np.allclose(e["last_pos"][m], f2["last_pos"][m], atol=1e-4)


def test_move_ball_matches_refeaturized_raw():
    d = _raw()
    f0 = {k: v[0].numpy() for k, v in featurize(_t(d)).items() if v.dim() > 0}
    e = move_ball({k: f0[k] for k in ("hist", "glob", "agent_mask")}, 3.0, 2.0)
    d2 = {k: v.copy() for k, v in d.items()}
    d2["ball_land"][0] += [3.0, 2.0]
    f2 = {k: v[0].numpy() for k, v in featurize(_t(d2)).items() if v.dim() > 0}
    m = d["agent_mask"][0]
    assert np.allclose(e["hist"][m], f2["hist"][m], atol=1e-4)
    assert np.allclose(e["glob"], f2["glob"], atol=1e-4)


def test_model_overfits_synthetic_batch():
    torch.manual_seed(0)
    f = featurize(_t(_raw(8)))
    m = GhostNet(d=64, heads=4, layers=2, flow_layers=1)
    opt = torch.optim.Adam(m.parameters(), 2e-3)
    first = None
    for _ in range(150):
        mean, lv, tok, pf = m(*[f[k] for k in MODEL_KEYS])
        loss = nll_loss(mean, lv, f["target"], f["tmask"])
        loss = loss + 0.3 * m.flow_loss(tok, pf, f["agent_mask"], mean, f["target"], f["tmask"].float())
        opt.zero_grad()
        loss.backward()
        opt.step()
        first = first if first is not None else loss.item()
    assert loss.item() < first
    s = m.sample(tok.detach(), pf, f["agent_mask"], mean.detach(), n=3, steps=4)
    assert torch.isfinite(s).all()


def test_conv_decoder_overfits_synthetic_batch():
    torch.manual_seed(0)
    f = featurize(_t(_raw(8)))
    m = GhostNet(d=64, heads=4, layers=2, flow_layers=1, decoder="conv")
    keys = [k for k in MODEL_KEYS]
    with torch.no_grad():  # zero-init head == faded constant-velocity prior
        mean0, _, tok0, _ = m(*[f[k] for k in keys])
        fade = torch.sigmoid(m.decay(tok0)).unsqueeze(2)
        t = torch.arange(1, T_OUT_MAX + 1).float().view(1, 1, -1, 1) / 10.0
        assert torch.allclose(mean0, f["last_vel"].unsqueeze(2) * t * fade, atol=1e-4)
    opt = torch.optim.Adam(m.parameters(), 2e-3)
    first = None
    for _ in range(150):
        mean, lv, tok, pf = m(*[f[k] for k in keys])
        loss = nll_loss(mean, lv, f["target"], f["tmask"])
        loss = loss + 0.3 * m.flow_loss(tok, pf, f["agent_mask"], mean, f["target"], f["tmask"].float())
        opt.zero_grad()
        loss.backward()
        opt.step()
        first = first if first is not None else loss.item()
    assert loss.item() < 0.5 * first
    assert mean.shape == f["target"].shape and lv.shape == f["target"].shape[:3] + (1,)
    assert torch.isfinite(mean).all() and torch.isfinite(lv).all()
    s = m.sample(tok.detach(), pf, f["agent_mask"], mean.detach(), n=3, steps=4)
    assert torch.isfinite(s).all()
