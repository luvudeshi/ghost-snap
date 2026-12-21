/** Locomotion blending: maps tracking speed (yd/s) to clip weights and cadence. */

export type Gait = 'idle' | 'walk' | 'jog' | 'sprint'
export const GAITS: Gait[] = ['idle', 'walk', 'jog', 'sprint']

/** Speed (yd/s) at which each clip looks natural at timeScale 1. */
export const GAIT_SPEED: Record<Gait, number> = { idle: 0, walk: 1.6, jog: 4.2, sprint: 7.6 }

export type GaitWeights = Record<Gait, number>

/** Piecewise-linear blend between neighbouring gaits; weights sum to 1. */
export function gaitWeights(speed: number): GaitWeights {
  const s = Math.max(0, speed)
  const w: GaitWeights = { idle: 0, walk: 0, jog: 0, sprint: 0 }
  for (let i = 0; i < GAITS.length - 1; i++) {
    const a = GAITS[i]
    const b = GAITS[i + 1]
    const sa = GAIT_SPEED[a]
    const sb = GAIT_SPEED[b]
    if (s <= sb) {
      const f = (s - sa) / (sb - sa)
      w[a] = 1 - f
      w[b] = f
      return w
    }
  }
  w.sprint = 1
  return w
}

/**
 * Gait cycles per second for a shared locomotion phase: the weighted mix of each
 * moving clip's natural rate, scaled by how far the speed is from that clip's
 * natural speed (clamped to avoid comic slow-motion or hyper-speed legs).
 */
export function cadence(speed: number, durations: Partial<Record<Gait, number>>): number {
  const w = gaitWeights(speed)
  let rate = 0
  let total = 0
  for (const g of ['walk', 'jog', 'sprint'] as const) {
    const d = durations[g]
    if (!d || w[g] === 0) continue
    const scale = Math.min(1.5, Math.max(0.6, speed / GAIT_SPEED[g]))
    rate += (w[g] * scale) / d
    total += w[g]
  }
  return total > 0 ? rate / total : 0
}
