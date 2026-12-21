import { useGLTF } from '@react-three/drei'
import { useMemo } from 'react'
import * as THREE from 'three'
import type { Gait } from '../../lib/locomotion'

export const ATHLETE_URL = `${import.meta.env.BASE_URL}assets/models/athlete.glb`

const CLIP_NAMES: Record<Gait | 'crouch', string> = {
  idle: 'Idle_Loop',
  walk: 'Walk_Loop',
  jog: 'Jog_Fwd_Loop',
  sprint: 'Sprint_Loop',
  crouch: 'Crouch_Idle_Loop',
}

export type AthletePart = 'main' | 'joints' | 'helmet' | 'pads'

export interface AthleteAsset {
  scene: THREE.Object3D
  clips: Record<Gait | 'crouch', THREE.AnimationClip>
  /** Standing height of the mannequin in model units. */
  height: number
}

/** Removes horizontal root motion so the tracking data alone drives position. */
function inPlace(clip: THREE.AnimationClip): THREE.AnimationClip {
  const c = clip.clone()
  c.tracks = c.tracks.filter((t) => !(t.name.startsWith('root.') && t.name.endsWith('.position')))
  for (const t of c.tracks) {
    if (t.name.endsWith('hips.position')) {
      const v = t.values
      const x0 = v[0]
      const z0 = v[2]
      for (let i = 0; i < v.length; i += 3) {
        v[i] = x0
        v[i + 2] = z0
      }
    }
  }
  return c
}

const gearMat = new THREE.MeshStandardMaterial({ color: '#ffffff' })

function attachGear(scene: THREE.Object3D, height: number) {
  const s = new THREE.Vector3()
  const head = scene.getObjectByName('DEF-head')
  if (head) {
    head.getWorldScale(s)
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(height * 0.074, 24, 16), gearMat)
    helmet.name = 'helmet'
    helmet.userData.part = 'helmet'
    helmet.scale.set(1 / s.x, (1.12) / s.y, (1.05) / s.z)
    helmet.position.set(0, (height * 0.062) / s.y, (height * 0.004) / s.z)
    head.add(helmet)
    // Face mask bar.
    const mask = new THREE.Mesh(new THREE.TorusGeometry(height * 0.05, height * 0.006, 6, 16, Math.PI), gearMat)
    mask.userData.part = 'joints'
    mask.scale.set(1 / s.x, 1 / s.y, 1 / s.z)
    mask.position.set(0, (height * 0.035) / s.y, (height * 0.06) / s.z)
    mask.rotation.set(0, 0, Math.PI)
    head.add(mask)
  }
  const chest = scene.getObjectByName('DEF-spine.003')
  if (chest) {
    chest.getWorldScale(s)
    const pads = new THREE.Mesh(new THREE.CapsuleGeometry(height * 0.07, height * 0.16, 4, 12), gearMat)
    pads.userData.part = 'pads'
    pads.rotation.z = Math.PI / 2
    pads.scale.set(0.75 / s.x, 1 / s.y, 0.9 / s.z)
    pads.position.set(0, (height * 0.05) / s.y, 0)
    chest.add(pads)
  }
}

export function useAthleteAsset(): AthleteAsset {
  const gltf = useGLTF(ATHLETE_URL)
  return useMemo(() => {
    const scene = gltf.scene
    scene.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(scene, true)
    const height = Math.max(box.max.y - box.min.y, 0.1)
    if (!scene.userData.gearAttached) {
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) {
          const name = (Array.isArray(m.material) ? m.material[0] : m.material)?.name ?? ''
          m.userData.part = name.includes('Joint') ? 'joints' : 'main'
        }
      })
      attachGear(scene, height)
      scene.userData.gearAttached = true
    }
    const byName = new Map(gltf.animations.map((a) => [a.name, a]))
    const clips = Object.fromEntries(
      Object.entries(CLIP_NAMES).map(([k, n]) => {
        const clip = byName.get(n) ?? gltf.animations[0]
        return [k, inPlace(clip)]
      }),
    ) as AthleteAsset['clips']
    return { scene, clips, height }
  }, [gltf])
}

useGLTF.preload(ATHLETE_URL)
