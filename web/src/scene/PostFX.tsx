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
 * (mounted only in cinematic mode, where it deepens further during camera
 * flights), ACES filmic tone mapping, SMAA and a vignette. Lower qualities drop
 * AO and DOF.
 */
export function PostFX({ quality, cinematic, getCinematic }: { quality: Quality; cinematic: boolean; getCinematic: () => boolean }) {
  const dof = useRef<DofLike | null>(null)
  useFrame((_, dt) => {
    if (!dof.current) return
    const target = getCinematic() ? 6 : 2.5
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
  const ao = <N8AO halfRes aoRadius={1.6} distanceFalloff={0.8} intensity={quality === 'high' ? 2.6 : 2} quality={quality === 'high' ? 'medium' : 'performance'} />
  const bloom = <Bloom mipmapBlur luminanceThreshold={0.92} luminanceSmoothing={0.18} intensity={quality === 'high' ? 1.05 : 0.85} radius={0.78} />
  if (cinematic) {
    return (
      <EffectComposer multisampling={0}>
        {ao}
        {bloom}
        <DepthOfField ref={dof as never} target={focusPoint} focusRange={14} bokehScale={0} resolutionScale={0.5} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <SMAA />
        <Vignette offset={0.24} darkness={0.75} />
      </EffectComposer>
    )
  }
  return (
    <EffectComposer multisampling={0}>
      {ao}
      {bloom}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
      <Vignette offset={0.28} darkness={0.68} />
    </EffectComposer>
  )
}
