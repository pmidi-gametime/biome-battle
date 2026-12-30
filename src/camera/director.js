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

    this.pos = new THREE.Vector3(0, 68.0, 60.0);
    this.look = new THREE.Vector3(0, 0, 12.8);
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
    // Unified Planning mode: pulled back cleanly so the expanded 72x48 tabletop diorama sits above the edge-to-edge unit bar
    if (this.mode === 'plan') {
      this.desiredPos.set(0, 68.0, 60.0);
      this.desiredLook.set(0, 0, 12.8);
      this.applySmoothing(dt, 4.0, 0);
      return;
    }

    // Calm High-Level Battle Broadcast Mode
    const tel = engine.getBroadcastTelemetry();
    this.driftTime += dt;

    const gentleSwayX = Math.sin(this.driftTime * 0.18) * 5.8;

    // Victory celebratory high view gently framed on survivors
    if (engine.finished) {
      const focusX = THREE.MathUtils.clamp(tel.center.x * 0.6, -16, 16);
      const focusZ = THREE.MathUtils.clamp(tel.center.z * 0.6, -10, 10);
      this.desiredPos.set(focusX + gentleSwayX * 0.85, 29.0, focusZ + 30.0);
      this.desiredLook.set(focusX, 0.8, focusZ);
      this.statusLabel = 'Battle Complete';
      this.applySmoothing(dt, 1.8, 0);
      return;
    }

    if (this.preset === 'wide') {
      this.desiredPos.set(gentleSwayX * 0.5, 45.0, 49.0);
      this.desiredLook.set(0, 0.3, 1.2);
      this.applySmoothing(dt, 2.0, engine.cameraShake * 0.12);
      return;
    }

    if (this.preset === 'overhead') {
      this.desiredPos.set(tel.center.x * 0.25, 58.0, tel.center.z * 0.25 + 6.0);
      this.desiredLook.set(tel.center.x * 0.25, 0, tel.center.z * 0.25);
      this.applySmoothing(dt, 2.4, engine.cameraShake * 0.08);
      return;
    }

    if (this.preset === 'action') {
      const fx = THREE.MathUtils.clamp(tel.hotspot.x, -22, 22);
      const fz = THREE.MathUtils.clamp(tel.hotspot.z, -14, 14);
      this.desiredPos.set(fx + gentleSwayX * 0.75, 21.0, fz + 23.0);
      this.desiredLook.set(fx, 0.8, fz);
      this.applySmoothing(dt, 1.9, engine.cameraShake * 0.18);
      return;
    }

    if (this.preset === 'hero') {
      const targetX = tel.hero ? tel.hero.x : tel.hotspot.x;
      const targetZ = tel.hero ? tel.hero.z : tel.hotspot.z;
      const targetH = tel.hero ? tel.hero.def.height * 0.55 : 1.0;
      const floor = getTerrainHeight(
        THREE.MathUtils.clamp(targetX, -35, 35),
        THREE.MathUtils.clamp(targetZ, -23, 23)
      );
      this.desiredPos.set(
        THREE.MathUtils.clamp(targetX + gentleSwayX * 0.8, -38, 38),
        Math.max(floor + 10.0, 12.0),
        THREE.MathUtils.clamp(targetZ + 16.5, -24, 38)
      );
      this.desiredLook.set(targetX, floor + targetH, targetZ);
      this.applySmoothing(dt, 2.2, engine.cameraShake * 0.22);
      return;
    }

    // --- DEFAULT AUTO: CALM HIGH-LEVEL OVERVIEW THAT FRAMES THE EXPANDED PLAINS ---
    const focusX = THREE.MathUtils.clamp(tel.center.x * 0.55 + tel.hotspot.x * 0.45, -18, 18);
    const focusZ = THREE.MathUtils.clamp(tel.center.z * 0.55 + tel.hotspot.z * 0.45, -12, 12);

    const spreadT = THREE.MathUtils.clamp((tel.spread - 12) / 38, 0, 1);
    const camHeight = THREE.MathUtils.lerp(25.0, 44.0, spreadT);
    const camDistZ = THREE.MathUtils.lerp(26.5, 45.0, spreadT);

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
