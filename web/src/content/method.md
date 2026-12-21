# Ghost Snap — Method

## Question
When the ball leaves the quarterback's hand, where *should* every defender end up — and what is it worth when a real defender does better or worse than that? And if a coach changes one thing at the throw (a safety two yards deeper, a corner with more speed), how do the catch point battle and the play's expected value change?

## Data
- **NFL Big Data Bowl 2026** (NFL Next Gen Stats, via Kaggle), 2023 regular season, weeks 1–18: 14,108 targeted passes, 4.88M pre-throw tracking rows, 563k ball-in-air rows. Licence: CC BY-NC 4.0 (non-commercial; attribution).
- **Play context** from the BDB 2026 Analytics supplementary file (down, distance, pass result, yards gained, coverage).
- **Expected points**: LightGBM fit on nflverse play-by-play 2016–2022 (CC-BY 4.0), monotone in down/distance/field position; 2023 excluded.

## Splits (frozen before any test evaluation)
| Use | Weeks |
|---|---|
| Train | 1–14 |
| Validation (early stopping, conformal calibration, outcome-model temperature) | 15–16 |
| **Test (reported numbers only)** | **17–18** |
Every play shown in the app is a test-week play, so every ghost and sample comes from a model that never trained on it.

## Normalization
Plays are rotated so the offense moves toward +x (x → 120−x, y → 53.3−y, angles +180° for left-moving plays). NGS angles (0° = +y, clockwise) give heading (sin θ, cos θ).

## GhostNet (trajectory model, 3.5M params)
- **Inputs per player** (last 20 pre-throw frames): position relative to the ball landing spot and to the targeted receiver, velocity, acceleration, orientation and direction (sin/cos); role, side, position, height, weight; line-of-scrimmage and sideline geometry; frames until the ball lands.
- **Scene transformer** over players with a learned **pairwise geometric attention bias** (relative position, relative velocity, distance, closing speed).
- **Deterministic head**: displacement for every future frame = learned-fade constant-velocity prior + residual, with a per-frame **log-variance** (heteroscedastic uncertainty).
- **Flow head**: **conditional flow matching** over the *joint* deviation of all predicted players from the mean → mutually consistent stochastic futures (Heun integration, 8–10 steps).
- **Smooth sample projection**: each sampled deviation from the mean is projected onto the first 6 sine modes sin((k−½)π(t+1)/T), which are zero at the throw. Raw flow samples carried frame-to-frame jitter (99th-percentile implied speed 28.9 yd/s vs 9.7 yd/s for real players); after projection it is 10.8 yd/s, and sample accuracy improves too (best-of-16 ADE 0.56 → 0.31 yd, mean ADE 0.98 → 0.77 yd on 300 held-out plays). The same projection runs in Python and in the browser (parity-tested).
- **Decoder ablation**: a Conv1d-over-time decoder that integrates per-frame steps (as in the 1st-place Kaggle solution) trained worse here at every epoch (0.864 vs 0.805 val RMSE at epoch 22), so the per-frame MLP decoder is kept.
- **Training**: Gaussian NLL + auxiliary velocity/acceleration matching; **frame-shift augmentation** (the cut moves up to 20 frames before the throw so the model also learns to predict the rest of the route); y-mirror augmentation and test-time mirroring; RAdam, one-cycle LR, EMA weights.

## Uncertainty you can trust
Displayed uncertainty rings use **adaptive split-conformal prediction**: normalized residuals r/σ̂ on validation weeks, per horizon bucket, give radii with finite-sample coverage guarantees; test-week coverage is reported on the Evidence page.

## Outcome model
At the moment the ball arrives: receiver–ball distance, nearest/second-nearest defender distance to the catch point, defenders within 2/5 yards, closing speed, depth, sideline room, air time → **P(complete), P(interception), E[yards | complete]** (small MLP, temperature-calibrated on validation). The same features are computed from *simulated* arrivals, so edits flow through to completion probability and **ΔEPA** (via the EP table).

## Closing Over Ghost (COG)
For each coverage defender on each targeted pass: **COG = ghost distance − real distance** to the catch point at arrival, where the ghost comes from an **out-of-fold** model (three folds by week). Per-defender **empirical-Bayes shrinkage** (normal–normal model; posterior SD √(1/(n/σ² + 1/τ²)) as the standard error), **split-half reliability** (odd vs even weeks, Spearman-Brown), and a **forward test**: does early-season COG predict late-season completions allowed?

### COG results (2023, out-of-fold)
31,937 defender-plays, 716 defenders, 379 with ≥ 20 plays. Between-player spread is small relative to play-to-play noise (prior worth ~65 plays), so ranks are heavily shrunk. Split-half reliability is 0.54 (Spearman–Brown): COG is a moderately stable trait. The forward test is null: early-season COG does not predict completion rate allowed later (r = 0.00, 95% CI −0.12 to 0.13, 220 defenders). COG measures how a defender *moves* relative to league-average expectation, not proven coverage value.

## Counterfactual sanity checks (automated)
Moving the defender nearest the catch point 2 yards toward it at the throw should, on average, reduce his arrival distance and the completion probability; moving him away should do the opposite. Mirror symmetry and physical plausibility (sample speeds vs real speeds) are also checked. Results are on the Evidence page.

## What this does not claim
- Ghosts are *league-average* expectations given the throw-moment state, not "correct" play; scheme assignments are unobserved.
- What-ifs far from the data the model has seen are flagged and should be read as rough.
- Completion probability is conditional on the arrival geometry; ball placement, catch skill and contact are not modelled.
- Results are on one season (2023) of public tracking data.
- COG has not been shown to predict future completions allowed (forward test null); read it as a movement tendency, not a grade.
