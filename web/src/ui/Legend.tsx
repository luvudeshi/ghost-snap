import { GHOST_COLOR, KIT } from '../scene/players/teamStyle'

export function Legend() {
  return (
    <div className="legend glass">
      <span>
        <i style={{ background: KIT.O.ribbon }} /> Offense (tracked)
      </span>
      <span>
        <i style={{ background: KIT.D.ribbon }} /> Defense (tracked)
      </span>
      <span>
        <i style={{ background: GHOST_COLOR, boxShadow: `0 0 8px ${GHOST_COLOR}` }} /> Ghost: model’s league-average path
      </span>
      <span>
        <i style={{ background: 'linear-gradient(90deg,#0a3a50,#5fe9ff,#fff)' }} /> Where the model thinks they could be
      </span>
      <span>
        <i style={{ background: '#7c8796', opacity: 0.5 }} /> Not tracked after the throw
      </span>
    </div>
  )
}
