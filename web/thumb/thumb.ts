/**
 * Devpost thumbnail: a one-off poster scene (dev only, never part of the site build).
 * Render it with `node thumb/render.mjs` while a Vite dev server is running.
 */
import { BloomEffect, Effect, EffectComposer, EffectPass, HueSaturationEffect, RenderPass, ToneMappingEffect, ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js'
import '@fontsource-variable/big-shoulders-display'
import { type Limb, sculpt } from './sculpt'
import title from './title.json'

/** Stretches the range so highlights reach white, and darkens only the top corners. */
class LevelsEffect extends Effect {
  constructor() {
    super(
      'LevelsEffect',
      `void mainImage(const in vec4 c, const in vec2 uv, out vec4 o){
        vec3 x=clamp((c.rgb-.012)/.80,0.,1.);
        x=mix(x,x*x*(3.-2.*x),.35);
        float d=length((uv-vec2(.5,.42))*vec2(1.,.8));
        o=vec4(x*(1.-.55*smoothstep(.42,.82,d)),c.a);
      }`,
    )
  }
}

const CYAN = new THREE.Color('#3fe0ff')
const GOLD = new THREE.Color('#ffd23f')
const HOT = new THREE.Color('#ff7a1a')
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** Small seeded generator so every render is identical. */
let seed = 7
const rnd = () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true })
renderer.setPixelRatio(devicePixelRatio)
renderer.setSize(innerWidth, innerHeight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap
document.body.append(renderer.domElement)

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(31, innerWidth / innerHeight, 0.1, 200)
camera.position.set(0, 1.35, 9.6)
camera.lookAt(0, 2.22, 0)
const pmrem = new THREE.PMREMGenerator(renderer)
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture
scene.environmentIntensity = 0.2

/** Where the ball is: the whole picture radiates from here. */
const BALL = V(1.98, 4.12, 0.25)

/* ------------------------------------------------------------ backdrop */
{
  const mat = new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: { uBall: { value: new THREE.Vector2(0.735, 0.83) }, uAspect: { value: innerWidth / innerHeight } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform vec2 uBall; uniform float uAspect;
      float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
      float h2(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
      float n1(float x){ float i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(h1(i),h1(i+1.),f); }
      float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n2(p); p=p*2.03+7.1; a*=.5; } return s; }
      // One tier of out-of-focus crowd lights following the curve of the bowl.
      vec3 crowd(vec2 uv, float scale, float s0){
        vec2 q = uv*scale; vec2 id=floor(q); vec3 c=vec3(0.);
        for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
          vec2 g=id+vec2(x,y); float r=h2(g+s0);
          vec2 o=vec2(h2(g+s0+3.1),h2(g+s0+5.7));
          float d=length(q-g-o); float rad=.16+.26*h2(g+s0+9.);
          float disc=smoothstep(rad,rad*.82,d)*(.55+.45*smoothstep(rad*.45,rad,d));
          vec3 tint = r<.45? vec3(.12,.42,1.0) : r<.7? vec3(.15,.9,1.) : r<.88? vec3(1.,.62,.2) : vec3(1.,.95,.85);
          c+=tint*disc*pow(h2(g+s0+1.7),3.2);
        }
        return c;
      }
      void main(){
        vec2 p=(vUv-uBall)*vec2(uAspect,1.);
        float r=length(p), a=atan(p.y,p.x);
        float warm=smoothstep(1.05,0.0,r);
        float side=smoothstep(.95,.15,vUv.x);
        vec3 base=mix(vec3(.012,.03,.13),vec3(.0,.13,.36),side);
        base=mix(base,vec3(.42,.07,.02),warm*.85);
        base+=vec3(1.3,.42,.06)*pow(warm,3.2)*.75;
        // stands: two tiers that bow with the bowl
        float bow=.09*pow(abs(vUv.x-.5)*2.,2.);
        float y=vUv.y-bow;
        float t1=smoothstep(.30,.36,y)*(1.-smoothstep(.55,.565,y));
        float t2=smoothstep(.60,.612,y)*(1.-smoothstep(.80,.87,y));
        vec3 people=(crowd(vec2(vUv.x*1.5,y),46.,1.)+crowd(vec2(vUv.x*1.5,y)+.13,29.,41.)*.6)*t1*1.6+crowd(vec2(vUv.x*1.5,y),62.,20.)*t2*1.3;
        people*=mix(vec3(.55,.95,1.35),vec3(1.5,.75,.35),warm);
        vec3 c=base*(.65+.35*(t1+t2))+people*(.24+.22*side+warm*.2);
        // ribbon board between tiers
        float rb=smoothstep(.567,.572,y)*(1.-smoothstep(.592,.597,y));
        c+=rb*mix(vec3(.02,.55,1.),vec3(1.,.4,.05),smoothstep(.35,.8,vUv.x))*(.5+.35*n1(vUv.x*26.))*.7;
        // smoke lit by the ball and the floodlights
        float sm=fbm(vec2(vUv.x*3.2,vUv.y*2.6)+fbm(vUv*4.)*.9);
        c+=mix(vec3(.02,.25,.6),vec3(1.,.3,.05),warm)*pow(sm,2.4)*.9;
        // speed rays out of the ball
        float ray=pow(n1(a*21.+3.),3.)*.75+pow(n1(a*57.),5.)*.8;
        ray*=smoothstep(.02,.35,r)*exp(-r*1.15);
        c+=ray*mix(vec3(.1,.75,1.25),vec3(1.7,.72,.16),smoothstep(1.,.12,r))*1.25;
        c*=1.-.35*smoothstep(.26,.0,vUv.y);
        gl_FragColor=vec4(c,1.);
      }`,
  })
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)
  m.frustumCulled = false
  m.renderOrder = -100
  scene.add(m)
}

/* ------------------------------------------------------------ soft sprites */
function glowTexture(kind: 'glow' | 'star'): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(256, 256, 0, 256, 256, 256)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.12, 'rgba(255,255,255,.55)')
  grad.addColorStop(0.4, 'rgba(255,255,255,.12)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  if (kind === 'glow') {
    g.fillStyle = grad
    g.fillRect(0, 0, 512, 512)
  } else {
    g.globalCompositeOperation = 'lighter'
    for (const [ang, w, l] of [[0, 5, 256], [Math.PI / 2, 5, 220], [Math.PI / 4, 2.5, 120], [-Math.PI / 4, 2.5, 120]]) {
      g.save()
      g.translate(256, 256)
      g.rotate(ang)
      const lg = g.createLinearGradient(-l, 0, l, 0)
      lg.addColorStop(0, 'rgba(255,255,255,0)')
      lg.addColorStop(0.5, 'rgba(255,255,255,1)')
      lg.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = lg
      g.beginPath()
      g.moveTo(-l, 0)
      g.quadraticCurveTo(0, w, l, 0)
      g.quadraticCurveTo(0, -w, -l, 0)
      g.fill()
      g.restore()
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
const glowT = glowTexture('glow')
const starT = glowTexture('star')
function sprite(map: THREE.Texture, color: THREE.Color, k: number, pos: THREE.Vector3, sx: number, sy = sx, order = 0) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: color.clone().multiplyScalar(k), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
  s.position.copy(pos)
  s.scale.set(sx, sy, 1)
  s.renderOrder = order
  scene.add(s)
  return s
}

/* ------------------------------------------------------------ floodlights */
for (const [x, y, z, s, tint] of [
  [-6.6, 7.2, -9, 1, '#bfe9ff'],
  [-2.6, 7.75, -11, 0.72, '#cfeeff'],
] as const) {
  const col = new THREE.Color(tint)
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 6; c++) {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.115 * s, 20), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(7) }))
      lamp.position.set(x + (c - 2.5) * 0.31 * s, y + (r - 1) * 0.31 * s, z)
      lamp.rotation.z = 0.1
      scene.add(lamp)
    }
  sprite(glowT, col, 0.4, V(x, y, z + 0.1), 6.5 * s)
  sprite(starT, col, 1.1, V(x, y, z + 0.2), 9 * s, 5 * s)
}

/* ------------------------------------------------------------ lights */
const key = new THREE.DirectionalLight('#eaf0ff', 1.15)
key.position.set(-2.5, 6.5, 6)
scene.add(key)
const rimWarm = new THREE.SpotLight('#ff9a2e', 420, 0, 1.0, 0.8)
rimWarm.position.set(5.6, 5.2, -3.2)
rimWarm.target.position.set(1, 2.4, 0)
scene.add(rimWarm, rimWarm.target)
const rimCool = new THREE.SpotLight('#19c8ff', 520, 0, 1.0, 0.8)
rimCool.position.set(-4.4, 4.4, -3.4)
rimCool.target.position.set(1, 2.4, 0)
scene.add(rimCool, rimCool.target)
const ballLight = new THREE.PointLight('#ffa237', 13, 7, 1.7)
ballLight.position.copy(BALL).add(V(0.1, 0, 0.75))
scene.add(ballLight)
const under = new THREE.DirectionalLight('#2a6cff', 0.7)
under.position.set(-3, -2, 4)
scene.add(under)

/* ------------------------------------------------------------ title */
function letterMeshes(text: string, mat: THREE.Material[], x0: number, scale: number, stretch: number) {
  const g = new THREE.Group()
  const loader = new SVGLoader()
  let x = 0
  for (const ch of text) {
    const gl = (title.glyphs as Record<string, { d: string; adv: number }>)[ch]
    const data = loader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${gl.d}"/></svg>`)
    for (const p of data.paths) {
      // Font outlines are y-up; flip, build shapes, and flip back so holes are detected.
      for (const shape of p.toShapes()) {
        const geo = new THREE.ExtrudeGeometry(shape, { depth: 330, bevelEnabled: true, bevelThickness: 34, bevelSize: 20, bevelSegments: 5, curveSegments: 20 })
        const m = new THREE.Mesh(geo, mat)
        m.position.x = x
        m.castShadow = m.receiveShadow = true
        g.add(m)
      }
    }
    x += gl.adv
  }
  g.scale.set(scale, scale * stretch, scale)
  g.position.set(x0, 0, 0)
  g.userData.width = x * scale
  return g
}
const S = 0.000735
const STRETCH = 1.16
const TITLE_Z = 1.15
const snapFace = new THREE.ShaderMaterial({
  vertexShader: `varying vec3 vP; varying vec3 vN; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: /* glsl */ `varying vec3 vP; varying vec3 vN;
    void main(){
      float g=clamp(vP.y/1.45,0.,1.);
      // bright steel over molten gold, with a diagonal glint
      vec3 c=mix(vec3(1.25,.40,.02),vec3(1.35,.86,.22),smoothstep(.0,.42,g));
      c=mix(c,vec3(1.32,1.25,1.12),smoothstep(.40,.56,g));
      float gl=fract((vP.x*.55+vP.y*.32)*.62);
      c+=vec3(.7,.62,.42)*smoothstep(.12,.0,abs(gl-.5))*.45;
      float edge=1.-smoothstep(.6,.99,abs(vN.z));
      c=mix(c,vec3(2.4,1.7,.7),edge*.85);
      gl_FragColor=vec4(c,1.);
    }`,
})
const snapSide = new THREE.MeshBasicMaterial({ color: new THREE.Color('#d23a00').multiplyScalar(0.62) })
const ghostFace = new THREE.ShaderMaterial({
  transparent: true,
  uniforms: { uC: { value: CYAN } },
  vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: /* glsl */ `varying vec3 vP; varying vec3 vN; varying vec3 vV; uniform vec3 uC;
    void main(){
      float scan=.82+.18*sin(vP.y*110.);
      float g=smoothstep(0.,1.45,vP.y);
      float edge=1.-smoothstep(.55,.99,abs(vN.z));
      vec3 c=mix(vec3(.0,.20,.72),mix(uC,vec3(.75,1.,1.),smoothstep(.6,1.,g)*.45)*1.25,g*.92+.08)*scan;
      c+=uC*edge*2.4;
      gl_FragColor=vec4(c,1.);
    }`,
})
const ghostSide = new THREE.MeshBasicMaterial({ color: new THREE.Color('#0a4dff').multiplyScalar(0.4) })
const TITLE = new THREE.Group()
const wG = letterMeshes('GHOST', [ghostFace, ghostSide], 0, S, STRETCH)
const gap = 330 * S
const wS = letterMeshes('SNAP', [snapFace, snapSide], wG.userData.width + gap, S, STRETCH)
TITLE.add(wG, wS)
const totalW = wG.userData.width + gap + wS.userData.width
TITLE.position.set(-totalW / 2, 0.06, TITLE_Z)
scene.add(TITLE)

// A dark fade between the players and the title keeps the letters clean.
{
  const fade = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 2.6),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec2 vUv; void main(){ gl_FragColor=vec4(mix(vec3(.001,.008,.04),vec3(.03,.005,.01),smoothstep(.4,.75,vUv.x)),.93*smoothstep(.98,.64,vUv.y)); }`,
    }),
  )
  fade.position.set(0, 0.62, TITLE_Z - 0.06)
  fade.renderOrder = 40
  scene.add(fade)
}

// Wet turf: a mirrored copy of the title under a dark, see-through field.
const mirror = TITLE.clone(true)
mirror.scale.y = -1
mirror.position.y = -0.06
mirror.traverse((o) => {
  const m = o as THREE.Mesh
  if (!m.isMesh) return
  m.material = (m.material as THREE.Material[]).map((x) => {
    const c = x.clone()
    c.side = THREE.BackSide
    return c
  })
})
scene.add(mirror)
const turf = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 40),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `varying vec3 vP;
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){
        float blade=h(floor(vec2(vP.x*95.,vP.z*22.)));
        float stripe=step(.5,fract(vP.x*.28+.1));
        vec3 g=mix(vec3(.004,.05,.035),vec3(.008,.085,.05),stripe)*(.5+.9*blade);
        float line=smoothstep(.07,.05,abs(vP.z-2.35));
        g=mix(g,vec3(.55,.62,.66)*(.6+.5*blade),line*.8);
        float far=smoothstep(1.,-14.,vP.z);
        gl_FragColor=vec4(g+vec3(.01,.07,.16)*far, .62+.1*blade);
      }`,
  }),
)
turf.rotation.x = -Math.PI / 2
turf.renderOrder = 41
scene.add(turf)

/* ------------------------------------------------------------ players */
type Dirs = Record<string, THREE.Vector3>
const CHAIN: Array<[string, string]> = [
  ['DEF-hips', 'DEF-spine.001'],
  ['DEF-spine.001', 'DEF-spine.002'],
  ['DEF-spine.002', 'DEF-spine.003'],
  ['DEF-spine.003', 'DEF-neck'],
  ['DEF-neck', 'DEF-head'],
  ['DEF-upper_armL', 'DEF-forearmL'],
  ['DEF-forearmL', 'DEF-handL'],
  ['DEF-handL', 'DEF-f_middle01L'],
  ['DEF-upper_armR', 'DEF-forearmR'],
  ['DEF-forearmR', 'DEF-handR'],
  ['DEF-handR', 'DEF-f_middle01R'],
  ['DEF-thighL', 'DEF-shinL'],
  ['DEF-shinL', 'DEF-footL'],
  ['DEF-footL', 'DEF-toeL'],
  ['DEF-thighR', 'DEF-shinR'],
  ['DEF-shinR', 'DEF-footR'],
  ['DEF-footR', 'DEF-toeR'],
]
const clean = (n: string) => n.replace(/[\s.[\]:/]/g, '')

/** Points each listed bone at its child along a world-space direction. */
function pose(root: THREE.Object3D, dirs: Dirs) {
  const bones = new Map<string, THREE.Object3D>()
  root.traverse((o) => bones.set(clean(o.name), o))
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const q = new THREE.Quaternion()
  const pw = new THREE.Quaternion()
  for (const [bn, cn] of CHAIN) {
    const d = dirs[bn]
    const bone = bones.get(clean(bn))
    const child = bones.get(clean(cn))
    if (!bone || !child) {
      console.warn('missing bone', bn, cn)
      continue
    }
    if (!d) continue
    root.updateMatrixWorld(true)
    bone.getWorldPosition(a)
    child.getWorldPosition(b)
    q.setFromUnitVectors(b.sub(a).normalize(), d.clone().normalize())
    const cur = bone.getWorldQuaternion(new THREE.Quaternion())
    bone.parent!.getWorldQuaternion(pw)
    bone.quaternion.copy(pw.invert().multiply(q.multiply(cur)))
  }
  root.updateMatrixWorld(true)
  return bones
}

/** Collapses a posed skinned model into plain world-space geometry, coloured like a uniform. */
function bake(root: THREE.Object3D, kit: (bone: string, joint: boolean) => string): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = []
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (!m.isSkinnedMesh) return
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material
    const joint = mat.name.includes('Joint')
    m.skeleton.update()
    const src = m.geometry
    const P = src.attributes.position
    const pos = new Float32Array(P.count * 3)
    const col = new Float32Array(P.count * 3)
    const v = new THREE.Vector3()
    const c = new THREE.Color()
    const part: boolean[] = []
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i)
      m.applyBoneTransform(i, v)
      v.applyMatrix4(m.matrixWorld)
      pos.set([v.x, v.y, v.z], i * 3)
      let bi = 0
      let bw = -1
      for (let k = 0; k < 4; k++) {
        const w = src.attributes.skinWeight.getComponent(i, k)
        if (w > bw) {
          bw = w
          bi = src.attributes.skinIndex.getComponent(i, k)
        }
      }
      part.push(/hand|f_|thumb|foot|toe/.test(m.skeleton.bones[bi].name))
      c.set(kit(m.skeleton.bones[bi].name, joint))
      col.set([c.r, c.g, c.b], i * 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const keep: number[] = []
    const I = src.index!
    for (let i = 0; i < I.count; i += 3) if ([0, 1, 2].every((n) => part[I.getX(i + n)])) keep.push(I.getX(i), I.getX(i + 1), I.getX(i + 2))
    g.setIndex(keep)
    g.computeVertexNormals()
    out.push(g)
  })
  return out
}

/** Helmet with a cut-out face, a visor and a cage (unit head radius, facing +z). */
function helmet(): { inner: THREE.BufferGeometry[]; shell: THREE.BufferGeometry[]; visor: THREE.BufferGeometry[]; cage: THREE.BufferGeometry[] } {
  const shellG = new THREE.SphereGeometry(1, 220, 160)
  {
    // Drop the triangles over the face opening.
    const p = shellG.attributes.position
    const idx = shellG.index!
    const keep: number[] = []
    const c = new THREE.Vector3()
    for (let i = 0; i < idx.count; i += 3) {
      c.set(0, 0, 0)
      for (let k = 0; k < 3; k++) c.add(V(p.getX(idx.getX(i + k)), p.getY(idx.getX(i + k)), p.getZ(idx.getX(i + k))))
      c.divideScalar(3)
      const face = c.z > 0.42 && c.y < 0.34 && Math.abs(c.x) < 0.8
      const neck = c.y < -0.72
      if (!face && !neck) keep.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2))
    }
    shellG.setIndex(keep)
    const col = new Float32Array(p.count * 3)
    const a = new THREE.Color('#1540c8')
    const w = new THREE.Color('#ffffff')
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(p.getX(i))
      const c2 = p.getY(i) > -0.55 && ax < 0.1 ? w : a
      col.set([c2.r, c2.g, c2.b], i * 3)
    }
    shellG.setAttribute('color', new THREE.BufferAttribute(col, 3))
  }
  const visor = new THREE.SphereGeometry(0.95, 80, 48, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.35, Math.PI * 0.34)
  const tube = (pts: THREE.Vector3[], r = 0.047) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, r, 10)
  const bar = (y: number, w: number, z: number) => tube([V(-w, y + 0.1, 0.42), V(-w * 0.72, y, z * 0.86), V(0, y - 0.03, z), V(w * 0.72, y, z * 0.86), V(w, y + 0.1, 0.42)])
  const cage = [
    bar(-0.16, 0.9, 1.22),
    bar(-0.42, 0.86, 1.25),
    bar(-0.68, 0.72, 1.12),
    tube([V(-0.3, 0.3, 0.98), V(-0.32, -0.16, 1.16), V(-0.31, -0.42, 1.19), V(-0.26, -0.7, 1.06)]),
    tube([V(0.3, 0.3, 0.98), V(0.32, -0.16, 1.16), V(0.31, -0.42, 1.19), V(0.26, -0.7, 1.06)]),
  ]
  const inner = new THREE.SphereGeometry(0.9, 48, 32)
  return { inner: [inner], shell: [shellG], visor: [visor], cage }
}

const holo = (opacity: number, gain: number) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uC: { value: CYAN }, uO: { value: opacity }, uG: { value: gain } },
    vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*(modelViewMatrix*vec4(position,1.)); }`,
    fragmentShader: /* glsl */ `varying vec3 vP; varying vec3 vN; varying vec3 vV; uniform vec3 uC; uniform float uO; uniform float uG;
      void main(){
        float f=clamp(1.-abs(dot(normalize(vN),normalize(vV))),0.,1.);
        float rim=pow(f,1.9);
        float scan=.55+.45*sin(vP.y*105.);
        float top=.75+.25*smoothstep(-.4,1.,normalize(vN).y);
        vec3 c=uC*(.10+.16*scan+1.5*rim)*top+vec3(.75,1.,1.)*pow(f,5.)*1.3;
        gl_FragColor=vec4(c*uG*uO,1.);
      }`,
  })
const depthOnly = new THREE.ShaderMaterial({
  colorWrite: false,
  vertexShader: `void main(){ gl_Position=projectionMatrix*(modelViewMatrix*vec4(position,1.)); }`,
  fragmentShader: `void main(){ gl_FragColor=vec4(0.); }`,
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
})

const JERSEY = '#ffffff'
const NAVY = '#1237b8'
const GLOVE = '#ffd23f'
const kit = (bone: string, joint: boolean) => {
  const b = bone
  if (/hand|f_|thumb/.test(b)) return GLOVE
  if (/forearm/.test(b)) return NAVY
  if (/shin/.test(b)) return NAVY
  if (/foot|toe/.test(b)) return '#ffffff'
  if (/thigh|hips/.test(b)) return joint ? NAVY : '#e9edf6'
  if (/head|neck/.test(b)) return '#20140f'
  return joint ? '#c9d3ea' : JERSEY
}

/** Prints the number, side panels and sleeve stripes onto cloth by projecting from the chest. */
function printJersey(mat: THREE.MeshPhysicalMaterial, chestInv: THREE.Matrix4, half: number) {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const g = c.getContext('2d')!
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = "900 440px 'Big Shoulders Display Variable'"
  g.lineJoin = 'round'
  g.lineWidth = 44
  g.strokeStyle = '#00ff00'
  g.strokeText('24', 256, 276)
  g.fillStyle = '#ff0000'
  g.fillText('24', 256, 276)
  const t = new THREE.CanvasTexture(c)
  t.anisotropy = 8
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uChest = { value: chestInv }
    sh.uniforms.uNum = { value: t }
    sh.uniforms.uHalf = { value: half }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uChest; varying vec3 vC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=(uChest*vec4(position,1.)).xyz;')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNum; uniform float uHalf; varying vec3 vC;').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        bool cloth = diffuseColor.r>.8 && diffuseColor.b>.8;
        vec2 u=vec2(vC.x/.34+.5,(vC.y+.135)/.32+.5);
        if(cloth && vC.z>0. && u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.){
          vec4 n=texture2D(uNum,u);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,1.,1.),smoothstep(.4,.6,n.g+n.r));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.006,.04,.48),smoothstep(.4,.6,n.r));
        }
        float ax=abs(vC.x)-uHalf;
        if(cloth && vC.y>-.02){
          float st=step(.035,ax)*step(ax,.058)+step(.078,ax)*step(ax,.101);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.006,.04,.48),min(st,1.));
        }
        // woven texture, so close-ups don't look like plastic
        float w=sin(vC.x*900.)*sin(vC.y*900.);
        if(cloth) diffuseColor.rgb*=.95+.05*w;
      }`,
    )
  }
}

interface Built {
  chestInv: THREE.Matrix4
  half: number
  bones: Map<string, THREE.Object3D>
  body: THREE.BufferGeometry[]
  gear: Array<{ geo: THREE.BufferGeometry; part: string }>
}

function build(src: THREE.Object3D, dirs: Dirs, headYaw: THREE.Vector3): Built {
  const root = src
  const bones = pose(root, dirs)
  const body = bake(root, kit)
  const gear: Built['gear'] = []
  const at = (n: string) => bones.get(clean(n))!.getWorldPosition(new THREE.Vector3())
  // Helmet: centred on the head, facing `headYaw`.
  const H = helmet()
  const neck = at('DEF-neck')
  const head = at('DEF-head')
  const up = head.clone().sub(neck).normalize()
  const f = headYaw.clone().normalize()
  const x = new THREE.Vector3().crossVectors(up, f).normalize()
  const u2 = new THREE.Vector3().crossVectors(f, x).normalize()
  const m = new THREE.Matrix4().makeBasis(x, u2, f)
  const R = 0.172
  m.scale(V(R * 0.93, R * 1.02, R * 1.06)).setPosition(head.clone().addScaledVector(u2, 0.088).addScaledVector(f, 0.03))
  for (const [part, gs] of Object.entries(H)) for (const g of gs) gear.push({ geo: g.clone().applyMatrix4(m), part })
  // Shoulder pads: a rounded cap over each shoulder and a yoke between them.
  const sl = at('DEF-upper_armL')
  const sr = at('DEF-upper_armR')
  const mid = sl.clone().add(sr).multiplyScalar(0.5)
  const chest = at('DEF-spine.003')
  const cu = mid.clone().sub(chest).normalize()
  const cx = sl.clone().sub(sr).normalize()
  const cz = new THREE.Vector3().crossVectors(cx, cu).normalize()
  const cy = new THREE.Vector3().crossVectors(cz, cx).normalize()
  const hips = at('DEF-hips')
  const waist = at('DEF-spine.001')
  const hipX = at('DEF-thighL').sub(at('DEF-thighR')).normalize()
  const hipU = waist.clone().sub(hips).normalize()
  const hipZ = new THREE.Vector3().crossVectors(hipX, hipU).normalize()
  const L: Limb[] = []
  const add = (a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, tag: string) => L.push({ a, b, ra, rb, tag })
  const o = (p: THREE.Vector3, ax: THREE.Vector3, n: number, ay?: THREE.Vector3, k = 0) => {
    const r = p.clone().addScaledVector(ax, n)
    return ay ? r.addScaledVector(ay, k) : r
  }
  add(o(mid, cy, -0.02), neck.clone().addScaledVector(cy, 0.03), 0.085, 0.066, 'skin')
  for (const [sd, S0] of [['L', sl], ['R', sr]] as const) {
    const sg = sd === 'L' ? 1 : -1
    // Trunk: waist to ribs to a broad padded chest.
    add(o(hips, hipX, 0.062 * sg, hipU, 0.03), o(waist, hipX, 0.052 * sg, hipU, 0.05), 0.118, 0.1, 'torso')
    add(o(waist, hipX, 0.05 * sg, hipU, 0.05), o(mid, cx, 0.085 * sg, cy, -0.12), 0.1, 0.122, 'torso')
    add(o(mid, cx, 0.04 * sg, cy, -0.05), o(mid, cx, 0.125 * sg, cy, -0.03), 0.122, 0.118, 'torso')
    add(o(o(mid, cz, 0.055), cx, 0.045 * sg, cy, -0.085), o(o(mid, cz, 0.05), cx, 0.11 * sg, cy, -0.075), 0.082, 0.076, 'torso')
    // Shoulder pad cap, then sleeve, arm.
    const el = at(`DEF-forearm${sd}`)
    const wr = at(`DEF-hand${sd}`)
    add(o(S0, cy, 0.04, cx, -0.03 * sg), S0.clone().lerp(el, 0.14).addScaledVector(cy, 0.022), 0.118, 0.12, `sleeve${sd}`)
    add(S0.clone().lerp(el, 0.12), S0.clone().lerp(el, 0.52), 0.092, 0.08, `sleeve${sd}`)
    add(S0.clone().lerp(el, 0.4), el, 0.062, 0.05, 'arm')
    add(el, el.clone().lerp(wr, 0.32), 0.05, 0.059, 'arm')
    add(el.clone().lerp(wr, 0.32), wr.clone().lerp(el, 0.02), 0.057, 0.036, 'arm')
    // Hip, thigh, knee, calf.
    const th = at(`DEF-thigh${sd}`)
    const kn = at(`DEF-shin${sd}`)
    const an = at(`DEF-foot${sd}`)
    const down = kn.clone().sub(th).normalize()
    const shin = an.clone().sub(kn).normalize()
    // "Behind" the leg: opposite the way the knee points.
    const front = down.clone().sub(shin).normalize()
    add(o(hips, hipX, 0.07 * sg, hipZ, -0.03), o(th, hipZ, -0.02), 0.118, 0.118, 'pants')
    add(o(th, front, 0.012), th.clone().lerp(kn, 0.45).addScaledVector(front, 0.018), 0.112, 0.098, `pants${sd}`)
    add(th.clone().lerp(kn, 0.45).addScaledVector(front, 0.018), kn, 0.098, 0.068, `pants${sd}`)
    add(kn, kn.clone().lerp(an, 0.16), 0.068, 0.062, `pants${sd}`)
    add(kn.clone().lerp(an, 0.14), kn.clone().lerp(an, 0.36).addScaledVector(front, -0.02), 0.056, 0.064, 'sock')
    add(kn.clone().lerp(an, 0.34).addScaledVector(front, -0.018), an, 0.063, 0.038, 'sock')
  }
  const beltY = 0.115
  body.push(
    sculpt(L, (tag, t, p) => {
      if (tag === 'skin') return '#1a1210'
      if (tag === 'arm' || tag.startsWith('sleeve')) {
        const sd = p.clone().sub(mid).dot(cx) > 0 ? 'L' : 'R'
        const s0 = sd === 'L' ? sl : sr
        const ax = at(`DEF-forearm${sd}`).sub(s0)
        return p.clone().sub(s0).dot(ax) / ax.lengthSq() > 0.52 ? NAVY : JERSEY
      }
      if (tag === 'sock') return NAVY
      if (tag.startsWith('pants') || tag === 'torso') {
        const h = p.clone().sub(hips).dot(hipU)
        if (tag === 'torso') return h < beltY - 0.028 ? '#e6eaf4' : h < beltY ? NAVY : JERSEY
        if (h > beltY - 0.028) return h < beltY ? NAVY : JERSEY
        const sd = tag.slice(5)
        if (sd) {
          const th = at(`DEF-thigh${sd}`)
          const kn = at(`DEF-shin${sd}`)
          const ax = kn.clone().sub(th).normalize()
          const rad = p.clone().sub(th)
          rad.addScaledVector(ax, -rad.dot(ax)).normalize()
          const outX = hipX.clone().multiplyScalar(sd === 'L' ? 1 : -1)
          outX.addScaledVector(ax, -outX.dot(ax)).normalize()
          const w = Math.acos(Math.min(1, rad.dot(outX)))
          if (w < 0.2) return NAVY
          if (w < 0.36) return NAVY
        }
        return '#e6eaf4'
      }
      return JERSEY
    }),
  )
  const chestInv = new THREE.Matrix4().makeBasis(cx, cy, cz).setPosition(mid).invert()
  return { bones, body, gear, chestInv, half: sl.distanceTo(sr) / 2 }
}

function addReal(b: Built, at: THREE.Vector3, s: number) {
  const g = new THREE.Group()
  const cloth = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.46, sheen: 0.5, sheenRoughness: 0.4, clearcoat: 0.25, clearcoatRoughness: 0.4 })
  const mats: Record<string, THREE.Material> = {
    shell: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide }),
    stripe: new THREE.MeshPhysicalMaterial({ color: '#ffd23f', roughness: 0.25, clearcoat: 1, emissive: NAVY, emissiveIntensity: 0.25 }),
    inner: new THREE.MeshStandardMaterial({ color: '#0a0607', roughness: 0.7 }),
    visor: new THREE.MeshPhysicalMaterial({ color: '#ff9a2c', roughness: 0.12, metalness: 1, emissive: '#7a1c00', emissiveIntensity: 0.5, side: THREE.DoubleSide }),
    cage: new THREE.MeshPhysicalMaterial({ color: '#f4f6ff', roughness: 0.25, metalness: 0.35, clearcoat: 1 }),
    pants: new THREE.MeshPhysicalMaterial({ color: '#e9edf6', roughness: 0.46, sheen: 0.5, clearcoat: 0.25 }),
    belt: new THREE.MeshPhysicalMaterial({ color: '#ffb300', roughness: 0.35, clearcoat: 0.6 }),
    pads: new THREE.MeshPhysicalMaterial({ color: JERSEY, roughness: 0.46, sheen: 0.5, clearcoat: 0.25 }),
  }
  printJersey(cloth, b.chestInv, b.half)
  for (const geo of b.body) g.add(new THREE.Mesh(geo, cloth))
  for (const { geo, part } of b.gear) g.add(new THREE.Mesh(geo, mats[part]))
  g.scale.setScalar(s)
  g.position.copy(at)
  scene.add(g)
  return g
}
function addGhost(b: Built, at: THREE.Vector3, s: number, opacity: number, gain: number, order: number) {
  const g = new THREE.Group()
  const mat = holo(opacity, gain)
  for (const geo of [...b.body, ...b.gear.map((x) => x.geo)]) {
    // Depth first, so only the nearest surface glows (no x-ray clutter).
    const d = new THREE.Mesh(geo, depthOnly)
    d.renderOrder = order
    const c = new THREE.Mesh(geo, mat)
    c.renderOrder = order + 0.5
    g.add(d, c)
  }
  g.scale.setScalar(s)
  g.position.copy(at)
  scene.add(g)
  return g
}

/* ------------------------------------------------------------ ball + comet */
function football(): THREE.Group {
  const g = new THREE.Group()
  const pts = Array.from({ length: 41 }, (_, i) => {
    const t = (i / 40) * 2 - 1
    return new THREE.Vector2(0.092 * Math.pow(Math.max(0, 1 - t * t), 0.72), t * 0.165)
  })
  const skin = new THREE.Mesh(new THREE.LatheGeometry(pts, 48), new THREE.MeshPhysicalMaterial({ color: '#a4491a', roughness: 0.45, clearcoat: 0.6, emissive: '#ff5a00', emissiveIntensity: 0.32 }))
  g.add(skin)
  const white = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4dd').multiplyScalar(1.25) })
  for (const y of [-0.098, 0.098]) {
    const r = 0.092 * Math.pow(1 - (y / 0.165) ** 2, 0.72)
    const st = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0065, 8, 48), white)
    st.rotation.x = Math.PI / 2
    st.position.y = y
    g.add(st)
  }
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.1, 0.01), white)
  seam.position.z = 0.092
  g.add(seam)
  for (let i = -3; i <= 3; i++) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.007, 0.012), white)
    l.position.set(0, i * 0.0145, 0.0915)
    g.add(l)
  }
  return g
}
{
  const b = football()
  b.scale.setScalar(2.15)
  b.position.copy(BALL)
  b.rotation.set(0.25, 0.5, -1.02)
  scene.add(b)
  sprite(glowT, HOT, 1.5, BALL.clone().add(V(0, 0, -0.35)), 3.4)
  sprite(glowT, GOLD, 0.9, BALL.clone().add(V(0, 0, -0.3)), 1.7)
  sprite(starT, new THREE.Color('#ffe0a0'), 1.5, BALL.clone().add(V(0, 0, -0.25)), 5.4, 3)

  // Flight path: from deep on the left, over the ghost, into the hands.
  const path = new THREE.CatmullRomCurve3([V(-7.6, 3.5, -5), V(-4.2, 4.75, -2.6), V(-1.2, 5.02, -1), V(0.9, 4.66, -0.1), BALL.clone().add(V(-0.12, 0.08, 0))])
  const ribbon = (w: number, col: THREE.Color, k: number, pow: number, wob: number, order: number) => {
    const n = 160
    const pos = new Float32Array(n * 6)
    const uv = new Float32Array(n * 4)
    const idx: number[] = []
    const t = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1)
      const p = path.getPoint(f)
      path.getTangent(f, t)
      const side = new THREE.Vector3().crossVectors(t, camera.position.clone().sub(p)).normalize()
      p.addScaledVector(side, Math.sin(f * 11 + wob * 5) * 0.05 * wob * (1 - f))
      const hw = w * Math.pow(f, 1.3)
      const a = p.clone().addScaledVector(side, hw)
      const b2 = p.clone().addScaledVector(side, -hw)
      pos.set([a.x, a.y, a.z, b2.x, b2.y, b2.z], i * 6)
      uv.set([f, 0, f, 1], i * 4)
      if (i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.setIndex(idx)
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uC: { value: col.clone().multiplyScalar(k) }, uP: { value: pow } },
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: /* glsl */ `varying vec2 vUv; uniform vec3 uC; uniform float uP;
          float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
          float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
          void main(){ float e=clamp(1.-abs(vUv.y*2.-1.),0.,1.); float fib=.45+.9*n(vec2(vUv.x*7.,vUv.y*13.)); gl_FragColor=vec4(uC*pow(e,1.5)*fib*pow(clamp(vUv.x,0.,1.),uP),1.); }`,
      }),
    )
    m.renderOrder = order
    scene.add(m)
  }
  ribbon(0.3, HOT, 1.9, 1.5, 0, 6)
  ribbon(0.15, GOLD, 2.8, 1.1, 0.6, 7)
  ribbon(0.05, new THREE.Color('#fff3cf'), 4, 0.9, 0, 8)

  // Embers shed along the path and off the ball.
  const n = 420
  const pos = new Float32Array(n * 3)
  const siz = new Float32Array(n)
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const f = Math.pow(rnd(), 0.45)
    const p = path.getPoint(f)
    const sp = 0.12 + 0.75 * rnd() * rnd()
    const th = rnd() * Math.PI * 2
    p.add(V(Math.cos(th) * sp, Math.sin(th) * sp - 0.12 * rnd(), (rnd() - 0.4) * 0.8))
    pos.set([p.x, p.y, p.z], i * 3)
    siz[i] = 0.012 + 0.05 * Math.pow(rnd(), 3)
    const c = HOT.clone().lerp(GOLD, rnd()).multiplyScalar(2.6)
    col.set([c.r, c.g, c.b], i * 3)
  }
  points(pos, siz, col, 9)
}
function points(pos: Float32Array, siz: Float32Array, col: Float32Array, order: number) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aS', new THREE.BufferAttribute(siz, 1))
  g.setAttribute('aC', new THREE.BufferAttribute(col, 3))
  const m = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uH: { value: innerHeight * devicePixelRatio } },
      vertexShader: `attribute float aS; attribute vec3 aC; uniform float uH; varying vec3 vC; void main(){ vC=aC; vec4 m=modelViewMatrix*vec4(position,1.); gl_PointSize=aS*uH*1.8/-m.z; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying vec3 vC; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(vC*smoothstep(.5,.08,d),1.); }`,
    }),
  )
  m.frustumCulled = false
  m.renderOrder = order
  scene.add(m)
}

/* ------------------------------------------------------------ assemble */
async function main() {
  await document.fonts.load("900 100px 'Big Shoulders Display Variable'", '24')
  const loader = new GLTFLoader()
  const load = async () => {
    const gltf = await loader.loadAsync('/assets/models/athlete.glb')
    const r = new THREE.Group()
    r.add(gltf.scene)
    return { r, gltf }
  }
  const leap = (reach: number): Dirs => ({
    'DEF-hips': V(0.42, 0.9, 0.05),
    'DEF-spine.001': V(0.42, 0.88, 0.12),
    'DEF-spine.002': V(0.4, 0.88, 0.2),
    'DEF-spine.003': V(0.36, 0.9, 0.2),
    'DEF-neck': V(0.45, 0.85, 0.25),
    'DEF-upper_armL': V(0.62, 0.78, 0.12),
    'DEF-forearmL': V(0.5 + 0.1 * reach, 0.84, 0.22),
    'DEF-handL': V(0.5, 0.8, 0.3),
    'DEF-upper_armR': V(-0.86, 0.12, 0.42),
    'DEF-forearmR': V(-0.42, 0.62, 0.62),
    'DEF-handR': V(-0.1, 0.85, 0.5),
    'DEF-thighL': V(0.72, -0.28, 0.62),
    'DEF-shinL': V(-0.12, -0.95, 0.02),
    'DEF-footL': V(0.62, -0.62, 0.42),
    'DEF-thighR': V(-0.42, -0.9, 0.1),
    'DEF-shinR': V(-0.86, -0.42, -0.25),
    'DEF-footR': V(-0.72, -0.68, 0),
  })
  const q = new URLSearchParams(location.search)
  const yaw = Number(q.get('yaw') ?? 28)
  const { r: r1 } = await load()
  r1.rotation.y = THREE.MathUtils.degToRad(yaw)
  const real = build(r1, leap(1), V(0.46, 0.04, 0.88))
  const { r: r2 } = await load()
  r2.rotation.y = THREE.MathUtils.degToRad(yaw)
  const ghost = build(r2, leap(0.2), V(0.48, 0.04, 0.88))

  // Place each figure by the hand that reaches for the ball.
  const hand = real.bones.get(clean('DEF-f_middle01L'))!.getWorldPosition(new THREE.Vector3())
  const s = 1.95
  const place = BALL.clone().add(V(-0.12, -0.2, -0.05)).sub(hand.multiplyScalar(s))
  addReal(real, place, s)
  const gp = place.clone().add(V(-2.75, -0.38, -0.5))
  for (let i = 4; i >= 1; i--) addGhost(ghost, gp.clone().add(V(-0.44 * i - 0.05 * i * i, -0.1 * i, -0.3 * i)), s, 0.5 / i, 1, 20 - i * 2)
  addGhost(ghost, gp, s, 1, 1.9, 22)

  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 4 })
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(
    new EffectPass(
      camera,
      new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.9, luminanceSmoothing: 0.2, intensity: 0.95, radius: 0.7 }),
      new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
      new LevelsEffect(),
      new HueSaturationEffect({ saturation: 0.2 }),
    ),
  )
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  composer.setSize(innerWidth, innerHeight)
  await new Promise((r) => setTimeout(r, 300))
  composer.render()
  composer.render()
  ;(window as unknown as Record<string, unknown>).__ready = true
}
main().catch((e) => {
  ;(window as unknown as Record<string, unknown>).__error = String(e?.stack ?? e)
})
