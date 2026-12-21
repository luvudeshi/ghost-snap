import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { type CogReport, fmt, int, isNum, metricName, signed, useModelJson } from '../data/reports'
import { type RankedRow, type SortDir, type SortKey, Z95, filterRows, interval, intervalDomain, intervalSide, rankRows, reliabilityWord, sortRows, topBottom } from '../lib/leaderboard'
import { C } from '../ui/charts/chartKit'
import { IntervalBar, Legend } from '../ui/charts/Charts'

type View = 'all' | 'top' | 'bottom'

const COLS: Array<{ key: SortKey; label: string; num?: boolean; title?: string }> = [
  { key: 'rank', label: '#', num: true },
  { key: 'player_name', label: 'Defender' },
  { key: 'player_position', label: 'Pos' },
  { key: 'team', label: 'Team' },
  { key: 'n', label: 'Plays', num: true, title: 'Targeted plays in the sample' },
  { key: 'raw', label: 'Raw', num: true, title: 'Unshrunk mean COG (yards)' },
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
              { color: C.model, label: 'Interval above 0: closes better than his ghost' },
              { color: C.base, label: 'Interval below 0: closes worse' },
              { color: C.neutral, label: 'Interval includes 0' },
            ]}
          />

          <div className="table-wrap">
            <table className="board sortable">
              <thead>
                <tr>
                  {COLS.map((c) => (
                    <th key={c.key} className={c.num ? 'num' : ''} aria-sort={view === 'all' && sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} title={c.title}>
                      <button onClick={() => onSort(c.key)}>
                        {c.label}
                        <span className="sort-ind">{view === 'all' && sort.key === c.key ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</span>
                      </button>
                    </th>
                  ))}
                  <th title={`Shrunk COG ± ${Z95}·se, on a common scale; the vertical line is zero (the ghost)`}>
                    <button onClick={() => onSort('se')}>
                      95% interval
                      <span className="sort-ind">{view === 'all' && sort.key === 'se' ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {lb.loading &&
                  Array.from({ length: 8 }, (_, i) => (
                    <tr key={i}>
                      <td colSpan={COLS.length + 1}>
                        <div className="skeleton" style={{ width: `${55 + ((i * 17) % 40)}%` }} />
                      </td>
                    </tr>
                  ))}
                {shown.map((row) => (
                  <Row key={row.nfl_id} row={row} domain={domain} />
                ))}
                {!lb.loading && !shown.length && (
                  <tr>
                    <td colSpan={COLS.length + 1} className="empty">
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

function Row({ row, domain }: { row: RankedRow; domain: [number, number] }) {
  const [lo, hi] = interval(row)
  return (
    <tr>
      <td className="num dim">{row.rank}</td>
      <td className="name">{row.player_name}</td>
      <td>
        <span className="chip">{row.player_position}</span>
      </td>
      <td className="dim">{row.team}</td>
      <td className="num">{row.n}</td>
      <td className="num dim">{signed(row.raw)}</td>
      <td className="num strong">{signed(row.cog_shrunk)}</td>
      <td title={`${signed(lo)} to ${signed(hi)} yd`}>
        <div className="interval-cell">
          <IntervalBar value={row.cog_shrunk} lo={lo} hi={hi} domain={domain} side={intervalSide(row)} />
          <span className="dim">
            {signed(lo, 1)}…{signed(hi, 1)}
          </span>
        </div>
      </td>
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

/** Renders whatever the forward test reports (it may not have run yet). */
function ForwardTest({ ft }: { ft: Record<string, unknown> }) {
  const entries = Object.entries(ft)
  const n = ft.n_players
  if (isNum(n) && n === 0 && entries.length === 1)
    return <div className="callout">Forward test (does a first-half rank predict the second half?) has not been run yet: 0 players qualify in the current export.</div>
  return (
    <div className="glass card kv-card">
      <span className="eyebrow">Forward test</span>
      <dl className="kv">
        {entries.map(([k, v]) => (
          <div key={k}>
            <dt>{metricName(k)}</dt>
            <dd>{isNum(v) ? (Number.isInteger(v) ? int(v) : fmt(v, 3)) : typeof v === 'string' ? v : JSON.stringify(v)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
