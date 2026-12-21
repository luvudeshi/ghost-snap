/**
 * Generates a handful of plausible MOCK pass plays in the Ghost Snap data
 * contract (see src/data/types.ts) so the frontend can be built before the
 * model exists. Run with `npm run mock`. Output: public/data/plays/.
 *
 * Everything here is synthetic: team codes and player names are fictional and
 * the "model" ghosts/samples come from a simple kinematic simulation with
 * randomized reaction time, top speed and aim point.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FrameTuple, PlayData, PlayIndexEntry, PlayerInfo, Side, Track, XY } from '../src/data/types'

const FPS = 10
const DT = 1 / FPS
const CY = 80 / 3 // field centre (53.33 / 2)
const SNAP_FRAME = 3
const N_SAMPLES = 48

// ---------- utilities ----------
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type Rng = () => number
const gauss = (rng: Rng) => Math.sqrt(-2 * Math.log(Math.max(rng(), 1e-9))) * Math.cos(2 * Math.PI * rng())
const r2 = (v: number) => Math.round(v * 100) / 100
const heading = (dx: number, dy: number) => ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
function turnToward(o: number, target: number, maxStep: number) {
  const d = ((((target - o) % 360) + 540) % 360) - 180
  return (o + clamp(d, -maxStep, maxStep) + 360) % 360
}

interface Agent {
  x: number
  y: number
  vx: number
  vy: number
  o: number
}

/** Point-mass "arrive" steering with an acceleration limit. */
function steer(a: Agent, tx: number, ty: number, vmax: number, amax: number, arrive = 2) {
  const dx = tx - a.x
  const dy = ty - a.y
  const d = Math.hypot(dx, dy)
  const ds = d < 1e-6 ? 0 : vmax * Math.min(1, d / arrive)
  const ux = d < 1e-6 ? 0 : dx / d
  const uy = d < 1e-6 ? 0 : dy / d
  let ax = (ux * ds - a.vx) / DT
  let ay = (uy * ds - a.vy) / DT
  const am = Math.hypot(ax, ay)
  if (am > amax) {
    ax *= amax / am
    ay *= amax / am
  }
  a.vx += ax * DT
  a.vy += ay * DT
  a.x += a.vx * DT
  a.y += a.vy * DT
}

const speedOf = (a: Agent) => Math.hypot(a.vx, a.vy)
const frameOf = (a: Agent): FrameTuple => {
  const s = speedOf(a)
  return [r2(a.x), r2(a.y), r2(s), r2(a.o), r2(s > 0.05 ? heading(a.vx, a.vy) : a.o)]
}

// ---------- play configuration ----------
type Pos = 'WR' | 'TE' | 'RB' | 'QB' | 'CB' | 'FS' | 'SS' | 'NB' | 'ILB' | 'OLB' | 'MLB'

interface RouteSpec {
  pos: Pos
  /** Start: x relative to the line of scrimmage, absolute y. */
  start: XY
  /** Waypoints relative to the start. */
  path: XY[]
  vmax: number
}

interface DefSpec {
  pos: Pos
  start: XY
  kind: 'man' | 'zone'
  /** Receiver index for man coverage. */
  mark?: number
  /** Zone landmark: x relative to LOS, absolute y. */
  zone?: XY
  predicted: boolean
  /** How this (fictional) defender actually reacts to the throw. */
  actual: { delay: number; vmax: number }
}

interface PlayConfig {
  game_id: number
  play_id: number
  title: string
  description: string
  quarter: number
  clock: string
  down: number
  ytg: number
  offense: string
  defense: string
  result: string
  los: number
  throwFrame: number
  airFrames: number
  qbY: number
  receivers: RouteSpec[] // index 0 is the targeted receiver
  defenders: DefSpec[]
  landOffset: XY
  seed: number
  coverage: string
  route: string
  yards: number
  epa: number
}

const BODY: Record<Pos, [number, number]> = {
  WR: [72, 196],
  TE: [77, 252],
  RB: [70, 212],
  QB: [75, 222],
  CB: [71, 192],
  NB: [70, 190],
  FS: [72, 204],
  SS: [72, 210],
  ILB: [74, 238],
  MLB: [74, 240],
  OLB: [75, 244],
}
const GHOST_VMAX: Partial<Record<Pos, number>> = { CB: 8.0, NB: 7.8, FS: 7.8, SS: 7.7, ILB: 7.0, MLB: 7.0, OLB: 7.1 }

const FIRST = ['Avery', 'Jalen', 'Marcus', 'Theo', 'Dante', 'Rowan', 'Isaiah', 'Kendrick', 'Malik', 'Corbin', 'Elias', 'Tobias', 'Quincy', 'Darnell', 'Silas', 'Rhett', 'Nico', 'Bryce', 'Calvin', 'Desmond', 'Gideon', 'Lennox']
const LAST = ['Stone', 'Okafor', 'Reyes', 'Hollis', 'Vance', 'Brightwater', 'Castellano', 'Pryce', 'Abernathy', 'Kowalczyk', 'Mbeki', 'Fairbanks', 'Lindqvist', 'Oduya', 'Thorne', 'Quill', 'Ashby', 'Delacroix', 'Rourke', 'Sunday', 'Whitlock', 'Yarbrough']

const PLAYS: PlayConfig[] = [
  {
    game_id: 2023091001, play_id: 1842,
    title: 'Deep post vs. Cover 3',
    description: '(4:12) M.Stone pass deep middle to J.Okafor for 27 yards. Post route splits the deep third as the free safety is late to break.',
    quarter: 2, clock: '04:12', down: 3, ytg: 7, offense: 'MTR', defense: 'CST', result: 'C',
    los: 38, throwFrame: 27, airFrames: 24, qbY: CY, landOffset: [0.6, -0.4], seed: 11, coverage: 'COVER_3_ZONE', route: 'POST', yards: 27, epa: 2.41,
    receivers: [
      { pos: 'WR', start: [0, 7], path: [[12, 0], [26, 11], [44, 15]], vmax: 8.6 },
      { pos: 'WR', start: [0, 47], path: [[45, 0]], vmax: 8.3 },
      { pos: 'WR', start: [-1, 40], path: [[8, 0], [30, -3]], vmax: 7.8 },
      { pos: 'RB', start: [-5, 24], path: [[1, -6], [4, -14]], vmax: 6.5 },
    ],
    defenders: [
      { pos: 'CB', start: [8, 7], kind: 'zone', zone: [22, 9], predicted: true, actual: { delay: 0.25, vmax: 8.3 } },
      { pos: 'CB', start: [8, 47], kind: 'zone', zone: [22, 45], predicted: false, actual: { delay: 0.3, vmax: 8 } },
      { pos: 'FS', start: [14, 27], kind: 'zone', zone: [19, 27], predicted: true, actual: { delay: 0.6, vmax: 7.3 } },
      { pos: 'SS', start: [6, 36], kind: 'zone', zone: [7, 40], predicted: true, actual: { delay: 0.3, vmax: 7.6 } },
      { pos: 'NB', start: [5, 41], kind: 'man', mark: 2, predicted: false, actual: { delay: 0.3, vmax: 7.6 } },
      { pos: 'ILB', start: [4.5, 25], kind: 'zone', zone: [8, 22], predicted: true, actual: { delay: 0.35, vmax: 7.0 } },
      { pos: 'OLB', start: [4, 14], kind: 'zone', zone: [7, 11], predicted: true, actual: { delay: 0.3, vmax: 7.2 } },
    ],
  },
  {
    game_id: 2023101504, play_id: 2310,
    title: 'Out route vs. press man',
    description: '(9:48) T.Hollis pass short right intended for D.Vance INCOMPLETE. Press corner stays in phase and drives on the out.',
    quarter: 3, clock: '09:48', down: 2, ytg: 4, offense: 'RDG', defense: 'BAY', result: 'I',
    los: 55, throwFrame: 22, airFrames: 11, qbY: CY + 1, landOffset: [0.4, -0.6], seed: 23, coverage: 'COVER_1_MAN', route: 'OUT', yards: 0, epa: -0.62,
    receivers: [
      { pos: 'WR', start: [0, 10], path: [[10, 0], [11.5, -1], [12.5, -8]], vmax: 8.2 },
      { pos: 'WR', start: [0, 45], path: [[3, 0], [11, -8], [16, -12]], vmax: 7.9 },
      { pos: 'TE', start: [-0.5, 21], path: [[6, 0], [6, 3]], vmax: 6.8 },
      { pos: 'RB', start: [-5, 29], path: [[1, 6], [4, 9]], vmax: 6.5 },
    ],
    defenders: [
      { pos: 'CB', start: [1, 10.5], kind: 'man', mark: 0, predicted: true, actual: { delay: 0.15, vmax: 8.4 } },
      { pos: 'CB', start: [1.5, 44.5], kind: 'man', mark: 1, predicted: false, actual: { delay: 0.3, vmax: 8 } },
      { pos: 'FS', start: [15, 19], kind: 'zone', zone: [17, 17], predicted: true, actual: { delay: 0.35, vmax: 7.9 } },
      { pos: 'SS', start: [14, 37], kind: 'zone', zone: [17, 38], predicted: false, actual: { delay: 0.3, vmax: 7.8 } },
      { pos: 'ILB', start: [5, 22], kind: 'man', mark: 2, predicted: true, actual: { delay: 0.3, vmax: 7.1 } },
      { pos: 'OLB', start: [4.5, 31], kind: 'man', mark: 3, predicted: false, actual: { delay: 0.3, vmax: 7.2 } },
      { pos: 'NB', start: [6, 15], kind: 'zone', zone: [8, 12], predicted: true, actual: { delay: 0.4, vmax: 7.5 } },
    ],
  },
  {
    game_id: 2023112602, play_id: 3477,
    title: 'Slant into a robber',
    description: '(1:53) Q.Pryce pass short middle intended for E.Mbeki INTERCEPTED by R.Thorne. Robber safety jumps the slant from depth.',
    quarter: 4, clock: '01:53', down: 1, ytg: 10, offense: 'CST', defense: 'MTR', result: 'IN',
    los: 72, throwFrame: 18, airFrames: 9, qbY: CY - 1, landOffset: [0.3, 0.5], seed: 37, coverage: 'COVER_1_MAN', route: 'SLANT', yards: 0, epa: -4.05,
    receivers: [
      { pos: 'WR', start: [-1, 40], path: [[3, 0], [10, -8], [16, -14]], vmax: 8.0 },
      { pos: 'WR', start: [0, 48], path: [[40, 0]], vmax: 8.4 },
      { pos: 'WR', start: [0, 8], path: [[12, 0], [13, 9], [14, 18]], vmax: 7.9 },
      { pos: 'TE', start: [-0.5, 22], path: [[2, -3], [4, -10]], vmax: 6.6 },
    ],
    defenders: [
      { pos: 'CB', start: [6, 48], kind: 'zone', zone: [18, 46], predicted: false, actual: { delay: 0.3, vmax: 8 } },
      { pos: 'NB', start: [4, 41], kind: 'man', mark: 0, predicted: true, actual: { delay: 0.45, vmax: 7.6 } },
      { pos: 'CB', start: [6, 8], kind: 'man', mark: 2, predicted: false, actual: { delay: 0.3, vmax: 8 } },
      { pos: 'SS', start: [12, 31], kind: 'zone', zone: [8, 34], predicted: true, actual: { delay: 0.05, vmax: 8.7 } },
      { pos: 'FS', start: [16, 20], kind: 'zone', zone: [20, 24], predicted: true, actual: { delay: 0.35, vmax: 7.8 } },
      { pos: 'ILB', start: [5, 28], kind: 'zone', zone: [7, 30], predicted: true, actual: { delay: 0.3, vmax: 7.0 } },
      { pos: 'OLB', start: [4, 18], kind: 'man', mark: 3, predicted: false, actual: { delay: 0.3, vmax: 7.2 } },
    ],
  },
  {
    game_id: 2023123105, play_id: 912,
    title: 'Seam shot vs. Cover 2',
    description: '(11:30) N.Ashby pass deep middle to C.Lindqvist for 31 yards. Tight end splits the safeties; the near safety breaks late.',
    quarter: 1, clock: '11:30', down: 3, ytg: 12, offense: 'BAY', defense: 'RDG', result: 'C',
    los: 30, throwFrame: 30, airFrames: 20, qbY: CY, landOffset: [0.5, 0.2], seed: 51, coverage: 'COVER_2_ZONE', route: 'SEAM', yards: 31, epa: 3.12,
    receivers: [
      { pos: 'TE', start: [-0.5, 33], path: [[34, 3]], vmax: 8.0 },
      { pos: 'WR', start: [0, 6], path: [[38, 1]], vmax: 8.5 },
      { pos: 'WR', start: [0, 48], path: [[12, 0], [12.5, 4]], vmax: 7.9 },
      { pos: 'RB', start: [-5, 25], path: [[1, -5], [3, -10]], vmax: 6.4 },
    ],
    defenders: [
      { pos: 'CB', start: [5, 6], kind: 'zone', zone: [5, 4], predicted: false, actual: { delay: 0.3, vmax: 8 } },
      { pos: 'CB', start: [5, 48], kind: 'zone', zone: [6, 49], predicted: false, actual: { delay: 0.3, vmax: 8 } },
      { pos: 'FS', start: [14, 15], kind: 'zone', zone: [24, 15], predicted: true, actual: { delay: 0.3, vmax: 8.0 } },
      { pos: 'SS', start: [14, 38], kind: 'zone', zone: [23, 40], predicted: true, actual: { delay: 0.55, vmax: 7.5 } },
      { pos: 'MLB', start: [6, 27], kind: 'zone', zone: [14, 28], predicted: true, actual: { delay: 0.3, vmax: 7.1 } },
      { pos: 'OLB', start: [4, 17], kind: 'zone', zone: [8, 14], predicted: true, actual: { delay: 0.35, vmax: 7.0 } },
      { pos: 'NB', start: [5, 41], kind: 'zone', zone: [9, 43], predicted: false, actual: { delay: 0.3, vmax: 7.6 } },
    ],
  },
]

// ---------- simulation ----------
function simulateRoute(spec: RouteSpec, los: number, nFrames: number): FrameTuple[] {
  const a: Agent = { x: los + spec.start[0], y: spec.start[1], vx: 0, vy: 0, o: 90 }
  const wps = spec.path.map(([dx, dy]) => [a.x + dx, a.y + dy] as XY)
  let wi = 0
  const out: FrameTuple[] = []
  for (let f = 0; f < nFrames; f++) {
    if (f > SNAP_FRAME) {
      if (wi < wps.length - 1 && Math.hypot(wps[wi][0] - a.x, wps[wi][1] - a.y) < 1.2) wi++
      const [tx, ty] = wps[wi]
      steer(a, tx, ty, spec.vmax, 6.5, wi === wps.length - 1 ? 3 : 0.5)
      const s = speedOf(a)
      a.o = turnToward(a.o, s > 0.5 ? heading(a.vx, a.vy) : a.o, 45)
    }
    out.push(frameOf(a))
  }
  return out
}

/** Defender reaction to the throw: drive on an aim point after a reaction delay. */
function breakOnBall(start: Agent, preFollow: (a: Agent, k: number) => void, aim: XY, delay: number, vmax: number, amax: number, steps: number): XY[] {
  const a: Agent = { ...start }
  const out: XY[] = [[r2(a.x), r2(a.y)]]
  const delayFrames = Math.round(delay * FPS)
  for (let k = 1; k < steps; k++) {
    if (k <= delayFrames) preFollow(a, k)
    else steer(a, aim[0], aim[1], vmax, amax, 1.5)
    const s = speedOf(a)
    if (k > delayFrames) a.o = turnToward(a.o, s > 0.5 ? heading(a.vx, a.vy) : heading(aim[0] - a.x, aim[1] - a.y), 60)
    out.push([r2(a.x), r2(a.y)])
  }
  return out
}

function buildPlay(cfg: PlayConfig, nameRng: Rng): { play: PlayData; entry: PlayIndexEntry } {
  const rng = mulberry32(cfg.seed)
  const nFrames = cfg.throwFrame + 1 + cfg.airFrames
  const steps = nFrames - cfg.throwFrame // ghost/sample length
  const players: PlayerInfo[] = []
  const tracks: Record<string, Track> = {}
  let nextId = 52000 + cfg.seed * 40
  const name = () => `${FIRST[Math.floor(nameRng() * FIRST.length)]} ${LAST[Math.floor(nameRng() * LAST.length)]}`
  const addPlayer = (side: Side, role: string, pos: Pos, predicted: boolean, track: Track) => {
    const id = nextId++
    const [h, w] = BODY[pos]
    players.push({ nfl_id: id, name: name(), side, role, position: pos, height_in: h + Math.round(gauss(rng) * 1.5), weight: w + Math.round(gauss(rng) * 8), predicted })
    tracks[String(id)] = track
    return id
  }

  // Receivers (full routes; the targeted receiver's end point defines the landing spot).
  const routes = cfg.receivers.map((r) => simulateRoute(r, cfg.los, nFrames))
  const tr = routes[0][nFrames - 1]
  const ballLand = { x: r2(tr[0] + cfg.landOffset[0]), y: r2(tr[1] + cfg.landOffset[1]) }

  // Quarterback.
  const qb: Agent = { x: cfg.los - 5, y: cfg.qbY, vx: 0, vy: 0, o: 90 }
  const qbTrack: Track = []
  for (let f = 0; f < nFrames; f++) {
    if (f > cfg.throwFrame) {
      qbTrack.push(null)
      continue
    }
    if (f > SNAP_FRAME) steer(qb, cfg.los - 7.5, cfg.qbY + 0.4, 3.2, 5, 1)
    const look = f > cfg.throwFrame - 9 ? heading(routes[0][f][0] - qb.x, routes[0][f][1] - qb.y) : 90
    qb.o = turnToward(qb.o, look, 30)
    qbTrack.push(frameOf(qb))
  }
  addPlayer('O', 'Passer', 'QB', false, qbTrack)

  const receiverIds: number[] = []
  cfg.receivers.forEach((r, i) => {
    const full = routes[i]
    const predicted = i === 0
    const track: Track = full.map((fr, f) => (predicted || f <= cfg.throwFrame ? fr : null))
    receiverIds.push(addPlayer('O', i === 0 ? 'Targeted Receiver' : 'Other Route Runner', r.pos, predicted, track))
  })

  const ghosts: Record<string, XY[]> = {}
  const samples: Array<Record<string, XY[]>> = Array.from({ length: N_SAMPLES }, () => ({}))

  // Targeted receiver ghost + samples: league-average receiver running to the ball.
  {
    const id = String(receiverIds[0])
    const f0 = routes[0][cfg.throwFrame]
    const [vx, vy] = [f0[2] * Math.sin((f0[4] * Math.PI) / 180), f0[2] * Math.cos((f0[4] * Math.PI) / 180)]
    const start: Agent = { x: f0[0], y: f0[1], vx, vy, o: f0[3] }
    const coast = (a: Agent) => {
      a.x += a.vx * DT
      a.y += a.vy * DT
    }
    const aim: XY = [ballLand.x - 0.3, ballLand.y]
    ghosts[id] = breakOnBall(start, coast, aim, 0.1, 7.9, 5.5, steps)
    for (let s = 0; s < N_SAMPLES; s++) {
      const jitter: XY = [aim[0] + gauss(rng) * 0.7, aim[1] + gauss(rng) * 0.7]
      samples[s][id] = breakOnBall(start, coast, jitter, Math.max(0, 0.1 + gauss(rng) * 0.08), 7.9 + gauss(rng) * 0.35, 5.5 + gauss(rng) * 0.6, steps)
    }
  }

  // Defenders.
  for (const d of cfg.defenders) {
    const a: Agent = { x: cfg.los + d.start[0], y: d.start[1], vx: 0, vy: 0, o: 270 }
    const frames: FrameTuple[] = []
    const preThrow = (ag: Agent, f: number) => {
      if (f <= SNAP_FRAME) return
      if (d.kind === 'man' && d.mark !== undefined) {
        const rf = routes[d.mark][Math.min(f, nFrames - 1)]
        steer(ag, rf[0] + 1.6, rf[1] + (rf[1] > CY ? -0.6 : 0.6), 7.6, 5.5, 1)
      } else if (d.zone) {
        steer(ag, cfg.los + d.zone[0], d.zone[1], 6.2, 4.5, 2.5)
      }
    }
    const faceQB = (ag: Agent) => heading(qb.x - ag.x, qb.y - ag.y)
    const delayFrames = Math.round(d.actual.delay * FPS)
    const aim: XY = [ballLand.x, ballLand.y]
    for (let f = 0; f < nFrames; f++) {
      if (f <= cfg.throwFrame + delayFrames) {
        preThrow(a, f)
        const s = speedOf(a)
        const vh = heading(a.vx, a.vy)
        // Backpedal/shuffle while reading the QB, turn and run when moving fast downfield.
        const runningAway = s > 5.5 && Math.abs(((((vh - 90) % 360) + 540) % 360) - 180) < 60
        a.o = turnToward(a.o, runningAway ? vh : faceQB(a), 40)
      } else {
        steer(a, aim[0], aim[1], d.actual.vmax, 6, 1.5)
        const s = speedOf(a)
        a.o = turnToward(a.o, s > 0.5 ? heading(a.vx, a.vy) : heading(aim[0] - a.x, aim[1] - a.y), 60)
      }
      frames.push(frameOf(a))
    }
    const track: Track = frames.map((fr, f) => (d.predicted || f <= cfg.throwFrame ? fr : null))
    const id = addPlayer('D', 'Defensive Coverage', d.pos, d.predicted, track)
    if (!d.predicted) continue

    // Re-create the defender's state at the throw for the ghost + samples.
    const f0 = frames[cfg.throwFrame]
    const start: Agent = {
      x: f0[0],
      y: f0[1],
      vx: f0[2] * Math.sin((f0[4] * Math.PI) / 180),
      vy: f0[2] * Math.cos((f0[4] * Math.PI) / 180),
      o: f0[3],
    }
    const follow = (ag: Agent, k: number) => preThrow(ag, cfg.throwFrame + k)
    const vBase = GHOST_VMAX[d.pos] ?? 7.5
    ghosts[String(id)] = breakOnBall(start, follow, aim, 0.3, vBase, 5.5, steps)
    for (let s = 0; s < N_SAMPLES; s++) {
      const jitter: XY = [aim[0] + gauss(rng) * 1.1, aim[1] + gauss(rng) * 1.1]
      samples[s][String(id)] = breakOnBall(start, follow, jitter, Math.max(0, 0.3 + gauss(rng) * 0.12), vBase + gauss(rng) * 0.45, 5.5 + gauss(rng) * 0.7, steps)
    }
  }

  // Model 1-sigma per ghost frame from the spread of the samples.
  const ghost_sigma: Record<string, number[]> = {}
  for (const id of Object.keys(ghosts)) {
    ghost_sigma[id] = ghosts[id].map((g, k) => {
      let v = 0
      for (const smp of samples) v += (smp[id][k][0] - g[0]) ** 2 + (smp[id][k][1] - g[1]) ** 2
      return r2(Math.sqrt(v / (2 * samples.length)))
    })
  }
  const depth = r2(ballLand.x - cfg.los)

  const play: PlayData = {
    meta: {
      game_id: cfg.game_id,
      play_id: cfg.play_id,
      description: cfg.description,
      quarter: cfg.quarter,
      game_clock: cfg.clock,
      down: cfg.down,
      yards_to_go: cfg.ytg,
      offense: cfg.offense,
      defense: cfg.defense,
      pass_result: cfg.result,
      los_x: cfg.los,
      ball_land: ballLand,
      throw_frame: cfg.throwFrame,
      fps: FPS,
      yards_gained: cfg.yards,
      epa: cfg.epa,
      coverage: cfg.coverage,
      route: cfg.route,
      yardline_100: 110 - cfg.los,
      num_frames_output: cfg.airFrames,
      week: 1,
    },
    players,
    num_frames: nFrames,
    tracks,
    ghosts,
    samples,
    ghost_sigma,
  }
  return { play, entry: { id: `${cfg.game_id}_${cfg.play_id}`, title: `${cfg.title} (mock)`, description: cfg.description, pass_result: cfg.result, depth, coverage: cfg.coverage } }
}

export function makeMockPlays(): { index: PlayIndexEntry[]; plays: PlayData[] } {
  const nameRng = mulberry32(2026)
  const built = PLAYS.map((p) => buildPlay(p, nameRng))
  return { index: built.map((b) => b.entry), plays: built.map((b) => b.play) }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'plays')
  mkdirSync(outDir, { recursive: true })
  const { index, plays } = makeMockPlays()
  for (const p of plays) {
    const file = join(outDir, `${p.meta.game_id}_${p.meta.play_id}.json`)
    writeFileSync(file, JSON.stringify(p))
    console.log(`wrote ${file} (${p.num_frames} frames, ${p.players.length} players)`)
  }
  writeFileSync(join(outDir, 'index.json'), JSON.stringify(index, null, 2))
  console.log(`wrote index.json (${index.length} plays)`)
}
