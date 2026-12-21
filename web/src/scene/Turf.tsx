import { MeshReflectorMaterial } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import type { Quality } from '../state/store'
import { TURF, bakeTurf, makeWetMap } from './turfBake'

const TEX_WIDTH: Record<Quality, number> = { high: 4096, medium: 2048, low: 2048 }

/** Painted turf plane with wet-look reflections (reflections off on low quality). */
export function Turf({ quality }: { quality: Quality }) {
  const gl = useThree((s) => s.gl)
  const map = useMemo(() => bakeTurf(gl, TEX_WIDTH[quality]), [gl, quality])
  const wet = useMemo(() => makeWetMap(), [])

  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(TURF.x1 - TURF.x0, TURF.y1 - TURF.y0, 1, 1)
    // After rotating -90° about X, local +Y points to world -Z; flip v so v grows with +Z (= data y).
    const uv = g.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    return g
  }, [])

  const center: [number, number, number] = [(TURF.x0 + TURF.x1) / 2, 0, (TURF.y0 + TURF.y1) / 2]

  return (
    <group>
      <mesh geometry={geometry} position={center} rotation-x={-Math.PI / 2} receiveShadow>
        {quality === 'low' ? (
          <meshStandardMaterial map={map} roughness={0.85} metalness={0} />
        ) : (
          <MeshReflectorMaterial
            map={map}
            roughnessMap={wet}
            resolution={quality === 'high' ? 1024 : 512}
            blur={quality === 'high' ? [320, 90] : [200, 60]}
            mixBlur={1}
            mixStrength={1.6}
            mixContrast={1.1}
            roughness={0.78}
            metalness={0.05}
            depthScale={0.6}
            minDepthThreshold={0.35}
            maxDepthThreshold={1.3}
            mirror={0.35}
            color="#ffffff"
          />
        )}
      </mesh>
      {/* Concrete apron under the stands. */}
      <mesh position={[60, -0.02, 26.67]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[420, 320]} />
        <meshStandardMaterial color="#0b0f14" roughness={0.95} />
      </mesh>
    </group>
  )
}
