import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { loadIndex, loadPlay } from '../data/loadPlay'
import type { PlayData } from '../data/types'
import { SceneCanvas } from '../scene/SceneCanvas'
import { type GizmoMode, WhatIfLab } from '../scene/whatif/WhatIfLab'
import { type WhatIfEditEvent, usePlayback, useWhatIf } from '../state/store'
import { FpsChip } from '../ui/FpsChip'
import { runWhatIf } from '../model/runWhatIf'
import { QualityToggle } from '../ui/QualityToggle'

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

  return (
    <div className="page">
      <SceneCanvas getCinematic={noCinematic}>{play && <WhatIfLab play={play} mode={mode} onEdit={(e) => handleEdit(e, play)} />}</SceneCanvas>
      {!play && <div className="status-center">{error ? `Could not load plays: ${error}` : 'Loading…'}</div>}
      {play && (
        <div className="overlay">
          <div className="whatif-panel glass">
            <span className="eyebrow">What-If Lab · frozen at the throw</span>
            <h2>Move a defender. Re-run the play.</h2>
            <p>
              Click a defender (white kit), then drag the gizmo on the turf. <span className="kbd">W</span> move · <span className="kbd">E</span> rotate · <span className="kbd">Esc</span> deselect.
            </p>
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
