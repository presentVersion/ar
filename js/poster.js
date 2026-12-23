import * as THREE from 'three';

/**
 * Poster Plane
 * Displays front (and optional back) poster with slight float, depth shadow,
 * Hide/Show toggle, and smooth 180-deg Y flip.
 */
export class PosterDisplay {
  constructor(parentGroup, posterConfig) {
    this.config = posterConfig || {};
    this.group = new THREE.Group();
    this.group.position.set(0, 0.68, 0);
    this.group.visible = false;
    parentGroup.add(this.group);

    this.userVisible = true;
    this.isFlipped = false;
    this._targetFlipY = 0;
    this._currentFlipY = 0;
    this._revealProgress = 0;
    this._elapsed = 0;

    this._frontMesh = null;
    this._backMesh = null;
    this._frameMesh = null;
    this._hasBack = Boolean(this.config.back);
  }

  async load(onProgress) {
    const loader = new THREE.TextureLoader();
    const loadTex = (url) =>
      new Promise((resolve, reject) => {
        loader.load(
          url,
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 4;
            resolve(tex);
          },
          undefined,
          reject
        );
      });

    let frontTex = null;
    let backTex = null;

    try {
      frontTex = await loadTex(this.config.front);
      if (onProgress) onProgress(0.6);
    } catch (err) {
      console.warn('Poster front failed to load, using fallback canvas texture:', err);
      frontTex = this._createFallbackTexture('UNVEIL', "Coders' Club • GPREC");
    }

    if (this._hasBack) {
      try {
        backTex = await loadTex(this.config.back);
      } catch (err) {
        console.warn('Poster back failed to load:', err);
        this._hasBack = false;
      }
    }
    if (onProgress) onProgress(1);

    const aspect =
      frontTex.image && frontTex.image.width && frontTex.image.height
        ? frontTex.image.width / frontTex.image.height
        : 0.75;
    const height = 1.24;
    const width = height * aspect;

    // Backing card with subtle thickness
    const frameGeo = new THREE.BoxGeometry(width + 0.03, height + 0.03, 0.018);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x161026,
      roughness: 0.5,
      metalness: 0.35,
    });
    this._frameMesh = new THREE.Mesh(frameGeo, frameMat);
    this.group.add(this._frameMesh);

    const planeGeo = new THREE.PlaneGeometry(width, height);
    const frontMat = new THREE.MeshStandardMaterial({
      map: frontTex,
      roughness: 0.42,
      metalness: 0.06,
    });
    this._frontMesh = new THREE.Mesh(planeGeo, frontMat);
    this._frontMesh.position.z = 0.011;
    this.group.add(this._frontMesh);

    if (this._hasBack && backTex) {
      const backMat = new THREE.MeshStandardMaterial({
        map: backTex,
        roughness: 0.45,
        metalness: 0.05,
      });
      this._backMesh = new THREE.Mesh(planeGeo, backMat);
      this._backMesh.position.z = -0.011;
      this._backMesh.rotation.y = Math.PI;
      this.group.add(this._backMesh);
    }
  }

  _createFallbackTexture(title, sub) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 680;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#140d26';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#ff3ea5';
    ctx.lineWidth = 8;
    ctx.strokeRect(20, 20, c.width - 40, c.height - 40);
    ctx.fillStyle = '#fff9f0';
    ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, c.width / 2, 300);
    ctx.fillStyle = '#b8ff3b';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(sub, c.width / 2, 360);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  show() {
    this.group.visible = this.userVisible;
  }

  hide() {
    this.group.visible = false;
  }

  setUserVisible(visible) {
    this.userVisible = visible;
    this.group.visible = visible && this._revealProgress > 0;
  }

  toggleFlip() {
    this.isFlipped = !this.isFlipped;
    this._targetFlipY = this.isFlipped ? Math.PI : 0;
  }

  setRevealProgress(p) {
    this._revealProgress = THREE.MathUtils.clamp(p, 0, 1);
    this.group.visible = this.userVisible && this._revealProgress > 0.01;
    const s = 0.72 + 0.28 * this._revealProgress;
    this.group.scale.setScalar(s);
    this.group.position.z = -0.18 * (1 - this._revealProgress);
  }

  update(dt) {
    if (!this.group.visible) return false;
    this._elapsed += dt;
    this.group.position.y = 0.68 + Math.sin(this._elapsed * 1.8) * 0.016;

    const diff = Math.abs(this._targetFlipY - this._currentFlipY);
    if (diff > 0.002) {
      this._currentFlipY = THREE.MathUtils.lerp(this._currentFlipY, this._targetFlipY, 1 - Math.exp(-dt * 9));
      this.group.rotation.y = this._currentFlipY;
    } else {
      this.group.rotation.y = this._targetFlipY;
    }
    return true;
  }
}
