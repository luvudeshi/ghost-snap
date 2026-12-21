/** Pure helpers for the Closing Over Ghost (COG) leaderboard. */

export interface CogRow {
  nfl_id: number
  player_name: string
  player_position: string
  team: string
  /** Targeted plays used for this defender. */
  n: number
  /** Unshrunk mean COG (yards). */
  raw: number
  /** Empirical-Bayes shrunk COG (yards). */
  cog_shrunk: number
  /** Posterior standard error of cog_shrunk (yards). */
  se: number
}

export type RankedRow = CogRow & { rank: number }
export type SortKey = 'rank' | 'player_name' | 'player_position' | 'team' | 'n' | 'raw' | 'cog_shrunk' | 'se'
export type SortDir = 'asc' | 'desc'

export const Z95 = 1.96

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Keeps well-formed rows and ranks them by shrunk COG (1 = best). */
export function rankRows(rows: unknown): RankedRow[] {
  if (!Array.isArray(rows)) return []
  const ok = rows.filter(
    (r): r is CogRow =>
      !!r && typeof r === 'object' && finite((r as CogRow).cog_shrunk) && finite((r as CogRow).se) && typeof (r as CogRow).player_name === 'string',
  )
  return [...ok].sort((a, b) => b.cog_shrunk - a.cog_shrunk).map((r, i) => ({ ...r, rank: i + 1 }))
}

export interface RowFilter {
  query?: string
  position?: string
  team?: string
}

export function filterRows<T extends CogRow>(rows: T[], f: RowFilter): T[] {
  const q = f.query?.trim().toLowerCase() ?? ''
  return rows.filter(
    (r) =>
      (!f.position || f.position === 'all' || r.player_position === f.position) &&
      (!f.team || f.team === 'all' || r.team === f.team) &&
      (!q || r.player_name.toLowerCase().includes(q)),
  )
}

export function sortRows<T extends RankedRow>(rows: T[], key: SortKey, dir: SortDir): T[] {
  const s = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const av = a[key]
    const bv = b[key]
    const c = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv))
    return c !== 0 ? c * s : a.rank - b.rank
  })
}

/** 95% interval of the shrunk estimate. */
export const interval = (r: Pick<CogRow, 'cog_shrunk' | 'se'>, z = Z95): [number, number] => [r.cog_shrunk - z * r.se, r.cog_shrunk + z * r.se]

/** Sign of an interval relative to zero: above, below, or straddling. */
export function intervalSide(r: Pick<CogRow, 'cog_shrunk' | 'se'>, z = Z95): 'above' | 'below' | 'zero' {
  const [lo, hi] = interval(r, z)
  return lo > 0 ? 'above' : hi < 0 ? 'below' : 'zero'
}

/** Best and worst k by shrunk COG (worst listed worst-first). */
export function topBottom<T extends CogRow>(rows: T[], k = 10): { top: T[]; bottom: T[] } {
  const s = [...rows].sort((a, b) => b.cog_shrunk - a.cog_shrunk)
  return { top: s.slice(0, k), bottom: s.slice(-k).reverse() }
}

/** Common domain covering every row's interval, padded. */
export function intervalDomain(rows: CogRow[], z = Z95): [number, number] {
  if (!rows.length) return [-1, 1]
  let lo = 0
  let hi = 0
  for (const r of rows) {
    const [a, b] = interval(r, z)
    lo = Math.min(lo, a)
    hi = Math.max(hi, b)
  }
  const pad = (hi - lo) * 0.04
  return [lo - pad, hi + pad]
}

/** Play ids per defender, from the optional `defender_ids` of play-index entries (file order kept). */
export function playsByDefender(index: Array<{ id: string; defender_ids?: unknown }>): Map<number, string[]> {
  const m = new Map<number, string[]>()
  for (const e of index) {
    if (!Array.isArray(e.defender_ids)) continue
    for (const d of e.defender_ids) {
      if (typeof d !== 'number') continue
      const l = m.get(d)
      if (l) l.push(e.id)
      else m.set(d, [e.id])
    }
  }
  return m
}

/** Plain-language strength of a reliability coefficient. */
export function reliabilityWord(r: number): 'low' | 'moderate' | 'good' {
  return r < 0.5 ? 'low' : r < 0.7 ? 'moderate' : 'good'
}
