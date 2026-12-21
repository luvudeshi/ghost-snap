import { useFrame } from '@react-three/fiber'
import { Bloom, DepthOfField, EffectComposer, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { useCallback, useRef } from 'react'
import { damp } from '../lib/field'
import type { Quality } from '../state/store'
import { focusPoint } from './shared'

interface DofLike {
  bokehScale: number
}

/**
 * Post stack: bloom, ACES filmic tone mapping, SMAA and a vignette; cinematic
 * mode adds depth of field (which deepens further during camera flights). Low
 * quality keeps bloom, tone mapping and the vignette only.
 *
 * Perf notes (M4, 1786x1495 px): screen-space AO (N8AO) cost ~2.8 ms a frame,
 * a third of the whole frame, and with transparent objects in the scene it
 * also re-rendered the scene twice more. Under night lighting at broadcast
 * distance its effect was not visible, so it is gone. DOF alone is ~4 ms, which
 * is why it only runs in cinematic mode.
 */
export function PostFX({ quality, cinematic, getCinematic }: { quality: Quality; cinematic: boolean; getCinematic: () => boolean }) {
  const dof = useRef<DofLike | null>(null)
  useFrame((_, dt) => {
    if (!dof.current) return
    const target = getCinematic() ? 6 : 2.5
    dof.current.bokehScale += (target - dof.current.bokehScale) * damp(3, dt)
  })
  // Dev-only handle for perf checks (window.__gsComposer.passes).
  const composerRef = useCallback((c: unknown) => {
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__gsComposer = c
  }, [])

  if (quality === 'low') {
    return (
      <EffectComposer ref={composerRef as never} multisampling={0} enableNormalPass={false}>
        <Bloom mipmapBlur luminanceThreshold={0.95} luminanceSmoothing={0.2} intensity={0.8} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <Vignette offset={0.3} darkness={0.6} />
      </EffectComposer>
    )
  }
  const bloom = <Bloom mipmapBlur luminanceThreshold={0.92} luminanceSmoothing={0.18} intensity={quality === 'high' ? 1.05 : 0.85} radius={0.78} />
  if (cinematic) {
    return (
      <EffectComposer ref={composerRef as never} multisampling={0} enableNormalPass={false}>
        {bloom}
        <DepthOfField ref={dof as never} target={focusPoint} focusRange={14} bokehScale={0} resolutionScale={0.5} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <SMAA />
        <Vignette offset={0.24} darkness={0.75} />
      </EffectComposer>
    )
  }
  return (
    <EffectComposer ref={composerRef as never} multisampling={0} enableNormalPass={false}>
      {bloom}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
      <Vignette offset={0.28} darkness={0.68} />
    </EffectComposer>
  )
}
