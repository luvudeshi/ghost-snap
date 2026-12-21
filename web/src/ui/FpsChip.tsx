import { useEffect, useRef } from 'react'
import { perf } from '../scene/shared'
import './hud.css'

/** Live frame rate, written straight to the DOM twice a second (no React re-renders). */
export function FpsChip() {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const tick = () => {
      const el = ref.current
      if (!el) return
      const fps = perf.fps
      el.textContent = fps.toFixed(0)
      el.dataset.tone = fps >= 55 ? 'good' : fps >= 30 ? 'ok' : 'bad'
    }
    tick()
    const id = setInterval(tick, 500)
    return () => clearInterval(id)
  }, [])
  return (
    <span className="fps" data-testid="fps" title="Frames per second">
      <b ref={ref}>0</b> fps
    </span>
  )
}
