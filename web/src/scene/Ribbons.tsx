import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import type { PlayData, XY } from '../data/types'
import { samplePath } from '../lib/interp'

/**
 * Trajectory ribbons painted on the turf. Each vertex stores the frame time it
 * was reached; the shader hides the future and fades the past, so ribbons
 * draw themselves as the play runs and fade behind each player.
 */
const vertex = /* glsl */ `
attribute float aTime;
attribute float aSide;
varying float vTime;
varying float vSide;
void main() {
  vTime = aTime;
  vSide = aSide;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
const fragment = /* glsl */ `
uniform float uT;
uniform float uFade;
uniform float uDash;
uniform float uOpacity;
uniform vec3 uColor;
varying float vTime;
varying float vSide;
void main() {
  float age = uT - vTime;
  if (age < 0.0) discard;
  float fade = exp(-age / uFade);
  float edge = 1.0 - pow(abs(vSide), 2.5);
  float dash = uDash > 0.0 ? step(0.45, fract(vTime * uDash)) : 1.0;
  float head = smoothstep(1.5, 0.0, age) * 0.8;
  float a = (fade * 0.85 + head) * edge * dash * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor * (1.0 + head * 1.5), a);
}
`

/** Builds a flat strip along points [x, y, frameTime]. */
export function ribbonGeometry(points: Array<[number, number, number]>, width: number, lift = 0.04): THREE.BufferGeometry {
  const n = points.length
  const pos = new Float32Array(n * 2 * 3)
  const time = new Float32Array(n * 2)
  const side = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(i - 1, 0)]
    const b = points[Math.min(i + 1, n - 1)]
    let tx = b[0] - a[0]
    let ty = b[1] - a[1]
    const l = Math.hypot(tx, ty) || 1
    tx /= l
    ty /= l
    const nx = -ty * (width / 2)
    const ny = tx * (width / 2)
    const [x, y, t] = points[i]
    pos.set([x + nx, lift, y + ny, x - nx, lift, y - ny], i * 6)
    time[i * 2] = t
    time[i * 2 + 1] = t
    side[i * 2] = 1
    side[i * 2 + 1] = -1
  }
  const idx: number[] = []
  for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aTime', new THREE.BufferAttribute(time, 1))
  g.setAttribute('aSide', new THREE.BufferAttribute(side, 1))
  g.setIndex(idx)
  return g
}

function makeMaterial(color: string, fade: number, dash: number, intensity: number) {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uT: { value: 0 },
      uFade: { value: fade },
      uDash: { value: dash },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color(color).multiplyScalar(intensity) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  })
}

const SUB = 4 // sub-samples per 10 Hz frame

export function Ribbons({
  play,
  getT,
  getVisible,
  colors,
}: {
  play: PlayData
  getT: () => number
  getVisible: () => { real: boolean; ghost: boolean }
  colors: { O: string; D: string; ghost: string }
}) {
  const items = useMemo(() => {
    const out: Array<{ geom: THREE.BufferGeometry; mat: THREE.ShaderMaterial; kind: 'real' | 'ghost' }> = []
    const { throw_frame } = play.meta
    for (const p of play.players) {
      if (!p.predicted) continue
      const tr = play.tracks[String(p.nfl_id)]
      const pts: Array<[number, number, number]> = []
      for (let f = 0; f < tr.length - 1; f++) {
        const a = tr[f]
        const b = tr[f + 1]
        if (!a || !b) continue
        for (let s = 0; s < SUB; s++) {
          const u = s / SUB
          pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, f + u])
        }
      }
      const last = tr[tr.length - 1]
      if (last) pts.push([last[0], last[1], tr.length - 1])
      if (pts.length > 2) out.push({ geom: ribbonGeometry(pts, 0.32), mat: makeMaterial(colors[p.side], 16, 0, 1.6), kind: 'real' })
      const gh: XY[] | undefined = play.ghosts?.[String(p.nfl_id)]
      if (gh && gh.length > 1) {
        const gp: Array<[number, number, number]> = []
        for (let k = 0; k <= (gh.length - 1) * SUB; k++) {
          const kk = k / SUB
          const [x, y] = samplePath(gh, kk)
          gp.push([x, y, throw_frame + kk])
        }
        out.push({ geom: ribbonGeometry(gp, 0.26, 0.05), mat: makeMaterial(colors.ghost, 30, 1.2, 2.2), kind: 'ghost' })
      }
    }
    return out
  }, [play, colors])

  useEffect(
    () => () => {
      for (const it of items) {
        it.geom.dispose()
        it.mat.dispose()
      }
    },
    [items],
  )

  useFrame(() => {
    const t = getT()
    const vis = getVisible()
    for (const it of items) {
      it.mat.uniforms.uT.value = t
      it.mat.visible = vis[it.kind]
    }
  })

  return (
    <group>
      {items.map((it, i) => (
        <mesh key={i} geometry={it.geom} material={it.mat} frustumCulled={false} renderOrder={2} />
      ))}
    </group>
  )
}
