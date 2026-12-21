import { type ReactNode, useMemo } from 'react'
import { Link } from 'react-router-dom'
// docs/method.md is the single source for the method write-up and the limitations list (bundled at build time).
import methodMd from '../content/method.md?raw'
import { type CogReport, type KaggleReport, type OutcomeReport, type Report, fmt, int, isNum, metricName, pct, signed, useModelJson } from '../data/reports'
import { FORWARD_TEST_QUESTION, forwardTestSummary, latestSubmission, modelMatches } from '../lib/evidence'
import { reliabilityWord } from '../lib/leaderboard'
import { type MdBlock, inlineSpans, parseBlocks, sectionBullets } from '../lib/markdown'
import { pooledCoverage } from '../lib/story'
import { C } from '../ui/charts/chartKit'
import { type BarRow, type CoverageRow, CoverageChart, EstimateScale, GroupedBars, HBars, type LinePoint, NumberLine, ReliabilityDiagram } from '../ui/charts/Charts'
import '../ui/data.css'

const LIMITS_HEADING = 'What this does not claim'
const LIMITS = sectionBullets(methodMd, LIMITS_HEADING)

const byHorizon = (a: string, b: string) => parseFloat(a) - parseFloat(b)
const horizonLabel = (k: string) => k.replace('-', '–')
/** "6-10" frames → "0.6–1.0 s" (frames are 0.1 s apart). */
const horizonSeconds = (k: string) => {
  const [a, b] = k.split('-').map(Number)
  return Number.isFinite(a) && Number.isFinite(b) ? `${(a / 10).toFixed(1)}–${(b / 10).toFixed(1)} s` : ''
}
const noteOf = (s: object): string | undefined => {
  const n = (s as { note?: unknown }).note
  return typeof n === 'string' && n.trim() ? n.trim() : undefined
}
const shortModel = (m?: string) => (m ? m.split(' (')[0] : 'submission')
const REAL = 'rgba(242, 237, 227, 0.72)'

type Tone = 'pass' | 'caveat' | 'miss' | 'null' | 'info'
interface Verdict {
  id: string
  test: string
  value: string
  unit?: string
  tone: Tone
  line: ReactNode
}
/** Section numbers, in page order. */
const SECTION_NUM: Record<string, number> = {
  'ev-accuracy': 1,
  'ev-horizon': 2,
  'ev-role': 3,
  'ev-calibration': 4,
  'ev-realism': 5,
  'ev-counterfactual': 6,
  'ev-outcome': 7,
  'ev-kaggle': 8,
  'ev-cog': 9,
}
const TONE_LABEL: Record<Tone, string> = { pass: 'Passes', caveat: 'With a caveat', miss: 'Behind', null: 'Null result', info: 'Context' }

function jump(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  ;(el.querySelector('h2') as HTMLElement | null)?.focus({ preventScroll: true })
}

export default function EvidencePage() {
  const rep = useModelJson<Report>('report.json')
  const out = useModelJson<OutcomeReport>('outcome_report.json')
  const kag = useModelJson<KaggleReport>('kaggle.json')
  const cog = useModelJson<CogReport>('cog_report.json')
  const r = rep.data
  const errors = [rep.error, out.error, kag.error, cog.error].filter(Boolean)
  const m = useMemo(() => derive(r, out.data, kag.data, cog.data), [r, out.data, kag.data, cog.data])

  return (
    <div className="content data-page">
      <div className="content-inner">
        <header className="dp-head ev-head">
          <div>
            <h1 className="dp-title">
              Can you <span className="ghost-word echo" data-text="trust">trust</span>
              <br />
              the ghost?
            </h1>
            <p className="dp-lede">
              Every number here is read live from the files the training pipeline writes, and every one comes from games the model never saw, from Kaggle’s hidden test
              set, or from an automated sanity check. The weak spots are shown next to the strong ones.
            </p>
            {r && (
              <p className="ev-meta">
                {r.model && <span>Model “{r.model}”</span>}
                {r.test_weeks && <span>Test weeks {r.test_weeks.join(' and ')} of 2023</span>}
                {isNum(r.n_test_plays) && <span>{int(r.n_test_plays)} test passes</span>}
                {isNum(r.n_test_points) && <span>{int(r.n_test_points)} player-frames</span>}
                {r.model !== 'final' && <span className="warn">Interim numbers</span>}
              </p>
            )}
          </div>
          {isNum(m.g) && isNum(m.bestBase) && (
            <div className="headline-stat">
              <b className="tele-num">
                {fmt(m.g, 2)}
                <small>yd</small>
              </b>
              <p>
                typical position error on unseen games, <b>{fmt(m.bestBase / m.g, 1)}×</b> smaller than the best simple baseline ({fmt(m.bestBase, 2)} yd).
              </p>
            </div>
          )}
        </header>

        {errors.length > 0 && <div className="dp-alert bad">Some evaluation files could not be loaded: {errors.join('; ')}</div>}
        {rep.loading && <div className="skeleton ev-skel" />}

        {m.verdicts.length > 0 && (
          <section className="verdicts" aria-labelledby="short-answer">
            <h2 className="dp-h2" id="short-answer">
              The short answer
            </h2>
            <ol className="verdict-list">
              {m.verdicts.map((v, i) => (
                <li key={v.id}>
                  <a
                    href={`#${v.id}`}
                    onClick={(e) => {
                      e.preventDefault()
                      jump(v.id)
                    }}
                  >
                    <span className="v-num">{String(SECTION_NUM[v.id] ?? i + 1).padStart(2, '0')}</span>
                    <span className="v-test">{v.test}</span>
                    <span className="v-value">
                      {v.value}
                      {v.unit && <small>{v.unit}</small>}
                    </span>
                    <span className={`v-tag ${v.tone}`}>{TONE_LABEL[v.tone]}</span>
                    <span className="v-line">{v.line}</span>
                  </a>
                </li>
              ))}
            </ol>
          </section>
        )}

        {r && <AccuracySections r={r} start={SECTION_NUM['ev-accuracy']} />}
        {r && <UncertaintySections r={r} start={SECTION_NUM['ev-calibration']} />}
        {r?.counterfactual && <CounterfactualSection cf={r.counterfactual} n={SECTION_NUM['ev-counterfactual']} />}
        {out.data && <OutcomeSection o={out.data} n={SECTION_NUM['ev-outcome']} />}
        {kag.data && <KaggleSection k={kag.data} reportModel={r?.model} n={SECTION_NUM['ev-kaggle']} />}
        {cog.data && <CogSection c={cog.data} n={SECTION_NUM['ev-cog']} />}

        <section className="ev2" id="ev-limits" aria-labelledby="ev-limits-h">
          <div className="ev2-text">
            <h2 className="dp-h2" id="ev-limits-h" tabIndex={-1}>
              What this does not claim
            </h2>
          </div>
          <div className="ev2-body">
            {LIMITS.length ? (
              <ul className="limit-list">
                {LIMITS.map((l, i) => (
                  <li key={i}>
                    <Inline s={l} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dp-fine">See docs/method.md.</p>
            )}
            <Weaknesses r={r} c={cog.data} k={kag.data} />
          </div>
        </section>

        <section className="ev2" id="ev-method" aria-labelledby="ev-method-h">
          <div className="ev2-text">
            <h2 className="dp-h2" id="ev-method-h" tabIndex={-1}>
              How it was built
            </h2>
            <p className="dp-fine">The full method write-up, rendered from docs/method.md.</p>
          </div>
          <MethodDoc md={methodMd} />
        </section>

        <section className="ev2" aria-labelledby="ev-src-h">
          <div className="ev2-text">
            <h2 className="dp-h2" id="ev-src-h">
              Sources and licence
            </h2>
          </div>
          <p className="dp-body">
            NFL Big Data Bowl 2026 player tracking (NFL Next Gen Stats, via Kaggle), used non-commercially with attribution under CC BY-NC 4.0. No NFL marks are used. The 3D
            athlete is the CC0 Universal Animation Library by Quaternius.
          </p>
        </section>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ derive */

function derive(r?: Report, o?: OutcomeReport, k?: KaggleReport, c?: CogReport) {
  const v: Verdict[] = []
  const g = r?.rmse?.ghostnet
  const bases = Object.entries(r?.rmse ?? {}).filter((e): e is [string, number] => e[0] !== 'ghostnet' && isNum(e[1]))
  const bestBase = bases.length ? Math.min(...bases.map(([, x]) => x)) : undefined
  if (isNum(g) && isNum(bestBase))
    v.push({
      id: 'ev-accuracy',
      test: 'Accuracy on unseen games',
      value: fmt(g, 2),
      unit: 'yd',
      tone: g < bestBase ? 'pass' : 'miss',
      line: <>RMSE vs {fmt(bestBase, 2)} yd for the best simple baseline, {pct(1 - g / bestBase)} lower.</>,
    })
  const hz = Object.values(r?.rmse_by_horizon ?? {}).filter((x) => isNum(x.ghostnet) && isNum(x.cv))
  if (hz.length) {
    const ratios = hz.map((x) => x.cv! / x.ghostnet!)
    v.push({
      id: 'ev-horizon',
      test: 'Holds up as the ball hangs',
      value: `${fmt(Math.min(...ratios), 1)}–${fmt(Math.max(...ratios), 1)}×`,
      tone: Math.min(...ratios) > 1 ? 'pass' : 'caveat',
      line: <>lower error than constant velocity in every time bucket after the throw.</>,
    })
  }
  const rt = r?.rmse_by_role?.targeted_receiver
  const rd = r?.rmse_by_role?.defenders
  if (isNum(rt) && isNum(rd))
    v.push({
      id: 'ev-role',
      test: 'Defenders are the hard part',
      value: fmt(rd, 2),
      unit: 'yd',
      tone: 'info',
      line: <>RMSE for defenders, against {fmt(rt, 2)} yd for the targeted receiver.</>,
    })
  const cov80 = pooledCoverage(r?.conformal, 80)
  const maxDev = maxCoverageGap(r)
  if (isNum(cov80))
    v.push({
      id: 'ev-calibration',
      test: 'Uncertainty clouds are honest',
      value: pct(cov80, 1),
      tone: maxDev && maxDev.dev <= 0.05 ? 'pass' : 'caveat',
      line: <>of real positions fell inside the 80% regions{maxDev ? `; every horizon and level is within ${fmt(maxDev.dev * 100, 1)} pp of target` : ''}.</>,
    })
  const p = r?.plausibility
  if (isNum(p?.sample_speed_p99) && isNum(p?.real_speed_p99)) {
    const ratio = p.sample_speed_p99 / p.real_speed_p99
    const overMax = isNum(p.sample_speed_max) && isNum(p.real_speed_max) && p.sample_speed_max > p.real_speed_max
    v.push({
      id: 'ev-realism',
      test: 'Sampled ghosts move like players',
      value: `${fmt(ratio, 2)}×`,
      tone: ratio > 1.3 ? 'miss' : overMax ? 'caveat' : 'pass',
      line: (
        <>
          real players’ 99th-percentile speed.
          {overMax ? ` The fastest sample (${fmt(p.sample_speed_max, 1)} yd/s) still beats the fastest real player (${fmt(p.real_speed_max, 1)}).` : ''}
        </>
      ),
    })
  }
  const cf = r?.counterfactual
  const shares = Object.values(cf ?? {}).map((x) => x.share_p_complete_moved_expected_way).filter(isNum)
  if (shares.length)
    v.push({
      id: 'ev-counterfactual',
      test: 'Moving a defender moves the odds the right way',
      value: shares.map((s) => pct(s)).join(' / '),
      tone: Math.min(...shares) > 0.5 ? 'pass' : 'miss',
      line: <>of test plays moved the expected way when the nearest defender was pushed closer / farther.</>,
    })
  const t = o?.test_completion
  if (isNum(t?.brier)) {
    const bb = [t.brier_separation_baseline, t.brier_constant_baseline].filter(isNum)
    v.push({
      id: 'ev-outcome',
      test: 'Completion chances mean what they say',
      value: fmt(t.brier, 3),
      tone: bb.every((b) => t.brier! < b) ? 'pass' : 'caveat',
      line: <>Brier score{isNum(t.brier_separation_baseline) ? ` vs ${fmt(t.brier_separation_baseline, 3)} for separation alone` : ''} (lower is better).</>,
    })
  }
  const latest = latestSubmission(k?.submissions).latest
  const ref = k?.leaderboard_reference
  if (isNum(latest?.private_rmse))
    v.push({
      id: 'ev-kaggle',
      test: 'Kaggle benchmark, scored by Kaggle',
      value: fmt(latest.private_rmse, 3),
      tone: isNum(ref?.fiftieth_place_approx) && latest.private_rmse > ref.fiftieth_place_approx ? 'miss' : 'pass',
      line: (
        <>
          private RMSE{isNum(ref?.fiftieth_place_approx) ? `; about ${fmt(ref.fiftieth_place_approx, 3)} was 50th place` : ''}
          {isNum(ref?.first_place) ? ` and ${fmt(ref.first_place, 3)} won` : ''}.
        </>
      ),
    })
  const ft = forwardTestSummary(c?.forward_test)
  if (c)
    v.push({
      id: 'ev-cog',
      test: 'Closing Over Ghost predicts completions',
      value: ft.ran ? `r ${signed(ft.r, 2)}` : '—',
      tone: !ft.ran ? 'info' : ft.direction === 'expected' ? 'pass' : 'null',
      line: ft.ran ? <>early-season COG vs completions allowed later. It repeats, but has not been shown to predict.</> : <>Forward test not run yet.</>,
    })
  return { g, bestBase, verdicts: v }
}

/** Largest |coverage − nominal| across horizons and levels. */
function maxCoverageGap(r?: Report): { dev: number; signed: number; horizon: string; level: number; n?: number } | undefined {
  let best: { dev: number; signed: number; horizon: string; level: number; n?: number } | undefined
  for (const [h, v] of Object.entries(r?.conformal ?? {}))
    for (const [k, c] of Object.entries(v)) {
      const mm = /^coverage(\d+)$/.exec(k)
      if (!mm || !isNum(c)) continue
      const d = c - Number(mm[1]) / 100
      if (!best || Math.abs(d) > best.dev) best = { dev: Math.abs(d), signed: d, horizon: h, level: Number(mm[1]), n: v.n_test }
    }
  return best
}

/* ------------------------------------------------------------------ parts */

function Section({ id, n, title, take, caveat, children, wide }: { id: string; n: number; title: string; take?: ReactNode; caveat?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`ev2 ${wide ? 'ev2-wide' : ''}`} id={id} aria-labelledby={`${id}-h`}>
      <div className="ev2-text">
        <span className="ev2-num" aria-hidden>
          {String(n).padStart(2, '0')}
        </span>
        <h2 className="dp-h2" id={`${id}-h`} tabIndex={-1}>
          {title}
        </h2>
        {take && <p className="ev2-take">{take}</p>}
        {caveat && (
          <p className="ev2-caveat">
            <span className="cv-label">Caveat</span> {caveat}
          </p>
        )}
      </div>
      <div className="ev2-body">{children}</div>
    </section>
  )
}

function Fig({ title, children, foot }: { title: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <figure className="ev-fig">
      <figcaption className="ev-cap">{title}</figcaption>
      {children}
      {foot && <div className="ev-foot">{foot}</div>}
    </figure>
  )
}

function Stat({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="statline-item">
      <b>{v}</b>
      <span>{k}</span>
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

/* --------------------------------------------------------------- Accuracy */

function AccuracySections({ r, start }: { r: Report; start: number }) {
  const rm = Object.entries(r.rmse ?? {}).filter((e): e is [string, number] => isNum(e[1]))
  const g = r.rmse?.ghostnet
  const rows: BarRow[] = rm
    .sort((a, b) => a[1] - b[1])
    .map(([k, v]) => ({
      key: k,
      label: k === 'ghostnet' ? 'GhostNet (ours)' : metricName(k),
      value: v,
      color: k === 'ghostnet' ? C.model : C.base,
      extra: k !== 'ghostnet' && isNum(g) ? `${fmt(v / g, 1)}× ours` : undefined,
      note: k === 'ghostnet' ? 'Our model' : 'Simple kinematic baseline, no learning',
    }))
  const bestBase = Math.min(...rm.filter(([k]) => k !== 'ghostnet').map(([, v]) => v))
  const role: BarRow[] = Object.entries(r.rmse_by_role ?? {})
    .filter((e): e is [string, number] => isNum(e[1]))
    .map(([k, v]) => ({ key: k, label: metricName(k), value: v, color: C.model }))
  const roleT = r.rmse_by_role?.targeted_receiver
  const roleD = r.rmse_by_role?.defenders
  const hzE = Object.entries(r.rmse_by_horizon ?? {})
    .filter(([, v]) => isNum(v.ghostnet) && isNum(v.cv))
    .sort(([a], [b]) => byHorizon(a, b))
  const hz = hzE.map(([k, v]) => ({ key: k, label: horizonLabel(k), sub: horizonSeconds(k), a: v.ghostnet!, b: v.cv!, n: v.n }))
  const ratios = hz.map((x) => x.b / x.a)
  const last = hz[hz.length - 1]
  const weeks = r.test_weeks ? `weeks ${r.test_weeks.join(' and ')}` : 'held-out weeks'
  return (
    <>
      {rows.length > 0 && (
        <Section
          id="ev-accuracy"
          n={start}
          title="Closer to where players really went"
          take={
            isNum(g) && Number.isFinite(bestBase) ? (
              <>
                On {weeks}, which it never trained on, GhostNet misses a player’s real position by <b className="ghost-word">{fmt(g)} yd</b> (RMSE), against{' '}
                {fmt(bestBase)} yd for the best simple baseline: {pct(1 - g / bestBase)} lower.
              </>
            ) : undefined
          }
          caveat={<>Both baselines are simple kinematic rules with no learning. RMSE is pooled over {isNum(r.n_test_points) ? int(r.n_test_points) : 'all'} predicted player-frames.</>}
        >
          <Fig title="Position error on held-out games">
            <HBars rows={rows} unit=" yd" label="RMSE by model, yards" axisLabel="RMSE in yards (lower is better)" />
          </Fig>
        </Section>
      )}
      {hz.length > 0 && (
        <Section
          id="ev-horizon"
          n={start + 1}
          title="The lead holds as the ball hangs"
          take={
            <>
              Every model gets worse the longer the ball is in the air. GhostNet’s error stays {fmt(Math.min(...ratios), 1)} to {fmt(Math.max(...ratios), 1)} times lower than
              “keep running the way you were” in every time bucket.
            </>
          }
          caveat={
            last && isNum(last.n) ? (
              <>
                The last bucket ({last.label} frames, deep passes) rests on only {int(last.n)} player-frames, so it is the noisiest bar.
              </>
            ) : undefined
          }
          wide
        >
          <Fig title="Position error by time since the throw">
            <GroupedBars
              groups={hz}
              names={['GhostNet', 'Constant velocity baseline']}
              yLabel="RMSE (yd)"
              xLabel="Frames after the throw (10 frames = 1 second)"
              label="RMSE by horizon, GhostNet vs constant velocity"
              annotate={(x) => `${(x.b / x.a).toFixed(1)}× lower`}
            />
          </Fig>
        </Section>
      )}
      {role.length > 0 && (
        <Section
          id="ev-role"
          n={start + 2}
          title="Defenders are the hard part"
          take={
            isNum(roleT) && isNum(roleD) ? (
              <>
                The targeted receiver runs toward a ball he can see coming, so he is easier to predict ({fmt(roleT)} yd) than the defenders reacting to him ({fmt(roleD)} yd).
              </>
            ) : undefined
          }
          caveat={<>Defender ghosts drive Closing Over Ghost and the What-If Lab, so the defender figure is the one that matters there.</>}
        >
          <Fig title="GhostNet position error by role">
            <HBars rows={role} unit=" yd" label="RMSE by role, yards" axisLabel="RMSE in yards (lower is better)" />
          </Fig>
        </Section>
      )}
    </>
  )
}

/* ------------------------------------------------------------ Uncertainty */

function UncertaintySections({ r, start }: { r: Report; start: number }) {
  const rows: CoverageRow[] = Object.entries(r.conformal ?? {})
    .sort(([a], [b]) => byHorizon(a, b))
    .map(([k, v]) => ({
      key: k,
      label: horizonLabel(k),
      sub: horizonSeconds(k),
      n: v.n_test,
      levels: Object.keys(v)
        .map((kk) => /^coverage(\d+)$/.exec(kk))
        .filter((m): m is RegExpExecArray => !!m && isNum(v[m[0]]))
        .map((m) => ({ nominal: Number(m[1]) / 100, coverage: v[m[0]]!, q: v[`q${m[1]}`] })),
    }))
    .filter((x) => x.levels.length)
  const gap = maxCoverageGap(r)
  const cov80 = pooledCoverage(r.conformal, 80)
  const s = r.samples ?? {}
  const p = r.plausibility ?? {}
  const speedRows = ([
    isNum(p.real_speed_p99) && { key: 'r99', label: 'Real players, 99th pct', value: p.real_speed_p99, color: REAL, valueColor: C.ink, note: 'Real tracking data' },
    isNum(p.sample_speed_p99) && { key: 's99', label: 'Sampled ghosts, 99th pct', value: p.sample_speed_p99, color: C.model, note: 'Model samples' },
    isNum(p.real_speed_max) && { key: 'rmax', label: 'Real players, fastest', value: p.real_speed_max, color: REAL, valueColor: C.ink, note: 'Real tracking data' },
    isNum(p.sample_speed_max) && { key: 'smax', label: 'Sampled ghosts, fastest', value: p.sample_speed_max, color: C.model, note: 'Model samples' },
  ] as Array<BarRow | false>).filter((x): x is BarRow => !!x)
  const ratio = isNum(p.sample_speed_p99) && isNum(p.real_speed_p99) ? p.sample_speed_p99 / p.real_speed_p99 : undefined
  const overMax = isNum(p.sample_speed_max) && isNum(p.real_speed_max) && p.sample_speed_max > p.real_speed_max
  return (
    <>
      {rows.length > 0 && (
        <Section
          id="ev-calibration"
          n={start}
          title="The clouds mean what they say"
          take={
            <>
              An 80% uncertainty region should contain the real player 80% of the time. On the test weeks it contained {isNum(cov80) ? <b>{pct(cov80, 1)}</b> : 'about that share'}
              , and every horizon and level lands close to its target (split conformal prediction, calibrated on weeks 15–16).
            </>
          }
          caveat={
            gap ? (
              <>
                The largest gap is the {gap.level}% region at {horizonLabel(gap.horizon)} frames: {pct(gap.level / 100 + gap.signed, 1)} covered,{' '}
                {gap.signed > 0 ? 'wider than needed (the safe side)' : 'slightly too narrow'}
                {isNum(gap.n) ? `, from ${int(gap.n)} test points` : ''}.
              </>
            ) : undefined
          }
          wide
        >
          <Fig title="Observed coverage of the conformal regions vs target">
            <CoverageChart rows={rows} label="Conformal coverage by horizon" xLabel="Frames after the throw (10 frames = 1 second)" />
          </Fig>
        </Section>
      )}
      {speedRows.length > 0 && (
        <Section
          id="ev-realism"
          n={start + 1}
          title="Sampled ghosts move like players"
          take={
            isNum(ratio) ? (
              <>
                Each ghost is one of many possible futures. At the 99th percentile, sampled ghosts run {fmt(p.sample_speed_p99, 1)} yd/s against {fmt(p.real_speed_p99, 1)} for
                real players: {fmt(ratio, 2)}×.
              </>
            ) : undefined
          }
          caveat={
            isNum(ratio) && ratio > 1.3 ? (
              <>Sampled paths’ 99th-percentile speed is {fmt(ratio, 1)}× what real players reach, so individual samples can jitter at impossible speeds.</>
            ) : overMax ? (
              <>
                The single fastest sample reaches {fmt(p.sample_speed_max, 1)} yd/s, faster than any real player ({fmt(p.real_speed_max, 1)}), so the occasional sample is still
                too quick.
              </>
            ) : undefined
          }
        >
          <Fig
            title="Running speed: real players vs sampled ghosts"
            foot={
              Object.keys(s).length > 0 && (
                <div className="statline">
                  {isNum(s.minADE16) && <Stat v={`${fmt(s.minADE16)} yd`} k={`Best of ${s.n_samples ?? 16} samples`} sub="closest sample’s average error" />}
                  {isNum(s.meanADE16) && <Stat v={`${fmt(s.meanADE16)} yd`} k="Typical sample" sub="average error of one sample" />}
                  {isNum(s.ade_det) && <Stat v={`${fmt(s.ade_det)} yd`} k="Single best guess" sub="average error of the main ghost" />}
                  {isNum(s.n_plays) && <Stat v={int(s.n_plays)} k="Plays sampled" />}
                </div>
              )
            }
          >
            <HBars rows={speedRows} unit=" yd/s" digits={1} label="Speed plausibility, yards per second" axisLabel="Speed in yards per second" />
          </Fig>
        </Section>
      )}
    </>
  )
}

/* --------------------------------------------------------- Counterfactual */

const CF_TEXT: Record<string, { label: string; expect: string; sign: number }> = {
  closer: { label: '2 yd closer: harder to complete', expect: 'completion probability should fall', sign: -1 },
  farther: { label: '2 yd farther: easier to complete', expect: 'completion probability should rise', sign: 1 },
}

function CounterfactualSection({ cf, n }: { cf: NonNullable<Report['counterfactual']>; n: number }) {
  const entries = Object.entries(cf)
  if (!entries.length) return null
  const rows: BarRow[] = entries
    .filter(([, v]) => isNum(v.share_p_complete_moved_expected_way))
    .map(([k, v]) => {
      const t = CF_TEXT[k] ?? { label: metricName(k), expect: 'expected direction', sign: 0 }
      const dp = v.mean_delta_p_complete
      return {
        key: k,
        label: t.label,
        value: v.share_p_complete_moved_expected_way!,
        color: C.model,
        extra: isNum(dp) ? `avg ${signed(dp * 100, 1)} pp` : undefined,
        note: `${isNum(v.n) ? `${int(v.n)} perturbed test plays. ` : ''}Expected: ${t.expect}.${isNum(v.mean_delta_arrival_dist_yd) ? ` Defender ends ${signed(v.mean_delta_arrival_dist_yd)} yd from the catch point on average.` : ''}`,
      }
    })
  const closer = cf.closer
  const farther = cf.farther
  const wrong = entries.filter(([k, v]) => isNum(v.mean_delta_p_complete) && CF_TEXT[k] && Math.sign(v.mean_delta_p_complete) !== CF_TEXT[k].sign)
  return (
    <Section
      id="ev-counterfactual"
      n={n}
      title="Move a defender, the odds move the right way"
      take={
        isNum(closer?.mean_delta_p_complete) && isNum(farther?.mean_delta_p_complete) ? (
          <>
            An automated test moves the defender nearest the catch point 2 yards at the throw and re-runs everything. Closer: completion chance falls{' '}
            {fmt(Math.abs(closer.mean_delta_p_complete * 100), 1)} points on average. Farther: it rises {fmt(Math.abs(farther.mean_delta_p_complete * 100), 1)} points.
          </>
        ) : (
          <>An automated test moves the defender nearest the catch point at the throw, re-runs the ghosts and the outcome model, and checks the direction of the change.</>
        )
      }
      caveat={
        wrong.length ? (
          <>The average moved the wrong way for: {wrong.map(([k]) => metricName(k)).join(', ')}.</>
        ) : (
          <>This checks direction, not size: there is no record of what really would have happened. {isNum(closer?.n) ? `${int(closer.n)} test plays each way.` : ''}</>
        )
      }
    >
      <Fig title="Share of test plays whose completion chance moved the expected way">
        <HBars
          rows={rows}
          max={1}
          format={(v) => pct(v)}
          tickFormat={(v) => pct(v)}
          reference={{ value: 0.5, label: '50%: coin flip' }}
          label="Share of plays moving the expected way"
          axisLabel="Share of perturbed test plays"
        />
      </Fig>
    </Section>
  )
}

/* ---------------------------------------------------------------- Outcome */

function OutcomeSection({ o, n }: { o: OutcomeReport; n: number }) {
  const t = o.test_completion ?? {}
  const brier = ([
    isNum(t.brier) && { key: 'm', label: 'Outcome model (ours)', value: t.brier, color: C.model, note: 'Our model' },
    isNum(t.brier_separation_baseline) && { key: 's', label: 'Separation only', value: t.brier_separation_baseline, color: C.base, note: 'Baseline: receiver–defender separation' },
    isNum(t.brier_constant_baseline) && { key: 'c', label: 'Always the base rate', value: t.brier_constant_baseline, color: C.base, note: 'Baseline: predict the completion rate every time' },
  ] as Array<BarRow | false>).filter((x): x is BarRow => !!x)
  const bins = (t.reliability ?? []).filter((b) => isNum(b.pred) && isNum(b.obs) && isNum(b.n))
  const worst = bins.filter((b) => b.n > 0).reduce<(typeof bins)[number] | undefined>((a, b) => (!a || Math.abs(b.pred - b.obs) > Math.abs(a.pred - a.obs) ? b : a), undefined)
  const ti = o.test_interception
  return (
    <Section
      id="ev-outcome"
      n={n}
      title="Completion chances that mean what they say"
      take={
        <>
          Completion probability comes from where everyone is when the ball arrives. When the model says 70%, about 70% should be caught: the dots sit near the yellow line,
          {isNum(t.brier) && isNum(t.brier_separation_baseline) ? ` and its Brier score (${fmt(t.brier, 3)}) beats separation alone (${fmt(t.brier_separation_baseline, 3)}).` : '.'}
        </>
      }
      caveat={
        worst ? (
          <>
            The biggest miss is plays rated {Math.round(worst.lo * 100)}–{Math.round(worst.hi * 100)}%: {pct(worst.obs, 0)} were caught against {pct(worst.pred, 0)} predicted,
            from only {int(worst.n)} plays. Ball placement and catch skill are not modelled.
          </>
        ) : undefined
      }
      wide
    >
      <div className="ev-pair">
        {bins.length > 0 && (
          <Fig title={`Reliability on ${isNum(o.n_test) ? int(o.n_test) : ''} test plays`}>
            <ReliabilityDiagram bins={bins} label="Completion reliability diagram" what="completion" />
          </Fig>
        )}
        <div className="ev-stack">
          {brier.length > 0 && (
            <Fig title="Brier score vs baselines">
              <HBars rows={brier} digits={3} label="Brier score vs baselines" axisLabel="Brier score (lower is better)" />
            </Fig>
          )}
          <div className="statline">
            {isNum(t.logloss) && <Stat v={fmt(t.logloss, 3)} k="Log loss" />}
            {isNum(t.base_rate) && <Stat v={pct(t.base_rate, 1)} k="Completion rate" sub="test plays" />}
            {isNum(ti?.brier) && <Stat v={fmt(ti?.brier, 3)} k="Interception Brier" sub={isNum(ti?.base_rate) ? `base rate ${pct(ti?.base_rate, 1)}` : undefined} />}
            {isNum(o.temperature) && <Stat v={fmt(o.temperature, 2)} k="Temperature" sub="calibrated on validation" />}
            {isNum(o.n_train) && <Stat v={int(o.n_train)} k="Training plays" sub={isNum(o.n_val) ? `${int(o.n_val)} validation` : undefined} />}
          </div>
        </div>
      </div>
    </Section>
  )
}

/* ----------------------------------------------------------------- Kaggle */

function KaggleSection({ k, reportModel, n }: { k: KaggleReport; reportModel?: string; n: number }) {
  const ref = k.leaderboard_reference ?? {}
  const { latest, previous } = latestSubmission(k.submissions)
  const subs = (k.submissions ?? []).filter((s) => isNum(s.private_rmse))
  const siteSub = subs.find((s) => modelMatches(s.model, reportModel))
  const reportScored = !!siteSub
  const pts: LinePoint[] = []
  if (isNum(ref.first_place)) pts.push({ key: 'first', label: '1st place', value: ref.first_place, note: 'Winning private-leaderboard score' })
  if (isNum(ref.fiftieth_place_approx)) pts.push({ key: 'fifty', label: '~50th', value: ref.fiftieth_place_approx, note: 'Approximate 50th-place private score' })
  if (latest) pts.push({ key: 'ours', label: siteSub && siteSub !== latest ? 'Latest submission' : 'Ghost Snap', value: latest.private_rmse!, ours: true, note: `${latest.model ?? 'submission'}${latest.date ? `, ${latest.date}` : ''}` })
  if (siteSub && siteSub !== latest)
    pts.push({ key: 'site', label: 'Model on this site', value: siteSub.private_rmse!, secondary: true, note: siteSub.model })
  if (!pts.length) return null
  const gap50 = latest && isNum(ref.fiftieth_place_approx) ? latest.private_rmse! - ref.fiftieth_place_approx : undefined
  const delta = latest && previous ? latest.private_rmse! - previous.private_rmse! : undefined
  return (
    <Section
      id="ev-kaggle"
      n={n}
      title="Scored by Kaggle, not by us"
      take={
        latest ? (
          <>
            The trajectory model was submitted late to the {k.competition ?? 'Big Data Bowl prediction competition'}, so Kaggle scored it on the hidden test set without ranking
            it. The latest submission scores <b className="ghost-word">{fmt(latest.private_rmse, 3)}</b>
            {isNum(gap50) && gap50 > 0 ? `, ${fmt(gap50, 3)} yd behind the approximate 50th place` : ''}
            {isNum(ref.teams) ? ` among ${int(ref.teams)} teams` : ''}.
          </>
        ) : undefined
      }
      caveat={
        <>
          {latest && siteSub && siteSub !== latest && (
            <>
              The numbers on the rest of this page come from the “{shortModel(siteSub.model)}” model, which scores {fmt(siteSub.private_rmse, 4)} on Kaggle
              {noteOf(siteSub) ? ` (${noteOf(siteSub)})` : ''}.{noteOf(latest) ? ` Latest submission: ${noteOf(latest)}.` : ''}{' '}
            </>
          )}
          {latest && reportModel && !reportScored && <>The held-out numbers above come from the “{reportModel}” model, which has not been scored on Kaggle yet. </>}
          {previous && isNum(delta) && !siteSub && (
            <>
              {delta < 0 ? 'Down' : delta > 0 ? 'Up' : 'Unchanged'} from {fmt(previous.private_rmse, 4)}.{' '}
            </>
          )}
          {k.url && (
            <a className="dp-link" href={k.url} target="_blank" rel="noreferrer">
              Competition page
            </a>
          )}
        </>
      }
      wide
    >
      <Fig title={`Private leaderboard ${k.metric ? k.metric.split(' over')[0] : 'RMSE'}`}>
        <NumberLine points={pts} unit="yd RMSE" label="Kaggle private RMSE number line" axisLabel="Private RMSE in yards, lower is better" />
      </Fig>
    </Section>
  )
}

/* -------------------------------------------------------------------- COG */

function CogSection({ c, n }: { c: CogReport; n: number }) {
  const sb = c.split_half?.spearman_brown
  const ft = forwardTestSummary(c.forward_test)
  const ci = Array.isArray(c.forward_test?.ci95) && (c.forward_test.ci95 as unknown[]).every(isNum) ? (c.forward_test.ci95 as [number, number]) : undefined
  return (
    <Section
      id="ev-cog"
      n={n}
      title="Is Closing Over Ghost a skill?"
      take={
        <>
          COG is how much closer to the catch point a defender finishes than his ghost. It repeats from odd weeks to even weeks
          {isNum(sb) ? ` (reliability ${fmt(sb, 2)}, ${reliabilityWord(sb)})` : ''}, but early-season COG
          {ft.ran ? ` did not predict completions allowed later (r = ${signed(ft.r, 2)} across ${int(ft.n)} defenders).` : ' has not been forward-tested yet.'}
        </>
      }
      caveat={
        <>
          So the leaderboard shrinks every estimate toward the league average and shows 95% intervals; read COG as a movement tendency, not a coverage grade.{' '}
          <Link className="dp-link" to="/ghosts">
            Open the leaderboard
          </Link>
        </>
      }
    >
      {ft.ran && isNum(ft.r) ? (
        <Fig title="Forward test: weeks 1–9 COG vs weeks 10–18 completion rate allowed">
          <EstimateScale
            domain={[-0.5, 0.5]}
            value={ft.r}
            ci={ci}
            valueLabel="Forward test correlation"
            reference={{ value: 0, label: 'No relationship' }}
            bands={[{ from: -0.5, to: 0, label: 'Skill would show here' }]}
            axisLabel="Correlation r, with 95% interval"
            label={`Forward test r ${signed(ft.r, 2)}`}
            note={FORWARD_TEST_QUESTION}
          />
          <div className="statline">
            <Stat v={int(c.split_half?.n_players)} k="Defenders in split-half test" />
            <Stat v={fmt(c.split_half?.r_half, 2)} k="Odd vs even weeks" sub="correlation" />
            <Stat v={fmt(sb, 2)} k="Full-season reliability" sub="Spearman–Brown" />
            <Stat v={isNum(c.prior?.prior_plays_equiv) ? fmt(c.prior?.prior_plays_equiv, 0) : '—'} k="Shrinkage prior" sub="plays of league-average evidence" />
          </div>
        </Fig>
      ) : (
        <p className="dp-body">The forward test has not been run yet. {FORWARD_TEST_QUESTION}</p>
      )}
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
  else if (isNum(p?.sample_speed_max) && isNum(p?.real_speed_max) && p.sample_speed_max > p.real_speed_max)
    items.push(<>The fastest sampled ghost ({fmt(p.sample_speed_max, 1)} yd/s) is faster than the fastest real player ({fmt(p.real_speed_max, 1)} yd/s).</>)
  const sb = c?.split_half?.spearman_brown
  if (isNum(sb) && sb < 0.5) items.push(<>Closing Over Ghost has low split-half reliability ({fmt(sb, 2)}), so individual ranks are uncertain.</>)
  if (c) {
    const ft = forwardTestSummary(c.forward_test)
    if (!ft.ran) items.push(<>The forward test of COG has not been run yet. {FORWARD_TEST_QUESTION}</>)
    else if (ft.direction !== 'expected')
      items.push(<>In the forward test, early-season COG did not predict fewer completions allowed later (r = {signed(ft.r, 2)} across {int(ft.n)} defenders).</>)
  }
  const latest = latestSubmission(k?.submissions).latest?.private_rmse
  const fifty = k?.leaderboard_reference?.fiftieth_place_approx
  if (isNum(latest) && isNum(fifty) && latest > fifty) items.push(<>On the Kaggle benchmark the model is behind the top 50 ({fmt(latest, 3)} vs about {fmt(fifty, 3)} RMSE).</>)
  if (r && r.model !== 'final') items.push(<>These are interim results{r.model ? ` (model “${r.model}”)` : ''} and will change as training finishes.</>)
  if (!items.length) return null
  return (
    <div className="weak">
      <h3 className="dp-h3">Weak spots in the current numbers</h3>
      <ul className="limit-list warn">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  )
}

/* ------------------------------------------------------------------ Method */

function MethodDoc({ md }: { md: string }) {
  const blocks = useMemo(() => {
    const all = parseBlocks(md)
    const out: MdBlock[] = []
    let skip = false
    for (const b of all) {
      if (b.kind === 'heading') {
        if (b.level === 1) continue
        if (b.level <= 2) skip = b.text.trim().toLowerCase() === LIMITS_HEADING.toLowerCase()
      }
      if (!skip) out.push(b)
    }
    return out
  }, [md])
  return (
    <div className="method-doc">
      {blocks.map((b, i) =>
        b.kind === 'heading' ? (
          b.level <= 2 ? (
            <h3 key={i}>
              <Inline s={b.text} />
            </h3>
          ) : (
            <h4 key={i}>
              <Inline s={b.text} />
            </h4>
          )
        ) : b.kind === 'para' ? (
          <p key={i}>
            <Inline s={b.text} />
          </p>
        ) : b.kind === 'list' ? (
          <ul key={i}>
            {b.items.map((it, j) => (
              <li key={j}>
                <Inline s={it} />
              </li>
            ))}
          </ul>
        ) : (
          <div key={i} className="md-table-wrap">
            <table className="md-table">
              <thead>
                <tr>
                  {b.head.map((h, j) => (
                    <th key={j} scope="col">
                      <Inline s={h} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((row, j) => (
                  <tr key={j}>
                    {row.map((cell, kk) => (
                      <td key={kk}>
                        <Inline s={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      )}
    </div>
  )
}
