// Renders one shot of the film to video, frame by frame.
// node film/render.mjs <shot> <out.mp4|out.jpg> [--from s] [--to s] [--fps 60] [--scale 1.3333] [--every s (stills)]
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [shot, out, ...rest] = process.argv.slice(2)
const opt = (k, d) => (rest.includes(`--${k}`) ? Number(rest[rest.indexOf(`--${k}`) + 1]) : d)
const fps = opt('fps', 60)
const scale = opt('scale', 4 / 3)
// The shots of the site itself are laid out smaller so its text is readable on video.
const app = ['theater', 'lab', 'board', 'limits'].includes(shot)
const [W, H] = app ? [1440, 810] : [1920, 1080]
const stills = opt('every', 0)
const dir = mkdtempSync(join(tmpdir(), 'gs-film-'))
const chrome = spawn(
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--use-angle=metal', '--enable-gpu', '--hide-scrollbars', '--no-first-run', '--force-color-profile=srgb', '--remote-debugging-port=0', `--user-data-dir=${dir}`, `--window-size=${W},${H}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] },
)
const url = await new Promise((res, rej) => {
  let buf = ''
  chrome.stderr.on('data', (d) => {
    const m = (buf += d).match(/ws:\/\/[^\s]+/)
    if (m) res(m[0])
  })
  setTimeout(() => rej(new Error('Chrome did not start')), 20000).unref()
})
const page = (await (await fetch(`http://127.0.0.1:${new URL(url).port}/json`)).json()).find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const wait = new Map()
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id) wait.get(m.id)?.(m)
  else if (m.method === 'Runtime.exceptionThrown') console.log(`[${shot} error]`, m.params.exceptionDetails.exception?.description?.slice(0, 600))
  else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'info'].includes(m.params.type)) console.log(`[${shot}]`, ...m.params.args.map((a) => String(a.value ?? a.description).slice(0, 300)))
}
const send = (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params }))))
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate failed')
  return r.result?.result?.value
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let code = 0
try {
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(new URL('./clock.js', import.meta.url), 'utf8') })
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: (scale * 1920) / W, mobile: false })
  await send('Page.navigate', { url: `http://localhost:5180/film/index.html?shot=${shot}` })
  const t0 = Date.now()
  for (;;) {
    await sleep(25)
    const s = await ev('window.__tick && (window.__tick(16.667), window.__error || (window.__ready ? "ok" : ""))').catch(() => '')
    if (s === 'ok') break
    if (s) throw new Error(s)
    if (Date.now() - t0 > 90000) throw new Error('timed out waiting for the shot to load')
  }
  // Settle: shaders compiled, textures uploaded.
  for (let i = 0; i < 20; i++) await ev('window.__tick(16.667)'), await sleep(10)
  const dur = await ev('window.__start()')
  const from = opt('from', 0)
  const to = Math.min(opt('to', dur), dur)
  const n = Math.round(to * fps)
  const first = Math.round(from * fps)
  const ff = stills
    ? null
    : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', out], { stdio: ['pipe', 'inherit', 'inherit'] })
  const t1 = Date.now()
  let k = 0
  for (let i = 0; i < n; i++) {
    await ev(`window.__frame ? window.__frame(${1000 / fps}) : window.__tick(${1000 / fps})`)
    if (i < first) continue
    if (stills && (i - first) % Math.round(stills * fps)) continue
    const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: stills ? 80 : 96, optimizeForSpeed: true })
    const buf = Buffer.from(s.result.data, 'base64')
    if (stills) writeFileSync(out.replace('.jpg', `-${String(k++).padStart(2, '0')}.jpg`), buf)
    else if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r))
  }
  if (ff) {
    ff.stdin.end()
    await new Promise((r) => ff.on('close', r))
  }
  console.log(`${shot}: ${n - first} frames, ${((Date.now() - t1) / 1000).toFixed(0)} s to capture, ${((t1 - t0) / 1000).toFixed(0)} s to load`)
} catch (e) {
  console.log(`[${shot}]`, e.message)
  code = 1
}
ws.close()
chrome.kill()
await sleep(400)
rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
process.exit(code)
