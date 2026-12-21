import * as THREE from 'three'

/**
 * Hologram shader for the model's "ghost" players: translucent cyan with a
 * fresnel rim, moving scanlines, a sweeping scan band and a subtle flicker.
 * Supports skinned meshes through three's skinning shader chunks.
 */
const vertex = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vNormalW;
varying vec3 vViewW;
varying vec3 vPosW;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vPosW = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * objectNormal);
  vViewW = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const fragment = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uOpacity;
uniform float uIntensity;
varying vec3 vNormalW;
varying vec3 vViewW;
varying vec3 vPosW;
void main() {
  // The clamps matter: rounding can push these just outside 0..1, pow() of a negative
  // is NaN, and bloom smears a single NaN pixel into a black frame.
  vec3 n = vNormalW / max(length(vNormalW), 1e-4);
  float fres = pow(clamp(1.0 - abs(dot(n, normalize(vViewW))), 0.0, 1.0), 2.2);
  float scan = 0.6 + 0.4 * sin(vPosW.y * 55.0 - uTime * 7.0);
  float sweep = smoothstep(0.0, 0.08, fract(vPosW.y * 0.45 - uTime * 0.5)) * (1.0 - smoothstep(0.08, 0.14, fract(vPosW.y * 0.45 - uTime * 0.5)));
  float flicker = 0.93 + 0.07 * sin(uTime * 41.0) * sin(uTime * 17.3);
  float body = 0.16 + 1.25 * fres;
  vec3 col = uColor * (body * scan + sweep * 1.4) * flicker * uIntensity;
  float a = clamp((0.10 + 0.85 * fres) * scan + sweep * 0.5, 0.0, 1.0) * uOpacity;
  gl_FragColor = vec4(col, a);
}
`

export function makeHoloMaterial(color = '#5fe9ff'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uIntensity: { value: 2.2 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  })
}

/** Shared clock for every hologram so scanlines stay in sync. */
export const holoClock = { t: 0 }
