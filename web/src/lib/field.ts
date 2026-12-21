/** Field geometry in yards (data coordinates: x along the field, y across). */
export const FIELD_LENGTH = 120
export const FIELD_WIDTH = 160 / 3 // 53.33 yd
export const GOAL_LEFT = 10
export const GOAL_RIGHT = 110
export const CENTER_Y = FIELD_WIDTH / 2
/** Inbound hash marks are 70'9" from each sideline. */
export const HASH_Y = [70.75 / 3, FIELD_WIDTH - 70.75 / 3] as const

/** Heading (NGS degrees, 0° = +y, clockwise) → unit vector in data coordinates. */
export function headingVec(deg: number): [number, number] {
  const r = (deg * Math.PI) / 180
  return [Math.sin(r), Math.cos(r)]
}

/** Vector in data coordinates → NGS heading in [0, 360). */
export function vecHeading(dx: number, dy: number): number {
  const d = (Math.atan2(dx, dy) * 180) / Math.PI
  return (d + 360) % 360
}

/**
 * NGS heading → three.js rotation.y for a model that faces +Z at rest.
 * With x → X and y → Z, rotating +Z by φ about Y gives (sin φ, 0, cos φ),
 * which is exactly the NGS heading vector, so the angle maps 1:1.
 */
export const headingToYaw = (deg: number): number => (deg * Math.PI) / 180

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** Frame-rate independent exponential smoothing factor. */
export const damp = (lambda: number, dt: number) => 1 - Math.exp(-lambda * dt)
