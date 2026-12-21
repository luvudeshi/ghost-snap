import { Canvas, useFrame } from '@react-three/fiber'
import { Suspense, type ReactNode } from 'react'
import * as THREE from 'three'
import { type Quality, useSettings } from '../state/store'
import { FpsProbe } from './FpsProbe'
import { PostFX } from './PostFX'
import { NO_REFLECT_LAYER, Stadium } from './Stadium'
import { useAutoQuality } from './useAutoQuality'

const DPR: Record<Quality, [number, number]> = { high: [1, 1.5], medium: [1, 1.25], low: [1, 1] }

/** Shared night-stadium canvas: renderer setup, stadium, post-processing. */
export function SceneCanvas({ children, cinematic = false, getCinematic }: { children?: ReactNode; cinematic?: boolean; getCinematic: () => boolean }) {
  const quality = useSettings((s) => s.quality)
  const notice = useAutoQuality()
  return (
    <>
      {notice && (
        <div className="auto-q glass" role="status">
          {notice}
        </div>
      )}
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
        <CameraLayers />
        <Suspense fallback={null}>
          <Stadium quality={quality} />
          {children}
          <PostFX quality={quality} cinematic={cinematic} getCinematic={getCinematic} />
        </Suspense>
        <FpsProbe />
      </Canvas>
    </>
  )
}

/** The main camera also sees the layer that the turf reflection skips. */
function CameraLayers() {
  useFrame(({ camera }) => {
    if (!camera.layers.isEnabled(NO_REFLECT_LAYER)) camera.layers.enable(NO_REFLECT_LAYER)
  })
  return null
}
