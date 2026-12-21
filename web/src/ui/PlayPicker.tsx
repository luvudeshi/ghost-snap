import { useState } from 'react'
import type { PlayIndexEntry } from '../data/types'
import { prettyEnum, resultLabel } from '../lib/format'

/** Play list with a result filter (uses the optional index extras when present). */
export function PlayPicker({ plays, current, onPick }: { plays: PlayIndexEntry[]; current: string | null; onPick: (id: string) => void }) {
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
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
