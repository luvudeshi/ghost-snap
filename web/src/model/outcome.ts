// Port of ml/src/ghostsnap/models/outcome.py::arrival_features and ml/src/ghostsnap/ep/table.py.

export const FIELD_Y = 53.3
const ROLE_TARGET = 2

export const OUTCOME_FEATURES = [
  'rec_ball', 'def_ball_min', 'def_rec_min', 'def_ball_2nd', 'n_def_2yd', 'n_def_5yd',
  'air_time', 'depth', 'sideline', 'rec_speed', 'def_close_min', 'rec_ball_dy',
] as const

type V2 = [number, number]
const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** final/prev: [N][2] positions at the last / second-to-last ball-in-air frame. */
export function arrivalFeatures(
  final: V2[], prev: V2[], cats: number[][], mask: number[], ball: V2, losX: number, nfo: number,
): number[] {
  const N = final.length
  let rec = 0
  for (let i = 0; i < N; i++) if (mask[i] && cats[i][1] === ROLE_TARGET) { rec = i; break }
  const r = final[rec]
  const rp = prev[rec]
  const dBall: number[] = []
  const dRec: number[] = []
  const close: number[] = []
  for (let i = 0; i < N; i++) {
    const isDef = mask[i] && cats[i][0] === 2
    dBall.push(isDef ? dist(final[i], ball) : 99)
    dRec.push(isDef ? dist(final[i], r) : 99)
    const vx = (final[i][0] - prev[i][0]) * 10
    const vy = (final[i][1] - prev[i][1]) * 10
    const tx = ball[0] - final[i][0]
    const ty = ball[1] - final[i][1]
    close.push(isDef ? (vx * tx + vy * ty) / Math.max(Math.hypot(tx, ty), 0.3) : -99)
  }
  const sorted = [...dBall].sort((a, b) => a - b)
  let nearest = 0
  for (let i = 1; i < N; i++) if (dBall[i] < dBall[nearest]) nearest = i
  return [
    dist(r, ball),
    Math.min(sorted[0], 30),
    Math.min(Math.min(...dRec), 30),
    Math.min(sorted[1] ?? 99, 30),
    dBall.filter((d) => d < 2).length,
    dBall.filter((d) => d < 5).length,
    nfo / 10,
    ball[0] - losX,
    Math.min(ball[1], FIELD_Y - ball[1]),
    dist(r, rp) * 10,
    close[nearest],
    Math.abs(r[1] - ball[1]),
  ]
}

// ---------------------------------------------------------------- expected points
export interface EPTable { ydstogo_max: number; values: number[][][] }
const TD_VALUE = 6.4
const TOUCHBACK_YL100 = 80
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi)

export function ep(t: EPTable, down: number, ydstogo: number, yl100: number): number {
  if (![down, ydstogo, yl100].every(Number.isFinite)) return NaN
  const d = clamp(Math.trunc(down), 1, 4)
  const y = clamp(Math.round(yl100), 1, 99)
  const g = clamp(Math.round(ydstogo), 1, Math.min(t.ydstogo_max, y))
  return t.values[d - 1][g - 1][y - 1]
}
const turnover = (t: EPTable, oppYl: number) => -ep(t, 1, 10, oppYl)

function completionInt(t: EPTable, down: number, togo: number, yl: number, gain: number): number {
  if (gain >= yl) return TD_VALUE
  const ny = Math.min(yl - gain, 99)
  if (gain >= togo) return ep(t, 1, Math.min(10, ny), ny)
  if (down < 4) return ep(t, down + 1, togo - gain, ny)
  return turnover(t, 100 - ny)
}

export function passOutcomeEPA(
  t: EPTable, down: number, togo: number, yl100: number, pC: number, pInt: number, gain: number,
): number {
  const d = clamp(Math.trunc(down), 1, 4)
  const yl = clamp(Math.round(yl100), 1, 99)
  const tg = clamp(Math.round(togo), 1, yl)
  const lo = Math.floor(gain)
  const fr = gain - lo
  const comp = fr === 0 ? completionInt(t, d, tg, yl, lo)
    : (1 - fr) * completionInt(t, d, tg, yl, lo) + fr * completionInt(t, d, tg, yl, lo + 1)
  const catchYl = yl - gain
  const inter = catchYl <= 0 ? turnover(t, TOUCHBACK_YL100) : turnover(t, 100 - catchYl)
  const inc = d >= 4 ? turnover(t, 100 - yl) : ep(t, d + 1, tg, yl)
  const pInc = Math.max(0, 1 - pC - pInt)
  return pC * comp + pInt * inter + pInc * inc - ep(t, d, tg, yl)
}
