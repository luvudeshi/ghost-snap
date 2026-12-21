import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { PlayData, XY } from '../data/types'
import { FIELD_LENGTH, FIELD_WIDTH } from '../lib/field'
import { samplePathLinear } from '../lib/interp'
import { makeGrid, silvermanBandwidth, splatKDE } from '../lib/kde'

const CELL = 0.4 // yards per KDE cell
const MARGIN = 4

const vertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
const fragment = /* glsl */ `
uniform sampler2D uDensity;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
void main() {
  float d = texture2D(uDensity, vUv).r;
  if (d < 0.015) discard;
  // Cool-to-hot hologram ramp: deep teal → cyan → white at the mode.
  vec3 c1 = vec3(0.02, 0.22, 0.32);
  vec3 c2 = vec3(0.25, 0.92, 1.0);
  vec3 c3 = vec3(1.0, 1.0, 1.0);
  vec3 col = mix(c1, c2, smoothstep(0.0, 0.55, d));
  col = mix(col, c3, smoothstep(0.7, 1.0, d));
  // Topographic iso-lines every 0.2 of the peak density.
  float iso = fract(d * 5.0);
  float w = fwidth(d * 5.0) * 1.2;
  float line = 1.0 - smoothstep(0.0, w, min(iso, 1.0 - iso));
  float a = smoothstep(0.015, 0.35, d) * 0.55 + line * 0.5 * smoothstep(0.05, 0.2, d);
  float shimmer = 0.92 + 0.08 * sin(uTime * 3.0 + d * 12.0);
  gl_FragColor = vec4(col * (1.2 + line * 1.8) * shimmer, a * uOpacity);
}
`

/**
 * Turns the model's stochastic samples into a glowing kernel density estimate
 * projected on the turf: where each predicted player is likely to be at the
 * current moment of the play. Each player's density is normalized to its own
 * peak (Silverman bandwidth), then players are combined with a max so tight
 * and diffuse predictions remain equally visible.
 */
export function ProbabilityCloud({ play, getT, getVisible }: { play: PlayData; getT: () => number; getVisible: () => boolean }) {
  const mesh = useRef<THREE.Mesh>(null)
  const last = useRef(-1)

  const setup = useMemo(() => {
    const samples = play.samples ?? []
    const ids = samples.length ? Object.keys(samples[0]) : []
    const grid = makeGrid(-MARGIN, -MARGIN, FIELD_LENGTH + 2 * MARGIN, FIELD_WIDTH + 2 * MARGIN, CELL)
    // Row length must be a multiple of 4 for single-byte textures.
    grid.w = Math.ceil(grid.w / 4) * 4
    grid.data = new Float32Array(grid.w * grid.h)
    const tmp = { ...grid, data: new Float32Array(grid.w * grid.h) }
    const bytes = new Uint8Array(grid.w * grid.h)
    const tex = new THREE.DataTexture(bytes, grid.w, grid.h, THREE.RedFormat, THREE.UnsignedByteType)
    tex.magFilter = THREE.LinearFilter
    tex.minFilter = THREE.LinearFilter
    tex.needsUpdate = true
    const material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: { uDensity: { value: tex }, uOpacity: { value: 0 }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    const width = grid.w * CELL
    const height = grid.h * CELL
    const geometry = new THREE.PlaneGeometry(width, height)
    // After rotation local +Y → world -Z; flip v so texture rows follow +Z (data y).
    const uv = geometry.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    const center: [number, number, number] = [grid.x0 + width / 2, 0.06, grid.y0 + height / 2]
    return { samples, ids, grid, tmp, bytes, tex, material, geometry, center }
  }, [play])

  useEffect(
    () => () => {
      setup.tex.dispose()
      setup.material.dispose()
      setup.geometry.dispose()
    },
    [setup],
  )

  useFrame((state) => {
    const { samples, ids, grid, tmp, bytes, tex, material } = setup
    const t = getT()
    const k = t - play.meta.throw_frame
    const show = getVisible() && samples.length > 0 && k >= 0
    if (mesh.current) mesh.current.visible = show
    material.uniforms.uTime.value = state.clock.elapsedTime
    if (!show) {
      last.current = -1
      return
    }
    material.uniforms.uOpacity.value = Math.min(1, k / 2 + 0.15)
    if (Math.abs(k - last.current) < 0.02) return
    last.current = k
    grid.data.fill(0)
    for (const id of ids) {
      const pts: XY[] = []
      for (const s of samples) {
        const path = s[id]
        if (path?.length) pts.push(samplePathLinear(path, k))
      }
      if (pts.length < 2) continue
      tmp.data.fill(0)
      splatKDE(tmp, pts, silvermanBandwidth(pts, 0.45, 3))
      let m = 0
      for (let i = 0; i < tmp.data.length; i++) if (tmp.data[i] > m) m = tmp.data[i]
      if (m <= 0) continue
      const inv = 1 / m
      for (let i = 0; i < tmp.data.length; i++) {
        const v = tmp.data[i] * inv
        if (v > grid.data[i]) grid.data[i] = v
      }
    }
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.min(255, Math.round(grid.data[i] * 255))
    tex.needsUpdate = true
  })

  return <mesh ref={mesh} geometry={setup.geometry} material={setup.material} position={setup.center} rotation-x={-Math.PI / 2} renderOrder={3} />
}
