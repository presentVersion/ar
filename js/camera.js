/**
 * Camera Manager
 * Starts rear camera (facingMode: "environment") after user gesture.
 * Gracefully falls back if permission is denied, insecure context, or no camera.
 */
export class CameraManager {
  constructor(videoEl) {
    this.videoEl = videoEl;
    this.stream = null;
    this.active = false;
  }

  async start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        ok: false,
        reason: 'Camera API unavailable (requires HTTPS). Running over dark backdrop.',
      };
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });

      this.videoEl.srcObject = this.stream;
      this.videoEl.setAttribute('playsinline', '');
      this.videoEl.muted = true;
      await this.videoEl.play();
      this.videoEl.classList.add('visible');
      this.active = true;
      return { ok: true };
    } catch (err) {
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      return {
        ok: false,
        reason: denied
          ? 'Camera permission denied — running 3D AR reveal over dark backdrop.'
          : 'Camera unavailable on this device — running 3D AR reveal over dark backdrop.',
      };
    }
  }

  stop() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.active = false;
    this.videoEl.classList.remove('visible');
  }
}
