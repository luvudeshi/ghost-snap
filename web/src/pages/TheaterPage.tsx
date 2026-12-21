import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useShallow } from 'zustand/react/shallow'
import type { PlayIndexEntry } from '../data/types'
import { loadIndex, loadPlay } from '../data/loadPlay'
import { ballAt } from '../lib/ballState'
import { CAMERA_MODES } from '../lib/cameraMath'
import { prettyEnum, yardLine } from '../lib/format'
import { CameraRig } from '../scene/CameraRig'
import { PlaybackClock } from '../scene/PlaybackClock'
import { PlayScene } from '../scene/PlayScene'
import { SceneCanvas } from '../scene/SceneCanvas'
import { type LayerKey, usePlayback, useSettings } from '../state/store'
import { FpsChip } from '../ui/FpsChip'
import { Legend } from '../ui/Legend'
import { PlayPicker } from '../ui/PlayPicker'
import { QualityToggle } from '../ui/QualityToggle'
import { type PlayPhase, Scorebug } from '../ui/Scorebug'
import { Timeline } from '../ui/Timeline'
import '../ui/hud.css'

const getT = () => usePlayback.getState().t
const getLayers = () => {
  const s = usePlayback.getState()
  return { ghosts: s.showGhosts, ribbons: s.showRibbons, cloud: s.showCloud && s.showGhosts }
}
const getHiddenId = () => {
  const s = usePlayback.getState()
  return s.camera === 'pov' ? s.povId : null
}
const getCinematic = () => {
  const s = usePlayback.getState()
  return s.flying || s.cinematic
}

const LAYERS: Array<{ key: LayerKey; label: string; hint: string; kbd?: string; swatch: string }> = [
  { key: 'showGhosts', label: 'Ghosts', hint: 'G: the model’s league-average defenders', kbd: 'G', swatch: 'sw-ghost' },
  { key: 'showRibbons', label: 'Ribbons', hint: 'R: trails of where everyone ran', kbd: 'R', swatch: 'sw-trail' },
  { key: 'showCloud', label: 'Cloud', hint: 'C: where the model thinks they could be', kbd: 'C', swatch: 'sw-cloud' },
  { key: 'cinematic', label: 'Cinematic', hint: 'Depth of field on the ball', swatch: 'sw-cine' },
]

/** "(:53) (Shotgun) T.Taylor pass short left to W.Robinson to LA 46 for 7 yards (C.Rozeboom)." → the play itself. */
function headline(desc: string): string {
  const s = desc
    .replace(/^(\s*\([^)]*\)\s*)+/, '')
    .replace(/(\s*\([^)]*\)\s*\.?\s*)+$/, '')
    .replace(/\.\s*$/, '')
    .trim()
  return s || desc
}

const wideScreen = () => typeof window !== 'undefined' && !!window.matchMedia?.('(min-width: 761px)').matches

export default function TheaterPage() {
  const { playId } = useParams()
  const navigate = useNavigate()
  // ?defender=<nfl_id> (from the Ghost Leaderboard) limits the picker to that defender's plays.
  const [search] = useSearchParams()
  const defender = Number(search.get('defender')) || null
  const [index, setIndex] = useState<PlayIndexEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const play = usePlayback((s) => s.play)
  const currentId = usePlayback((s) => s.playId)
  const camera = usePlayback((s) => s.camera)
  const povId = usePlayback((s) => s.povId)
  const layers = usePlayback(useShallow((s) => ({ showGhosts: s.showGhosts, showRibbons: s.showRibbons, showCloud: s.showCloud, cinematic: s.cinematic })))
  const showFps = useSettings((s) => s.showFps)
  // Runs on every playback tick but only re-renders when the phase flips; skip the ball maths before the throw.
  const phase = usePlayback((s): PlayPhase => (!s.play || s.t <= s.play.meta.throw_frame ? 'pre' : ballAt(s.play, s.t).phase))

  useEffect(() => {
    loadIndex()
      .then(setIndex)
      .catch((e: Error) => setError(e.message))
  }, [])

  const shown = useMemo(() => (defender ? index.filter((e) => e.defender_ids?.includes(defender)) : index), [index, defender])
  const firstShown = shown[0]?.id

  // Load the requested play (or the first one) whenever the route changes.
  useEffect(() => {
    const id = playId ?? (defender ? firstShown : undefined) ?? usePlayback.getState().playId ?? index[0]?.id
    if (!id || id === usePlayback.getState().playId) return
    let live = true
    loadPlay(id)
      .then((p) => live && usePlayback.getState().setPlay(id, p))
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [playId, index, defender, firstShown])

  // Coming from the leaderboard: make that defender the POV camera's subject.
  useEffect(() => {
    if (defender && play?.players.some((p) => p.nfl_id === defender && p.side === 'D')) usePlayback.getState().setPovId(defender)
  }, [play, defender])
  const defenderName = defender ? (play?.players.find((p) => p.nfl_id === defender)?.name ?? `Defender ${defender}`) : null

  // Keyboard: space play/pause, arrows step, 1–4 cameras, G/R/C layers.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return
      const s = usePlayback.getState()
      if (e.code === 'Space') {
        e.preventDefault()
        s.togglePlaying()
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (!s.play) return
        s.setPlaying(false)
        const step = e.key === 'ArrowRight' ? 1 : -1
        s.setT(Math.min(Math.max(Math.round(s.t) + step, 0), s.play.num_frames - 1))
      } else if (/^[1-4]$/.test(e.key)) {
        s.setCamera(CAMERA_MODES[Number(e.key) - 1].id)
      } else if (e.key === 'g') s.toggle('showGhosts')
      else if (e.key === 'r') s.toggle('showRibbons')
      else if (e.key === 'c') s.toggle('showCloud')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const defenders = play?.players.filter((p) => p.side === 'D') ?? []
  const [ctlOpen, setCtlOpen] = useState(wideScreen)
  const m = play?.meta
  const gain = m?.yards_gained

  return (
    <div className="page">
      <SceneCanvas cinematic={layers.cinematic} getCinematic={getCinematic}>
        {play && (
          <>
            <PlaybackClock />
            <CameraRig play={play} getT={getT} />
            <PlayScene key={currentId ?? ''} play={play} getT={getT} getLayers={getLayers} getHiddenId={getHiddenId} />
          </>
        )}
      </SceneCanvas>

      {!play && <div className="status-center">{error ? `Could not load plays: ${error}` : 'Loading stadium…'}</div>}

      {play && m && (
        <div className="overlay hud hud-theater">
          <div className="hud-bug">
            <Scorebug meta={m} phase={phase} />
          </div>

          <div className="hud-list">
            <PlayPicker
              plays={shown}
              current={currentId}
              onPick={(id) => navigate(`/theater/${id}${defender ? `?defender=${defender}` : ''}`)}
              filter={
                defender
                  ? { label: `${defenderName}: ${shown.length} play${shown.length === 1 ? '' : 's'}`, onClear: () => navigate(`/theater/${currentId ?? ''}`) }
                  : undefined
              }
            />
          </div>

          <section className={`ctl ${ctlOpen ? 'open' : ''}`} aria-label="View controls">
            <button className="ctl-toggle" aria-expanded={ctlOpen} aria-controls="ctl-body" onClick={() => setCtlOpen((o) => !o)}>
              <span>View</span>
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <path d="M3 4.5 6 7.5 9 4.5" />
              </svg>
            </button>
            <div className="ctl-body" id="ctl-body">
              <div className="ctl-group">
                <span className="ctl-label" id="cam-label">
                  Camera
                </span>
                <div className="seg seg-fill" role="radiogroup" aria-labelledby="cam-label">
                  {CAMERA_MODES.map((c, i) => (
                    <button
                      key={c.id}
                      role="radio"
                      aria-checked={camera === c.id}
                      title={`${i + 1}: ${c.hint}`}
                      aria-label={c.label}
                      className={camera === c.id ? 'on' : ''}
                      onClick={() => usePlayback.getState().setCamera(c.id)}
                    >
                      {c.id === 'pov' ? 'POV' : c.label}
                    </button>
                  ))}
                </div>
                {camera === 'pov' && (
                  <select className="select" value={povId ?? ''} onChange={(e) => usePlayback.getState().setPovId(Number(e.target.value))} aria-label="POV defender">
                    {defenders.map((d) => (
                      <option key={d.nfl_id} value={d.nfl_id}>
                        {d.position} {d.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="ctl-group">
                <span className="ctl-label">Layers</span>
                <div className="ctl-layers">
                  {LAYERS.map((l) => (
                    <button key={l.key} className={`tog ${layers[l.key] ? 'on' : ''}`} title={l.hint} aria-pressed={layers[l.key]} onClick={() => usePlayback.getState().toggle(l.key)}>
                      <i className={l.swatch} aria-hidden="true" />
                      <span>{l.label}</span>
                      {l.kbd && (
                        <kbd className="kbd" aria-hidden="true">
                          {l.kbd}
                        </kbd>
                      )}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ctl-group ctl-row">
                <span className="ctl-label">Quality</span>
                <QualityToggle />
                {showFps && <FpsChip />}
              </div>
              <div className="ctl-group ctl-key">
                <Legend />
              </div>
            </div>
          </section>

          <section className="l3" aria-label="This play" key={currentId ?? ''}>
            <div className="l3-tag">{m.week ? `Week ${m.week}` : 'Replay'}</div>
            <div className="l3-main">
              <h2 title={m.description}>{headline(m.description)}</h2>
              <dl className="l3-facts">
                <div>
                  <dt>Ball on</dt>
                  <dd>{yardLine(m.los_x)}</dd>
                </div>
                {m.coverage && (
                  <div>
                    <dt>Coverage</dt>
                    <dd>{prettyEnum(m.coverage)}</dd>
                  </div>
                )}
                {m.route && (
                  <div>
                    <dt>Route</dt>
                    <dd>{prettyEnum(m.route)}</dd>
                  </div>
                )}
                {gain !== undefined && (
                  <div>
                    <dt>Gain</dt>
                    <dd>
                      {gain} yd{Math.abs(gain) === 1 ? '' : 's'}
                    </dd>
                  </div>
                )}
                {m.epa !== undefined && (
                  <div>
                    <dt>EPA</dt>
                    <dd className={m.epa >= 0 ? 'pos' : 'neg'}>
                      {m.epa >= 0 ? '+' : '−'}
                      {Math.abs(m.epa).toFixed(2)}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          </section>

          <div className="hud-tl">
            <Timeline play={play} />
          </div>
        </div>
      )}
    </div>
  )
}
