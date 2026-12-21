import { Fragment, type ReactNode } from 'react'
import { C, Tip, hBarPath, ticks, useTip, useWidth, vBarPath } from './chartKit'

const f = (v: number, d = 2) => v.toFixed(d)

/* ------------------------------------------------------------------ HBars */

export interface BarRow {
  key: string
  label: string
  value: number
  color: string
  note?: string
}

/** Horizontal bars from zero, value labelled at the bar end. */
export function HBars({ rows, unit = '', digits = 2, label }: { rows: BarRow[]; unit?: string; digits?: number; label: string }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  // Narrow screens: label above each bar instead of beside it.
  const stacked = w < 440
  const labelW = stacked ? 0 : Math.min(180, w * 0.36)
  const valueW = 72
  const rowH = stacked ? 44 : 34
  const barH = 14
  const max = Math.max(...rows.map((r) => r.value), 1e-9)
  const sx = (v: number) => ((w - labelW - valueW) * v) / max
  const h = rows.length * rowH + 4
  return (
    <div ref={ref} className="chart">
      <div ref={box} className="chart-box">
        <svg width={w} height={h} role="img" aria-label={label}>
          {rows.map((r, i) => {
            const y = stacked ? i * rowH + 22 : i * rowH + (rowH - barH) / 2
            const bw = Math.max(sx(r.value), 2)
            const body = (
              <>
                <b>{r.label}</b>
                <span>
                  {f(r.value, digits)}
                  {unit}
                </span>
                {r.note && <small>{r.note}</small>}
              </>
            )
            return (
              <g key={r.key} onPointerMove={(e) => show(e, body)} onPointerLeave={hide} tabIndex={0} onFocus={(e) => show(e, body)} onBlur={hide}>
                <rect x={0} y={i * rowH} width={w} height={rowH} fill="transparent" />
                {stacked ? (
                  <text x={0} y={i * rowH + 13} className="ax-label">
                    {r.label}
                  </text>
                ) : (
                  <text x={labelW - 12} y={y + barH / 2} dy="0.35em" textAnchor="end" className="ax-label">
                    {r.label}
                  </text>
                )}
                <path d={hBarPath(labelW, y, bw, barH)} fill={r.color} />
                <text x={labelW + bw + 8} y={y + barH / 2} dy="0.35em" className="val">
                  {f(r.value, digits)}
                  {unit}
                </text>
              </g>
            )
          })}
          {!stacked && <line x1={labelW} x2={labelW} y1={0} y2={h - 4} stroke={C.axis} />}
        </svg>
        <Tip tip={tip} width={w} />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ GroupedBars */

export interface Group {
  key: string
  label: string
  a: number
  b: number
  n?: number
}

/** Two series per category (model vs baseline), with a legend. */
export function GroupedBars({
  groups,
  names,
  yLabel,
  xLabel,
  label,
  annotate,
}: {
  groups: Group[]
  names: [string, string]
  yLabel: string
  xLabel: string
  label: string
  annotate?: (g: Group) => string
}) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  const m = { l: w < 440 ? 36 : 44, r: 8, t: 26, b: 44 }
  const h = 260
  const iw = w - m.l - m.r
  const ih = h - m.t - m.b
  const max = Math.max(...groups.flatMap((g) => [g.a, g.b]), 1e-9) * 1.08
  const ys = ticks(0, max, 4)
  const top = Math.max(max, ys[ys.length - 1])
  const sy = (v: number) => m.t + ih - (ih * v) / top
  const band = iw / Math.max(groups.length, 1)
  const bw = Math.min(28, band * 0.3)
  return (
    <div ref={ref} className="chart">
      <Legend items={[{ color: C.model, label: names[0] }, { color: C.base, label: names[1] }]} />
      <div ref={box} className="chart-box">
        <svg width={w} height={h} role="img" aria-label={label}>
          {ys.map((v) => (
            <g key={v}>
              <line x1={m.l} x2={w - m.r} y1={sy(v)} y2={sy(v)} stroke={C.grid} />
              <text x={m.l - 8} y={sy(v)} dy="0.35em" textAnchor="end" className="tick">
                {v}
              </text>
            </g>
          ))}
          <text x={12} y={m.t + ih / 2} transform={`rotate(-90 12 ${m.t + ih / 2})`} textAnchor="middle" className="tick">
            {yLabel}
          </text>
          {groups.map((g, i) => {
            const cx = m.l + band * (i + 0.5)
            const body = (
              <>
                <b>{g.label}</b>
                <span>
                  {names[0]} {f(g.a)} · {names[1]} {f(g.b)}
                </span>
                {g.n !== undefined && <small>{g.n.toLocaleString('en-US')} player-frames</small>}
              </>
            )
            return (
              <g key={g.key} onPointerMove={(e) => show(e, body)} onPointerLeave={hide} tabIndex={0} onFocus={(e) => show(e, body)} onBlur={hide}>
                <rect x={cx - band / 2} y={m.t} width={band} height={ih} fill="transparent" />
                <path d={vBarPath(cx - bw - 1, sy(0), bw, sy(0) - sy(g.a))} fill={C.model} />
                <path d={vBarPath(cx + 1, sy(0), bw, sy(0) - sy(g.b))} fill={C.base} />
                {annotate && (
                  <text x={cx} y={sy(Math.max(g.a, g.b)) - 8} textAnchor="middle" className="val small">
                    {annotate(g)}
                  </text>
                )}
                <text x={cx} y={h - m.b + 18} textAnchor="middle" className="tick">
                  {g.label}
                </text>
              </g>
            )
          })}
          <line x1={m.l} x2={w - m.r} y1={sy(0)} y2={sy(0)} stroke={C.axis} />
          <text x={m.l + iw / 2} y={h - 6} textAnchor="middle" className="tick">
            {xLabel}
          </text>
        </svg>
        <Tip tip={tip} width={w} />
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- Coverage */

export interface CoverageRow {
  key: string
  label: string
  levels: Array<{ nominal: number; coverage: number; q?: number }>
  n?: number
}

/** Empirical coverage per horizon against dashed nominal targets. */
export function CoverageChart({ rows, label }: { rows: CoverageRow[]; label: string }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  const m = { l: 40, r: w < 440 ? 58 : 72, t: 12, b: 44 }
  const h = 280
  const iw = w - m.l - m.r
  const ih = h - m.t - m.b
  const nominals = [...new Set(rows.flatMap((r) => r.levels.map((l) => l.nominal)))].sort((a, b) => a - b)
  const vals = rows.flatMap((r) => r.levels.flatMap((l) => [l.coverage, l.nominal]))
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 0.06) * 20) / 20)
  const hi = Math.min(1, Math.ceil((Math.max(...vals) + 0.04) * 20) / 20)
  const sy = (v: number) => m.t + ih - (ih * (v - lo)) / (hi - lo || 1)
  const band = iw / Math.max(rows.length, 1)
  return (
    <div ref={ref} className="chart">
      <div ref={box} className="chart-box">
        <svg width={w} height={h} role="img" aria-label={label}>
          {ticks(lo, hi, 5).map((v) => (
            <g key={v}>
              <line x1={m.l} x2={m.l + iw} y1={sy(v)} y2={sy(v)} stroke={C.grid} />
              <text x={m.l - 8} y={sy(v)} dy="0.35em" textAnchor="end" className="tick">
                {Math.round(v * 100)}%
              </text>
            </g>
          ))}
          {nominals.map((n) => (
            <g key={n}>
              <line x1={m.l} x2={m.l + iw} y1={sy(n)} y2={sy(n)} stroke={C.dim} strokeDasharray="5 5" />
              <text x={m.l + iw + 8} y={sy(n)} dy="0.35em" className="tick strong">
                {Math.round(n * 100)}%{w < 440 ? '' : ' target'}
              </text>
            </g>
          ))}
          {rows.map((r, i) => {
            const cx = m.l + band * (i + 0.5)
            return (
              <g key={r.key}>
                {r.levels.map((l) => {
                  const body = (
                    <>
                      <b>
                        {r.label} · {Math.round(l.nominal * 100)}% region
                      </b>
                      <span>Covered {f(l.coverage * 100, 1)}% of real positions</span>
                      {l.q !== undefined && <small>Radius scale q = {f(l.q)}</small>}
                      {r.n !== undefined && <small>{r.n.toLocaleString('en-US')} test points</small>}
                    </>
                  )
                  return (
                    <g key={l.nominal} onPointerMove={(e) => show(e, body)} onPointerLeave={hide} tabIndex={0} onFocus={(e) => show(e, body)} onBlur={hide}>
                      <line x1={cx} x2={cx} y1={sy(l.nominal)} y2={sy(l.coverage)} stroke={C.model} strokeWidth={2} />
                      <circle cx={cx} cy={sy(l.coverage)} r={5} fill={C.model} stroke={C.surface} strokeWidth={2} />
                      <circle cx={cx} cy={sy(l.coverage)} r={12} fill="transparent" />
                    </g>
                  )
                })}
                <text x={cx} y={h - m.b + 18} textAnchor="middle" className="tick">
                  {r.label}
                </text>
              </g>
            )
          })}
          <text x={m.l + iw / 2} y={h - 6} textAnchor="middle" className="tick">
            Frames after the throw
          </text>
        </svg>
        <Tip tip={tip} width={w} />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ Reliability */

export interface RelBin {
  lo: number
  hi: number
  n: number
  pred: number
  obs: number
}

/** Predicted vs observed frequency; dot area ∝ plays in the bin. */
export function ReliabilityDiagram({ bins, label, what }: { bins: RelBin[]; label: string; what: string }) {
  const [ref, w0] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  const w = Math.min(w0, 420)
  const m = { l: 46, r: 12, t: 12, b: 44 }
  const s = w - m.l - m.r
  const h = s + m.t + m.b
  const sx = (v: number) => m.l + s * v
  const sy = (v: number) => m.t + s - s * v
  const nMax = Math.max(...bins.map((b) => b.n), 1)
  const pts = bins.filter((b) => b.n > 0)
  return (
    <div ref={ref} className="chart">
      <Legend items={[{ color: C.model, label: 'Outcome model' }, { color: C.dim, label: 'Perfect calibration', dashed: true }]} />
      <div ref={box} className="chart-box" style={{ width: w }}>
        <svg width={w} height={h} role="img" aria-label={label}>
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <g key={v}>
              <line x1={sx(0)} x2={sx(1)} y1={sy(v)} y2={sy(v)} stroke={C.grid} />
              <line x1={sx(v)} x2={sx(v)} y1={sy(0)} y2={sy(1)} stroke={C.grid} />
              <text x={sx(0) - 8} y={sy(v)} dy="0.35em" textAnchor="end" className="tick">
                {Math.round(v * 100)}%
              </text>
              <text x={sx(v)} y={sy(0) + 16} textAnchor="middle" className="tick">
                {Math.round(v * 100)}%
              </text>
            </g>
          ))}
          <line x1={sx(0)} y1={sy(0)} x2={sx(1)} y2={sy(1)} stroke={C.dim} strokeDasharray="5 5" />
          <polyline points={pts.map((b) => `${sx(b.pred)},${sy(b.obs)}`).join(' ')} fill="none" stroke={C.model} strokeWidth={2} />
          {pts.map((b) => {
            const r = 4 + 7 * Math.sqrt(b.n / nMax)
            const body = (
              <>
                <b>
                  Predicted {Math.round(b.lo * 100)}–{Math.round(b.hi * 100)}%
                </b>
                <span>
                  Mean prediction {f(b.pred * 100, 1)}% · observed {f(b.obs * 100, 1)}%
                </span>
                <small>{b.n.toLocaleString('en-US')} test plays</small>
              </>
            )
            return (
              <g key={b.lo} onPointerMove={(e) => show(e, body)} onPointerLeave={hide} tabIndex={0} onFocus={(e) => show(e, body)} onBlur={hide}>
                <circle cx={sx(b.pred)} cy={sy(b.obs)} r={r} fill={C.model} fillOpacity={0.85} stroke={C.surface} strokeWidth={2} />
                <circle cx={sx(b.pred)} cy={sy(b.obs)} r={Math.max(r, 12)} fill="transparent" />
              </g>
            )
          })}
          <text x={m.l + s / 2} y={h - 6} textAnchor="middle" className="tick">
            Predicted {what}
          </text>
          <text x={12} y={m.t + s / 2} transform={`rotate(-90 12 ${m.t + s / 2})`} textAnchor="middle" className="tick">
            Observed {what}
          </text>
        </svg>
        <Tip tip={tip} width={w} />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------- NumberLine */

export interface LinePoint {
  key: string
  label: string
  value: number
  ours?: boolean
  note?: string
}

/** Single axis (lower is better) with reference marks and our score. */
export function NumberLine({ points, unit, label }: { points: LinePoint[]; unit: string; label: string }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  const m = { l: 24, r: 24 }
  const h = 150
  const axisY = 78
  const vals = points.map((p) => p.value)
  const span = Math.max(...vals) - Math.min(...vals) || 1
  const lo = Math.min(...vals) - span * 0.12
  const hi = Math.max(...vals) + span * 0.12
  const sx = (v: number) => m.l + ((w - m.l - m.r) * (v - lo)) / (hi - lo)
  // Stagger labels that would collide.
  const anchor = (x: number): 'start' | 'middle' | 'end' => (x < 70 ? 'start' : x > w - 70 ? 'end' : 'middle')
  const sorted = [...points].sort((a, b) => a.value - b.value)
  const lane = new Map<string, number>()
  // Estimated label extents (11.5px text ≈ 6.4px per character).
  const extent = (p: LinePoint): [number, number] => {
    const x = sx(p.value)
    const tw = `${p.label} · ${f(p.value, 3)}`.length * 6.4
    const a = anchor(x)
    return a === 'start' ? [x, x + tw] : a === 'end' ? [x - tw, x] : [x - tw / 2, x + tw / 2]
  }
  let lastEnd = -Infinity
  let lastLane = 0
  for (const p of sorted.filter((p) => !p.ours)) {
    const [l0, l1] = extent(p)
    const l = l0 < lastEnd + 8 ? (lastLane + 1) % 2 : 0
    lane.set(p.key, l)
    lastEnd = l === 0 || l0 >= lastEnd ? l1 : Math.max(lastEnd, l1)
    lastLane = l
  }
  return (
    <div ref={ref} className="chart">
      <div ref={box} className="chart-box">
        <svg width={w} height={h} role="img" aria-label={label}>
          <defs>
            <linearGradient id="nl-grad" x1="0" x2="1">
              <stop offset="0" stopColor={C.model} stopOpacity={0.5} />
              <stop offset="1" stopColor={C.axis} stopOpacity={0.4} />
            </linearGradient>
          </defs>
          <line x1={m.l} x2={w - m.r} y1={axisY} y2={axisY} stroke="url(#nl-grad)" strokeWidth={2} />
          {ticks(lo, hi, 6).map((v) => (
            <g key={v}>
              <line x1={sx(v)} x2={sx(v)} y1={axisY - 3} y2={axisY + 3} stroke={C.axis} />
              <text x={sx(v)} y={axisY + 18} textAnchor="middle" className="tick">
                {v}
              </text>
            </g>
          ))}
          <text x={m.l} y={h - 6} className="tick">
            ← better (lower {unit})
          </text>
          {points.map((p) => {
            const x = sx(p.value)
            const body = (
              <>
                <b>{p.label}</b>
                <span>
                  {f(p.value, 4)} {unit}
                </span>
                {p.note && <small>{p.note}</small>}
              </>
            )
            const ev = { onPointerMove: (e: React.PointerEvent) => show(e, body), onPointerLeave: hide, tabIndex: 0, onFocus: (e: React.FocusEvent) => show(e, body), onBlur: hide }
            if (p.ours)
              return (
                <g key={p.key} {...ev}>
                  <circle cx={x} cy={axisY} r={8} fill={C.model} stroke={C.surface} strokeWidth={2} />
                  <circle cx={x} cy={axisY} r={16} fill="transparent" />
                  <text x={anchor(x) === 'end' ? x + 8 : anchor(x) === 'start' ? x - 8 : x} y={axisY + 40} textAnchor={anchor(x)} className="val">
                    {p.label} · {f(p.value, 3)}
                  </text>
                </g>
              )
            const ly = axisY - 18 - (lane.get(p.key) ?? 0) * 20
            return (
              <g key={p.key} {...ev}>
                <line x1={x} x2={x} y1={ly + 4} y2={axisY - 6} stroke={C.dim} />
                <rect x={x - 5} y={axisY - 5} width={10} height={10} transform={`rotate(45 ${x} ${axisY})`} fill={C.ink} stroke={C.surface} strokeWidth={2} />
                <rect x={x - 14} y={ly - 14} width={28} height={axisY - ly + 20} fill="transparent" />
                <text x={x} y={ly} textAnchor={anchor(x)} className="tick strong">
                  {p.label} · {f(p.value, 3)}
                </text>
              </g>
            )
          })}
        </svg>
        <Tip tip={tip} width={w} />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ IntervalBar */

/** Compact estimate ± interval for table cells, on a shared domain. */
export function IntervalBar({ value, lo, hi, domain, side, width = 170 }: { value: number; lo: number; hi: number; domain: [number, number]; side: 'above' | 'below' | 'zero'; width?: number }) {
  const h = 18
  const sx = (v: number) => 4 + ((width - 8) * (v - domain[0])) / (domain[1] - domain[0] || 1)
  const color = side === 'above' ? C.model : side === 'below' ? C.base : C.neutral
  return (
    <svg width={width} height={h} className="interval" aria-hidden>
      <line x1={sx(0)} x2={sx(0)} y1={1} y2={h - 1} stroke={C.axis} />
      <line x1={sx(lo)} x2={sx(hi)} y1={h / 2} y2={h / 2} stroke={color} strokeWidth={4} strokeLinecap="round" strokeOpacity={0.55} />
      <circle cx={sx(value)} cy={h / 2} r={4.5} fill={color} stroke={C.surface} strokeWidth={2} />
    </svg>
  )
}

/* ----------------------------------------------------------------- Legend */

export function Legend({ items }: { items: Array<{ color: string; label: ReactNode; dashed?: boolean }> }) {
  return (
    <div className="chart-legend">
      {items.map((it, i) => (
        <Fragment key={i}>
          <span>
            <i style={it.dashed ? { background: 'none', borderTop: `2px dashed ${it.color}`, height: 0 } : { background: it.color }} />
            {it.label}
          </span>
        </Fragment>
      ))}
    </div>
  )
}

/** Share meter (0–1) for a single proportion. */
export function Meter({ value, label }: { value: number; label: string }) {
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} aria-label={label}>
      <div style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  )
}
