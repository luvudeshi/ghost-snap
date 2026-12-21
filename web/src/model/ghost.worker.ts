/// <reference lib="webworker" />
// In-browser GhostNet inference (onnxruntime-web: WebGPU when available, else WASM).
// encoder.onnx  (hist, static, cats, glob, agent_mask, last_vel) -> (mean, logvar, tokens, pf)
// flow_step.onnx (tokens, pf, agent_mask, x, tau) -> v      [Heun integration, S samples batched]
// outcome.onnx  (f) -> [p_complete, p_int, yards_if_complete]
import * as ort from 'onnxruntime-web/wasm'
import type { ModelInputs } from './edit'
import { arrivalFeatures } from './outcome'
import { smoothDeviations } from './smooth'

export interface SimRequest {
  id: number
  inputs: ModelInputs
  nfo: number
  ball: [number, number]
  losX: number
  predMask: number[]
  samples: number
  steps: number
}

export interface SimResult {
  id: number
  mean: number[][][] // [N][T][2] absolute positions
  sigma: number[][] // [N][T]
  samples: number[][][][] // [S][N][T][2] absolute positions
  outcome: { pComplete: number; pInt: number; yards: number }
  outcomeSamples: { pComplete: number[] }
  ms: number
  backend: string
}

let enc: ort.InferenceSession | null = null
let step: ort.InferenceSession | null = null
let outc: ort.InferenceSession | null = null
let backend = 'wasm'
const T_OUT = 64
const FLOW_SIGMA = 1.0

async function init(base: string, ortBase: string) {
  ort.env.wasm.wasmPaths = ortBase
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1
  // WASM is the reliable default; WebGPU only when explicitly requested (?gpu=1).
  const providers: string[] = []
  // (WebGPU build not shipped in the draft)
  providers.push('wasm')
  base = base.split('?')[0]
  const opts = { executionProviders: providers, graphOptimizationLevel: 'all' as const }
  ;[enc, step, outc] = await Promise.all([
    ort.InferenceSession.create(`${base}/encoder.onnx`, opts),
    ort.InferenceSession.create(`${base}/flow_step.onnx`, opts),
    ort.InferenceSession.create(`${base}/outcome.onnx`, { executionProviders: ['wasm'] }),
  ])
  backend = providers[0]
}

const f32 = (a: number[], dims: number[]) => new ort.Tensor('float32', Float32Array.from(a), dims)
const i64 = (a: number[], dims: number[]) => new ort.Tensor('int64', BigInt64Array.from(a.map((x) => BigInt(x))), dims)
const bool = (a: number[], dims: number[]) => new ort.Tensor('bool', Uint8Array.from(a.map((x) => (x ? 1 : 0))), dims)

function tile(t: ort.Tensor, S: number): ort.Tensor {
  const data = t.data as Float32Array | Uint8Array
  const out = new (data.constructor as Float32ArrayConstructor)(data.length * S)
  for (let s = 0; s < S; s++) out.set(data as Float32Array, s * data.length)
  return new ort.Tensor(t.type, out, [S, ...t.dims.slice(1)])
}

function randn(n: number): Float32Array {
  const a = new Float32Array(n)
  for (let i = 0; i < n; i += 2) {
    const u = Math.max(Math.random(), 1e-9)
    const v = Math.random()
    const r = Math.sqrt(-2 * Math.log(u))
    a[i] = r * Math.cos(2 * Math.PI * v)
    if (i + 1 < n) a[i + 1] = r * Math.sin(2 * Math.PI * v)
  }
  return a
}

async function simulate(req: SimRequest): Promise<SimResult> {
  const t0 = performance.now()
  const m = req.inputs
  const N = m.agent_mask.length
  const T = m.hist[0].length
  const feeds = {
    hist: f32(m.hist.flat(2), [1, N, T, 11]),
    static: f32(m.static.flat(), [1, N, 6]),
    cats: i64(m.cats.flat(), [1, N, 3]),
    glob: f32(m.glob, [1, 3]),
    agent_mask: bool(m.agent_mask, [1, N]),
    last_vel: f32(m.last_vel.flat(), [1, N, 2]),
  }
  const o = await enc!.run(feeds)
  const mean = o.mean.data as Float32Array // [1,N,T_OUT,2]
  const logvar = o.logvar.data as Float32Array // [1,N,T_OUT,1]
  const S = req.samples
  const tokens = tile(o.tokens, S)
  const pf = tile(o.pf, S)
  const mask = tile(feeds.agent_mask, S)
  const D = N * T_OUT * 2
  let x = randn(S * D)
  const dt = 1 / req.steps
  for (let k = 0; k < req.steps; k++) {
    const tau = new Float32Array(S).fill(k * dt)
    const v1 = (await step!.run({ tokens, pf, agent_mask: mask, x: new ort.Tensor('float32', x, [S, N, T_OUT * 2]), tau: new ort.Tensor('float32', tau, [S]) })).v.data as Float32Array
    const xp = new Float32Array(x.length)
    for (let j = 0; j < x.length; j++) xp[j] = x[j] + dt * v1[j]
    const tau2 = new Float32Array(S).fill((k + 1) * dt)
    const v2 = (await step!.run({ tokens, pf, agent_mask: mask, x: new ort.Tensor('float32', xp, [S, N, T_OUT * 2]), tau: new ort.Tensor('float32', tau2, [S]) })).v.data as Float32Array
    const nx = new Float32Array(x.length)
    for (let j = 0; j < x.length; j++) nx[j] = x[j] + dt * 0.5 * (v1[j] + v2[j])
    x = nx
  }
  smoothDeviations(x, S, N)
  const Tn = Math.min(req.nfo, T_OUT)
  const absMean: number[][][] = []
  const sigma: number[][] = []
  for (let i = 0; i < N; i++) {
    const row: number[][] = []
    const sr: number[] = []
    for (let t = 0; t < Tn; t++) {
      const b = (i * T_OUT + t) * 2
      row.push([m.last_pos[i][0] + mean[b], m.last_pos[i][1] + mean[b + 1]])
      sr.push(Math.exp(0.5 * logvar[i * T_OUT + t]))
    }
    absMean.push(row)
    sigma.push(sr)
  }
  const samples: number[][][][] = []
  for (let s = 0; s < S; s++) {
    const sm: number[][][] = []
    for (let i = 0; i < N; i++) {
      const row: number[][] = []
      for (let t = 0; t < Tn; t++) {
        const b = (i * T_OUT + t) * 2
        row.push([absMean[i][t][0] + x[s * D + b] * FLOW_SIGMA, absMean[i][t][1] + x[s * D + b + 1] * FLOW_SIGMA])
      }
      sm.push(row)
    }
    samples.push(sm)
  }
  // outcome at arrival: predicted players from trajectories, others stay at last pre-throw spot
  const arrival = (traj: number[][][]) => {
    const fin: [number, number][] = []
    const prev: [number, number][] = []
    for (let i = 0; i < N; i++) {
      if (req.predMask[i] && traj[i].length) {
        fin.push(traj[i][Tn - 1] as [number, number])
        prev.push((traj[i][Math.max(Tn - 2, 0)] ?? traj[i][Tn - 1]) as [number, number])
      } else {
        fin.push(m.last_pos[i] as [number, number])
        prev.push(m.last_pos[i] as [number, number])
      }
    }
    return arrivalFeatures(fin, prev, m.cats, m.agent_mask, req.ball, req.losX, req.nfo)
  }
  const feats = [arrival(absMean), ...samples.map(arrival)]
  const res = (await outc!.run({ f: f32(feats.flat(), [feats.length, feats[0].length]) })).out.data as Float32Array
  const pc = (r: number) => res[r * 3]
  return {
    id: req.id,
    mean: absMean,
    sigma,
    samples,
    outcome: { pComplete: res[0], pInt: res[1], yards: res[2] },
    outcomeSamples: { pComplete: Array.from({ length: S }, (_, s) => pc(s + 1)) },
    ms: performance.now() - t0,
    backend,
  }
}

let ready: Promise<void> | null = null
self.onmessage = async (e: MessageEvent) => {
  const msg = e.data
  if (msg.type === 'init') {
    ready = init(msg.base, msg.ortBase)
    try {
      await ready
      self.postMessage({ type: 'ready', backend })
    } catch (err) {
      self.postMessage({ type: 'error', error: String(err) })
    }
  } else if (msg.type === 'simulate') {
    await ready
    try {
      self.postMessage({ type: 'result', result: await simulate(msg.req as SimRequest) })
    } catch (err) {
      self.postMessage({ type: 'error', id: msg.req.id, error: String(err) })
    }
  }
}
