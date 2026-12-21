import * as THREE from 'three'

/** One limb or muscle: a capsule that tapers from radius `ra` at `a` to `rb` at `b`. */
export interface Limb {
  a: THREE.Vector3
  b: THREE.Vector3
  ra: number
  rb: number
  tag: string
}

/**
 * Blends limbs into one smooth skin (smooth-min distance field, meshed with
 * surface nets) and colours each vertex from the limb it belongs to.
 */
export function sculpt(limbs: Limb[], paint: (tag: string, t: number, p: THREE.Vector3) => string, cell = 0.006, k = 0.038): THREE.BufferGeometry {
  const box = new THREE.Box3()
  for (const l of limbs) {
    const r = Math.max(l.ra, l.rb) + 0.05
    box.expandByPoint(l.a.clone().addScalar(r)).expandByPoint(l.a.clone().addScalar(-r))
    box.expandByPoint(l.b.clone().addScalar(r)).expandByPoint(l.b.clone().addScalar(-r))
  }
  const size = box.getSize(new THREE.Vector3())
  const nx = Math.ceil(size.x / cell) + 2
  const ny = Math.ceil(size.y / cell) + 2
  const nz = Math.ceil(size.z / cell) + 2
  const F = new Float32Array(nx * ny * nz).fill(1)
  const at = (x: number, y: number, z: number) => x + nx * (y + ny * z)
  const dist = (l: Limb, x: number, y: number, z: number) => {
    const bx = l.b.x - l.a.x
    const by = l.b.y - l.a.y
    const bz = l.b.z - l.a.z
    const px = x - l.a.x
    const py = y - l.a.y
    const pz = z - l.a.z
    const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz + 1e-9)))
    return [Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (l.ra + (l.rb - l.ra) * t), t] as const
  }
  // Each limb only touches grid cells near it, so the fill stays quick.
  const lo = box.min
  for (const l of limbs) {
    const m = Math.max(l.ra, l.rb) + 0.09
    const rng = (a: number, b: number, o: number, n: number) => [Math.max(0, Math.floor((Math.min(a, b) - m - o) / cell)), Math.min(n - 1, Math.ceil((Math.max(a, b) + m - o) / cell))]
    const [x0, x1] = rng(l.a.x, l.b.x, lo.x, nx)
    const [y0, y1] = rng(l.a.y, l.b.y, lo.y, ny)
    const [z0, z1] = rng(l.a.z, l.b.z, lo.z, nz)
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const i = at(x, y, z)
          const d = dist(l, lo.x + x * cell, lo.y + y * cell, lo.z + z * cell)[0]
          const f = F[i]
          const h = Math.max(k - Math.abs(f - d), 0) / k
          F[i] = Math.min(f, d) - h * h * h * k * (1 / 6)
        }
  }
  // Fabric folds.
  for (let z = 0, i = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++, i++) {
        if (Math.abs(F[i]) > 0.03) continue
        const X = lo.x + x * cell
        const Y = lo.y + y * cell
        const Z = lo.z + z * cell
        const w = Math.sin(X * 14 + Y * 33 + 2.2 * Math.sin(Z * 13 + Y * 9)) * Math.sin(Y * 17 - X * 25 + 1.7 * Math.sin(X * 11))
        F[i] += 0.0034 * w * Math.abs(w)
      }

  const vid = new Int32Array(nx * ny * nz).fill(-1)
  const pos: number[] = []
  const idx: number[] = []
  const E = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]]
  const c = new Float32Array(8)
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        let mask = 0
        for (let j = 0; j < 8; j++) {
          c[j] = F[at(x + (j & 1), y + ((j >> 1) & 1), z + (j >> 2))]
          if (c[j] < 0) mask |= 1 << j
        }
        if (mask === 0 || mask === 255) continue
        let sx = 0
        let sy = 0
        let sz = 0
        let n = 0
        for (const [p, q] of E) {
          if (c[p] < 0 === c[q] < 0) continue
          const t = c[p] / (c[p] - c[q])
          sx += (p & 1) + ((q & 1) - (p & 1)) * t
          sy += ((p >> 1) & 1) + (((q >> 1) & 1) - ((p >> 1) & 1)) * t
          sz += (p >> 2) + ((q >> 2) - (p >> 2)) * t
          n++
        }
        vid[at(x, y, z)] = pos.length / 3
        pos.push(lo.x + (x + sx / n) * cell, lo.y + (y + sy / n) * cell, lo.z + (z + sz / n) * cell)
      }
  const quad = (a: number, b: number, d: number, e: number, flip: boolean) => {
    if (a < 0 || b < 0 || d < 0 || e < 0) return
    if (flip) idx.push(a, d, b, b, d, e)
    else idx.push(a, b, d, b, e, d)
  }
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const s = F[at(x, y, z)] < 0
        if (s !== F[at(x + 1, y, z)] < 0) quad(vid[at(x, y - 1, z - 1)], vid[at(x, y, z - 1)], vid[at(x, y - 1, z)], vid[at(x, y, z)], !s)
        if (s !== F[at(x, y + 1, z)] < 0) quad(vid[at(x - 1, y, z - 1)], vid[at(x, y, z - 1)], vid[at(x - 1, y, z)], vid[at(x, y, z)], s)
        if (s !== F[at(x, y, z + 1)] < 0) quad(vid[at(x - 1, y - 1, z)], vid[at(x, y - 1, z)], vid[at(x - 1, y, z)], vid[at(x, y, z)], !s)
      }
  const col = new Float32Array(pos.length)
  const p = new THREE.Vector3()
  const cc = new THREE.Color()
  for (let i = 0; i < pos.length; i += 3) {
    p.set(pos[i], pos[i + 1], pos[i + 2])
    let best = Infinity
    let bt = 0
    let tag = ''
    for (const l of limbs) {
      const [d, t] = dist(l, p.x, p.y, p.z)
      if (d < best) {
        best = d
        bt = t
        tag = l.tag
      }
    }
    cc.set(paint(tag, bt, p))
    col.set([cc.r, cc.g, cc.b], i)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
