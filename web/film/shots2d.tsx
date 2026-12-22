// The title, the numbers, and the shots that drive the real app.
import { useEffect, useRef } from 'react'
import App from '../src/App'
import type { PlayData } from '../src/data/types'
import { usePlayback } from '../src/state/store'
import poster from './poster.jpg'
import cues from './cues.json'
import { CYAN, type Cam, Cursor, DISPLAY, Flash, GOLD, INK, Shade, Slam, Stage, clamp01, clock, keys, mix, mixCam, orbit, outBack, outExpo, ramp, useT } from './kit'

/* ---------------------------------------------------------------- title */

export function Title() {
  const c = cues.title
  const t = useT()
  const k = outExpo(t, c.slam, 1.1)
  const pre = mix(2.5, 2.2, clamp01(t / c.slam))
  const s = t < c.slam ? pre : mix(1.5, 1, k) + (t - c.slam) * 0.01
  const x = t < c.slam ? mix(17, 22, t / c.slam) : 0
  const y = t < c.slam ? 7 : 0
  const shake = t > c.slam ? Math.exp(-(t - c.slam) * 7) * 16 : 0
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#000' }}>
      <img src={poster} style={{ position: 'absolute', left: '50%', top: '50%', width: 1920, transformOrigin: '50% 50%', transform: `translate(-50%,-50%) translate(${Math.sin(t * 60) * shake}px, ${Math.cos(t * 53) * shake}px) scale(${s}) translate(${x}%, ${y}%)`, filter: t < c.slam ? `brightness(${mix(0.35, 0.62, t / c.slam)}) saturate(.8)` : `brightness(${1 + 0.5 * (1 - k)})` }} />
      <Flash at={c.slam} d={0.55} />
      <Shade css="#000" o={1 - ramp(t, 0, 0.5)} />
    </div>
  )
}

/* ------------------------------------------------------------ where he could be */

export function Glow({ play }: { play: PlayData }) {
  const thr = play.meta.throw_frame
  const end = play.num_frames - 1
  const dur = cues.glow.dur
  const playT = (t: number) => keys(t, [[0, thr + 3], [dur - 0.8, end], [99, end]])
  const cam = (t: number): Cam => mixCam(orbit({ x: 90, y: 45 }, 28 + t * 7, 19, 8.5, 0, 38), orbit({ x: 95.5, y: 48 }, 28 + t * 7, 15, 6, 0.3, 38), ramp(t, 0, dur))
  return <Stage play={play} cam={cam} playT={playT} layers={() => ({ ghosts: true, ribbons: true, cloud: true })} />
}
export function GlowTitles() {
  return (
    <>
      <Shade css="linear-gradient(to top, rgba(3,8,17,.75), transparent 40%)" />
      <Slam size={136} style={{ left: 90, bottom: 80 }} words={[[0.5, 'Everywhere', CYAN], [0.7, 'he'], [0.8, 'could'], [0.95, 'have'], [1.1, 'been']]} />
    </>
  )
}

/* --------------------------------------------------------------- the numbers */

export function Proof() {
  const c = cues.proof
  const t = useT()
  const yd = 830 // px per yard
  const a = outExpo(t, c.six, 0.9)
  const b = outExpo(t, c.best, 1.1)
  const bars = ramp(t, c.six - 0.5, c.six - 0.1) * (1 - ramp(t, c.whatifs - 0.5, c.whatifs - 0.15))
  const lit = 77 * ramp(t, c.three - 1.1, c.three + 0.9)
  const dots = ramp(t, c.whatifs + 0.2, c.whatifs + 0.7)
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#040a14' }}>
      <img src={poster} style={{ position: 'absolute', left: -100, top: -60, width: 2120, filter: 'blur(26px) brightness(.34) saturate(1.3)', transform: `scale(${1.1 + t * 0.006}) translateX(${-t * 5}px)` }} />
      <Shade css="repeating-linear-gradient(100deg, rgba(255,255,255,.035) 0 3px, transparent 3px 166px)" />
      <Slam size={250} style={{ left: 90, top: 250, width: 1700 }} out={c.never - 3.05} words={[[0.75, 'Don’t'], [1.05, 'take'], [1.3, 'my'], [1.5, 'word'], [1.75, 'for it', GOLD]]} />
      <Slam size={300} color={GOLD} style={{ left: 90, top: 200 }} out={c.six - 0.6} words={[[c.never - 2.65, 'Weeks'], [c.never - 2.4, '17 & 18']]} />
      <Slam size={150} style={{ left: 96, top: 500 }} out={c.six - 0.6} words={[[c.never, 'Games'], [c.never + 0.14, 'it'], [c.never + 0.24, 'had'], [c.never + 0.38, 'never', CYAN], [c.never + 0.55, 'seen', CYAN]]} />
      <div style={{ position: 'absolute', inset: 0, opacity: bars }}>
        <div style={{ position: 'absolute', left: 96, top: 110, fontFamily: DISPLAY, fontWeight: 850, fontSize: 110, textTransform: 'uppercase' }}>How far off it usually is</div>
        <Bar y={320} w={0.6 * yd * a} on={a} color={CYAN} label="Ghost Snap" value="0.6" />
        <Bar y={640} w={1.64 * yd * b} on={b} color="#ff8a4c" label="Best simple method" value="1.6" />
      </div>
      <div style={{ position: 'absolute', inset: 0, opacity: dots }}>
        <div style={{ position: 'absolute', left: 1010, top: 130, width: 820, display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 16 }}>
          {Array.from({ length: 100 }, (_, i) => {
            const on = clamp01(lit - i)
            const k = outBack(t, c.whatifs + 0.2 + (i % 10) * 0.025 + Math.floor(i / 10) * 0.025, 0.4)
            return <i key={i} style={{ display: 'block', aspectRatio: '1', borderRadius: 99, transform: `scale(${k * (1 + 0.25 * Math.sin(on * Math.PI))})`, background: on > 0.5 ? '#5be3a0' : 'rgba(255,255,255,.14)', boxShadow: on > 0.5 ? '0 0 26px #5be3a088' : 'none' }} />
          })}
        </div>
        <div style={{ position: 'absolute', left: 90, top: 150, width: 860, fontFamily: DISPLAY, fontWeight: 850, fontSize: 104, lineHeight: 0.95, textTransform: 'uppercase' }}>
          Move a defender <span style={{ color: GOLD }}>closer</span> to the ball
        </div>
        <div style={{ position: 'absolute', left: 84, top: 400, fontFamily: DISPLAY, fontWeight: 850, fontSize: 430, lineHeight: 0.95, color: '#5be3a0', textShadow: '0 0 90px #5be3a066', opacity: ramp(t, c.three - 1.2, c.three - 0.8) }}>
          {Math.round(lit)}
          <span style={{ fontSize: 230 }}>%</span>
        </div>
        <div style={{ position: 'absolute', left: 96, top: 830, width: 900, fontSize: 42, fontWeight: 600, lineHeight: 1.2, opacity: ramp(t, c.three - 0.4, c.three + 0.2) }}>of the time, the chance of a catch goes down</div>
      </div>
    </div>
  )
}
function Bar({ y, w, on, color, label, value }: { y: number; w: number; on: number; color: string; label: string; value: string }) {
  return (
    <div style={{ position: 'absolute', left: 96, top: y, opacity: clamp01(on * 4) }}>
      <div style={{ fontSize: 48, fontWeight: 700, marginBottom: 14 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 34 }}>
        <div style={{ width: w, height: 150, borderRadius: '6px 14px 14px 6px', background: `linear-gradient(90deg, ${color}44, ${color})`, boxShadow: `0 0 60px ${color}55` }} />
        <div style={{ fontFamily: DISPLAY, fontWeight: 850, fontSize: 170, lineHeight: 0.8, color, whiteSpace: 'nowrap' }}>
          {value}
          <span style={{ fontSize: 80, color: INK }}> yd</span>
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------- the real app */

/** Runs the real app, with time-based actions and an optional zoom. */
function RealApp({ hash, step, view }: { hash: string; step?: (t: number, prev: number) => void; view?: (t: number) => { s: number; x: number; y: number } }) {
  const prev = useRef(-1)
  const t = useT()
  if (window.location.hash !== hash) window.location.hash = hash
  useEffect(() => {
    step?.(t, prev.current)
    prev.current = t
  })
  const v = view?.(t) ?? { s: 1, x: 50, y: 50 }
  return (
    <div style={{ position: 'absolute', inset: 0, transform: v.s === 1 ? undefined : `scale(${v.s})`, transformOrigin: `${v.x}% ${v.y}%` }}>
      <App />
    </div>
  )
}
/** Centre of an element in the 1920-wide title space. */
const at = (sel: string): [number, number] => {
  const r = document.querySelector(sel)?.getBoundingClientRect()
  const k = 1920 / innerWidth
  return r ? [(r.left + r.width / 2) * k, (r.top + r.height / 2) * k] : [960, 540]
}
const press = (sel: string) => (document.querySelector(sel) as HTMLElement | null)?.click()
const hit = (t: number, prev: number, when: number) => prev < when && t >= when

const camBtn = (label: string) => `.hud-theater button[aria-label="${label}"]`
export function Theater({ play }: { play: PlayData }) {
  const c = cues.theater
  const thr = play.meta.throw_frame
  const playT = (t: number) => keys(t, t < c.helmet ? [[0, thr - 26], [c.behind, thr - 2], [c.helmet, thr + 15]] : [[c.helmet, thr - 8], [c.dur, play.num_frames - 4]])
  return (
    <RealApp
      hash={`#/theater/${play.meta.game_id}_${play.meta.play_id}`}
      step={(t, prev) => {
        const s = usePlayback.getState()
        s.setPlaying(false)
        s.setT(playT(t))
        if (hit(t, prev, c.behind)) press(camBtn('Sky-Cam'))
        if (hit(t, prev, c.helmet)) {
          s.setPovId(56117)
          press(camBtn('Defender POV'))
        }
      }}
    />
  )
}
export function TheaterTitles() {
  useT() // follow the layout every frame
  const c = cues.theater
  const [sx, sy] = at(camBtn('Sky-Cam'))
  const [px, py] = at(camBtn('Defender POV'))
  return <Cursor path={[[0.4, 1150, 860], [c.behind - 0.25, sx, sy], [c.behind + 0.7, sx, sy], [c.helmet - 0.2, px, py], [c.helmet + 0.8, px, py], [c.helmet + 1.8, px - 60, py + 420]]} clicks={[c.behind, c.helmet]} />
}

export function Lab() {
  const c = cues.lab
  return (
    <RealApp
      hash="#/what-if"
      step={(t, prev) => {
        // Start closer in than the page does, the way anyone would zoom.
        if (prev < 0) for (let i = 0; i < 5; i++) document.querySelector('.scene-canvas canvas')?.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }))
        if (hit(t, prev, c.try)) press('.lab .try')
      }}
    />
  )
}
export function LabTitles() {
  useT() // follow the layout every frame
  const c = cues.lab
  const [x, y] = at('.lab .try')
  return <Cursor path={[[0.2, 1240, 800], [c.try - 0.25, x, y], [c.try + 0.8, x, y], [c.try + 2, x + 520, y + 60]]} clicks={[c.try]} />
}

const scroller = () => document.querySelector('.content') as HTMLElement | null
const topOf = (sel: string) => {
  const s = scroller()
  const e = document.querySelector(sel)
  return s && e ? e.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop : 0
}
export function Board() {
  const c = cues.board
  const table = useRef(0)
  return (
    <RealApp
      hash="#/ghosts"
      step={(t) => {
        const s = scroller()
        if (!s) return
        if (!table.current) table.current = topOf('table')
        s.style.scrollBehavior = 'auto'
        s.scrollTop = keys(t, [[c.beat - 0.4, 0], [c.board - 0.2, table.current - 120], [c.few - 0.3, table.current - 70], [c.dur, table.current - 20]], true)
      }}
    />
  )
}
export function BoardTitles() {
  const c = cues.board
  const t = useT()
  return (
    <>
      <Shade css="linear-gradient(to top, rgba(3,8,17,.99) 30%, transparent 48%)" o={ramp(t, c.few - 0.3, c.few + 0.2)} />
      <Slam size={130} style={{ left: 184, bottom: 70 }} words={[[c.few, 'Only'], [c.few + 0.1, 'a'], [c.few + 0.2, 'few'], [c.few + 0.32, 'plays?'], [c.few + 1.3, 'Pulled to average', GOLD]]} />
    </>
  )
}
export function LimitsTitles() {
  const c = cues.limits
  return <Slam size={128} style={{ left: 184, top: 540, width: 540 }} words={[[c.turn + 1.1, 'The misses'], [c.turn + 1.4, 'count', GOLD], [c.turn + 1.55, 'too', GOLD]]} />
}
export function Limits() {
  const c = cues.limits
  const pos = useRef<[number, number] | null>(null)
  return (
    <RealApp
      hash="#/evidence"
      step={(t) => {
        const s = scroller()
        if (!s) return
        pos.current ??= [topOf('.verdicts') - 90, topOf('#ev-limits') - 110]
        s.style.scrollBehavior = 'auto'
        s.scrollTop = keys(t, [[0, pos.current[0]], [c.turn - 0.6, pos.current[0] + 160], [c.turn + 0.9, pos.current[1]], [c.dur, pos.current[1] + 60]], true)
      }}
    />
  )
}
export { clock }
