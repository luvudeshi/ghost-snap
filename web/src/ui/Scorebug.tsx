import { AnimatePresence, motion } from 'framer-motion'
import type { PlayMeta } from '../data/types'
import { downDistance, quarterLabel, resultLabel } from '../lib/format'
import { KIT } from '../scene/players/teamStyle'
import './hud.css'

export type PlayPhase = 'pre' | 'air' | 'landed'

/**
 * Broadcast score bug: solid bar (no blur, so stadium boards behind it never bleed through),
 * offense and defense with kit stripes, quarter and clock, a yellow down-and-distance block
 * and a status flag that changes when the ball is thrown and when it lands.
 */
export function Scorebug({ meta, phase }: { meta: PlayMeta; phase: PlayPhase }) {
  const res = resultLabel(String(meta.pass_result))
  const status = phase === 'pre' ? 'Pre-throw' : phase === 'air' ? 'Ball in air' : res.label
  const tone = phase === 'landed' ? `res-${res.code}` : phase === 'air' ? 'air' : 'pre'
  return (
    <div className="bug" role="group" aria-label={`Score bug: ${meta.offense} offense, ${meta.defense} defense`}>
      <div className="bug-teams">
        <div className="bug-team" title={`Offense: ${meta.offense}`}>
          <i style={{ background: KIT.O.jersey }} />
          <span className="bug-abbr">{meta.offense}</span>
          <span className="bug-poss" role="img" aria-label="Has the ball" />
        </div>
        <div className="bug-team" title={`Defense: ${meta.defense}`}>
          <i style={{ background: KIT.D.jersey, boxShadow: `inset 0 0 0 2px ${KIT.D.helmet}` }} />
          <span className="bug-abbr">{meta.defense}</span>
        </div>
      </div>
      <div className="bug-clock">
        <span className="bug-q">{quarterLabel(meta.quarter).replace(' QTR', '')}</span>
        <span className="bug-time">{meta.game_clock}</span>
      </div>
      <div className="bug-down">{downDistance(meta)}</div>
      <div className={`bug-status ${tone}`} aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={status} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.2 }}>
            {status}
          </motion.span>
        </AnimatePresence>
      </div>
    </div>
  )
}
