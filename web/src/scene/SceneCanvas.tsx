import { Canvas, useFrame } from '@react-three/fiber'
import { Suspense, type ReactNode, useEffect } from 'react'
import * as THREE from 'three'
import { type Quality, useSettings } from '../state/store'
import { FpsProbe } from './FpsProbe'
import { PostFX } from './PostFX'
import { perf } from './shared'
import { NO_REFLECT_LAYER, Stadium } from './Stadium'
import { useAutoQuality } from './useAutoQuality'

const DPR: Record<Quality, [number, number]> = { high: [1, 1.5], medium: [1, 1.25], low: [1, 1] }

/**
 * Shared night-stadium canvas: renderer setup, stadium, post-processing.
 * `paused` stops the render loop entirely (frameloop "never") without
 * remounting the canvas, e.g. while a hero is scrolled off screen.
 */
export function SceneCanvas({
  children,
  cinematic = false,
  getCinematic,
  paused = false,
}: {
  children?: ReactNode
  cinematic?: boolean
  getCinematic: () => boolean
  paused?: boolean
}) {
  const quality = useSettings((s) => s.quality)
  const notice = useAutoQuality()
  // A paused canvas has no frame rate: clear the probe so the auto-quality guard ignores it.
  useEffect(() => {
    if (paused) {
      perf.fps = 0
      perf.frameMs = 0
    }
  }, [paused])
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
        frameloop={paused ? 'never' : 'always'}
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
