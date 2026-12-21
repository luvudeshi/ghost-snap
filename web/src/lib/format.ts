import type { PlayMeta } from '../data/types'

export const ordinal = (n: number): string => {
  const s = ['TH', 'ST', 'ND', 'RD']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`
}

/** "3RD & 7", "1ST & GOAL" when the line to gain is the goal line. */
export function downDistance(meta: Pick<PlayMeta, 'down' | 'yards_to_go' | 'los_x'>): string {
  const toGoal = 110 - meta.los_x
  const dist = meta.yards_to_go >= toGoal - 0.5 ? 'GOAL' : String(Math.round(meta.yards_to_go))
  return `${ordinal(meta.down)} & ${dist}`
}

export const quarterLabel = (q: number): string => (q > 4 ? 'OT' : `${ordinal(q)} QTR`)

const RESULT: Record<string, string> = {
  C: 'Complete',
  I: 'Incomplete',
  IN: 'Intercepted',
  S: 'Sack',
  R: 'Scramble',
}
export function resultLabel(r: string): { code: string; label: string } {
  const up = r.toUpperCase()
  if (RESULT[up]) return { code: up, label: RESULT[up] }
  const byWord = Object.entries(RESULT).find(([, w]) => w.toUpperCase().startsWith(up.slice(0, 4)))
  return byWord ? { code: byWord[0], label: byWord[1] } : { code: up, label: r }
}

/** "COVER_3_ZONE" → "Cover 3 Zone". */
export const prettyEnum = (s?: string): string =>
  (s ?? '')
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ')

/** Ball-on yard line, e.g. "OWN 28" / "OPP 35" / "50". */
export function yardLine(losX: number): string {
  const y = Math.round(losX - 10)
  if (y === 50) return '50'
  return y < 50 ? `OWN ${y}` : `OPP ${100 - y}`
}
