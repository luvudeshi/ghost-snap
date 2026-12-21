import { type Quality, useSettings } from '../state/store'
import './hud.css'

const LABEL: Record<Quality, string> = { high: 'High', medium: 'Med', low: 'Low' }

export function QualityToggle() {
  const quality = useSettings((s) => s.quality)
  const setQuality = useSettings((s) => s.setQuality)
  return (
    <div className="seg seg-sm" role="radiogroup" aria-label="Graphics quality">
      {(['high', 'medium', 'low'] as Quality[]).map((q) => (
        <button key={q} role="radio" aria-checked={q === quality} className={q === quality ? 'on' : ''} onClick={() => setQuality(q)}>
          {LABEL[q]}
        </button>
      ))}
    </div>
  )
}
