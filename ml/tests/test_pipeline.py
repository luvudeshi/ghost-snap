import numpy as np
import polars as pl
import torch

from ghostsnap.config import FIELD_Y, T_OUT_MAX
from ghostsnap.data.normalize import normalize_input, normalize_output
from ghostsnap.data.tensorize import encode_play, stack
from ghostsnap.models.scene import GhostNet, det_loss
from ghostsnap.synth import make_week
from ghostsnap.train import IN_KEYS, mirror


def _plays(n=6):
    inp, out = make_week(1, n)
    inp = normalize_input(inp)
    out = normalize_output(out, inp.select("game_id", "play_id", "flipped").unique())
    plays = []
    for (g, p), gi in inp.group_by(["game_id", "play_id"], maintain_order=True):
        go = out.filter((pl.col("game_id") == g) & (pl.col("play_id") == p))
        plays.append(encode_play(gi, go))
    return plays


def test_normalization_makes_offense_move_right():
    inp, _ = make_week(2, 20)
    n = normalize_input(inp)
    # synthetic players run toward a ball landing point downfield of the LOS
    assert (n["ball_land_x"] > n["los_x"]).all()


def test_velocity_consistent_with_displacement():
    inp, _ = make_week(3, 10)
    n = normalize_input(inp).sort(["game_id", "play_id", "nfl_id", "frame_id"])
    g = n.filter((pl.col("play_id") == n["play_id"][0]) & (pl.col("nfl_id") == n["nfl_id"][0]))
    dx = np.diff(g["x"].to_numpy())
    dirs = np.deg2rad(g["dir"].to_numpy()[1:])
    vx = g["s"].to_numpy()[1:] * np.sin(dirs)
    assert np.sign(dx.mean()) == np.sign(vx.mean())


def test_encode_shapes_and_targets():
    ps = _plays()
    d = stack(ps)
    assert d["hist"].shape[1:] == (22, 10, 9)
    assert d["target"].shape[2] == T_OUT_MAX
    assert d["tmask"].sum() > 0
    # only predicted players have targets
    assert not (d["tmask"].any(-1) & ~d["pred_mask"]).any()


def test_mirror_involution():
    d = stack(_plays())
    b = {k: torch.from_numpy(d[k]).float() if d[k].dtype != np.int64 and d[k].dtype != bool
         else torch.from_numpy(d[k]) for k in IN_KEYS + ["target", "tmask"]}
    b2 = mirror(mirror(b))
    for k in ("hist", "static", "glob", "last_vel", "target"):
        assert torch.allclose(b[k], b2[k])
    assert FIELD_Y > 0


def test_model_overfits_synthetic_batch():
    torch.manual_seed(0)
    d = stack(_plays(8))
    b = {k: torch.from_numpy(d[k]) for k in IN_KEYS + ["target", "tmask"]}
    b = {k: v.float() if v.dtype == torch.float64 else v for k, v in b.items()}
    m = GhostNet(d=64, heads=4, layers=2, flow_layers=1)
    opt = torch.optim.Adam(m.parameters(), 2e-3)
    first = None
    for _ in range(120):
        pred, tok, pf = m(*[b[k] for k in IN_KEYS])
        loss = det_loss(pred, b["target"], b["tmask"].float())
        loss = loss + 0.3 * m.flow_loss(tok, pf, b["agent_mask"], pred, b["target"], b["tmask"].float())
        opt.zero_grad()
        loss.backward()
        opt.step()
        first = first if first is not None else loss.item()
    assert float(loss) < first * 0.5
    s = m.sample(tok.detach(), pf, b["agent_mask"], pred.detach(), n=3, steps=4)
    assert s.shape[:2] == (3, len(d["hist"]))
    assert torch.isfinite(s).all()
