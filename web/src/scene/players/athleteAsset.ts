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

/** Material slot of a mesh; "ghost" is the merged single-material hologram mesh. */
export type AthletePart = 'main' | 'joints' | 'helmet' | 'pads' | 'ghost'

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

/* ------------------------------------------------------------------ draw-call merge */

const _n = new THREE.Matrix3()
const _v = new THREE.Vector3()

interface Piece {
  geometry: THREE.BufferGeometry
  /** Maps the piece's vertices into the target's bind space. */
  matrix: THREE.Matrix4
  /** Per-vertex bone remap (skinned pieces) or a single bone (rigid gear). */
  boneMap?: number[]
  bone?: number
}

function sameMatrix(a: THREE.Matrix4, b: THREE.Matrix4, eps = 1e-4): boolean {
  for (let i = 0; i < 16; i++) if (Math.abs(a.elements[i] - b.elements[i]) > eps * Math.max(1, Math.abs(a.elements[i]))) return false
  return true
}

/** Concatenates pieces into one skinned geometry (position, normal, skinIndex, skinWeight). */
function buildGeometry(pieces: Piece[]): THREE.BufferGeometry {
  let nv = 0
  let ni = 0
  for (const p of pieces) {
    nv += p.geometry.attributes.position.count
    ni += p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count
  }
  const pos = new Float32Array(nv * 3)
  const nor = new Float32Array(nv * 3)
  const si = new Uint16Array(nv * 4)
  const sw = new Float32Array(nv * 4)
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni)
  let vo = 0
  let io = 0
  for (const p of pieces) {
    const g = p.geometry
    const P = g.attributes.position
    const N = g.attributes.normal
    const SI = g.attributes.skinIndex
    const SW = g.attributes.skinWeight
    _n.getNormalMatrix(p.matrix)
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(p.matrix)
      pos.set([_v.x, _v.y, _v.z], (vo + i) * 3)
      if (N) _v.fromBufferAttribute(N, i).applyMatrix3(_n).normalize()
      else _v.set(0, 1, 0)
      nor.set([_v.x, _v.y, _v.z], (vo + i) * 3)
      if (p.bone !== undefined || !SI || !SW) {
        si[(vo + i) * 4] = p.bone ?? 0
        sw[(vo + i) * 4] = 1
      } else {
        for (let k = 0; k < 4; k++) {
          si[(vo + i) * 4 + k] = p.boneMap![SI.getComponent(i, k)]
          sw[(vo + i) * 4 + k] = SW.getComponent(i, k)
        }
      }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.getX(i) + vo
    else for (let i = 0; i < P.count; i++) idx[io + i] = i + vo
    io += g.index ? g.index.count : P.count
    vo += P.count
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4))
  out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4))
  out.setIndex(new THREE.BufferAttribute(idx, 1))
  out.computeBoundingSphere()
  return out
}

/**
 * Collapses the mannequin (two skinned meshes plus helmet, face mask and pads
 * parented to bones) into one skinned mesh per material: "main" (body + pads),
 * "joints" (joints + mask) and "helmet" for the kit, and a single "ghost" mesh
 * for holograms, which use one material for everything. That is 3 draw calls
 * per player instead of 5 (1 instead of 5 for a ghost) in every pass (main,
 * reflection, shadow). Rigid gear becomes 100% weighted to its bone, so it
 * moves exactly as before. Returns false (leaving the scene untouched) if the
 * rig is not in the expected shape.
 */
function mergeForDrawCalls(scene: THREE.Object3D): boolean {
  scene.updateMatrixWorld(true)
  const skinned: THREE.SkinnedMesh[] = []
  const rigid: THREE.Mesh[] = []
  scene.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    if ((m as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(m as THREE.SkinnedMesh)
    else rigid.push(m)
  })
  if (!skinned.length) return false
  const target = skinned[0]
  const skel = target.skeleton
  if (target.bindMode !== THREE.AttachedBindMode) return false
  const boneIndex = new Map(skel.bones.map((b, i) => [b, i]))
  // Bind-space transform for vertices skinned to bone i: boneWorld_i × boneInverse_i × bindMatrix.
  const bindOf = (s: THREE.Skeleton, i: number, bind: THREE.Matrix4) => new THREE.Matrix4().multiplyMatrices(s.bones[i].matrixWorld, s.boneInverses[i]).multiply(bind)
  const groups: Record<'main' | 'joints' | 'helmet', Piece[]> = { main: [], joints: [], helmet: [] }
  const all: Piece[] = []

  for (const m of skinned) {
    if (m.bindMode !== THREE.AttachedBindMode) return false
    const map = m.skeleton.bones.map((b) => boneIndex.get(b) ?? -1)
    if (map.some((i) => i < 0)) return false
    // X maps this mesh's bind space to the target's; it must be the same for every bone.
    const X = new THREE.Matrix4()
    for (let i = 0; i < map.length; i++) {
      const mine = bindOf(m.skeleton, i, m.bindMatrix)
      const theirs = bindOf(skel, map[i], target.bindMatrix)
      const xi = theirs.invert().multiply(mine)
      if (i === 0) X.copy(xi)
      else if (!sameMatrix(X, xi, 1e-3)) return false
    }
    const piece = { geometry: m.geometry, matrix: X, boneMap: map }
    const part = m.userData.part === 'joints' ? 'joints' : 'main'
    groups[part].push(piece)
    all.push(piece)
  }
  for (const g of rigid) {
    let bone: THREE.Object3D | null = g.parent
    while (bone && !boneIndex.has(bone as THREE.Bone)) bone = bone.parent
    if (!bone) return false
    const bi = boneIndex.get(bone as THREE.Bone)!
    // v' = (boneWorld × boneInverse × bindMatrix)^-1 × gearWorld × v
    const matrix = bindOf(skel, bi, target.bindMatrix).invert().multiply(g.matrixWorld)
    const piece = { geometry: g.geometry, matrix, bone: bi }
    const part = g.userData.part === 'helmet' ? 'helmet' : g.userData.part === 'joints' ? 'joints' : 'main'
    groups[part].push(piece)
    all.push(piece)
  }

  const parent = target.parent!
  const make = (pieces: Piece[], part: string, variant: 'real' | 'ghost') => {
    const mesh = new THREE.SkinnedMesh(buildGeometry(pieces), gearMat)
    mesh.name = `athlete-${part}`
    mesh.userData.part = part
    mesh.userData.variant = variant
    mesh.position.copy(target.position)
    mesh.quaternion.copy(target.quaternion)
    mesh.scale.copy(target.scale)
    parent.add(mesh)
    mesh.updateMatrixWorld(true)
    mesh.bind(skel, target.bindMatrix)
    return mesh
  }
  for (const part of ['main', 'joints', 'helmet'] as const) if (groups[part].length) make(groups[part], part, 'real')
  make(all, 'ghost', 'ghost')
  for (const m of [...skinned, ...rigid]) m.removeFromParent()
  return true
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
      scene.userData.merged = mergeForDrawCalls(scene)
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
