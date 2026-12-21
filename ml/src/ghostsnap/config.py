"""Shared constants. Anything the browser must mirror lives here and is exported to
`artifacts/feature_spec.json` by `build_web_data.py` so TS and Python stay in sync."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]  # .../ml
DATA = ROOT / "data"
RAW = DATA / "raw"
PARQUET = DATA / "parquet"
ARTIFACTS = ROOT / "artifacts"

FIELD_X = 120.0
FIELD_Y = 53.3
FPS = 10

T_IN = 20  # pre-cut frames fed to the model
T_OUT_MAX = 64  # predicted horizon (frames beyond are extrapolated at inference)
MAX_SHIFT = 20  # frame-shift augmentation: cut up to 20 frames before the throw
L_IN = T_IN + MAX_SHIFT  # stored pre-throw window (left-padded)
L_OUT = 94  # max num_frames_output in BDB 2026
N_MAX = 16  # max players per play (BDB26 inputs have ~11-12; predicted players kept first)

# Splits are frozen BEFORE any test evaluation (documented in docs/method.md).
TRAIN_WEEKS = list(range(1, 15))
VAL_WEEKS = [15, 16]
TEST_WEEKS = [17, 18]

ROLES = ["Defensive Coverage", "Targeted Receiver", "Passer", "Other Route Runner"]
POSITIONS = [
    "QB", "RB", "FB", "WR", "TE", "T", "G", "C",
    "DE", "DT", "NT", "OLB", "ILB", "MLB", "LB", "CB", "FS", "SS", "S", "DB",
    "K", "P", "LS",
]

# Per-frame history features (order matters: mirrored in TS encoder).
HIST_FEATURES = ["x_ball", "y_ball", "x_rec", "y_rec", "vx", "vy", "a", "sin_o", "cos_o", "sin_dir", "cos_dir"]
POS_SCALE = 10.0  # yards
VEL_SCALE = 10.0  # yards / s
ACC_SCALE = 10.0  # yards / s^2
HEIGHT_MEAN, HEIGHT_STD = 73.5, 2.6  # inches
WEIGHT_MEAN, WEIGHT_STD = 220.0, 35.0  # lbs
NFO_SCALE = 30.0  # frames
LOS_SCALE = 20.0  # yards

FLOW_SIGMA = 1.0  # yards: scale of deviations modelled by the flow head
