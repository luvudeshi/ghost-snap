# Ghost Snap

**What should every defender have done once the ball was in the air — and what would have happened if they had?**

### ▶ Live demo: **[ghost-snap-nine.vercel.app](https://ghost-snap-nine.vercel.app)**
Runs entirely in your browser (no server): 3D replays of held-out 2023 plays and live what-if re-simulation. Best on a laptop/desktop with Chrome, Edge or Safari.

![Moving a linebacker two yards in the What-If Lab and watching the play run again](docs/images/what-if.gif)

Ghost Snap is a generative "what-if" engine for NFL pass plays. A scene transformer trained on 2023 Next Gen Stats tracking data predicts where the targeted receiver and every coverage defender go while the ball is in the air, then a flow-matching head samples many plausible, mutually consistent futures. In a cinematic 3D stadium you can:

- **Replay** any held-out 2023 pass with each defender's **ghost** — the league-average path from the same throw-moment state — as a hologram next to the real player.
- **Edit the play at the throw** — drag a defender, change his speed or heading, or move the catch point — and watch the play re-simulate **live in your browser** (ONNX Runtime Web on WebAssembly, no server), with Δ completion probability, Δ expected yards and Δ EPA.
- See the **Closing Over Ghost** leaderboard: which defenders consistently beat (or lose to) their ghost, with shrinkage, confidence intervals and reliability tests.
- Check the **Evidence**: held-out test-week accuracy vs baselines, calibrated (conformal) uncertainty, counterfactual sanity tests, and an official Kaggle BDB 2026 leaderboard score.

Method details: [docs/method.md](docs/method.md).

## Status (updated 2026-12-21)
| Piece | State |
|---|---|
| Data pipeline (14,108 plays, weeks 1–18) + 20 Python tests | ✅ done |
| GhostNet trajectory model | ✅ held-out test weeks 17–18 (1,559 plays): **RMSE 0.597 yd** vs 1.645 constant velocity, 1.638 kinematic baseline; receiver 0.41, defenders 0.66. Live demo uses this model |
| Outcome model (P complete / INT / yards) | ✅ held-out Brier 0.122 (separation-only baseline: 0.182) |
| Expected-points model (nflverse 2016–22) | ✅ done |
| In-browser inference (ONNX Runtime Web worker) | ✅ live, ~1 s per re-simulation; TS ↔ Python parity tests (21) pass |
| 3D app: Story, Theater, What-If, Ghosts, Evidence | ✅ all five live. Landing page replays a real interception in the 3D stadium with a live telestrator; broadcast-style HUD; What-If leads with Δ completion chance; COG stat board with inline intervals; Evidence page with a one-screen "can you trust it?" summary. Frame cost 4.7 ms at High on an Apple M4 (was 10.9 ms) |
| Official Kaggle BDB 2026 late-submission score | ✅ **private RMSE 0.548** (3-seed ensemble of the larger 7.7M-parameter model trained on all 18 weeks; earlier: 0.573 small ensemble, 0.594 single weeks 1–14 model, 0.723 first draft) |
| Calibrated uncertainty | ✅ adaptive split-conformal: 50/80/90% bands cover 50.0/80.3/90.1% on held-out weeks |
| Physical plausibility of samples | ✅ smooth sample projection: sample speed p99 10.9 yd/s vs 10.0 real (raw flow: 28.9) |
| Counterfactual sanity test | ✅ moving the nearest modelled defender 2 yd closer at the throw lowers P(complete) in 77% of plays (mean −10.4 pts); 2 yd farther raises it in 75% |
| Closing Over Ghost leaderboard | ✅ out-of-fold ghosts (3 week-folds): 31,937 defender-plays, 716 defenders, 379 ranked (≥20 plays). Split-half reliability 0.54 (Spearman–Brown). Forward test is a null: early-season COG does not predict completion rate allowed later (r = 0.00, 95% CI −0.12 to 0.13) |

## Repository
```
ml/    Python (uv): data pipeline, GhostNet, outcome + expected-points models, evaluation, ONNX export, Kaggle notebook
web/   Vite + React Three Fiber app (night-broadcast 3D), in-browser inference worker
docs/  method, limitations
```

## Reproduce
```bash
cd ml
uv sync
uv run python -m ghostsnap.data.download        # needs a Kaggle API key + accepted BDB 2026 rules
uv run python -m ghostsnap.data.build
uv run python -m ghostsnap.ep.build              # expected points from nflverse (2016-2022)
uv run python -m ghostsnap.models.outcome
uv run python -m ghostsnap.train --name main
uv run python -m ghostsnap.eval.report --name main
uv run python -m ghostsnap.export_onnx --name main
uv run python -m ghostsnap.build_web_data --name main
uv run pytest
cd ../web && npm install && npm test && npm run dev
```

### Deploy
The web app is a static site. `web/public/` holds the exported plays (`data/plays/`), ONNX models (`models/`) and the ONNX Runtime WASM files (`ort/`).
```bash
cd web && vercel deploy --prod
```

## Data & licences
- Tracking data: NFL Big Data Bowl 2026 (NFL Next Gen Stats via Kaggle), **CC BY-NC 4.0** — used non-commercially with attribution. No NFL logos or trademarks are used.
- Expected points: derived from nflverse play-by-play (CC-BY 4.0).
- Code: MIT.

Built for the AQX Sports Analytics Data Bowl 5.0.
