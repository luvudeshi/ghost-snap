import { OrbitControls, TransformControls } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { normalizeGhostPaths } from '../../data/loadPlay'
import type { PlayData } from '../../data/types'
import { clamp, headingToYaw } from '../../lib/field'
import { sampleTrack } from '../../lib/interp'
import { type DefenderEdit, type WhatIfEditEvent, useWhatIf } from '../../state/store'
import { PlayScene } from '../PlayScene'

export type GizmoMode = 'translate' | 'rotate'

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
export function WhatIfLab({ play, mode, onEdit }: { play: PlayData; mode: GizmoMode; onEdit?: (e: WhatIfEditEvent) => void }) {
  const selectedId = useWhatIf((s) => s.selectedId)
  const edits = useWhatIf((s) => s.edits)
  const prediction = useWhatIf((s) => s.prediction)
  const [hover, setHover] = useState<number | null>(null)
  const proxy = useMemo(() => new THREE.Object3D(), [])
  const [proxyReady, setProxyReady] = useState(false)
  const dragStart = useRef<DefenderEdit | null>(null)
  const simT = useRef(play.meta.throw_frame)
  const hold = useRef(0)

  const scenePlay = useMemo<PlayData>(
    () => (prediction ? { ...play, ...normalizeGhostPaths(play, { ghosts: prediction.ghosts, samples: prediction.samples, ghost_sigma: prediction.ghost_sigma }) } : play),
    [play, prediction],
  )
  const edited = Object.keys(edits).length > 0
  const showGhosts = !edited || !!prediction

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
        key={prediction ? 'pred' : 'base'}
        play={scenePlay}
        getT={() => simT.current}
        getRealT={() => play.meta.throw_frame}
        getLayers={() => ({ ghosts: showGhosts, ribbons: showGhosts, realRibbons: false, cloud: showGhosts })}
        getOverride={(id) => {
          const e = useWhatIf.getState().edits[id]
          return e ? { x: e.x, y: e.y, o: e.o } : undefined
        }}
        selectable={(id) => play.players.find((p) => p.nfl_id === id)?.side === 'D'}
        highlightOf={(id) => (id === selectedId ? 'selected' : id === hover ? 'hover' : null)}
        onSelect={(id) => useWhatIf.getState().select(id)}
        onHover={setHover}
      />
      {Object.values(edits).map((e) => (
        <EditTrace key={e.nfl_id} edit={e} />
      ))}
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
