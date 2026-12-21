// Port of ml/src/ghostsnap/edit.py — what-if edits applied in model-input space.
// Hist feature order: x_ball, y_ball, x_rec, y_rec, vx, vy, a, sin_o, cos_o, sin_dir, cos_dir.
// Parity with Python is checked in edit.test.ts against fixtures exported by ml.

export const FIELD_Y = 53.3
export const POS_SCALE = 10
export const VEL_SCALE = 10
export const LOS_SCALE = 20
export const ROLE_TARGET = 2
export const N_HIST = 11

export interface ModelInputs {
  hist: number[][][] // [N][T][11]
  static: number[][] // [N][6]
  cats: number[][] // [N][3] side(1 off, 2 def), role, position
  glob: number[] // [3]
  agent_mask: number[] // [N] 0/1
  last_vel: number[][] // [N][2] yards/s
  last_pos: number[][] // [N][2] normalized field yards
}

export const cloneInputs = (m: ModelInputs): ModelInputs => structuredClone(m)

export function applyEdit(
  inp: ModelInputs,
  i: number,
  dx = 0,
  dy = 0,
  speed?: number,
  headingDeg?: number,
  blendFrames = 3,
): ModelInputs {
  const out = cloneInputs(inp)
  const h = out.hist
  const s = out.static
  for (const f of h[i]) {
    f[0] += dx / POS_SCALE
    f[1] += dy / POS_SCALE
  }
  if (out.cats[i][1] === ROLE_TARGET) {
    out.agent_mask.forEach((m, j) => {
      if (!m) return
      for (const f of h[j]) {
        f[2] -= dx / POS_SCALE
        f[3] -= dy / POS_SCALE
      }
    })
    for (const f of h[i]) {
      f[2] = 0
      f[3] = 0
    }
  } else {
    for (const f of h[i]) {
      f[2] += dx / POS_SCALE
      f[3] += dy / POS_SCALE
    }
  }
  out.last_pos[i][0] += dx
  out.last_pos[i][1] += dy
  s[i][3] = out.last_pos[i][1] / FIELD_Y
  s[i][4] += dx / LOS_SCALE
  if (speed !== undefined || headingDeg !== undefined) {
    const [vx, vy] = out.last_vel[i]
    const sp = speed ?? Math.hypot(vx, vy)
    const hd = headingDeg ?? (((Math.atan2(vx, vy) * 180) / Math.PI) % 360 + 360) % 360
    const r = (hd * Math.PI) / 180
    const nvx = sp * Math.sin(r)
    const nvy = sp * Math.cos(r)
    const T = h[i].length
    for (let k = Math.max(0, T - blendFrames); k < T; k++) {
      const w = (k - (T - blendFrames) + 1) / blendFrames
      h[i][k][4] = (1 - w) * h[i][k][4] + (w * nvx) / VEL_SCALE
      h[i][k][5] = (1 - w) * h[i][k][5] + (w * nvy) / VEL_SCALE
      h[i][k][9] = Math.sin(r)
      h[i][k][10] = Math.cos(r)
    }
    out.last_vel[i] = [nvx, nvy]
  }
  return out
}

export function moveBall(inp: ModelInputs, dx: number, dy: number): ModelInputs {
  const out = cloneInputs(inp)
  out.agent_mask.forEach((m, j) => {
    if (!m) return
    for (const f of out.hist[j]) {
      f[0] -= dx / POS_SCALE
      f[1] -= dy / POS_SCALE
    }
  })
  out.glob[1] += dy / FIELD_Y
  out.glob[2] += dx / LOS_SCALE
  return out
}
