import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import * as THREE from 'three'
import { untrackedMaterial } from './players/teamStyle'

/**
 * Compiles every shader the play will need as soon as it mounts, so nothing
 * compiles mid-playback. Without it the ghosts, probability cloud, ball trail
 * and the "untracked" grey material all compiled on the first frame after the
 * throw: a 30+ ms hitch at the most important moment of the play.
 *
 * `compile` walks all objects (visible or not). It runs with a render target
 * bound because the scene is drawn into the post-processing buffer, which
 * selects a different shader variant (linear output) than the screen would.
 * With KHR_parallel_shader_compile the linking then finishes off the main thread.
 */
export function Warmup() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  useEffect(() => {
    let cancelled = false
    const id = window.setTimeout(() => {
      if (cancelled) return
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType })
      const prev = gl.getRenderTarget()
      gl.setRenderTarget(rt)
      try {
        gl.compile(scene, camera)
        // Twice: some materials (drei's dashed Line) add defines in
        // onBeforeCompile, so their final variant only exists on a second pass.
        gl.compile(scene, camera)
        // Real players switch to the shared grey material once they are no
        // longer tracked: compile that variant against one skinned mesh.
        let sample: THREE.SkinnedMesh | null = null
        scene.traverse((o) => {
          const m = o as THREE.SkinnedMesh
          if (!sample && m.isSkinnedMesh && (m.material as THREE.Material).type !== 'ShaderMaterial') sample = m
        })
        if (sample) {
          const mesh = sample as THREE.SkinnedMesh
          const own = mesh.material
          mesh.material = untrackedMaterial
          gl.compile(mesh, camera, scene)
          mesh.material = own
        }
      } finally {
        gl.setRenderTarget(prev)
        rt.dispose()
      }
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [gl, scene, camera])
  return null
}
