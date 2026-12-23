import * as THREE from 'three';

/**
 * Center-Split Cloth Veil Reveal
 * Splits down the center (left/right halves parting outward) with a 0.3s accent edge glow.
 */
export class VeilReveal {
  constructor(parentGroup, palette) {
    const veilColor = new THREE.Color(palette?.veil || '#1a102b');
    const edgeColor = new THREE.Color(palette?.accent || '#ff3ea5');

    this.uniforms = {
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uColor: { value: veilColor },
      uEdgeColor: { value: edgeColor },
    };

    const geo = new THREE.PlaneGeometry(1.16, 1.48, 24, 24);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uProgress;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 pos = position;
          float side = sign(uv.x - 0.5);
          // Part left & right halves outward + slight cloth ripple
          pos.x += side * uProgress * 0.72;
          pos.z += sin(uv.y * 6.0 + uTime * 3.5) * 0.03 * (1.0 - uProgress) + uProgress * 0.16;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uProgress;
        uniform vec3 uColor;
        uniform vec3 uEdgeColor;
        varying vec2 vUv;

        void main() {
          float centerDist = abs(vUv.x - 0.5) * 2.0;
          // Edge glow strongest during first 0.3s (uProgress < 0.35)
          float splitWindow = 1.0 - smoothstep(0.0, 0.35, uProgress);
          float edge = (1.0 - smoothstep(0.0, 0.14, centerDist)) * (0.4 + 0.6 * splitWindow);
          vec3 col = mix(uColor, uEdgeColor, edge);
          float alpha = 0.96 * (1.0 - smoothstep(0.75, 1.0, uProgress));
          if (alpha <= 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.set(0, 0.68, 0.08);
    this.mesh.visible = false;
    parentGroup.add(this.mesh);
  }

  start() {
    this.uniforms.uProgress.value = 0;
    this.mesh.visible = true;
  }

  update(progress, elapsedSec) {
    this.uniforms.uProgress.value = THREE.MathUtils.clamp(progress, 0, 1);
    this.uniforms.uTime.value = elapsedSec;
    if (progress >= 1) {
      this.mesh.visible = false;
    }
  }

  hide() {
    this.mesh.visible = false;
    this.uniforms.uProgress.value = 0;
  }
}
