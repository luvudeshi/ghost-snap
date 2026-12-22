import { Lightformer, Environment, Sparkles } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import type React from 'react'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CENTER_Y } from '../lib/field'
import type { Quality } from '../state/store'
import { BOWL, BOWL_PROFILE, RIBBON, SEATING, evalSeg, loopByArcLength, loopParams, sweepProfile } from './stadiumGeometry'
import { Turf } from './Turf'

const FIELD_CENTER = new THREE.Vector3(60, 0, CENTER_Y)

/* ------------------------------------------------------------------ bowl */

function Bowl() {
  const geometry = useMemo(() => sweepProfile(BOWL_PROFILE), [])
  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial color="#1a1f2a" roughness={0.9} metalness={0.1} side={THREE.DoubleSide} />
    </mesh>
  )
}

/* ------------------------------------------------------------------ crowd */

const crowdVertex = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 aColor;
attribute float aSeed;
uniform float uTime;
uniform vec3 uCenter;
varying vec3 vColor;
varying float vLight;
varying float vFlash;
void main() {
  vec3 p = position;
  float bouncy = step(0.82, fract(aSeed * 13.7));
  p.y += bouncy * max(0.0, sin(uTime * (5.0 + aSeed * 3.0) + aSeed * 40.0)) * 0.12;
  vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vec3 n = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  vec3 toField = normalize(uCenter + vec3(0.0, 30.0, 0.0) - wp.xyz);
  vLight = 0.22 + 0.78 * max(0.0, dot(n, toField));
  float slot = floor(uTime * 4.0 + aSeed * 97.0);
  vFlash = step(0.9985, fract(sin(slot * 91.7 + aSeed * 1731.0) * 43758.5453));
  vColor = aColor;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`
const crowdFragment = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
varying vec3 vColor;
varying float vLight;
varying float vFlash;
void main() {
  vec3 col = vColor * vLight * 0.55 + vec3(0.85, 0.92, 1.0) * vFlash * 9.0;
  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
}
`

const CROWD_FILL: Record<Quality, number> = { high: 0.5, medium: 0.3, low: 0.14 }
const PALETTE = ['#1d2433', '#2b3242', '#3a3f4f', '#6b2b2b', '#8a6d3b', '#28466e', '#d4d8e0', '#46302a', '#1f5f63', '#8c8f99', '#b8502f', '#0f1218']

function Crowd({ quality }: { quality: Quality }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const { geometry, count, matrices } = useMemo(() => {
    // One tapered box per spectator keeps 20k+ fans cheap: four sides plus a
    // top quad (10 tris, 14 verts). The bottom sits on the seat and is never seen.
    const sides = new THREE.CylinderGeometry(0.16, 0.25, 0.9, 4, 1, true)
    sides.rotateY(Math.PI / 4)
    sides.translate(0, 0.45, 0)
    const top = new THREE.PlaneGeometry(0.16 * Math.SQRT2, 0.16 * Math.SQRT2)
    top.rotateX(-Math.PI / 2)
    top.translate(0, 0.9, 0)
    const g = mergeGeometries([sides, top])!
    sides.dispose()
    top.dispose()
    let seed = 1234567
    const rnd = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    const fill = CROWD_FILL[quality]
    const mats: THREE.Matrix4[] = []
    const colors: number[] = []
    const seeds: number[] = []
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const col = new THREE.Color()
    for (const [d0, d1, h0, h1] of SEATING) {
      const rows = Math.floor((d1 - d0) / 0.9)
      for (let r = 0; r < rows; r++) {
        const f = r / rows
        const d = d0 + (d1 - d0) * f
        const h = h0 + (h1 - h0) * f
        const pts = loopByArcLength(d, 0.62)
        pts.forEach((p, k) => {
          if (k % 28 < 2) return // aisles
          if (rnd() > fill) return
          const yaw = Math.atan2(-p.nx, -p.ny) // face the field
          q.setFromAxisAngle(up, yaw)
          const s = 0.9 + rnd() * 0.25
          m.compose(new THREE.Vector3(p.x + (rnd() - 0.5) * 0.15, h, p.y + (rnd() - 0.5) * 0.15), q, new THREE.Vector3(s, s, s))
          mats.push(m.clone())
          col.set(PALETTE[Math.floor(rnd() * PALETTE.length)])
          colors.push(col.r, col.g, col.b)
          seeds.push(rnd())
        })
      }
    }
    const inst = new THREE.InstancedBufferGeometry().copy(g as unknown as THREE.InstancedBufferGeometry)
    inst.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(colors), 3))
    inst.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1))
    return { geometry: inst, count: mats.length, matrices: mats }
  }, [quality])

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: crowdVertex,
        fragmentShader: crowdFragment,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uCenter: { value: FIELD_CENTER } }]),
        fog: true,
      }),
    [],
  )

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m))
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [matrices])

  useFrame((_, dt) => {
    material.uniforms.uTime.value += dt
  })

  return <instancedMesh key={count} ref={ref} args={[geometry, material, count]} frustumCulled={false} />
}

/* ------------------------------------------------------------------ LED ribbon board */

function makeRibbonTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 2048
  c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, 2048, 0)
  grad.addColorStop(0, '#031018')
  grad.addColorStop(0.5, '#06202c')
  grad.addColorStop(1, '#031018')
  g.fillStyle = grad
  g.fillRect(0, 0, 2048, 64)
  g.font = '900 40px "Arial Narrow", "Helvetica Neue", Arial, sans-serif'
  g.textBaseline = 'middle'
  const items = ['GHOST SNAP', 'WHAT IF?', 'BIG DATA BOWL 2026 TRACKING', 'MODEL vs REALITY', 'PRIMETIME']
  let x = 20
  let i = 0
  while (x < 2048) {
    const t = items[i % items.length]
    g.fillStyle = i % 2 ? '#ffb347' : '#66f0ff'
    g.fillText(t, x, 34)
    x += g.measureText(t).width + 30
    g.fillStyle = '#ff4fa3'
    g.fillText('◆', x, 34)
    x += 60
    i++
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function RibbonBoard() {
  const geometry = useMemo(
    () =>
      sweepProfile(
        [
          [RIBBON.d - 0.06, RIBBON.h0],
          [RIBBON.d - 0.06, RIBBON.h1],
        ],
        loopParams(48, 24),
      ),
    [],
  )
  const material = useMemo(() => {
    const tex = makeRibbonTexture()
    return new THREE.ShaderMaterial({
      uniforms: { uMap: { value: tex }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform float uTime; varying vec2 vUv;
        void main(){
          vec2 uv = vec2((1.0 - vUv.x) * 7.0 - uTime * 0.04, vUv.y);
          vec3 c = texture2D(uMap, uv).rgb;
          float px = step(0.18, fract(vUv.x * 2600.0)) * step(0.18, fract(vUv.y * 22.0));
          c = pow(max(c, vec3(0.0)), vec3(2.2)) * (0.55 + 0.45 * px) * 3.2;
          gl_FragColor = vec4(c, 1.0);
        }`,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
  }, [])
  useFrame((_, dt) => {
    material.uniforms.uTime.value += dt
  })
  return <mesh geometry={geometry} material={material} />
}

/* ------------------------------------------------------------------ light towers + shafts */

interface Tower {
  base: THREE.Vector3
  bank: THREE.Vector3
  aim: THREE.Vector3
}

function useTowers(): Tower[] {
  return useMemo(() => {
    const spots: Array<[number, number, number]> = [
      // [segment, fraction, aim x]
      [1, 0.5, 78],
      [3, 0.5, 80],
      [5, 0.5, 42],
      [7, 0.5, 40],
      [0, 0.22, 45],
      [0, 0.78, 75],
      [4, 0.22, 75],
      [4, 0.78, 45],
    ]
    return spots.map(([si, f, ax]) => {
      const p = evalSeg(si, f, 56)
      const base = new THREE.Vector3(p.x, 0, p.y)
      const bank = new THREE.Vector3(p.x, 66, p.y)
      const aim = new THREE.Vector3(ax, 0, CENTER_Y + (p.y > CENTER_Y ? -6 : 6))
      return { base, bank, aim }
    })
  }, [])
}

const shaftVertex = /* glsl */ `
varying float vAlong;
varying vec3 vNormalW;
varying vec3 vViewW;
varying vec3 vPosW;
void main() {
  vAlong = 1.0 - uv.y;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vViewW = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`
const shaftFragment = /* glsl */ `
uniform float uIntensity;
uniform float uTime;
uniform vec3 uColor;
varying float vAlong;
varying vec3 vNormalW;
varying vec3 vViewW;
varying vec3 vPosW;
// Cheap drifting dust: two sine lattices instead of 3-D value noise.
float vnoise(vec3 p){
  return 0.5 + 0.25 * sin(p.x * 1.7 + sin(p.y * 1.3 + p.z)) + 0.25 * sin(p.z * 2.1 + sin(p.x * 0.9 - p.y * 1.1));
}
void main() {
  float facing = abs(dot(normalize(vNormalW), normalize(vViewW)));
  float core = pow(facing, 2.2);
  float fall = pow(clamp(1.0 - vAlong, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.05, vAlong);
  float dust = 0.65 + 0.35 * vnoise(vPosW * 0.12 + vec3(0.0, -uTime * 0.6, uTime * 0.2));
  float a = core * fall * dust * uIntensity;
  gl_FragColor = vec4(uColor * a, a);
}
`

function LightTowers({ quality }: { quality: Quality }) {
  const towers = useTowers()
  const lampsRef = useRef<THREE.InstancedMesh>(null)
  const cols = 6
  const rows = 4
  const lampCount = towers.length * cols * rows

  const shaftMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: shaftVertex,
        fragmentShader: shaftFragment,
        uniforms: {
          // Back faces only (x2 intensity): the same look as both sides, at half
          // the overdraw of these big additive cones, and still visible from inside one.
          uIntensity: { value: quality === 'high' ? 0.22 : 0.16 },
          uTime: { value: 0 },
          uColor: { value: new THREE.Color('#cfe2ff') },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        toneMapped: false,
        fog: false,
      }),
    [quality],
  )

  // Poles, lamp banks and light shafts are static: one merged geometry each
  // (3 draw calls instead of 24, in both the main and the reflection pass).
  const { poles, banks, shafts } = useMemo(() => {
    const o = new THREE.Object3D()
    const poleGeos: THREE.BufferGeometry[] = []
    const bankGeos: THREE.BufferGeometry[] = []
    const shaftGeos: THREE.BufferGeometry[] = []
    for (const t of towers) {
      poleGeos.push(new THREE.CylinderGeometry(0.7, 1.3, t.bank.y, 10).translate(t.base.x, t.bank.y / 2, t.base.z))
      o.position.copy(t.bank)
      o.lookAt(t.aim)
      o.updateMatrix()
      bankGeos.push(new THREE.BoxGeometry(cols * 1.5 + 1, rows * 1.5 + 1, 0.5).applyMatrix4(o.matrix))
      const dir = new THREE.Vector3().subVectors(t.aim, t.bank)
      const len = dir.length()
      const g = new THREE.CylinderGeometry(2.6, 26, len, 24, 1, true)
      g.translate(0, -len / 2, 0) // top at the origin, pointing -Y
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize())
      shaftGeos.push(g.applyMatrix4(new THREE.Matrix4().compose(t.bank, q, new THREE.Vector3(1, 1, 1))))
    }
    const merge = (gs: THREE.BufferGeometry[]) => {
      const m = mergeGeometries(gs)!
      gs.forEach((g) => g.dispose())
      return m
    }
    return { poles: merge(poleGeos), banks: merge(bankGeos), shafts: merge(shaftGeos) }
  }, [towers])
  useEffect(
    () => () => {
      poles.dispose()
      banks.dispose()
      shafts.dispose()
    },
    [poles, banks, shafts],
  )

  useLayoutEffect(() => {
    const mesh = lampsRef.current
    if (!mesh) return
    const m = new THREE.Matrix4()
    const o = new THREE.Object3D()
    let i = 0
    for (const t of towers) {
      o.position.copy(t.bank)
      o.lookAt(t.aim)
      o.updateMatrix()
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          m.makeTranslation((c - (cols - 1) / 2) * 1.5, (r - (rows - 1) / 2) * 1.5, 0.3)
          mesh.setMatrixAt(i++, o.matrix.clone().multiply(m))
        }
      }
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [towers])

  useFrame((_, dt) => {
    shaftMat.uniforms.uTime.value += dt
  })

  return (
    <group>
      <mesh geometry={poles}>
        <meshStandardMaterial color="#20252e" roughness={0.6} metalness={0.6} />
      </mesh>
      <mesh geometry={banks}>
        <meshStandardMaterial color="#141820" roughness={0.5} metalness={0.7} />
      </mesh>
      {/* Lamps skip the turf reflection: sharp bright grids read as artifacts on wet grass. */}
      <instancedMesh ref={lampsRef} args={[undefined, undefined, lampCount]} frustumCulled={false} layers={NO_REFLECT_LAYER}>
        <circleGeometry args={[0.55, 16]} />
        <meshBasicMaterial color={new THREE.Color('#eaf2ff').multiplyScalar(14)} toneMapped={false} />
      </instancedMesh>
      {quality !== 'low' && <mesh geometry={shafts} material={shaftMat} renderOrder={5} frustumCulled={false} />}
    </group>
  )
}

/* ------------------------------------------------------------------ sky */

function Sky() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
          void main(){
            float h = clamp(vDir.y, -0.2, 1.0);
            vec3 zenith = vec3(0.004, 0.006, 0.016);
            vec3 horizon = vec3(0.03, 0.045, 0.085);
            vec3 glow = vec3(0.09, 0.06, 0.05);
            vec3 c = mix(horizon, zenith, pow(max(h, 0.0), 0.45));
            c += glow * exp(-max(h, 0.0) * 9.0) * 0.8;
            vec3 cell = floor(vDir * 320.0);
            float star = step(0.9975, hash(cell)) * smoothstep(0.08, 0.4, h);
            c += vec3(0.7, 0.8, 1.0) * star * (0.4 + 0.6 * hash(cell + 3.1));
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    [],
  )
  return (
    <mesh material={material} position={[60, 0, CENTER_Y]} renderOrder={-1}>
      <sphereGeometry args={[650, 48, 24]} />
    </mesh>
  )
}

/* ------------------------------------------------------------------ lighting */

function Lighting({ quality }: { quality: Quality }) {
  const key = useRef<THREE.DirectionalLight>(null)
  useLayoutEffect(() => {
    if (!key.current) return
    key.current.target.position.copy(FIELD_CENTER)
    key.current.target.updateMatrixWorld()
  }, [])
  const shadowSize = quality === 'high' ? 2048 : 1024
  return (
    <>
      <hemisphereLight args={['#33466e', '#0c1a10', 0.55]} />
      <directionalLight
        ref={key}
        position={[95, 95, CENTER_Y + 70]}
        intensity={2.4}
        color="#e4ecff"
        castShadow={quality !== 'low'}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-camera-left={-80}
        shadow-camera-right={80}
        shadow-camera-top={60}
        shadow-camera-bottom={-60}
        shadow-camera-near={10}
        shadow-camera-far={300}
      />
      <directionalLight position={[20, 80, CENTER_Y - 70]} intensity={1.1} color="#cfdcff" />
      <Environment resolution={128} frames={1} environmentIntensity={0.55}>
        <Lightformer form="rect" intensity={6} color="#dfe9ff" position={[0, 40, 60]} scale={[60, 8, 1]} />
        <Lightformer form="rect" intensity={6} color="#dfe9ff" position={[0, 40, -60]} scale={[60, 8, 1]} />
        <Lightformer form="rect" intensity={3} color="#9fb8ff" position={[70, 30, 0]} rotation-y={-Math.PI / 2} scale={[40, 6, 1]} />
        <Lightformer form="rect" intensity={3} color="#9fb8ff" position={[-70, 30, 0]} rotation-y={Math.PI / 2} scale={[40, 6, 1]} />
        <Lightformer form="ring" intensity={1.5} color="#66f0ff" position={[0, -20, 0]} scale={20} />
      </Environment>
    </>
  )
}

/* ------------------------------------------------------------------ stadium */

/** Layer for heavy geometry the main camera sees but the turf reflection skips. */
export const NO_REFLECT_LAYER = 1

function NoReflect({ children }: { children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null)
  useLayoutEffect(() => {
    ref.current?.traverse((o) => o.layers.set(NO_REFLECT_LAYER))
  })
  return <group ref={ref}>{children}</group>
}

/**
 * drei's sparkle shader divides by the distance to the sprite centre. When a pixel
 * lands exactly on it the result is infinite, and bloom turns that one pixel into a
 * black frame. Bound the distance away from zero.
 */
function safeSparkles(points: THREE.Points | null) {
  const m = points?.material as THREE.ShaderMaterial | undefined
  if (!m) return
  m.fragmentShader = m.fragmentShader.replace('0.05 / distanceToCenter', '0.05 / max(distanceToCenter, 0.02)')
  m.needsUpdate = true
}

export function Stadium({ quality }: { quality: Quality }) {
  return (
    <group>
      <color attach="background" args={['#020308']} />
      <fogExp2 attach="fog" args={['#070b16', 0.0032]} />
      <NoReflect>
        <Sky />
        <Bowl />
        <Crowd quality={quality} />
      </NoReflect>
      <Lighting quality={quality} />
      <Turf quality={quality} />
      <RibbonBoard />
      <LightTowers quality={quality} />
      {quality === 'high' && (
        <Sparkles ref={safeSparkles} count={260} scale={[130, 26, 70]} position={[60, 13, CENTER_Y]} size={1.6} speed={0.25} opacity={0.35} color="#cfe2ff" noise={1} />
      )}
    </group>
  )
}

export { BOWL }
