/**
 * Ghost Snap play data contract (shared with the Python side in `ml/`).
 *
 * Coordinates are in yards, normalized so the offense always moves toward +x.
 * Field x runs 0–120 (goal lines at 10 and 110), y runs 0–53.3.
 * In the 3D scene x → three.js X, y → three.js Z, 1 unit = 1 yard.
 *
 * `tracks` hold every pre-throw frame from around the snap (so `throw_frame`
 * can be large); after `throw_frame` only `predicted` players have frames.
 *
 * Angles (`o`, `dir`) follow the NGS convention: degrees, 0° points along +y and
 * angles increase clockwise, so a heading θ is the unit vector (sin θ, cos θ).
 * 90° therefore points downfield (+x).
 */

export type Side = 'O' | 'D'

/** One tracking frame: x, y (yd), speed s (yd/s), orientation o (deg), direction of motion dir (deg). */
export type FrameTuple = [x: number, y: number, s: number, o: number, dir: number]

/** Per-frame track; `null` = player not tracked at that frame (e.g. non-predicted players after the throw). */
export type Track = Array<FrameTuple | null>

export type XY = [x: number, y: number]

export interface PlayIndexEntry {
  /** `<game_id>_<play_id>`; the play file is `data/plays/<id>.json`. */
  id: string
  title: string
  description: string
  /** Optional extras from the real exports, used for filtering in the play picker. */
  pass_result?: PassResult
  /** Air distance of the pass in yards. */
  depth?: number
  /** e.g. "COVER_3_ZONE". */
  coverage?: string
  /** nfl_ids of the defenders on the field (links the Ghost Leaderboard to Theater). */
  defender_ids?: number[]
  /** Precomputed "Try this" edit: nearest modelled defender moved 2 yd toward the catch. */
  try_this?: TryThis
  /** The play the Story page features. */
  story?: boolean
}

export interface TryThis {
  nfl_id: number
  /** Change in P(complete), 0–1 scale; negative helps the defense. */
  dp_complete: number
  /** Change in that defender's distance to the catch point at arrival (yards). */
  d_arrival_yd?: number
}

/**
 * Pass result codes as they appear in the NFL Big Data Bowl supplementary data
 * (`C` complete, `I` incomplete, `IN` interception, `S` sack, `R` scramble).
 * Full words are also accepted by the UI.
 */
export type PassResult = 'C' | 'I' | 'IN' | 'S' | 'R' | string

export interface PlayMeta {
  game_id: number
  play_id: number
  description: string
  quarter: number
  /** "MM:SS" */
  game_clock: string
  down: number
  yards_to_go: number
  /** Team abbreviations (text only, never logos). */
  offense: string
  defense: string
  pass_result: PassResult
  /** Line of scrimmage, field x in yards. */
  los_x: number
  ball_land: { x: number; y: number }
  /** Index of the last pre-throw frame (the frame the ball is released). */
  throw_frame: number
  /** Tracking rate in Hz (10 for NGS). */
  fps: number
  // ---- optional extras present in real exports ----
  yards_gained?: number
  /** Expected points added on the play. */
  epa?: number
  /** e.g. "COVER_3_ZONE". */
  coverage?: string
  /** Targeted receiver's route, e.g. "POST". */
  route?: string
  /** Distance to the opponent's end zone at the snap. */
  yardline_100?: number
  /** Number of ball-in-air frames (= num_frames - throw_frame - 1 when complete). */
  num_frames_output?: number
  week?: number
}

export interface PlayerInfo {
  nfl_id: number
  name: string
  side: Side
  /** BDB role, e.g. "Passer", "Targeted Receiver", "Other Route Runner", "Defensive Coverage". */
  role: string
  position: string
  height_in: number
  weight: number
  /** True if the model predicts this player while the ball is in the air. */
  predicted: boolean
  /** Row of this player in `model_inputs` (null if not modelled). */
  model_row?: number | null
}

export interface PlayData {
  meta: PlayMeta
  players: PlayerInfo[]
  num_frames: number
  /** Keyed by `String(nfl_id)`; each array has `num_frames` entries. */
  tracks: Record<string, Track>
  /**
   * Model mean ("ghost") positions from `throw_frame` on: index k is frame
   * `throw_frame + k`, so arrays have `num_frames - throw_frame` entries.
   */
  ghosts?: Record<string, XY[]>
  /** Stochastic model samples, same indexing as `ghosts`. */
  samples?: Array<Record<string, XY[]>>
  /** Model 1-sigma uncertainty (yards) per ghost frame, same indexing as `ghosts`. */
  ghost_sigma?: Record<string, number[]>
  /** Raw tensors for in-browser inference (consumed by web/src/model, not the renderer). */
  model_inputs?: unknown
  model_rows?: unknown
}
