// Renders thumb/index.html in headless Chrome and saves a PNG.
// node thumb/render.mjs <out.png> [scale=2] [query]   (dev server on :5180)
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [out = 'thumb.png', scale = '2', query = ''] = process.argv.slice(2)
const [W, H] = (process.env.SIZE ?? '1500x1000').split('x').map(Number)
const dir = mkdtempSync(join(tmpdir(), 'gs-thumb-'))
const chrome = spawn(
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--use-angle=metal', '--enable-gpu', '--hide-scrollbars', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}`, `--window-size=${W},${H}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] },
)
const url = await new Promise((res, rej) => {
  let buf = ''
  chrome.stderr.on('data', (d) => {
    buf += d
    const m = buf.match(/ws:\/\/[^\s]+/)
    if (m) res(m[0])
  })
  setTimeout(() => rej(new Error('Chrome did not start')), 20000).unref()
})
const port = new URL(url).port
const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const wait = new Map()
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id) wait.get(m.id)?.(m)
  else if (m.method === 'Runtime.consoleAPICalled') console.log('[page]', ...m.params.args.map((a) => a.value ?? a.description))
  else if (m.method === 'Runtime.exceptionThrown') console.log('[error]', m.params.exceptionDetails.exception?.description)
}
const send = (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params }))))
try {
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: Number(scale), mobile: false })
  await send('Page.navigate', { url: `http://localhost:5180/thumb/index.html?${query}` })
  for (let i = 0; ; i++) {
    const r = await send('Runtime.evaluate', { expression: 'window.__error || (window.__ready ? "ok" : "")' })
    const v = r.result?.result?.value
    if (v === 'ok') break
    if (v || i > 240) throw new Error(v || 'timed out')
    await new Promise((s) => setTimeout(s, 250))
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
  console.log('saved', out)
} finally {
  ws.close()
  chrome.kill()
  await new Promise((r) => setTimeout(r, 400))
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
