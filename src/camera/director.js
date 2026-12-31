import * as THREE from '../../vendor/three.module.min.js';
import { ARENA } from '../config/units.js';
import { getTerrainHeight } from '../scene/diorama.js';

const BASE_FOV = 42;
const SHOT_POOL = ['low_hero', 'frontline_push', 'orbit_hero', 'drone_top', 'crane_reveal', 'titan_track', 'projectile_chase'];

function smoothstep(t) {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Hollywood Broadcast & Interactive Camera Director!
 * Three distinct battle views:
 *  - 'auto': Silky-smooth Hollywood Steadicam Auto-Director with motivated cuts between
 *            Low-Angle Sweeps, Straight-Down Drone shots, Heroic Orbits, Frontline Push-Ins,
 *            Crane Reveals, Titan Close-Ups, dynamic FOV, and bespoke Instant Replay angles!
 *  - 'wide': Full wide panorama of the entire 72x48 plains
 *  - 'manual': Full user control (drag to pan, right-drag/Shift-drag to orbit, scroll to zoom, WASD/Arrows)
 */
export class CameraDirector {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'plan'; // 'plan' | 'battle'
    this.preset = 'auto'; // 'auto' (default) | 'wide' | 'manual'

    // Interactive Setup/Planning spherical camera state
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

    // Smooth dynamic FOV
    this.fov = BASE_FOV;
    this.desiredFov = BASE_FOV;

    // Manual battle spherical camera state (heroic low tabletop angle showing sky horizon & full arena!)
    this.manualTarget = new THREE.Vector3(0, 0.5, -4.0);
    this.manualYaw = 0;
    this.manualPitch = 0.355;
    this.manualDist = 71;
    this.dollyIntroTimer = 0;

    // Smooth damped rumble clock (replaces ugly per-frame random jitter!)
    this.rumbleTime = 0;
    this.driftTime = 0;
    this.statusLabel = 'Sandbox Setup';

    // Steadicam low-pass telemetry filters (eliminates ALL camera twitchiness!)
    this.smoothFocus = new THREE.Vector3(0, 0.8, 0);
    this.smoothSpread = 22;
    this.smoothAxisAngle = 0;
    this.telemetryPrimed = false;

    // Hollywood Auto-Director shot scheduler state
    this.shotBag = [];
    this.currentShot = null;
    this.lastShotType = null;
    this.hardCutNext = false;
    this.victoryShotStarted = false;
    this.victoryYaw = 0;
    this.pendingProjectileChase = false;
    this.projectileCamCooldown = 2.0;

    // Active Instant Replay bespoke camera rig
    this.replayRig = null;

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  setMode(mode) {
    this.mode = mode;
    this.replayRig = null;
    this.victoryShotStarted = false;
    if (mode === 'battle') {
      this.driftTime = 0;
      this.telemetryPrimed = false;
      this.currentShot = null;
      this.shotBag.length = 0;
      this.pendingProjectileChase = false;
      this.projectileCamCooldown = 2.0;
      if (this.preset === 'wide') this.statusLabel = 'Full Wide Cam';
      else if (this.preset === 'manual') this.statusLabel = 'Manual Cam';
      else this.statusLabel = 'Auto • Director Live';
    } else {
      this.desiredFov = BASE_FOV;
      this.statusLabel = 'Sandbox Setup';
    }
  }

  setPreset(preset) {
    const prev = this.preset;
    this.preset = preset;
    if (preset !== 'auto') {
      this.replayRig = null;
      this.desiredFov = BASE_FOV;
    }
    if (preset === 'wide') {
      this.statusLabel = 'Full Wide Cam';
    } else if (preset === 'manual') {
      if (prev !== 'manual') this.syncManualFromCurrent();
      this.statusLabel = 'Manual Cam';
    } else {
      // Entering Auto Cam: start immediately with a motivating cinematic shot (smooth glide on first entry!)
      this.currentShot = null;
      this.hardCutNext = false;
      this.statusLabel = 'Auto • Director Live';
    }
  }

  getDefaultPlanDist() {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const aspect = this.camera.aspect || vw / Math.max(1, vh);
    const sideW = vw <= 1100 ? 204 : Math.max(218, Math.min(280, vw * 0.185 + 12));
    const clearFrac = Math.max(0.46, (vw - sideW * 2) / Math.max(1, vw));
    const halfFovRad = THREE.MathUtils.degToRad((this.camera.fov || BASE_FOV) * 0.5);
    const tanH = Math.tan(halfFovRad) * aspect;
    const needed = (ARENA.HALF_W + 4.8) / Math.max(0.18, clearFrac * tanH);
    return THREE.MathUtils.clamp(needed, 80, 165);
  }

  resetPlanCamera() {
    this.planTarget.set(0, 0, 1.4);
    this.planYaw = 0;
    this.planPitch = 0.97;
    this.planDist = this.getDefaultPlanDist();
    this.desiredFov = BASE_FOV;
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

  syncManualFromCurrent() {
    this.manualTarget.copy(this.look);
    const offset = new THREE.Vector3().subVectors(this.pos, this.look);
    this.manualDist = THREE.MathUtils.clamp(offset.length(), 10, 88);
    this.manualYaw = Math.atan2(offset.x, offset.z);
    const horiz = Math.hypot(offset.x, offset.z) || 0.001;
    this.manualPitch = THREE.MathUtils.clamp(Math.atan2(offset.y, horiz), 0.22, 1.38);
    this.desiredFov = BASE_FOV;
  }

  setBattleDefaultAuto() {
    this.preset = 'auto';
    this.replayRig = null;
    this.currentShot = null;
    this.hardCutNext = false;
    this.telemetryPrimed = false;
    this.victoryShotStarted = false;
    this.desiredFov = BASE_FOV;
    this.statusLabel = 'Auto • Director Live';
  }

  setBattleDefaultManual() {
    this.preset = 'manual';
    this.replayRig = null;
    this.manualTarget.set(0, 0.5, -4.0);
    this.manualYaw = 0;
    this.manualPitch = 0.355;
    const aspect = this.camera.aspect || 1.65;
    this.manualDist = THREE.MathUtils.clamp(120 / Math.max(1.25, aspect), 66, 86);
    this.dollyIntroTimer = 1.9;
    this.desiredFov = BASE_FOV;
    this.statusLabel = 'Manual Cam';
  }

  panManual(screenDx, screenDy) {
    this.dollyIntroTimer = 0;
    if (this.preset !== 'manual') this.setPreset('manual');
    const panScale = this.manualDist * 0.0022;
    const sinY = Math.sin(this.manualYaw);
    const cosY = Math.cos(this.manualYaw);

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

  // ============================================================================
  // BESPOKE INSTANT REPLAY CAMERA RIG (2–3s Slow-Motion Highlight Angles!)
  // ============================================================================

  beginInstantReplay(event) {
    const cx = THREE.MathUtils.clamp(event.x, -ARENA.HALF_W + 4, ARENA.HALF_W - 4);
    const cz = THREE.MathUtils.clamp(event.z, -ARENA.HALF_D + 4, ARENA.HALF_D - 4);
    const cy = getTerrainHeight(cx, cz) + 1.15;

    // Pick a fresh camera angle genuinely contrasting the live camera (opposite/flank ~110°–150° away!)
    const liveYaw = Math.atan2(this.pos.x - cx, this.pos.z - cz);
    const flipSign = Math.random() > 0.5 ? 1 : -1;
    const baseYaw = liveYaw + flipSign * (1.85 + Math.random() * 0.7);

    // Choose one of 3 Hollywood highlight replay rigs tailored to the moment
    const styles = ['low_orbit', 'crash_zoom', 'drone_punch'];
    const isExplosion = /Explod|Rupture|Collapsed|Blast|Terminated/i.test(event.label || '');
    const style = isExplosion
      ? styles[Math.random() < 0.55 ? 0 : Math.random() < 0.8 ? 1 : 2]
      : styles[Math.floor(Math.random() * styles.length)];

    this.replayRig = {
      style,
      anchor: new THREE.Vector3(cx, cy, cz),
      baseYaw,
      spinDir: flipSign,
      label: event.label || 'Highlight',
      cutApplied: false,
    };
    this.statusLabel = 'Instant Replay';
  }

  endInstantReplay() {
    this.replayRig = null;
    // Cut cleanly to a fresh live Auto Cam shot right after the replay ends!
    this.currentShot = null;
    this.hardCutNext = true;
  }

  updateInstantReplay(dt, progress) {
    if (!this.replayRig) return;
    this.rumbleTime += dt;
    const rig = this.replayRig;
    const e = smoothstep(progress);
    const a = rig.anchor;

    let yaw = rig.baseYaw;
    let dist = 14;
    let height = 5;
    let fov = 36;
    let lookY = a.y;

    if (rig.style === 'low_orbit') {
      // Sweeping ground-level hero arc right past the explosion/takedown with tight telephoto lens!
      yaw = rig.baseYaw + rig.spinDir * e * 0.82;
      dist = THREE.MathUtils.lerp(15.0, 11.2, e);
      height = THREE.MathUtils.lerp(3.2, 5.8, e);
      fov = THREE.MathUtils.lerp(38, 34, e);
      lookY = a.y + 0.35;
    } else if (rig.style === 'crash_zoom') {
      // Swooping Hollywood crash-zoom diving from medium-high right into the action!
      yaw = rig.baseYaw + rig.spinDir * e * 0.42;
      dist = THREE.MathUtils.lerp(21.5, 11.0, e);
      height = THREE.MathUtils.lerp(10.5, 3.8, e);
      fov = THREE.MathUtils.lerp(43, 33, e);
      lookY = a.y + 0.2;
    } else {
      // High overhead slow-mo drone punch-in watching shockwaves & debris radiate cleanly!
      yaw = rig.baseYaw + rig.spinDir * e * 0.55;
      dist = THREE.MathUtils.lerp(7.5, 4.5, e);
      height = THREE.MathUtils.lerp(27.0, 15.5, e);
      fov = THREE.MathUtils.lerp(44, 38, e);
      lookY = a.y - 0.4;
    }

    const px = a.x + Math.sin(yaw) * dist;
    const pz = a.z + Math.cos(yaw) * dist;
    const floorY = getTerrainHeight(
      THREE.MathUtils.clamp(px, -ARENA.HALF_W, ARENA.HALF_W),
      THREE.MathUtils.clamp(pz, -ARENA.HALF_D, ARENA.HALF_D)
    );

    this.desiredPos.set(px, Math.max(floorY + 2.1, a.y + height - 0.6), pz);
    this.desiredLook.set(a.x, lookY, a.z);
    this.desiredFov = fov;

    // Subtle cinema subwoofer rumble right as the replayed climax lands (~65–88% through the clip)!
    const impactRumble = progress > 0.62 && progress < 0.92
      ? Math.sin(((progress - 0.62) / 0.3) * Math.PI) * 0.16
      : 0;

    if (!rig.cutApplied) {
      rig.cutApplied = true;
      this.snapToDesired();
    } else {
      this.applySmoothing(dt, 7.5, impactRumble);
    }
  }

  // ============================================================================
  // HOLLYWOOD AUTO-DIRECTOR SHOT SCHEDULER
  // ============================================================================

  findChaseableProjectile(engine, requireFresh = false) {
    const projs = engine.effects?.projectiles;
    if (!projs || projs.length === 0) return null;
    let best = null;
    let bestRem = 0;
    for (let i = 0; i < projs.length; i++) {
      const pr = projs[i];
      if (pr.kind !== 'shell' && pr.kind !== 'boulder') continue;
      const frac = pr.t / Math.max(0.01, pr.duration);
      const rem = pr.duration - pr.t;
      // Ensure enough flight remaining to enjoy the ride (and if cutting mid-shot, catch freshly launched shells!)
      if (rem < 0.24) continue;
      if (requireFresh && frac > 0.35) continue;
      if (rem > bestRem) {
        bestRem = rem;
        best = pr;
      }
    }
    return best;
  }

  createProjectileChaseShot(pr) {
    const side = Math.random() > 0.5 ? 1 : -1;
    const label = pr.kind === 'boulder' ? 'Boulder Cam' : 'Tank Shell Cam';
    const startPos = pr.mesh ? pr.mesh.position.clone() : new THREE.Vector3(pr.sx, pr.sy, pr.sz);
    this.lastShotType = 'projectile_chase';
    this.pendingProjectileChase = false;
    this.projectileCamCooldown = 9.0 + Math.random() * 4.5;
    return {
      type: 'projectile_chase',
      label,
      elapsed: 0,
      duration: 6.5, // Finishes cleanly 1.35s after impact!
      side,
      spinDir: side,
      projId: pr.id,
      projKind: pr.kind,
      dirX: pr.dirX,
      dirZ: pr.dirZ,
      lastProjPos: startPos,
      impactTarget: new THREE.Vector3(pr.tx, pr.ty, pr.tz),
      impacted: false,
      impactHold: 0,
      anchor: startPos.clone(),
    };
  }

  pickNextShot(tel, engine) {
    if (this.shotBag.length === 0) {
      this.shotBag = [...SHOT_POOL];
      for (let i = this.shotBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.shotBag[i], this.shotBag[j]] = [this.shotBag[j], this.shotBag[i]];
      }
      // Never repeat the exact same shot type back-to-back across bag boundaries
      if (this.shotBag[this.shotBag.length - 1] === this.lastShotType && this.shotBag.length > 1) {
        [this.shotBag[0], this.shotBag[this.shotBag.length - 1]] = [
          this.shotBag[this.shotBag.length - 1],
          this.shotBag[0],
        ];
      }
    }

    let type = this.shotBag.pop();
    if (type === 'projectile_chase') {
      const liveProj = this.projectileCamCooldown <= 0 ? this.findChaseableProjectile(engine, false) : null;
      if (liveProj) {
        this.currentShot = this.createProjectileChaseShot(liveProj);
        return;
      }
      // No shell/boulder in the air at this exact millisecond — arm opportunistic catch for the next launch!
      this.pendingProjectileChase = true;
      type = this.lastShotType === 'low_hero' ? 'frontline_push' : 'low_hero';
    }
    // Only use titan_track if there's an exciting hero unit alive; otherwise swap to low_hero or orbit_hero
    const hasHero = tel.hero && tel.hero.alive;
    if (type === 'titan_track' && !hasHero) {
      type = this.lastShotType === 'low_hero' ? 'orbit_hero' : 'low_hero';
    }
    this.lastShotType = type;

    const axisAng = this.smoothAxisAngle;
    // Choose side perpendicular/oblique to battle axis (alternates sides for dynamic reverse-angle editing!)
    const side = Math.random() > 0.5 ? 1 : -1;
    const baseSideYaw = axisAng + side * (Math.PI * 0.5) + (Math.random() - 0.5) * 0.42;

    const labels = {
      low_hero: 'Low-Angle Sweep',
      drone_top: 'Drone Cam',
      orbit_hero: 'Heroic Orbit',
      frontline_push: 'Frontline Push-In',
      crane_reveal: 'Crane Reveal',
      titan_track: 'Action Close-Up',
    };

    const durations = {
      low_hero: 5.2,
      drone_top: 4.8,
      orbit_hero: 5.8,
      frontline_push: 5.2,
      crane_reveal: 5.6,
      titan_track: 4.9,
    };

    const shot = {
      type,
      label: labels[type] || 'Director Live',
      elapsed: 0,
      duration: durations[type] + (Math.random() - 0.5) * 0.9,
      side,
      baseYaw: baseSideYaw,
      spinDir: Math.random() > 0.5 ? 1 : -1,
      zoomIn: Math.random() > 0.4,
      anchor: this.smoothFocus.clone(),
      heroId: hasHero ? tel.hero.id : null,
      heroName: hasHero ? tel.hero.def.singular || tel.hero.def.name : null,
      spreadSnap: this.smoothSpread,
    };

    if (type === 'titan_track' && hasHero) {
      shot.anchor.set(tel.hero.x, getTerrainHeight(tel.hero.x, tel.hero.z) + tel.hero.def.height * 0.55, tel.hero.z);
      shot.label = `${shot.heroName} Cam`;
      // Dramatic 3/4 front-flank angle relative to the hero's facing direction!
      shot.baseYaw = tel.hero.facing + side * 0.95;
    }

    this.currentShot = shot;
  }

  evaluateAutoShot(shot, tel, engine, dt) {
    shot.elapsed += dt;

    // --- SPECIAL HOLLYWOOD SHOT: HEAVY PROJECTILE CHASE CAM (Tank Shell / Cyclops Boulder!) ---
    if (shot.type === 'projectile_chase') {
      const pr = engine.effects?.projectiles?.find((item) => item.id === shot.projId);
      const perpX = -shot.dirZ * shot.side;
      const perpZ = shot.dirX * shot.side;

      if (pr && pr.mesh) {
        shot.lastProjPos.copy(pr.mesh.position);
        const frac = THREE.MathUtils.clamp(pr.t / Math.max(0.01, pr.duration), 0, 1);

        // Ride right behind & slightly offset-above the streaking shell/boulder looking ahead into the impact zone!
        const trailBack = THREE.MathUtils.lerp(5.8, 7.6, frac);
        const sideOff = THREE.MathUtils.lerp(2.2, 3.1, frac);
        const heightOff = THREE.MathUtils.lerp(2.1, 3.4, frac);

        const px = shot.lastProjPos.x - shot.dirX * trailBack + perpX * sideOff;
        const pz = shot.lastProjPos.z - shot.dirZ * trailBack + perpZ * sideOff;
        const floorY = getTerrainHeight(
          THREE.MathUtils.clamp(px, -ARENA.HALF_W, ARENA.HALF_W),
          THREE.MathUtils.clamp(pz, -ARENA.HALF_D, ARENA.HALF_D)
        );
        const py = Math.max(floorY + 2.2, shot.lastProjPos.y + heightOff);

        // Look slightly past the shell/boulder toward the target so both the projectile AND victims fill the frame!
        const lookLead = THREE.MathUtils.lerp(0.32, 0.72, frac);
        const lx = THREE.MathUtils.lerp(shot.lastProjPos.x, shot.impactTarget.x, lookLead);
        const ly = THREE.MathUtils.lerp(shot.lastProjPos.y, shot.impactTarget.y + 0.5, lookLead);
        const lz = THREE.MathUtils.lerp(shot.lastProjPos.z, shot.impactTarget.z, lookLead);

        this.desiredPos.set(px, py, pz);
        this.desiredLook.set(lx, ly, lz);
        this.desiredFov = THREE.MathUtils.lerp(49, 39, frac);
      } else {
        // Projectile just detonated! Hold smoothly for 1.35s pulling back across the explosion & flying debris!
        if (!shot.impacted) {
          shot.impacted = true;
          shot.impactHold = 0;
        }
        shot.impactHold += dt;
        const he = smoothstep(shot.impactHold / 1.35);
        const pullBack = THREE.MathUtils.lerp(8.8, 15.2, he);
        const sideArc = THREE.MathUtils.lerp(3.4, 6.2, he);
        const px = shot.impactTarget.x - shot.dirX * pullBack + perpX * sideArc;
        const pz = shot.impactTarget.z - shot.dirZ * pullBack + perpZ * sideArc;
        const floorY = getTerrainHeight(
          THREE.MathUtils.clamp(px, -ARENA.HALF_W, ARENA.HALF_W),
          THREE.MathUtils.clamp(pz, -ARENA.HALF_D, ARENA.HALF_D)
        );
        const py = Math.max(floorY + 2.6, shot.impactTarget.y + THREE.MathUtils.lerp(4.2, 7.6, he));

        this.desiredPos.set(px, py, pz);
        this.desiredLook.set(shot.impactTarget.x, shot.impactTarget.y + 0.7, shot.impactTarget.z);
        this.desiredFov = THREE.MathUtils.lerp(39, 43, he);

        if (shot.impactHold >= 1.35) {
          shot.elapsed = shot.duration; // Trigger next clean Auto cut!
        }
      }

      this.statusLabel = `Auto • ${shot.label}`;
      return;
    }

    const t = Math.min(1, shot.elapsed / shot.duration);
    const e = smoothstep(t);

    // Buttery Steadicam anchor tracking — slow, silky follow so the frame NEVER twitches!
    if (shot.type === 'titan_track' && shot.heroId !== null) {
      const hero = engine.units.find((u) => u.id === shot.heroId && u.alive && u.burrowState !== 'digging');
      if (hero) {
        const hy = getTerrainHeight(hero.x, hero.z) + (hero.yOffset || 0) + Math.max(0.9, hero.def.height * 0.52);
        const followAlpha = 1 - Math.exp(-2.4 * dt);
        shot.anchor.x = THREE.MathUtils.lerp(shot.anchor.x, hero.x, followAlpha);
        shot.anchor.y = THREE.MathUtils.lerp(shot.anchor.y, hy, followAlpha);
        shot.anchor.z = THREE.MathUtils.lerp(shot.anchor.z, hero.z, followAlpha);
      }
    } else {
      const followAlpha = 1 - Math.exp(-1.15 * dt);
      shot.anchor.lerp(this.smoothFocus, followAlpha);
    }

    const ax = THREE.MathUtils.clamp(shot.anchor.x, -ARENA.HALF_W + 5, ARENA.HALF_W - 5);
    const az = THREE.MathUtils.clamp(shot.anchor.z, -ARENA.HALF_D + 4, ARENA.HALF_D - 4);
    const ay = Math.max(0.6, shot.anchor.y);
    const spreadScale = THREE.MathUtils.clamp(this.smoothSpread / 26, 0.72, 1.45);

    let px = ax;
    let py = 14;
    let pz = az + 24;
    let lx = ax;
    let ly = ay;
    let lz = az;
    let fov = BASE_FOV;

    if (shot.type === 'low_hero') {
      // Exciting grass-skimming Hollywood hero angle looking slightly UP across the clash!
      const yaw = shot.baseYaw + shot.spinDir * (e - 0.5) * 0.65;
      const dist = THREE.MathUtils.lerp(18.5, 13.8, e) * Math.min(1.22, spreadScale);
      px = ax + Math.sin(yaw) * dist;
      pz = az + Math.cos(yaw) * dist;
      py = THREE.MathUtils.lerp(3.4, 5.4, e);
      ly = ay + 1.05; // Tilt slightly upward to showcase silhouettes & blue sky horizon!
      fov = THREE.MathUtils.lerp(46, 42, e);
    } else if (shot.type === 'drone_top') {
      // Crisp near-vertical straight-down tactical Drone Cam with slow cinematic rotation & zoom!
      const yaw = shot.baseYaw + shot.spinDir * e * 0.45;
      const topHeight = (shot.zoomIn
        ? THREE.MathUtils.lerp(44.0, 29.0, e)
        : THREE.MathUtils.lerp(30.0, 44.0, e)) * Math.min(1.18, Math.max(0.85, spreadScale));
      const slightOffset = topHeight * 0.14; // ~82° straight-down so 3D miniature relief still pops cleanly!
      px = ax + Math.sin(yaw) * slightOffset;
      pz = az + Math.cos(yaw) * slightOffset;
      py = topHeight;
      ly = 0.2;
      fov = 45;
    } else if (shot.type === 'orbit_hero') {
      // Smooth wide heroic sweeping arc around the fiercest action with subtle push-in!
      const yaw = shot.baseYaw + shot.spinDir * e * 0.92;
      const dist = THREE.MathUtils.lerp(27.0, 19.5, e) * Math.min(1.28, spreadScale);
      px = ax + Math.sin(yaw) * dist;
      pz = az + Math.cos(yaw) * dist;
      py = THREE.MathUtils.lerp(10.5, 14.0, e);
      ly = ay + 0.4;
      fov = THREE.MathUtils.lerp(42, 38, e);
    } else if (shot.type === 'frontline_push') {
      // Sweeping diagonal push-in across both armies — arrows, shells & flames streak across screen!
      const yaw = shot.baseYaw + shot.spinDir * (e - 0.5) * 0.34;
      const dist = THREE.MathUtils.lerp(36.0, 18.5, e) * Math.min(1.25, spreadScale);
      px = ax + Math.sin(yaw) * dist;
      pz = az + Math.cos(yaw) * dist;
      py = THREE.MathUtils.lerp(15.5, 6.2, e);
      ly = ay + 0.6;
      fov = THREE.MathUtils.lerp(44, 37, e);
    } else if (shot.type === 'crane_reveal') {
      // Classic Hollywood crane boom rising from tight low battle action to a grand panoramic vista!
      const yaw = shot.baseYaw + shot.spinDir * e * 0.42;
      const dist = THREE.MathUtils.lerp(17.5, 42.0, e);
      px = ax + Math.sin(yaw) * dist;
      pz = az + Math.cos(yaw) * dist;
      py = THREE.MathUtils.lerp(5.2, 27.5, e);
      ly = THREE.MathUtils.lerp(ay + 0.8, 0.5, e);
      fov = THREE.MathUtils.lerp(39, 45, e);
    } else {
      // 'titan_track' — tight low telephoto close-up gliding smoothly alongside a Hero Titan/Tank!
      const yaw = shot.baseYaw + shot.spinDir * e * 0.55;
      const dist = THREE.MathUtils.lerp(15.2, 12.0, e);
      px = ax + Math.sin(yaw) * dist;
      pz = az + Math.cos(yaw) * dist;
      py = THREE.MathUtils.lerp(4.6, 6.8, e);
      ly = ay + 0.35;
      fov = 36;
    }

    // Never clip under the rolling plains grass!
    const groundY = getTerrainHeight(
      THREE.MathUtils.clamp(px, -ARENA.HALF_W, ARENA.HALF_W),
      THREE.MathUtils.clamp(pz, -ARENA.HALF_D, ARENA.HALF_D)
    );
    py = Math.max(groundY + 2.3, py);

    this.desiredPos.set(px, py, pz);
    this.desiredLook.set(lx, ly, lz);
    this.desiredFov = fov;
    this.statusLabel = `Auto • ${shot.label}`;
  }

  update(dt, engine) {
    this.rumbleTime += dt;

    // Interactive Planning mode
    if (this.mode === 'plan') {
      const horiz = Math.cos(this.planPitch) * this.planDist;
      const vert = Math.sin(this.planPitch) * this.planDist;
      this.desiredPos.set(
        this.planTarget.x + Math.sin(this.planYaw) * horiz,
        Math.max(6.0, this.planTarget.y + vert),
        this.planTarget.z + Math.cos(this.planYaw) * horiz
      );
      this.desiredLook.copy(this.planTarget);
      this.desiredFov = BASE_FOV;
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
      this.desiredFov = BASE_FOV;
      const stiffness = this.dollyIntroTimer > 0 ? 2.6 : 10.0;
      this.applySmoothing(dt, stiffness, engine.cameraShake * 0.08);
      return;
    }

    const tel = engine.getBroadcastTelemetry();
    this.driftTime += dt;

    // --- FULL WIDE VIEW ---
    if (this.preset === 'wide') {
      const gentleSwayX = Math.sin(this.driftTime * 0.16) * 2.2;
      this.desiredPos.set(gentleSwayX, 48.0, 52.0);
      this.desiredLook.set(0, 0.3, 1.0);
      this.desiredFov = BASE_FOV;
      this.applySmoothing(dt, 2.4, engine.cameraShake * 0.08);
      return;
    }

    // --- UPDATE STEADICAM LOW-PASS TELEMETRY FILTERS ---
    const targetFocusX = THREE.MathUtils.clamp(tel.center.x * 0.42 + tel.hotspot.x * 0.58, -24, 24);
    const targetFocusZ = THREE.MathUtils.clamp(tel.center.z * 0.42 + tel.hotspot.z * 0.58, -16, 16);
    const targetFocusY = getTerrainHeight(targetFocusX, targetFocusZ) + 0.9;
    const rawAxisAng = Math.atan2(tel.battleAxis.x, tel.battleAxis.z);

    if (!this.telemetryPrimed) {
      this.smoothFocus.set(targetFocusX, targetFocusY, targetFocusZ);
      this.smoothSpread = tel.spread;
      this.smoothAxisAngle = rawAxisAng;
      this.telemetryPrimed = true;
    } else {
      const fAlpha = 1 - Math.exp(-1.5 * dt);
      this.smoothFocus.x = THREE.MathUtils.lerp(this.smoothFocus.x, targetFocusX, fAlpha);
      this.smoothFocus.y = THREE.MathUtils.lerp(this.smoothFocus.y, targetFocusY, fAlpha);
      this.smoothFocus.z = THREE.MathUtils.lerp(this.smoothFocus.z, targetFocusZ, fAlpha);
      this.smoothSpread = THREE.MathUtils.lerp(this.smoothSpread, tel.spread, 1 - Math.exp(-1.0 * dt));
      this.smoothAxisAngle = lerpAngle(this.smoothAxisAngle, rawAxisAng, 1 - Math.exp(-0.75 * dt));
    }

    // --- VICTORY CELEBRATION HERO ORBIT ---
    if (engine.finished) {
      const fx = THREE.MathUtils.clamp(tel.center.x * 0.72, -18, 18);
      const fz = THREE.MathUtils.clamp(tel.center.z * 0.72, -12, 12);
      if (!this.victoryShotStarted) {
        this.victoryShotStarted = true;
        this.victoryYaw = Math.atan2(this.pos.x - fx, this.pos.z - fz);
      }
      this.victoryYaw += dt * 0.24;
      const dist = 25.0;
      this.desiredPos.set(fx + Math.sin(this.victoryYaw) * dist, 13.5, fz + Math.cos(this.victoryYaw) * dist);
      this.desiredLook.set(fx, 1.0, fz);
      this.desiredFov = BASE_FOV;
      this.statusLabel = 'Auto • Victory Orbit';
      this.applySmoothing(dt, 2.2, 0);
      return;
    }

    // --- HOLLYWOOD AUTO-DIRECTOR LIVE CUTS ---
    this.projectileCamCooldown = Math.max(0, this.projectileCamCooldown - dt);

    // Opportunistic Projectile Chase Cam: when a Tank Shell or Cyclops Boulder launches while the shot bag
    // wants a projectile shot (or on a random roll after cooldown & >= 2.2s into current shot), cut onto it!
    if (
      this.currentShot &&
      this.currentShot.type !== 'projectile_chase' &&
      this.currentShot.elapsed >= 2.2 &&
      this.projectileCamCooldown <= 0
    ) {
      const freshProj = this.findChaseableProjectile(engine, true);
      if (freshProj && (this.pendingProjectileChase || Math.random() < 0.38)) {
        this.currentShot = this.createProjectileChaseShot(freshProj);
        this.evaluateAutoShot(this.currentShot, tel, engine, 0.001);
        this.snapToDesired();
        return;
      }
    }

    if (!this.currentShot || this.currentShot.elapsed >= this.currentShot.duration) {
      const shouldHardCut = this.currentShot !== null || this.hardCutNext;
      this.pickNextShot(tel, engine);
      this.evaluateAutoShot(this.currentShot, tel, engine, 0.001);
      if (shouldHardCut) {
        this.hardCutNext = false;
        this.snapToDesired();
        return;
      }
    } else {
      this.evaluateAutoShot(this.currentShot, tel, engine, dt);
    }

    // Tighter Steadicam responsiveness while riding a fast Tank Shell / Boulder, silky glide on normal shots!
    const stiffness = this.currentShot?.type === 'projectile_chase'
      ? (this.currentShot.impacted ? 4.8 : 11.5)
      : 4.2;
    this.applySmoothing(dt, stiffness, engine.cameraShake * 0.14);
  }

  snapToDesired() {
    this.pos.copy(this.desiredPos);
    this.look.copy(this.desiredLook);
    this.fov = this.desiredFov;
    if (Math.abs(this.camera.fov - this.fov) > 0.02) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  applySmoothing(dt, stiffness, shakeAmp) {
    const alpha = 1 - Math.exp(-stiffness * dt);
    this.pos.lerp(this.desiredPos, alpha);
    this.look.lerp(this.desiredLook, alpha);
    this.fov = THREE.MathUtils.lerp(this.fov, this.desiredFov, 1 - Math.exp(-3.6 * dt));

    if (Math.abs(this.camera.fov - this.fov) > 0.02) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }

    // Smooth organic multi-harmonic lens rumble (zero twitchy Math.random() noise!)
    let sx = 0, sy = 0, sz = 0;
    if (shakeAmp > 0.008) {
      const amp = Math.min(0.32, shakeAmp * 0.45);
      const t = this.rumbleTime;
      sx = Math.sin(t * 25.7) * Math.cos(t * 11.3) * amp;
      sy = Math.cos(t * 22.1) * Math.sin(t * 13.7) * amp * 0.85;
      sz = Math.sin(t * 19.3 + 1.1) * amp * 0.6;
    }

    this.camera.position.set(this.pos.x + sx, this.pos.y + sy, this.pos.z + sz);
    this.camera.lookAt(this.look);
  }
}
