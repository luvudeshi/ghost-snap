import { create } from 'zustand'
import type { PlayData, XY } from '../data/types'
import type { CameraMode } from '../lib/cameraMath'
import type { WhatIfMetrics } from '../lib/whatifDelta'

export type Quality = 'high' | 'medium' | 'low'

const QUALITY_KEY = 'ghostsnap.quality'
const MANUAL_KEY = 'ghostsnap.quality.manual'
const readQuality = (): Quality => {
  try {
    const q = localStorage.getItem(QUALITY_KEY)
    if (q === 'high' || q === 'medium' || q === 'low') return q
  } catch {
    /* storage unavailable */
  }
  return 'high'
}

const readManual = (): boolean => {
  try {
    return localStorage.getItem(MANUAL_KEY) === '1'
  } catch {
    return false
  }
}

interface SettingsState {
  quality: Quality
  /** True once the user has picked a quality themselves (disables the automatic downgrade). */
  manualQuality: boolean
  showFps: boolean
  setQuality: (q: Quality, source?: 'user' | 'auto') => void
  toggleFps: () => void
}

export const useSettings = create<SettingsState>()((set) => ({
  quality: typeof window === 'undefined' ? 'high' : readQuality(),
  manualQuality: typeof window === 'undefined' ? false : readManual(),
  showFps: true,
  setQuality: (quality, source = 'user') => {
    try {
      localStorage.setItem(QUALITY_KEY, quality)
      if (source === 'user') localStorage.setItem(MANUAL_KEY, '1')
    } catch {
      /* ignore */
    }
    set(source === 'user' ? { quality, manualQuality: true } : { quality })
  },
  toggleFps: () => set((s) => ({ showFps: !s.showFps })),
}))

export type LayerKey = 'showGhosts' | 'showRibbons' | 'showCloud' | 'cinematic'

interface PlaybackState {
  playId: string | null
  play: PlayData | null
  /** Current time in (fractional) frames. */
  t: number
  playing: boolean
  speed: number
  loop: boolean
  showGhosts: boolean
  showRibbons: boolean
  showCloud: boolean
  cinematic: boolean
  camera: CameraMode
  povId: number | null
  /** True while a GSAP camera flight is running (drives depth of field). */
  flying: boolean
  setPlay: (id: string, play: PlayData) => void
  setT: (t: number) => void
  setPlaying: (p: boolean) => void
  togglePlaying: () => void
  setSpeed: (s: number) => void
  toggle: (k: LayerKey) => void
  setCamera: (c: CameraMode) => void
  setPovId: (id: number | null) => void
  setFlying: (f: boolean) => void
}

/** Coverage defender who ends closest to the ball: the most interesting POV by default. */
export function defaultPovId(play: PlayData): number | null {
  const { ball_land } = play.meta
  let best: number | null = null
  let bestD = Infinity
  for (const p of play.players) {
    if (p.side !== 'D') continue
    const tr = play.tracks[String(p.nfl_id)]
    const last = [...tr].reverse().find((f) => f !== null)
    if (!last) continue
    const d = Math.hypot(last[0] - ball_land.x, last[1] - ball_land.y) - (p.predicted ? 100 : 0)
    if (d < bestD) {
      bestD = d
      best = p.nfl_id
    }
  }
  return best
}

export const usePlayback = create<PlaybackState>()((set) => ({
  playId: null,
  play: null,
  t: 0,
  playing: false,
  speed: 1,
  loop: true,
  showGhosts: true,
  showRibbons: true,
  showCloud: true,
  cinematic: false,
  camera: 'broadcast',
  povId: null,
  flying: false,
  setPlay: (playId, play) => set({ playId, play, t: 0, playing: true, povId: defaultPovId(play) }),
  setT: (t) => set({ t }),
  setPlaying: (playing) => set({ playing }),
  togglePlaying: () =>
    set((s) => {
      if (!s.play) return {}
      // Restart from the beginning when pressing play at the end.
      const atEnd = s.t >= s.play.num_frames - 1
      return { playing: !s.playing, t: !s.playing && atEnd ? 0 : s.t }
    }),
  setSpeed: (speed) => set({ speed }),
  toggle: (k) => set((s) => ({ [k]: !s[k] }) as Partial<PlaybackState>),
  setCamera: (camera) => set({ camera }),
  setPovId: (povId) => set({ povId }),
  setFlying: (flying) => set({ flying }),
}))

export interface DefenderEdit {
  nfl_id: number
  /** Edited position/orientation at the throw, data coordinates. */
  x: number
  y: number
  o: number
  /** Original values at the throw. */
  x0: number
  y0: number
  o0: number
}

/**
 * Event emitted by the What-If Lab when a drag/rotate gesture ends.
 * Positions are data coordinates (yards) at `frame` (= the throw frame);
 * `o` is NGS orientation in degrees.
 */
export interface WhatIfEditEvent {
  /** `<game_id>_<play_id>` */
  playKey: string
  game_id: number
  play_id: number
  frame: number
  /** The defender that was just edited. */
  nfl_id: number
  kind: 'move' | 'rotate'
  from: { x: number; y: number; o: number }
  to: { x: number; y: number; o: number }
  /** Every edit currently applied (cumulative), including this one. */
  edits: DefenderEdit[]
}

/**
 * New trajectories from the model, in the same indexing as `PlayData.ghosts`
 * (index 0 = throw frame). Players missing from `ghosts` keep no ghost.
 */
export interface WhatIfPrediction {
  ghosts: Record<string, XY[]>
  samples?: Array<Record<string, XY[]>>
  ghost_sigma?: Record<string, number[]>
  /** Optional headline numbers to show in the panel, e.g. { 'Completion %': '61% → 48%' }. */
  stats?: Record<string, string>
  /** Free-text note shown under the stats (e.g. OOD warning). */
  note?: string
  /** Optional structured headline deltas vs the unedited play (else parsed from `stats`). */
  metrics?: WhatIfMetrics
}

export type PredictionStatus = 'idle' | 'running' | 'ready' | 'error'

interface WhatIfState {
  selectedId: number | null
  edits: Record<number, DefenderEdit>
  prediction: WhatIfPrediction | null
  status: PredictionStatus
  statusMessage: string | null
  log: WhatIfEditEvent[]
  select: (id: number | null) => void
  applyEdit: (e: DefenderEdit) => void
  /** Push model output into the scene (call from the inference layer). */
  setPrediction: (p: WhatIfPrediction | null) => void
  setStatus: (s: PredictionStatus, message?: string | null) => void
  pushLog: (e: WhatIfEditEvent) => void
  reset: () => void
}

export const useWhatIf = create<WhatIfState>()((set) => ({
  selectedId: null,
  edits: {},
  prediction: null,
  status: 'idle',
  statusMessage: null,
  log: [],
  select: (selectedId) => set({ selectedId }),
  applyEdit: (e) =>
    set((s) => ([e.x, e.y, e.o].every(Number.isFinite) ? { edits: { ...s.edits, [e.nfl_id]: e } } : {})),
  setPrediction: (prediction) => set({ prediction, status: prediction ? 'ready' : 'idle' }),
  setStatus: (status, statusMessage = null) => set({ status, statusMessage }),
  pushLog: (e) => set((s) => ({ log: [e, ...s.log].slice(0, 30) })),
  reset: () => set({ edits: {}, selectedId: null, prediction: null, status: 'idle', statusMessage: null, log: [] }),
}))
