import { type Quality, useSettings } from '../state/store'

export function QualityToggle() {
  const quality = useSettings((s) => s.quality)
  const setQuality = useSettings((s) => s.setQuality)
  return (
    <div className="seg" role="radiogroup" aria-label="Graphics quality">
      {(['high', 'medium', 'low'] as Quality[]).map((q) => (
        <button key={q} role="radio" aria-checked={q === quality} className={q === quality ? 'on' : ''} onClick={() => setQuality(q)}>
          {q === 'medium' ? 'Med' : q}
        </button>
      ))}
    </div>
  )
}
