import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
// docs/method.md is the single source for the limitations list (bundled at build time).
import methodMd from '../content/method.md?raw'
import { type CogReport, type KaggleReport, type OutcomeReport, type Report, fmt, int, isNum, metricName, pct, signed, useModelJson } from '../data/reports'
import { FORWARD_TEST_QUESTION, forwardTestSummary, latestSubmission, modelMatches } from '../lib/evidence'
import { inlineSpans, sectionBullets } from '../lib/markdown'
import { reliabilityWord } from '../lib/leaderboard'
import { C } from '../ui/charts/chartKit'
import { type BarRow, type CoverageRow, CoverageChart, GroupedBars, HBars, type LinePoint, Meter, NumberLine, ReliabilityDiagram } from '../ui/charts/Charts'

const LIMITS = sectionBullets(methodMd, 'What this does not claim')

const byHorizon = (a: string, b: string) => parseFloat(a) - parseFloat(b)
const horizonLabel = (k: string) => k.replace('-', '–')

export default function EvidencePage() {
  const rep = useModelJson<Report>('report.json')
  const out = useModelJson<OutcomeReport>('outcome_report.json')
  const kag = useModelJson<KaggleReport>('kaggle.json')
  const cog = useModelJson<CogReport>('cog_report.json')
  const r = rep.data
  const errors = [rep.error, out.error, kag.error, cog.error].filter(Boolean)

  return (
    <div className="content">
      <div className="content-inner">
        <span className="eyebrow">Evidence</span>
        <h1>
          Can you <em>trust</em> the ghost?
        </h1>
        <p className="lede">
          Every number on this page is read live from the evaluation files the training pipeline writes. Each one comes from weeks the model never saw, from an external
          benchmark, or from an automated sanity check, and the weak spots are shown next to the strong ones.
        </p>
        {r && (
          <div className="chips meta-chips">
            {r.model && <span className="chip">Model: {r.model}</span>}
            {r.model !== 'final' && <span className="chip warn">Interim numbers</span>}
            {r.test_weeks && <span className="chip">Test weeks {r.test_weeks.join(', ')}</span>}
            {isNum(r.n_test_plays) && <span className="chip">{int(r.n_test_plays)} test plays</span>}
            {isNum(r.n_test_points) && <span className="chip">{int(r.n_test_points)} player-frames</span>}
          </div>
        )}
        {errors.length > 0 && <div className="callout bad">Some evaluation files could not be loaded: {errors.join('; ')}</div>}
        {rep.loading && <div className="glass card skeleton-card"><div className="skeleton" style={{ width: '60%' }} /></div>}

        {kag.data && <KaggleSection k={kag.data} reportModel={r?.model} />}
        {r && <AccuracySection r={r} />}
        {r && <UncertaintySection r={r} />}
        {out.data && <OutcomeSection o={out.data} />}
        {r?.counterfactual && <CounterfactualSection cf={r.counterfactual} />}
        {cog.data && <CogSection c={cog.data} />}

        <Section eyebrow="Limits" title="What this does not claim">
          {LIMITS.length ? (
            <ul className="limits">
              {LIMITS.map((l, i) => (
                <li key={i}>
                  <Inline s={l} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="fine">See docs/method.md.</p>
          )}
          <Weaknesses r={r} c={cog.data} k={kag.data} />
        </Section>

        <Section eyebrow="Data" title="Sources and licence">
          <p className="body">
            NFL Big Data Bowl 2026 player tracking (NFL Next Gen Stats, via Kaggle), used non-commercially with attribution under CC BY-NC 4.0. No NFL marks are used. The 3D
            athlete is the CC0 Universal Animation Library by Quaternius.
          </p>
        </Section>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ parts */

function Section({ eyebrow, title, lede, children }: { eyebrow: string; title: string; lede?: ReactNode; children: ReactNode }) {
  return (
    <section className="ev-section">
      <span className="eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      {lede && <p className="body">{lede}</p>}
      {children}
    </section>
  )
}

function Panel({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="glass card panel-card">
      <h3>{title}</h3>
      {children}
      {note && <p className="fine">{note}</p>}
    </div>
  )
}

function Tile({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: 'warn' | 'good' }) {
  return (
    <div className={`glass tile ${tone ?? ''}`}>
      <span className="eyebrow">{k}</span>
      <b>{v}</b>
      {sub && <small>{sub}</small>}
    </div>
  )
}

function Inline({ s }: { s: string }) {
  return (
    <>
      {inlineSpans(s).map((p, i) => (p.em ? <em key={i}>{p.text}</em> : p.strong ? <b key={i}>{p.text}</b> : p.code ? <code key={i}>{p.text}</code> : <span key={i}>{p.text}</span>))}
    </>
  )
}

/* ----------------------------------------------------------------- Kaggle */

function KaggleSection({ k, reportModel }: { k: KaggleReport; reportModel?: string }) {
  const ref = k.leaderboard_reference ?? {}
  const { latest, previous } = latestSubmission(k.submissions)
  const reportScored = (k.submissions ?? []).some((s) => isNum(s.private_rmse) && modelMatches(s.model, reportModel))
  const pts: LinePoint[] = []
  if (isNum(ref.first_place)) pts.push({ key: 'first', label: '#1', value: ref.first_place, note: 'Winning private-leaderboard score' })
  if (isNum(ref.fiftieth_place_approx)) pts.push({ key: 'fifty', label: '#50 (approx.)', value: ref.fiftieth_place_approx, note: 'Approximate 50th-place private score' })
  if (latest) pts.push({ key: 'ours', label: 'Ghost Snap', value: latest.private_rmse!, ours: true, note: `${latest.model ?? 'submission'}${latest.date ? ` · ${latest.date}` : ''}` })
  if (!pts.length) return null
  const gap50 = latest && isNum(ref.fiftieth_place_approx) ? latest.private_rmse! - ref.fiftieth_place_approx : undefined
  const delta = latest && previous ? latest.private_rmse! - previous.private_rmse! : undefined
  return (
    <Section
      eyebrow="External benchmark"
      title="Scored by Kaggle, not by us"
      lede={
        <>
          The trajectory model was submitted to the {k.competition ?? 'Big Data Bowl prediction competition'} as a late submission, so it is scored on the hidden private test set
          but not ranked. The metric is {k.metric ?? 'RMSE'}.
          {isNum(ref.teams) && ` ${int(ref.teams)} teams entered.`}
        </>
      }
    >
      <Panel
        title="Private leaderboard RMSE (yards)"
        note={
          <>
            {latest && (
              <>
                Latest scored submission: <b>{fmt(latest.private_rmse, 4)}</b>
                {latest.model ? ` (${latest.model})` : ''}.{' '}
              </>
            )}
            {previous && isNum(delta) && (
              <>
                {delta < 0 ? 'Down' : delta > 0 ? 'Up' : 'Unchanged'} from {fmt(previous.private_rmse, 4)}
                {previous.model ? ` (${previous.model})` : ''}.{' '}
              </>
            )}
            {isNum(gap50) && gap50 > 0 && <>That is {fmt(gap50, 3)} yd behind the approximate 50th place; this is a single model without ensembling. </>}
            {latest && reportModel && !reportScored && <>The held-out numbers below come from the “{reportModel}” model, which has not been scored on Kaggle yet. </>}
            {k.url && (
              <a href={k.url} target="_blank" rel="noreferrer">
                Competition page ↗
              </a>
            )}
          </>
        }
      >
        <NumberLine points={pts} unit="RMSE" label="Kaggle private RMSE number line" />
      </Panel>
    </Section>
  )
}

/* --------------------------------------------------------------- Accuracy */

function AccuracySection({ r }: { r: Report }) {
  const rm = Object.entries(r.rmse ?? {}).filter((e): e is [string, number] => isNum(e[1]))
  const rows: BarRow[] = rm
    .sort((a, b) => a[1] - b[1])
    .map(([k, v]) => ({ key: k, label: metricName(k), value: v, color: k === 'ghostnet' ? C.model : C.base, note: k === 'ghostnet' ? 'Our model' : 'Baseline' }))
  const g = r.rmse?.ghostnet
  const bestBase = Math.min(...rm.filter(([k]) => k !== 'ghostnet').map(([, v]) => v))
  const role: BarRow[] = Object.entries(r.rmse_by_role ?? {})
    .filter((e): e is [string, number] => isNum(e[1]))
    .map(([k, v]) => ({ key: k, label: metricName(k), value: v, color: C.model }))
  const hz = Object.entries(r.rmse_by_horizon ?? {})
    .filter(([, v]) => isNum(v.ghostnet) && isNum(v.cv))
    .sort(([a], [b]) => byHorizon(a, b))
    .map(([k, v]) => ({ key: k, label: horizonLabel(k), a: v.ghostnet!, b: v.cv!, n: v.n }))
  return (
    <Section
      eyebrow="Held-out accuracy"
      title="Closer to where players really went"
      lede={
        isNum(g) && Number.isFinite(bestBase) ? (
          <>
            On {r.test_weeks ? `weeks ${r.test_weeks.join(' and ')}` : 'held-out weeks'}, GhostNet’s position error is <b>{fmt(g)} yd</b> RMSE against {fmt(bestBase)} yd for the best
            simple baseline, {pct(1 - g / bestBase)} lower.
          </>
        ) : undefined
      }
    >
      <div className="panel-grid">
        {rows.length > 0 && (
          <Panel title="RMSE vs baselines (yards, lower is better)">
            <HBars rows={rows} unit=" yd" label="RMSE by model" />
          </Panel>
        )}
        {role.length > 0 && (
          <Panel title="GhostNet RMSE by role (yards)" note="The targeted receiver runs toward a known ball, so is easier to predict than the defenders reacting to him.">
            <HBars rows={role} unit=" yd" label="RMSE by role" />
          </Panel>
        )}
      </div>
      {hz.length > 0 && (
        <Panel title="Error grows with time after the throw" note="Frames are 0.1 s apart. The label above each pair is how many times lower GhostNet’s error is.">
          <GroupedBars
            groups={hz}
            names={['GhostNet', 'Constant velocity']}
            yLabel="RMSE (yd)"
            xLabel="Frames after the throw"
            label="RMSE by horizon"
            annotate={(x) => `${(x.b / x.a).toFixed(1)}×`}
          />
        </Panel>
      )}
    </Section>
  )
}

/* ------------------------------------------------------------ Uncertainty */

function UncertaintySection({ r }: { r: Report }) {
  const rows: CoverageRow[] = Object.entries(r.conformal ?? {})
    .sort(([a], [b]) => byHorizon(a, b))
    .map(([k, v]) => ({
      key: k,
      label: horizonLabel(k),
      n: v.n_test,
      levels: Object.keys(v)
        .map((kk) => /^coverage(\d+)$/.exec(kk))
        .filter((m): m is RegExpExecArray => !!m && isNum(v[m[0]]))
        .map((m) => ({ nominal: Number(m[1]) / 100, coverage: v[m[0]]!, q: v[`q${m[1]}`] })),
    }))
    .filter((x) => x.levels.length)
  const devs = rows.flatMap((x) => x.levels.map((l) => Math.abs(l.coverage - l.nominal)))
  const maxDev = devs.length ? Math.max(...devs) : undefined
  const s = r.samples ?? {}
  const p = r.plausibility ?? {}
  const speedRows = ([
    isNum(p.real_speed_p99) && { key: 'r99', label: 'Real players · 99th pct', value: p.real_speed_p99, color: C.neutral },
    isNum(p.sample_speed_p99) && { key: 's99', label: 'Sampled ghosts · 99th pct', value: p.sample_speed_p99, color: C.base },
    isNum(p.real_speed_max) && { key: 'rmax', label: 'Real players · max', value: p.real_speed_max, color: C.neutral },
    isNum(p.sample_speed_max) && { key: 'smax', label: 'Sampled ghosts · max', value: p.sample_speed_max, color: C.base },
  ] as Array<BarRow | false>).filter((x): x is BarRow => !!x)
  const ratio = isNum(p.sample_speed_p99) && isNum(p.real_speed_p99) ? p.sample_speed_p99 / p.real_speed_p99 : undefined
  return (
    <Section
      eyebrow="Uncertainty"
      title="Do the clouds mean what they say?"
      lede="The probability clouds are calibrated with split conformal prediction on held-out plays: an 80% region should contain the real player 80% of the time, at every horizon."
    >
      {rows.length > 0 && (
        <Panel
          title="Coverage of conformal regions vs target"
          note={isNum(maxDev) ? <>Largest gap from target across all horizons and levels: {fmt(maxDev * 100, 1)} percentage points.</> : undefined}
        >
          <CoverageChart rows={rows} label="Conformal coverage by horizon" />
        </Panel>
      )}
      {Object.keys(s).length > 0 && (
        <div className="tiles">
          {isNum(s.minADE16) && <Tile k={`Best of ${s.n_samples ?? 16} samples`} v={`${fmt(s.minADE16)} yd`} sub="minADE: closest sampled path, average error" />}
          {isNum(s.meanADE16) && <Tile k="Average sample" v={`${fmt(s.meanADE16)} yd`} sub="meanADE: how far a typical sample strays" />}
          {isNum(s.ade_det) && <Tile k="Deterministic ghost" v={`${fmt(s.ade_det)} yd`} sub="ADE of the single best-guess path" />}
          {isNum(s.rmse_sample_mean) && <Tile k="Mean of samples" v={`${fmt(s.rmse_sample_mean)} yd`} sub="RMSE of the averaged samples" />}
          {isNum(s.n_plays) && <Tile k="Sample test set" v={int(s.n_plays)} sub="plays scored for sampling" />}
        </div>
      )}
      {speedRows.length > 0 && (
        <Panel
          title="Plausibility: how fast do sampled ghosts run? (yd/s)"
          note={
            isNum(ratio) && ratio > 1.3 ? (
              <span className="warn-text">
                Known weakness: the sampled paths’ 99th-percentile speed is {fmt(ratio, 1)}× what real players reach, so individual samples can jitter at impossible speeds. The
                deterministic ghost and the averaged cloud are unaffected; the sampler needs smoothing or a speed penalty.
              </span>
            ) : isNum(ratio) ? (
              <>Sampled speeds stay within {fmt(ratio, 2)}× of real players at the 99th percentile.</>
            ) : undefined
          }
        >
          <HBars rows={speedRows} unit=" yd/s" digits={1} label="Speed plausibility" />
        </Panel>
      )}
    </Section>
  )
}

/* ---------------------------------------------------------------- Outcome */

function OutcomeSection({ o }: { o: OutcomeReport }) {
  const t = o.test_completion ?? {}
  const brier = ([
    isNum(t.brier) && { key: 'm', label: 'Outcome model', value: t.brier, color: C.model, note: 'Our model' },
    isNum(t.brier_separation_baseline) && { key: 's', label: 'Separation only', value: t.brier_separation_baseline, color: C.base, note: 'Baseline: receiver–defender separation' },
    isNum(t.brier_constant_baseline) && { key: 'c', label: 'Always base rate', value: t.brier_constant_baseline, color: C.base, note: 'Baseline: predict the completion rate every time' },
  ] as Array<BarRow | false>).filter((x): x is BarRow => !!x)
  const bins = (t.reliability ?? []).filter((b) => isNum(b.pred) && isNum(b.obs) && isNum(b.n))
  const ti = o.test_interception
  return (
    <Section
      eyebrow="Outcome model"
      title="Completion probabilities that mean what they say"
      lede="Completion and interception probabilities come from the arrival geometry the ghosts produce. Calibration is checked on the test plays: when the model says 70%, about 70% should be caught."
    >
      <div className="panel-grid">
        {bins.length > 0 && (
          <Panel title="Reliability diagram (test plays)" note="Dot area shows how many plays fall in each probability bin.">
            <ReliabilityDiagram bins={bins} label="Completion reliability diagram" what="completion" />
          </Panel>
        )}
        <div className="stack">
          {brier.length > 0 && (
            <Panel title="Brier score (lower is better)">
              <HBars rows={brier} digits={3} label="Brier score vs baselines" />
            </Panel>
          )}
          <div className="tiles compact">
            {isNum(t.logloss) && <Tile k="Log loss" v={fmt(t.logloss, 3)} />}
            {isNum(t.base_rate) && <Tile k="Completion rate" v={pct(t.base_rate, 1)} />}
            {isNum(o.n_test) && <Tile k="Test plays" v={int(o.n_test)} sub={isNum(o.n_train) ? `${int(o.n_train)} train · ${int(o.n_val)} val` : undefined} />}
            {isNum(ti?.brier) && <Tile k="Interception Brier" v={fmt(ti?.brier, 3)} sub={isNum(ti?.base_rate) ? `base rate ${pct(ti?.base_rate, 1)}` : undefined} />}
            {isNum(o.temperature) && <Tile k="Temperature" v={fmt(o.temperature, 2)} sub="post-hoc calibration on validation" />}
          </div>
        </div>
      </div>
    </Section>
  )
}

/* --------------------------------------------------------- Counterfactual */

const CF_TEXT: Record<string, { title: string; expect: string; sign: number }> = {
  closer: { title: 'Move a defender closer', expect: 'completion probability should fall', sign: -1 },
  farther: { title: 'Move a defender farther away', expect: 'completion probability should rise', sign: 1 },
}

function CounterfactualSection({ cf }: { cf: NonNullable<Report['counterfactual']> }) {
  const entries = Object.entries(cf)
  if (!entries.length) return null
  return (
    <Section
      eyebrow="Sanity"
      title="Counterfactuals move the right way"
      lede="An automated test nudges the nearest defender at the throw and re-runs the ghosts and the outcome model. If the model has learned football rather than noise, the probabilities should move in the expected direction."
    >
      <div className="panel-grid">
        {entries.map(([k, v]) => {
          const t = CF_TEXT[k] ?? { title: metricName(k), expect: 'expected direction', sign: 0 }
          const share = v.share_p_complete_moved_expected_way
          const dp = v.mean_delta_p_complete
          const right = isNum(dp) && t.sign !== 0 ? Math.sign(dp) === t.sign : undefined
          return (
            <Panel key={k} title={t.title} note={isNum(v.n) ? `${int(v.n)} perturbed plays. Expected: ${t.expect}.` : undefined}>
              <div className="cf">
                <div>
                  <span className="eyebrow">Mean change in completion probability</span>
                  <b className={right === false ? 'warn-text' : ''}>
                    {isNum(dp) ? `${signed(dp * 100, 1)} pp` : '—'}
                    {right !== undefined && <span className={`tag ${right ? 'ok' : 'no'}`}>{right ? '✓ expected direction' : '✗ wrong direction'}</span>}
                  </b>
                </div>
                {isNum(share) && (
                  <div>
                    <span className="eyebrow">Plays that moved the expected way</span>
                    <b>{pct(share)}</b>
                    <Meter value={share} label="Share moved the expected way" />
                  </div>
                )}
                {isNum(v.mean_delta_arrival_dist_yd) && (
                  <div>
                    <span className="eyebrow">Change in defender distance at arrival</span>
                    <b>{signed(v.mean_delta_arrival_dist_yd)} yd</b>
                  </div>
                )}
              </div>
            </Panel>
          )
        })}
      </div>
    </Section>
  )
}

/* -------------------------------------------------------------------- COG */

function CogSection({ c }: { c: CogReport }) {
  const sb = c.split_half?.spearman_brown
  const ft = forwardTestSummary(c.forward_test)
  return (
    <Section
      eyebrow="Leaderboard reliability"
      title="Is Closing Over Ghost a stable skill?"
      lede={
        <>
          {c.definition} Before ranking defenders, we check whether the metric repeats: split each defender’s plays into two halves and correlate.
        </>
      }
    >
      <div className="tiles">
        <Tile k="Players in split-half test" v={int(c.split_half?.n_players)} />
        <Tile k="Half-to-half correlation" v={fmt(c.split_half?.r_half, 2)} />
        <Tile k="Full-sample reliability" v={fmt(sb, 2)} sub={isNum(sb) ? `Spearman–Brown · ${reliabilityWord(sb)}` : undefined} tone={isNum(sb) && sb < 0.5 ? 'warn' : 'good'} />
        <Tile k="Shrinkage prior" v={isNum(c.prior?.prior_plays_equiv) ? `${fmt(c.prior?.prior_plays_equiv, 0)} plays` : '—'} sub="of league-average evidence added to each player" />
        <Tile
          k="Forward test"
          v={ft.ran ? `r = ${signed(ft.r, 2)}` : 'Not run yet'}
          sub={ft.ran ? `${int(ft.n)} players · early COG vs later completions allowed (negative = good)` : 'early COG vs later completions allowed'}
          tone={ft.ran ? (ft.direction === 'expected' ? 'good' : 'warn') : undefined}
        />
      </div>
      <p className="body">
        {isNum(sb) && sb < 0.5
          ? 'Reliability is low, so the leaderboard shrinks hard toward the league mean and shows 95% intervals; most defenders cannot be told apart from their ghost.'
          : 'The leaderboard still shrinks toward the league mean and shows 95% intervals.'}{' '}
        <Link to="/ghosts">Open the Ghost Leaderboard →</Link>
      </p>
    </Section>
  )
}

/* ------------------------------------------------------------- Weaknesses */

/** Weak spots derived from the current numbers, so the list stays honest as they change. */
function Weaknesses({ r, c, k }: { r?: Report; c?: CogReport; k?: KaggleReport }) {
  const items: ReactNode[] = []
  const p = r?.plausibility
  if (isNum(p?.sample_speed_p99) && isNum(p?.real_speed_p99) && p.sample_speed_p99 > 1.3 * p.real_speed_p99)
    items.push(<>Sampled paths can move faster than any real player ({fmt(p.sample_speed_p99, 1)} vs {fmt(p.real_speed_p99, 1)} yd/s at the 99th percentile).</>)
  const sb = c?.split_half?.spearman_brown
  if (isNum(sb) && sb < 0.5) items.push(<>Closing Over Ghost has low split-half reliability ({fmt(sb, 2)}), so individual ranks are uncertain.</>)
  if (c) {
    const ft = forwardTestSummary(c.forward_test)
    if (!ft.ran) items.push(<>The forward test of COG has not been run yet. {FORWARD_TEST_QUESTION}</>)
    else if (ft.direction !== 'expected')
      items.push(<>In the forward test, early-season COG did not predict fewer completions allowed later (r = {signed(ft.r, 2)} across {int(ft.n)} players).</>)
  }
  const latest = latestSubmission(k?.submissions).latest?.private_rmse
  const fifty = k?.leaderboard_reference?.fiftieth_place_approx
  if (isNum(latest) && isNum(fifty) && latest > fifty) items.push(<>On the Kaggle benchmark the model is behind the top 50 ({fmt(latest, 3)} vs about {fmt(fifty, 3)} RMSE).</>)
  if (r && r.model !== 'final') items.push(<>These are interim results{r.model ? ` (model “${r.model}”)` : ''} and will change as training finishes.</>)
  if (!items.length) return null
  return (
    <div className="callout warn">
      <b>Weak spots in the current numbers</b>
      <ul>
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  )
}
