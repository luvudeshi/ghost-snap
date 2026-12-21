# Ghost Snap — NFL Big Data Bowl 2026 Prediction inference (late submission).
# Uses the `ghostsnap` package + checkpoints shipped as a private Kaggle dataset.
# Internet OFF. One play per predict() call (kaggle_evaluation API).
import glob
import os
import sys

import numpy as np
import polars as pl
import torch

PKG = glob.glob("/kaggle/input/**/ghostsnap_pkg", recursive=True)
sys.path.insert(0, PKG[0] if PKG else os.path.abspath("../src"))

import kaggle_evaluation.nfl_inference_server  # noqa: E402

from ghostsnap.config import FIELD_X, FIELD_Y, T_OUT_MAX  # noqa: E402
from ghostsnap.data.featurize import to_torch  # noqa: E402
from ghostsnap.data.normalize import normalize_input  # noqa: E402
from ghostsnap.data.tensorize import encode_play, stack  # noqa: E402
from ghostsnap.models.scene import GhostNet  # noqa: E402
from ghostsnap.train import predict_batch  # noqa: E402

DEV = torch.device("cuda" if torch.cuda.is_available() else "cpu")
MODELS = []
for ck_path in sorted(glob.glob("/kaggle/input/**/ghostnet_*.pt", recursive=True)):
    ck = torch.load(ck_path, map_location=DEV, weights_only=False)
    m = GhostNet(**ck["cfg"]).to(DEV).eval()
    m.load_state_dict(ck["state"])
    MODELS.append(m)
print(f"loaded {len(MODELS)} models on {DEV}")


def predict(test: pl.DataFrame, test_input: pl.DataFrame) -> pl.DataFrame:
    inp = normalize_input(test_input)
    flipped = bool(inp["flipped"][0])
    raw = stack([encode_play(inp)])
    b = to_torch(raw, np.array([0]), DEV)
    means = []
    for m in MODELS:
        mean, _, f = predict_batch(m, b, tta=True)
        means.append(mean[0].cpu().numpy())
    disp = np.mean(means, 0)  # [N,T,2]
    last = f["last_pos"][0].cpu().numpy()
    traj = last[:, None, :] + disp  # [N,T,2] normalized coords
    idx = {int(n): i for i, n in enumerate(raw["nfl_ids"][0]) if n}
    xs, ys = [], []
    for nid, fr in zip(test["nfl_id"].to_list(), test["frame_id"].to_list()):
        i = idx.get(int(nid))
        if i is None:
            xs.append(np.nan)
            ys.append(np.nan)
            continue
        t = int(fr) - 1
        if t < T_OUT_MAX:
            p = traj[i, t]
        else:  # extrapolate beyond the model horizon with the final velocity
            v = traj[i, -1] - traj[i, -2]
            p = traj[i, -1] + v * (t - T_OUT_MAX + 1)
        xs.append(float(p[0]))
        ys.append(float(p[1]))
    x, y = np.array(xs), np.array(ys)
    if flipped:
        x, y = FIELD_X - x, FIELD_Y - y
    x = np.nan_to_num(np.clip(x, 0, FIELD_X), nan=60.0)
    y = np.nan_to_num(np.clip(y, 0, FIELD_Y), nan=26.65)
    return pl.DataFrame({"x": x, "y": y})


inference_server = kaggle_evaluation.nfl_inference_server.NFLInferenceServer(predict)
if os.getenv("KAGGLE_IS_COMPETITION_RERUN"):
    inference_server.serve()
else:
    # competition data mounts at /kaggle/input/<slug>/ or /kaggle/input/competitions/<slug>/
    comp = [os.path.dirname(p) for p in glob.glob("/kaggle/input/**/nfl-big-data-bowl-2026-prediction/test.csv",
                                                    recursive=True)]
    inference_server.run_local_gateway((comp[0] + "/",))
