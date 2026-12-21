"""Golden fixtures for the TypeScript ports (web/src/model/*.test.ts).

uv run python -m ghostsnap.export_fixtures
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from ghostsnap.config import TEST_WEEKS
from ghostsnap.data.build import load_weeks
from ghostsnap.edit import apply_edit, move_ball
from ghostsnap.ep.table import load_ep_table, pass_outcome_epa
from ghostsnap.eval.predict import features_np
from ghostsnap.models.outcome import actual_arrival, arrival_features

OUT = Path(__file__).resolve().parents[3] / "web" / "src" / "model" / "__fixtures__"
KEYS = ("hist", "static", "cats", "glob", "agent_mask", "last_vel", "last_pos")


def tolist(d):
    return {k: (v.astype(int).tolist() if v.dtype.kind in "bi" else np.round(v.astype(np.float64), 6).tolist())
            for k, v in d.items()}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    d = load_weeks(TEST_WEEKS[:1])
    f = features_np(d, np.arange(3))
    cases = []
    for b in range(3):
        base = {k: f[k][b] for k in KEYS}
        rec = int(np.argmax(base["cats"][:, 1] == 2))
        dfn = int(np.argmax(base["cats"][:, 0] == 2))
        for kind, args in [("edit", (dfn, 2.0, -1.5, None, None)), ("edit", (rec, -1.0, 3.0, None, None)),
                           ("edit", (dfn, 0.5, 0.5, 7.5, 135.0)), ("ball", (4.0, -2.0))]:
            out = apply_edit(base, *args) if kind == "edit" else move_ball(base, *args)
            cases.append({"kind": kind, "args": [None if a is None else a for a in args],
                          "input": tolist(base), "expected": tolist({k: out[k] for k in KEYS})})
    (OUT / "edit_cases.json").write_text(json.dumps(cases))

    fin, prv = actual_arrival(d)
    feats = arrival_features(fin[:5], prv[:5], d["cats"][:5], d["agent_mask"][:5], d["ball_land"][:5],
                             d["los_x"][:5], d["nfo"][:5])
    arr = [{"final": fin[i].tolist(), "prev": prv[i].tolist(), "cats": d["cats"][i].tolist(),
            "mask": d["agent_mask"][i].astype(int).tolist(), "ball": d["ball_land"][i].tolist(),
            "los_x": float(d["los_x"][i]), "nfo": int(d["nfo"][i]), "expected": feats[i].tolist()}
           for i in range(5)]
    (OUT / "arrival_cases.json").write_text(json.dumps(arr))

    load_ep_table()
    epa = [{"args": [dn, tg, yl, pc, pi, g], "expected": pass_outcome_epa(dn, tg, yl, pc, pi, g)}
           for dn, tg, yl, pc, pi, g in [(1, 10, 75, 0.65, 0.025, 11.0), (3, 7, 40, 0.5, 0.03, 9.5),
                                         (4, 2, 3, 0.7, 0.05, 3.2), (2, 15, 90, 0.4, 0.0, 22.0)]]
    (OUT / "epa_cases.json").write_text(json.dumps(epa))
    print("fixtures ->", OUT)


if __name__ == "__main__":
    main()
