"""Download BDB 2026 data from Kaggle and convert each CSV to Parquet immediately
(CSV deleted afterwards) to keep disk usage low.

Usage: uv run python -m ghostsnap.data.download
Requires ~/.kaggle/kaggle.json (or ~/.kaggle/access_token) and accepted competition rules.
Data: NFL Big Data Bowl 2026, NFL Next Gen Stats, CC BY-NC 4.0.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import polars as pl

from ghostsnap.config import PARQUET, RAW

COMPS = {
    "prediction": "nfl-big-data-bowl-2026-prediction",
    "analytics": "nfl-big-data-bowl-2026-analytics",
}


def _kaggle(*args: str) -> None:
    exe = shutil.which("kaggle") or str(Path(sys.executable).parent / "kaggle")
    subprocess.run([exe, *args], check=True)


def download(name: str) -> Path:
    slug = COMPS[name]
    out = RAW / name
    out.mkdir(parents=True, exist_ok=True)
    if not any(out.glob("*.zip")):
        _kaggle("competitions", "download", "-c", slug, "-p", str(out))
    return next(out.glob("*.zip"))


def zip_to_parquet(zpath: Path, dest: Path) -> list[Path]:
    """Stream each CSV member out of the zip, convert, and delete the temp CSV."""
    dest.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    tmp = dest / "_tmp"
    tmp.mkdir(exist_ok=True)
    with zipfile.ZipFile(zpath) as z:
        for m in z.infolist():
            if m.is_dir():
                continue
            name = Path(m.filename).name
            if name.endswith(".csv"):
                target = dest / name.replace(".csv", ".parquet")
                if target.exists():
                    written.append(target)
                    continue
                csv = Path(z.extract(m, tmp))
                df = pl.read_csv(csv, infer_schema_length=100_000, null_values=["NA", ""])
                df.write_parquet(target, compression="zstd")
                csv.unlink()
                written.append(target)
                print(f"  {name}: {df.height:,} rows -> {target.name}")
            else:
                # keep small non-CSV files (kaggle_evaluation code, README) as-is
                out = dest / "extra" / m.filename
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(z.read(m))
    shutil.rmtree(tmp, ignore_errors=True)
    return written


def download_supplementary() -> Path:
    out = RAW / "analytics"
    out.mkdir(parents=True, exist_ok=True)
    f = "114239_nfl_competition_files_published_analytics_final/supplementary_data.csv"
    _kaggle("competitions", "download", "-c", COMPS["analytics"], "-f", f, "-p", str(out))
    hit = next(p for p in out.rglob("supplementary_data*") if p.is_file())
    dest = PARQUET / "analytics"
    dest.mkdir(parents=True, exist_ok=True)
    if hit.suffix == ".zip":
        return zip_to_parquet(hit, dest)[0]
    df = pl.read_csv(hit, infer_schema_length=100_000, null_values=["NA", ""])
    target = dest / "supplementary_data.parquet"
    df.write_parquet(target, compression="zstd")
    hit.unlink()
    print(f"  supplementary: {df.height:,} rows, {len(df.columns)} cols")
    return target


def main() -> None:
    download_supplementary()
    print("[prediction] downloading")
    z = download("prediction")
    print(f"[prediction] converting {z.name} ({z.stat().st_size // 2**20} MB)")
    zip_to_parquet(z, PARQUET / "prediction")
    print("done")


if __name__ == "__main__":
    main()
