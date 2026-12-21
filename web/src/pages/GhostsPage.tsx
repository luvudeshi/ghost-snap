import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadIndex } from '../data/loadPlay'
import type { PlayIndexEntry } from '../data/types'
import { type CogReport, fmt, int, isNum, metricName, signed, useModelJson } from '../data/reports'
import { FORWARD_TEST_QUESTION, forwardTestSummary } from '../lib/evidence'
import { type RankedRow, type SortDir, type SortKey, Z95, filterRows, interval, intervalDomain, intervalSide, playsByDefender, rankRows, reliabilityWord, sortRows, topBottom } from '../lib/leaderboard'
import { C } from '../ui/charts/chartKit'
import { IntervalBar, Legend } from '../ui/charts/Charts'

type View = 'all' | 'top' | 'bottom'

const COLS: Array<{ key: SortKey; label: string; num?: boolean; title?: string; cls?: string }> = [
  { key: 'rank', label: '#', num: true },
  { key: 'player_name', label: 'Defender' },
  { key: 'player_position', label: 'Pos', cls: 'col-pos' },
  { key: 'team', label: 'Team', cls: 'col-team' },
  { key: 'n', label: 'Plays', num: true, title: 'Targeted plays in the sample', cls: 'col-n' },
  { key: 'raw', label: 'Raw', num: true, title: 'Unshrunk mean COG (yards)', cls: 'col-raw' },
  { key: 'cog_shrunk', label: 'COG', num: true, title: 'Shrunk COG (yards)' },
]

export default function GhostsPage() {
  const lb = useModelJson<unknown>('cog_leaderboard.json')
  const rep = useModelJson<CogReport>('cog_report.json')
  const all = useMemo(() => rankRows(lb.data), [lb.data])
  const [position, setPosition] = useState('all')
  const [team, setTeam] = useState('all')
  const [query, setQuery] = useState('')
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

  const positions = useMemo(() => [...new Set(all.map((r) => r.player_position))].sort(), [all])
  const teams = useMemo(() => [...new Set(all.map((r) => r.team))].sort(), [all])
  const domain = useMemo(() => intervalDomain(all), [all])
  const filtered = useMemo(() => filterRows(all, { position, team, query }), [all, position, team, query])
  const shown = useMemo(() => {
    if (view === 'all') return sortRows(filtered, sort.key, sort.dir)
    const tb = topBottom(filtered, 10)
    return view === 'top' ? tb.top : tb.bottom
  }, [filtered, view, sort])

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

  const onSort = (key: SortKey) => {
    setView('all')
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'rank' || key === 'player_name' || key === 'player_position' || key === 'team' ? 'asc' : 'desc' }))
  }

  return (
    <div className="content">
      <div className="content-inner">
        <span className="eyebrow">Ghost Leaderboard · Closing Over Ghost</span>
        <h1>
          Who beats their <em>ghost</em>?
        </h1>
        <p className="lede">
          {r?.definition ??
            'COG compares how close each defender got to the catch point with the model’s league-average ghost from the same moment of the throw.'}
        </p>

        {(lb.error || rep.error) && <div className="callout bad">Could not load the leaderboard: {lb.error ?? rep.error}</div>}

        {r && (
          <div className="tiles">
            <Tile k="Defender-plays" v={int(r.n_rows)} />
            <Tile k="Defenders" v={int(r.n_defenders)} />
            <Tile k="On the board" v={int(all.length)} sub={isNum(r.min_plays_leaderboard) ? `≥ ${r.min_plays_leaderboard} plays each` : undefined} />
            <Tile k="League mean COG" v={`${signed(league, 3)} yd`} />
            <Tile k="Prior strength" v={isNum(prior?.prior_plays_equiv) ? `${fmt(prior?.prior_plays_equiv, 0)} plays` : '—'} sub="worth of league-average evidence" />
            <Tile k="Split-half reliability" v={fmt(sb, 2)} sub={isNum(rHalf) ? `r = ${fmt(rHalf, 2)} between halves` : undefined} tone={isNum(sb) && sb < 0.5 ? 'warn' : undefined} />
          </div>
        )}

        {r && isNum(sb) && (
          <div className={`callout ${reliabilityWord(sb) === 'low' ? 'warn' : ''}`}>
            <b>How much to trust a rank.</b> Splitting each defender’s plays in half, the two halves agree with correlation {fmt(rHalf, 2)} across{' '}
            {int(r.split_half?.n_players)} players, so the full-sample reliability (Spearman–Brown) is {fmt(sb, 2)}, which is <b>{reliabilityWord(sb)}</b>. Because COG is
            noisy play to play, every estimate is shrunk toward the league mean
            {isNum(prior?.prior_plays_equiv) ? ` as if each player had ${fmt(prior?.prior_plays_equiv, 0)} extra league-average plays` : ''}. {counts.above} of {all.length}{' '}
            defenders have a 95% interval entirely above zero and {counts.below} entirely below; read the rest as indistinguishable from their ghost.
          </div>
        )}

        {r?.forward_test && <ForwardTest ft={r.forward_test} />}

        <div className="glass card board-card">
          <div className="board-controls">
            <div className="seg" role="radiogroup" aria-label="View">
              {(['all', 'top', 'bottom'] as View[]).map((v) => (
                <button key={v} role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
                  {v === 'all' ? 'All' : v === 'top' ? 'Top 10' : 'Bottom 10'}
                </button>
              ))}
            </div>
            <select className="select" value={position} onChange={(e) => setPosition(e.target.value)} aria-label="Filter by position">
              <option value="all">All positions</option>
              {positions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select className="select" value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Filter by team">
              <option value="all">All teams</option>
              {teams.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input className="select search" type="search" placeholder="Search defender" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search defender" />
            <span className="count">
              {shown.length} of {all.length}
            </span>
          </div>

          <Legend
            items={[
              { color: C.model, label: 'Interval above 0: closes better than the ghost' },
              { color: C.base, label: 'Interval below 0: closes worse' },
              { color: C.neutral, label: 'Interval includes 0' },
            ]}
          />

          <div className="table-wrap">
            <table className="board sortable">
              <thead>
                <tr>
                  {COLS.map((c) => (
                    <th key={c.key} className={`${c.num ? 'num' : ''} ${c.cls ?? ''}`} aria-sort={view === 'all' && sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} title={c.title}>
                      <button onClick={() => onSort(c.key)}>
                        {c.label}
                        <span className="sort-ind">{view === 'all' && sort.key === c.key ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</span>
                      </button>
                    </th>
                  ))}
                  <th title={`Shrunk COG ± ${Z95}·se, on a common scale; the vertical line is zero (the ghost)`}>
                    <button onClick={() => onSort('se')}>
                      <span className="long">95% interval</span>
                      <span className="short">95% int.</span>
                      <span className="sort-ind">{view === 'all' && sort.key === 'se' ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</span>
                    </button>
                  </th>
                  {hasFilm && <th title="Exported plays in Theater where this defender was on the field">Film</th>}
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
                  <Row key={row.nfl_id} row={row} domain={domain} barW={narrow ? 72 : 170} plays={hasFilm ? (film.get(row.nfl_id) ?? []) : undefined} />
                ))}
                {!lb.loading && !shown.length && (
                  <tr>
                    <td colSpan={nCols} className="empty">
                      No defenders match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="fine">
            COG in yards: positive means the defender finished closer to the catch point than the model’s league-average ghost did. Ranks come from the shrunk estimate; the raw
            column is the plain average before shrinkage. Ghosts are league-average expectations, not assignments: a defender who correctly passes a receiver off can score
            below his ghost. <Link to="/evidence">How the model is tested →</Link>
          </p>
        </div>
      </div>
    </div>
  )
}

function Row({ row, domain, plays, barW }: { row: RankedRow; domain: [number, number]; plays?: string[]; barW: number }) {
  const [lo, hi] = interval(row)
  return (
    <tr>
      <td className="num dim">{row.rank}</td>
      <td className="name">
        {row.player_name}
        <small className="name-sub">
          {row.player_position} · {row.team} · {row.n} plays
        </small>
      </td>
      <td className="col-pos">
        <span className="chip">{row.player_position}</span>
      </td>
      <td className="dim col-team">{row.team}</td>
      <td className="num col-n">{row.n}</td>
      <td className="num dim col-raw">{signed(row.raw)}</td>
      <td className="num strong">{signed(row.cog_shrunk)}</td>
      <td title={`${signed(lo)} to ${signed(hi)} yd`}>
        <div className="interval-cell">
          <IntervalBar value={row.cog_shrunk} lo={lo} hi={hi} domain={domain} side={intervalSide(row)} width={barW} />
          <span className="dim interval-text">
            {signed(lo)} to {signed(hi)}
          </span>
        </div>
      </td>
      {plays && (
        <td className="film">
          {plays.length ? (
            <Link className="film-link" to={`/theater/${plays[0]}?defender=${row.nfl_id}`} title={`Watch ${row.player_name} in ${plays.length} exported play${plays.length === 1 ? '' : 's'}`}>
              ▶ {plays.length}
            </Link>
          ) : (
            <span className="dim" title="No exported plays with this defender">
              —
            </span>
          )}
        </td>
      )}
    </tr>
  )
}

function Tile({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: 'warn' }) {
  return (
    <div className={`glass tile ${tone ?? ''}`}>
      <span className="eyebrow">{k}</span>
      <b>{v}</b>
      {sub && <small>{sub}</small>}
    </div>
  )
}

/** Forward test: does early-season COG predict completions allowed later? Renders whatever keys exist. */
function ForwardTest({ ft }: { ft: Record<string, unknown> }) {
  const s = forwardTestSummary(ft)
  if (!s.ran)
    return (
      <div className="callout">
        <b>Forward test: not run yet.</b> {FORWARD_TEST_QUESTION} A negative correlation would mean defenders who beat their ghost early really do allow fewer completions later.
        {isNum(s.n) && ` ${int(s.n)} players qualify in the current export.`}
      </div>
    )
  const verdict =
    s.direction === 'expected'
      ? 'Defenders with higher early COG allowed fewer completions later, the direction a real skill would show.'
      : s.direction === 'flat'
        ? 'Early COG showed essentially no relationship with completions allowed later.'
        : 'Defenders with higher early COG allowed more completions later, so this test does not support COG as a skill yet.'
  return (
    <div className={`callout ${s.direction === 'expected' ? '' : 'warn'}`}>
      <b>Forward test.</b> {FORWARD_TEST_QUESTION} Correlation r = <b>{signed(s.r, 2)}</b>
      {isNum(s.n) ? ` across ${int(s.n)} players` : ''} (negative is good). {verdict}
      {s.extras.length > 0 && (
        <dl className="kv">
          {s.extras.filter(([k]) => k !== 'note').map(([k, v]) => (
            <div key={k}>
              <dt>{metricName(k)}</dt>
              <dd>
                {isNum(v)
                  ? Number.isInteger(v)
                    ? int(v)
                    : fmt(v, 3)
                  : typeof v === 'string'
                    ? v
                    : Array.isArray(v) && v.length === 2 && v.every(isNum)
                      ? `${signed(v[0] as number, 2)} to ${signed(v[1] as number, 2)}`
                      : JSON.stringify(v)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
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
