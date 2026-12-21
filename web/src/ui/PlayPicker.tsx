import { useEffect, useRef, useState } from 'react'
import type { PlayIndexEntry } from '../data/types'
import { prettyEnum, resultLabel } from '../lib/format'
import { formatPts } from '../lib/whatifDelta'
import './hud.css'

const wide = () => typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1100px) and (min-height: 720px)').matches

/** Collapsible play list with a result filter (uses the optional index extras when present). */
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
  const [open, setOpen] = useState(wide)
  const [filter, setFilter] = useState<string>('all')
  const shown = plays.filter((p) => filter === 'all' || resultLabel(String(p.pass_result ?? '')).code === filter)
  const listRef = useRef<HTMLUListElement>(null)
  // Keep the current play visible in the list (scrolls only the list, never the page).
  useEffect(() => {
    const ul = listRef.current
    const on = ul?.querySelector<HTMLElement>('button.on')
    if (!ul || !on) return
    const top = on.offsetTop - ul.offsetTop
    if (top < ul.scrollTop || top + on.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = top - 8
  }, [current, open, shown.length])
  return (
    <section className={`plays ${open ? 'open' : ''}`} aria-label="Plays">
      <header className="plays-head">
        <button className="plays-toggle" aria-expanded={open} aria-controls="play-list" onClick={() => setOpen((o) => !o)}>
          <span>Plays</span>
          <b>{shown.length}</b>
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3 4.5 6 7.5 9 4.5" />
          </svg>
        </button>
        {open && (
          <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by result">
            <option value="all">All results</option>
            <option value="C">Complete</option>
            <option value="I">Incomplete</option>
            <option value="IN">Intercepted</option>
          </select>
        )}
      </header>
      {outer && (
        <div className="plays-filter">
          <span>{outer.label}</span>
          <button className="link-btn" onClick={outer.onClear} aria-label="Show all plays">
            All plays
          </button>
        </div>
      )}
      {open && !shown.length && <p className="plays-empty">No exported plays match.</p>}
      {open && shown.length > 0 && (
        <ul id="play-list" ref={listRef}>
          {shown.map((p) => {
            const on = p.id === current
            const tt = p.try_this && Number.isFinite(p.try_this.dp_complete) ? p.try_this : null
            return (
              <li key={p.id}>
                <button className={on ? 'on' : ''} aria-current={on ? 'true' : undefined} onClick={() => onPick(p.id)}>
                  <span className="plays-title">{p.title}</span>
                  <span className="plays-meta">
                    {p.pass_result && <span>{resultLabel(String(p.pass_result)).label}</span>}
                    {p.depth !== undefined && <span>{Math.round(p.depth)} yd air</span>}
                    {p.coverage && <span>{prettyEnum(p.coverage)}</span>}
                    {tt && (
                      <span
                        className={`plays-try ${tt.dp_complete < 0 ? 'good' : 'bad'}`}
                        title="Try this: nearest modelled defender moved 2 yd toward the catch; change in completion chance"
                      >
                        <small>Try</small> {formatPts(tt.dp_complete)}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
