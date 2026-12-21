"""Export GhostNet to two ONNX graphs for in-browser inference (onnxruntime-web):

  encoder.onnx   (hist, static, cats, glob, agent_mask, last_vel) -> (mean, tokens, pf)
  flow_step.onnx (tokens, pf, agent_mask, x, tau) -> v

The browser tiles tokens/pf/mask S times and integrates the flow with Heun steps.
Also writes golden fixtures for the TypeScript parity test.

uv run python -m ghostsnap.export_onnx --name main
"""

from __future__ import annotations

import argparse
import json

import numpy as np
import onnxruntime as ort
import torch
import torch.nn as nn

from ghostsnap.config import ARTIFACTS, T_OUT_MAX
from ghostsnap.data.build import load_weeks
from ghostsnap.eval.predict import features_np
from ghostsnap.models.scene import GhostNet
from ghostsnap.train import IN_KEYS


class Enc(nn.Module):
    def __init__(self, m: GhostNet):
        super().__init__()
        self.m = m

    def forward(self, hist, static, cats, glob, agent_mask, last_vel):
        return self.m(hist, static, cats, glob, agent_mask, last_vel)


class Step(nn.Module):
    def __init__(self, m: GhostNet):
        super().__init__()
        self.m = m

    def forward(self, tokens, pf, agent_mask, x, tau):
        return self.m.flow_velocity(tokens, pf, agent_mask, x, tau)


def load_model(name: str) -> GhostNet:
    ck = torch.load(ARTIFACTS / f"ghostnet_{name}.pt", map_location="cpu", weights_only=False)
    m = GhostNet(**ck["cfg"])
    m.load_state_dict(ck["state"])
    return m.eval()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="main")
    ap.add_argument("--fixture-weeks", default="17")
    a = ap.parse_args()
    m = load_model(a.name)
    out_dir = ARTIFACTS / "onnx"
    out_dir.mkdir(parents=True, exist_ok=True)

    d = load_weeks([int(w) for w in a.fixture_weeks.split(",")])
    f = features_np(d, np.arange(min(3, len(d["seq_in"]))))
    ex = {k: torch.from_numpy(f[k]) for k in IN_KEYS}
    args = tuple(ex[k] for k in IN_KEYS)
    dyn = {k: {0: "B"} for k in IN_KEYS}
    torch.onnx.export(Enc(m), args, out_dir / "encoder.onnx", input_names=IN_KEYS,
                      output_names=["mean", "logvar", "tokens", "pf"], opset_version=17,
                      dynamic_axes={**dyn, "mean": {0: "B"}, "logvar": {0: "B"}, "tokens": {0: "B"},
                                    "pf": {0: "B"}},
                      dynamo=False)
    with torch.no_grad():
        mean, _, tokens, pf = m(*args)
    B, N = tokens.shape[:2]
    x = torch.randn(B, N, T_OUT_MAX * 2)
    tau = torch.full((B,), 0.3)
    s_args = (tokens, pf, ex["agent_mask"], x, tau)
    s_names = ["tokens", "pf", "agent_mask", "x", "tau"]
    torch.onnx.export(Step(m), s_args, out_dir / "flow_step.onnx", input_names=s_names,
                      output_names=["v"], opset_version=17,
                      dynamic_axes={**{k: {0: "B"} for k in s_names}, "v": {0: "B"}}, dynamo=False)

    # parity check python <-> onnxruntime
    se = ort.InferenceSession(str(out_dir / "encoder.onnx"))
    o_mean, _, o_tok, _ = se.run(None, {k: ex[k].numpy() for k in IN_KEYS})
    ss = ort.InferenceSession(str(out_dir / "flow_step.onnx"))
    with torch.no_grad():
        v_ref = m.flow_velocity(*s_args).numpy()
    o_v = ss.run(None, {k: t.numpy() for k, t in zip(s_names, s_args)})[0]
    err = {"mean": float(np.abs(o_mean - mean.numpy()).max()),
           "tokens": float(np.abs(o_tok - tokens.numpy()).max()),
           "v": float(np.abs(o_v - v_ref).max())}
    print("onnx max abs err", err)
    assert max(err.values()) < 1e-3, err

    # golden fixtures for web/src/model parity tests
    fx = {k: ex[k].numpy().tolist() for k in IN_KEYS}
    fx["expected_mean"] = mean.numpy().round(5).tolist()
    (out_dir / "fixtures.json").write_text(json.dumps(fx))
    sizes = {p.name: round(p.stat().st_size / 2**20, 2) for p in out_dir.glob("*.onnx")}
    print("sizes MB", sizes)


if __name__ == "__main__":
    main()
