import { useFrame } from '@react-three/fiber'
import { usePlayback } from '../state/store'

/** Advances the playback time (in frames) while playing; stops at the end. */
export function PlaybackClock() {
  useFrame((_, dt) => {
    const s = usePlayback.getState()
    if (!s.playing || !s.play) return
    const end = s.play.num_frames - 1
    const next = s.t + Math.min(dt, 0.1) * s.play.meta.fps * s.speed
    if (next >= end) {
      s.setT(end)
      s.setPlaying(false)
    } else {
      s.setT(next)
    }
  })
  return null
}
