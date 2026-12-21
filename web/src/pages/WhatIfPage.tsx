import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { loadIndex, loadPlay } from '../data/loadPlay'
import type { PlayData } from '../data/types'
import { SceneCanvas } from '../scene/SceneCanvas'
import { type GhostView, type GizmoMode, WhatIfLab, throwState } from '../scene/whatif/WhatIfLab'
import { type WhatIfEditEvent, usePlayback, useWhatIf } from '../state/store'
import { FpsChip } from '../ui/FpsChip'
import { runWhatIf } from '../model/runWhatIf'
import { QualityToggle } from '../ui/QualityToggle'
import '../ui/hud.css'
import { suggestCloser } from '../lib/story'
import { deltasFromStats, formatPts } from '../lib/whatifDelta'
import type { PlayIndexEntry } from '../data/types'

const noCinematic = () => false

/**
 * Integration point for the model. Called after every finished drag/rotate.
 * The inference layer should compute new trajectories from `e.edits` and push
 * them with `useWhatIf.getState().setPrediction({...})` (status via setStatus).
 */
function handleEdit(e: WhatIfEditEvent, play: PlayData) {
  void runWhatIf(e, play)
}

export default function WhatIfPage() {
  const navigate = useNavigate()
  const [play, setPlay] = useState<PlayData | null>(usePlayback.getState().play)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<GizmoMode>('translate')
  const selectedId = useWhatIf((s) => s.selectedId)
  const log = useWhatIf((s) => s.log)
  const status = useWhatIf((s) => s.status)
  const statusMessage = useWhatIf((s) => s.statusMessage)
  const prediction = useWhatIf((s) => s.prediction)
  const edits = useWhatIf((s) => s.edits)
  const [view, setView] = useState<GhostView>('edited')

  useEffect(() => {
    useWhatIf.getState().reset()
    if (play) return
    loadIndex()
      .then((idx) => (idx[0] ? loadPlay(idx[0].id) : Promise.reject(new Error('no plays in index'))))
      .then(setPlay)
      .catch((e: Error) => setError(e.message))
  }, [play])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'w' || e.key === 'm') setMode('translate')
      if (e.key === 'e' || e.key === 'r') setMode('rotate')
      if (e.key === 'Escape') useWhatIf.getState().select(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const selected = play?.players.find((p) => p.nfl_id === selectedId)
  const nEdits = Object.keys(edits).length
  const modelled = play?.players.filter((p) => p.side === 'D' && p.predicted).length ?? 0
  // The play's index entry carries the precomputed Try-this preview (when the export has it).
  const [entry, setEntry] = useState<PlayIndexEntry | null>(null)
  useEffect(() => {
    if (!play) return
    let live = true
    const id = `${play.meta.game_id}_${play.meta.play_id}`
    loadIndex()
      .then((idx) => live && setEntry(idx.find((e) => e.id === id) ?? null))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [play])
  const preview = entry?.try_this && Number.isFinite(entry.try_this.dp_complete) ? entry.try_this : null
  const suggestion = useMemo(() => (play ? suggestCloser(play, 2, preview?.nfl_id) : null), [play, preview])
  const suggestedName = play?.players.find((p) => p.nfl_id === suggestion?.nfl_id)
  const metrics = prediction?.metrics ?? deltasFromStats(prediction?.stats)
  // A new prediction shows the edited ghosts.
  useEffect(() => {
    if (prediction) setView('edited')
  }, [prediction])

  /** The counterfactual test, made interactive: nearest modelled defender, 2 yd toward the catch point. */
  const tryThis = () => {
    if (!play || !suggestion) return
    const base = throwState(play, suggestion.nfl_id)
    if (!base) return
    const st = useWhatIf.getState()
    st.reset()
    const edit = { nfl_id: suggestion.nfl_id, x: suggestion.to[0], y: suggestion.to[1], o: base.o, x0: base.x, y0: base.y, o0: base.o }
    st.applyEdit(edit)
    st.select(suggestion.nfl_id)
    const { game_id, play_id, throw_frame } = play.meta
    const ev: WhatIfEditEvent = {
      playKey: `${game_id}_${play_id}`,
      game_id,
      play_id,
      frame: throw_frame,
      nfl_id: suggestion.nfl_id,
      kind: 'move',
      from: { x: base.x, y: base.y, o: base.o },
      to: { x: edit.x, y: edit.y, o: edit.o },
      edits: Object.values(useWhatIf.getState().edits),
    }
    st.pushLog(ev)
    handleEdit(ev, play)
  }

  const pc = prediction ? metrics.pComplete : undefined
  const busy = status === 'running'
  const pcTone = pc ? toneOf(pc.delta * 100, 0.05) : 'idle'
  const awaiting = nEdits > 0 && !prediction && !busy

  return (
    <div className="page">
      <SceneCanvas getCinematic={noCinematic}>{play && <WhatIfLab play={play} mode={mode} view={view} onEdit={(e) => handleEdit(e, play)} />}</SceneCanvas>
      {!play && <div className="status-center">{error ? `Could not load plays: ${error}` : 'Loading…'}</div>}
      {play && (
        <div className="overlay hud hud-lab">
          <aside className="lab" aria-label="What-If Lab">
            <div className={`lab-sec lab-intro ${prediction ? 'compact' : ''}`}>
              <h2 className="lab-title">Move a defender. Re-run the play.</h2>
              <p className="lab-lede">Frozen at the throw. Put a defender somewhere else and the model replays the ball in the air.</p>
            </div>

            <div className="lab-hero" aria-live="polite">
              <span className="lab-hero-label">Change in completion chance</span>
              <div className={`lab-big ${pcTone} ${busy ? 'busy' : ''}`}>
                <b>{pc ? signed(pc.delta * 100, 1) : '±0.0'}</b>
                <small>pts</small>
              </div>
              <p className="lab-verdict">
                {busy ? (
                  'Re-running the play…'
                ) : status === 'error' ? (
                  <>Could not re-run the play: {statusMessage}</>
                ) : pc ? (
                  <>
                    <b>{pcTone === 'good' ? 'Helps the defense.' : pcTone === 'bad' ? 'Hurts the defense.' : 'Barely changes it.'}</b> Completion chance is now{' '}
                    {(pc.value * 100).toFixed(1)}%, was {((pc.value - pc.delta) * 100).toFixed(1)}%.
                  </>
                ) : awaiting ? (
                  'Edit saved. Waiting for the model…'
                ) : (
                  'Nothing moved yet. Move a defender to see how the chance of a catch changes.'
                )}
              </p>
              {prediction && (metrics.epa || metrics.pInt) && (
                <div className="lab-sub">
                  {metrics.epa && (
                    <div>
                      <span>Expected points</span>
                      <b className={toneOf(metrics.epa.delta, 0.005)}>{signed(metrics.epa.delta, 2)}</b>
                      <em>now {signed(metrics.epa.value, 2)}</em>
                    </div>
                  )}
                  {metrics.pInt && (
                    <div>
                      <span>Interception chance</span>
                      <b className={toneOf(-metrics.pInt.delta * 100, 0.05)}>{signed(metrics.pInt.delta * 100, 1)}</b>
                      <em>pts, now {(metrics.pInt.value * 100).toFixed(1)}%</em>
                    </div>
                  )}
                </div>
              )}
              {prediction && !pc && prediction.stats && <StatList stats={prediction.stats} />}
            </div>

            <div className="lab-sec">
              {suggestion && (
                <button className="try" onClick={tryThis} disabled={busy}>
                  <span className="try-k">Try this</span>
                  <span className="try-d">
                    Move {suggestedName ? `${suggestedName.position} ${suggestedName.name}` : 'the nearest defender'} {suggestion.dist.toFixed(0)} yd toward the catch
                  </span>
                  {preview && preview.nfl_id === suggestion.nfl_id && <span className="try-p">Model preview: {formatPts(preview.dp_complete)} completion chance</span>}
                </button>
              )}
              <p className="lab-how">
                {suggestion ? 'Or click' : 'Click'} a defender in white and drag him. <kbd className="kbd">W</kbd> move, <kbd className="kbd">E</kbd> rotate,{' '}
                <kbd className="kbd">Esc</kbd> deselect.
              </p>
            </div>

            <div className="lab-sec">
              <div className="lab-row">
                <span className="ctl-label" id="tool-label">
                  Tool
                </span>
                <div className="seg seg-sm" role="radiogroup" aria-labelledby="tool-label">
                  <button role="radio" aria-checked={mode === 'translate'} className={mode === 'translate' ? 'on' : ''} onClick={() => setMode('translate')}>
                    Move
                  </button>
                  <button role="radio" aria-checked={mode === 'rotate'} className={mode === 'rotate' ? 'on' : ''} onClick={() => setMode('rotate')}>
                    Rotate
                  </button>
                </div>
              </div>
              {prediction && (
                <div className="lab-row">
                  <span className="ctl-label">Ghosts</span>
                  <div className="seg seg-sm" role="radiogroup" aria-label="Ghosts shown">
                    <button role="radio" aria-checked={view === 'edited'} className={view === 'edited' ? 'on' : ''} onClick={() => setView('edited')}>
                      Edited ghosts
                    </button>
                    <button role="radio" aria-checked={view === 'base'} className={view === 'base' ? 'on' : ''} onClick={() => setView('base')}>
                      Base
                    </button>
                  </div>
                </div>
              )}
              <div className="lab-row">
                <span className="ctl-label">Selected</span>
                <span className={`lab-sel ${selected ? '' : 'none'}`}>
                  {selected ? `${selected.position} ${selected.name}${selected.predicted ? '' : ' (not modelled)'}` : 'No one yet'}
                </span>
              </div>
              <div className="lab-row">
                <span className="ctl-label">Model</span>
                <span className={`lab-status ${status}`}>
                  <i aria-hidden="true" />
                  {STATUS[status]}
                  {awaiting ? ', waiting to re-run' : ''}
                </span>
              </div>
              {prediction && view === 'edited' && <p className="lab-note">Dashed cyan lines are the unedited ghost paths.</p>}
              {prediction?.note && <p className="lab-note">{prediction.note}</p>}
              {busy && statusMessage && <p className="lab-note">{statusMessage}</p>}
            </div>

            <div className="lab-sec">
              <details className="lab-details">
                <summary>Which defenders does the model move?</summary>
                <p className="lab-note">
                  <i className="ring-swatch" /> {modelled} defender{modelled === 1 ? ' is' : 's are'} <b>modelled</b>: the model predicts their paths while the ball is in the
                  air. The others (usually pass rushers) are context only, so moving them changes the inputs but not their own paths.
                </p>
              </details>
              {(prediction?.stats || log.length > 0) && (
                <details className="lab-details" style={{ marginTop: 10 }}>
                  <summary>Model numbers and edit log</summary>
                  {prediction?.stats && <StatList stats={prediction.stats} />}
                  {log.length > 0 && (
                    <div className="edit-list">
                      {log.map((e, i) => (
                        <div key={i}>
                          #{e.nfl_id} {e.kind} ({e.from.x.toFixed(1)}, {e.from.y.toFixed(1)}) to ({e.to.x.toFixed(1)}, {e.to.y.toFixed(1)}), facing {e.to.o.toFixed(0)}°
                        </div>
                      ))}
                    </div>
                  )}
                </details>
              )}
            </div>

            <div className="lab-sec lab-foot">
              <button className="btn" onClick={() => useWhatIf.getState().reset()} disabled={!nEdits && !prediction}>
                Reset edits
              </button>
              <button className="btn" onClick={() => navigate('/theater')}>
                Back to Theater
              </button>
              <QualityToggle />
              <FpsChip />
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

const STATUS: Record<string, string> = { idle: 'Idle', running: 'Running', ready: 'Ready', error: 'Error' }

const signed = (v: number, digits: number) => {
  const r = Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v
  return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${Math.abs(r).toFixed(digits)}`
}

/** Colour is from the defense's point of view: lower completion / EPA is good. */
const toneOf = (v: number, eps: number) => (Math.abs(v) < eps ? 'flat' : v < 0 ? 'good' : 'bad')

function StatList({ stats }: { stats: Record<string, string> }) {
  return (
    <dl className="lab-stats">
      {Object.entries(stats).map(([k, v]) => (
        <div key={k} style={{ display: 'contents' }}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}
