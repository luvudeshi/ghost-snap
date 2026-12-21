import { useEffect, useState } from 'react'
import { autoQualityStep, lowerQuality } from '../lib/autoQuality'
import { useSettings } from '../state/store'
import { perf } from './shared'

const DONE_KEY = 'ghostsnap.autoq.done'
const WARMUP_MS = 2500

const sessionDone = () => {
  try {
    return sessionStorage.getItem(DONE_KEY) === '1'
  } catch {
    return true
  }
}
const markDone = () => {
  try {
    sessionStorage.setItem(DONE_KEY, '1')
  } catch {
    /* ignore */
  }
}

/**
 * Once per session (and never after the user picks a quality), watch the frame
 * rate after load; under 40 fps for 3 s steps quality down a level. Returns a
 * notice to show when it did.
 */
export function useAutoQuality(): string | null {
  const quality = useSettings((s) => s.quality)
  const manual = useSettings((s) => s.manualQuality)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (manual || sessionDone()) return
    let st = { lowFor: 0, goodFor: 0 }
    let lastRaf = performance.now()
    let raf = 0
    const onRaf = (t: number) => {
      lastRaf = t
      raf = requestAnimationFrame(onRaf)
    }
    raf = requestAnimationFrame(onRaf)
    let timer = 0
    const start = window.setTimeout(() => {
      timer = window.setInterval(() => {
        const now = performance.now()
        // rAF gaps over 250 ms mean the page is hidden or throttled, not slow.
        const throttled = document.hidden || now - lastRaf > 250
        const r = autoQualityStep(st, quality, perf.fps, 0.25, throttled)
        st = r.state
        if (r.action === 'downgrade') {
          const next = lowerQuality(quality)
          setNotice(`Running at ${perf.fps.toFixed(0)} fps, so graphics switched to ${next === 'medium' ? 'Medium' : 'Low'}. You can change it any time.`)
          useSettings.getState().setQuality(next, 'auto')
          if (next === 'low') markDone()
        } else if (r.action === 'done') markDone()
      }, 250)
    }, WARMUP_MS)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(start)
      clearInterval(timer)
    }
  }, [quality, manual])

  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(id)
  }, [notice])
  return notice
}
