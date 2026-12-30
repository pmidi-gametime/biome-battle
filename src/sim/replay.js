import * as THREE from '../../vendor/three.module.min.js';
import { getTerrainHeight } from '../scene/diorama.js';

const GEO_PROJ_SPHERE = new THREE.SphereGeometry(1, 8, 6);
const GEO_PROJ_SHAFT = new THREE.CylinderGeometry(0.035, 0.035, 1, 6);
GEO_PROJ_SHAFT.rotateX(Math.PI / 2);

const REPLAY_MATS = {
  boulder: new THREE.MeshBasicMaterial({ color: 0x8e887f }),
  arrow: new THREE.MeshBasicMaterial({ color: 0xb88248 }),
  spear: new THREE.MeshBasicMaterial({ color: 0xd8dee9 }),
  magic: new THREE.MeshBasicMaterial({ color: 0x8cfaff }),
  shell: new THREE.MeshBasicMaterial({ color: 0xffd24c }),
};

/**
 * Lightweight 30Hz Scene-Graph Pose & VFX Ring-Buffer for true 2–3 second Hollywood Instant Replays!
 * Records the last ~1.5s of sim time (~3.75s wall-clock at 0.4x battle speed) with zero gameplay mutation.
 * When a spectacular moment occurs in Auto Cam (Tank explosion, Titan fall, Outpost collapse, Fuel rupture,
 * huge T-Rex stomp, Elephant charge), rewinds & replays that exact 2.4–2.8s slice in silky slow-motion from
 * a brand-new dramatic camera angle, re-firing recorded explosions/shockwaves/tracers right across the lens!
 */
export class InstantReplayManager {
  constructor(scene, engine, effects) {
    this.scene = scene;
    this.engine = engine;
    this.effects = effects;

    this.frames = [];
    this.vfxLog = [];
    this.maxHistorySim = 1.65; // ~4.1s of real-time battle history at 0.4x speed
    this.sampleAccum = 0;
    this.sampleInterval = 0.016; // ~25 Hz wall-clock -> smoothly interpolated to 60fps

    // Pending spectacular event trigger (waits ~0.42s real-time so viewer sees impact live + captures aftermath!)
    this.pendingEvent = null;
    this.cooldown = 3.5; // Brief initial grace period at start of battle

    // Active replay playback state
    this.active = false;
    this.replayEvent = null;
    this.replayStartSim = 0;
    this.replayEndSim = 0;
    this.replaySimTime = 0;
    this.replayWallElapsed = 0;
    this.replayWallDuration = 2.6; // Strictly 2.4–2.8 seconds max!
    this.nextVfxIndex = 0;
    this.liveSnapshot = null;

    // Lightweight visual-only projectile ghosts shown during slow-mo replay
    this.ghostGroup = new THREE.Group();
    this.ghostGroup.visible = false;
    this.scene.add(this.ghostGroup);
    this.ghostPool = [];
  }

  reset() {
    if (this.active) this.cancel();
    this.frames.length = 0;
    this.vfxLog.length = 0;
    this.sampleAccum = 0;
    this.pendingEvent = null;
    this.cooldown = 3.5;
  }

  recordVfx(kind, args) {
    if (this.active || !this.engine.running) return;
    const t = this.engine.elapsed;
    this.vfxLog.push({ t, kind, args });
    if (this.vfxLog.length > 260) {
      this.vfxLog.splice(0, this.vfxLog.length - 220);
    }
  }

  notifySpectacular(event) {
    if (this.active || this.cooldown > 0 || !event) return;
    if (event.priority < 3.2) return;
    // Only replace a pending event if this new one is even more spectacular
    if (!this.pendingEvent || event.priority > this.pendingEvent.priority) {
      this.pendingEvent = {
        ...event,
        triggerSimTime: this.engine.elapsed + 0.17, // ~0.42s real-time aftermath before cutting to replay!
      };
    }
  }

  /**
   * Captures a compact visual snapshot of living/corpse/retired meshes, instanced swarms, and airborne projectiles.
   */
  recordFrame(simDt) {
    if (this.active || !this.engine.running) return;
    this.sampleAccum += simDt;
    if (this.sampleAccum < this.sampleInterval) return;
    this.sampleAccum = 0;

    const now = this.engine.elapsed;
    const meshes = [];

    const captureGroup = (group) => {
      const children = group.children;
      for (let i = 0; i < children.length; i++) {
        const obj = children[i];
        const entry = {
          obj,
          v: obj.visible,
          px: obj.position.x,
          py: obj.position.y,
          pz: obj.position.z,
          rx: obj.rotation.x,
          ry: obj.rotation.y,
          rz: obj.rotation.z,
          sx: obj.scale.x,
          sy: obj.scale.y,
          sz: obj.scale.z,
          body: null,
          turret: null,
        };
        const ud = obj.userData;
        if (ud && ud.replayBody) {
          const b = ud.replayBody;
          entry.body = b;
          entry.bpx = b.position.x;
          entry.bpy = b.position.y;
          entry.bpz = b.position.z;
          entry.brx = b.rotation.x;
          entry.bry = b.rotation.y;
          entry.brz = b.rotation.z;
        }
        if (ud && ud.replayTurret) {
          entry.turret = ud.replayTurret;
          entry.try = ud.replayTurret.rotation.y;
        }
        meshes.push(entry);
      }
    };

    captureGroup(this.engine.unitsGroup);
    captureGroup(this.engine.nestsGroup);
    // Only snapshot destructible terrain (walls, trees, outposts) so static lakes/mud/forts cost zero work!
    const terrain = this.engine.terrain;
    for (let i = 0; i < terrain.length; i++) {
      const t = terrain[i];
      if (t.type === 'outpost' || t.type === 'wall' || t.type === 'tree') {
        const obj = t.model.root;
        meshes.push({
          obj,
          v: obj.visible,
          px: obj.position.x,
          py: obj.position.y,
          pz: obj.position.z,
          rx: obj.rotation.x,
          ry: obj.rotation.y,
          rz: obj.rotation.z,
          sx: obj.scale.x,
          sy: obj.scale.y,
          sz: obj.scale.z,
          body: null,
          turret: null,
        });
      }
    }
    // Also capture recently-destroyed terrain/tank/nest meshes held in retiredMeshes
    const retired = this.engine.retiredMeshes;
    for (let i = 0; i < retired.length; i++) {
      const obj = retired[i].mesh;
      if (retired[i].group === this.engine.terrainGroup) {
        meshes.push({
          obj,
          v: obj.visible,
          px: obj.position.x,
          py: obj.position.y,
          pz: obj.position.z,
          rx: obj.rotation.x,
          ry: obj.rotation.y,
          rz: obj.rotation.z,
          sx: obj.scale.x,
          sy: obj.scale.y,
          sz: obj.scale.z,
          body: null,
          turret: null,
        });
      }
    }

    // Compact snapshot of instanced swarm units & corpses for SwarmInstancedRenderer
    const instancedUnits = [];
    for (let i = 0; i < this.engine.units.length; i++) {
      const u = this.engine.units[i];
      if (!u.isInstanced || !u.alive) continue;
      instancedUnits.push({
        type: u.type,
        team: u.team,
        isInstanced: true,
        alive: true,
        burrowState: u.burrowState,
        x: u.x,
        z: u.z,
        yOffset: u.yOffset || 0,
        facing: u.facing,
        walkPhase: u.walkPhase,
        attackAnim: u.attackAnim,
        fleeTimer: u.fleeTimer,
        redEyesActive: u.redEyesActive,
        popProgress: u.popProgress,
      });
    }

    const instancedCorpses = [];
    for (let i = 0; i < this.engine.corpses.length; i++) {
      const c = this.engine.corpses[i];
      if (!c.isInstanced || c.consumed) continue;
      instancedCorpses.push({
        type: c.type,
        team: c.team,
        isInstanced: true,
        consumed: false,
        x: c.x,
        z: c.z,
        facing: c.facing,
        tumble: c.tumble,
        tumbleAxis: c.tumbleAxis,
      });
    }

    // Snapshot airborne projectiles for slow-mo flight playback!
    const projectiles = [];
    const liveProj = this.effects.projectiles;
    for (let i = 0; i < liveProj.length; i++) {
      const p = liveProj[i];
      projectiles.push({
        kind: p.kind,
        x: p.mesh.position.x,
        y: p.mesh.position.y,
        z: p.mesh.position.z,
        rx: p.mesh.rotation.x,
        ry: p.mesh.rotation.y,
        rz: p.mesh.rotation.z,
      });
    }

    this.frames.push({ t: now, meshes, instancedUnits, instancedCorpses, projectiles });

    // Prune history older than maxHistorySim
    const cutoff = now - this.maxHistorySim;
    while (this.frames.length > 2 && this.frames[0].t < cutoff) {
      this.frames.shift();
    }
    while (this.vfxLog.length > 0 && this.vfxLog[0].t < cutoff - 0.3) {
      this.vfxLog.shift();
    }
  }

  /**
   * Called each render frame when Auto Cam is active to check if a queued spectacular event
   * is ready to cut into a 2.5-second Instant Replay!
   */
  maybeStartReplay(rawDt, allowReplay) {
    if (this.active) return false;
    this.cooldown = Math.max(0, this.cooldown - rawDt);
    if (!allowReplay || !this.pendingEvent) return false;

    if (this.engine.elapsed < this.pendingEvent.triggerSimTime) return false;

    const ev = this.pendingEvent;
    this.pendingEvent = null;

    // Require enough recorded frames to play a rich replay
    if (this.frames.length < 18) return false;

    const endSim = this.frames[this.frames.length - 1].t;
    // Replay ~0.72s of sim time (~1.8s of live action) at ~0.68x slow-mo -> ~2.6s wall-clock (2–3s max!)
    const windowSim = Math.min(0.74, endSim - this.frames[0].t);
    if (windowSim < 0.35) return false;

    this.startReplay(ev, endSim - windowSim, endSim);
    return true;
  }

  startReplay(event, startSim, endSim) {
    this.active = true;
    this.replayEvent = event;
    this.replayStartSim = startSim;
    this.replayEndSim = endSim;
    this.replaySimTime = startSim;
    this.replayWallElapsed = 0;
    // Strictly 2.4–2.75 seconds wall-clock duration!
    const simSpan = Math.max(0.35, endSim - startSim);
    this.replayWallDuration = THREE.MathUtils.clamp(simSpan / 0.285, 2.35, 2.75);

    // Save exact live scene transforms so resuming live battle is 100% lossless!
    this.liveSnapshot = [];
    const stashGroup = (group) => {
      for (let i = 0; i < group.children.length; i++) {
        const obj = group.children[i];
        const ud = obj.userData;
        const rec = {
          obj,
          v: obj.visible,
          px: obj.position.x,
          py: obj.position.y,
          pz: obj.position.z,
          rx: obj.rotation.x,
          ry: obj.rotation.y,
          rz: obj.rotation.z,
          sx: obj.scale.x,
          sy: obj.scale.y,
          sz: obj.scale.z,
          body: null,
          turret: null,
        };
        if (ud && ud.replayBody) {
          const b = ud.replayBody;
          rec.body = b;
          rec.bpx = b.position.x;
          rec.bpy = b.position.y;
          rec.bpz = b.position.z;
          rec.brx = b.rotation.x;
          rec.bry = b.rotation.y;
          rec.brz = b.rotation.z;
        }
        if (ud && ud.replayTurret) {
          rec.turret = ud.replayTurret;
          rec.try = ud.replayTurret.rotation.y;
        }
        this.liveSnapshot.push(rec);
      }
    };
    stashGroup(this.engine.unitsGroup);
    stashGroup(this.engine.nestsGroup);
    stashGroup(this.engine.terrainGroup);

    // Hide live airborne projectiles during replay (replayed via ghostGroup!)
    for (let i = 0; i < this.effects.projectiles.length; i++) {
      this.effects.projectiles[i].mesh.visible = false;
    }
    this.ghostGroup.visible = true;

    // Position VFX playback cursor at replayStartSim
    this.nextVfxIndex = 0;
    while (this.nextVfxIndex < this.vfxLog.length && this.vfxLog[this.nextVfxIndex].t < startSim) {
      this.nextVfxIndex++;
    }

    this.effects.inReplay = true;
    this.applyReplayPose(startSim);
  }

  /**
   * Advances slow-motion instant replay playback; returns true while still playing, false when finished.
   */
  updateReplay(rawDt) {
    if (!this.active) return false;

    this.replayWallElapsed += rawDt;
    const progress = Math.min(1, this.replayWallElapsed / this.replayWallDuration);
    // Gentle cinematic slow-mo dip right around the dramatic impact (~75% through clip)!
    const simSpan = this.replayEndSim - this.replayStartSim;
    const prevSimTime = this.replaySimTime;
    this.replaySimTime = this.replayStartSim + progress * simSpan;
    const replaySimDt = Math.max(0.001, this.replaySimTime - prevSimTime);

    this.applyReplayPose(this.replaySimTime);

    // Re-fire recorded explosions, stomp waves, flames & tracers at their exact moment!
    while (this.nextVfxIndex < this.vfxLog.length && this.vfxLog[this.nextVfxIndex].t <= this.replaySimTime) {
      const ev = this.vfxLog[this.nextVfxIndex++];
      this.replayVfxEvent(ev);
    }

    // Tick visual VFX particles/shockwaves/tracers in smooth slow-mo WITHOUT ticking live gameplay projectiles!
    this.effects.update(replaySimDt * 1.15, { skipProjectiles: true });

    if (progress >= 1) {
      this.finishReplay();
      return false;
    }
    return true;
  }

  replayVfxEvent(ev) {
    const a = ev.args;
    switch (ev.kind) {
      case 'tankDeath':
        this.effects.spawnTankDeathExplosion(a[0], a[1]);
        break;
      case 'explosion':
        this.effects.spawnExplosion(a[0], a[1], a[2], a[3]);
        break;
      case 'arcaneExplosion':
        this.effects.spawnArcaneExplosion(a[0], a[1], a[2]);
        break;
      case 'stompWave':
        this.effects.spawnStompWave(a[0], a[1], a[2]);
        break;
      case 'rainbowBlood':
        this.effects.spawnRainbowBlood(a[0], a[1], a[2], a[3]);
        break;
      case 'flameJet':
        this.effects.spawnFlameJet(a[0], a[1], a[2], a[3], a[4]);
        break;
      case 'tracer':
        this.effects.spawnTracer(a[0], a[1], a[2], a[3], a[4], a[5]);
        break;
      case 'plasmaBeam':
        this.effects.spawnPlasmaBeam(a[0], a[1], a[2], a[3], a[4], a[5]);
        break;
      case 'ringPulse':
        this.effects.spawnRingPulse(a[0], a[1], a[2], a[3]);
        break;
      case 'catCloud':
        this.effects.spawnCatFightCloud(a[0], a[1], a[2]);
        break;
      default:
        break;
    }
  }

  applyReplayPose(simTime) {
    if (this.frames.length === 0) return;

    // Locate bracketing keyframes f0 <= simTime <= f1
    let idx = 0;
    for (let i = 0; i < this.frames.length - 1; i++) {
      if (this.frames[i + 1].t >= simTime) {
        idx = i;
        break;
      }
      idx = i;
    }
    const f0 = this.frames[idx];
    const f1 = this.frames[Math.min(this.frames.length - 1, idx + 1)];
    const span = f1.t - f0.t;
    const alpha = span > 0.0001 ? THREE.MathUtils.clamp((simTime - f0.t) / span, 0, 1) : 0;

    // Map f1 meshes by object reference for silky frame interpolation
    const nextMap = new Map();
    for (let i = 0; i < f1.meshes.length; i++) {
      nextMap.set(f1.meshes[i].obj, f1.meshes[i]);
    }

    // Hide objects created AFTER f0 (e.g. newly hatched ants/zombies) so they don't pop in prematurely
    const seen = new Set();
    for (let i = 0; i < f0.meshes.length; i++) {
      const m0 = f0.meshes[i];
      const obj = m0.obj;
      seen.add(obj);
      const m1 = nextMap.get(obj);
      if (m1 && m0.v && m1.v) {
        obj.visible = true;
        obj.position.set(
          THREE.MathUtils.lerp(m0.px, m1.px, alpha),
          THREE.MathUtils.lerp(m0.py, m1.py, alpha),
          THREE.MathUtils.lerp(m0.pz, m1.pz, alpha)
        );
        obj.rotation.set(
          lerpAngle(m0.rx, m1.rx, alpha),
          lerpAngle(m0.ry, m1.ry, alpha),
          lerpAngle(m0.rz, m1.rz, alpha)
        );
        obj.scale.set(
          THREE.MathUtils.lerp(m0.sx, m1.sx, alpha),
          THREE.MathUtils.lerp(m0.sy, m1.sy, alpha),
          THREE.MathUtils.lerp(m0.sz, m1.sz, alpha)
        );
        if (m0.body && m1.body) {
          m0.body.position.set(
            THREE.MathUtils.lerp(m0.bpx, m1.bpx, alpha),
            THREE.MathUtils.lerp(m0.bpy, m1.bpy, alpha),
            THREE.MathUtils.lerp(m0.bpz, m1.bpz, alpha)
          );
          m0.body.rotation.set(
            lerpAngle(m0.brx, m1.brx, alpha),
            lerpAngle(m0.bry, m1.bry, alpha),
            lerpAngle(m0.brz, m1.brz, alpha)
          );
        }
        if (m0.turret && m1.turret) {
          m0.turret.rotation.y = lerpAngle(m0.try, m1.try, alpha);
        }
      } else {
        obj.visible = m0.v;
        obj.position.set(m0.px, m0.py, m0.pz);
        obj.rotation.set(m0.rx, m0.ry, m0.rz);
        obj.scale.set(m0.sx, m0.sy, m0.sz);
        if (m0.body) {
          m0.body.position.set(m0.bpx, m0.bpy, m0.bpz);
          m0.body.rotation.set(m0.brx, m0.bry, m0.brz);
        }
        if (m0.turret) m0.turret.rotation.y = m0.try;
      }
    }

    if (this.liveSnapshot) {
      for (let i = 0; i < this.liveSnapshot.length; i++) {
        const rec = this.liveSnapshot[i];
        if (!seen.has(rec.obj) && rec.obj.parent === this.engine.unitsGroup) {
          rec.obj.visible = false;
        }
      }
    }

    // Sync instanced swarm units (Ants, Rats, Zombies, Soldiers) cleanly from recorded frame
    const useFrame = alpha >= 0.5 ? f1 : f0;
    this.engine.swarmRenderer.sync(
      useFrame.instancedUnits,
      useFrame.instancedCorpses,
      simTime,
      false,
      null
    );

    // Render airborne slow-mo projectiles via ghost pool
    const projs = useFrame.projectiles;
    while (this.ghostPool.length < projs.length) {
      const m = new THREE.Mesh(GEO_PROJ_SPHERE, REPLAY_MATS.shell);
      this.ghostGroup.add(m);
      this.ghostPool.push(m);
    }
    for (let i = 0; i < this.ghostPool.length; i++) {
      const gm = this.ghostPool[i];
      if (i < projs.length) {
        const p = projs[i];
        gm.visible = true;
        gm.material = REPLAY_MATS[p.kind] || REPLAY_MATS.shell;
        if (p.kind === 'arrow' || p.kind === 'spear') {
          gm.geometry = GEO_PROJ_SHAFT;
          gm.scale.setScalar(p.kind === 'spear' ? 1.35 : 0.9);
        } else {
          gm.geometry = GEO_PROJ_SPHERE;
          const sc = p.kind === 'boulder' ? 0.48 : p.kind === 'magic' ? 0.34 : 0.3;
          gm.scale.setScalar(sc);
        }
        gm.position.set(p.x, p.y, p.z);
        gm.rotation.set(p.rx, p.ry, p.rz);
      } else {
        gm.visible = false;
      }
    }
  }

  finishReplay() {
    this.restoreLiveScene();
    this.active = false;
    this.replayEvent = null;
    this.cooldown = 9.5; // Generous cooldown so instant replays stay exciting & rare
    this.pendingEvent = null;
    this.effects.inReplay = false;
  }

  cancel() {
    if (!this.active) {
      this.pendingEvent = null;
      return;
    }
    this.restoreLiveScene();
    this.active = false;
    this.replayEvent = null;
    this.pendingEvent = null;
    this.cooldown = 6.0;
    this.effects.inReplay = false;
  }

  restoreLiveScene() {
    if (this.liveSnapshot) {
      for (let i = 0; i < this.liveSnapshot.length; i++) {
        const rec = this.liveSnapshot[i];
        const obj = rec.obj;
        obj.visible = rec.v;
        obj.position.set(rec.px, rec.py, rec.pz);
        obj.rotation.set(rec.rx, rec.ry, rec.rz);
        obj.scale.set(rec.sx, rec.sy, rec.sz);
        if (rec.body) {
          rec.body.position.set(rec.bpx, rec.bpy, rec.bpz);
          rec.body.rotation.set(rec.brx, rec.bry, rec.brz);
        }
        if (rec.turret) rec.turret.rotation.y = rec.try;
      }
      this.liveSnapshot = null;
    }

    for (let i = 0; i < this.effects.projectiles.length; i++) {
      this.effects.projectiles[i].mesh.visible = true;
    }
    this.ghostGroup.visible = false;

    // Immediately re-sync instanced swarm renderer back to exact live battle state!
    this.engine.swarmRenderer.sync(
      this.engine.units,
      this.engine.corpses,
      this.engine.elapsed,
      this.engine.finished,
      this.engine.winner
    );
  }
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
