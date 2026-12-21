import { Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { PlayData } from '../data/types'
import { ballPosition } from '../lib/ballArc'
import { ballAt, getBallArc } from '../lib/ballState'

// Scratch vectors for the per-frame trail rebuild (no allocations in the loop).
const _dir = new THREE.Vector3()
const _toCam = new THREE.Vector3()
const _side = new THREE.Vector3()

/** Football, its predicted flight arc, a short glowing trail and the landing marker. */
export function Ball({ play, getT }: { play: PlayData; getT: () => number }) {
  const ball = useRef<THREE.Group>(null)
  const spin = useRef<THREE.Mesh>(null)
  const trail = useRef<THREE.Mesh>(null)
  const marker = useRef<THREE.Group>(null)
  const arcLine = useRef<THREE.Group>(null)
  const arc = getBallArc(play)

  const arcPoints = useMemo(() => {
    if (!arc) return [] as THREE.Vector3[]
    return Array.from({ length: 64 }, (_, i) => {
      const p = ballPosition(arc, (i / 63) * arc.T)
      return new THREE.Vector3(p.x, p.h, p.y)
    })
  }, [arc])

  const trailGeom = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const n = 24
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3))
    g.setAttribute('aFade', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n * 2 }, (_, i) => Math.floor(i / 2) / (n - 1))), 1))
    const idx: number[] = []
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    g.setIndex(idx)
    return g
  }, [])
  const trailMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: `attribute float aFade; varying float vF; void main(){ vF = aFade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `varying float vF; void main(){ float a = pow(clamp(vF, 0.0, 1.0), 1.6); gl_FragColor = vec4(vec3(1.0, 0.82, 0.55) * 4.0, a * 0.9); }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    [],
  )

  useFrame((state, dt) => {
    const t = getT()
    const b = ballAt(play, t)
    if (ball.current) {
      ball.current.position.set(b.x, b.h, b.y)
      if (arc && b.phase !== 'pre') {
        const tau = Math.min(b.tau, arc.T)
        const vx = (arc.x1 - arc.x0) / arc.T
        const vy = (arc.y1 - arc.y0) / arc.T
        const vh = arc.vz - 10.725 * tau
        ball.current.lookAt(b.x + vx, b.h + vh, b.y + vy)
      } else {
        ball.current.rotation.set(0, 0, 0)
      }
    }
    if (spin.current && b.phase === 'air') spin.current.rotation.z += dt * 40
    // Trail: last ~0.35 s of flight as a camera-facing ribbon.
    if (trail.current) {
      trail.current.visible = b.phase === 'air' && !!arc
      if (arc && b.phase === 'air') {
        const pos = trailGeom.attributes.position as THREE.BufferAttribute
        const n = pos.count / 2
        const cam = state.camera.position
        for (let i = 0; i < n; i++) {
          const tau = Math.max(0, b.tau - 0.35 * (1 - i / (n - 1)))
          const p = ballPosition(arc, tau)
          const p2 = ballPosition(arc, tau + 0.01)
          const dirv = _dir.set(p2.x - p.x, p2.h - p.h, p2.y - p.y).normalize()
          const toCam = _toCam.set(cam.x - p.x, cam.y - p.h, cam.z - p.y).normalize()
          const side = _side.crossVectors(dirv, toCam).normalize().multiplyScalar(0.09 * (i / (n - 1)))
          pos.setXYZ(i * 2, p.x + side.x, p.h + side.y, p.y + side.z)
          pos.setXYZ(i * 2 + 1, p.x - side.x, p.h - side.y, p.y - side.z)
        }
        pos.needsUpdate = true
        trailGeom.computeBoundingSphere()
      }
    }
    if (marker.current) {
      marker.current.visible = b.phase !== 'pre'
      const pulse = 1 + 0.12 * Math.sin(state.clock.elapsedTime * 4)
      marker.current.scale.setScalar(pulse)
    }
    if (arcLine.current) arcLine.current.visible = b.phase !== 'pre'
  })

  return (
    <>
      <group ref={ball}>
        <mesh ref={spin} castShadow scale={[0.105, 0.105, 0.17]}>
          <sphereGeometry args={[1, 20, 14]} />
          <meshStandardMaterial color="#6b3a1e" roughness={0.55} emissive="#3a1a08" emissiveIntensity={0.6} />
        </mesh>
      </group>
      <mesh ref={trail} geometry={trailGeom} material={trailMat} frustumCulled={false} />
      {arcPoints.length > 0 && (
        <group ref={arcLine}>
          <Line points={arcPoints} color="#ffd9a0" lineWidth={1.2} dashed dashSize={0.6} gapSize={0.5} transparent opacity={0.45} />
        </group>
      )}
      <group ref={marker} position={[play.meta.ball_land.x, 0.04, play.meta.ball_land.y]}>
        <mesh rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.55, 0.7, 48]} />
          <meshBasicMaterial color={new THREE.Color('#ffc46b').multiplyScalar(3)} toneMapped={false} transparent opacity={0.9} depthWrite={false} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2}>
          <ringGeometry args={[1.25, 1.32, 48]} />
          <meshBasicMaterial color={new THREE.Color('#ffc46b').multiplyScalar(2)} toneMapped={false} transparent opacity={0.5} depthWrite={false} />
        </mesh>
      </group>
    </>
  )
}
