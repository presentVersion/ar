import * as THREE from 'three';

/**
 * Finale Particle Burst (InstancedMesh, capped at 240 particles)
 */
export class ParticleBurst {
  constructor(parentGroup, palette) {
    this.count = 240;
    const geo = new THREE.OctahedronGeometry(0.018, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, this.count);
    this.mesh.visible = false;
    parentGroup.add(this.mesh);

    this._dummy = new THREE.Object3D();
    this._velocities = new Float32Array(this.count * 3);
    this._positions = new Float32Array(this.count * 3);

    const colors = [
      new THREE.Color(palette?.accent || '#ff3ea5'),
      new THREE.Color(palette?.accentAlt || '#b8ff3b'),
      new THREE.Color(palette?.cyan || '#38e8ff'),
      new THREE.Color('#fff9f0'),
    ];

    for (let i = 0; i < this.count; i++) {
      this.mesh.setColorAt(i, colors[i % colors.length]);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    this._active = false;
    this._age = 0;
    this._duration = 1.6;
  }

  trigger(durationSec = 1.6) {
    this._duration = durationSec;
    this._age = 0;
    this._active = true;
    this.mesh.visible = true;

    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3;
      this._positions[i3] = 0;
      this._positions[i3 + 1] = 0.05;
      this._positions[i3 + 2] = 0.1;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 0.9 + Math.random() * 1.7;
      this._velocities[i3] = Math.sin(phi) * Math.cos(theta) * speed;
      this._velocities[i3 + 1] = Math.abs(Math.cos(phi)) * speed + 0.5;
      this._velocities[i3 + 2] = Math.sin(phi) * Math.sin(theta) * speed * 0.6;
    }
  }

  update(dt) {
    if (!this._active) return false;
    this._age += dt;
    const p = this._age / this._duration;
    if (p >= 1) {
      this._active = false;
      this.mesh.visible = false;
      return false;
    }

    const scale = Math.max(0.001, 1 - p * p);
    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3;
      this._velocities[i3 + 1] -= 2.2 * dt; // gravity
      this._positions[i3] += this._velocities[i3] * dt;
      this._positions[i3 + 1] += this._velocities[i3 + 1] * dt;
      this._positions[i3 + 2] += this._velocities[i3 + 2] * dt;

      this._dummy.position.set(
        this._positions[i3],
        this._positions[i3 + 1],
        this._positions[i3 + 2]
      );
      this._dummy.rotation.set(this._age * 4 + i, this._age * 3, 0);
      this._dummy.scale.setScalar(scale);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    return true;
  }

  hide() {
    this._active = false;
    this.mesh.visible = false;
  }
}
