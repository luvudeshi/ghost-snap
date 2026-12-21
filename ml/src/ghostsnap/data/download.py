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


def main() -> None:
    for name in COMPS:
        print(f"[{name}] downloading")
        z = download(name)
        print(f"[{name}] converting {z.name}")
        zip_to_parquet(z, PARQUET / name)
    # The analytics zip duplicates the input/output CSVs; keep its supplementary only.
    pred_zip = next((RAW / "prediction").glob("*.zip"))
    an_zip = next((RAW / "analytics").glob("*.zip"))
    print("done. zips kept for re-extraction:", pred_zip.stat().st_size // 2**20, "MB +",
          an_zip.stat().st_size // 2**20, "MB")


if __name__ == "__main__":
    main()
