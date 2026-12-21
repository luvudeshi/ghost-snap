# Ghost Snap: Devpost write-up (draft)

> Numbers marked ⟨…⟩ are filled in from the final runs; everything else is verified.

## Inspiration
Every coverage breakdown on film ends with the same argument: *should* that safety have gotten there? Tracking data tells us where players **were**. It doesn't tell us where they **should have been**, or what would have happened if one of them had been two yards deeper when the ball left the quarterback's hand. We wanted a tool that answers both, honestly enough that a coach could act on it.

## What it does
Ghost Snap is a generative "what-if" engine for NFL pass plays, in a cinematic 3D browser app.

- **Ghosts.** For every targeted pass, a model trained on 2023 Next Gen Stats tracking predicts where the targeted receiver and each coverage defender go while the ball is in the air, given the exact state at the throw. Each real player gets a **ghost**: the league-average path from his situation, rendered as a hologram beside him with calibrated uncertainty rings.
- **What-If Lab.** Freeze the play at the throw, drag a defender to a new spot or turn his hips, and the play **re-simulates live in your browser** (~1 s, no server). You see 24 mutually consistent futures as glowing probability clouds and ribbons, and the change in **completion probability**, **interception probability**, **yards if caught** and **expected points (EPA)**.
- **Closing Over Ghost (COG).** For every defender: how much closer (or farther) than his ghost he finished to the catch point, ranked with empirical-Bayes shrinkage and honest intervals.
- **Evidence.** Every claim the app makes is backed by a held-out test, shown in the app itself.

## How we built it
- **Data**: NFL Big Data Bowl 2026 (2023 season, 14,108 targeted passes, 4.9M tracking rows), play context from the BDB 2026 analytics file, expected points fit on nflverse 2016–2022. Weeks 1–14 train, 15–16 validate, **17–18 are a frozen test set**; every play in the app is a test-week play.
- **GhostNet** (3.5M params): a scene transformer over all players with a pairwise geometric attention bias (relative position, velocity, closing speed). A deterministic head predicts each frame's displacement on top of a learned-fade constant-velocity prior, with per-frame uncertainty. A **conditional flow-matching** head samples the *joint* future of all predicted players, projected onto a smooth temporal basis so the samples move like real athletes.
- **Training tricks**: frame-shift augmentation (the throw cut moves up to 2 s earlier, so the model also learns route continuation), mirror augmentation + test-time mirroring, Gaussian NLL with velocity/acceleration matching, EMA weights.
- **Outcome model**: arrival geometry (receiver–ball distance, nearest defenders, closing speed, sideline room, air time) → calibrated P(complete), P(INT), E[yards], then EPA from the expected-points table.
- **Browser inference**: ONNX models run in a Web Worker with ONNX Runtime Web. The edit operations, outcome features, smoothing and EPA were re-implemented in TypeScript and **parity-tested against Python** (23 golden tests).
- **3D**: React Three Fiber with a night-broadcast stadium, wet-turf reflections, bloom, animated CC0 humanoid players, hologram ghost shader, and broadcast / All-22 / sky-cam / defender-POV cameras.

## Results (held-out test weeks 17–18, 1,559 plays)
| | |
|---|---|
| Trajectory RMSE | **0.597 yd** vs 1.645 constant velocity and 1.638 kinematic "run to the ball" baseline (64% lower error) |
| Official Kaggle late submission (BDB 2026 Prediction) | private RMSE **0.548** from a 3-seed ensemble of a larger GhostNet (7.7M params) trained on all 18 weeks (earlier: 0.573, 0.594, first draft 0.723) |
| Uncertainty calibration | conformal 50/80/90% bands cover **50.0 / 80.3 / 90.1%** |
| Sample realism | 99th-percentile sample speed 10.9 yd/s vs 10.0 yd/s real |
| Completion model | Brier **0.122** vs 0.182 separation-only baseline |
| Counterfactual sanity | moving the nearest defender 2 yd closer at the throw lowers P(complete) in **77%** of plays (−10.4 pts on average); 2 yd farther raises it in 75% |
| COG reliability | split-half **0.54** (Spearman–Brown, 345 defenders); forward test: early-season COG does **not** predict completions allowed later (r = 0.00, 95% CI −0.12 to 0.13), so we present COG as a stable *movement* trait, not proven coverage value |

## Challenges
- **Making samples believable.** The raw generative samples jittered frame to frame (implied speeds of 28 yd/s). Projecting deviations onto a low-frequency basis that is anchored at the throw fixed it *and* cut best-of-16 error from 0.56 to 0.31 yd.
- **Running the model in a browser.** Edits are applied directly in the model's input space, in both Python and TypeScript, with golden tests, so the browser never needs the full feature pipeline.
- **Honesty under shrinkage.** Per-defender COG is noisy (the prior is worth about 65 plays), so we shrink, show posterior intervals and report the reliability we actually measured.

## What we learned
A model that is right on average is not enough to support a what-if. It also has to move in the right *direction* when you change the inputs, so we test that directly.

## What's next
Pre-snap editing (alignment and leverage) once full-play tracking is available; coverage-assignment inference; per-team ghost models.

## Built with
Python, PyTorch, Polars, LightGBM, ONNX, ONNX Runtime Web, TypeScript, React, Three.js / React Three Fiber, Vite, Vercel.

## Data & licences
NFL Big Data Bowl 2026 (NFL Next Gen Stats via Kaggle), CC BY-NC 4.0, used non-commercially with attribution; nflverse (CC-BY 4.0); Quaternius Universal Animation Library (CC0). Not affiliated with the NFL.
