import { Line, OrbitControls, TransformControls } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { normalizeGhostPaths } from '../../data/loadPlay'
import type { PlayData } from '../../data/types'
import { clamp, headingToYaw } from '../../lib/field'
import { sampleTrack } from '../../lib/interp'
import { type DefenderEdit, type WhatIfEditEvent, useWhatIf } from '../../state/store'
import { PlayScene } from '../PlayScene'

export type GizmoMode = 'translate' | 'rotate'
/** Which ghosts to show once a prediction exists. */
export type GhostView = 'edited' | 'base'

/** Unedited state of a player at the throw. */
export function throwState(play: PlayData, id: number) {
  const s = sampleTrack(play.tracks[String(id)], play.meta.throw_frame, play.meta.fps)
  return s ? { x: s.x, y: s.y, o: s.o } : null
}

/**
 * Freezes the play at the throw. Click a defender to select it and drag the
 * gizmo to move (or rotate) it. Each finished gesture emits `onEdit`; the
 * holograms re-run from the throw using `useWhatIf.prediction` when present
 * (otherwise the original model ghosts, hidden once anything is edited).
 */
export function WhatIfLab({ play, mode, onEdit, view = 'edited' }: { play: PlayData; mode: GizmoMode; onEdit?: (e: WhatIfEditEvent) => void; view?: GhostView }) {
  const selectedId = useWhatIf((s) => s.selectedId)
  // Only whether anything is edited: a drag updates `edits` on every pointer
  // move, and re-rendering the whole play scene for that made dragging stutter.
  const edited = useWhatIf((s) => Object.keys(s.edits).length > 0)
  const prediction = useWhatIf((s) => s.prediction)
  const [hover, setHover] = useState<number | null>(null)
  const proxy = useMemo(() => new THREE.Object3D(), [])
  const [proxyReady, setProxyReady] = useState(false)
  const dragStart = useRef<DefenderEdit | null>(null)
  const simT = useRef(play.meta.throw_frame)
  const hold = useRef(0)

  const showBase = view === 'base' || !prediction
  const scenePlay = useMemo<PlayData>(
    () => (!showBase && prediction ? { ...play, ...normalizeGhostPaths(play, { ghosts: prediction.ghosts, samples: prediction.samples, ghost_sigma: prediction.ghost_sigma }) } : play),
    [play, prediction, showBase],
  )
  // Base view always has ghosts (from the play file); edited view waits for the re-simulation.
  const showGhosts = view === 'base' || !edited || !!prediction

  // Put the gizmo proxy on the selected defender.
  useEffect(() => {
    if (selectedId === null) return
    const base = throwState(play, selectedId)
    if (!base) return
    const e = useWhatIf.getState().edits[selectedId]
    proxy.position.set(e?.x ?? base.x, 0, e?.y ?? base.y)
    proxy.rotation.set(0, headingToYaw(e?.o ?? base.o), 0)
    setProxyReady(true)
  }, [selectedId, play, proxy])

  const currentEdit = (id: number): DefenderEdit | null => {
    const base = throwState(play, id)
    if (!base) return null
    const prev = useWhatIf.getState().edits[id]
    return prev ?? { nfl_id: id, x: base.x, y: base.y, o: base.o, x0: base.x, y0: base.y, o0: base.o }
  }

  const onChange = () => {
    if (selectedId === null) return
    const cur = currentEdit(selectedId)
    if (!cur) return
    // Never let a bad gizmo state (e.g. a detached proxy) produce NaN edits.
    if (!Number.isFinite(proxy.position.x) || !Number.isFinite(proxy.position.z) || !Number.isFinite(proxy.rotation.y)) {
      proxy.position.set(cur.x, 0, cur.y)
      proxy.rotation.set(0, headingToYaw(cur.o), 0)
      return
    }
    proxy.position.x = clamp(proxy.position.x, -2, 122)
    proxy.position.z = clamp(proxy.position.z, -2, 55.3)
    proxy.position.y = 0
    const o = ((((proxy.rotation.y * 180) / Math.PI) % 360) + 360) % 360
    useWhatIf.getState().applyEdit({ ...cur, x: proxy.position.x, y: proxy.position.z, o })
  }

  const onDragEnd = () => {
    if (selectedId === null) return
    const after = useWhatIf.getState().edits[selectedId]
    const before = dragStart.current
    dragStart.current = null
    if (!after || !before) return
    if (![after.x, after.y, after.o, before.x, before.y, before.o].every(Number.isFinite)) return
    if (Math.abs(after.x - before.x) < 1e-3 && Math.abs(after.y - before.y) < 1e-3 && Math.abs(after.o - before.o) < 1e-2) return
    const { game_id, play_id, throw_frame } = play.meta
    const ev: WhatIfEditEvent = {
      playKey: `${game_id}_${play_id}`,
      game_id,
      play_id,
      frame: throw_frame,
      nfl_id: selectedId,
      kind: mode === 'rotate' ? 'rotate' : 'move',
      from: { x: before.x, y: before.y, o: before.o },
      to: { x: after.x, y: after.y, o: after.o },
      edits: Object.values(useWhatIf.getState().edits),
    }
    useWhatIf.getState().pushLog(ev)
    onEdit?.(ev)
  }

  // Re-simulation clock: loops the ball-in-air phase with a short hold at the end.
  useFrame((_, dt) => {
    const end = play.num_frames - 1
    if (simT.current >= end) {
      hold.current += dt
      if (hold.current > 1.2) {
        simT.current = play.meta.throw_frame
        hold.current = 0
      }
      return
    }
    simT.current = Math.min(end, simT.current + Math.min(dt, 0.1) * play.meta.fps * 0.8)
  })

  // Frame the defense at the throw (centroid of defenders and the landing spot).
  const target = useMemo(() => {
    const b = play.meta.ball_land
    let x = b.x
    let y = b.y
    let n = 1
    for (const p of play.players) {
      if (p.side !== 'D') continue
      const s = throwState(play, p.nfl_id)
      if (!s) continue
      x += s.x
      y += s.y
      n++
    }
    return new THREE.Vector3(x / n, 0, y / n)
  }, [play])

  return (
    <>
      <OrbitControls
        makeDefault
        target={target}
        maxPolarAngle={Math.PI * 0.47}
        minDistance={8}
        maxDistance={140}
        enableDamping
        onStart={undefined}
      />
      <InitialCamera target={target} />
      <PlayScene
        key={!showBase ? 'pred' : 'base'}
        play={scenePlay}
        getT={() => simT.current}
        getRealT={() => play.meta.throw_frame}
        getLayers={() => ({ ghosts: showGhosts, ribbons: showGhosts, realRibbons: false, cloud: showGhosts })}
        getOverride={(id) => {
          if (view === 'base') return undefined
          const e = useWhatIf.getState().edits[id]
          return e ? { x: e.x, y: e.y, o: e.o } : undefined
        }}
        selectable={(id) => play.players.find((p) => p.nfl_id === id)?.side === 'D'}
        highlightOf={(id) => (id === selectedId ? 'selected' : id === hover ? 'hover' : null)}
        onSelect={(id) => useWhatIf.getState().select(id)}
        onHover={setHover}
      />
      <EditTraces />
      {/* Unedited ghost paths, dimmed, so the change is visible against the base. */}
      {!showBase && <BasePaths play={play} />}
      <ModelledMarkers play={play} labels={selectedId === null && !edited} />
      <primitive object={proxy} />
      {selectedId !== null && proxyReady && (
        <TransformControls
          object={proxy}
          mode={mode}
          showY={mode === 'rotate'}
          showX={mode === 'translate'}
          showZ={mode === 'translate'}
          size={0.9}
          onMouseDown={() => {
            dragStart.current = selectedId !== null ? currentEdit(selectedId) : null
          }}
          onObjectChange={onChange}
          onMouseUp={onDragEnd}
        />
      )}
    </>
  )
}

/** Dim dashed paths of the unedited ghosts (index 0 = throw frame). */
function BasePaths({ play }: { play: PlayData }) {
  const paths = useMemo(
    () =>
      Object.entries(play.ghosts ?? {})
        .filter(([, g]) => g.length > 1)
        .map(([id, g]) => ({ id, pts: g.map(([x, y]) => new THREE.Vector3(x, 0.08, y)) })),
    [play],
  )
  return (
    <group>
      {paths.map((p) => (
        <Line key={p.id} points={p.pts} color="#5fe9ff" lineWidth={1.6} transparent opacity={0.32} dashed dashSize={0.6} gapSize={0.45} depthWrite={false} />
      ))}
    </group>
  )
}

/** "MODELLED" label as a canvas sprite (no DOM overlay, so nothing to unmount mid-render). */
function makeLabelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = 'rgba(4,10,18,0.78)'
  g.strokeStyle = 'rgba(95,233,255,0.85)'
  g.lineWidth = 4
  g.beginPath()
  g.roundRect(4, 6, 248, 52, 26)
  g.fill()
  g.stroke()
  g.fillStyle = '#c9f7ff'
  g.font = '700 30px "Avenir Next Condensed", "Arial Narrow", sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('MODELLED', 128, 33)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Dashed rings (and, before any selection, labels) on the defenders the model predicts while the ball is in the air. */
function ModelledMarkers({ play, labels }: { play: PlayData; labels: boolean }) {
  const ids = useMemo(() => play.players.filter((p) => p.side === 'D' && p.predicted).map((p) => p.nfl_id), [play])
  const refs = useRef<Array<THREE.Group | null>>([])
  const res = useMemo(() => {
    // Ten arcs with gaps: reads as "marked", distinct from the solid ghost uncertainty rings.
    // Merged into one geometry: one draw call per marker instead of ten.
    const parts: THREE.BufferGeometry[] = []
    for (let i = 0; i < 10; i++) parts.push(new THREE.RingGeometry(1.5, 1.62, 6, 1, (i * Math.PI) / 5, (Math.PI / 5) * 0.6))
    const arcs = [mergeGeometries(parts)!]
    parts.forEach((g) => g.dispose())
    const ring = new THREE.MeshBasicMaterial({ color: '#e6fbff', transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false })
    const tex = makeLabelTexture()
    const label = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false })
    return { arcs, ring, tex, label }
  }, [])
  useEffect(
    () => () => {
      res.arcs.forEach((a) => a.dispose())
      res.ring.dispose()
      res.tex.dispose()
      res.label.dispose()
    },
    [res],
  )
  useFrame(({ clock }) => {
    res.ring.opacity = 0.45 + 0.2 * Math.sin(clock.elapsedTime * 2.4)
    ids.forEach((id, i) => {
      const g = refs.current[i]
      if (!g) return
      const e = useWhatIf.getState().edits[id]
      const s = e ?? throwState(play, id)
      if (s) g.position.set(s.x, 0.05, s.y)
      g.rotation.y = clock.elapsedTime * 0.4
    })
  })
  return (
    <group>
      {ids.map((id, i) => (
        <group key={id} ref={(g) => (refs.current[i] = g)}>
          {res.arcs.map((a, k) => (
            <mesh key={k} geometry={a} material={res.ring} rotation-x={-Math.PI / 2} />
          ))}
          <sprite material={res.label} position={[0, 2.9, 0]} scale={[2.6, 0.65, 1]} visible={labels} renderOrder={10} />
        </group>
      ))}
    </group>
  )
}

/** Traces for every edit; the only part of the lab that re-renders during a drag. */
function EditTraces() {
  const edits = useWhatIf((s) => s.edits)
  return (
    <>
      {Object.values(edits).map((e) => (
        <EditTrace key={e.nfl_id} edit={e} />
      ))}
    </>
  )
}

/** Faint marker at the original spot and a line to the edited one. */
function EditTrace({ edit }: { edit: DefenderEdit }) {
  const geom = useMemo(() => {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(edit.x0, 0.06, edit.y0), new THREE.Vector3(edit.x, 0.06, edit.y)])
    return g
  }, [edit.x0, edit.y0, edit.x, edit.y])
  useEffect(() => () => geom.dispose(), [geom])
  return (
    <group>
      <mesh position={[edit.x0, 0.05, edit.y0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.45, 0.6, 32]} />
        <meshBasicMaterial color="#ffd166" transparent opacity={0.6} depthWrite={false} />
      </mesh>
      <lineSegments geometry={geom}>
        <lineBasicMaterial color="#ffd166" transparent opacity={0.8} />
      </lineSegments>
    </group>
  )
}

function InitialCamera({ target }: { target: THREE.Vector3 }) {
  const done = useRef(false)
  useFrame(({ camera }) => {
    if (done.current) return
    done.current = true
    camera.position.set(target.x - 4, 42, target.z + 40)
    camera.lookAt(target)
  })
  return null
}
