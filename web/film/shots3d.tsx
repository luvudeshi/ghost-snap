// The shots staged in the 3D stadium.
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { PlayData } from '../src/data/types'
import { ballAt } from '../src/lib/ballState'
import { sampleTrack } from '../src/lib/interp'
import cues from './cues.json'
import { CYAN, type Cam, Cursor, DISPLAY, Flash, GOLD, INK, Loop, LowerThird, Shade, Slam, Stage, Tag, clamp01, clock, ghostAt, keys, marks, mix, mixCam, orbit, outBack, outExpo, ramp, real, useT } from './kit'

export const HERO = '2023123102_2024'
export const LAB = '2023123107_933'
const AUSTIN = 56117
export const ROZEBOOM = 52844
const NONE = { ghosts: false, ribbons: false, cloud: false }

/* ------------------------------------------------ 1. a real interception */

export function Open({ play }: { play: PlayData }) {
  const c = cues.open
  const thr = play.meta.throw_frame
  const end = play.num_frames - 1
  const playT = (t: number) => keys(t, [[0, thr - 13], [1.35, thr], [c.corner, thr + 11.5], [c.pick, end], [99, end]])
  const cam = (t: number): Cam => {
    const pt = playT(t)
    const b = ballAt(play, pt)
    const land = play.meta.ball_land
    const dx = land.x - 52
    const dy = land.y - 30
    const l = Math.hypot(dx, dy)
    const u = [dx / l, dy / l]
    // Behind the quarterback, then riding just behind the ball.
    const qb: Cam = { pos: [b.x - 8.5 + t * 0.6, 2.7, b.y - 2.6], at: [b.x + 12, 2.6, b.y + 3], fov: 44 }
    const chase: Cam = { pos: [b.x - u[0] * 6.4 + u[1] * 2.6, b.h + 1.7, b.y - u[1] * 6.4 - u[0] * 2.6], at: [b.x + u[0] * 9, Math.max(0.4, b.h - 2.3), b.y + u[1] * 9], fov: 52, roll: -4 * Math.sin(clamp01((t - 1.4) / 5) * Math.PI) }
    const a = real(play, AUSTIN, pt)
    const k = real(play, AUSTIN, end)
    const side = orbit({ x: a.x + 0.6, y: a.y + 0.4 }, 192 - ramp(t, c.corner - 1, c.pick) * 8, 12.5 - ramp(t, c.corner, c.pick) * 3, 2.9, 1.25, 38)
    const hold: Cam = { ...orbit({ x: k.x - 0.4, y: k.y + 0.3 }, 184 - ramp(t, c.pick, c.dur) * 7, 8.8 - ramp(t, c.know - 0.6, c.dur) * 2.4, 2.7 - ramp(t, c.know, c.dur) * 1.0, 1.3, 38), sx: 0.17 * ramp(t, c.know - 0.6, c.know + 0.5) }
    let s = mixCam(qb, chase, ramp(t, 1.1, 2.4))
    s = mixCam(s, side, ramp(t, c.corner - 1.5, c.corner + 0.2))
    return mixCam(s, hold, ramp(t, c.pick - 0.4, c.pick + 0.6))
  }
  return (
    <Stage
      play={play}
      cam={cam}
      playT={playT}
      layers={() => NONE}
      focus={(t) => {
        const pt = playT(t)
        const b = ballAt(play, pt)
        const a = real(play, AUSTIN, pt)
        const k = ramp(t, c.corner - 1.2, c.corner)
        return [mix(b.x, a.x, k), mix(b.h, 1, k), mix(b.y, a.y, k)]
      }}
      track={(t) => ({ austin: [real(play, AUSTIN, playT(t)).x, 1, real(play, AUSTIN, playT(t)).y] })}
      shake={(t) => 0.35 * Math.exp(-Math.max(0, t - c.pick) * 6) * (t > c.pick ? 1 : 0)}
    />
  )
}
export function OpenTitles() {
  const c = cues.open
  const t = useT()
  return (
    <>
      <Shade css="linear-gradient(to top, rgba(3,8,17,.72), transparent 34%)" />
      <Shade css="radial-gradient(ellipse at 50% 55%, transparent 25%, rgba(3,8,17,.86))" o={ramp(t, c.know - 0.4, c.know + 0.6)} />
      <LowerThird at={0.5} out={c.pick - 0.4} tag="Week 17, 2023" title="Buffalo throws deep on New England" sub="Real NFL tracking data, slowed down" />
      <Loop mark="austin" at={c.corner - 0.1} out={c.know - 0.2} rx={96} ry={150} />
      <Tag mark="austin" at={c.corner + 0.35} out={c.pick - 0.2} text="Alex Austin" sub="Cornerback" color={GOLD} dy={-165} />
      <Flash at={c.pick} d={0.4} />
      <Slam size={210} style={{ left: 90, top: 110 }} out={c.great - 0.25} words={[[c.pick + 0.04, 'Picked', GOLD], [c.pick + 0.16, 'off', GOLD]]} />
      <Slam size={210} style={{ left: 90, top: 110 }} out={c.know - 0.35} words={[[c.great, 'Great'], [c.great + 0.18, 'play?']]} />
      <Slam size={184} style={{ left: 90, top: 110, width: 1000 }} words={[[c.know, 'How'], [c.know + 0.14, 'would'], [c.know + 0.26, 'you'], [c.know + 0.5, 'know?', CYAN]]} />
    </>
  )
}

/* ------------------------------------------------------ 2. meet the ghost */

/** One glowing dot per tracked position, appearing in order. */
function Dots({ play, id, from, to, at, step }: { play: PlayData; id: number; from: number; to: number; at: number; step: number }) {
  const refs = useRef<Array<THREE.Mesh | null>>([])
  const pts = useMemo(() => Array.from({ length: to - from + 1 }, (_, i) => sampleTrack(play.tracks[String(id)], from + i, play.meta.fps)!), [play, id, from, to])
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(GOLD).multiplyScalar(2.6), toneMapped: false, transparent: true, depthWrite: false }), [])
  useFrame(() => {
    refs.current.forEach((m, i) => m?.scale.setScalar(Math.max(0.0001, outBack(clock.T, at + i * step, 0.3, 3))))
    mat.opacity = 1 - ramp(clock.T, cues.ghost.ghost - 0.5, cues.ghost.ghost + 0.4)
  })
  return (
    <>
      {pts.map((p, i) => (
        <mesh key={i} ref={(m) => void (refs.current[i] = m)} position={[p.x, 0.07, p.y]} rotation-x={-Math.PI / 2} material={mat}>
          <circleGeometry args={[0.17, 24]} />
        </mesh>
      ))}
    </>
  )
}

/** Glowing line on the turf from a moving point to the ball's landing spot. */
function ToBall({ from, color, at }: { from: () => { x: number; y: number }; color: string; at: number }) {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.4), toneMapped: false, transparent: true, depthWrite: false }), [color])
  const land = useRef({ x: 95.85, y: 48.3 })
  useFrame(() => {
    const m = ref.current
    if (!m) return
    const a = from()
    const k = ramp(clock.T, at, at + 0.6)
    const dx = (land.current.x - a.x) * k
    const dy = (land.current.y - a.y) * k
    m.visible = k > 0.01
    m.position.set(a.x + dx / 2, 0.09, a.y + dy / 2)
    m.rotation.set(-Math.PI / 2, 0, -Math.atan2(dy, dx))
    m.scale.set(Math.hypot(dx, dy) || 0.001, 1, 1)
  })
  return (
    <mesh ref={ref} material={mat}>
      <planeGeometry args={[1, 0.14]} />
    </mesh>
  )
}

/** Only his ghost, so there is one thing to compare. */
const only = (play: PlayData, id: number): PlayData => {
  const pick = <V,>(r?: Record<string, V>) => (r?.[String(id)] ? { [String(id)]: r[String(id)] } : {})
  return { ...play, ghosts: pick(play.ghosts), ghost_sigma: pick(play.ghost_sigma), samples: [] } as PlayData
}

export function Ghost({ play: full }: { play: PlayData }) {
  const play = useMemo(() => only(full, AUSTIN), [full])
  const c = cues.ghost
  const thr = play.meta.throw_frame
  const end = play.num_frames - 1
  const playT = (t: number) => keys(t, [[0, thr - 16], [c.exact + 1.2, thr], [c.ghost, thr], [c.ghost + 1.2, thr + 2.5], [c.same, thr + 10], [c.two + 0.4, end], [99, end]])
  const cam = (t: number): Cam => {
    const a = real(play, AUSTIN, playT(t))
    const g = ghostAt(play, AUSTIN, playT(t))
    const k = ramp(t, c.ghost, c.same)
    const mid = { x: mix(a.x, (a.x + g.x) / 2, k), y: mix(a.y, (a.y + g.y) / 2, k) }
    // A full swing around him while the play is frozen, then run alongside the race.
    const spin = 150 + 95 * ramp(t, 0, c.exact + 1) + 150 * ramp(t, c.exact, c.ghost + 1.4)
    const close = orbit(mid, spin, mix(12, 8.2, ramp(t, 0, c.exact)) + 2.6 * k, 3.3, 1.15, 38)
    const over: Cam = { ...orbit({ x: 96.6, y: 47.4 }, 395 + (t - c.two) * 5, 10.5, 7.6, 0.5, 34), sx: 0.06 }
    return mixCam(close, over, ramp(t, c.two - 1.5, c.two + 0.3))
  }
  const T = () => playT(clock.T)
  return (
    <Stage
      play={play}
      cam={cam}
      playT={playT}
      layers={(t) => ({ ghosts: t > c.ghost, ribbons: t > c.ghost, realRibbons: false, cloud: false })}
      focus={(t) => [real(play, AUSTIN, playT(t)).x, 1, real(play, AUSTIN, playT(t)).y]}
      track={(t) => {
        const a = real(play, AUSTIN, playT(t))
        const g = ghostAt(play, AUSTIN, playT(t))
        const h = t > c.two - 0.6 ? 2.1 : 2.15
        return { austin: [a.x, h, a.y], ghost: [g.x, h, g.y] }
      }}
    >
      <Dots play={play} id={AUSTIN} from={thr - 24} to={thr} at={c.ten} step={0.1} />
      <ToBall from={() => real(play, AUSTIN, T())} color={GOLD} at={c.two - 0.1} />
      <ToBall from={() => ghostAt(play, AUSTIN, T())} color={CYAN} at={c.two + 0.25} />
    </Stage>
  )
}
export function GhostTitles() {
  const c = cues.ghost
  const t = useT()
  return (
    <>
      <Shade css="linear-gradient(100deg, rgba(3,8,17,.82), transparent 46%)" o={1 - ramp(t, c.ghost - 0.3, c.ghost + 0.4)} />
      <Slam size={300} color={GOLD} style={{ left: 90, top: 90 }} out={c.ghost - 0.7} words={[[c.ten, '10×']]} />
      <Slam size={104} style={{ left: 96, top: 360 }} out={c.ghost - 0.7} words={[[c.ten + 0.15, 'every'], [c.ten + 0.28, 'second']]} />
      <Flash at={c.ghost + 0.05} d={0.5} color={CYAN} />
      <Slam size={190} color={CYAN} style={{ left: 90, top: 90, width: 900 }} out={c.same - 0.3} words={[[c.ghost + 0.1, 'Meet'], [c.ghost + 0.24, 'his'], [c.ghost + 0.4, 'ghost']]} />
      <Tag mark="austin" at={c.blue - 0.5} out={c.dur} text={t > c.two ? '1.7 yards' : 'Alex Austin'} sub={t > c.two ? 'from the ball' : 'what he did'} color={GOLD} dy={-6} avoid="ghost" gap={430} />
      <Tag mark="ghost" at={c.blue} out={c.dur} text={t > c.two ? '3.8 yards' : 'His ghost'} sub={t > c.two ? 'from the ball' : 'the average defender'} color={CYAN} dy={-6} avoid="austin" gap={430} />
      <Slam size={210} style={{ left: 90, top: 90 }} words={[[c.two + 0.9, '2 yards', GOLD], [c.two + 1.15, 'closer']]} />
    </>
  )
}

/* ------------------------------------------------ 3. move him, run it again */

export interface LabData {
  play: PlayData
  after: PlayData
  p0: number
  p1: number
  to: { x: number; y: number }
}

export function WhatIf({ lab }: { lab: LabData }) {
  const c = cues.whatif
  const t0 = useT()
  const { play } = lab
  const thr = play.meta.throw_frame
  const end = play.num_frames - 1
  const from = real(play, ROZEBOOM, thr)
  const again = t0 >= c.again
  const run = (t: number, a: number) => keys(t, [[a, thr], [a + 2.6, end], [a + 3.4, end]])
  const playT = (t: number) => {
    if (t < c.again) return keys(t, [[0, thr - 17], [c.stop, thr], [99, thr]])
    const loop = 3.7
    const k = (t - c.again) % loop
    return run(k, 0.15)
  }
  const slide = (t: number) => ramp(t, c.move, c.move + 1.5)
  const lbAt = (t: number) => (t < thr ? real(play, ROZEBOOM, t) : from)
  const pos = (t: number) => ({ x: mix(from.x, lab.to.x, slide(t)), y: mix(from.y, lab.to.y, slide(t)) })
  const cam = (t: number): Cam => {
    const land = play.meta.ball_land
    const wide = orbit({ x: 60, y: 30 }, 62 + t * 3, 38 - t * 2, 15, 0.5, 34)
    const near = orbit({ x: 60.2, y: 31.6 }, 34 + (t - c.lb) * 3.4, 9.5, 4.6, 1.55, 36)
    const res: Cam = { ...orbit({ x: land.x + 1.2, y: land.y - 1.8 }, 62 + (t - c.again) * 2.6, 12.5, 6, 0.4, 36), sx: 0.2 }
    return mixCam(mixCam(wide, near, ramp(t, c.stop + 0.4, c.lb + 0.2)), res, ramp(t, c.again - 0.7, c.again + 0.9))
  }
  return (
    <Stage
      sceneKey={again ? 'after' : 'before'}
      play={again ? lab.after : play}
      cam={cam}
      playT={playT}
      realT={(t) => (again ? thr : playT(t))}
      layers={(t) => ({ ghosts: t >= c.again, ribbons: t >= c.again, realRibbons: false, cloud: t >= c.again })}
      override={(id, t) => (id === ROZEBOOM && t > c.stop + 0.2 ? { ...pos(t), o: from.o } : undefined)}
      highlight={t0 > c.lb - 0.5 ? ROZEBOOM : null}
      focus={(t) => [pos(t).x, 1, pos(t).y]}
      track={(t) => {
        const p = t > c.stop ? pos(t) : lbAt(playT(t))
        return { lb: [p.x, 1.05, p.y], lbTop: [p.x, 2.2, p.y], a: [from.x, 0.05, from.y], b: [pos(t).x, 0.05, pos(t).y] }
      }}
    >
      <mesh position={[from.x, 0.06, from.y]} rotation-x={-Math.PI / 2} visible={t0 > c.move}>
        <ringGeometry args={[0.5, 0.66, 40]} />
        <meshBasicMaterial color={GOLD} transparent opacity={0.8} depthWrite={false} />
      </mesh>
    </Stage>
  )
}
export function WhatIfTitles({ lab }: { lab: LabData }) {
  const c = cues.whatif
  const t = useT()
  const m = marks.lb ?? { x: 960, y: 540, on: false }
  const a = marks.a
  const b = marks.b
  const drag = t > c.lb - 1 && t < c.again - 0.1
  const near = ramp(t, c.lb - 1, c.lb)
  const val = mix(lab.p0, lab.p1, ramp(t, c.twelve - 0.9, c.twelve + 0.1))
  const good = t > c.twelve
  const panel = outExpo(t, c.sixty - 0.5, 0.7)
  return (
    <>
      <Flash at={c.stop} d={0.3} color={INK} />
      <Slam size={190} style={{ left: 90, top: 90 }} out={c.lb - 1.1} words={[[c.stop, 'Freeze', CYAN], [c.stop + 0.16, 'it']]} />
      <Slam size={150} style={{ left: 90, top: 90 }} out={c.again - 0.5} words={[[c.move - 0.1, 'Move', GOLD], [c.move + 0.06, 'the'], [c.move + 0.2, 'linebacker']]} />
      <Slam size={150} style={{ left: 90, top: 90 }} out={c.sixty - 0.6} words={[[c.again, 'Run', CYAN], [c.again + 0.14, 'it'], [c.again + 0.3, 'again']]} />
      <Tag mark="lbTop" at={c.lb - 0.4} out={c.again - 0.4} text="Christian Rozeboom" sub="Linebacker, Rams" color={GOLD} dy={-10} />
      {drag && a && b && t > c.move + 0.1 && (
        <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 1 - ramp(t, c.again - 0.5, c.again - 0.1), filter: `drop-shadow(0 0 10px ${GOLD})` }}>
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={GOLD} strokeWidth={8} strokeLinecap="round" />
          <text x={(a.x + b.x) / 2} y={Math.max(a.y, b.y) + 200} fill={INK} stroke="rgba(3,8,17,.85)" strokeWidth={14} paintOrder="stroke" fontFamily={DISPLAY} fontWeight={850} fontSize={110} textAnchor="middle" opacity={ramp(t, c.move + 0.8, c.move + 1.3)}>
            2 YARDS
          </text>
        </svg>
      )}
      {drag && (
        <Cursor
          path={[
            [c.lb - 1, mix(1500, m.x + 6, near), mix(980, m.y + 10, near)],
            [99, mix(1500, m.x + 6, near), mix(980, m.y + 10, near)],
          ]}
          clicks={[c.lb + 0.1, c.move - 0.1]}
        />
      )}
      {panel > 0 && (
        <div style={{ position: 'absolute', left: 90, top: 210, transform: `translateX(${(panel - 1) * 300}px)`, opacity: panel }}>
          <div style={{ fontSize: 44, fontWeight: 700, textShadow: '0 3px 24px #000' }}>Chance it’s caught</div>
          <div style={{ fontFamily: DISPLAY, fontWeight: 850, fontSize: 420, lineHeight: 0.86, color: good ? '#5be3a0' : INK, textShadow: `0 10px 60px rgba(0,0,0,.8), 0 0 ${good ? 90 : 20}px ${good ? '#5be3a088' : '#fff3'}`, transform: `scale(${1 + 0.12 * (outBack(t, c.twelve, 0.4) - ramp(t, c.twelve, c.twelve + 0.6))})`, transformOrigin: '0 60%' }}>
            {Math.round(val * 100)}
            <span style={{ fontSize: 220 }}>%</span>
          </div>
          <div style={{ width: 640, height: 20, borderRadius: 20, background: 'rgba(255,255,255,.16)', marginTop: 26, overflow: 'hidden' }}>
            <div style={{ width: `${val * 100}%`, height: '100%', background: good ? '#5be3a0' : INK }} />
          </div>
          <div style={{ fontSize: 36, marginTop: 20, opacity: ramp(t, c.twelve + 0.2, c.twelve + 0.6), textShadow: '0 3px 24px #000' }}>
            It was <b>{Math.round(lab.p0 * 100)}%</b> before he moved
          </div>
        </div>
      )}
    </>
  )
}

/* ---------------------------------------------------------- 4. how it works */

/** Every showcase play's movement at once, drawn as light on the field. */
function AllPaths({ plays }: { plays: PlayData[] }) {
  const { geo, mat } = useMemo(() => {
    const pos: number[] = []
    const col: number[] = []
    const at: number[] = []
    const o = new THREE.Color('#ff8a4c')
    const d = new THREE.Color(CYAN)
    plays.forEach((p, pi) => {
      const shift = 60 - p.meta.los_x
      for (const pl of p.players) {
        const tr = p.tracks[String(pl.nfl_id)]
        const c = pl.side === 'O' ? o : d
        for (let i = 1; i < tr.length; i++) {
          const a = tr[i - 1]
          const b = tr[i]
          if (!a || !b) continue
          pos.push(a[0] + shift, 0, a[1], b[0] + shift, 0, b[1])
          for (let k = 0; k < 2; k++) {
            col.push(c.r, c.g, c.b)
            at.push((pi / plays.length) * 2.4 + i * 0.022)
          }
        }
      }
    })
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3))
    geo.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 1))
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uO: { value: 1 } },
      vertexShader: `attribute vec3 aCol; attribute float aAt; varying vec3 vC; varying float vA; uniform float uT; void main(){ vC=aCol; vA=uT-aAt; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec3 vC; varying float vA; uniform float uO; void main(){ if(vA<0.) discard; gl_FragColor=vec4(vC*(.75+2.6*exp(-vA*2.5)), .32*uO); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    return { geo, mat }
  }, [plays])
  useFrame(() => {
    mat.uniforms.uT.value = clock.T - 0.4
    mat.uniforms.uO.value = 1 - ramp(clock.T, cues.how.together - 0.5, cues.how.together + 0.5)
  })
  return <lineSegments geometry={geo} material={mat} position-y={0.12} frustumCulled={false} />
}

/** Light travelling between every pair of players: the model reads them together. */
function Links({ play, frame }: { play: PlayData; frame: number }) {
  const { geo, mat } = useMemo(() => {
    const pts = play.players.map((p) => sampleTrack(play.tracks[String(p.nfl_id)], frame, play.meta.fps)!).filter(Boolean)
    const pos: number[] = []
    const u: number[] = []
    const s: number[] = []
    const side: number[] = []
    pts.forEach((a, i) =>
      pts.forEach((b, j) => {
        if (j <= i) return
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        const N = 20
        const nx = (-(b.y - a.y) / d) * 0.07
        const ny = ((b.x - a.x) / d) * 0.07
        for (let k = 0; k < N; k++) {
          const P = (q: number, w: number) => {
            const f = q / N
            pos.push(a.x + (b.x - a.x) * f + nx * w, 1 + Math.sin(f * Math.PI) * d * 0.16, a.y + (b.y - a.y) * f + ny * w)
            u.push(f)
            s.push((i * 7 + j * 13) % 10)
            side.push(d)
          }
          P(k, -1), P(k + 1, -1), P(k, 1), P(k, 1), P(k + 1, -1), P(k + 1, 1)
        }
      }),
    )
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('aU', new THREE.Float32BufferAttribute(u, 1))
    geo.setAttribute('aS', new THREE.Float32BufferAttribute(s, 1))
    geo.setAttribute('aD', new THREE.Float32BufferAttribute(side, 1))
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uO: { value: 0 } },
      vertexShader: `attribute float aU,aS,aD; varying float vU,vS,vD; void main(){ vU=aU; vS=aS; vD=aD; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying float vU,vS,vD; uniform float uT,uO; void main(){ float p=fract(uT*.55+vS*.1); float d=abs(vU-p); d=min(d,1.-d); float g=exp(-d*d*260.); float near=exp(-vD/22.); vec3 c=mix(vec3(.25,.75,1.),vec3(1.,.86,.35),g); gl_FragColor=vec4(c*(.7+3.2*g), (.10+.34*near+.8*g*near)*uO); }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    return { geo, mat }
  }, [play, frame])
  useFrame(() => {
    const c = cues.how
    mat.uniforms.uT.value = clock.T
    mat.uniforms.uO.value = ramp(clock.T, c.together - 0.2, c.together + 0.9) * (1 - ramp(clock.T, c.ways - 0.5, c.ways + 0.3))
  })
  return <mesh geometry={geo} material={mat} frustumCulled={false} />
}

/** Each sampled future of each modelled player, fanning out from the throw. */
function Futures({ play, prog }: { play: PlayData; prog: () => number }) {
  const { geo, mat } = useMemo(() => {
    const pos: number[] = []
    const u: number[] = []
    const h: number[] = []
    const e: number[] = []
    ;(play.samples ?? []).forEach((s, si) => {
      for (const path of Object.values(s)) {
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1]
          const b = path[i]
          const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
          const nx = (-(b[1] - a[1]) / d) * 0.075
          const ny = ((b[0] - a[0]) / d) * 0.075
          const P = (q: typeof a, w: number, f: number) => {
            pos.push(q[0] + nx * w, 0.14 + si * 0.004, q[1] + ny * w)
            u.push(f / (path.length - 1))
            h.push(si / 16)
            e.push(w)
          }
          P(a, -1, i - 1), P(b, -1, i), P(a, 1, i - 1), P(a, 1, i - 1), P(b, -1, i), P(b, 1, i)
        }
      }
    })
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('aU', new THREE.Float32BufferAttribute(u, 1))
    geo.setAttribute('aH', new THREE.Float32BufferAttribute(h, 1))
    const mat = new THREE.ShaderMaterial({
      uniforms: { uP: { value: 0 } },
      vertexShader: `attribute float aU,aH; varying float vU,vH; void main(){ vU=aU; vH=aH; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying float vU,vH; uniform float uP; void main(){ if(vU>uP) discard; vec3 c=mix(vec3(.2,.75,1.),vec3(.75,.55,1.),vH); float head=exp(-(uP-vU)*18.); gl_FragColor=vec4(c*(1.1+3.*head), .42+.5*head); }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    return { geo, mat }
  }, [play])
  useFrame(() => {
    mat.uniforms.uP.value = prog()
  })
  return <mesh geometry={geo} material={mat} frustumCulled={false} />
}

export function How({ play, all }: { play: PlayData; all: PlayData[] }) {
  const c = cues.how
  const thr = play.meta.throw_frame
  const end = play.num_frames - 1
  const playT = (t: number) => keys(t, [[0, thr - 1], [c.ways, thr], [c.odds + 0.6, end], [99, end]])
  const cam = (t: number): Cam => {
    const top = orbit({ x: 66, y: 26.7 }, 100 + t * 3.2, 34, 50 - t * 1.6, 0, 40)
    const mid = orbit({ x: 70, y: 32 }, 62 + (t - c.together) * 5.5, 30, 14, 0.5, 38)
    const fan = orbit({ x: 88, y: 41 }, 128 + (t - c.ways) * 4.2, 27, 14, 0, 38)
    return mixCam(mixCam(top, mid, ramp(t, c.together - 1.2, c.together + 1.2)), fan, ramp(t, c.ways - 1, c.ways + 1.2))
  }
  return (
    <Stage play={play} cam={cam} playT={playT} dof={false} layers={(t) => ({ ghosts: false, ribbons: false, cloud: t > c.odds - 0.3 })} hidden={() => null}>
      <AllPaths plays={all} />
      <Links play={play} frame={thr} />
      <Futures play={play} prog={() => ramp(clock.T, c.ways, c.odds + 0.6) * 1.05} />
    </Stage>
  )
}
export function HowTitles() {
  const c = cues.how
  const t = useT()
  const n = Math.round(10862 * outExpo(t, c.eleven - 1.4, 2.2))
  return (
    <>
      <Shade css="linear-gradient(to top, rgba(3,8,17,.78), transparent 42%)" />
      <div style={{ opacity: ramp(t, c.eleven - 1.5, c.eleven - 1.1) * (1 - ramp(t, c.together - 0.5, c.together - 0.2)) }}>
        <div style={{ position: 'absolute', left: 90, bottom: 190, fontFamily: DISPLAY, fontWeight: 850, fontSize: 300, lineHeight: 0.8, color: GOLD, textShadow: '0 8px 60px #000' }}>{n.toLocaleString('en-US')}</div>
        <div style={{ position: 'absolute', left: 98, bottom: 82, fontSize: 48, fontWeight: 700, textShadow: '0 3px 20px #000' }}>real passes to learn from</div>
      </div>
      <Slam size={170} style={{ left: 90, bottom: 80 }} out={c.ways - 0.5} words={[[c.together, 'Everyone', CYAN], [c.together + 0.25, 'at'], [c.together + 0.36, 'once']]} />
      <Slam size={170} style={{ left: 90, bottom: 80 }} out={c.browser - 0.5} words={[[c.ways, 'One'], [c.ways + 0.16, 'throw,'], [c.ways + 0.7, 'many', CYAN], [c.ways + 0.86, 'endings', CYAN]]} />
      <Slam size={170} style={{ left: 90, bottom: 80 }} words={[[c.browser, 'Runs'], [c.browser + 0.14, 'in'], [c.browser + 0.24, 'your'], [c.browser + 0.4, 'browser', GOLD]]} />
    </>
  )
}

/* ---------------------------------------------------------------- 5. close */

export function Close({ play }: { play: PlayData }) {
  const c = cues.close
  const thr = play.meta.throw_frame
  const end = play.num_frames - 1
  const playT = (t: number) => keys(t, [[0, thr - 4], [c.name - 0.6, end], [99, end]])
  const cam = (t: number): Cam => {
    const a = real(play, AUSTIN, playT(t))
    const run = orbit({ x: a.x - 0.5, y: a.y }, 200 + t * 9, 12, 3.4, 1.2, 38)
    const up = orbit({ x: 60, y: 26.67 }, 232 + t * 3.4, 62, 30, 6, 46)
    return mixCam(run, up, ramp(t, c.name - 1.8, c.name + 1.6))
  }
  return <Stage play={play} cam={cam} playT={playT} dof={false} layers={(t) => ({ ghosts: true, ribbons: true, cloud: t < c.name - 1 })} />
}
export function CloseTitles() {
  const c = cues.close
  const t = useT()
  const k = outExpo(t, c.name, 0.55)
  return (
    <>
      <Shade css="radial-gradient(ellipse at 50% 50%, rgba(3,8,17,.3), rgba(3,8,17,.72))" o={ramp(t, c.name - 0.8, c.name + 0.4)} />
      <Flash at={c.name} d={0.4} color={CYAN} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 268, textAlign: 'center', fontFamily: DISPLAY, fontWeight: 900, fontSize: 340, lineHeight: 0.9, textTransform: 'uppercase', opacity: k, transform: `scale(${1.35 - 0.35 * k + Math.max(0, t - c.name) * 0.006})`, filter: `blur(${(1 - k) * 14}px)` }}>
        <span style={{ color: CYAN, textShadow: `0 0 90px ${CYAN}aa, 0 12px 60px #000` }}>Ghost</span> <span style={{ color: GOLD, textShadow: `0 0 90px ${GOLD}88, 0 12px 60px #000` }}>Snap</span>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 622, textAlign: 'center', opacity: ramp(t, c.live - 0.2, c.live + 0.3), transform: `translateY(${(1 - outExpo(t, c.live - 0.2, 0.6)) * 40}px)` }}>
        <span style={{ display: 'inline-block', background: INK, color: '#0a0f18', borderRadius: 99, padding: '18px 54px 22px', fontSize: 58, fontWeight: 700, boxShadow: '0 20px 70px rgba(0,0,0,.6)' }}>ghost-snap-nine.vercel.app</span>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 52, textAlign: 'center', fontSize: 23, color: '#b9c2cf', opacity: ramp(t, c.live + 0.5, c.live + 1) }}>Data: NFL Big Data Bowl 2026 (CC BY-NC 4.0), non-commercial use. Player models by Quaternius (CC0). Not affiliated with the NFL.</div>
      <Shade css="#000" o={ramp(t, c.dur - 0.9, c.dur - 0.1)} />
    </>
  )
}
