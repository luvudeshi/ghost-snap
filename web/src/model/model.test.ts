// Parity of the TS ports with the Python reference implementations (fixtures from
// `uv run python -m ghostsnap.export_fixtures`).
import { describe, expect, it } from 'vitest'
import { applyEdit, moveBall, type ModelInputs } from './edit'
import { arrivalFeatures, passOutcomeEPA, type EPTable } from './outcome'
import editCases from './__fixtures__/edit_cases.json'
import arrivalCases from './__fixtures__/arrival_cases.json'
import epaCases from './__fixtures__/epa_cases.json'
import epTable from '../../public/models/ep_table.json'

function close(a: unknown, b: unknown, tol = 1e-4): void {
  if (Array.isArray(a) && Array.isArray(b)) {
    expect(a.length).toBe(b.length)
    a.forEach((x, i) => close(x, b[i], tol))
  } else {
    expect(Math.abs((a as number) - (b as number))).toBeLessThan(tol)
  }
}

describe('edit parity', () => {
  it.each(editCases.map((c, i) => [i, c] as const))('case %i', (_, c) => {
    const inp = c.input as unknown as ModelInputs
    const a = c.args as (number | null)[]
    const out = c.kind === 'ball'
      ? moveBall(inp, a[0]!, a[1]!)
      : applyEdit(inp, a[0]!, a[1]!, a[2]!, a[3] ?? undefined, a[4] ?? undefined)
    for (const k of Object.keys(c.expected) as (keyof ModelInputs)[]) close(out[k], (c.expected as never)[k])
  })
})

describe('arrival features parity', () => {
  it.each(arrivalCases.map((c, i) => [i, c] as const))('case %i', (_, c) => {
    const f = arrivalFeatures(c.final as [number, number][], c.prev as [number, number][], c.cats, c.mask,
      c.ball as [number, number], c.los_x, c.nfo)
    close(f, c.expected, 1e-3)
  })
})

describe('EPA parity', () => {
  it.each(epaCases.map((c, i) => [i, c] as const))('case %i', (_, c) => {
    const [dn, tg, yl, pc, pi, g] = c.args
    close(passOutcomeEPA(epTable as unknown as EPTable, dn, tg, yl, pc, pi, g), c.expected, 1e-6)
  })
})

import { smoothBasis, smoothDeviations } from './smooth'
import projP from './__fixtures__/smooth_projection.json'

describe('smooth projection parity', () => {
  it('Q Qᵀ equals the Python projection', () => {
    const Q = smoothBasis()
    const P = (projP as number[][]).map((row, t) => row.map((_, u) => Q.reduce((a, q) => a + q[t] * q[u], 0)))
    close(P, projP, 1e-5)
  })
  it('projects a random series like Python', () => {
    const T = 64
    const x = new Float32Array(T * 2).map(() => Math.random() - 0.5)
    const want = Array.from({ length: T }, (_, t) => (projP as number[][])[t].reduce((a, p, u) => a + p * x[u * 2], 0))
    smoothDeviations(x, 1, 1)
    close(Array.from({ length: T }, (_, t) => x[t * 2]), want, 1e-4)
  })
})
