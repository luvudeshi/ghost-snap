import { useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { PlayData } from '../data/types'
import { damp } from '../lib/field'
import { samplePath, sampleTrack } from '../lib/interp'
import { PlayScene } from '../scene/PlayScene'
import { SceneCanvas } from '../scene/SceneCanvas'
import { tele } from './teleState'

/** Playback speed of the hero loop (fraction of real time) and the pauses around it. */
const SPEED = 0.6
const LEAD_IN = 14 // frames before the throw
const HOLD_S = 2.6 // seconds held on the catch before looping

const noCinematic = () => false
const LAYERS = { ghosts: true, ribbons: true, realRibbons: false, cloud: false }
const getLayers = () => LAYERS

/**
 * The landing page's live stage: the featured play loops in the night stadium in
 * slow motion while a low orbiting camera circles the catch point. Every frame it
 * projects the focus defender and his ghost to screen space for the telestrator.
 */
export function HeroStage({ play, focusId, paused = false }: { play: PlayData | null; focusId: number | null; paused?: boolean }) {
  const clock = useRef({ t: 0, hold: 0 })
  const getT = useMemo(() => () => clock.current.t, [])
  return (
    <SceneCanvas getCinematic={noCinematic} paused={paused}>
      {play && (
        <>
          <HeroDirector play={play} focusId={focusId} clock={clock.current} />
          <PlayScene play={play} getT={getT} getLayers={getLayers} />
        </>
      )}
      {!play && <IdleOrbit />}
    </SceneCanvas>
  )
}

const tmp = new THREE.Vector3()
function toScreen(x: number, y: number, h: number, camera: THREE.Camera, w: number, hgt: number): [number, number, boolean] {
  tmp.set(x, h, y).project(camera)
  return [((tmp.x + 1) / 2) * w, ((1 - tmp.y) / 2) * hgt, tmp.z < 1]
}

function HeroDirector({ play, focusId, clock }: { play: PlayData; focusId: number | null; clock: { t: number; hold: number } }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const size = useThree((s) => s.size)
  const look = useRef(new THREE.Vector3())
  const pos = useRef(new THREE.Vector3())
  const ready = useRef(false)
  const aim = useRef({ side: 0, lift: 0 })
  const anc = useRef({ x: 0, y: 0, ready: false })
  const { throw_frame, fps, ball_land } = play.meta
  const start = Math.max(0, throw_frame - LEAD_IN)
  const end = play.num_frames - 1


  if (clock.t < start) clock.t = start

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    // Clock: slow-motion play, hold on the catch, loop.
    if (clock.t < end) clock.t = Math.min(end, clock.t + dt * fps * SPEED)
    else if ((clock.hold += dt) > HOLD_S) {
      clock.t = start
      clock.hold = 0
    }
    const t = clock.t
    const span = Math.max(end - start, 1)
    const u = (t - start) / span + clock.hold / (HOLD_S * 6)

    // The camera follows the featured defender (smoothed), so he, his ghost and
    // the telestrator loop stay in frame from the snap to the catch.
    const fs = focusId !== null ? sampleTrack(play.tracks[String(focusId)], t, fps) : null
    const ax = fs ? fs.x : ball_land.x
    const ay = fs ? fs.y : ball_land.y
    if (!anc.current.ready || clock.t === start) anc.current = { x: ax, y: ay, ready: true }
    const ka = damp(1.6, dt)
    anc.current.x += (ax - anc.current.x) * ka
    anc.current.y += (ay - anc.current.y) * ka
    const stage = anc.current
    // Camera: low broadcast-style angle from behind the defense, orbiting slowly.
    const aspect = size.width / Math.max(size.height, 1)
    const wide = aspect > 1.0
    const dist = aspect < 1 ? 60 : 38
    const ang = THREE.MathUtils.degToRad(200 + 36 * u)
    const cx = stage.x + Math.cos(ang) * dist * 0.8
    const cz = stage.y + Math.sin(ang) * dist
    const cy = 12 - 3 * u
    // Steer the look target so the catch point lands where the layout wants it:
    // right of the headline on wide screens, upper middle on narrow ones.
    const fx = stage.x - cx
    const fz = stage.y - cz
    const fl = Math.hypot(fx, fz) || 1
    const rx = -fz / fl // camera-right on the ground plane
    const rz = fx / fl
    const tx = stage.x - rx * aim.current.side
    const tz = stage.y - rz * aim.current.side
    const ty = 1 + aim.current.lift
    if (!ready.current) {
      pos.current.set(cx, cy, cz)
      look.current.set(tx, ty, tz)
      ready.current = true
    }
    const k = damp(2.5, dt)
    pos.current.lerp(tmp.set(cx, cy, cz), k)
    look.current.lerp(tmp.set(tx, ty, tz), k)
    camera.position.copy(pos.current)
    camera.lookAt(look.current)
    if (Math.abs(camera.fov - 30) > 0.01) {
      camera.fov = 30
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
    tmp.set(stage.x, 0.9, stage.y).project(camera)
    const wantX = wide ? Math.min(0.36, 0.22 + (aspect - 1) * 0.3) : 0
    const wantY = wide ? -0.02 : 0.28
    const g = Math.min(1, dt * 1.5)
    aim.current.side = THREE.MathUtils.clamp(aim.current.side + (wantX - tmp.x) * dist * 0.35 * g, -30, 30)
    aim.current.lift = THREE.MathUtils.clamp(aim.current.lift - (wantY - tmp.y) * dist * 0.25 * g, -12, 12)

    // Telestrator: real defender vs his ghost, from the throw on.
    const ghost = focusId !== null ? play.ghosts?.[String(focusId)] : undefined
    const real = focusId !== null ? sampleTrack(play.tracks[String(focusId)], t, fps) : null
    if (!ghost || !real || t < throw_frame) {
      tele.visible = false
      tele.drawn = 0
      return
    }
    const gp = samplePath(ghost, t - throw_frame)
    const a = toScreen(real.x, real.y, 0.9, camera, size.width, size.height)
    const b = toScreen(gp[0], gp[1], 0.9, camera, size.width, size.height)
    const c = toScreen(ball_land.x, ball_land.y, 0.05, camera, size.width, size.height)
    tele.visible = a[2] && b[2]
    tele.ax = a[0]
    tele.ay = a[1]
    tele.bx = b[0]
    tele.by = b[1]
    tele.cx = c[0]
    tele.cy = c[1]
    tele.gap = Math.hypot(real.x - gp[0], real.y - gp[1])
    tele.toBall = Math.hypot(real.x - ball_land.x, real.y - ball_land.y)
    tele.ghostToBall = Math.hypot(gp[0] - ball_land.x, gp[1] - ball_land.y)
    tele.landed = t >= end - 0.01
    tele.drawn = Math.min(1, tele.drawn + dt / 0.9)
  })
  return null
}

/** While the play loads: a slow fly-over of the empty stadium. */
function IdleOrbit() {
  const camera = useThree((s) => s.camera)
  useFrame(({ clock }) => {
    const a = 3.6 + clock.elapsedTime * 0.04
    camera.position.set(60 + Math.cos(a) * 60, 14, 26.67 + Math.sin(a) * 60)
    camera.lookAt(60, 0, 26.67)
  })
  return null
}
