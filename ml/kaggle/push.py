"""Package model + code as a private Kaggle dataset, push the inference notebook, and
(optionally) submit it to the BDB 2026 Prediction competition.

uv run python kaggle/push.py --models main full_s0 full_s1 [--submit]
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

ML = Path(__file__).resolve().parents[1]
BUILD = ML / "data" / "kaggle_build"
COMP = "nfl-big-data-bowl-2026-prediction"


def kaggle(*args: str, check: bool = True) -> str:
    exe = str(Path(sys.executable).parent / "kaggle")
    r = subprocess.run([exe, *args], capture_output=True, text=True)
    if check and r.returncode:
        raise SystemExit(r.stdout + r.stderr)
    return r.stdout + r.stderr


def username() -> str:
    return json.loads((Path.home() / ".kaggle" / "kaggle.json").read_text())["username"]


def build_dataset(models: list[str], user: str) -> str:
    ds = BUILD / "dataset"
    shutil.rmtree(ds, ignore_errors=True)
    (ds / "ghostsnap_pkg").mkdir(parents=True)
    shutil.copytree(ML / "src" / "ghostsnap", ds / "ghostsnap_pkg" / "ghostsnap",
                    ignore=shutil.ignore_patterns("__pycache__", "ep"))
    for m in models:
        shutil.copy(ML / "artifacts" / f"ghostnet_{m}.pt", ds / f"ghostnet_{m}.pt")
    slug = f"{user}/ghostsnap-model"
    (ds / "dataset-metadata.json").write_text(json.dumps(
        {"title": "ghostsnap-model", "id": slug, "licenses": [{"name": "CC-BY-NC-SA-4.0"}]}))
    exists = "ghostsnap-model" in kaggle("datasets", "list", "--mine", "-s", "ghostsnap-model", check=False)
    if exists:
        print(kaggle("datasets", "version", "-p", str(ds), "-m", "update", "-r", "zip"))
    else:
        print(kaggle("datasets", "create", "-p", str(ds), "-r", "zip"))
    return slug


def build_kernel(user: str, ds_slug: str) -> str:
    kd = BUILD / "kernel"
    shutil.rmtree(kd, ignore_errors=True)
    kd.mkdir(parents=True)
    src = (ML / "kaggle" / "submit_notebook.py").read_text()
    nb = {"cells": [{"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [],
                     "source": src.splitlines(keepends=True)}],
          "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}},
          "nbformat": 4, "nbformat_minor": 5}
    (kd / "ghostsnap-submit.ipynb").write_text(json.dumps(nb))
    slug = f"{user}/ghostsnap-submit"
    (kd / "kernel-metadata.json").write_text(json.dumps({
        "id": slug, "title": "ghostsnap-submit", "code_file": "ghostsnap-submit.ipynb",
        "language": "python", "kernel_type": "notebook", "is_private": True,
        "enable_gpu": True, "enable_internet": False,
        "dataset_sources": [ds_slug], "competition_sources": [COMP], "kernel_sources": []}))
    print(kaggle("kernels", "push", "-p", str(kd)))
    return slug


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", nargs="+", required=True)
    ap.add_argument("--submit", action="store_true")
    ap.add_argument("--version", type=int)
    ap.add_argument("--skip-dataset", action="store_true")
    a = ap.parse_args()
    user = username()
    ds = f"{user}/ghostsnap-model" if a.skip_dataset else build_dataset(a.models, user)
    if a.submit:
        print(kaggle("competitions", "submit", COMP, "-k", f"{user}/ghostsnap-submit",
                     "-v", str(a.version), "-f", "submission.parquet", "-m", "Ghost Snap"))
    else:
        build_kernel(user, ds)


if __name__ == "__main__":
    main()
