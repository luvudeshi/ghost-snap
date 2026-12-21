/** Pure helpers for wording on the Evidence and Ghosts pages. */

export interface Submission {
  model?: string
  private_rmse?: number
  public_rmse?: number
  date?: string
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Scored submissions, oldest first (by ISO date, then file order). */
export function scoredSubmissions(subs: Submission[] | undefined): Submission[] {
  return (subs ?? [])
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => finite(s.private_rmse))
    .sort((a, b) => (a.s.date ?? '').localeCompare(b.s.date ?? '') || a.i - b.i)
    .map(({ s }) => s)
}

/** Latest scored submission and the one before it. */
export function latestSubmission(subs: Submission[] | undefined): { latest?: Submission; previous?: Submission } {
  const s = scoredSubmissions(subs)
  return { latest: s[s.length - 1], previous: s[s.length - 2] }
}

/** True when a submission's model label names the report's model ("main (single model…)" matches "main"). */
export function modelMatches(subModel: string | undefined, reportModel: string | undefined): boolean {
  if (!subModel || !reportModel) return false
  const esc = reportModel.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${esc}(?![a-z0-9_-])`).test(subModel.trim().toLowerCase())
}

/**
 * Forward test of COG: does a defender's COG in weeks 1–9 predict the
 * completion rate on later passes (weeks 10–18) where he was the closest
 * defender at the throw? Negative r is the hoped-for direction.
 */
export interface ForwardTestSummary {
  ran: boolean
  n?: number
  r?: number
  direction?: 'expected' | 'opposite' | 'flat'
  extras: Array<[string, unknown]>
}

export function forwardTestSummary(ft: Record<string, unknown> | undefined): ForwardTestSummary {
  if (!ft) return { ran: false, extras: [] }
  const n = finite(ft.n_players) ? ft.n_players : undefined
  const r = finite(ft.r) ? ft.r : undefined
  const extras = Object.entries(ft).filter(([k]) => k !== 'n_players' && k !== 'r')
  if (r === undefined || n === 0) return { ran: false, n, extras }
  const direction = Math.abs(r) < 0.05 ? 'flat' : r < 0 ? 'expected' : 'opposite'
  return { ran: true, n, r, direction, extras }
}

export const FORWARD_TEST_QUESTION =
  'Does a defender’s COG in weeks 1–9 predict the completion rate on later passes (weeks 10–18) where he was the closest defender at the throw?'
