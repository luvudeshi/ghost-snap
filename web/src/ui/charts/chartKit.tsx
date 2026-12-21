import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react'

/**
 * Shared bits for the hand-rolled SVG charts. Colours follow DESIGN.md:
 * cyan is the model and nothing else, dim floodlight is a baseline or
 * comparison, warm white is a real player, and telestrator yellow is kept for
 * the single reference line or number a chart is about.
 */
export const C = {
  model: '#5fe9ff', // --ghost: GhostNet / anything the model produced
  modelSoft: 'rgba(95, 233, 255, 0.22)',
  base: 'rgba(242, 237, 227, 0.26)', // dim floodlight: baselines
  baseInk: '#a9b2c0', // value labels for baselines (--ink-dim)
  real: '#f2ede3', // --ink: real players / observed
  ref: '#ffd23f', // --tele: the reference that matters
  neutral: '#67758b', // --ink-faint
  grid: 'rgba(242, 237, 227, 0.07)',
  axis: 'rgba(242, 237, 227, 0.3)',
  ink: '#f2ede3',
  dim: '#a9b2c0',
  faint: '#67758b',
  surface: '#0a1728', // --bg-2, used as a halo around marks
  good: '#5be3a0',
  bad: '#ff5a6e',
}

export function useWidth<T extends HTMLElement>(fallback = 560): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(fallback)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.floor(e.contentRect.width))))
    ro.observe(el)
    setW(Math.max(240, Math.floor(el.getBoundingClientRect().width)))
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

export interface TipState {
  x: number
  y: number
  body: ReactNode
}

/** Tooltip positioned relative to the chart box. */
export function useTip() {
  const box = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<TipState | null>(null)
  const show = useCallback((e: React.PointerEvent | React.MouseEvent | React.FocusEvent, body: ReactNode) => {
    const r = box.current?.getBoundingClientRect()
    if (!r) return
    let x: number
    let y: number
    if ('clientX' in e) {
      x = e.clientX - r.left
      y = e.clientY - r.top
    } else {
      const t = (e.target as Element).getBoundingClientRect()
      x = t.left + t.width / 2 - r.left
      y = t.top - r.top
    }
    setTip({ x, y, body })
  }, [])
  const hide = useCallback(() => setTip(null), [])
  return { box, tip, show, hide }
}

export function Tip({ tip, width }: { tip: TipState | null; width: number }) {
  if (!tip) return null
  const left = Math.min(Math.max(tip.x + 14, 4), width - 200)
  return (
    <div className="chart-tip" style={{ left, top: Math.max(tip.y - 12, 0) }} role="status">
      {tip.body}
    </div>
  )
}

/** "Nice" tick values for [lo, hi]. */
export function ticks(lo: number, hi: number, count = 4): number[] {
  const span = hi - lo || 1
  const raw = span / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? raw
  const out: number[] = []
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toFixed(10)))
  return out
}

/** Horizontal bar path with a 4px rounded data end and a square baseline end. */
export function hBarPath(x0: number, y: number, w: number, h: number, r = 4): string {
  if (w <= 0) return ''
  const rr = Math.min(r, w, h / 2)
  return `M${x0},${y}H${x0 + w - rr}Q${x0 + w},${y} ${x0 + w},${y + rr}V${y + h - rr}Q${x0 + w},${y + h} ${x0 + w - rr},${y + h}H${x0}Z`
}

/** Vertical bar path, rounded at the top, anchored to the baseline. */
export function vBarPath(x: number, yBase: number, w: number, h: number, r = 4): string {
  if (h <= 0) return ''
  const rr = Math.min(r, h, w / 2)
  const top = yBase - h
  return `M${x},${yBase}V${top + rr}Q${x},${top} ${x + rr},${top}H${x + w - rr}Q${x + w},${top} ${x + w},${top + rr}V${yBase}Z`
}

/** Pointer + keyboard handlers that show `body` in the chart tooltip. */
export function tipHandlers(show: ReturnType<typeof useTip>['show'], hide: () => void, body: ReactNode) {
  return {
    tabIndex: 0,
    onPointerMove: (e: React.PointerEvent) => show(e, body),
    onPointerLeave: hide,
    onFocus: (e: React.FocusEvent) => show(e, body),
    onBlur: hide,
  }
}

/** Signed number with a real minus sign. */
export const sgn = (v: number, d = 2): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`
