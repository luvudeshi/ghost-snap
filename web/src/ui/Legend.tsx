import { GHOST_COLOR, KIT } from '../scene/players/teamStyle'
import './hud.css'

/** Colour key for the 3D scene. */
export function Legend() {
  return (
    <ul className="key" aria-label="Colour key">
      <li>
        <i style={{ background: KIT.O.ribbon }} /> Offense, tracked
      </li>
      <li>
        <i style={{ background: KIT.D.ribbon }} /> Defense, tracked
      </li>
      <li>
        <i style={{ background: GHOST_COLOR, boxShadow: `0 0 6px ${GHOST_COLOR}` }} /> Ghost: where a typical defender runs
      </li>
      <li>
        <i style={{ background: 'linear-gradient(90deg,#0a3a50,#5fe9ff,#fff)' }} /> Cloud: where he could be
      </li>
      <li>
        <i style={{ background: '#7c8796', opacity: 0.6 }} /> Not tracked after the throw
      </li>
    </ul>
  )
}
