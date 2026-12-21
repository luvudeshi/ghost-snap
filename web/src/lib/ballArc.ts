/** Gravity in yd/s². */
export const G_YD = 9.80665 / 0.9144

export interface BallArc {
  x0: number
  y0: number
  h0: number
  x1: number
  y1: number
  h1: number
  /** Flight time in seconds. */
  T: number
  /** Initial vertical speed (yd/s). */
  vz: number
}

/** Ballistic arc from release (height h0) to the landing point (height h1) in time T. */
export function makeBallArc(
  from: { x: number; y: number },
  to: { x: number; y: number },
  T: number,
  h0 = 2.0,
  h1 = 1.3,
): BallArc {
  const t = Math.max(T, 1e-3)
  const vz = (h1 - h0 + 0.5 * G_YD * t * t) / t
  return { x0: from.x, y0: from.y, h0, x1: to.x, y1: to.y, h1, T: t, vz }
}

export function ballPosition(arc: BallArc, tau: number): { x: number; y: number; h: number } {
  const t = Math.min(Math.max(tau, 0), arc.T)
  const f = t / arc.T
  return {
    x: arc.x0 + (arc.x1 - arc.x0) * f,
    y: arc.y0 + (arc.y1 - arc.y0) * f,
    h: arc.h0 + arc.vz * t - 0.5 * G_YD * t * t,
  }
}

export function ballVelocity(arc: BallArc, tau: number): { vx: number; vy: number; vh: number } {
  const t = Math.min(Math.max(tau, 0), arc.T)
  return { vx: (arc.x1 - arc.x0) / arc.T, vy: (arc.y1 - arc.y0) / arc.T, vh: arc.vz - G_YD * t }
}

export const apexHeight = (arc: BallArc): number => {
  const tApex = Math.min(Math.max(arc.vz / G_YD, 0), arc.T)
  return ballPosition(arc, tApex).h
}
