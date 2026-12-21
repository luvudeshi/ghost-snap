const CARDS = [
  { k: 'Benchmark', t: 'Kaggle leaderboard RMSE', d: 'Official late-submission score for the deterministic model, placed against the 2026 Big Data Bowl leaderboard.' },
  { k: 'Held-out', t: 'Test weeks 17–18', d: 'Error versus constant-velocity, run-to-ball and nearest-neighbour baselines on weeks never used in training.' },
  { k: 'Calibration', t: 'Do 80% regions cover 80%?', d: 'Conformal coverage of the probability clouds at 50/80/90%, plus reliability diagrams for completion probability.' },
  { k: 'Sanity', t: 'Counterfactual tests', d: 'Mirror invariance, physically plausible speeds, and moving a defender closer never helps the offense on average.' },
  { k: 'Limits', t: 'What this does not claim', d: 'Edits far from the training data are flagged out-of-distribution; results are model estimates, not ground truth.' },
  { k: 'Data', t: 'Sources and licence', d: 'NFL Big Data Bowl 2026 tracking (NFL Next Gen Stats via Kaggle), CC BY-NC 4.0, used non-commercially with attribution.' },
]

/** Placeholder for the Evidence page (metrics arrive from the ML pipeline). */
export default function EvidencePage() {
  return (
    <div className="content">
      <div className="content-inner">
        <span className="eyebrow">Evidence</span>
        <h1>
          Can you <em>trust</em> the ghost?
        </h1>
        <p className="lede">Every claim in Ghost Snap is backed by a held-out test, an external benchmark or an honest limitation. This page will show them in plain language.</p>
        <div className="grid3">
          {CARDS.map((c) => (
            <div key={c.k} className="glass card">
              <span className="eyebrow">{c.k}</span>
              <h3>{c.t}</h3>
              <p>{c.d}</p>
              <div className="skeleton" style={{ marginTop: 16, width: '70%' }} />
            </div>
          ))}
        </div>
        <div className="placeholder-note">Placeholder: numbers are filled from the frozen evaluation report.</div>
      </div>
    </div>
  )
}
