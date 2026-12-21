// Main-thread client for the GhostNet worker + EPA helpers.
import type { ModelInputs } from './edit'
import { applyEdit, moveBall } from './edit'
import { passOutcomeEPA, type EPTable } from './outcome'
import type { SimRequest, SimResult } from './ghost.worker'

export type { SimResult }

export interface WhatIfEdit {
  /** model row of the edited player, or 'ball' to move the landing spot */
  target: number | 'ball'
  dx: number
  dy: number
  speed?: number
  headingDeg?: number
}

export interface PlayModelData {
  model_inputs: ModelInputs
  model_rows: number[] // nfl_id per model row (0 = pad)
  meta: {
    num_frames_output: number
    ball_land: { x: number; y: number }
    los_x: number
    down: number
    yards_to_go: number
    yardline_100: number
  }
  players: { nfl_id: number; predicted: boolean; model_row: number | null }[]
}

// absolute from the site root so client-side routes (/whatif, ...) resolve correctly
const ROOT = new URL(import.meta.env.BASE_URL, `${location.origin}/`).href
const MODELS_BASE = new URL('models', ROOT).href
const ORT_BASE = new URL('ort/', ROOT).href

class GhostEngine {
  private worker: Worker | null = null
  private ready: Promise<string> | null = null
  private nextId = 1
  private pending = new Map<number, (r: SimResult) => void>()
  private ep: EPTable | null = null

  init(): Promise<string> {
    if (this.ready) return this.ready
    this.worker = new Worker(new URL('./ghost.worker.ts', import.meta.url), { type: 'module' })
    this.ready = new Promise((resolve, reject) => {
      this.worker!.onmessage = (e) => {
        const m = e.data
        if (m.type === 'ready') resolve(m.backend)
        else if (m.type === 'result') {
          this.pending.get(m.result.id)?.(m.result)
          this.pending.delete(m.result.id)
        } else if (m.type === 'error') {
          if (m.id === undefined) reject(new Error(m.error))
          else console.error('ghost worker', m.error)
        }
      }
    })
    const gpu = new URLSearchParams(location.search).get('gpu') === '1' ? '?gpu=1' : ''
    this.worker.postMessage({ type: 'init', base: MODELS_BASE + gpu, ortBase: ORT_BASE })
    fetch(`${MODELS_BASE}/ep_table.json`).then((r) => r.json()).then((t) => (this.ep = t)).catch(() => {})
    return this.ready
  }

  /** Apply edits to a play's model inputs (in order) and simulate. */
  async simulate(play: PlayModelData, edits: WhatIfEdit[], samples = 24, steps = 8): Promise<SimResult> {
    await this.init()
    let inputs = play.model_inputs
    let ball: [number, number] = [play.meta.ball_land.x, play.meta.ball_land.y]
    for (const e of edits) {
      if (e.target === 'ball') {
        inputs = moveBall(inputs, e.dx, e.dy)
        ball = [ball[0] + e.dx, ball[1] + e.dy]
      } else {
        inputs = applyEdit(inputs, e.target, e.dx, e.dy, e.speed, e.headingDeg)
      }
    }
    const predMask = play.model_rows.map(
      (nid) => (nid && play.players.find((p) => p.nfl_id === nid)?.predicted ? 1 : 0),
    )
    const id = this.nextId++
    const req: SimRequest = {
      id, inputs, nfo: play.meta.num_frames_output, ball, losX: play.meta.los_x, predMask, samples, steps,
    }
    return new Promise((resolve) => {
      this.pending.set(id, resolve)
      this.worker!.postMessage({ type: 'simulate', req })
    })
  }

  epa(play: PlayModelData, r: SimResult): number | null {
    if (!this.ep) return null
    const { down, yards_to_go, yardline_100 } = play.meta
    return passOutcomeEPA(this.ep, down, yards_to_go, yardline_100, r.outcome.pComplete,
      Math.min(r.outcome.pInt, 1 - r.outcome.pComplete), r.outcome.yards)
  }
}

export const ghostEngine = new GhostEngine()

// Debug hook for verifying inference from the console: __ghostSnap.simulate(play, edits)
;(globalThis as unknown as { __ghostSnap?: unknown }).__ghostSnap = {
  simulate: (p: PlayModelData, e: WhatIfEdit[] = [], n = 16) => ghostEngine.simulate(p, e, n),
  epa: (p: PlayModelData, r: SimResult) => ghostEngine.epa(p, r),
}
