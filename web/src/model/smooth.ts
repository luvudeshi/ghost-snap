// Smooth temporal projection of flow-sample deviations (mirror of scene.py::smooth_projection).
const SMOOTH_K = 6

/** Orthonormal basis of sin((k-1/2)*pi*(t+1)/T), k=1..K: same projection as scene.py::smooth_projection. */
export function smoothBasis(T = 64, K = SMOOTH_K): Float64Array[] {
  const Q: Float64Array[] = []
  for (let k = 1; k <= K; k++) {
    const v = new Float64Array(T)
    for (let t = 0; t < T; t++) v[t] = Math.sin(((k - 0.5) * Math.PI * (t + 1)) / T)
    for (const q of Q) {
      let d = 0
      for (let t = 0; t < T; t++) d += q[t] * v[t]
      for (let t = 0; t < T; t++) v[t] -= d * q[t]
    }
    let n = 0
    for (let t = 0; t < T; t++) n += v[t] * v[t]
    n = Math.sqrt(n)
    for (let t = 0; t < T; t++) v[t] /= n
    Q.push(v)
  }
  return Q
}
const Q = smoothBasis()

/** Project each (sample, agent, coord) deviation series onto the smooth basis, in place. x: [S][N][T*2]. */
export function smoothDeviations(x: Float32Array, S: number, N: number, T = 64): void {
  const tmp = new Float64Array(T)
  for (let s = 0; s < S; s++)
    for (let i = 0; i < N; i++)
      for (let c = 0; c < 2; c++) {
        const off = (s * N + i) * T * 2 + c
        tmp.fill(0)
        for (const q of Q) {
          let d = 0
          for (let t = 0; t < T; t++) d += q[t] * x[off + t * 2]
          for (let t = 0; t < T; t++) tmp[t] += d * q[t]
        }
        for (let t = 0; t < T; t++) x[off + t * 2] = tmp[t]
      }
}
