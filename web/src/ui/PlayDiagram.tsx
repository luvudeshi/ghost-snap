import { useEffect, useMemo, useRef, useState } from 'react'
import type { PlayData, XY } from '../data/types'
import { samplePath, sampleTrack } from '../lib/interp'
import { actionBounds, positionAt } from '../lib/story'

/**
 * Lightweight top-down replay of the ball-in-air phase (SVG, no WebGL):
 * real defenders, their model ghosts and the ball. Used where a 3D scene
 * would cost too much (Story page, small screens).
 */
export function PlayDiagram({
  play,
  focusId,
  variant = 'ghost',
  move,
  label,
  frame = 'action',
}: {
  play: PlayData
  focusId?: number
  /** 'ghost': animate real vs ghost. 'whatif': freeze at the throw and show a defender being moved. */
  variant?: 'ghost' | 'whatif'
  /** For 'whatif': the edit to illustrate (yards). */
  move?: { id: number; to: XY }
  label: string
  /** 'action': everyone from throw to arrival. 'focus': zoom on the focus defender, his ghost and the catch point. */
  frame?: 'action' | 'focus'
}) {
  const { throw_frame, fps, ball_land, los_x } = play.meta
  const end = play.num_frames - 1
  const b = useMemo(() => {
    // The What-If teaser zooms in on the moved defender and the catch point so a 2-yard edit reads clearly.
    if (variant === 'whatif' && move) {
      const from = positionAt(play, move.id, play.meta.throw_frame)
      if (from) {
        // Centre between the defender and the catch point, but never so wide that a 2-yard move disappears.
        const d = Math.hypot(play.meta.ball_land.x - from[0], play.meta.ball_land.y - from[1]) || 1
        const lead = Math.min(d / 2, 9)
        const cx = from[0] + ((play.meta.ball_land.x - from[0]) / d) * lead
        const cy = from[1] + ((play.meta.ball_land.y - from[1]) / d) * lead
        const w = Math.min(Math.max(26, d + 14), 32)
        const h = (w * 9) / 16
        return { x0: cx - w / 2, y0: cy - h / 2, w, h }
      }
    }
    if (frame === 'focus' && focusId !== undefined) {
      const pts: XY[] = [[play.meta.ball_land.x, play.meta.ball_land.y]]
      for (let f = play.meta.throw_frame; f < play.num_frames; f++) {
        const p = positionAt(play, focusId, f)
        if (p) pts.push(p)
      }
      for (const g of play.ghosts?.[String(focusId)] ?? []) pts.push(g)
      const xs = pts.map((p) => p[0])
      const ys = pts.map((p) => p[1])
      let w = Math.max(Math.max(...xs) - Math.min(...xs) + 14, 24)
      let h = Math.max(Math.max(...ys) - Math.min(...ys) + 10, 12)
      if (w / h < 16 / 9) w = (h * 16) / 9
      else h = (w * 9) / 16
      const cx = (Math.max(...xs) + Math.min(...xs)) / 2
      const cy = (Math.max(...ys) + Math.min(...ys)) / 2
      return { x0: cx - w / 2, y0: cy - h / 2, w, h }
    }
    return actionBounds(play, 16 / 9, 5)
  }, [play, variant, move, frame, focusId])
  const [t, setT] = useState(variant === 'ghost' ? throw_frame : throw_frame)
  const box = useRef<SVGSVGElement>(null)

  // Loop the ball-in-air phase while visible; honour reduced motion.
  useEffect(() => {
    if (variant !== 'ghost') return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      setT(end)
      return
    }
    let raf = 0
    let visible = true
    let last = performance.now()
    let cur = throw_frame
    let hold = 0
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    if (box.current) io.observe(box.current)
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      if (visible) {
        if (cur >= end) {
          hold += dt
          if (hold > 1.6) {
            cur = throw_frame
            hold = 0
          }
        } else cur = Math.min(end, cur + dt * fps * 0.7)
        setT(cur)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
    }
  }, [variant, throw_frame, end, fps])

  const k = Math.max(0, t - throw_frame)
  const frac = end > throw_frame ? (t - throw_frame) / (end - throw_frame) : 1
  const passer = play.players.find((p) => p.role === 'Passer') ?? play.players.find((p) => p.position === 'QB')
  const qb = passer ? positionAt(play, passer.nfl_id, throw_frame) : null

  const trail = (pts: XY[]) => pts.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ')
  const realTrail = (id: number): XY[] => {
    const out: XY[] = []
    for (let f = throw_frame; f <= t; f += 0.5) {
      const s = sampleTrack(play.tracks[String(id)], f, fps)
      if (s) out.push([s.x, s.y])
    }
    return out
  }
  const ghostTrail = (g: XY[]): XY[] => {
    const out: XY[] = []
    for (let q = 0; q <= k; q += 0.5) out.push(samplePath(g, q))
    return out
  }

  // Yard lines every 5 yd inside the view.
  const lines: number[] = []
  for (let x = Math.ceil(b.x0 / 5) * 5; x <= b.x0 + b.w; x += 5) if (x >= 10 && x <= 110) lines.push(x)
  const ball: XY | null = qb ? [qb[0] + (ball_land.x - qb[0]) * frac, qb[1] + (ball_land.y - qb[1]) * frac] : null
  const arcMid: XY | null = qb ? [(qb[0] + ball_land.x) / 2, (qb[1] + ball_land.y) / 2 - Math.hypot(ball_land.x - qb[0], ball_land.y - qb[1]) * 0.18] : null

  return (
    <svg ref={box} className="play-diagram" viewBox={`${b.x0} ${b.y0} ${b.w} ${b.h}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="pd-turf" cx="50%" cy="45%" r="75%">
          <stop offset="0" stopColor="#123b29" />
          <stop offset="1" stopColor="#06150e" />
        </radialGradient>
        <marker id="pd-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
          <path d="M0,0 L6,3 L0,6 z" fill="#ffd166" />
        </marker>
        <filter id="pd-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect x={b.x0} y={b.y0} width={b.w} height={b.h} fill="url(#pd-turf)" />
      {/* sidelines */}
      <line x1={b.x0} x2={b.x0 + b.w} y1={0} y2={0} stroke="#fff" strokeOpacity={0.5} strokeWidth={0.3} />
      <line x1={b.x0} x2={b.x0 + b.w} y1={53.3} y2={53.3} stroke="#fff" strokeOpacity={0.5} strokeWidth={0.3} />
      {lines.map((x) => (
        <line key={x} x1={x} x2={x} y1={Math.max(b.y0, 0)} y2={Math.min(b.y0 + b.h, 53.3)} stroke="#fff" strokeOpacity={x % 10 === 0 ? 0.16 : 0.08} strokeWidth={0.18} />
      ))}
      <line x1={los_x} x2={los_x} y1={Math.max(b.y0, 0)} y2={Math.min(b.y0 + b.h, 53.3)} stroke="#6aa8ff" strokeOpacity={0.55} strokeWidth={0.25} />

      {/* ball flight */}
      {qb && arcMid && (
        <path d={`M${qb[0]},${qb[1]} Q${arcMid[0]},${arcMid[1]} ${ball_land.x},${ball_land.y}`} fill="none" stroke="#ffc46b" strokeOpacity={0.35} strokeWidth={0.22} strokeDasharray="0.8 0.8" />
      )}
      <circle cx={ball_land.x} cy={ball_land.y} r={1.6} fill="none" stroke="#ffc46b" strokeWidth={0.25} strokeOpacity={0.8} />

      {/* players */}
      {play.players.map((p) => {
        const id = p.nfl_id
        const s = sampleTrack(play.tracks[String(id)], variant === 'ghost' ? t : throw_frame, fps)
        if (!s) return null
        const g = play.ghosts?.[String(id)]
        const isFocus = id === focusId
        if (p.side === 'O') {
          const target = p.role === 'Targeted Receiver'
          return <circle key={id} cx={s.x} cy={s.y} r={target ? 0.95 : 0.7} fill="#ff8a4c" fillOpacity={target ? 1 : 0.55} stroke={target ? '#ffd1b5' : 'none'} strokeWidth={0.2} />
        }
        if (!p.predicted) return <circle key={id} cx={s.x} cy={s.y} r={0.65} fill="#9aa7bb" fillOpacity={0.35} />
        const gp = variant === 'ghost' && g ? samplePath(g, k) : null
        const mv = variant === 'whatif' && move?.id === id ? move.to : null
        return (
          <g key={id}>
            {variant === 'ghost' && <polyline points={trail(realTrail(id))} fill="none" stroke="#eef3fb" strokeOpacity={isFocus ? 0.7 : 0.3} strokeWidth={0.22} />}
            {gp && g && (
              <>
                <polyline points={trail(ghostTrail(g))} fill="none" stroke="#5fe9ff" strokeOpacity={isFocus ? 0.9 : 0.45} strokeWidth={0.22} strokeDasharray="0.6 0.5" />
                {isFocus && <line x1={s.x} y1={s.y} x2={gp[0]} y2={gp[1]} stroke="#5fe9ff" strokeOpacity={0.5} strokeWidth={0.15} />}
                <circle cx={gp[0]} cy={gp[1]} r={isFocus ? 0.95 : 0.75} fill="#5fe9ff" fillOpacity={0.85} filter="url(#pd-glow)" />
              </>
            )}
            {mv ? (
              <>
                <circle cx={s.x} cy={s.y} r={0.8} fill="none" stroke="#eef3fb" strokeOpacity={0.6} strokeWidth={0.18} strokeDasharray="0.4 0.3" />
                <line x1={mv[0]} y1={mv[1]} x2={ball_land.x} y2={ball_land.y} stroke="#ffd166" strokeOpacity={0.35} strokeWidth={0.15} strokeDasharray="0.5 0.5" />
                <line x1={s.x} y1={s.y} x2={mv[0]} y2={mv[1]} stroke="#ffd166" strokeWidth={0.3} markerEnd="url(#pd-arrow)" />
                <circle cx={mv[0]} cy={mv[1]} r={0.95} fill="#ffd166" className="pd-moved" />
                <text x={mv[0]} y={mv[1] - 1.8} textAnchor="middle" fontSize={1.3} fill="#ffd166" fontWeight={700}>
                  +{Math.hypot(mv[0] - s.x, mv[1] - s.y).toFixed(0)} yd
                </text>
              </>
            ) : (
              <circle cx={s.x} cy={s.y} r={isFocus ? 0.95 : 0.75} fill="#eef3fb" stroke={isFocus ? '#ffd166' : 'none'} strokeWidth={0.25} />
            )}
          </g>
        )
      })}
      {variant === 'ghost' && ball && frac < 1 && <circle cx={ball[0]} cy={ball[1]} r={0.45} fill="#ffc46b" />}
    </svg>
  )
}
