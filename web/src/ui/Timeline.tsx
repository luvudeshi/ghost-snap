import { useEffect, useRef } from 'react'
import type { PlayData } from '../data/types'
import { usePlayback } from '../state/store'
import './hud.css'
import { PauseIcon, PlayIcon, ReplayIcon } from './icons'

const SPEEDS = [0.25, 0.5, 1, 2]

/**
 * Scrubber with play/pause, speed, the throw marker and the ball-in-air span.
 * The playhead is painted straight into the DOM from a store subscription, so the
 * component itself only re-renders when play/pause, speed or "at the end" changes.
 */
export function Timeline({ play }: { play: PlayData }) {
  const playing = usePlayback((s) => s.playing)
  const speed = usePlayback((s) => s.speed)
  const atEnd = usePlayback((s) => (s.play ? s.t >= s.play.num_frames - 1 : false))
  const { togglePlaying, setSpeed, setPlaying, setT } = usePlayback.getState()
  const end = play.num_frames - 1
  const { throw_frame, fps } = play.meta
  const throwPct = (throw_frame / Math.max(end, 1)) * 100

  const trackRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const secsRef = useRef<HTMLSpanElement>(null)
  const relRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let last = -1
    const paint = (t: number) => {
      if (t === last) return
      last = t
      const p = Math.min(Math.max(t / Math.max(end, 1), 0), 1)
      trackRef.current?.style.setProperty('--p', p.toFixed(4))
      const secs = (t - throw_frame) / fps
      const txt = `${secs > 0.049 ? '+' : secs < -0.049 ? '−' : ''}${Math.abs(secs).toFixed(1)}s`
      if (secsRef.current && secsRef.current.textContent !== txt) secsRef.current.textContent = txt
      const rel = Math.abs(secs) < 0.05 ? 'at the throw' : secs < 0 ? 'to the throw' : 'after the throw'
      if (relRef.current && relRef.current.textContent !== rel) relRef.current.textContent = rel
      const input = inputRef.current
      if (input && document.activeElement !== input) input.value = String(t)
      input?.setAttribute('aria-valuetext', `${txt} ${rel}`)
    }
    paint(usePlayback.getState().t)
    return usePlayback.subscribe((s) => paint(s.t))
  }, [end, throw_frame, fps])

  return (
    <div className="tl" role="group" aria-label="Playback">
      <button className="tl-play" onClick={togglePlaying} aria-label={playing ? 'Pause' : atEnd ? 'Replay' : 'Play'} title="Space">
        {playing ? <PauseIcon /> : atEnd ? <ReplayIcon /> : <PlayIcon />}
      </button>
      <div className="tl-track" ref={trackRef} style={{ ['--throw' as string]: `${throwPct}%` }}>
        <div className="tl-rail">
          <div className="tl-air" />
          <div className="tl-fill" />
        </div>
        <div className="tl-throw" aria-hidden="true">
          <span>Throw</span>
        </div>
        <div className="tl-knob" aria-hidden="true" />
        <input
          ref={inputRef}
          type="range"
          min={0}
          max={end}
          step={0.01}
          defaultValue={usePlayback.getState().t}
          aria-label="Scrub play"
          onChange={(e) => {
            setPlaying(false)
            setT(Number(e.target.value))
          }}
        />
      </div>
      <div className="tl-time" aria-hidden="true">
        <span className="tl-secs" ref={secsRef} />
        <span className="tl-rel" ref={relRef} />
      </div>
      <div className="seg tl-speed" role="radiogroup" aria-label="Speed">
        {SPEEDS.map((s) => (
          <button key={s} role="radio" aria-checked={s === speed} className={s === speed ? 'on' : ''} onClick={() => setSpeed(s)}>
            {s}×
          </button>
        ))}
      </div>
    </div>
  )
}
