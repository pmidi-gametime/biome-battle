import * as THREE from '../../vendor/three.module.min.js';
import { getTerrainHeight } from '../scene/diorama.js';

/**
 * Calm, High-Level Broadcast Camera Director!
 * Keeps the entire battlefield action comfortably framed with smooth, gentle motion
 * (no jarring cuts or dizzying spins), plus quick camera angle presets.
 */
export class CameraDirector {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'plan'; // 'plan' | 'battle'
    this.preset = 'auto'; // 'auto' | 'wide' | 'action' | 'hero' | 'overhead'

    this.pos = new THREE.Vector3(0, 46.5, 41.0);
    this.look = new THREE.Vector3(0, 0, 9.2);
    this.desiredPos = this.pos.clone();
    this.desiredLook = this.look.clone();

    this.driftTime = 0;
    this.statusLabel = 'Sandbox Setup';

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'battle') {
      this.driftTime = 0;
      this.statusLabel = 'High Overview • Live';
    } else {
      this.statusLabel = 'Sandbox Setup';
    }
  }

  setPreset(preset) {
    this.preset = preset;
    if (preset === 'wide') this.statusLabel = 'Wide Diorama Cam';
    else if (preset === 'action') this.statusLabel = 'Action Overview Cam';
    else if (preset === 'hero') this.statusLabel = 'Hero Close-Up Cam';
    else if (preset === 'overhead') this.statusLabel = 'Tactical Overhead Cam';
    else this.statusLabel = 'High Overview • Live';
  }

  update(dt, engine) {
    // Unified Planning mode: pulled slightly back & framed upward so entire diorama fits cleanly above the larger edge-to-edge unit bar
    if (this.mode === 'plan') {
      this.desiredPos.set(0, 46.5, 41.0);
      this.desiredLook.set(0, 0, 9.2);
      this.applySmoothing(dt, 4.0, 0);
      return;
    }

    // Calm High-Level Battle Broadcast Mode
    const tel = engine.getBroadcastTelemetry();
    this.driftTime += dt;

    // Gentle side-to-side pendulum sway (stays on front side of diorama, never spins wildly!)
    const gentleSwayX = Math.sin(this.driftTime * 0.18) * 4.5;

    // Victory celebratory high view gently framed on survivors
    if (engine.finished) {
      const focusX = THREE.MathUtils.clamp(tel.center.x * 0.55, -10, 10);
      const focusZ = THREE.MathUtils.clamp(tel.center.z * 0.55, -6, 6);
      this.desiredPos.set(focusX + gentleSwayX * 0.9, 24.5, focusZ + 25.5);
      this.desiredLook.set(focusX, 0.8, focusZ);
      this.statusLabel = 'Battle Complete';
      this.applySmoothing(dt, 1.8, 0);
      return;
    }

    if (this.preset === 'wide') {
      this.desiredPos.set(gentleSwayX * 0.45, 31.0, 34.0);
      this.desiredLook.set(0, 0.3, 0.8);
      this.applySmoothing(dt, 2.0, engine.cameraShake * 0.12);
      return;
    }

    if (this.preset === 'overhead') {
      this.desiredPos.set(tel.center.x * 0.25, 41.0, tel.center.z * 0.25 + 4.0);
      this.desiredLook.set(tel.center.x * 0.25, 0, tel.center.z * 0.25);
      this.applySmoothing(dt, 2.4, engine.cameraShake * 0.08);
      return;
    }

    if (this.preset === 'action') {
      const fx = THREE.MathUtils.clamp(tel.hotspot.x, -15, 15);
      const fz = THREE.MathUtils.clamp(tel.hotspot.z, -10, 10);
      this.desiredPos.set(fx + gentleSwayX * 0.75, 18.5, fz + 20.5);
      this.desiredLook.set(fx, 0.8, fz);
      this.applySmoothing(dt, 1.9, engine.cameraShake * 0.18);
      return;
    }

    if (this.preset === 'hero') {
      const targetX = tel.hero ? tel.hero.x : tel.hotspot.x;
      const targetZ = tel.hero ? tel.hero.z : tel.hotspot.z;
      const targetH = tel.hero ? tel.hero.def.height * 0.55 : 1.0;
      const floor = getTerrainHeight(
        THREE.MathUtils.clamp(targetX, -23, 23),
        THREE.MathUtils.clamp(targetZ, -15, 15)
      );
      this.desiredPos.set(
        THREE.MathUtils.clamp(targetX + gentleSwayX * 0.8, -26, 26),
        Math.max(floor + 9.5, 11.5),
        THREE.MathUtils.clamp(targetZ + 15.5, -18, 28)
      );
      this.desiredLook.set(targetX, floor + targetH, targetZ);
      this.applySmoothing(dt, 2.2, engine.cameraShake * 0.22);
      return;
    }

    // --- DEFAULT AUTO: CALM HIGH-LEVEL OVERVIEW THAT TRACKS ALL THE ACTION ---
    // Blend army center + combat hotspot, dynamically adjusting zoom gently based on army spread
    const focusX = THREE.MathUtils.clamp(tel.center.x * 0.55 + tel.hotspot.x * 0.45, -12, 12);
    const focusZ = THREE.MathUtils.clamp(tel.center.z * 0.55 + tel.hotspot.z * 0.45, -7, 7);

    // Stay comfortably high (height 23..32, distance 24..33) so the full clash stays clearly visible
    const spreadT = THREE.MathUtils.clamp((tel.spread - 10) / 24, 0, 1);
    const camHeight = THREE.MathUtils.lerp(22.5, 31.5, spreadT);
    const camDistZ = THREE.MathUtils.lerp(23.5, 32.0, spreadT);

    this.desiredPos.set(focusX + gentleSwayX, camHeight, focusZ + camDistZ);
    this.desiredLook.set(focusX, 0.5, focusZ);

    if (tel.drama && engine.elapsed - tel.drama.time < 3.0) {
      this.statusLabel = `Overview • ${tel.drama.label}`;
    } else {
      this.statusLabel = 'High Overview • Live';
    }

    this.applySmoothing(dt, 1.5, engine.cameraShake * 0.14);
  }

  applySmoothing(dt, stiffness, shakeAmp) {
    const alpha = 1 - Math.exp(-stiffness * dt);
    this.pos.lerp(this.desiredPos, alpha);
    this.look.lerp(this.desiredLook, alpha);

    let sx = 0, sy = 0, sz = 0;
    if (shakeAmp > 0.01) {
      sx = (Math.random() - 0.5) * shakeAmp * 0.55;
      sy = (Math.random() - 0.5) * shakeAmp * 0.55;
      sz = (Math.random() - 0.5) * shakeAmp * 0.55;
    }

    this.camera.position.set(this.pos.x + sx, this.pos.y + sy, this.pos.z + sz);
    this.camera.lookAt(this.look);
  }
}
