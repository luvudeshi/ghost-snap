"""Train a GhostNet on a Kaggle GPU in parallel with local training.

Uploads the package + preprocessed tensors as a private dataset (`ghostsnap-train`), then
pushes a private GPU notebook that runs `python -m ghostsnap.train <args>` and leaves the
checkpoint in its output. Fetch it with --fetch.

uv run python kaggle/train_remote.py --name big_full_s1 -- --train-weeks 1-18 --val-weeks 17-18 \
    --d 256 --heads 8 --layers 6 --epochs 120 --save-last --seed 1
uv run python kaggle/train_remote.py --name big_full_s1 --fetch
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from push import BUILD, ML, kaggle, username  # noqa: E402

NOTEBOOK = r'''
import glob, os, shutil, subprocess, sys
src = glob.glob("/kaggle/input/**/ghostsnap_pkg", recursive=True)[0]
tens = glob.glob("/kaggle/input/**/tensors/week_01.npz", recursive=True)[0]
root = "/kaggle/working/ml"
shutil.copytree(src, f"{root}/src", dirs_exist_ok=True)
os.makedirs(f"{root}/data", exist_ok=True)
shutil.copytree(os.path.dirname(tens), f"{root}/data/tensors", dirs_exist_ok=True)
os.makedirs(f"{root}/artifacts", exist_ok=True)
env = dict(os.environ, PYTHONPATH=f"{root}/src", PYTHONUNBUFFERED="1")
args = __ARGS__
p = subprocess.run([sys.executable, "-m", "ghostsnap.train", *args], cwd=root, env=env)
shutil.rmtree(f"{root}/data", ignore_errors=True)
shutil.rmtree(f"{root}/src", ignore_errors=True)
for f in glob.glob(f"{root}/artifacts/*"):
    shutil.move(f, "/kaggle/working/")
print("exit", p.returncode)
'''


def push_dataset(user: str) -> str:
    ds = BUILD / "train_dataset"
    shutil.rmtree(ds, ignore_errors=True)
    (ds / "ghostsnap_pkg").mkdir(parents=True)
    shutil.copytree(ML / "src" / "ghostsnap", ds / "ghostsnap_pkg" / "ghostsnap",
                    ignore=shutil.ignore_patterns("__pycache__", "ep"))
    shutil.copytree(ML / "data" / "tensors", ds / "tensors")
    slug = f"{user}/ghostsnap-train"
    (ds / "dataset-metadata.json").write_text(json.dumps(
        {"title": "ghostsnap-train", "id": slug, "licenses": [{"name": "CC-BY-NC-SA-4.0"}]}))
    if "ghostsnap-train" in kaggle("datasets", "list", "--mine", "-s", "ghostsnap-train", check=False):
        print(kaggle("datasets", "version", "-p", str(ds), "-m", "update", "-r", "zip"))
    else:
        print(kaggle("datasets", "create", "-p", str(ds), "-r", "zip"))
    return slug


def push_kernel(user: str, ds: str, name: str, args: list[str]) -> str:
    kd = BUILD / f"train_kernel_{name}"
    shutil.rmtree(kd, ignore_errors=True)
    kd.mkdir(parents=True)
    src = NOTEBOOK.replace("__ARGS__", json.dumps(["--name", name, *args]))
    nb = {"cells": [{"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [],
                     "source": src.strip().splitlines(keepends=True)}],
          "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}},
          "nbformat": 4, "nbformat_minor": 5}
    slug_name = f"ghostsnap-train-{name.replace('_', '-')}"
    (kd / f"{slug_name}.ipynb").write_text(json.dumps(nb))
    slug = f"{user}/{slug_name}"
    (kd / "kernel-metadata.json").write_text(json.dumps({
        "id": slug, "title": slug_name, "code_file": f"{slug_name}.ipynb",
        "language": "python", "kernel_type": "notebook", "is_private": True,
        "enable_gpu": True, "enable_internet": False,
        "dataset_sources": [ds], "competition_sources": [], "kernel_sources": []}))
    print(kaggle("kernels", "push", "-p", str(kd)))
    return slug


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", required=True)
    ap.add_argument("--fetch", action="store_true")
    ap.add_argument("--skip-dataset", action="store_true")
    ap.add_argument("train_args", nargs=argparse.REMAINDER)
    a = ap.parse_args()
    user = username()
    slug = f"{user}/ghostsnap-train-{a.name.replace('_', '-')}"
    if a.fetch:
        out = BUILD / f"train_out_{a.name}"
        shutil.rmtree(out, ignore_errors=True)
        out.mkdir(parents=True)
        print(kaggle("kernels", "output", slug, "-p", str(out)))
        for f in out.glob("*"):
            if f.name.endswith((".pt", ".json")):
                shutil.copy(f, ML / "artifacts" / f.name)
                print("fetched", f.name)
        return
    ds = f"{user}/ghostsnap-train" if a.skip_dataset else push_dataset(user)
    args = [x for x in a.train_args if x != "--"]
    push_kernel(user, ds, a.name, args)


if __name__ == "__main__":
    main()
