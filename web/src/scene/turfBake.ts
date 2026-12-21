import * as THREE from 'three'
import { FIELD_LENGTH, FIELD_WIDTH, HASH_Y } from '../lib/field'

/** Extent of the painted turf in data coordinates (field plus a 6-yd apron). */
export const TURF = { x0: -6, x1: FIELD_LENGTH + 6, y0: -6, y1: FIELD_WIDTH + 6 }

/**
 * Field markings that are easier to letter than to compute in a shader
 * (yard numbers, arrows, end-zone wordmarks). Drawn with x right / y down so
 * the near-sideline numbers read upright from the broadcast camera.
 */
function drawOverlay(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const sx = w / (TURF.x1 - TURF.x0)
  const sy = h / (TURF.y1 - TURF.y0)
  g.setTransform(sx, 0, 0, sy, -TURF.x0 * sx, -TURF.y0 * sy) // draw in yards
  g.fillStyle = '#ffffff'
  g.textBaseline = 'alphabetic'

  const W = FIELD_WIDTH
  const numberHeight = 2 // 6 ft
  const font = `900 ${numberHeight * 1.38}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`

  const drawNumber = (lineX: number, label: string, farSide: boolean) => {
    g.save()
    // Number tops are 9 yd from the sideline, bottoms face the sideline.
    const cy = farSide ? 8 : W - 8
    g.translate(lineX, cy)
    if (farSide) g.rotate(Math.PI)
    g.font = font
    g.scale(0.82, 1)
    const half = numberHeight / 2
    g.textAlign = 'right'
    g.fillText(label[0], -0.32 / 0.82, half)
    g.textAlign = 'left'
    g.fillText(label[1], 0.32 / 0.82, half)
    g.restore()
    // Direction arrow toward the nearer goal line (not at midfield).
    if (lineX !== 60) {
      const dir = lineX < 60 ? -1 : 1
      const ax = lineX + dir * 2.45
      const ay = farSide ? cy + 0.55 : cy - 0.55
      g.beginPath()
      g.moveTo(ax + dir * 0.5, ay)
      g.lineTo(ax, ay - 0.28)
      g.lineTo(ax, ay + 0.28)
      g.closePath()
      g.fill()
    }
  }
  for (let yard = 10; yard <= 50; yard += 10) {
    const label = String(yard)
    const left = 10 + yard
    const right = 110 - yard
    for (const far of [false, true]) {
      drawNumber(left, label, far)
      if (right !== left) drawNumber(right, label, far)
    }
  }

  // End-zone wordmarks (no league or team marks).
  const endText = (cx: number, text: string, rot: number) => {
    g.save()
    g.translate(cx, W / 2)
    g.rotate(rot)
    g.font = `900 6px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.scale(0.9, 1)
    g.lineWidth = 0.35
    g.strokeStyle = 'rgba(102,240,255,0.95)'
    g.strokeText(text, 0, 0.2)
    g.fillStyle = 'rgba(236,244,255,0.94)'
    g.fillText(text, 0, 0.2)
    g.restore()
  }
  endText(5, 'GHOST', -Math.PI / 2)
  endText(115, 'SNAP', Math.PI / 2)

  // Midfield ring wordmark.
  g.save()
  g.translate(60, W / 2)
  g.strokeStyle = 'rgba(102,240,255,0.9)'
  g.lineWidth = 0.22
  g.beginPath()
  g.arc(0, 0, 4.2, 0, Math.PI * 2)
  g.stroke()
  g.lineWidth = 0.08
  g.beginPath()
  g.arc(0, 0, 3.6, 0, Math.PI * 2)
  g.stroke()
  g.fillStyle = 'rgba(236,244,255,0.9)'
  g.font = `900 1.5px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('GHOST', 0, -0.75)
  g.fillText('SNAP', 0, 0.85)
  g.restore()
  return c
}

const bakeVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const bakeFragment = /* glsl */ `
precision highp float;
uniform sampler2D uOverlay;
uniform vec2 uMin;
uniform vec2 uMax;
uniform vec2 uHash;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}
float band(float d, float halfW, float aa) { return 1.0 - smoothstep(halfW - aa, halfW + aa, d); }
float inRange(float v, float a, float b) { return step(a, v) * step(v, b); }

void main() {
  vec2 f = mix(uMin, uMax, vUv);
  float x = f.x, y = f.y;
  float W = ${FIELD_WIDTH.toFixed(4)};
  float aa = 0.035;

  // Grass: 5-yard mowing stripes, cross-mow, large-scale wear and fine grain.
  float stripe = mod(floor((x - 10.0) / 5.0), 2.0);
  float cross = mod(floor(y / 5.33), 2.0);
  vec3 g1 = vec3(0.115, 0.330, 0.150);
  vec3 g2 = vec3(0.090, 0.270, 0.120);
  vec3 col = mix(g1, g2, stripe);
  col *= 1.0 - 0.035 * cross;
  float big = fbm(f * 0.12);
  float mid = fbm(f * 0.9 + 3.0);
  float grain = hash(floor(f * 30.0)) * 0.6 + hash(floor(f * 61.0)) * 0.4;
  col *= 0.80 + 0.22 * big + 0.12 * mid + 0.10 * grain;
  // Wear between the hashes where most snaps happen.
  float wear = smoothstep(9.0, 2.0, abs(y - W * 0.5)) * smoothstep(0.55, 0.8, fbm(f * 0.6 + 9.0));
  col = mix(col, vec3(0.20, 0.27, 0.12), 0.35 * wear);

  bool field = x >= 0.0 && x <= 120.0 && y >= 0.0 && y <= W;
  bool endzone = field && (x < 10.0 || x > 110.0);
  if (endzone) col = mix(col, vec3(0.035, 0.075, 0.18) * (0.85 + 0.3 * grain), 0.88);
  if (!field) col = vec3(0.075, 0.20, 0.10) * (0.78 + 0.25 * big + 0.12 * grain);

  float paint = 0.0;
  // Yard lines every 5 yd (4 in wide), goal lines 8 in wide.
  float xm = mod(x - 10.0 + 2.5, 5.0) - 2.5;
  float inY = inRange(y, 0.0, W);
  paint = max(paint, band(abs(xm), 0.056, aa) * inRange(x, 9.9, 110.1) * inY);
  paint = max(paint, band(abs(x - 10.0), 0.11, aa) * inY);
  paint = max(paint, band(abs(x - 110.0), 0.11, aa) * inY);
  // Six-foot white border around the field of play.
  float border = inRange(x, -2.0, 122.0) * inRange(y, -2.0, W + 2.0) * (1.0 - inRange(x, 0.0, 120.0) * inRange(y, 0.0, W));
  paint = max(paint, border);
  // One-yard hash marks (sideline and inbound), skipping the 5-yd lines.
  float xi = abs(x - floor(x + 0.5));
  float onYard = inRange(x, 10.5, 109.5) * step(0.5, abs(mod(floor(x + 0.5), 5.0) - 0.0) );
  float hashBands = inRange(y, 0.33, 1.0) + inRange(y, W - 1.0, W - 0.33)
                  + inRange(y, uHash.x, uHash.x + 0.667) + inRange(y, uHash.y - 0.667, uHash.y);
  paint = max(paint, band(xi, 0.056, aa) * onYard * min(hashBands, 1.0));
  // Two-point conversion marks.
  paint = max(paint, band(abs(x - 13.0), 0.056, aa) * inRange(y, W * 0.5 - 0.5, W * 0.5 + 0.5));
  paint = max(paint, band(abs(x - 107.0), 0.056, aa) * inRange(y, W * 0.5 - 0.5, W * 0.5 + 0.5));

  vec3 white = vec3(0.86, 0.88, 0.86) * (0.88 + 0.12 * grain);
  col = mix(col, white, paint * 0.94);

  vec4 ov = texture2D(uOverlay, vec2(vUv.x, 1.0 - vUv.y));
  col = mix(col, ov.rgb * (0.9 + 0.1 * grain), ov.a * 0.95);

  // Store linear colour.
  gl_FragColor = vec4(pow(col, vec3(2.2)), 1.0);
}
`

const caches = new WeakMap<THREE.WebGLRenderer, Map<number, THREE.Texture>>()

/**
 * Bakes the procedural turf shader once into a mip-mapped render target and
 * returns its texture (cached per resolution).
 */
export function bakeTurf(gl: THREE.WebGLRenderer, width: number): THREE.Texture {
  let cache = caches.get(gl)
  if (!cache) {
    cache = new Map()
    caches.set(gl, cache)
  }
  const hit = cache.get(width)
  if (hit) return hit
  const aspect = (TURF.y1 - TURF.y0) / (TURF.x1 - TURF.x0)
  const height = Math.round(width * aspect)
  const overlay = new THREE.CanvasTexture(drawOverlay(Math.min(width, 4096), Math.min(height, 2048)))
  overlay.anisotropy = 4
  const rt = new THREE.WebGLRenderTarget(width, height, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  })
  const mat = new THREE.ShaderMaterial({
    vertexShader: bakeVertex,
    fragmentShader: bakeFragment,
    uniforms: {
      uOverlay: { value: overlay },
      uMin: { value: new THREE.Vector2(TURF.x0, TURF.y0) },
      uMax: { value: new THREE.Vector2(TURF.x1, TURF.y1) },
      uHash: { value: new THREE.Vector2(HASH_Y[0], HASH_Y[1]) },
    },
    depthTest: false,
    depthWrite: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)
  const scene = new THREE.Scene()
  scene.add(quad)
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const prevTarget = gl.getRenderTarget()
  const prevTone = gl.toneMapping
  gl.toneMapping = THREE.NoToneMapping
  gl.setRenderTarget(rt)
  gl.render(scene, cam)
  gl.setRenderTarget(prevTarget)
  gl.toneMapping = prevTone
  mat.dispose()
  quad.geometry.dispose()
  overlay.dispose()
  rt.texture.anisotropy = gl.capabilities.getMaxAnisotropy()
  rt.texture.colorSpace = THREE.LinearSRGBColorSpace
  cache.set(width, rt.texture)
  return rt.texture
}

/** Tiling roughness/puddle map for the wet-turf look. */
export function makeWetMap(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  const rnd = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453
    return s - Math.floor(s)
  }
  const noise = (x: number, y: number) => {
    const i = Math.floor(x)
    const j = Math.floor(y)
    const fx = x - i
    const fy = y - j
    const u = fx * fx * (3 - 2 * fx)
    const v = fy * fy * (3 - 2 * fy)
    const wrap = (n: number, m: number) => ((n % m) + m) % m
    const m = 8
    const a = rnd(wrap(i, m), wrap(j, m))
    const b = rnd(wrap(i + 1, m), wrap(j, m))
    const c = rnd(wrap(i, m), wrap(j + 1, m))
    const d = rnd(wrap(i + 1, m), wrap(j + 1, m))
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise((x / size) * 8, (y / size) * 8) * 0.65 + noise((x / size) * 16, (y / size) * 16) * 0.35
      // Low values = glossy puddles, high = matte grass.
      const r = Math.round(255 * Math.min(1, Math.max(0.25, 0.35 + n * 0.75)))
      const k = (y * size + x) * 4
      data[k] = r
      data[k + 1] = r
      data[k + 2] = r
      data[k + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, size, size)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(10, 5)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}
