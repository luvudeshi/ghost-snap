import { useFrame } from '@react-three/fiber'
import { Bloom, DepthOfField, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { useRef } from 'react'
import { damp } from '../lib/field'
import type { Quality } from '../state/store'
import { focusPoint } from './shared'

interface DofLike {
  bokehScale: number
}

/**
 * Post stack: screen-space ambient occlusion (N8AO), bloom, depth of field
 * (only during camera flights and in cinematic mode), ACES filmic tone mapping,
 * SMAA and a vignette. Lower qualities drop AO and DOF.
 */
export function PostFX({ quality, getCinematic }: { quality: Quality; getCinematic: () => boolean }) {
  const dof = useRef<DofLike | null>(null)
  useFrame((_, dt) => {
    if (!dof.current) return
    const target = getCinematic() ? 5 : 0
    dof.current.bokehScale += (target - dof.current.bokehScale) * damp(3, dt)
  })

  if (quality === 'low') {
    return (
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={0.95} luminanceSmoothing={0.2} intensity={0.8} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <Vignette offset={0.3} darkness={0.6} />
      </EffectComposer>
    )
  }
  return (
    <EffectComposer multisampling={0}>
      <N8AO halfRes aoRadius={1.6} distanceFalloff={0.8} intensity={quality === 'high' ? 2.6 : 2} quality={quality === 'high' ? 'medium' : 'performance'} />
      <Bloom mipmapBlur luminanceThreshold={0.92} luminanceSmoothing={0.18} intensity={quality === 'high' ? 1.05 : 0.85} radius={0.78} />
      <DepthOfField
        ref={dof as never}
        target={focusPoint}
        focusRange={12}
        bokehScale={0}
        resolutionScale={quality === 'high' ? 0.75 : 0.5}
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
      <Vignette offset={0.28} darkness={0.68} />
    </EffectComposer>
  )
}
