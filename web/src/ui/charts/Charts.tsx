import { type ReactNode } from 'react'
import { C, Tip, hBarPath, sgn, ticks, tipHandlers, useTip, useWidth, vBarPath } from './chartKit'

/*
 * Hand-rolled SVG charts for the Evidence and Ghosts pages. One visual
 * grammar throughout: cyan = model, dim floodlight = baseline, warm white =
 * real players, yellow = the one reference line a chart is about. Every chart
 * has a text axis label with units and a keyboard-reachable tooltip per mark.
 */

const f = (v: number, d = 2) => v.toFixed(d)
const tickText = (v: number, d: number) => (Math.abs(v) < 1e-9 ? '0' : f(v, d))
/** Decimal places that show a tick step without noise. */
const stepDigits = (ts: number[]) => {
  if (ts.length < 2) return 1
  const step = Math.abs(ts[1] - ts[0])
  for (let d = 0; d < 4; d++) if (Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-6) return d
  return 3
}

/* ------------------------------------------------------------------ HBars */

export interface BarRow {
  key: string
  label: string
  value: number
  color: string
  /** Colour of the value label (defaults: cyan bars get cyan labels, others dim). */
  valueColor?: string
  note?: string
  /** Optional text after the value, e.g. "×2.7". */
  extra?: string
}

/**
 * Horizontal bars from zero, value labelled at the bar end, with an optional
 * yellow reference line and a bottom axis carrying the unit.
 */
export function HBars({
  rows,
  unit = '',
  digits = 2,
  label,
  axisLabel,
  max: maxIn,
  reference,
  format,
  tickFormat,
}: {
  rows: BarRow[]
  unit?: string
  digits?: number
  label: string
  axisLabel?: string
  max?: number
  reference?: { value: number; label: string }
  format?: (v: number) => string
  tickFormat?: (v: number) => string
}) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  const stacked = w < 460
  const labelW = stacked ? 0 : Math.min(200, Math.round(w * 0.32))
  const valueW = rows.some((r) => r.extra) ? (stacked ? 150 : 140) : 92
  const rowH = stacked ? 48 : 40
  const barH = 16
  const padT = reference ? 22 : 4
  const axisH = axisLabel ? 46 : 0
  const max = maxIn ?? Math.max(...rows.map((r) => r.value), reference?.value ?? 0, 1e-9)
  const x0 = labelW
  const iw = Math.max(40, w - labelW - valueW)
  const sx = (v: number) => x0 + (iw * Math.max(0, v)) / max
  const plotH = rows.length * rowH
  const h = padT + plotH + axisH + 2
  const fv = format ?? ((v: number) => `${f(v, digits)}${unit}`)
  const ts = axisLabel ? ticks(0, max, stacked ? 3 : 4) : []
  const td = stepDigits(ts)
  return (
    <div ref={ref} className="chart">
      <div ref={box} className="chart-box">
        <svg width={w} height={h} role="img" aria-label={label}>
          {ts.map((v) => (
            <g key={v}>
              <line x1={sx(v)} x2={sx(v)} y1={padT} y2={padT + plotH} stroke={C.grid} />
              <text x={sx(v)} y={padT + plotH + 16} textAnchor="middle" className="tick">
                {tickFormat ? tickFormat(v) : tickText(v, td)}
              </text>
            </g>
          ))}
          {reference && (
            <g pointerEvents="none">
              <line x1={sx(reference.value)} x2={sx(reference.value)} y1={padT - 6} y2={padT + plotH} stroke={C.ref} strokeWidth={1.5} strokeDasharray="4 4" />
              <text x={sx(reference.value)} y={padT - 10} textAnchor="middle" className="ref-label">
                {reference.label}
              </text>
            </g>
          )}
          {rows.map((r, i) => {
            const top = padT + i * rowH
            const y = stacked ? top + 24 : top + (rowH - barH) / 2
            const bw = Math.max(sx(r.value) - x0, 2)
            const vc = r.valueColor ?? (r.color === C.model ? C.model : C.dim)
            const body = (
              <>
                <b>{r.label}</b>
                <span>
                  {fv(r.value)}
                  {r.extra ? ` (${r.extra})` : ''}
                </span>
                {r.note && <small>{r.note}</small>}
              </>
            )
            return (
              <g key={r.key} {...tipHandlers(show, hide, body)}>
                <rect className="hit" x={0} y={top} width={w} height={rowH} fill="transparent" />
                {stacked ? (
                  <text x={0} y={top + 15} className="ax-label">
                    {r.label}
                  </text>
                ) : (
                  <text x={labelW - 14} y={y + barH / 2} dy="0.35em" textAnchor="end" className="ax-label">
                    {r.label}
                  </text>
                )}
                <path d={hBarPath(x0, y, bw, barH, 2)} fill={r.color} />
                <text x={x0 + bw + 8} y={y + barH / 2} dy="0.35em" className="val" style={{ fill: vc }}>
                  {fv(r.value)}
                  {r.extra && <tspan className="val-extra"> {r.extra}</tspan>}
                </text>
              </g>
            )
          })}
          <line x1={x0} x2={x0} y1={padT} y2={padT + plotH} stroke={C.axis} />
          {axisLabel && (
            <text x={x0 + iw / 2} y={h - 6} textAnchor="middle" className="axis-title">
              {axisLabel}
            </text>
          )}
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
  /** Second line under the category label. */
  sub?: string
  a: number
  b: number
  n?: number
}

/** Two series per category: model (cyan) and baseline (dim floodlight). */
export function GroupedBars({
  groups,
  names,
  yLabel,
  xLabel,
  label,
  annotate,
  nUnit = 'player-frames',
}: {
  groups: Group[]
  names: [string, string]
  yLabel: string
  xLabel: string
  label: string
  annotate?: (g: Group) => string
  nUnit?: string
}) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  const narrow = w < 460
  const hasSub = groups.some((g) => g.sub)
  const showAnn = !!annotate && !narrow
  const m = { l: 52, r: 8, t: 24, b: (hasSub ? 62 : 46) + (showAnn ? 20 : 0) }
  const h = narrow ? 260 : 300
  const iw = w - m.l - m.r
  const ih = h - m.t - m.b
  const max = Math.max(...groups.flatMap((g) => [g.a, g.b]), 1e-9) * 1.1
  const ys = ticks(0, max, 4)
  const top = Math.max(max, ys[ys.length - 1])
  const sy = (v: number) => m.t + ih - (ih * v) / top
  const band = iw / Math.max(groups.length, 1)
  const bw = Math.min(34, band * 0.32)
  const yd = stepDigits(ys)
  return (
    <div ref={ref} className="chart">
      <Legend items={[{ color: C.model, label: names[0] }, { color: C.base, label: names[1] }]} />
      <div ref={box} className="chart-box">
        <svg width={w} height={h} role="img" aria-label={label}>
          {ys.map((v) => (
            <g key={v}>
              <line x1={m.l} x2={w - m.r} y1={sy(v)} y2={sy(v)} stroke={C.grid} />
              <text x={m.l - 10} y={sy(v)} dy="0.35em" textAnchor="end" className="tick">
                {tickText(v, yd)}
              </text>
            </g>
          ))}
          <text x={14} y={m.t + ih / 2} transform={`rotate(-90 14 ${m.t + ih / 2})`} textAnchor="middle" className="axis-title">
            {yLabel}
          </text>
          {groups.map((g, i) => {
            const cx = m.l + band * (i + 0.5)
            const body = (
              <>
                <b>
                  {g.label}
                  {g.sub ? ` (${g.sub})` : ''}
                </b>
                <span>
                  {names[0]}: {f(g.a)} · {names[1]}: {f(g.b)}
                </span>
                {g.n !== undefined && (
                  <small>
                    {g.n.toLocaleString('en-US')} {nUnit}
                  </small>
                )}
              </>
            )
            return (
              <g key={g.key} {...tipHandlers(show, hide, body)}>
                <rect className="hit" x={cx - band / 2 + 2} y={m.t} width={band - 4} height={ih} fill="transparent" />
                <path d={vBarPath(cx - bw - 2, sy(0), bw, sy(0) - sy(g.a), 2)} fill={C.model} />
                <path d={vBarPath(cx + 2, sy(0), bw, sy(0) - sy(g.b), 2)} fill={C.base} />
                <text x={cx - bw / 2 - 2} y={sy(g.a) - 6} textAnchor="middle" className="val small" style={{ fill: C.model }}>
                  {f(g.a, narrow ? 1 : 2)}
                </text>
                <text x={cx + bw / 2 + 2} y={sy(g.b) - 6} textAnchor="middle" className="val small" style={{ fill: C.dim }}>
                  {f(g.b, narrow ? 1 : 2)}
                </text>
                <text x={cx} y={h - m.b + 18} textAnchor="middle" className="tick strong">
                  {g.label}
                </text>
                {g.sub && band >= 72 && (
                  <text x={cx} y={h - m.b + 33} textAnchor="middle" className="tick">
                    {g.sub}
                  </text>
                )}
                {showAnn && annotate && (
                  <text x={cx} y={h - m.b + (g.sub ? 50 : 34)} textAnchor="middle" className="tick ann">
                    {annotate(g)}
                  </text>
                )}
              </g>
            )
          })}
          <line x1={m.l} x2={w - m.r} y1={sy(0)} y2={sy(0)} stroke={C.axis} />
          <text x={m.l + iw / 2} y={h - 4} textAnchor="middle" className="axis-title">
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
  sub?: string
  levels: Array<{ nominal: number; coverage: number; q?: number }>
  n?: number
}

/** Observed coverage per horizon (cyan) against yellow dashed targets. */
export function CoverageChart({ rows, label, xLabel = 'Frames after the throw' }: { rows: CoverageRow[]; label: string; xLabel?: string }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  const narrow = w < 460
  const m = { l: 52, r: narrow ? 44 : 78, t: 14, b: rows.some((r) => r.sub) ? 62 : 48 }
  const h = narrow ? 290 : 320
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
      <Legend
        items={[
          { color: C.model, label: 'Share of real positions inside the region', dot: true },
          { color: C.ref, label: 'Target (50%, 80%, 90%)', dashed: true },
        ]}
      />
      <div ref={box} className="chart-box">
        <svg width={w} height={h} role="img" aria-label={label}>
          {ticks(lo, hi, 5).map((v) => (
            <g key={v}>
              <line x1={m.l} x2={m.l + iw} y1={sy(v)} y2={sy(v)} stroke={C.grid} />
              <text x={m.l - 10} y={sy(v)} dy="0.35em" textAnchor="end" className="tick">
                {Math.round(v * 100)}%
              </text>
            </g>
          ))}
          {nominals.map((n) => (
            <g key={n} pointerEvents="none">
              <line x1={m.l} x2={m.l + iw} y1={sy(n)} y2={sy(n)} stroke={C.ref} strokeOpacity={0.75} strokeDasharray="4 5" />
              <text x={m.l + iw + 8} y={sy(n)} dy="0.35em" className="ref-label">
                {Math.round(n * 100)}%{narrow ? '' : ' target'}
              </text>
            </g>
          ))}
          <text x={14} y={m.t + ih / 2} transform={`rotate(-90 14 ${m.t + ih / 2})`} textAnchor="middle" className="axis-title">
            Coverage on test weeks
          </text>
          {rows.map((r, i) => {
            const cx = m.l + band * (i + 0.5)
            return (
              <g key={r.key}>
                {r.levels.map((l) => {
                  const body = (
                    <>
                      <b>
                        {r.label} frames · {Math.round(l.nominal * 100)}% region
                      </b>
                      <span>
                        Contained {f(l.coverage * 100, 1)}% of real positions ({sgn((l.coverage - l.nominal) * 100, 1)} pp vs target)
                      </span>
                      {r.n !== undefined && <small>{r.n.toLocaleString('en-US')} test player-frames</small>}
                    </>
                  )
                  return (
                    <g key={l.nominal} {...tipHandlers(show, hide, body)}>
                      <circle className="hit" cx={cx} cy={sy(l.coverage)} r={13} fill="transparent" />
                      <line x1={cx} x2={cx} y1={sy(l.nominal)} y2={sy(l.coverage)} stroke={C.model} strokeWidth={2} />
                      <circle cx={cx} cy={sy(l.coverage)} r={5.5} fill={C.model} stroke={C.surface} strokeWidth={2} />
                    </g>
                  )
                })}
                <text x={cx} y={h - m.b + 20} textAnchor="middle" className="tick strong">
                  {r.label}
                </text>
                {r.sub && band >= 72 && (
                  <text x={cx} y={h - m.b + 35} textAnchor="middle" className="tick">
                    {r.sub}
                  </text>
                )}
              </g>
            )
          })}
          <text x={m.l + iw / 2} y={h - 4} textAnchor="middle" className="axis-title">
            {xLabel}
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

/** Predicted vs observed frequency; dot area ∝ plays in the bin; yellow diagonal is perfect calibration. */
export function ReliabilityDiagram({ bins, label, what, unit = 'test plays' }: { bins: RelBin[]; label: string; what: string; unit?: string }) {
  const [ref, w0] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  const w = Math.min(w0, 440)
  const m = { l: 54, r: 14, t: 12, b: 48 }
  const s = w - m.l - m.r
  const h = s + m.t + m.b
  const sx = (v: number) => m.l + s * v
  const sy = (v: number) => m.t + s - s * v
  const nMax = Math.max(...bins.map((b) => b.n), 1)
  const pts = bins.filter((b) => b.n > 0)
  return (
    <div ref={ref} className="chart">
      <Legend
        items={[
          { color: C.model, label: 'Outcome model (dot size = plays)', dot: true },
          { color: C.ref, label: 'Perfect calibration', dashed: true },
        ]}
      />
      <div ref={box} className="chart-box" style={{ width: w }}>
        <svg width={w} height={h} role="img" aria-label={label}>
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <g key={v}>
              <line x1={sx(0)} x2={sx(1)} y1={sy(v)} y2={sy(v)} stroke={C.grid} />
              <line x1={sx(v)} x2={sx(v)} y1={sy(0)} y2={sy(1)} stroke={C.grid} />
              <text x={sx(0) - 10} y={sy(v)} dy="0.35em" textAnchor="end" className="tick">
                {Math.round(v * 100)}%
              </text>
              <text x={sx(v)} y={sy(0) + 18} textAnchor="middle" className="tick">
                {Math.round(v * 100)}%
              </text>
            </g>
          ))}
          <line x1={sx(0)} y1={sy(0)} x2={sx(1)} y2={sy(1)} stroke={C.ref} strokeOpacity={0.8} strokeWidth={1.5} strokeDasharray="5 5" />
          <polyline points={pts.map((b) => `${sx(b.pred)},${sy(b.obs)}`).join(' ')} fill="none" stroke={C.model} strokeOpacity={0.6} strokeWidth={1.5} />
          {pts.map((b) => {
            const r = 3.5 + 8 * Math.sqrt(b.n / nMax)
            const body = (
              <>
                <b>
                  Predicted {Math.round(b.lo * 100)}–{Math.round(b.hi * 100)}%
                </b>
                <span>
                  Average prediction {f(b.pred * 100, 1)}%, actually {f(b.obs * 100, 1)}%
                </span>
                <small>
                  {b.n.toLocaleString('en-US')} {unit}
                </small>
              </>
            )
            return (
              <g key={b.lo} {...tipHandlers(show, hide, body)}>
                <circle className="hit" cx={sx(b.pred)} cy={sy(b.obs)} r={Math.max(r + 3, 13)} fill="transparent" />
                <circle cx={sx(b.pred)} cy={sy(b.obs)} r={r} fill={C.model} fillOpacity={0.9} stroke={C.surface} strokeWidth={2} />
              </g>
            )
          })}
          <text x={m.l + s / 2} y={h - 6} textAnchor="middle" className="axis-title">
            Predicted {what} chance
          </text>
          <text x={14} y={m.t + s / 2} transform={`rotate(-90 14 ${m.t + s / 2})`} textAnchor="middle" className="axis-title">
            Observed {what} rate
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
  /** A second model of ours (hollow cyan, labelled below the main one). */
  secondary?: boolean
  note?: string
}

/** Single axis (lower is better) with reference marks (white diamonds) and our score (cyan). */
export function NumberLine({ points, unit, label, axisLabel }: { points: LinePoint[]; unit: string; label: string; axisLabel?: string }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  const m = { l: 28, r: 28 }
  const hasSecondary = points.some((p) => p.secondary)
  const h = hasSecondary ? 192 : 168
  const axisY = 84
  const vals = points.map((p) => p.value)
  const span = Math.max(...vals) - Math.min(...vals) || 1
  const lo = Math.min(...vals) - span * 0.14
  const hi = Math.max(...vals) + span * 0.14
  const sx = (v: number) => m.l + ((w - m.l - m.r) * (v - lo)) / (hi - lo)
  const anchor = (x: number): 'start' | 'middle' | 'end' => (x < 90 ? 'start' : x > w - 90 ? 'end' : 'middle')
  const sorted = [...points].sort((a, b) => a.value - b.value)
  const lane = new Map<string, number>()
  // Estimated label extents (12.5px text ≈ 6.8px per character).
  const extent = (p: LinePoint): [number, number] => {
    const x = sx(p.value)
    const tw = `${p.label} ${f(p.value, 3)}`.length * 6.8
    const a = anchor(x)
    return a === 'start' ? [x, x + tw] : a === 'end' ? [x - tw, x] : [x - tw / 2, x + tw / 2]
  }
  let lastEnd = -Infinity
  let lastLane = 0
  for (const p of sorted.filter((p) => !p.ours && !p.secondary)) {
    const [l0, l1] = extent(p)
    const l = l0 < lastEnd + 8 ? (lastLane + 1) % 2 : 0
    lane.set(p.key, l)
    lastEnd = l === 0 || l0 >= lastEnd ? l1 : Math.max(lastEnd, l1)
    lastLane = l
  }
  const ts = ticks(lo, hi, w < 460 ? 4 : 6)
  const td = stepDigits(ts)
  return (
    <div ref={ref} className="chart">
      <div ref={box} className="chart-box">
        <svg width={w} height={h} role="img" aria-label={label}>
          <line x1={m.l} x2={w - m.r} y1={axisY} y2={axisY} stroke={C.axis} strokeWidth={1.5} />
          {ts.map((v) => (
            <g key={v}>
              <line x1={sx(v)} x2={sx(v)} y1={axisY - 3} y2={axisY + 3} stroke={C.axis} />
              <text x={sx(v)} y={axisY + 18} textAnchor="middle" className="tick">
                {f(v, Math.max(td, 2))}
              </text>
            </g>
          ))}
          <text x={m.l} y={h - 6} className="axis-title">
            {axisLabel ?? `← better (lower ${unit})`}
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
            if (p.ours)
              return (
                <g key={p.key} {...tipHandlers(show, hide, body)}>
                  <circle className="hit" cx={x} cy={axisY} r={16} fill="transparent" />
                  <circle cx={x} cy={axisY} r={13} fill={C.modelSoft} />
                  <circle cx={x} cy={axisY} r={7} fill={C.model} stroke={C.surface} strokeWidth={2} />
                  <line x1={x} x2={x} y1={axisY + 10} y2={axisY + 26} stroke={C.model} strokeOpacity={0.6} />
                  <text x={anchor(x) === 'end' ? x + 8 : anchor(x) === 'start' ? x - 8 : x} y={axisY + 44} textAnchor={anchor(x)} className="val" style={{ fill: C.model }}>
                    {p.label} {f(p.value, 3)}
                  </text>
                </g>
              )
            if (p.secondary)
              return (
                <g key={p.key} {...tipHandlers(show, hide, body)}>
                  <circle className="hit" cx={x} cy={axisY} r={14} fill="transparent" />
                  <circle cx={x} cy={axisY} r={5.5} fill={C.surface} stroke={C.model} strokeWidth={2} />
                  <line x1={x} x2={x} y1={axisY + 8} y2={axisY + 50} stroke={C.model} strokeOpacity={0.35} />
                  <text x={anchor(x) === 'end' ? x + 6 : anchor(x) === 'start' ? x - 6 : x} y={axisY + 66} textAnchor={anchor(x)} className="tick strong">
                    {p.label} <tspan className="num-ink">{f(p.value, 3)}</tspan>
                  </text>
                </g>
              )
            const ly = axisY - 22 - (lane.get(p.key) ?? 0) * 22
            return (
              <g key={p.key} {...tipHandlers(show, hide, body)}>
                <rect className="hit" x={x - 14} y={ly - 16} width={28} height={axisY - ly + 24} fill="transparent" />
                <line x1={x} x2={x} y1={ly + 5} y2={axisY - 7} stroke={C.axis} />
                <rect x={x - 5} y={axisY - 5} width={10} height={10} transform={`rotate(45 ${x} ${axisY})`} fill={C.real} stroke={C.surface} strokeWidth={2} />
                <text x={x} y={ly} textAnchor={anchor(x)} className="tick strong">
                  {p.label} <tspan className="num-ink">{f(p.value, 3)}</tspan>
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

/* ----------------------------------------------------------- EstimateScale */

/**
 * One estimate on a labelled scale: a dot with an optional 95% whisker, an
 * optional yellow reference line, shaded bands and hollow secondary markers.
 */
export function EstimateScale({
  domain,
  value,
  ci,
  valueLabel,
  reference,
  bands = [],
  markers = [],
  axisLabel,
  label,
  color = C.real,
  digits = 2,
  note,
}: {
  domain: [number, number]
  value: number
  ci?: [number, number]
  valueLabel: string
  reference?: { value: number; label: string }
  bands?: Array<{ from: number; to: number; label: string; tone?: 'hi' }>
  markers?: Array<{ value: number; label: string }>
  axisLabel: string
  label: string
  color?: string
  digits?: number
  note?: ReactNode
}) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const { box, tip, show, hide } = useTip()
  const m = { l: 16, r: 16 }
  const h = 136
  const axisY = 70
  const sx = (v: number) => m.l + ((w - m.l - m.r) * (v - domain[0])) / (domain[1] - domain[0] || 1)
  const ts = ticks(domain[0], domain[1], w < 460 ? 4 : 8)
  const td = stepDigits(ts)
  const x = sx(value)
  const body = (
    <>
      <b>{valueLabel}</b>
      <span>
        {domain[0] < 0 ? sgn(value, digits) : f(value, digits)}
        {ci ? `, 95% CI ${sgn(ci[0], digits)} to ${sgn(ci[1], digits)}` : ''}
      </span>
      {note && <small>{note}</small>}
    </>
  )
  return (
    <div ref={ref} className="chart">
      <div ref={box} className="chart-box">
        <svg width={w} height={h} role="img" aria-label={label}>
          {bands.map((b) => (
            <g key={b.label} pointerEvents="none">
              <rect x={sx(b.from)} y={axisY - 22} width={sx(b.to) - sx(b.from)} height={44} fill={b.tone === 'hi' ? 'rgba(242,237,227,0.07)' : 'rgba(242,237,227,0.025)'} />
              <line x1={sx(b.from)} x2={sx(b.from)} y1={axisY - 22} y2={axisY + 22} stroke={C.grid} />
              <text x={sx(b.from) + 8} y={axisY - 28} className="tick">
                {b.label}
              </text>
            </g>
          ))}
          <line x1={m.l} x2={w - m.r} y1={axisY} y2={axisY} stroke={C.axis} />
          {ts.map((v) => (
            <g key={v}>
              <line x1={sx(v)} x2={sx(v)} y1={axisY + 18} y2={axisY + 22} stroke={C.axis} />
              <text x={sx(v)} y={axisY + 36} textAnchor="middle" className="tick">
                {domain[0] < 0 && v !== 0 ? sgn(v, td) : tickText(v, td)}
              </text>
            </g>
          ))}
          {reference && (
            <g pointerEvents="none">
              <line x1={sx(reference.value)} x2={sx(reference.value)} y1={axisY - 30} y2={axisY + 22} stroke={C.ref} strokeWidth={1.5} strokeDasharray="4 4" />
              <text x={sx(reference.value) + 6} y={axisY - 34} className="ref-label">
                {reference.label}
              </text>
            </g>
          )}
          {markers.map((mk) => (
            <g key={mk.label} {...tipHandlers(show, hide, <><b>{mk.label}</b><span>{f(mk.value, digits)}</span></>)}>
              <circle className="hit" cx={sx(mk.value)} cy={axisY} r={12} fill="transparent" />
              <circle cx={sx(mk.value)} cy={axisY} r={5} fill={C.surface} stroke={color} strokeWidth={1.5} />
              <text x={sx(mk.value)} y={axisY - 11} textAnchor="middle" className="tick">
                {f(mk.value, digits)}
              </text>
            </g>
          ))}
          <g {...tipHandlers(show, hide, body)}>
            <rect className="hit" x={Math.min(x, ci ? sx(ci[0]) : x) - 10} y={axisY - 14} width={Math.abs((ci ? sx(ci[1]) : x) - (ci ? sx(ci[0]) : x)) + 20} height={28} fill="transparent" />
            {ci && (
              <>
                <line x1={sx(ci[0])} x2={sx(ci[1])} y1={axisY} y2={axisY} stroke={color} strokeWidth={3} strokeOpacity={0.55} />
                <line x1={sx(ci[0])} x2={sx(ci[0])} y1={axisY - 6} y2={axisY + 6} stroke={color} strokeOpacity={0.7} strokeWidth={1.5} />
                <line x1={sx(ci[1])} x2={sx(ci[1])} y1={axisY - 6} y2={axisY + 6} stroke={color} strokeOpacity={0.7} strokeWidth={1.5} />
              </>
            )}
            <circle cx={x} cy={axisY} r={7} fill={color} stroke={C.surface} strokeWidth={2.5} />
          </g>
          {(() => {
            const right = ci ? sx(ci[1]) : x
            const left = ci ? sx(ci[0]) : x
            const roomRight = w - m.r - right > 60
            return (
              <text x={roomRight ? right + 12 : left - 12} y={axisY} dy="0.35em" textAnchor={roomRight ? 'start' : 'end'} className="val big" pointerEvents="none" style={{ fill: color }}>
                {domain[0] < 0 ? sgn(value, digits) : f(value, digits)}
              </text>
            )
          })()}
          <text x={m.l} y={h - 4} className="axis-title">
            {axisLabel}
          </text>
        </svg>
        <Tip tip={tip} width={w} />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ IntervalBar */

export type Side = 'above' | 'below' | 'zero'
export const sideColor = (side: Side) => (side === 'above' ? C.good : side === 'below' ? C.bad : C.dim)

/** Dot-and-whisker for table cells on a shared domain; the yellow tick is zero (the ghost). */
export function IntervalBar({ value, lo, hi, domain, side, width = 180 }: { value: number; lo: number; hi: number; domain: [number, number]; side: Side; width?: number }) {
  const h = 22
  const sx = (v: number) => 5 + ((width - 10) * (v - domain[0])) / (domain[1] - domain[0] || 1)
  const color = sideColor(side)
  const z = sx(0)
  return (
    <svg width={width} height={h} className="interval" aria-hidden>
      <line x1={5} x2={width - 5} y1={h / 2} y2={h / 2} stroke={C.grid} />
      <line x1={z} x2={z} y1={0} y2={h} stroke={C.ref} strokeOpacity={0.55} />
      <line x1={sx(lo)} x2={sx(hi)} y1={h / 2} y2={h / 2} stroke={color} strokeWidth={side === 'zero' ? 2 : 3} strokeOpacity={side === 'zero' ? 0.45 : 0.6} strokeLinecap="round" />
      <circle cx={sx(value)} cy={h / 2} r={4.5} fill={color} stroke={C.surface} strokeWidth={1.5} />
    </svg>
  )
}

/** Tick scale that sits in the interval column header, aligned with IntervalBar. */
export function IntervalAxis({ domain, width = 180 }: { domain: [number, number]; width?: number }) {
  const sx = (v: number) => 5 + ((width - 10) * (v - domain[0])) / (domain[1] - domain[0] || 1)
  const ts = ticks(domain[0], domain[1], 4)
  const td = stepDigits(ts)
  return (
    <svg width={width} height={16} className="interval-axis" aria-hidden>
      {ts.map((v) => (
        <text key={v} x={sx(v)} y={11} textAnchor="middle" className={v === 0 ? 'zero' : undefined}>
          {v === 0 ? '0' : sgn(v, td)}
        </text>
      ))}
    </svg>
  )
}

/* ----------------------------------------------------------------- Legend */

export function Legend({ items }: { items: Array<{ color: string; label: ReactNode; dashed?: boolean; dot?: boolean }> }) {
  return (
    <div className="chart-legend">
      {items.map((it, i) => (
        <span key={i}>
          <i
            className={it.dashed ? 'lg-dash' : it.dot ? 'lg-dot' : 'lg-bar'}
            style={it.dashed ? { borderTopColor: it.color } : { background: it.color }}
          />
          {it.label}
        </span>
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
