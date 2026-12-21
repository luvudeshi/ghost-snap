import { useFrame, useThree } from '@react-three/fiber'
import gsap from 'gsap'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { PlayData } from '../data/types'
import { ballAt } from '../lib/ballState'
import { type CameraMode, type Pose, blendPose, cameraPose } from '../lib/cameraMath'
import { damp } from '../lib/field'
import { sampleTrack } from '../lib/interp'
import { usePlayback } from '../state/store'
import { focusPoint } from './shared'

/**
 * Drives the camera for the four broadcast-style views. Each view computes a
 * desired pose every frame (they track the ball); switching views runs a GSAP
 * flight that blends from the old pose to the live target with an arc lift.
 */
export function CameraRig({ play, getT }: { play: PlayData; getT: () => number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const size = useThree((s) => s.size)
  const mode = usePlayback((s) => s.camera)
  const cur = useRef<Pose | null>(null)
  const flight = useRef<{ from: Pose; p: number; lift: number; tween: gsap.core.Tween } | null>(null)
  const prevMode = useRef<CameraMode>(mode)
  const centroid = useRef({ x: 60, y: 26.67 })

  const desired = (): Pose => {
    const t = getT()
    const ball = ballAt(play, t)
    let sx = 0
    let sy = 0
    let n = 0
    for (const p of play.players) {
      const s = sampleTrack(play.tracks[String(p.nfl_id)], t, play.meta.fps)
      if (!s) continue
      sx += s.x
      sy += s.y
      n++
    }
    if (n) centroid.current = { x: sx / n, y: sy / n }
    const st = usePlayback.getState()
    let pov = null
    if (st.camera === 'pov' && st.povId !== null) {
      const tr = play.tracks[String(st.povId)]
      const s = tr ? sampleTrack(tr, t, play.meta.fps) : null
      if (s) pov = { x: s.x, y: s.y, o: s.o }
    }
    focusPoint.set(ball.x, ball.h, ball.y)
    return cameraPose(st.camera, { ball, centroid: centroid.current, pov, aspect: size.width / Math.max(size.height, 1) })
  }

  // Fly to a new view whenever the mode (or the play) changes.
  useEffect(() => {
    if (!cur.current) return
    const from: Pose = { pos: [...cur.current.pos], target: [...cur.current.target], fov: cur.current.fov }
    const pov = mode === 'pov' || prevMode.current === 'pov'
    prevMode.current = mode
    const f = { from, p: 0, lift: pov ? 3 : 14 } as { from: Pose; p: number; lift: number; tween: gsap.core.Tween }
    // The GSAP tween supplies the easing; it is stepped from the render loop so
    // flights stay in sync with rendered frames (and with throttled tabs).
    f.tween = gsap.to(f, {
      p: 1,
      duration: pov ? 1.4 : 1.8,
      ease: 'power2.inOut',
      paused: true,
      onComplete: () => {
        if (flight.current === f) flight.current = null
        usePlayback.getState().setFlying(false)
      },
    })
    flight.current = f
    usePlayback.getState().setFlying(true)
    return () => {
      f.tween.kill()
    }
  }, [mode, play])

  const target = useRef(new THREE.Vector3())

  useFrame((_, dt) => {
    const want = desired()
    if (!cur.current) cur.current = want
    const c = cur.current
    if (flight.current) {
      const tw = flight.current.tween
      tw.time(Math.min(tw.duration(), tw.time() + Math.min(dt, 0.05)))
    }
    if (flight.current) {
      const b = blendPose(flight.current.from, want, flight.current.p, flight.current.lift)
      c.pos = b.pos
      c.target = b.target
      c.fov = b.fov
    } else {
      const k = damp(usePlayback.getState().camera === 'pov' ? 10 : 3.2, Math.min(dt, 0.1))
      for (let i = 0; i < 3; i++) {
        c.pos[i] += (want.pos[i] - c.pos[i]) * k
        c.target[i] += (want.target[i] - c.target[i]) * k
      }
      c.fov += (want.fov - c.fov) * k
    }
    camera.position.set(c.pos[0], c.pos[1], c.pos[2])
    target.current.set(c.target[0], c.target[1], c.target[2])
    camera.lookAt(target.current)
    if (Math.abs(camera.fov - c.fov) > 1e-3) {
      camera.fov = c.fov
      camera.updateProjectionMatrix()
    }
  })

  return null
}
