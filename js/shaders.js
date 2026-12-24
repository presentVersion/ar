import * as THREE from 'three';

/**
 * Custom GLSL Shaders for UNVEIL 3D Exhibition Universe
 * - Holographic Fresnel + iridescent scanline interference
 * - Interactive liquid ripple vertex displacement plane
 * - Controlled chromatic glitch shift
 */
export function createHolographicMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color('#8b5cf6') },
      uColorB: { value: new THREE.Color('#60cfff') },
      uColorC: { value: new THREE.Color('#e879f9') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform vec3 uColorC;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - abs(dot(vNormal, viewDir)), 2.2);
        float scan = sin(vUv.y * 40.0 + uTime * 4.5) * 0.5 + 0.5;
        float shift = sin(uTime * 1.5 + vUv.x * 6.0) * 0.5 + 0.5;
        vec3 col = mix(uColorA, uColorB, fresnel);
        col = mix(col, uColorC, shift * 0.45);
        col += vec3(0.18) * scan * fresnel;
        float alpha = clamp(0.42 + fresnel * 0.58, 0.35, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createRippleFloorMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uRippleTime: { value: 10 },
      uColorViolet: { value: new THREE.Color('#8b5cf6') },
      uColorCyan: { value: new THREE.Color('#60cfff') },
      uColorPink: { value: new THREE.Color('#e879f9') },
    },
    vertexShader: /* glsl */ `
      uniform float uRippleTime;
      varying vec2 vUv;
      varying float vWave;
      void main() {
        vUv = uv;
        vec2 p = uv * 2.0 - 1.0;
        float dist = length(p);
        float radius = uRippleTime * 0.9;
        float wave = exp(-pow((dist - radius) * 5.0, 2.0)) * exp(-uRippleTime * 1.4);
        vWave = wave;
        vec3 pos = position;
        pos.y += wave * 0.14;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColorViolet;
      uniform vec3 uColorCyan;
      uniform vec3 uColorPink;
      varying vec2 vUv;
      varying float vWave;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float dist = length(p);
        float rings = sin(dist * 24.0 - uTime * 2.5) * 0.5 + 0.5;
        float edgeFade = smoothstep(1.0, 0.35, dist);
        vec3 col = mix(uColorViolet, uColorCyan, rings * 0.6);
        col = mix(col, uColorPink, clamp(vWave * 1.8, 0.0, 1.0));
        float alpha = (0.14 * rings + vWave * 0.72) * edgeFade;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createLiquidMetalMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormal;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec3 pos = position + normal * (sin(position.y * 10.0 + uTime * 3.0) * 0.008);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormal;
      varying vec2 vUv;
      void main() {
        float bands = sin(vNormal.y * 12.0 + uTime * 2.0 + vNormal.x * 6.0) * 0.5 + 0.5;
        vec3 c1 = vec3(0.88, 0.91, 1.0);
        vec3 c2 = vec3(0.55, 0.36, 0.96);
        vec3 c3 = vec3(0.38, 0.81, 1.0);
        vec3 col = mix(c2, c1, smoothstep(0.15, 0.85, bands));
        col = mix(col, c3, pow(max(0.0, vNormal.z), 3.0) * 0.5);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}
