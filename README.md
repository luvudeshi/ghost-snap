# Ghost Snap

**What should every defender have done once the ball was in the air — and what would have happened if they had?**

Ghost Snap is a generative "what-if" engine for NFL pass plays. A scene transformer trained on 2023 Next Gen Stats tracking data predicts where the targeted receiver and every coverage defender go while the ball is in the air, then a flow-matching head samples many plausible, mutually consistent futures. In a cinematic 3D stadium you can:

- **Replay** any held-out 2023 pass with each defender's **ghost** — the league-average path from the same throw-moment state — as a hologram next to the real player.
- **Edit the play at the throw** — drag a defender, change his speed or heading, or move the catch point — and watch the play re-simulate **live in your browser** (ONNX + WebGPU, no server), with Δ completion probability, Δ expected yards and Δ EPA.
- See the **Closing Over Ghost** leaderboard: which defenders consistently beat (or lose to) their ghost, with shrinkage, confidence intervals and reliability tests.
- Check the **Evidence**: held-out test-week accuracy vs baselines, calibrated (conformal) uncertainty, counterfactual sanity tests, and an official Kaggle BDB 2026 leaderboard score.

Method details: [docs/method.md](docs/method.md).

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
cd ../web && npm install && npm run dev
```

## Data & licences
- Tracking data: NFL Big Data Bowl 2026 (NFL Next Gen Stats via Kaggle), **CC BY-NC 4.0** — used non-commercially with attribution. No NFL logos or trademarks are used.
- Expected points: derived from nflverse play-by-play (CC-BY 4.0).
- Code: MIT.

Built for the AQX Sports Analytics Data Bowl 5.0.
