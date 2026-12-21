// Bridges the What-If UI state (useWhatIf edits) to the in-browser GhostNet simulator.
// Results are exposed in the same shape as PlayData.ghosts / PlayData.samples so existing
// scene components (ghost holograms, Ribbons, ProbabilityCloud) can render them directly.
import { useEffect } from 'react'
import { create } from 'zustand'
import type { PlayData } from '../data/types'
import { usePlayback, useWhatIf } from '../state/store'
import { ghostEngine, type PlayModelData, type SimResult, type WhatIfEdit } from './whatif'

type XY = [number, number]
export type TrackMap = Record<string, XY[]>

export interface SimView {
  ghosts: TrackMap // mean path per predicted nfl_id (frames after the throw)
  samples: TrackMap[] // stochastic joint samples
  sigma: Record<string, number[]>
  pComplete: number
  pInt: number
  yards: number
  epa: number | null
  pCompleteBand: [number, number] // 10th-90th percentile over samples
  ms: number
}

interface SimState {
  status: 'idle' | 'loading' | 'running' | 'ready' | 'error'
  backend: string | null
  error: string | null
  base: SimView | null // unedited play
  edited: SimView | null // with current edits (null when no edits)
  playId: string | null
}

export const useSim = create<SimState>()(() => ({
  status: 'idle', backend: null, error: null, base: null, edited: null, playId: null,
}))

const hasModel = (p: PlayData | null): p is PlayData & PlayModelData =>
  !!p && 'model_inputs' in (p as object) && 'model_rows' in (p as object)

function toView(play: PlayModelData, r: SimResult): SimView {
  const ghosts: TrackMap = {}
  const sigma: Record<string, number[]> = {}
  const pred = new Set(play.players.filter((p) => p.predicted).map((p) => p.nfl_id))
  play.model_rows.forEach((nid, i) => {
    if (!nid || !pred.has(nid)) return
    ghosts[String(nid)] = r.mean[i] as XY[]
    sigma[String(nid)] = r.sigma[i]
  })
  const samples = r.samples.map((s) => {
    const m: TrackMap = {}
    play.model_rows.forEach((nid, i) => {
      if (nid && pred.has(nid)) m[String(nid)] = s[i] as XY[]
    })
    return m
  })
  const ps = [...r.outcomeSamples.pComplete].sort((a, b) => a - b)
  const q = (f: number) => ps[Math.min(ps.length - 1, Math.max(0, Math.round(f * (ps.length - 1))))] ?? r.outcome.pComplete
  return {
    ghosts, samples, sigma,
    pComplete: r.outcome.pComplete, pInt: r.outcome.pInt, yards: r.outcome.yards,
    epa: ghostEngine.epa(play, r), pCompleteBand: [q(0.1), q(0.9)], ms: r.ms,
  }
}

function editsFor(play: PlayModelData, edits: ReturnType<typeof useWhatIf.getState>['edits']): WhatIfEdit[] {
  const out: WhatIfEdit[] = []
  for (const e of Object.values(edits)) {
    const p = play.players.find((pl) => pl.nfl_id === e.nfl_id)
    if (!p || p.model_row === null || p.model_row === undefined) continue
    const dx = e.x - e.x0
    const dy = e.y - e.y0
    const turned = Math.abs(((e.o - e.o0 + 540) % 360) - 180) > 1
    if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3 && !turned) continue
    out.push({ target: p.model_row, dx, dy, headingDeg: turned ? e.o : undefined })
  }
  return out
}

let seq = 0

/** Mount once on the What-If page. */
export function useGhostSim(samples = 24): void {
  const play = usePlayback((s) => s.play)
  const playId = usePlayback((s) => s.playId)
  const edits = useWhatIf((s) => s.edits)

  // base simulation when the play changes
  useEffect(() => {
    if (!hasModel(play)) return
    const my = ++seq
    useSim.setState({ status: 'loading', playId, base: null, edited: null, error: null })
    ghostEngine
      .init()
      .then((backend) => {
        useSim.setState({ backend, status: 'running' })
        return ghostEngine.simulate(play, [], samples)
      })
      .then((r) => {
        if (my === seq) useSim.setState({ base: toView(play, r), status: 'ready' })
      })
      .catch((err) => useSim.setState({ status: 'error', error: String(err) }))
  }, [play, playId, samples])

  // debounced re-simulation on edits
  useEffect(() => {
    if (!hasModel(play)) return
    const list = editsFor(play, edits)
    if (!list.length) {
      useSim.setState({ edited: null })
      return
    }
    const my = ++seq
    const h = setTimeout(() => {
      useSim.setState({ status: 'running' })
      ghostEngine
        .simulate(play, list, samples)
        .then((r) => {
          if (my === seq) useSim.setState({ edited: toView(play, r), status: 'ready' })
        })
        .catch((err) => useSim.setState({ status: 'error', error: String(err) }))
    }, 90)
    return () => clearTimeout(h)
  }, [play, edits, samples])
}
