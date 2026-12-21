import { useEffect, useRef } from 'react'
import { tele } from './teleState'

const N = 48

/** A hand-drawn loop (slight spiral overshoot, wobble) around two screen points. */
function loopPath(ax: number, ay: number, bx: number, by: number, seed: number): string {
  const mx = (ax + bx) / 2
  const my = (ay + by) / 2
  const d = Math.hypot(bx - ax, by - ay)
  const th = Math.atan2(by - ay, bx - ax)
  const rx = d / 2 + 34
  const ry = Math.max(30, Math.min(64, d * 0.42 + 18))
  const cos = Math.cos(th)
  const sin = Math.sin(th)
  const a0 = -0.5
  const a1 = Math.PI * 2 + 0.35
  let s = ''
  for (let i = 0; i <= N; i++) {
    const u = i / N
    const a = a0 + (a1 - a0) * u
    const grow = 1 + 0.1 * u
    const wob = 1 + 0.035 * Math.sin(3 * a + seed) + 0.02 * Math.sin(7 * a + seed * 2)
    const x = Math.cos(a) * rx * grow * wob
    const y = Math.sin(a) * ry * grow * wob
    s += `${i ? 'L' : 'M'}${(mx + x * cos - y * sin).toFixed(1)} ${(my + x * sin + y * cos).toFixed(1)}`
  }
  return s
}

/**
 * Yellow telestrator overlay: circles the focus defender and his ghost as the
 * ball flies, and calls out how far apart they are. Updated imperatively from
 * the scene's per-frame projection (no React renders per frame).
 */
export function Telestrator({ name }: { name: string | null }) {
  const root = useRef<SVGSVGElement>(null)
  const loop = useRef<SVGPathElement>(null)
  const link = useRef<SVGLineElement>(null)
  const label = useRef<SVGGElement>(null)
  const num = useRef<SVGTextElement>(null)
  const catchMark = useRef<SVGGElement>(null)

  useEffect(() => {
    let raf = 0
    const seed = 1.7
    let shown = 0
    let last = performance.now()
    let lx = 0
    let ly = 0
    const step = (now: number) => {
      raf = requestAnimationFrame(step)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const target = tele.visible ? 1 : 0
      shown += (target - shown) * (1 - Math.exp(-8 * dt))
      const svg = root.current
      if (!svg) return
      svg.style.opacity = shown.toFixed(3)
      if (shown < 0.01) return
      loop.current?.setAttribute('d', loopPath(tele.ax, tele.ay, tele.bx, tele.by, seed))
      loop.current?.setAttribute('stroke-dashoffset', (1 - tele.drawn).toFixed(3))
      link.current?.setAttribute('x1', tele.ax.toFixed(1))
      link.current?.setAttribute('y1', tele.ay.toFixed(1))
      link.current?.setAttribute('x2', tele.bx.toFixed(1))
      link.current?.setAttribute('y2', tele.by.toFixed(1))
      // Label sits above the loop; eased so it doesn't jitter with the players.
      const tx = (tele.ax + tele.bx) / 2
      const ty = Math.min(tele.ay, tele.by) - 70
      lx = lx ? lx + (tx - lx) * (1 - Math.exp(-6 * dt)) : tx
      ly = ly ? ly + (ty - ly) * (1 - Math.exp(-6 * dt)) : ty
      label.current?.setAttribute('transform', `translate(${lx.toFixed(1)} ${ly.toFixed(1)})`)
      if (num.current) num.current.textContent = `${tele.gap.toFixed(1)} yd`
      catchMark.current?.setAttribute('transform', `translate(${tele.cx.toFixed(1)} ${tele.cy.toFixed(1)})`)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <svg ref={root} className="telestrator" aria-hidden="true" style={{ opacity: 0 }}>
      <defs>
        <filter id="tele-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g ref={catchMark} className="tele-catch">
        <path d="M-9 -9 L9 9 M9 -9 L-9 9" />
      </g>
      <line ref={link} className="tele-link" />
      <path ref={loop} className="tele-loop" pathLength={1} strokeDasharray="1 1" filter="url(#tele-glow)" />
      <g ref={label} className="tele-label">
        <text ref={num} className="tele-num" textAnchor="middle" y="0">
          0.0 yd
        </text>
        <text className="tele-sub" textAnchor="middle" y="22">
          {name ? `${name} vs his ghost` : 'real defender vs his ghost'}
        </text>
      </g>
    </svg>
  )
}
