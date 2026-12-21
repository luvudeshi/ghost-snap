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

const LAYERS: Array<{ key: LayerKey; label: string; hint: string }> = [
  { key: 'showGhosts', label: 'Ghosts', hint: 'G — model’s league-average defenders' },
  { key: 'showRibbons', label: 'Ribbons', hint: 'R — trajectory trails' },
  { key: 'showCloud', label: 'Cloud', hint: 'C — probability cloud from model samples' },
  { key: 'cinematic', label: 'Cinematic', hint: 'Depth of field on the ball' },
]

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
  const phase = usePlayback((s): PlayPhase => (s.play ? ballAt(s.play, s.t).phase : 'pre'))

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

      {play && (
        <div className="overlay">
          <Scorebug meta={play.meta} phase={phase} />
          <PlayPicker
            plays={shown}
            current={currentId}
            onPick={(id) => navigate(`/theater/${id}${defender ? `?defender=${defender}` : ''}`)}
            filter={defender ? { label: `${defenderName} · ${shown.length} play${shown.length === 1 ? '' : 's'}`, onClear: () => navigate(`/theater/${currentId ?? ''}`) } : undefined}
          />

          <div className="toolbar">
            <div className="glass panel">
              <div className="seg" role="radiogroup" aria-label="Camera">
                {CAMERA_MODES.map((c, i) => (
                  <button key={c.id} role="radio" aria-checked={camera === c.id} title={`${i + 1} — ${c.hint}`} className={camera === c.id ? 'on' : ''} onClick={() => usePlayback.getState().setCamera(c.id)}>
                    {c.label}
                  </button>
                ))}
              </div>
              {camera === 'pov' && (
                <select className="select" value={povId ?? ''} onChange={(e) => usePlayback.getState().setPovId(Number(e.target.value))} aria-label="POV defender">
                  {defenders.map((d) => (
                    <option key={d.nfl_id} value={d.nfl_id}>
                      {d.position} · {d.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="row">
                {LAYERS.map((l) => (
                  <button key={l.key} className={`btn ${layers[l.key] ? 'on' : ''}`} title={l.hint} aria-pressed={layers[l.key]} onClick={() => usePlayback.getState().toggle(l.key)}>
                    {l.label}
                  </button>
                ))}
              </div>
              <div className="row">
                <QualityToggle />
                {showFps && <FpsChip />}
              </div>
            </div>
            <Legend />
          </div>

          <div className="lower-third glass">
            <span className="eyebrow">
              Week {play.meta.week ?? '—'} · Game {play.meta.game_id} · Play {play.meta.play_id}
            </span>
            <h2>{index.find((p) => p.id === currentId)?.title ?? 'Pass play'}</h2>
            <p>{play.meta.description}</p>
            <div className="chips">
              <span className="chip">Ball on {yardLine(play.meta.los_x)}</span>
              {play.meta.coverage && <span className="chip">{prettyEnum(play.meta.coverage)}</span>}
              {play.meta.route && <span className="chip">Route: {prettyEnum(play.meta.route)}</span>}
              {play.meta.yards_gained !== undefined && <span className="chip">{play.meta.yards_gained} yds</span>}
              {play.meta.epa !== undefined && <span className="chip">EPA {play.meta.epa >= 0 ? '+' : ''}{play.meta.epa.toFixed(2)}</span>}
            </div>
          </div>

          <Timeline play={play} />
        </div>
      )}
    </div>
  )
}
