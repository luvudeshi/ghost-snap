import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadIndex } from '../data/loadPlay'
import type { PlayIndexEntry } from '../data/types'
import { type CogReport, fmt, int, isNum, signed, useModelJson } from '../data/reports'
import { forwardTestSummary } from '../lib/evidence'
import {
  type RankedRow,
  type SortDir,
  type SortKey,
  Z95,
  filterRows,
  interval,
  intervalDomain,
  intervalSide,
  playsByDefender,
  rankRows,
  reliabilityWord,
  sortRows,
  topBottom,
} from '../lib/leaderboard'
import { C } from '../ui/charts/chartKit'
import { EstimateScale, IntervalAxis, IntervalBar, sideColor } from '../ui/charts/Charts'
import '../ui/data.css'

type View = 'all' | 'top' | 'bottom'

const COLS: Array<{ key: SortKey; label: string; short?: string; num?: boolean; title: string; cls?: string }> = [
  { key: 'rank', label: 'Rank', short: '#', num: true, title: 'Rank by shrunk COG (1 = beats his ghost by the most)', cls: 'col-rank' },
  { key: 'player_name', label: 'Defender', title: 'Sort by name', cls: 'col-name' },
  { key: 'player_position', label: 'Pos', title: 'Position', cls: 'col-pos' },
  { key: 'team', label: 'Team', title: 'Team', cls: 'col-team' },
  { key: 'n', label: 'Plays', num: true, title: 'Targeted plays in the sample', cls: 'col-n' },
  { key: 'raw', label: 'Raw', num: true, title: 'Plain average COG before shrinkage (yards)', cls: 'col-raw' },
  { key: 'cog_shrunk', label: 'COG', num: true, title: 'Shrunk COG, yards per play (positive = closer than the ghost)', cls: 'col-cog' },
]

const ASC_FIRST = new Set<SortKey>(['rank', 'player_name', 'player_position', 'team', 'se'])

export default function GhostsPage() {
  const lb = useModelJson<unknown>('cog_leaderboard.json')
  const rep = useModelJson<CogReport>('cog_report.json')
  const all = useMemo(() => rankRows(lb.data), [lb.data])
  const [position, setPosition] = useState('all')
  const [team, setTeam] = useState('all')
  const [queryRaw, setQuery] = useState('')
  const query = useDeferredValue(queryRaw)
  const [view, setView] = useState<View>('all')
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'rank', dir: 'asc' })
  const [index, setIndex] = useState<PlayIndexEntry[]>([])
  useEffect(() => {
    let live = true
    loadIndex()
      .then((ix) => live && setIndex(ix))
      .catch(() => undefined) // the film column simply stays hidden
    return () => {
      live = false
    }
  }, [])
  const film = useMemo(() => playsByDefender(index), [index])
  const hasFilm = film.size > 0
  const nCols = COLS.length + 1 + (hasFilm ? 1 : 0)
  const narrow = useNarrow(640)
  const barW = narrow ? 132 : 220

  const positions = useMemo(() => [...new Set(all.map((r) => r.player_position))].sort(), [all])
  const teams = useMemo(() => [...new Set(all.map((r) => r.team))].sort(), [all])
  const domain = useMemo(() => intervalDomain(all), [all])
  const filtered = useMemo(() => filterRows(all, { position, team, query }), [all, position, team, query])
  const shown = useMemo(() => {
    if (view === 'all') return sortRows(filtered, sort.key, sort.dir)
    const tb = topBottom(filtered, 10)
    return view === 'top' ? tb.top : tb.bottom
  }, [filtered, view, sort])
  const podium = useMemo(() => topBottom(all, 5), [all])

  const counts = useMemo(() => {
    const c = { above: 0, below: 0, zero: 0 }
    for (const r of all) c[intervalSide(r)]++
    return c
  }, [all])

  const r = rep.data
  const sb = r?.split_half?.spearman_brown
  const rHalf = r?.split_half?.r_half
  const prior = r?.prior
  const league = r?.league_mean_cog ?? prior?.league_mean
  const ft = forwardTestSummary(r?.forward_test)
  const ftCi = Array.isArray(r?.forward_test?.ci95) && (r.forward_test.ci95 as unknown[]).every(isNum) ? (r.forward_test.ci95 as [number, number]) : undefined
  const filteredActive = position !== 'all' || team !== 'all' || queryRaw.trim() !== ''

  const onSort = (key: SortKey) => {
    setView('all')
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: ASC_FIRST.has(key) ? 'asc' : 'desc' }))
  }
  const sortState = (key: SortKey) => (view === 'all' && sort.key === key ? sort.dir : undefined)
  const reset = () => {
    setPosition('all')
    setTeam('all')
    setQuery('')
    setView('all')
    setSort({ key: 'rank', dir: 'asc' })
  }

  return (
    <div className="content data-page">
      <div className="content-inner">
        <header className="dp-head split">
          <h1 className="dp-title">
            Who beats
            <br />
            their <span className="ghost-word echo" data-text="ghost">ghost</span>?
          </h1>
          <p className="dp-lede">
            Every defender has a ghost: the model’s league-average defender, starting from exactly where he stood when the ball was thrown. <b>Closing Over Ghost (COG)</b>{' '}
            is how many yards closer to the catch point the real defender finished than his ghost did, averaged over every 2023 targeted pass he was in coverage for.
          </p>
        </header>

        {(lb.error || rep.error) && <div className="dp-alert bad">Could not load the leaderboard: {lb.error ?? rep.error}</div>}

        <section className="cog-explain" aria-label="What COG means">
          <figure className="cog-diagram">
            <CogDiagram />
            <figcaption>
              <span>
                <i className="k-real" /> Real defender
              </span>
              <span>
                <i className="k-ghost" /> His ghost
              </span>
              <span>
                <i className="k-ball" /> Catch point
              </span>
            </figcaption>
          </figure>
          <div className="cog-says">
            <div>
              <h2 className="dp-h3">What it measures</h2>
              <ul className="dp-list">
                <li>
                  <b>Positive COG:</b> he got closer to the ball than a typical defender would have from the same start. Negative: he finished farther away.
                </li>
                <li>Measured at the moment the ball arrives, on targeted passes only, with ghosts from a model that never trained on that week.</li>
                <li>
                  Small samples are pulled toward the league average
                  {isNum(prior?.prior_plays_equiv) ? ` as if each player had ${fmt(prior?.prior_plays_equiv, 0)} extra average plays` : ''}, so a hot streak alone can’t top the board.
                </li>
              </ul>
            </div>
            <div>
              <h2 className="dp-h3">What it does not prove</h2>
              <ul className="dp-list caveat">
                <li>It is not a coverage grade. Early-season COG did not predict completions allowed later in the season (the forward test below is a null result).</li>
                <li>Ghosts are league-average expectations, not assignments: a defender who correctly passes a receiver off can score below his ghost.</li>
                <li>Most intervals cross zero, so most defenders can’t be told apart from their ghost. Read it as a movement tendency.</li>
              </ul>
            </div>
          </div>
        </section>

        {r && (
          <div className="dp-facts">
            <Fact v={int(all.length)} k="defenders ranked" sub={`${isNum(r.min_plays_leaderboard) ? `at least ${r.min_plays_leaderboard} targeted plays each; ` : ''}${int(r.n_rows)} defender-plays in all`} />
            <Fact
              v={`${counts.above}`}
              tone="good"
              k="clearly beat their ghost"
              sub={`95% interval entirely above zero. ${counts.below} are clearly behind; the other ${counts.zero} can’t be separated from zero.`}
            />
            <Fact v={fmt(sb, 2)} k={`split-half reliability${isNum(sb) ? `, ${reliabilityWord(sb)}` : ''}`} sub={isNum(rHalf) ? `Odd vs even weeks agree at r = ${fmt(rHalf, 2)}, stepped up to the full season.` : undefined} />
            <Fact
              v={ft.ran ? signed(ft.r, 2) : '—'}
              k={ft.ran ? 'forward test: no signal' : 'forward test not run'}
              sub={ft.ran ? `Correlation of early COG with later completions allowed, ${int(ft.n)} defenders.` : undefined}
            />
          </div>
        )}

        {all.length > 0 && (
          <section className="podium" aria-label="Top and bottom five">
            <PodiumList title="Closing best" rows={podium.top} />
            <PodiumList title="Furthest behind" rows={podium.bottom} />
          </section>
        )}

        <section className="board-sec" aria-labelledby="board-title">
          <div className="board-head">
            <h2 className="dp-h2" id="board-title">
              The board
            </h2>
            <p className="dp-note">
              COG in yards per play, ranked by the shrunk estimate. The bar is the 95% interval (± {Z95} standard errors) on one shared scale; the{' '}
              <span className="tele-word">yellow line</span> is zero, the ghost. <span className="sw sw-good" /> above zero, <span className="sw sw-bad" /> below,{' '}
              <span className="sw sw-zero" /> can’t tell.
            </p>
          </div>

          <div className="board-controls">
            <div className="seg" role="radiogroup" aria-label="Show">
              {(['all', 'top', 'bottom'] as View[]).map((v) => (
                <button key={v} role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
                  {v === 'all' ? 'All' : v === 'top' ? 'Top 10' : 'Bottom 10'}
                </button>
              ))}
            </div>
            <label className="search-box">
              <svg viewBox="0 0 16 16" aria-hidden>
                <circle cx="7" cy="7" r="4.5" />
                <path d="M10.5 10.5 14 14" />
              </svg>
              <input type="search" placeholder="Search defender" value={queryRaw} onChange={(e) => setQuery(e.target.value)} aria-label="Search defender" />
            </label>
            <select className="dp-select" value={position} onChange={(e) => setPosition(e.target.value)} aria-label="Filter by position">
              <option value="all">All positions</option>
              {positions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select className="dp-select" value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Filter by team">
              <option value="all">All teams</option>
              {teams.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <span className="count" aria-live="polite">
              {shown.length} of {all.length}
              {filteredActive && (
                <button className="link-btn" onClick={reset}>
                  Clear
                </button>
              )}
            </span>
          </div>

          <div className="board-wrap" tabIndex={0} aria-label="Leaderboard table, scrolls">
            <table className="statboard">
              <caption className="sr-only">
                Closing Over Ghost leaderboard. {view === 'all' ? 'Sortable by any column.' : view === 'top' ? 'Top 10.' : 'Bottom 10, worst first.'}
              </caption>
              <thead>
                <tr>
                  {COLS.map((c) => {
                    const s = sortState(c.key)
                    return (
                      <th key={c.key} scope="col" className={`${c.num ? 'num' : ''} ${c.cls ?? ''}`} aria-sort={s ? (s === 'asc' ? 'ascending' : 'descending') : 'none'}>
                        <button onClick={() => onSort(c.key)} title={c.title} aria-label={c.short ? c.label : undefined}>
                          {c.short ? (
                            <>
                              <span className="lbl-long">{c.label}</span>
                              <span className="lbl-short" aria-hidden>
                                {c.short}
                              </span>
                            </>
                          ) : (
                            c.label
                          )}
                          <SortMark dir={s} />
                        </button>
                      </th>
                    )
                  })}
                  <th scope="col" className="col-int" aria-sort={sortState('se') ? (sortState('se') === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button onClick={() => onSort('se')} title={`Shrunk COG ± ${Z95} standard errors; sort by interval width`}>
                      95% interval, yd
                      <SortMark dir={sortState('se')} />
                    </button>
                    <IntervalAxis domain={domain} width={barW} />
                  </th>
                  {hasFilm && (
                    <th scope="col" className="col-film">
                      <span title="Exported plays in the Theater where this defender was on the field">Film</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {lb.loading &&
                  Array.from({ length: 8 }, (_, i) => (
                    <tr key={i}>
                      <td colSpan={nCols}>
                        <div className="skeleton" style={{ width: `${55 + ((i * 17) % 40)}%` }} />
                      </td>
                    </tr>
                  ))}
                {shown.map((row) => (
                  <Row key={row.nfl_id} row={row} domain={domain} barW={barW} plays={hasFilm ? (film.get(row.nfl_id) ?? []) : undefined} />
                ))}
                {!lb.loading && !shown.length && (
                  <tr>
                    <td colSpan={nCols} className="empty">
                      No defenders match these filters.{' '}
                      <button className="link-btn" onClick={reset}>
                        Clear filters
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="dp-fine">
            Raw is the plain average before shrinkage
            {isNum(league) ? `; the league average is ${signed(league, 3)} yd, so shrinkage pulls toward slightly below zero` : ''}. Film opens the Theater on plays where
            that defender was on the field.
          </p>
        </section>

        {r && (
          <section className="trust-sec" aria-labelledby="trust-title">
            <h2 className="dp-h2" id="trust-title">
              Is it a skill?
            </h2>
            <p className="dp-body">
              Two checks, both shown as they came out. If COG were pure noise, a defender’s odd weeks would not predict his even weeks. If it were a coverage skill, beating
              your ghost early would mean allowing fewer completions later.
            </p>
            <div className="trust-grid">
              {isNum(sb) && (
                <div className="trust-item">
                  <h3 className="dp-h3">Does it repeat? Somewhat.</h3>
                  <EstimateScale
                    domain={[0, 1]}
                    value={sb}
                    valueLabel="Split-half reliability (Spearman–Brown)"
                    markers={isNum(rHalf) ? [{ value: rHalf, label: 'Half-to-half correlation (before stepping up)' }] : []}
                    bands={[
                      { from: 0, to: 0.5, label: 'Low' },
                      { from: 0.5, to: 0.7, label: 'Moderate', tone: 'hi' },
                      { from: 0.7, to: 1, label: 'Good' },
                    ]}
                    axisLabel="Reliability, 0 (noise) to 1 (perfectly repeatable)"
                    label={`Split-half reliability ${fmt(sb, 2)}`}
                  />
                  <p className="dp-fine">
                    {int(r.split_half?.n_players)} defenders. Odd-week and even-week COG correlate at {fmt(rHalf, 2)} (hollow dot); for the full season that steps up to {fmt(sb, 2)}{' '}
                    (filled), which is {isNum(sb) ? reliabilityWord(sb) : '—'}.
                  </p>
                </div>
              )}
              {ft.ran && isNum(ft.r) && (
                <div className="trust-item">
                  <h3 className="dp-h3">Does it predict completions? Not yet.</h3>
                  <EstimateScale
                    domain={[-0.5, 0.5]}
                    value={ft.r}
                    ci={ftCi}
                    valueLabel="Forward test correlation"
                    reference={{ value: 0, label: 'No relationship' }}
                    bands={[{ from: -0.5, to: 0, label: 'Skill would show here' }]}
                    axisLabel="Correlation r, weeks 1–9 COG vs weeks 10–18 completion rate allowed"
                    label={`Forward test r ${signed(ft.r, 2)}`}
                    note={`${int(ft.n)} defenders; negative would mean early ghost-beaters allow fewer completions later`}
                  />
                  <p className="dp-fine">
                    r = {signed(ft.r, 2)}
                    {ftCi ? ` (95% CI ${signed(ftCi[0], 2)} to ${signed(ftCi[1], 2)})` : ''} across {int(ft.n)} defenders: a null result. The interval leaves room for at most a weak link
                    either way, so COG has not been shown to cut completions.
                  </p>
                </div>
              )}
            </div>
            <p className="dp-body">
              <Link className="dp-link" to="/evidence">
                See every test of the model
              </Link>
            </p>
          </section>
        )}
        <footer className="story-credit">
          Data: NFL Big Data Bowl 2026 (NFL Next Gen Stats via Kaggle), CC BY-NC 4.0, non-commercial use. Not affiliated with the NFL.
        </footer>
      </div>
    </div>
  )
}

function SortMark({ dir }: { dir?: SortDir }) {
  return (
    <svg className={`sort-mark ${dir ?? ''}`} viewBox="0 0 8 12" aria-hidden>
      <path className="up" d="M4 1 7 5H1z" />
      <path className="down" d="M4 11 1 7h6z" />
    </svg>
  )
}

function Row({ row, domain, plays, barW }: { row: RankedRow; domain: [number, number]; plays?: string[]; barW: number }) {
  const [lo, hi] = interval(row)
  const side = intervalSide(row)
  return (
    <tr className={`side-${side}`}>
      <td className="num col-rank">
        <span className="rank-num">{row.rank}</span>
      </td>
      <th scope="row" className="col-name">
        <span className="pname">{row.player_name}</span>
        <small className="name-sub">
          {row.player_position}, {row.team}
        </small>
      </th>
      <td className="col-pos">{row.player_position}</td>
      <td className="col-team">{row.team}</td>
      <td className="num col-n">{row.n}</td>
      <td className="num col-raw">{signed(row.raw)}</td>
      <td className="num col-cog">
        <span className="cog-val" style={side === 'zero' ? undefined : { color: sideColor(side) }}>
          {signed(row.cog_shrunk)}
        </span>
      </td>
      <td className="col-int" title={`${signed(lo)} to ${signed(hi)} yd`}>
        <IntervalBar value={row.cog_shrunk} lo={lo} hi={hi} domain={domain} side={side} width={barW} />
        <span className="int-text">
          {signed(lo)} to {signed(hi)}
        </span>
      </td>
      {plays && (
        <td className="col-film">
          {plays.length ? (
            <Link className="film-btn" to={`/theater/${plays[0]}?defender=${row.nfl_id}`} aria-label={`Watch ${row.player_name} in ${plays.length} play${plays.length === 1 ? '' : 's'}`}>
              <svg viewBox="0 0 16 16" aria-hidden>
                <path d="M4 2.5v11l9.5-5.5z" />
              </svg>
              {plays.length}
            </Link>
          ) : (
            <span className="none" title="No exported plays with this defender">
              –
            </span>
          )}
        </td>
      )}
    </tr>
  )
}

function PodiumList({ title, rows }: { title: string; rows: RankedRow[] }) {
  return (
    <div className="podium-col">
      <h2 className="podium-tag">{title}</h2>
      <ol>
        {rows.map((r) => {
          const side = intervalSide(r)
          return (
            <li key={r.nfl_id}>
              <span className="p-rank">{r.rank}</span>
              <span className="p-name">
                {r.player_name}
                <small>
                  {r.player_position}, {r.team} · {r.n} plays
                </small>
              </span>
              <span className="p-val" style={{ color: side === 'zero' ? C.ink : sideColor(side) }}>
                {signed(r.cog_shrunk)}
                <small>yd</small>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Fact({ v, k, sub, tone }: { v: string; k: string; sub?: string; tone?: 'good' }) {
  return (
    <div className={`dp-fact ${tone ?? ''}`}>
      <b>{v}</b>
      <span className="k">{k}</span>
      {sub && <p>{sub}</p>}
    </div>
  )
}

/** Schematic of COG: ghost distance minus real distance to the catch point. */
function CogDiagram() {
  return (
    <svg viewBox="0 0 360 200" className="cog-svg" role="img" aria-label="COG equals the ghost's distance to the catch point minus the real defender's distance">
      <defs>
        <marker id="cog-arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 8 4 0 8z" fill="currentColor" />
        </marker>
      </defs>
      {/* field hash lines */}
      {[40, 120, 200, 280].map((x) => (
        <line key={x} x1={x} x2={x} y1={10} y2={190} stroke="rgba(242,237,227,0.05)" />
      ))}
      {/* start at the throw */}
      <circle cx={54} cy={150} r={6} fill="none" stroke="rgba(242,237,227,0.45)" strokeDasharray="2 3" />
      <text x={54} y={176} textAnchor="middle" className="cd-lab">
        at the throw
      </text>
      {/* paths */}
      <path d="M58 146 C 120 110, 190 92, 232 82" fill="none" stroke="#f2ede3" strokeWidth={2.5} strokeLinecap="round" />
      <path d="M58 146 C 110 132, 160 128, 200 128" fill="none" stroke="#5fe9ff" strokeWidth={2.5} strokeDasharray="1 6" strokeLinecap="round" />
      <circle cx={232} cy={82} r={7} fill="#f2ede3" />
      <circle cx={200} cy={128} r={7} fill="#5fe9ff" />
      {/* catch point */}
      <circle cx={290} cy={58} r={9} fill="none" stroke="#ffc46b" strokeWidth={2.5} />
      {/* distances */}
      <line x1={238} y1={78} x2={281} y2={62} stroke="#f2ede3" strokeWidth={1.5} strokeDasharray="3 3" />
      <line x1={206} y1={123} x2={283} y2={65} stroke="#5fe9ff" strokeWidth={1.5} strokeDasharray="3 3" />
      <text x={262} y={92} className="cd-num" fill="#f2ede3">
        1.8
      </text>
      <text x={250} y={118} className="cd-num" fill="#5fe9ff">
        3.1
      </text>
      <text x={18} y={30} className="cd-eq">
        <tspan fill="#5fe9ff">3.1</tspan>
        <tspan fill="#a9b2c0"> − </tspan>
        <tspan fill="#f2ede3">1.8</tspan>
        <tspan fill="#a9b2c0"> = </tspan>
        <tspan fill="#5be3a0">+1.3 yd</tspan>
      </text>
      <text x={18} y={48} className="cd-lab" textAnchor="start">
        Illustration: ghost distance minus real distance
      </text>
    </svg>
  )
}

/** True while the viewport is at most `px` wide. */
function useNarrow(px: number): boolean {
  const q = `(max-width: ${px}px)`
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [q])
  return m
}
