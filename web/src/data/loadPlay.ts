import type { PlayData, PlayIndexEntry, XY } from './types'

const base = (): string => {
  const b = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
  return b.endsWith('/') ? b : `${b}/`
}

export const playUrl = (id: string): string => `${base()}data/plays/${id}.json`
export const indexUrl = (): string => `${base()}data/plays/index.json`

export class PlayDataError extends Error {}

/**
 * Validates the shape of a play file and returns a list of problems.
 * Fatal problems are returned in `errors`; recoverable ones in `warnings`.
 */
export function validatePlay(raw: unknown): { errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  const p = raw as Partial<PlayData>
  if (!p || typeof p !== 'object') return { errors: ['play is not an object'], warnings }
  if (!p.meta) errors.push('missing meta')
  if (!Array.isArray(p.players) || p.players.length === 0) errors.push('missing players')
  if (typeof p.num_frames !== 'number' || p.num_frames < 2) errors.push('num_frames must be a number ≥ 2')
  if (!p.tracks || typeof p.tracks !== 'object') errors.push('missing tracks')
  if (errors.length) return { errors, warnings }

  const play = p as PlayData
  const { meta, num_frames } = play
  if (!(meta.throw_frame >= 0 && meta.throw_frame < num_frames)) {
    errors.push(`throw_frame ${meta.throw_frame} outside [0, ${num_frames})`)
  }
  if (!meta.fps || meta.fps <= 0) errors.push('meta.fps must be > 0')
  if (!meta.ball_land || !Number.isFinite(meta.ball_land.x) || !Number.isFinite(meta.ball_land.y)) {
    errors.push('meta.ball_land must have numeric x and y')
  }

  for (const pl of play.players) {
    const tr = play.tracks[String(pl.nfl_id)]
    if (!tr) {
      errors.push(`no track for player ${pl.nfl_id}`)
      continue
    }
    if (tr.length !== num_frames) errors.push(`track ${pl.nfl_id} has ${tr.length} frames, expected ${num_frames}`)
    const bad = tr.findIndex((f) => f !== null && (!Array.isArray(f) || f.length < 5 || f.some((v) => !Number.isFinite(v))))
    if (bad >= 0) errors.push(`track ${pl.nfl_id} frame ${bad} is malformed`)
    if (tr.every((f) => f === null)) warnings.push(`track ${pl.nfl_id} has no tracked frames`)
  }

  // Ghost paths may start at the throw frame (num_frames - throw_frame points) or at the
  // first ball-in-air frame (one fewer); `normalizePlay` converts the latter.
  const expected = num_frames - meta.throw_frame
  const checkPaths = (label: string, rec: Record<string, unknown[]>) => {
    for (const [id, path] of Object.entries(rec)) {
      if (!Array.isArray(path)) {
        errors.push(`${label} ${id} is not an array`)
        continue
      }
      if (path.length !== expected && path.length !== expected - 1) warnings.push(`${label} ${id} has ${path.length} points, expected ${expected}`)
    }
  }
  if (play.ghosts) checkPaths('ghost', play.ghosts)
  if (play.samples) {
    if (!Array.isArray(play.samples)) errors.push('samples must be an array')
    else play.samples.slice(0, 1).forEach((s) => checkPaths('sample', s))
  }
  return { errors, warnings }
}

/**
 * Makes every ghost/sample/sigma path start at the throw frame (index 0 = throw).
 * Paths that start at the first ball-in-air frame get the tracked throw-frame
 * position prepended (sigma 0). Returns a new object; input is not mutated.
 */
export function normalizeGhostPaths<T extends Pick<PlayData, 'ghosts' | 'samples' | 'ghost_sigma'>>(play: PlayData, extra: T): T {
  const full = play.num_frames - play.meta.throw_frame
  const at = (id: string): XY | null => {
    const f = play.tracks[id]?.[play.meta.throw_frame]
    return f ? [f[0], f[1]] : null
  }
  const fix = (rec?: Record<string, XY[]>) => {
    if (!rec) return rec
    const out: Record<string, XY[]> = {}
    for (const [id, path] of Object.entries(rec)) {
      const p0 = at(id)
      out[id] = path.length === full - 1 && p0 ? [p0, ...path] : path
    }
    return out
  }
  const sig = extra.ghost_sigma
    ? Object.fromEntries(Object.entries(extra.ghost_sigma).map(([id, s]) => [id, s.length === full - 1 ? [0, ...s] : s]))
    : undefined
  return { ...extra, ghosts: fix(extra.ghosts), samples: extra.samples?.map((s) => fix(s)!), ghost_sigma: sig }
}

export function normalizePlay(play: PlayData): PlayData {
  return { ...play, ...normalizeGhostPaths(play, play) }
}

const playCache = new Map<string, Promise<PlayData>>()
let indexCache: Promise<PlayIndexEntry[]> | null = null

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal })
  if (!res.ok) throw new PlayDataError(`HTTP ${res.status} loading ${url}`)
  return (await res.json()) as T
}

export function loadIndex(): Promise<PlayIndexEntry[]> {
  indexCache ??= fetchJson<PlayIndexEntry[]>(indexUrl()).catch((e) => {
    indexCache = null
    throw e
  })
  return indexCache
}

export function loadPlay(id: string): Promise<PlayData> {
  let pending = playCache.get(id)
  if (!pending) {
    pending = fetchJson<PlayData>(playUrl(id)).then((raw) => {
      const { errors, warnings } = validatePlay(raw)
      if (errors.length) throw new PlayDataError(`Play ${id} is invalid: ${errors.join('; ')}`)
      if (warnings.length) console.warn(`Play ${id}: ${warnings.join('; ')}`)
      return normalizePlay(raw)
    })
    pending.catch(() => playCache.delete(id))
    playCache.set(id, pending)
  }
  return pending
}

/** Convenience lookups. */
export const trackOf = (play: PlayData, nflId: number) => play.tracks[String(nflId)]
export const ghostOf = (play: PlayData, nflId: number) => play.ghosts?.[String(nflId)]
