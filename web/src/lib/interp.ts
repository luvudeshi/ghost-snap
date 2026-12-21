import type { Track, XY } from '../data/types'
import { headingVec, vecHeading } from './field'

export interface PlayerSample {
  x: number
  y: number
  s: number
  o: number
  dir: number
  /** False when the position is dead-reckoned past the last tracked frame. */
  tracked: boolean
  /** Seconds since the last tracked frame (0 while tracked). */
  untrackedFor: number
}

export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
}

/** Shortest-arc interpolation between two angles in degrees, result in [0, 360). */
export function lerpAngleDeg(a: number, b: number, t: number): number {
  const d = ((((b - a) % 360) + 540) % 360) - 180
  return (((a + d * t) % 360) + 360) % 360
}

export function lastTrackedIndex(track: Track, i: number): number {
  for (let k = Math.min(i, track.length - 1); k >= 0; k--) if (track[k]) return k
  return -1
}

export function firstTrackedIndex(track: Track): number {
  return track.findIndex((f) => f !== null)
}

/** Time constant (s) of the speed decay used to dead-reckon untracked players. */
export const DEAD_RECKON_TAU = 0.6

/**
 * Samples a 10 Hz track at fractional frame `t` with Catmull-Rom position
 * interpolation. Past the last tracked frame the player is dead-reckoned with an
 * exponentially decaying speed and flagged `tracked: false`.
 */
export function sampleTrack(track: Track, t: number, fps = 10): PlayerSample | null {
  const n = track.length
  if (n === 0) return null
  const tc = Math.min(Math.max(t, 0), n - 1)
  const i1 = Math.floor(tc)
  const i2 = Math.min(i1 + 1, n - 1)
  const f = tc - i1
  const a = track[i1]
  const b = track[i2]

  if (a && b) {
    // Missing neighbours are linearly extrapolated so the spline stays straight at the ends.
    const p0 = track[i1 - 1]
    const p3 = track[i2 + 1]
    const x0 = p0 ? p0[0] : 2 * a[0] - b[0]
    const y0 = p0 ? p0[1] : 2 * a[1] - b[1]
    const x3 = p3 ? p3[0] : 2 * b[0] - a[0]
    const y3 = p3 ? p3[1] : 2 * b[1] - a[1]
    return {
      x: catmullRom(x0, a[0], b[0], x3, f),
      y: catmullRom(y0, a[1], b[1], y3, f),
      s: a[2] + (b[2] - a[2]) * f,
      o: lerpAngleDeg(a[3], b[3], f),
      dir: lerpAngleDeg(a[4], b[4], f),
      tracked: true,
      untrackedFor: 0,
    }
  }

  const last = lastTrackedIndex(track, i1)
  if (last < 0) {
    const first = firstTrackedIndex(track)
    if (first < 0) return null
    const fr = track[first]!
    return { x: fr[0], y: fr[1], s: 0, o: fr[3], dir: fr[4], tracked: false, untrackedFor: 0 }
  }
  const fr = track[last]!
  const elapsed = (tc - last) / fps
  const decay = Math.exp(-elapsed / DEAD_RECKON_TAU)
  const dist = fr[2] * DEAD_RECKON_TAU * (1 - decay)
  const [ux, uy] = headingVec(fr[4])
  return {
    x: fr[0] + ux * dist,
    y: fr[1] + uy * dist,
    s: fr[2] * decay,
    o: fr[3],
    dir: fr[4],
    tracked: elapsed === 0,
    untrackedFor: elapsed,
  }
}

/** Samples an XY path (e.g. a ghost) at fractional index k with Catmull-Rom. */
export function samplePath(path: XY[], k: number): XY {
  const n = path.length
  const kc = Math.min(Math.max(k, 0), n - 1)
  const i1 = Math.floor(kc)
  const i2 = Math.min(i1 + 1, n - 1)
  const f = kc - i1
  const p0 = path[Math.max(i1 - 1, 0)]
  const p1 = path[i1]
  const p2 = path[i2]
  const p3 = path[Math.min(i2 + 1, n - 1)]
  return [catmullRom(p0[0], p1[0], p2[0], p3[0], f), catmullRom(p0[1], p1[1], p2[1], p3[1], f)]
}

/** Linear sample of an XY path (cheap; used for many stochastic samples). */
export function samplePathLinear(path: XY[], k: number): XY {
  const n = path.length
  const kc = Math.min(Math.max(k, 0), n - 1)
  const i = Math.floor(kc)
  const j = Math.min(i + 1, n - 1)
  const f = kc - i
  return [path[i][0] + (path[j][0] - path[i][0]) * f, path[i][1] + (path[j][1] - path[i][1]) * f]
}

/** Speed (yd/s) and heading (deg) of an XY path at fractional index k via central differences. */
export function pathKinematics(path: XY[], k: number, fps = 10): { s: number; dir: number } {
  const h = 0.5
  const a = samplePath(path, k - h)
  const b = samplePath(path, k + h)
  const span = Math.min(k + h, path.length - 1) - Math.max(k - h, 0)
  if (span <= 0) return { s: 0, dir: 90 }
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const s = (Math.hypot(dx, dy) / span) * fps
  return { s, dir: s > 1e-3 ? vecHeading(dx, dy) : 90 }
}
