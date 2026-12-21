import * as THREE from 'three'

/** World-space point the depth-of-field autofocus tracks (updated by the camera rig). */
export const focusPoint = new THREE.Vector3(60, 1, 26.67)

/** Lightweight perf readout, written by the FPS probe and polled by the UI. */
export const perf = { fps: 0, frameMs: 0 }
