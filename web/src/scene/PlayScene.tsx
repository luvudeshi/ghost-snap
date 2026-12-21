import type { ThreeEvent } from '@react-three/fiber'
import { useMemo } from 'react'
import type { PlayData } from '../data/types'
import { Ball } from './Ball'
import { ProbabilityCloud } from './ProbabilityCloud'
import { Ribbons } from './Ribbons'
import { Warmup } from './Warmup'
import { Athlete, type PoseOverride } from './players/Athlete'
import { GHOST_COLOR, KIT } from './players/teamStyle'

export interface Layers {
  ghosts: boolean
  ribbons: boolean
  /** Tracked-player ribbons (default: same as `ribbons`). */
  realRibbons?: boolean
  cloud: boolean
}

export interface PlaySceneProps {
  play: PlayData
  getT: () => number
  /** Time for the real (tracked) players; defaults to `getT`. What-If freezes them at the throw. */
  getRealT?: () => number
  getLayers: () => Layers
  /** Player hidden from view (e.g. the defender whose eyes the POV camera uses). */
  getHiddenId?: () => number | null
  getOverride?: (id: number) => PoseOverride | undefined
  selectable?: (id: number) => boolean
  highlightOf?: (id: number) => 'selected' | 'hover' | null
  onSelect?: (id: number, e: ThreeEvent<MouseEvent>) => void
  onHover?: (id: number | null) => void
}

const RIBBON_COLORS = { O: KIT.O.ribbon, D: KIT.D.ribbon, ghost: GHOST_COLOR }

/** Everything that belongs to one play: players, ghosts, ribbons, cloud and ball. */
export function PlayScene(props: PlaySceneProps) {
  const { play, getT, getRealT, getLayers, getHiddenId, getOverride, selectable, highlightOf, onSelect, onHover } = props

  // Sigma per ghost frame: from the export when present, otherwise from the samples.
  const sigmas = useMemo(() => {
    const out: Record<string, number[]> = { ...(play.ghost_sigma ?? {}) }
    if (play.ghosts && play.samples?.length) {
      for (const [id, g] of Object.entries(play.ghosts)) {
        if (out[id]) continue
        out[id] = g.map((pt, k) => {
          let v = 0
          let n = 0
          for (const s of play.samples!) {
            const q = s[id]?.[k]
            if (!q) continue
            v += (q[0] - pt[0]) ** 2 + (q[1] - pt[1]) ** 2
            n++
          }
          return n ? Math.sqrt(v / (2 * n)) : 0
        })
      }
    }
    return out
  }, [play])

  return (
    <group>
      {play.players.map((p) => (
        <Athlete
          key={`real-${p.nfl_id}`}
          play={play}
          player={p}
          variant="real"
          getT={getRealT ?? getT}
          getVisible={() => getHiddenId?.() !== p.nfl_id}
          getOverride={getOverride ? () => getOverride(p.nfl_id) : undefined}
          highlight={highlightOf?.(p.nfl_id) ?? null}
          onSelect={selectable?.(p.nfl_id) ? onSelect : undefined}
          onHover={selectable?.(p.nfl_id) ? onHover : undefined}
        />
      ))}
      {play.ghosts &&
        play.players
          .filter((p) => play.ghosts?.[String(p.nfl_id)])
          .map((p) => (
            <Athlete
              key={`ghost-${p.nfl_id}`}
              play={play}
              player={p}
              variant="ghost"
              ghost={play.ghosts![String(p.nfl_id)]}
              sigma={sigmas[String(p.nfl_id)]}
              getT={getT}
              getVisible={() => getLayers().ghosts}
            />
          ))}
      <Ribbons
        play={play}
        getT={getT}
        colors={RIBBON_COLORS}
        getVisible={() => {
          const l = getLayers()
          return { real: l.realRibbons ?? l.ribbons, ghost: l.ribbons && l.ghosts }
        }}
      />
      <ProbabilityCloud play={play} getT={getT} getVisible={() => getLayers().cloud} />
      <Ball play={play} getT={getT} />
      <Warmup />
    </group>
  )
}
