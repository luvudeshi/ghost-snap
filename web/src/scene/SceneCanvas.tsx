import { Canvas } from '@react-three/fiber'
import { Suspense, type ReactNode } from 'react'
import * as THREE from 'three'
import { type Quality, useSettings } from '../state/store'
import { FpsProbe } from './FpsProbe'
import { PostFX } from './PostFX'
import { Stadium } from './Stadium'

const DPR: Record<Quality, [number, number]> = { high: [1, 2], medium: [1, 1.5], low: [1, 1] }

/** Shared night-stadium canvas: renderer setup, stadium, post-processing. */
export function SceneCanvas({ children, getCinematic }: { children?: ReactNode; getCinematic: () => boolean }) {
  const quality = useSettings((s) => s.quality)
  return (
    <Canvas
      key={quality}
      className="scene-canvas"
      shadows={quality === 'low' ? false : 'percentage'}
      dpr={DPR[quality]}
      flat
      gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }}
      camera={{ position: [60, 40, 140], fov: 28, near: 0.25, far: 1500 }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.NoToneMapping
      }}
    >
      <Suspense fallback={null}>
        <Stadium quality={quality} />
        {children}
        <PostFX quality={quality} getCinematic={getCinematic} />
      </Suspense>
      <FpsProbe />
    </Canvas>
  )
}
