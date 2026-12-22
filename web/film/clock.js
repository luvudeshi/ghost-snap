// Injected before any page script: a manual clock, so every captured frame is
// exactly 1/fps apart however long it takes to draw. `__tick(ms)` runs one frame.
;(() => {
  let now = 0
  let id = 0
  const t0 = 1766300000000
  const q = new Map()
  const started = new WeakMap()
  performance.now = () => now
  Date.now = () => t0 + now
  window.requestAnimationFrame = (cb) => (q.set(++id, cb), id)
  window.cancelAnimationFrame = (i) => void q.delete(i)
  let seed = 11
  Math.random = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647)
  window.__tick = (dt) => {
    now += dt
    const cbs = [...q.values()]
    q.clear()
    for (const f of cbs) f(now)
    for (const a of document.getAnimations()) {
      if (!started.has(a)) {
        started.set(a, now - dt)
        a.pause()
      }
      const end = a.effect?.getComputedTiming().endTime
      const t = now - started.get(a)
      if (Number.isFinite(end) && t >= end) a.finish()
      else a.currentTime = t
    }
    return now
  }
})()
