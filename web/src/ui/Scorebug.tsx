import { AnimatePresence, motion } from 'framer-motion'
import type { PlayMeta } from '../data/types'
import { downDistance, quarterLabel, resultLabel } from '../lib/format'
import { KIT } from '../scene/players/teamStyle'

export type PlayPhase = 'pre' | 'air' | 'landed'

/** Glassy broadcast score bug: teams, quarter + clock, down & distance, live status. */
export function Scorebug({ meta, phase }: { meta: PlayMeta; phase: PlayPhase }) {
  const res = resultLabel(String(meta.pass_result))
  const status = phase === 'pre' ? 'Pre-throw' : phase === 'air' ? 'Ball in air' : res.label
  return (
    <motion.div className="scorebug glass" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
      <div className="sb-team">
        <span className="swatch" style={{ background: KIT.O.jersey }} />
        <div>
          <small>Offense</small>
          <div>{meta.offense}</div>
        </div>
      </div>
      <div className="sb-sep" />
      <div className="sb-team">
        <span className="swatch" style={{ background: KIT.D.helmet, boxShadow: `inset 0 0 0 1px ${KIT.D.jersey}` }} />
        <div>
          <small>Defense</small>
          <div>{meta.defense}</div>
        </div>
      </div>
      <div className="sb-sep" />
      <div className="sb-cell">
        <small>{quarterLabel(meta.quarter)}</small>
        {meta.game_clock}
      </div>
      <div className="sb-cell sb-down">
        <small>Down</small>
        {downDistance(meta)}
      </div>
      <div className="sb-cell sb-status">
        <small>Status</small>
        <AnimatePresence mode="wait">
          <motion.span
            key={status}
            className={phase === 'landed' ? `result-${res.code}` : undefined}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
          >
            {status}
          </motion.span>
        </AnimatePresence>
      </div>
    </motion.div>
  )
}
