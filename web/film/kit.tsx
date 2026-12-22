// Shared pieces of the film: time, easing, the scripted 3D stage and the title graphics.
import { useFrame, useThree } from '@react-three/fiber'
import { type CSSProperties, type ReactNode, createContext, useContext } from 'react'
import * as THREE from 'three'
import type { PlayData } from '../src/data/types'
import { samplePath, sampleTrack } from '../src/lib/interp'
import { SceneCanvas } from '../src/scene/SceneCanvas'
import { type Layers, PlayScene } from '../src/scene/PlayScene'
import { focusPoint } from '../src/scene/shared'
import type { PoseOverride } from '../src/scene/players/Athlete'

/** Seconds since the shot started. */
export const clock = { T: 0 }
export const TimeCtx = createContext(0)
export const useT = () => useContext(TimeCtx)

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** 0 before a, 1 after b, smooth in between. */
export const ramp = (t: number, a: number, b: number) => {
  const u = clamp01((t - a) / (b - a))
  return u * u * u * (u * (u * 6 - 15) + 10)
}
export const outExpo = (t: number, a: number, d: number) => (t <= a ? 0 : t >= a + d ? 1 : 1 - 2 ** ((-10 * (t - a)) / d))
export const outBack = (t: number, a: number, d: number, s = 1.7) => {
  const u = clamp01((t - a) / d) - 1
  return t <= a ? 0 : 1 + (s + 1) * u ** 3 + s * u ** 2
}

/** Piecewise time map: [[T, value], ...], linear or smoothed between keys. */
export function keys(t: number, ks: Array<[number, number]>, smooth = false): number {
  if (t <= ks[0][0]) return ks[0][1]
  for (let i = 1; i < ks.length; i++) {
    const [b, vb] = ks[i]
    const [a, va] = ks[i - 1]
    if (t <= b) return mix(va, vb, smooth ? ramp(t, a, b) : (t - a) / (b - a))
  }
  return ks[ks.length - 1][1]
}

export interface Cam {
  pos: [number, number, number]
  at: [number, number, number]
  fov: number
  roll?: number
  /** Slides the picture sideways (fraction of the frame), e.g. to leave room for type. */
  sx?: number
}
export const mixCam = (a: Cam, b: Cam, t: number): Cam => ({
  pos: a.pos.map((v, i) => mix(v, b.pos[i], t)) as Cam['pos'],
  at: a.at.map((v, i) => mix(v, b.at[i], t)) as Cam['at'],
  fov: mix(a.fov, b.fov, t),
  roll: mix(a.roll ?? 0, b.roll ?? 0, t),
  sx: mix(a.sx ?? 0, b.sx ?? 0, t),
})
/** Camera on a circle around a point: angle in degrees, radius and height in yards. */
export const orbit = (c: { x: number; y: number }, deg: number, r: number, h: number, atH = 1, fov = 30): Cam => ({
  pos: [c.x + Math.cos((deg * Math.PI) / 180) * r, h, c.y + Math.sin((deg * Math.PI) / 180) * r],
  at: [c.x, atH, c.y],
  fov,
})

export const real = (p: PlayData, id: number, t: number) => sampleTrack(p.tracks[String(id)], t, p.meta.fps)!
export const ghostAt = (p: PlayData, id: number, t: number) => {
  const g = samplePath(p.ghosts![String(id)], Math.max(0, t - p.meta.throw_frame))
  return { x: g[0], y: g[1] }
}

/** World points the title graphics need in screen pixels, refreshed every frame. */
export const marks: Record<string, { x: number; y: number; on: boolean }> = {}
const v = new THREE.Vector3()

export interface StageProps {
  play: PlayData
  cam: (t: number) => Cam
  playT: (t: number) => number
  realT?: (t: number) => number
  layers: (t: number) => Layers
  track?: (t: number) => Record<string, [number, number, number]>
  focus?: (t: number) => [number, number, number]
  override?: (id: number, t: number) => PoseOverride | undefined
  hidden?: (t: number) => number | null
  highlight?: number | null
  shake?: (t: number) => number
  dof?: boolean
  /** Remounts the players (not the canvas) when the play data changes. */
  sceneKey?: string
  children?: ReactNode
}

export function Stage(p: StageProps) {
  return (
    <SceneCanvas cinematic={p.dof ?? false} getCinematic={() => true}>
      <Rig {...p} />
      <PlayScene
        key={p.sceneKey}
        play={p.play}
        getT={() => p.playT(clock.T)}
        getRealT={p.realT && (() => p.realT!(clock.T))}
        getLayers={() => p.layers(clock.T)}
        getOverride={p.override && ((id) => p.override!(id, clock.T))}
        getHiddenId={p.hidden && (() => p.hidden!(clock.T))}
        highlightOf={(id) => (id === p.highlight ? 'selected' : null)}
      />
      {p.children}
    </SceneCanvas>
  )
}

function Rig({ cam, focus, track, shake }: StageProps) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const size = useThree((s) => s.size)
  useFrame(() => {
    const t = clock.T
    const c = cam(t)
    // A little hand-held drift keeps the shots from feeling like a render.
    const k = 0.05 + (shake?.(t) ?? 0)
    camera.position.set(c.pos[0] + Math.sin(t * 1.3) * k + Math.sin(t * 31) * k * 0.6 * (shake ? 1 : 0), c.pos[1] + Math.sin(t * 1.7 + 1) * k, c.pos[2] + Math.cos(t * 1.1) * k)
    camera.up.set(0, 1, 0)
    camera.lookAt(c.at[0], c.at[1], c.at[2])
    if (c.roll) camera.rotateZ((c.roll * Math.PI) / 180)
    camera.fov = c.fov
    camera.setViewOffset(size.width, size.height, -(c.sx ?? 0) * size.width, 0, size.width, size.height)
    camera.updateMatrixWorld()
    const f = focus?.(t) ?? c.at
    focusPoint.set(f[0], f[1], f[2])
    for (const [name, w] of Object.entries(track?.(t) ?? {})) {
      v.set(w[0], w[1], w[2]).project(camera)
      marks[name] = { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height, on: v.z < 1 }
    }
  }, -1)
  return null
}

/* ---------------------------------------------------------------- titles */

export const DISPLAY = "'Big Shoulders Display Variable', sans-serif"
export const CYAN = '#5fe9ff'
export const GOLD = '#ffd23f'
export const INK = '#f2ede3'

/** Words that punch in one after another, each at its own time. */
export function Slam({ words, size = 150, color = INK, style, out }: { words: Array<[number, string, string?]>; size?: number; color?: string; style?: CSSProperties; out?: number }) {
  const t = useT()
  const leave = out === undefined ? 0 : ramp(t, out, out + 0.3)
  return (
    <div style={{ position: 'absolute', display: 'flex', flexWrap: 'wrap', gap: `0 ${size * 0.2}px`, fontFamily: DISPLAY, fontWeight: 850, fontSize: size, lineHeight: 0.9, textTransform: 'uppercase', color, opacity: 1 - leave, transform: `translateY(${-leave * 30}px)`, ...style }}>
      {words.map(([at, w, c], i) => {
        const k = outExpo(t, at, 0.42)
        return (
          <span key={i} style={{ display: 'inline-block', opacity: clamp01((t - at) / 0.07), transform: `translateY(${(1 - k) * 40}px) scale(${1 + (1 - k) * 0.55})`, color: c, filter: `blur(${(1 - k) * 9}px)`, textShadow: `0 6px 40px rgba(0,0,0,.75), 0 0 ${26 + (1 - k) * 60}px ${c ?? 'rgba(255,255,255,.25)'}55` }}>
            {w}
          </span>
        )
      })}
    </div>
  )
}

/** The broadcast lower third the site uses: slanted yellow tag plus text. */
export function LowerThird({ at, out, tag, title, sub, x = 90, y = 850 }: { at: number; out: number; tag: string; title: string; sub?: string; x?: number; y?: number }) {
  const t = useT()
  const k = outExpo(t, at, 0.6) * (1 - ramp(t, out, out + 0.3))
  const k2 = outExpo(t, at + 0.12, 0.7) * (1 - ramp(t, out, out + 0.25))
  if (k <= 0) return null
  return (
    <div style={{ position: 'absolute', left: x, top: y, height: 124, display: 'flex', filter: 'drop-shadow(0 14px 34px rgba(0,0,0,.55))' }}>
      <div style={{ clipPath: `polygon(0 0, ${k * 100}% 0, ${Math.max(0, k * 100 - 11)}% 100%, 0 100%)`, background: GOLD, color: '#0a0f18', fontFamily: DISPLAY, fontWeight: 850, fontSize: 48, padding: '0 46px 0 30px', display: 'flex', alignItems: 'center', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{tag}</div>
      <div style={{ marginLeft: -22, paddingLeft: 48, paddingRight: 46, background: 'rgba(5,12,24,.9)', clipPath: `polygon(20px 0, ${k2 * 100}% 0, ${k2 * 100}% 100%, 0 100%)`, display: 'flex', flexDirection: 'column', justifyContent: 'center', whiteSpace: 'nowrap' }}>
        <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 50, lineHeight: 1, textTransform: 'uppercase' }}>{title}</div>
        {sub && <div style={{ fontSize: 25, color: '#b9c2cf', marginTop: 7 }}>{sub}</div>}
      </div>
    </div>
  )
}

/** Yellow hand-drawn loop around a tracked point. */
export function Loop({ mark, at, out, rx = 74, ry = 92, color = GOLD }: { mark: string; at: number; out: number; rx?: number; ry?: number; color?: string }) {
  const t = useT()
  const m = marks[mark]
  const o = 1 - ramp(t, out, out + 0.3)
  if (!m?.on || t < at || o <= 0) return null
  const k = ramp(t, at, at + 0.5)
  let d = ''
  for (let i = 0; i <= 60; i++) {
    const a = -0.7 + (Math.PI * 2 + 0.45) * (i / 60)
    const w = 1 + 0.12 * (i / 60) + 0.03 * Math.sin(3 * a + 1.7)
    d += `${i ? 'L' : 'M'}${(m.x + Math.cos(a) * rx * w).toFixed(1)} ${(m.y + Math.sin(a) * ry * w).toFixed(1)}`
  }
  return (
    <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: o, filter: `drop-shadow(0 0 12px ${color}aa)` }}>
      <path d={d} fill="none" stroke={color} strokeWidth={8} strokeLinecap="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - k} />
    </svg>
  )
}

/** Name tag pinned above a tracked point. */
export function Tag({ mark, at, out, text, sub, color, dy = -118, avoid, gap = 0 }: { mark: string; at: number; out: number; text: string; sub?: string; color: string; dy?: number; avoid?: string; gap?: number }) {
  const t = useT()
  const m = marks[mark]
  const k = outBack(t, at, 0.4) * (1 - ramp(t, out, out + 0.25))
  if (!m?.on || k <= 0) return null
  // Keep at least `gap` pixels between this tag and the one above `avoid`.
  const o = avoid ? marks[avoid] : undefined
  const push = o ? Math.max(0, gap - Math.abs(m.x - o.x)) / 2 : 0
  const dx = o ? Math.tanh((m.x - o.x) / 14 || (mark < avoid! ? -1 : 1)) * push : 0
  return (
    <div style={{ position: 'absolute', left: m.x + dx, top: m.y + dy, transform: `translate(-50%,-100%) scale(${k})`, transformOrigin: '50% 100%', textAlign: 'center', whiteSpace: 'nowrap' }}>
      <div style={{ background: 'rgba(5,12,24,.88)', border: `3px solid ${color}`, borderRadius: 10, padding: '6px 20px 8px', boxShadow: `0 0 34px ${color}66` }}>
        <div style={{ fontFamily: DISPLAY, fontWeight: 850, fontSize: 40, lineHeight: 1, color, textTransform: 'uppercase' }}>{text}</div>
        {sub && <div style={{ fontSize: 24, fontWeight: 600, marginTop: 3 }}>{sub}</div>}
      </div>
      <div style={{ width: 3, height: 26, background: color, margin: '0 auto' }} />
    </div>
  )
}

export function Flash({ at, d = 0.35, color = '#fff' }: { at: number; d?: number; color?: string }) {
  const t = useT()
  if (t < at || t > at + d) return null
  return <div style={{ position: 'absolute', inset: 0, background: color, opacity: (1 - (t - at) / d) ** 2 }} />
}

/** Soft shade so type stays readable over the scene. */
export function Shade({ css, o = 1 }: { css: string; o?: number }) {
  return <div style={{ position: 'absolute', inset: 0, background: css, opacity: o }} />
}

/** Mouse pointer that glides between points and pulses on clicks. */
export function Cursor({ path, clicks }: { path: Array<[number, number, number]>; clicks: number[] }) {
  const t = useT()
  const x = keys(t, path.map(([a, b]) => [a, b]), true)
  const y = keys(t, path.map(([a, , b]) => [a, b]), true)
  const c = clicks.find((k) => t >= k - 0.08 && t < k + 0.45)
  const press = c === undefined ? 0 : Math.sin(clamp01((t - c + 0.08) / 0.2) * Math.PI)
  return (
    <>
      {c !== undefined && t >= c && (
        <div style={{ position: 'absolute', left: x, top: y, width: 90, height: 90, margin: -45, borderRadius: 99, border: `4px solid ${GOLD}`, transform: `scale(${0.3 + (t - c) * 2})`, opacity: 1 - (t - c) / 0.45 }} />
      )}
      <svg viewBox="0 0 24 24" style={{ position: 'absolute', left: x - 6, top: y - 4, width: 46, height: 46, transform: `scale(${1 - press * 0.18})`, filter: 'drop-shadow(0 4px 8px rgba(0,0,0,.6))' }}>
        <path d="M4 2 L4 19 L8.6 14.9 L11.6 21.6 L14.6 20.3 L11.7 13.8 L18 13.6 Z" fill="#fff" stroke="#0a0f18" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    </>
  )
}
