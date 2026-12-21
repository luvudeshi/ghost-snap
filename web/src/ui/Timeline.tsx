import type { PlayData } from '../data/types'
import { usePlayback } from '../state/store'
import { PauseIcon, PlayIcon, ReplayIcon } from './icons'

const SPEEDS = [0.25, 0.5, 1, 2]

/** Scrubber with play/pause, speed, throw marker and the ball-in-air span. */
export function Timeline({ play }: { play: PlayData }) {
  const t = usePlayback((s) => s.t)
  const playing = usePlayback((s) => s.playing)
  const speed = usePlayback((s) => s.speed)
  const { setT, togglePlaying, setSpeed, setPlaying } = usePlayback.getState()
  const end = play.num_frames - 1
  const { throw_frame, fps } = play.meta
  const pct = (f: number) => `${(f / Math.max(end, 1)) * 100}%`
  const atEnd = t >= end
  const secs = (f: number) => ((f - throw_frame) / fps).toFixed(1)
  return (
    <div className="timeline glass" role="group" aria-label="Playback">
      <button className="play-btn" onClick={togglePlaying} aria-label={playing ? 'Pause' : atEnd ? 'Replay' : 'Play'}>
        {playing ? <PauseIcon /> : atEnd ? <ReplayIcon /> : <PlayIcon />}
      </button>
      <div className="track">
        <div className="rail">
          <div className="air" style={{ left: pct(throw_frame), right: 0 }} />
        </div>
        <div className="fill" style={{ width: pct(t) }} />
        <div className="knob" style={{ left: pct(t) }} />
        <div className="marker" style={{ left: pct(throw_frame) }}>
          THROW
        </div>
        <input
          type="range"
          min={0}
          max={end}
          step={0.01}
          value={t}
          aria-label="Scrub play"
          onChange={(e) => {
            setPlaying(false)
            setT(Number(e.target.value))
          }}
        />
      </div>
      <div className="seg" aria-label="Speed">
        {SPEEDS.map((s) => (
          <button key={s} className={s === speed ? 'on' : ''} onClick={() => setSpeed(s)}>
            {s}×
          </button>
        ))}
      </div>
      <div className="time">
        {Number(secs(t)) >= 0 ? '+' : ''}
        {secs(t)} s · {Math.round(t)}/{end}
      </div>
    </div>
  )
}
