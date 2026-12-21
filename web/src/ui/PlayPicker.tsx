import { useState } from 'react'
import type { PlayIndexEntry } from '../data/types'
import { prettyEnum, resultLabel } from '../lib/format'
import { formatPts } from '../lib/whatifDelta'

/** Play list with a result filter (uses the optional index extras when present). */
export function PlayPicker({
  plays,
  current,
  onPick,
  filter: outer,
}: {
  plays: PlayIndexEntry[]
  current: string | null
  onPick: (id: string) => void
  /** An outside filter (e.g. one defender's plays) with a way to clear it. */
  filter?: { label: string; onClear: () => void }
}) {
  const [open, setOpen] = useState(true)
  const [filter, setFilter] = useState<string>('all')
  const shown = plays.filter((p) => filter === 'all' || resultLabel(String(p.pass_result ?? '')).code === filter)
  return (
    <div className="picker glass">
      <header>
        <span className="eyebrow">Plays · {plays.length}</span>
        <div className="row" style={{ display: 'flex', gap: 6 }}>
          {open && (
            <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by result">
              <option value="all">All</option>
              <option value="C">Complete</option>
              <option value="I">Incomplete</option>
              <option value="IN">Intercepted</option>
            </select>
          )}
          <button className="btn" onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide' : 'Show'}
          </button>
        </div>
      </header>
      {outer && (
        <div className="picker-filter">
          <span className="chip on">{outer.label}</span>
          <button className="btn" onClick={outer.onClear} aria-label="Show all plays">
            All plays
          </button>
        </div>
      )}
      {open && outer && !shown.length && <p className="picker-empty">No exported plays match.</p>}
      {open && (
        <ul>
          {shown.map((p) => (
            <li key={p.id}>
              <button className={p.id === current ? 'on' : ''} onClick={() => onPick(p.id)}>
                <span className="title">{p.title}</span>
                <span className="meta">
                  {p.pass_result && <span className="chip">{resultLabel(String(p.pass_result)).label}</span>}
                  {p.depth !== undefined && <span className="chip">{Math.round(p.depth)} yd air</span>}
                  {p.coverage && <span className="chip">{prettyEnum(p.coverage)}</span>}
                  {p.try_this && Number.isFinite(p.try_this.dp_complete) && (
                    <span className={`chip try ${p.try_this.dp_complete < 0 ? 'good' : ''}`} title="Try this: nearest modelled defender moved 2 yd toward the catch; change in P(complete)">
                      +2 yd → {formatPts(p.try_this.dp_complete)}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
