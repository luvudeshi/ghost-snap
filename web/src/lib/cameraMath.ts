import { CENTER_Y, FIELD_WIDTH, clamp, headingVec, lerp } from './field'

export type CameraMode = 'broadcast' | 'all22' | 'skycam' | 'pov'

export const CAMERA_MODES: { id: CameraMode; label: string; hint: string }[] = [
  { id: 'broadcast', label: 'Broadcast', hint: 'High sideline, follows the ball' },
  { id: 'all22', label: 'All-22', hint: 'Wide coaches’ film: every player in frame' },
  { id: 'skycam', label: 'Sky-Cam', hint: 'Cable cam behind the quarterback' },
  { id: 'pov', label: 'Defender POV', hint: 'Through the eyes of a coverage defender' },
]

export type Vec3 = [number, number, number]
export interface Pose {
  pos: Vec3
  target: Vec3
  fov: number
}

export interface CameraContext {
  /** Ball in data coordinates; h = height in yards. */
  ball: { x: number; y: number; h: number }
  /** Mean position of all players on the field. */
  centroid: { x: number; y: number }
  /** Player whose eyes the POV camera uses (data coordinates, o in NGS degrees). */
  pov?: { x: number; y: number; o: number } | null
  aspect: number
}

/** Data (x, y, h) → three.js position [X, Y, Z]. */
export const toThree = (x: number, y: number, h = 0): Vec3 => [x, h, y]

/**
 * Wider vertical FOV for narrow screens so the framing roughly holds horizontally.
 * The widening is capped: on a phone held upright, matching the full width would
 * fill the screen with stands, so the sides are cropped instead (the cameras
 * follow the ball, so the action stays centred).
 */
const fitFov = (fov: number, aspect: number) => {
  const ref = 16 / 9
  if (aspect >= ref) return fov
  const half = (fov * Math.PI) / 360
  return (2 * Math.atan(Math.tan(half) * Math.min(ref / Math.max(aspect, 0.4), 2.1)) * 180) / Math.PI
}

/** 0 on landscape screens, rising to 1 on an upright phone. */
const portrait = (aspect: number) => clamp((1.2 - aspect) / 0.7, 0, 1)

export function cameraPose(mode: CameraMode, ctx: CameraContext): Pose {
  const { ball, centroid, aspect } = ctx
  switch (mode) {
    case 'broadcast': {
      const fx = clamp(lerp(centroid.x, ball.x, 0.65), 15, 105)
      // Upright phones: a higher, closer camera so the field fills the tall frame.
      const k = portrait(aspect)
      return { pos: [fx - 3, 23 + 14 * k, FIELD_WIDTH + 33 - 12 * k], target: [fx, 0, CENTER_Y - 3 + 3 * k], fov: fitFov(30, aspect) }
    }
    case 'all22': {
      const cx = clamp(centroid.x, 28, 92)
      return { pos: [cx, 64, FIELD_WIDTH + 44], target: [cx, 0, CENTER_Y + 2], fov: fitFov(36, aspect) }
    }
    case 'skycam': {
      const z = lerp(ball.y, CENTER_Y, 0.45)
      return {
        pos: [ball.x - 15, 11 + ball.h * 0.35, z],
        target: [ball.x + 16, 0.5, lerp(ball.y, CENTER_Y, 0.3)],
        fov: fitFov(52, aspect),
      }
    }
    case 'pov': {
      const p = ctx.pov ?? { x: ball.x + 10, y: ball.y, o: 270 }
      const [ux, uy] = headingVec(p.o)
      const eye: Vec3 = [p.x - ux * 0.25, 1.9, p.y - uy * 0.25]
      const dx = ball.x - p.x
      const dy = ball.y - p.y
      const d = Math.hypot(dx, dy)
      // Look at the ball, but never straight down/up when it is very close.
      const target: Vec3 = d > 2 ? [ball.x, Math.max(ball.h, 0.8), ball.y] : [p.x + ux * 10, 1.4, p.y + uy * 10]
      return { pos: eye, target, fov: fitFov(68, aspect) }
    }
  }
}

/** Blend two poses (camera flight), adding an arc lift that peaks mid-flight. */
export function blendPose(a: Pose, b: Pose, t: number, lift = 0): Pose {
  const l = (u: Vec3, v: Vec3): Vec3 => [lerp(u[0], v[0], t), lerp(u[1], v[1], t), lerp(u[2], v[2], t)]
  const pos = l(a.pos, b.pos)
  pos[1] += Math.sin(Math.PI * t) * lift
  return { pos, target: l(a.target, b.target), fov: lerp(a.fov, b.fov, t) }
}
