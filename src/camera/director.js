import * as THREE from '../../vendor/three.module.min.js';
import { ARENA } from '../config/units.js';

/**
 * Simplified Broadcast & Interactive Camera Director!
 * Three crisp battle views:
 *  - 'auto': Calm high-level overview smoothly framing the active clash
 *  - 'wide': Full wide panorama of the entire expanded 72x48 plains
 *  - 'manual': Full user control (drag to pan map, right-drag/Shift-drag to orbit, scroll to zoom, WASD/Arrows to pan)
 */
export class CameraDirector {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'plan'; // 'plan' | 'battle'
    this.preset = 'manual'; // 'manual' (default) | 'auto' | 'wide'

    // Interactive Setup/Planning spherical camera state — centered cleanly between left/right unit panels!
    this.planTarget = new THREE.Vector3(0, 0, 1.4);
    this.planYaw = 0;
    this.planPitch = 0.97;
    this.planDist = this.getDefaultPlanDist();

    const initH = Math.cos(this.planPitch) * this.planDist;
    const initV = Math.sin(this.planPitch) * this.planDist;
    this.pos = new THREE.Vector3(this.planTarget.x, this.planTarget.y + initV, this.planTarget.z + initH);
    this.look = this.planTarget.clone();
    this.desiredPos = this.pos.clone();
    this.desiredLook = this.look.clone();

    // Manual battle spherical camera state (heroic low tabletop angle showing sky horizon & full arena!)
    this.manualTarget = new THREE.Vector3(0, 0.5, -4.0);
    this.manualYaw = 0;
    this.manualPitch = 0.355;
    this.manualDist = 71;
    this.dollyIntroTimer = 0;

    this.driftTime = 0;
    this.statusLabel = 'Sandbox Setup';

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'battle') {
      this.driftTime = 0;
      if (this.preset === 'wide') this.statusLabel = 'Full Wide Cam';
      else if (this.preset === 'manual') this.statusLabel = 'Manual Cam';
      else this.statusLabel = 'Auto Overview • Live';
    } else {
      this.statusLabel = 'Sandbox Setup';
    }
  }

  setPreset(preset) {
    const prev = this.preset;
    this.preset = preset;
    if (preset === 'wide') {
      this.statusLabel = 'Full Wide Cam';
    } else if (preset === 'manual') {
      if (prev !== 'manual') this.syncManualFromCurrent();
      this.statusLabel = 'Manual Cam';
    } else {
      this.statusLabel = 'Auto Overview • Live';
    }
  }

  getDefaultPlanDist() {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const aspect = this.camera.aspect || vw / Math.max(1, vh);
    // Account for both left & right sidebars (~230px each on desktop, ~204px on compact) so the full 72x48 plains clears them!
    const sideW = vw <= 1100 ? 204 : Math.max(218, Math.min(280, vw * 0.185 + 12));
    const clearFrac = Math.max(0.46, (vw - sideW * 2) / Math.max(1, vw));
    const halfFovRad = THREE.MathUtils.degToRad((this.camera.fov || 42) * 0.5);
    const tanH = Math.tan(halfFovRad) * aspect;
    const needed = (ARENA.HALF_W + 4.8) / Math.max(0.18, clearFrac * tanH);
    return THREE.MathUtils.clamp(needed, 80, 165);
  }

  resetPlanCamera() {
    this.planTarget.set(0, 0, 1.4);
    this.planYaw = 0;
    this.planPitch = 0.97;
    this.planDist = this.getDefaultPlanDist();
  }

  panPlan(screenDx, screenDy) {
    const panScale = this.planDist * 0.0021;
    const sinY = Math.sin(this.planYaw);
    const cosY = Math.cos(this.planYaw);
    const rightX = cosY;
    const rightZ = -sinY;
    const fwdX = -sinY;
    const fwdZ = -cosY;

    this.planTarget.x += (-screenDx * rightX + screenDy * fwdX) * panScale;
    this.planTarget.z += (-screenDx * rightZ + screenDy * fwdZ) * panScale;
    this.planTarget.x = THREE.MathUtils.clamp(this.planTarget.x, -ARENA.HALF_W + 2, ARENA.HALF_W - 2);
    this.planTarget.z = THREE.MathUtils.clamp(this.planTarget.z, -ARENA.HALF_D + 2, ARENA.HALF_D + 16);
  }

  orbitPlan(screenDx, screenDy) {
    this.planYaw -= screenDx * 0.0055;
    this.planPitch = THREE.MathUtils.clamp(this.planPitch + screenDy * 0.0045, 0.45, 1.38);
  }

  zoomPlan(deltaY) {
    const factor = 1 + THREE.MathUtils.clamp(deltaY * 0.0014, -0.25, 0.25);
    this.planDist = THREE.MathUtils.clamp(this.planDist * factor, 16, 175);
  }

  /**
   * Captures the current camera view cleanly into Manual spherical coordinates so switching feels seamless (zero jump!).
   */
  syncManualFromCurrent() {
    this.manualTarget.copy(this.look);
    const offset = new THREE.Vector3().subVectors(this.pos, this.look);
    this.manualDist = THREE.MathUtils.clamp(offset.length(), 10, 88);
    this.manualYaw = Math.atan2(offset.x, offset.z);
    const horiz = Math.hypot(offset.x, offset.z) || 0.001;
    this.manualPitch = THREE.MathUtils.clamp(Math.atan2(offset.y, horiz), 0.22, 1.38);
  }

  /**
   * Starts battle in Manual mode and smoothly dollies down from the high setup view
   * to the heroic low tabletop perspective (showing full diorama & sky horizon).
   */
  setBattleDefaultManual() {
    this.preset = 'manual';
    this.manualTarget.set(0, 0.5, -4.0);
    this.manualYaw = 0;
    this.manualPitch = 0.355;
    const aspect = this.camera.aspect || 1.65;
    this.manualDist = THREE.MathUtils.clamp(120 / Math.max(1.25, aspect), 66, 86);
    this.dollyIntroTimer = 1.9;
    this.statusLabel = 'Manual Cam';
  }

  panManual(screenDx, screenDy) {
    this.dollyIntroTimer = 0;
    if (this.preset !== 'manual') this.setPreset('manual');
    const panScale = this.manualDist * 0.0022;
    const sinY = Math.sin(this.manualYaw);
    const cosY = Math.cos(this.manualYaw);

    // Move camera focus relative to current horizontal yaw
    const rightX = cosY;
    const rightZ = -sinY;
    const fwdX = -sinY;
    const fwdZ = -cosY;

    this.manualTarget.x += (-screenDx * rightX + screenDy * fwdX) * panScale;
    this.manualTarget.z += (-screenDx * rightZ + screenDy * fwdZ) * panScale;
    this.manualTarget.x = THREE.MathUtils.clamp(this.manualTarget.x, -ARENA.HALF_W + 2, ARENA.HALF_W - 2);
    this.manualTarget.z = THREE.MathUtils.clamp(this.manualTarget.z, -ARENA.HALF_D + 2, ARENA.HALF_D - 2);
  }

  orbitManual(screenDx, screenDy) {
    this.dollyIntroTimer = 0;
    if (this.preset !== 'manual') this.setPreset('manual');
    this.manualYaw -= screenDx * 0.006;
    this.manualPitch = THREE.MathUtils.clamp(this.manualPitch + screenDy * 0.005, 0.22, 1.38);
  }

  zoomManual(deltaY) {
    this.dollyIntroTimer = 0;
    if (this.preset !== 'manual') this.setPreset('manual');
    const factor = 1 + THREE.MathUtils.clamp(deltaY * 0.0014, -0.25, 0.25);
    this.manualDist = THREE.MathUtils.clamp(this.manualDist * factor, 10, 96);
  }

  update(dt, engine) {
    // Interactive Planning mode: starts framed cleanly above the bottom dock and supports scroll zoom + drag pan!
    if (this.mode === 'plan') {
      const horiz = Math.cos(this.planPitch) * this.planDist;
      const vert = Math.sin(this.planPitch) * this.planDist;
      this.desiredPos.set(
        this.planTarget.x + Math.sin(this.planYaw) * horiz,
        Math.max(6.0, this.planTarget.y + vert),
        this.planTarget.z + Math.cos(this.planYaw) * horiz
      );
      this.desiredLook.copy(this.planTarget);
      this.applySmoothing(dt, 9.5, 0);
      return;
    }

    // --- MANUAL CAMERA (default battle view with smooth intro dolly-down & responsive user control!) ---
    if (this.preset === 'manual') {
      if (this.dollyIntroTimer > 0) {
        this.dollyIntroTimer = Math.max(0, this.dollyIntroTimer - dt);
      }
      const horiz = Math.cos(this.manualPitch) * this.manualDist;
      const vert = Math.sin(this.manualPitch) * this.manualDist;
      this.desiredPos.set(
        this.manualTarget.x + Math.sin(this.manualYaw) * horiz,
        Math.max(2.5, this.manualTarget.y + vert),
        this.manualTarget.z + Math.cos(this.manualYaw) * horiz
      );
      this.desiredLook.copy(this.manualTarget);
      const stiffness = this.dollyIntroTimer > 0 ? 2.6 : 10.0;
      this.applySmoothing(dt, stiffness, engine.cameraShake * 0.1);
      return;
    }

    const tel = engine.getBroadcastTelemetry();
    this.driftTime += dt;
    const gentleSwayX = Math.sin(this.driftTime * 0.18) * 5.2;

    // --- FULL WIDE VIEW ---
    if (this.preset === 'wide') {
      this.desiredPos.set(gentleSwayX * 0.35, 48.0, 52.0);
      this.desiredLook.set(0, 0.3, 1.0);
      this.applySmoothing(dt, 2.2, engine.cameraShake * 0.1);
      return;
    }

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

    // --- AUTO OVERVIEW ---
    const focusX = THREE.MathUtils.clamp(tel.center.x * 0.55 + tel.hotspot.x * 0.45, -18, 18);
    const focusZ = THREE.MathUtils.clamp(tel.center.z * 0.55 + tel.hotspot.z * 0.45, -12, 12);

    const spreadT = THREE.MathUtils.clamp((tel.spread - 12) / 38, 0, 1);
    const camHeight = THREE.MathUtils.lerp(25.0, 44.0, spreadT);
    const camDistZ = THREE.MathUtils.lerp(26.5, 45.0, spreadT);

    this.desiredPos.set(focusX + gentleSwayX, camHeight, focusZ + camDistZ);
    this.desiredLook.set(focusX, 0.5, focusZ);

    if (tel.drama && engine.elapsed - tel.drama.time < 3.0) {
      this.statusLabel = `Auto • ${tel.drama.label}`;
    } else {
      this.statusLabel = 'Auto Overview • Live';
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
