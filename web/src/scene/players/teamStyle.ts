import * as THREE from 'three'
import type { Side } from '../../data/types'

/**
 * Side-based kits (no team marks or trade dress): warm "ember" offense vs. cool
 * "ice" defense, chosen for contrast on dark turf and for colour-blind safety.
 */
export const KIT: Record<Side, { jersey: string; helmet: string; trim: string; ribbon: string; label: string }> = {
  O: { jersey: '#e2572b', helmet: '#f4efe6', trim: '#2b1d1a', ribbon: '#ff8a4c', label: 'Offense' },
  D: { jersey: '#eef2f8', helmet: '#1f3f86', trim: '#16244a', ribbon: '#8fb3ff', label: 'Defense' },
}
export const GHOST_COLOR = '#5fe9ff'

export type KitMaterials = Record<'main' | 'joints' | 'helmet' | 'pads', THREE.Material>

export function makeKitMaterials(side: Side): KitMaterials {
  const k = KIT[side]
  const jersey = new THREE.MeshStandardMaterial({ color: k.jersey, roughness: 0.55, metalness: 0.05 })
  return {
    main: jersey,
    pads: jersey,
    joints: new THREE.MeshStandardMaterial({ color: k.trim, roughness: 0.6 }),
    helmet: new THREE.MeshPhysicalMaterial({ color: k.helmet, roughness: 0.18, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 }),
  }
}

/** Shared material for players who are no longer tracked (after the throw). */
export const untrackedMaterial = new THREE.MeshStandardMaterial({
  color: '#7c8796',
  roughness: 0.7,
  transparent: true,
  opacity: 0.32,
  depthWrite: false,
})
