import { useEffect, useState } from 'react'

/**
 * Runtime loaders for the evaluation JSON the ML pipeline writes to
 * public/models/. Every field is optional: the numbers are interim and the
 * pages render whatever keys are present.
 */

type Num = number | undefined

export interface Report {
  model?: string
  test_weeks?: number[]
  n_test_plays?: number
  n_test_points?: number
  rmse?: Record<string, Num>
  rmse_by_role?: Record<string, Num>
  rmse_by_horizon?: Record<string, { ghostnet?: number; cv?: number; n?: number }>
  conformal?: Record<string, Record<string, Num>>
  samples?: Record<string, Num>
  plausibility?: Record<string, Num>
  counterfactual?: Record<string, { n?: number; mean_delta_p_complete?: number; share_p_complete_moved_expected_way?: number; mean_delta_arrival_dist_yd?: number }>
  outcome_features?: string[]
}

export interface ReliabilityBin {
  lo: number
  hi: number
  n: number
  pred: number
  obs: number
}

export interface OutcomeReport {
  n_train?: number
  n_val?: number
  n_test?: number
  temperature?: number
  test_completion?: {
    brier?: number
    logloss?: number
    base_rate?: number
    brier_separation_baseline?: number
    brier_constant_baseline?: number
    reliability?: ReliabilityBin[]
  }
  test_interception?: { brier?: number; base_rate?: number }
  features?: string[]
}

export interface KaggleReport {
  competition?: string
  url?: string
  metric?: string
  submissions?: Array<{ model?: string; private_rmse?: number; public_rmse?: number; date?: string }>
  leaderboard_reference?: { first_place?: number; fiftieth_place_approx?: number; teams?: number }
}

export interface CogReport {
  definition?: string
  n_rows?: number
  n_defenders?: number
  min_plays_leaderboard?: number
  prior?: { sigma2_within?: number; tau2_between?: number; league_mean?: number; prior_plays_equiv?: number }
  split_half?: { n_players?: number; r_half?: number; spearman_brown?: number }
  forward_test?: Record<string, unknown>
  league_mean_cog?: number
}

const base = (): string => (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
export const modelFileUrl = (name: string): string => `${base()}models/${name}`

const cache = new Map<string, Promise<unknown>>()

export function loadModelJson<T>(name: string): Promise<T> {
  let p = cache.get(name)
  if (!p) {
    p = fetch(modelFileUrl(name), { cache: 'no-cache' }).then(async (r) => {
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`)
      return r.json()
    })
    p.catch(() => cache.delete(name))
    cache.set(name, p)
  }
  return p as Promise<T>
}

export interface Loaded<T> {
  data?: T
  error?: string
  loading: boolean
}

/** Fetches public/models/<name> once per session. */
export function useModelJson<T>(name: string): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({ loading: true })
  useEffect(() => {
    let live = true
    loadModelJson<T>(name)
      .then((data) => live && setState({ data, loading: false }))
      .catch((e: Error) => live && setState({ error: e.message, loading: false }))
    return () => {
      live = false
    }
  }, [name])
  return state
}

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Readable names for known metric keys; unknown keys are prettified. */
const NAMES: Record<string, string> = {
  ghostnet: 'GhostNet',
  cv: 'Constant velocity',
  constant_velocity: 'Constant velocity',
  kinematic_receiver_to_ball: 'Receiver runs to ball',
  targeted_receiver: 'Targeted receiver',
  defenders: 'Defenders',
}
export function metricName(key: string): string {
  if (NAMES[key]) return NAMES[key]
  const s = key.replace(/_/g, ' ').trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export const fmt = (v: number | undefined, d = 2): string => (isNum(v) ? v.toFixed(d) : '—')
export const pct = (v: number | undefined, d = 0): string => (isNum(v) ? `${(v * 100).toFixed(d)}%` : '—')
export const signed = (v: number | undefined, d = 2): string => (isNum(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}` : '—')
export const int = (v: number | undefined): string => (isNum(v) ? Math.round(v).toLocaleString('en-US') : '—')
