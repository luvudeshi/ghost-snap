/**
 * The demo film (dev only, never part of the site build). Each shot is a page:
 * /film/index.html?shot=<name>. `node film/render.mjs` steps it frame by frame.
 */
import { type ReactNode, useEffect, useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/big-shoulders-display'
import '@fontsource/barlow/400'
import '@fontsource/barlow/500'
import '@fontsource/barlow/600'
import '@fontsource/barlow/700'
import '../src/styles.css'
import { loadIndex, loadPlay, normalizeGhostPaths } from '../src/data/loadPlay'
import type { PlayData } from '../src/data/types'
import { suggestCloser } from '../src/lib/story'
import { runWhatIf } from '../src/model/runWhatIf'
import { useSettings, useWhatIf } from '../src/state/store'
import cues from './cues.json'
import { TimeCtx, clock, real } from './kit'
import { Board, BoardTitles, Glow, GlowTitles, Lab, LabTitles, Limits, LimitsTitles, Proof, Theater, TheaterTitles, Title } from './shots2d'
import { Close, CloseTitles, Ghost, GhostTitles, HERO, How, HowTitles, LAB, type LabData, Open, OpenTitles, ROZEBOOM, WhatIf, WhatIfTitles } from './shots3d'

// A brighter grade than the site uses: video players and compression both dull a night scene.
// The curve lifts shadows and midtones and leaves highlights alone.
document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute"><filter id="grade" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="gamma" exponent=".78"/><feFuncG type="gamma" exponent=".78"/><feFuncB type="gamma" exponent=".78"/></feComponentTransfer><feColorMatrix type="saturate" values="1.22"/></filter></svg>')
const style = document.createElement('style')
style.textContent = '.scene-canvas canvas { filter: url(#grade); } .fps { display: none !important; }'
document.head.append(style)

const w = window as unknown as Record<string, unknown>
const shot = new URLSearchParams(location.search).get('shot') ?? 'open'
useSettings.getState().setQuality('high')
useSettings.setState({ showFps: false })

/** Runs the real browser model on the real edit, the same call the What-If Lab makes. */
async function simulateLab(play: PlayData): Promise<LabData> {
  const thr = play.meta.throw_frame
  const b = real(play, ROZEBOOM, thr)
  const s = suggestCloser(play, 2, ROZEBOOM)!
  const edit = { nfl_id: ROZEBOOM, x: s.to[0], y: s.to[1], o: b.o, x0: b.x, y0: b.y, o0: b.o }
  await runWhatIf({ playKey: LAB, game_id: play.meta.game_id, play_id: play.meta.play_id, frame: thr, nfl_id: ROZEBOOM, kind: 'move', from: { x: b.x, y: b.y, o: b.o }, to: { x: edit.x, y: edit.y, o: b.o }, edits: [edit] }, play)
  const p = useWhatIf.getState().prediction
  if (!p?.metrics?.pComplete) throw new Error(`model: ${useWhatIf.getState().statusMessage}`)
  const { value, delta } = p.metrics.pComplete
  console.info(`what-if: ${((value - delta) * 100).toFixed(1)}% to ${(value * 100).toFixed(1)}%, moved ${s.dist.toFixed(2)} yd`)
  const after = { ...play, ...normalizeGhostPaths(play, { ghosts: p.ghosts, samples: p.samples, ghost_sigma: p.ghost_sigma }) }
  useWhatIf.getState().reset()
  return { play, after, p0: value - delta, p1: value, to: { x: edit.x, y: edit.y } }
}

/** `app` shots lay the site out at 1440 wide so its text reads on video. */
const SHOTS: Record<string, () => Promise<[ReactNode, ReactNode?]>> = {
  open: async () => [<Open play={await loadPlay(HERO)} />, <OpenTitles />],
  title: async () => [<Title />],
  ghost: async () => [<Ghost play={await loadPlay(HERO)} />, <GhostTitles />],
  theater: async () => [<Theater play={await loadPlay(HERO)} />, <TheaterTitles />],
  glow: async () => [<Glow play={await loadPlay(HERO)} />, <GlowTitles />],
  whatif: async () => {
    const lab = await simulateLab(await loadPlay(LAB))
    return [<WhatIf lab={lab} />, <WhatIfTitles lab={lab} />]
  },
  lab: async () => {
    // Load the model first; on the site it is ready by the time anyone clicks.
    await simulateLab(await loadPlay(LAB))
    return [<Lab />, <LabTitles />]
  },
  how: async () => {
    const idx = await loadIndex()
    const all = await Promise.all(idx.map((e) => loadPlay(e.id)))
    return [<How play={await loadPlay(HERO)} all={all} />, <HowTitles />]
  },
  board: async () => [<Board />, <BoardTitles />],
  proof: async () => [<Proof />],
  limits: async () => [<Limits />, <LimitsTitles />],
  close: async () => [<Close play={await loadPlay(HERO)} />, <CloseTitles />],
}

let setT: (t: number) => void = () => undefined
function Film({ body, titles }: { body: ReactNode; titles?: ReactNode }) {
  const [t, set] = useState(0)
  const [k, setK] = useState(innerWidth / 1920)
  useLayoutEffect(() => {
    setT = set
    setK(innerWidth / 1920)
  }, [])
  // Ready once the 3D assets are in and a few frames have been drawn.
  useEffect(() => {
    let n = 0
    const wait = () => {
      const busy = document.querySelector('.status-center') || (document.querySelector('canvas') && !w.__gsComposer)
      n = busy ? 0 : n + 1
      if (n > 60 && document.fonts.status === 'loaded') w.__ready = true
      else requestAnimationFrame(wait)
    }
    requestAnimationFrame(wait)
  }, [])
  const full = shot === 'title' || shot === 'proof'
  return (
    <TimeCtx.Provider value={t}>
      <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: '#04080f' }}>
        {full ? <div style={{ position: 'absolute', width: 1920, height: 1080, transform: `scale(${k})`, transformOrigin: '0 0' }}>{body}</div> : body}
        <div style={{ position: 'absolute', width: 1920, height: 1080, transform: k === 1 ? undefined : `scale(${k})`, transformOrigin: '0 0', pointerEvents: 'none', zIndex: 1000 }}>{titles}</div>
      </div>
    </TimeCtx.Provider>
  )
}

const tick = (dt: number) => (w.__tick as (n: number) => number)(dt)
let t0 = 0
w.__start = () => {
  t0 = performance.now()
  return (cues as Record<string, { dur: number }>)[shot].dur
}
let busySince = 0
w.__frame = async (dt: number) => {
  // The model runs in real time while film time is frozen between frames, so
  // give it the second it takes on a laptop, then wait for the answer.
  const running = shot === 'lab' && useWhatIf.getState().status === 'running'
  if (!running) busySince = clock.T
  else if (clock.T - busySince > 0.9) while (useWhatIf.getState().status === 'running') await new Promise((r) => setTimeout(r, 20))
  clock.T = (performance.now() + dt - t0) / 1000
  tick(dt)
  // Titles read screen positions the 3D pass just wrote, so they update after it.
  flushSync(() => setT(clock.T))
}

SHOTS[shot]()
  .then(([body, titles]) => createRoot(document.getElementById('root')!).render(<Film body={body} titles={titles} />))
  .catch((e: Error) => (w.__error = e.stack ?? String(e)))
