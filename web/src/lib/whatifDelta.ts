/**
 * Headline deltas for the What-If panel. Prefers structured `metrics` from the
 * inference layer; falls back to parsing its display strings, e.g.
 * "P(complete)": "61.2% (−9.5 pts)" and "Expected EPA": "+0.12 (−0.30)".
 */
export interface Delta {
  value: number
  delta: number
}

export interface WhatIfMetrics {
  pComplete?: Delta
  pInt?: Delta
  yards?: Delta
  epa?: Delta
}

/** "−9.5 pts" from a 0–1 probability change. */
export function formatPts(dp: number, digits = 1): string {
  const v = dp * 100
  const sign = v > 0.05 ? '+' : v < -0.05 ? '−' : '±'
  return `${sign}${Math.abs(v).toFixed(digits)} pts`
}

const num = (s: string): number => Number(s.replace(/[−–]/g, '-').replace(/[^0-9.+-]/g, ''))

function parsePair(s: string | undefined, scale = 1): Delta | undefined {
  if (!s) return undefined
  const m = /^\s*([+\-−–]?[0-9.]+)\s*%?\s*\(\s*([+\-−–]?[0-9.]+)/.exec(s)
  if (!m) return undefined
  const value = num(m[1]) * scale
  const delta = num(m[2]) * scale
  return Number.isFinite(value) && Number.isFinite(delta) ? { value, delta } : undefined
}

export function deltasFromStats(stats: Record<string, string> | undefined): WhatIfMetrics {
  if (!stats) return {}
  return {
    pComplete: parsePair(stats['P(complete)'], 0.01),
    pInt: parsePair(stats['P(interception)'], 0.01),
    yards: parsePair(stats['Yards if caught']),
    epa: parsePair(stats['Expected EPA']),
  }
}
