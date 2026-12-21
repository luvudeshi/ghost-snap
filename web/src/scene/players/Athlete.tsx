import { useFrame } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { PlayData, PlayerInfo, XY } from '../../data/types'
import { clamp, damp, headingToYaw } from '../../lib/field'
import { lerpAngleDeg, pathKinematics, samplePath, sampleTrack } from '../../lib/interp'
import { GAITS, type Gait, cadence, gaitWeights } from '../../lib/locomotion'
import { type AthletePart, useAthleteAsset } from './athleteAsset'
import { makeHoloMaterial } from './holoMaterial'
import { GHOST_COLOR, makeKitMaterials, untrackedMaterial } from './teamStyle'

export interface PoseOverride {
  x: number
  y: number
  o: number
}

export interface AthleteProps {
  play: PlayData
  player: PlayerInfo
  variant: 'real' | 'ghost'
  getT: () => number
  /** Ghost path (required for the ghost variant). */
  ghost?: XY[]
  /** 1-sigma uncertainty per ghost frame (yards). */
  sigma?: number[]
  getVisible?: () => boolean
  getOverride?: () => PoseOverride | undefined
  highlight?: 'selected' | 'hover' | null
  onSelect?: (id: number, e: ThreeEvent<MouseEvent>) => void
  onHover?: (id: number | null) => void
}

const _q = new THREE.Quaternion()

/** True when two skeletons drive the same bones with the same bind inverses. */
function sharesRig(a: THREE.Skeleton, b: THREE.Skeleton): boolean {
  if (a === b) return true
  if (a.bones.length !== b.bones.length) return false
  return a.bones.every((bone, i) => bone === b.bones[i] && a.boneInverses[i].equals(b.boneInverses[i]))
}
const _up = new THREE.Vector3(0, 1, 0)

export function Athlete(props: AthleteProps) {
  const { play, player, variant, ghost, sigma, highlight, onSelect, onHover } = props
  const asset = useAthleteAsset()
  const root = useRef<THREE.Group>(null)
  const ringRef = useRef<THREE.Group>(null)
  const sigmaRef = useRef<THREE.Group>(null)
  const propsRef = useRef(props)
  propsRef.current = props

  const { model, mixer, actions, durations, materials, meshes } = useMemo(() => {
    const model = cloneSkinned(asset.scene)
    const mixer = new THREE.AnimationMixer(model)
    const actions = {} as Record<Gait, THREE.AnimationAction>
    const durations = {} as Record<Gait, number>
    for (const g of GAITS) {
      const a = mixer.clipAction(asset.clips[g])
      a.setEffectiveWeight(g === 'idle' ? 1 : 0)
      a.timeScale = 0 // time is driven manually (phase-synced blending)
      actions[g] = a
      durations[g] = asset.clips[g].duration
    }
    const materials: Record<AthletePart, THREE.Material> =
      variant === 'ghost'
        ? (() => {
            const h = makeHoloMaterial(GHOST_COLOR)
            return { main: h, joints: h, helmet: h, pads: h, ghost: h }
          })()
        : (() => {
            // "ghost" never occurs on a real athlete (those meshes are dropped below);
            // map it to the jersey so the record is complete without sharing (and
            // later disposing) the module-level untracked material.
            const kit = makeKitMaterials(player.side)
            return { ...kit, ghost: kit.main }
          })()
    const meshes: Array<{ mesh: THREE.Mesh; part: AthletePart }> = []
    const drop: THREE.Object3D[] = []
    let skeleton: THREE.Skeleton | null = null
    model.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      // The asset carries merged meshes for both variants; keep only ours.
      if (m.userData.variant && m.userData.variant !== variant) {
        drop.push(m)
        return
      }
      const part = (m.userData.part as AthletePart) ?? 'main'
      m.material = materials[part]
      m.castShadow = variant === 'real'
      m.receiveShadow = false
      m.frustumCulled = false
      // One skeleton per athlete: bone matrices are computed and uploaded once per frame.
      const sk = m as THREE.SkinnedMesh
      if (sk.isSkinnedMesh) {
        if (!skeleton) skeleton = sk.skeleton
        else if (sharesRig(sk.skeleton, skeleton)) sk.skeleton = skeleton
      }
      meshes.push({ mesh: m, part })
    })
    for (const o of drop) o.removeFromParent()
    return { model, mixer, actions, durations, materials, meshes }
  }, [asset, variant, player.side])

  // (Re)start the clips in an effect so StrictMode's mount/unmount/mount cycle
  // in development does not leave the mixer stopped (bind pose).
  useEffect(() => {
    for (const g of GAITS) actions[g].play()
    return () => {
      mixer.stopAllAction()
      new Set(Object.values(materials)).forEach((m) => m.dispose())
    }
  }, [mixer, actions, materials])

  // Body scale from height (inches → yards) and a little width from weight.
  const scale = useMemo(() => {
    const h = (player.height_in || 73) / 36 / asset.height
    const w = clamp(0.92 + ((player.weight || 210) - 200) / 500, 0.88, 1.14)
    return new THREE.Vector3(h * w, h, h * w)
  }, [asset.height, player.height_in, player.weight])

  const anim = useRef({ phase: Math.random(), idle: Math.random() * 2, yaw: NaN, dim: false, alpha: 1 })

  useFrame((state, dt) => {
    const g = root.current
    if (!g) return
    const p = propsRef.current
    const t = p.getT()
    const fps = play.meta.fps
    const { throw_frame } = play.meta
    const a = anim.current
    let x: number, y: number, s: number, o: number, dir: number
    let untracked = 0

    if (variant === 'ghost') {
      const k = t - throw_frame
      const visible = (p.getVisible?.() ?? true) && !!ghost && k >= 0
      g.visible = visible
      if (!visible || !ghost) return
      ;[x, y] = samplePath(ghost, k)
      const kin = pathKinematics(ghost, k, fps)
      s = kin.s
      dir = kin.dir
      const base = sampleTrack(play.tracks[String(player.nfl_id)], throw_frame, fps)
      o = s > 1 ? dir : base?.o ?? dir
      // Fade in after the throw; holograms pulse slightly.
      const hm = materials.main as THREE.ShaderMaterial
      hm.uniforms.uTime.value = state.clock.elapsedTime
      hm.uniforms.uOpacity.value = clamp(k / 3, 0, 1)
      if (sigmaRef.current) {
        const sg = sigma?.[Math.min(Math.round(k), (sigma?.length ?? 1) - 1)] ?? 0
        sigmaRef.current.visible = sg > 0.05
        sigmaRef.current.position.set(x, 0.03, y)
        sigmaRef.current.scale.setScalar(Math.max(sg, 0.05))
      }
    } else {
      const ov = p.getOverride?.()
      const smp = sampleTrack(play.tracks[String(player.nfl_id)], t, fps)
      if (!smp) {
        g.visible = false
        return
      }
      g.visible = p.getVisible?.() ?? true
      if (ov) {
        x = ov.x
        y = ov.y
        o = ov.o
        s = 0
        dir = ov.o
      } else {
        ;({ x, y, s, o, dir } = smp)
        untracked = smp.tracked ? 0 : smp.untrackedFor
      }
      // Untracked players (not modelled after the throw) fade to a translucent grey.
      const dim = untracked > 0.05
      if (dim !== a.dim) {
        a.dim = dim
        for (const { mesh, part } of meshes) mesh.material = dim ? untrackedMaterial : materials[part]
        for (const { mesh } of meshes) mesh.castShadow = !dim
      }
    }

    g.position.set(x, 0, y)
    const targetYaw = headingToYaw(o)
    if (Number.isNaN(a.yaw)) a.yaw = targetYaw
    const curDeg = (a.yaw * 180) / Math.PI
    a.yaw = (lerpAngleDeg(curDeg, o, damp(14, dt)) * Math.PI) / 180
    g.quaternion.copy(_q.setFromAxisAngle(_up, a.yaw))

    // Locomotion: shared phase across walk/jog/sprint; reverse when backpedalling.
    const playing = dt > 0
    const forward = Math.cos(((o - dir) * Math.PI) / 180)
    const sign = s > 0.6 && forward < -0.35 ? -1 : 1
    const w = gaitWeights(s)
    if (playing) {
      a.phase = (((a.phase + dt * cadence(s, durations) * sign) % 1) + 1) % 1
      a.idle += dt
    }
    for (const gait of GAITS) {
      const act = actions[gait]
      act.setEffectiveWeight(w[gait])
      act.time = gait === 'idle' ? a.idle % durations.idle : a.phase * durations[gait]
    }
    mixer.update(0)
    if (ringRef.current) ringRef.current.position.set(x, 0.035, y)
  })

  const ringColor = highlight === 'selected' ? '#ffd166' : '#66f0ff'

  return (
    <>
      <group ref={root}>
        <primitive object={model} scale={scale} />
        {onSelect && (
          <mesh
            position={[0, 1, 0]}
            onClick={(e) => {
              e.stopPropagation()
              onSelect(player.nfl_id, e)
            }}
            onPointerOver={(e) => {
              e.stopPropagation()
              onHover?.(player.nfl_id)
            }}
            onPointerOut={() => onHover?.(null)}
          >
            <cylinderGeometry args={[0.7, 0.7, 2.1, 12]} />
            <meshBasicMaterial visible={false} />
          </mesh>
        )}
      </group>
      {highlight && (
        <group ref={ringRef}>
          <mesh rotation-x={-Math.PI / 2}>
            <ringGeometry args={[0.85, 1.05, 48]} />
            <meshBasicMaterial color={new THREE.Color(ringColor).multiplyScalar(3)} toneMapped={false} transparent opacity={0.9} depthWrite={false} />
          </mesh>
        </group>
      )}
      {variant === 'ghost' && sigma && (
        <group ref={sigmaRef}>
          {/* 1σ and 2σ rings of the model's positional uncertainty. */}
          <mesh rotation-x={-Math.PI / 2}>
            <ringGeometry args={[0.94, 1, 64]} />
            <meshBasicMaterial color={new THREE.Color(GHOST_COLOR).multiplyScalar(2.2)} toneMapped={false} transparent opacity={0.8} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2}>
            <ringGeometry args={[1.97, 2, 64]} />
            <meshBasicMaterial color={new THREE.Color(GHOST_COLOR).multiplyScalar(1.4)} toneMapped={false} transparent opacity={0.45} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
        </group>
      )}
    </>
  )
}
