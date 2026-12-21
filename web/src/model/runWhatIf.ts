// What-If page bridge: DefenderEdits -> in-browser GhostNet -> useWhatIf.setPrediction.
// Output indexing matches PlayData.ghosts: index 0 = throw frame.
import type { PlayData, WhatIfEditEvent } from './bridgeTypes'
import { useWhatIf } from '../state/store'
import { ghostEngine, type PlayModelData, type SimResult, type WhatIfEdit } from './whatif'

type XY = [number, number]

const hasModel = (p: PlayData): p is PlayData & PlayModelData =>
  'model_inputs' in (p as object) && !!(p as { model_inputs?: unknown }).model_inputs

function toEdits(play: PlayModelData, edits: WhatIfEditEvent['edits']): WhatIfEdit[] {
  const out: WhatIfEdit[] = []
  for (const e of edits) {
    if (![e.x, e.y, e.o, e.x0, e.y0, e.o0].every(Number.isFinite)) continue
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

function tracks(play: PlayModelData, r: SimResult, start: number[][]) {
  const pred = new Set(play.players.filter((p) => p.predicted).map((p) => p.nfl_id))
  const ghosts: Record<string, XY[]> = {}
  const sigma: Record<string, number[]> = {}
  const samples: Record<string, XY[]>[] = r.samples.map(() => ({}))
  play.model_rows.forEach((nid, i) => {
    if (!nid || !pred.has(nid)) return
    const s0 = start[i] as XY
    ghosts[nid] = [s0, ...(r.mean[i] as XY[])]
    sigma[nid] = [0, ...r.sigma[i]]
    r.samples.forEach((s, k) => (samples[k][nid] = [s0, ...(s[i] as XY[])]))
  })
  return { ghosts, samples, ghost_sigma: sigma }
}

const baseCache = new Map<string, SimResult>()
let seq = 0
const pct = (x: number) => `${(100 * x).toFixed(1)}%`
const signed = (x: number, d = 2) => `${x >= 0 ? '+' : ''}${x.toFixed(d)}`

export async function runWhatIf(e: WhatIfEditEvent, play: PlayData): Promise<void> {
  const st = useWhatIf.getState()
  if (!hasModel(play)) {
    st.setStatus('error', 'This play has no model inputs.')
    return
  }
  if (e.edits.some((d) => ![d.x, d.y, d.o].every(Number.isFinite))) {
    st.setStatus('error', 'Edit had an invalid position; try the drag again.')
    return
  }
  const my = ++seq
  st.setStatus('running', 'Re-simulating the ball-in-air phase in your browser…')
  try {
    let base = baseCache.get(e.playKey)
    if (!base) {
      base = await ghostEngine.simulate(play, [], 24)
      baseCache.set(e.playKey, base)
    }
    const list = toEdits(play, e.edits)
    // edited inputs' last_pos = start of each trajectory
    let start = play.model_inputs.last_pos
    if (list.length) {
      const { applyEdit } = await import('./edit')
      let inp = play.model_inputs
      for (const ed of list) if (ed.target !== 'ball') inp = applyEdit(inp, ed.target, ed.dx, ed.dy, ed.speed, ed.headingDeg)
      start = inp.last_pos
    }
    const r = list.length ? await ghostEngine.simulate(play, list, 24) : base
    if (my !== seq) return
    const epa0 = ghostEngine.epa(play, base)
    const epa1 = ghostEngine.epa(play, r)
    const stats: Record<string, string> = {
      'P(complete)': `${pct(r.outcome.pComplete)} (${signed(100 * (r.outcome.pComplete - base.outcome.pComplete), 1)} pts)`,
      'P(interception)': `${pct(r.outcome.pInt)} (${signed(100 * (r.outcome.pInt - base.outcome.pInt), 1)} pts)`,
      'Yards if caught': `${r.outcome.yards.toFixed(1)} (${signed(r.outcome.yards - base.outcome.yards, 1)})`,
    }
    if (epa0 !== null && epa1 !== null) stats['Expected EPA'] = `${signed(epa1)} (${signed(epa1 - epa0)})`
    stats['Inference'] = `${r.ms.toFixed(0)} ms · ${r.samples.length} samples · ${r.backend}`
    const far = list.some((ed) => Math.hypot(ed.dx, ed.dy) > 6)
    const predRows = new Set(play.players.filter((p) => p.predicted).map((p) => p.model_row))
    const contextOnly = list.length > 0 && list.every((ed) => ed.target !== 'ball' && !predRows.has(ed.target))
    useWhatIf.getState().setStatus('running', null)
    useWhatIf.getState().setPrediction({
      ...tracks(play, r, start),
      stats,
      metrics: {
        pComplete: { value: r.outcome.pComplete, delta: r.outcome.pComplete - base.outcome.pComplete },
        pInt: { value: r.outcome.pInt, delta: r.outcome.pInt - base.outcome.pInt },
        yards: { value: r.outcome.yards, delta: r.outcome.yards - base.outcome.yards },
        ...(epa0 !== null && epa1 !== null && Number.isFinite(epa0) && Number.isFinite(epa1)
          ? { epa: { value: epa1, delta: epa1 - epa0 } }
          : {}),
      },
      note: far
        ? 'Large edit (> 6 yd): outside most of the training data, so read these numbers as rough.'
        : contextOnly
          ? 'This defender is not one of the players the model tracks while the ball is in the air (he was not in the play\'s coverage), so moving him only changes the context for the others. Expect small effects; try a defender with a glowing cloud.'
          : 'Model estimates from 2023 tracking data; deltas vs the unedited play.',
    })
  } catch (err) {
    if (my === seq) useWhatIf.getState().setStatus('error', String(err))
  }
}
