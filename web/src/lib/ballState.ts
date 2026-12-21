import type { PlayData } from '../data/types'
import { type BallArc, ballPosition, makeBallArc } from './ballArc'
import { headingVec } from './field'
import { sampleTrack } from './interp'

export interface BallState {
  x: number
  y: number
  h: number
  phase: 'pre' | 'air' | 'landed'
  /** Seconds since release (0 before the throw). */
  tau: number
}

const arcCache = new WeakMap<PlayData, BallArc | null>()

export function passerId(play: PlayData): number | null {
  return (play.players.find((p) => p.role === 'Passer') ?? play.players.find((p) => p.position === 'QB'))?.nfl_id ?? null
}

/** Ballistic arc from the passer's hand at the throw frame to `ball_land`. */
export function getBallArc(play: PlayData): BallArc | null {
  if (arcCache.has(play)) return arcCache.get(play) ?? null
  const { throw_frame, fps, ball_land } = play.meta
  const qb = passerId(play)
  const tr = qb !== null ? play.tracks[String(qb)] : null
  const f = tr?.[throw_frame] ?? null
  let arc: BallArc | null = null
  if (f) {
    const [ux, uy] = headingVec(f[3])
    const T = Math.max((play.num_frames - 1 - throw_frame) / fps, 0.2)
    arc = makeBallArc({ x: f[0] + ux * 0.35, y: f[1] + uy * 0.35 }, ball_land, T)
  }
  arcCache.set(play, arc)
  return arc
}

export function ballAt(play: PlayData, t: number): BallState {
  const { throw_frame, fps, ball_land } = play.meta
  const arc = getBallArc(play)
  if (t <= throw_frame || !arc) {
    const qb = passerId(play)
    const s = qb !== null ? sampleTrack(play.tracks[String(qb)], Math.min(t, throw_frame), fps) : null
    if (!s) return { x: ball_land.x, y: ball_land.y, h: 1.2, phase: 'pre', tau: 0 }
    const [ux, uy] = headingVec(s.o)
    // Ball carried high and slightly in front of the passer, rising into the release.
    const lift = Math.max(0, 1 - (throw_frame - t) / 4)
    return { x: s.x + ux * (0.3 + 0.05 * lift), y: s.y + uy * (0.3 + 0.05 * lift), h: 1.45 + 0.55 * lift, phase: 'pre', tau: 0 }
  }
  const tau = (t - throw_frame) / fps
  const p = ballPosition(arc, tau)
  return { ...p, phase: tau >= arc.T - 1e-6 ? 'landed' : 'air', tau }
}
