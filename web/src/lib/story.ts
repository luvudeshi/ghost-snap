import type { PlayData, XY } from '../data/types'

/** Pure helpers for the Story page (featured play and headline numbers). */

export interface GhostGap {
  nfl_id: number
  name: string
  position: string
  real: XY
  ghost: XY
  /** Distance between real and ghost position at the arrival frame (yards). */
  gap: number
  realToBall: number
  ghostToBall: number
}

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Last tracked position of a player at or before frame `f`. */
export function positionAt(play: PlayData, id: number, f: number): XY | null {
  const tr = play.tracks[String(id)]
  if (!tr) return null
  for (let i = Math.min(Math.round(f), tr.length - 1); i >= 0; i--) {
    const p = tr[i]
    if (p) return [p[0], p[1]]
  }
  return null
}

/** Real vs ghost at the arrival frame for every predicted defender, largest gap first. */
export function ghostGaps(play: PlayData): GhostGap[] {
  const end = play.num_frames - 1
  const ball: XY = [play.meta.ball_land.x, play.meta.ball_land.y]
  const out: GhostGap[] = []
  for (const p of play.players) {
    if (p.side !== 'D' || !p.predicted) continue
    const g = play.ghosts?.[String(p.nfl_id)]
    const real = positionAt(play, p.nfl_id, end)
    if (!g?.length || !real) continue
    const ghost = g[g.length - 1]
    out.push({ nfl_id: p.nfl_id, name: p.name, position: p.position, real, ghost, gap: dist(real, ghost), realToBall: dist(real, ball), ghostToBall: dist(ghost, ball) })
  }
  return out.sort((a, b) => b.gap - a.gap)
}

/** The defender the Story talks about: the modelled defender nearest the catch at arrival. */
export function focusGap(play: PlayData): GhostGap | undefined {
  return ghostGaps(play).reduce<GhostGap | undefined>((a, b) => (!a || b.realToBall < a.realToBall ? b : a), undefined)
}

/** How good a play is for the Story: a clear ghost-vs-real gap by the defender at the catch, on a real downfield pass. */
export function storyScore(play: PlayData): number {
  const f = focusGap(play)
  if (!f) return -1
  const depth = play.meta.ball_land.x - play.meta.los_x
  const air = play.num_frames - 1 - play.meta.throw_frame
  const inCoverage = f.realToBall < 6 ? 1 : 0.25
  return Math.min(f.gap, 5) * inCoverage + (air >= 10 ? 1 : 0) + (Math.abs(depth) >= 8 ? 1 : 0)
}

/** Axis-aligned bounds (yards) of the action from the throw to the arrival, padded and widened to `aspect`. */
export function actionBounds(play: PlayData, aspect = 16 / 9, pad = 5): { x0: number; y0: number; w: number; h: number } {
  let x0 = play.meta.ball_land.x
  let x1 = x0
  let y0 = play.meta.ball_land.y
  let y1 = y0
  const add = (p: XY | null | undefined) => {
    if (!p) return
    x0 = Math.min(x0, p[0])
    x1 = Math.max(x1, p[0])
    y0 = Math.min(y0, p[1])
    y1 = Math.max(y1, p[1])
  }
  for (const p of play.players) {
    const tr = play.tracks[String(p.nfl_id)]
    if (!tr) continue
    for (let f = play.meta.throw_frame; f < tr.length; f++) if (tr[f]) add(tr[f] as unknown as XY)
    for (const g of play.ghosts?.[String(p.nfl_id)] ?? []) add(g)
  }
  x0 -= pad
  x1 += pad
  y0 -= pad
  y1 += pad
  let w = Math.max(x1 - x0, 24)
  let h = Math.max(y1 - y0, 12)
  if (w / h < aspect) w = h * aspect
  else h = w / aspect
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  return { x0: cx - w / 2, y0: cy - h / 2, w, h }
}

/** Test-point-weighted empirical coverage at one nominal level (e.g. 80) across horizons. */
export function pooledCoverage(conformal: Record<string, Record<string, number | undefined>> | undefined, level: number): number | undefined {
  if (!conformal) return undefined
  let num = 0
  let den = 0
  for (const v of Object.values(conformal)) {
    const c = v[`coverage${level}`]
    const n = v.n_test ?? 1
    if (typeof c !== 'number' || !Number.isFinite(c) || typeof n !== 'number') continue
    num += c * n
    den += n
  }
  return den > 0 ? num / den : undefined
}

/**
 * The counterfactual test made interactive: the modelled defender nearest the
 * catch point at the throw, moved `yards` toward it (never past it).
 */
export function suggestCloser(play: PlayData, yards = 2, preferId?: number): { nfl_id: number; from: XY; to: XY; dist: number } | null {
  const ball: XY = [play.meta.ball_land.x, play.meta.ball_land.y]
  let best: { nfl_id: number; from: XY; d: number } | null = null
  // A precomputed choice (index `try_this.nfl_id`) wins when that defender is on the field.
  const pref = preferId !== undefined ? positionAt(play, preferId, play.meta.throw_frame) : null
  if (pref) best = { nfl_id: preferId!, from: pref, d: dist(pref, ball) }
  else
    for (const p of play.players) {
      if (p.side !== 'D' || !p.predicted) continue
      const at = positionAt(play, p.nfl_id, play.meta.throw_frame)
      if (!at) continue
      const d = dist(at, ball)
      if (!best || d < best.d) best = { nfl_id: p.nfl_id, from: at, d }
    }
  if (!best) return null
  const step = Math.min(yards, Math.max(best.d - 0.5, 0))
  const ux = best.d > 1e-6 ? (ball[0] - best.from[0]) / best.d : 0
  const uy = best.d > 1e-6 ? (ball[1] - best.from[1]) / best.d : 0
  return { nfl_id: best.nfl_id, from: best.from, to: [best.from[0] + ux * step, best.from[1] + uy * step], dist: step }
}
