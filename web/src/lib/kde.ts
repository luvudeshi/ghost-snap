import type { XY } from '../data/types'

export interface Grid {
  /** World-space (data) origin of cell (0,0) and cell size, all in yards. */
  x0: number
  y0: number
  cell: number
  w: number
  h: number
  data: Float32Array
}

export function makeGrid(x0: number, y0: number, width: number, height: number, cell: number): Grid {
  const w = Math.ceil(width / cell)
  const h = Math.ceil(height / cell)
  return { x0, y0, cell, w, h, data: new Float32Array(w * h) }
}

/** Silverman's rule of thumb for an isotropic 2-D Gaussian kernel: σ̂ · n^(-1/6). */
export function silvermanBandwidth(points: XY[], min = 0.35, max = 4): number {
  const n = points.length
  if (n < 2) return min
  let mx = 0
  let my = 0
  for (const [x, y] of points) {
    mx += x
    my += y
  }
  mx /= n
  my /= n
  let v = 0
  for (const [x, y] of points) v += (x - mx) ** 2 + (y - my) ** 2
  const sigma = Math.sqrt(v / (2 * (n - 1)))
  return Math.min(max, Math.max(min, sigma * n ** (-1 / 6)))
}

/**
 * Adds a Gaussian KDE of `points` into `grid` (unnormalized kernel, so a single
 * point contributes a peak of `weight`). Kernels are truncated at 3σ.
 */
export function splatKDE(grid: Grid, points: XY[], bw: number, weight = 1): void {
  const { x0, y0, cell, w, h, data } = grid
  const r = Math.ceil((3 * bw) / cell)
  const inv2s2 = 1 / (2 * bw * bw)
  for (const [px, py] of points) {
    const cx = (px - x0) / cell - 0.5
    const cy = (py - y0) / cell - 0.5
    const ix = Math.round(cx)
    const iy = Math.round(cy)
    for (let j = Math.max(iy - r, 0); j <= Math.min(iy + r, h - 1); j++) {
      const dy = (j - cy) * cell
      for (let i = Math.max(ix - r, 0); i <= Math.min(ix + r, w - 1); i++) {
        const dx = (i - cx) * cell
        data[j * w + i] += weight * Math.exp(-(dx * dx + dy * dy) * inv2s2)
      }
    }
  }
}

export function gridMax(grid: Grid): number {
  let m = 0
  for (let i = 0; i < grid.data.length; i++) if (grid.data[i] > m) m = grid.data[i]
  return m
}

/** Density at a data-space point (nearest cell). */
export function gridAt(grid: Grid, x: number, y: number): number {
  const i = Math.floor((x - grid.x0) / grid.cell)
  const j = Math.floor((y - grid.y0) / grid.cell)
  if (i < 0 || j < 0 || i >= grid.w || j >= grid.h) return 0
  return grid.data[j * grid.w + i]
}
