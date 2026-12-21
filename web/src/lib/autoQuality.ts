/**
 * First-load quality guard: if the frame rate stays under `minFps` for
 * `lowSeconds`, step quality down one level. Pure state machine so it can be
 * unit-tested; the hook in scene/useAutoQuality.ts feeds it.
 */
export type Q = 'high' | 'medium' | 'low'

export interface AutoState {
  lowFor: number
  goodFor: number
}

export const AUTO = { minFps: 40, lowSeconds: 3, settleSeconds: 10 }

export function autoQualityStep(s: AutoState, quality: Q, fps: number, dt: number, throttled: boolean): { state: AutoState; action: 'none' | 'downgrade' | 'done' } {
  // A throttled (hidden/background) page says nothing about the GPU: ignore it.
  if (throttled || !Number.isFinite(fps) || fps <= 0) return { state: { lowFor: 0, goodFor: s.goodFor }, action: 'none' }
  if (fps < AUTO.minFps) {
    const lowFor = s.lowFor + dt
    if (lowFor >= AUTO.lowSeconds) return { state: { lowFor: 0, goodFor: 0 }, action: quality === 'low' ? 'done' : 'downgrade' }
    return { state: { lowFor, goodFor: s.goodFor }, action: 'none' }
  }
  const goodFor = s.goodFor + dt
  return { state: { lowFor: 0, goodFor }, action: goodFor >= AUTO.settleSeconds ? 'done' : 'none' }
}

export const lowerQuality = (q: Q): Q => (q === 'high' ? 'medium' : 'low')
