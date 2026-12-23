import * as THREE from 'three';

/**
 * InstancedMesh Dot-Grid Scanning Effect (1 draw call)
 * Purely visual theater: fades in, ripples outward, then settles.
 */
export class DotGridEffect {
  constructor(parentGroup) {
    this.cols = 17;
    this.rows = 17;
    this.count = this.cols * this.rows;
    this.spacing = 0.11;

    const geo = new THREE.CircleGeometry(0.015, 10);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, this.count);
    this.mesh.position.set(0, -0.66, 0);
    this.mesh.visible = false;
    parentGroup.add(this.mesh);

    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._colorA = new THREE.Color(0x38e8ff);
    this._colorB = new THREE.Color(0xb8ff3b);

    this._progress = 0;
    this._active = false;
  }

  start() {
    this._active = true;
    this._progress = 0;
    this.mesh.visible = true;
  }

  setProgress(p) {
    this._progress = THREE.MathUtils.clamp(p, 0, 1);
    const halfW = ((this.cols - 1) * this.spacing) / 2;
    const halfH = ((this.rows - 1) * this.spacing) / 2;
    const rippleRadius = this._progress * 1.45;
    const fadeOut = this._progress > 0.82 ? 1 - (this._progress - 0.82) / 0.18 : 1;

    let idx = 0;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const x = c * this.spacing - halfW;
        const z = r * this.spacing - halfH;
        const dist = Math.hypot(x, z);
        const wave = Math.max(0, 1 - Math.abs(dist - rippleRadius) * 3.5);
        const scale = (0.35 + wave * 1.45) * fadeOut;

        this._dummy.position.set(x, wave * 0.03, z);
        this._dummy.scale.setScalar(Math.max(0.001, scale));
        this._dummy.updateMatrix();
        this.mesh.setMatrixAt(idx, this._dummy.matrix);

        this._color.copy(this._colorA).lerp(this._colorB, wave);
        this.mesh.setColorAt(idx, this._color);
        idx++;
      }
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    if (this._progress >= 1) {
      this.mesh.visible = false;
      this._active = false;
    }
  }

  hide() {
    this._active = false;
    this.mesh.visible = false;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
