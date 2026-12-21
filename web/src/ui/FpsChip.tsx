import { useEffect, useState } from 'react'
import { perf } from '../scene/shared'

export function FpsChip() {
  const [fps, setFps] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setFps(perf.fps), 500)
    return () => clearInterval(id)
  }, [])
  return (
    <span className="fps" data-testid="fps">
      <b style={{ color: fps >= 55 ? 'var(--good)' : fps >= 30 ? 'var(--gold)' : 'var(--bad)' }}>{fps.toFixed(0)}</b> fps
    </span>
  )
}
