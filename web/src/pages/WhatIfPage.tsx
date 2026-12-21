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
import { suggestCloser } from '../lib/story'
import { type Delta, deltasFromStats, formatPts } from '../lib/whatifDelta'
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

  return (
    <div className="page">
      <SceneCanvas getCinematic={noCinematic}>{play && <WhatIfLab play={play} mode={mode} view={view} onEdit={(e) => handleEdit(e, play)} />}</SceneCanvas>
      {!play && <div className="status-center">{error ? `Could not load plays: ${error}` : 'Loading…'}</div>}
      {play && (
        <div className="overlay">
          <div className="whatif-panel glass">
            <span className="eyebrow">What-If Lab · frozen at the throw</span>
            <h2>Move a defender. Re-run the play.</h2>
            <p>
              Click a defender (white kit), then drag the gizmo on the turf. <span className="kbd">W</span> move · <span className="kbd">E</span> rotate · <span className="kbd">Esc</span> deselect.
            </p>
            <p className="modelled-note">
              <i className="ring-swatch" /> {modelled} defender{modelled === 1 ? ' is' : 's are'} <b>modelled</b>: the model predicts their paths while the ball is in the air. The
              others (usually pass rushers) are context only, so moving them changes the inputs but not their own paths.
            </p>
            {suggestion && (
              <button className="btn primary try-btn" onClick={tryThis} disabled={status === 'running'}>
                <span>
                  Try this: move {suggestedName ? `${suggestedName.position} ${suggestedName.name}` : 'the nearest defender'} {suggestion.dist.toFixed(0)} yd toward the catch
                </span>
                {preview && preview.nfl_id === suggestion.nfl_id && (
                  <span className={`try-preview ${preview.dp_complete < 0 ? 'good' : 'bad'}`}>P(complete) {formatPts(preview.dp_complete)}</span>
                )}
              </button>
            )}
            {prediction && (metrics.pComplete || metrics.epa) && (
              <div className="delta-block">
                {metrics.pComplete && <DeltaStat label="P(complete)" d={metrics.pComplete} pct />}
                {metrics.epa && <DeltaStat label="Expected EPA" d={metrics.epa} />}
                <small>Change vs the unedited play. Green helps the defense.</small>
              </div>
            )}
            {prediction && (
              <div className="seg" role="radiogroup" aria-label="Ghosts shown">
                <button role="radio" aria-checked={view === 'edited'} className={view === 'edited' ? 'on' : ''} onClick={() => setView('edited')}>
                  Edited ghosts
                </button>
                <button role="radio" aria-checked={view === 'base'} className={view === 'base' ? 'on' : ''} onClick={() => setView('base')}>
                  Base
                </button>
              </div>
            )}
            {prediction && view === 'edited' && <p className="fine-note">Dashed cyan lines are the unedited ghost paths.</p>}
            <div className="seg">
              <button className={mode === 'translate' ? 'on' : ''} onClick={() => setMode('translate')}>
                Move
              </button>
              <button className={mode === 'rotate' ? 'on' : ''} onClick={() => setMode('rotate')}>
                Rotate
              </button>
            </div>
            <div>
              <span className="eyebrow">Selected</span>
              <div style={{ marginTop: 4 }}>{selected ? `${selected.position} · ${selected.name}${selected.predicted ? '' : ' (not modelled)'}` : '—'}</div>
            </div>
            <div>
              <span className="eyebrow">
                Model · {status}
                {nEdits > 0 && !prediction && status !== 'running' ? ' · awaiting re-simulation' : ''}
              </span>
              {statusMessage && <p>{statusMessage}</p>}
              {prediction?.stats && (
                <div className="edit-list" style={{ marginTop: 6 }}>
                  {Object.entries(prediction.stats).map(([k, v]) => (
                    <div key={k}>
                      {k}: <b style={{ color: 'var(--ink)' }}>{v}</b>
                    </div>
                  ))}
                </div>
              )}
              {prediction?.note && <p>{prediction.note}</p>}
            </div>
            {log.length > 0 && (
              <div>
                <span className="eyebrow">Edits</span>
                <div className="edit-list">
                  {log.map((e, i) => (
                    <div key={i}>
                      #{e.nfl_id} {e.kind} ({e.from.x.toFixed(1)}, {e.from.y.toFixed(1)}) → ({e.to.x.toFixed(1)}, {e.to.y.toFixed(1)}) o {e.to.o.toFixed(0)}°
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => useWhatIf.getState().reset()}>
                Reset edits
              </button>
              <button className="btn" onClick={() => navigate('/theater')}>
                Back to Theater
              </button>
            </div>
            <div className="row" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <QualityToggle />
              <FpsChip />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Big signed delta; colour is from the defense's point of view (lower completion / EPA = good). */
function DeltaStat({ label, d, pct }: { label: string; d: Delta; pct?: boolean }) {
  const v = pct ? d.delta * 100 : d.delta
  const tone = Math.abs(v) < (pct ? 0.05 : 0.005) ? 'flat' : v < 0 ? 'good' : 'bad'
  const sign = v > 0 ? '+' : v < 0 ? '−' : '±'
  return (
    <div className={`delta ${tone}`}>
      <span className="eyebrow">Δ {label}</span>
      <b>
        {sign}
        {Math.abs(v).toFixed(pct ? 1 : 2)}
        {pct ? ' pts' : ''}
      </b>
      <small>now {pct ? `${(d.value * 100).toFixed(1)}%` : `${d.value >= 0 ? '+' : ''}${d.value.toFixed(2)}`}</small>
    </div>
  )
}
