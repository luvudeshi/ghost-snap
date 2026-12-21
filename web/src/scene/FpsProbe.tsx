import { advance, useFrame, useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import { usePlayback } from '../state/store'
import { useRef } from 'react'
import { perf } from './shared'

/** Measures frame rate over half-second windows into the shared `perf` object. */
export function FpsProbe() {
  const acc = useRef({ frames: 0, time: 0 })
  const gl = useThree((s) => s.gl)
  const get = useThree((s) => s.get)
  // Dev-only hooks for automated checks: force-render N frames and time them
  // (works even when the page is in a background tab where rAF is throttled).
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as Record<string, unknown>
    w.__gs = {
      playback: usePlayback,
      get,
      cpu: (n = 60) => {
        let ts = performance.now()
        const t0 = performance.now()
        const st = get()
        for (let i = 0; i < n; i++) {
          ts += 1000 / 60
          for (const sub of (st.internal.subscribers as Array<{ ref: { current: (s: unknown, d: number) => void } }>)) sub.ref.current(st, 1 / 60)
        }
        return +((performance.now() - t0) / n).toFixed(2)
      },
      bench: (n = 60) => {
        const ctx = gl.getContext()
        const px = new Uint8Array(4)
        let ts = performance.now()
        advance(ts)
        ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px)
        const t0 = performance.now()
        for (let i = 0; i < n; i++) {
          ts += 1000 / 60
          advance(ts)
        }
        ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px)
        const ms = (performance.now() - t0) / n
        return { msPerFrame: +ms.toFixed(2), fps: +(1000 / ms).toFixed(1), drawCalls: gl.info.render.calls, triangles: gl.info.render.triangles }
      },
    }
    return () => {
      delete w.__gs
    }
  }, [gl, get])
  useFrame((_, dt) => {
    const a = acc.current
    // A long gap means the loop was paused or the tab hidden: start a fresh window.
    if (dt > 0.25) {
      a.frames = 0
      a.time = 0
      return
    }
    a.frames++
    a.time += dt
    if (a.time >= 0.5) {
      perf.fps = a.frames / a.time
      perf.frameMs = (a.time / a.frames) * 1000
      a.frames = 0
      a.time = 0
    }
  })
  return null
}
