import * as THREE from '../../vendor/three.module.min.js';
import { ARENA, TEAMS, TERRAIN_DEFS, UNIT_DEFS } from '../config/units.js';
import { getTerrainHeight } from '../scene/diorama.js';
import { createAntNestModel, createUnitModel } from '../scene/models.js';
import { createTerrainPropModel } from '../scene/terrainProps.js';
import { SWARM_TYPES, SwarmInstancedRenderer } from '../scene/swarmRenderer.js';
import { TerrainNavigator } from './navigation.js';

const MAX_ANTS_PER_TEAM = 380;
const MAX_RATS_PER_TEAM = 200;
export const MAX_TOTAL_UNITS = 1200;
const MAX_CORPSES = 110;
const MAX_NESTS_PER_TEAM = 5;
const ANT_HILL_HP = 145;
const ANT_HILL_RADIUS = 1.6;
const ANT_BURROW_DURATION = 1.85;

// Fast reusable spatial hash grid for O(N) separation & local queries up to 1,200+ units
const GRID_CELL = 3.2;
const GRID_COLS = Math.ceil((ARENA.HALF_W * 2) / GRID_CELL) + 2;
const GRID_ROWS = Math.ceil((ARENA.HALF_D * 2) / GRID_CELL) + 2;

export class BattleEngine {
  constructor(scene, effects, onFeedEvent) {
    this.scene = scene;
    this.effects = effects;
    this.onFeedEvent = onFeedEvent || (() => {});

    this.unitsGroup = new THREE.Group();
    this.nestsGroup = new THREE.Group();
    this.terrainGroup = new THREE.Group();
    scene.add(this.terrainGroup, this.unitsGroup, this.nestsGroup);
    this.swarmRenderer = new SwarmInstancedRenderer(scene);

    this.nextId = 1;
    this.units = [];
    this.corpses = [];
    this.nests = [];
    this.terrain = [];

    this.running = false;
    this.finished = false;
    this.winner = null;
    this.elapsed = 0;

    this.savedRoster = [];
    this.savedTerrain = [];

    this.stats = {
      killsA: 0,
      killsB: 0,
      antsHatched: 0,
      ratsBorn: 0,
      zombiesTurned: 0,
      rainbowSplashes: 0,
      stompHits: 0,
      unitsRouted: 0,
      hillsDestroyed: 0,
    };

    this.lastFleeFeed = { A: -10, B: -10 };
    this.lastRatFeed = { A: -10, B: -10 };
    this.onlyHillNotified = { A: false, B: false };

    this.hotspots = [];
    this.lastDramaEvent = null;
    this.cameraShake = 0;
    this.outpostTacticsTimer = 0;
    this.outpostStalemateTimer = { A: 0, B: 0 };
    this.timeSinceLastDamage = 0;
    this.incomingForA = [];
    this.incomingForB = [];
    this.retiredMeshes = [];
    this.onSpectacularEvent = null;
    this.smoothHotspot = { x: 0, z: 0 };
    this.hasSmoothHotspot = false;
    this.stickyHeroId = null;

    // Pre-allocated spatial grid buckets (zero per-frame allocations)
    this.gridBuckets = Array.from({ length: GRID_COLS * GRID_ROWS }, () => []);
    this.gridUsed = [];

    // Terrain-aware flow-field & tactical steering navigator
    this.nav = new TerrainNavigator();
  }

  cellIndex(x, z) {
    const col = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((x + ARENA.HALF_W) / GRID_CELL) + 1));
    const row = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((z + ARENA.HALF_D) / GRID_CELL) + 1));
    return row * GRID_COLS + col;
  }

  rebuildSpatialGrid(surfacedUnits) {
    for (let i = 0; i < this.gridUsed.length; i++) {
      this.gridBuckets[this.gridUsed[i]].length = 0;
    }
    this.gridUsed.length = 0;

    for (let i = 0; i < surfacedUnits.length; i++) {
      const u = surfacedUnits[i];
      const idx = this.cellIndex(u.x, u.z);
      const bucket = this.gridBuckets[idx];
      if (bucket.length === 0) this.gridUsed.push(idx);
      bucket.push(u);
    }
  }

  forEachNearby(x, z, radius, fn) {
    const cMin = Math.max(0, Math.floor((x - radius + ARENA.HALF_W) / GRID_CELL) + 1);
    const cMax = Math.min(GRID_COLS - 1, Math.floor((x + radius + ARENA.HALF_W) / GRID_CELL) + 1);
    const rMin = Math.max(0, Math.floor((z - radius + ARENA.HALF_D) / GRID_CELL) + 1);
    const rMax = Math.min(GRID_ROWS - 1, Math.floor((z + radius + ARENA.HALF_D) / GRID_CELL) + 1);
    const rSq = radius * radius;
    for (let r = rMin; r <= rMax; r++) {
      const rowOff = r * GRID_COLS;
      for (let c = cMin; c <= cMax; c++) {
        const bucket = this.gridBuckets[rowOff + c];
        for (let i = 0; i < bucket.length; i++) {
          const other = bucket[i];
          const dx = other.x - x;
          const dz = other.z - z;
          if (dx * dx + dz * dz <= rSq) fn(other);
        }
      }
    }
  }

  resetStats() {
    this.stats = {
      killsA: 0,
      killsB: 0,
      antsHatched: 0,
      ratsBorn: 0,
      zombiesTurned: 0,
      rainbowSplashes: 0,
      stompHits: 0,
      unitsRouted: 0,
      hillsDestroyed: 0,
    };
    this.lastFleeFeed = { A: -10, B: -10 };
    this.lastRatFeed = { A: -10, B: -10 };
    this.onlyHillNotified = { A: false, B: false };
    this.elapsed = 0;
    this.finished = false;
    this.winner = null;
    this.hotspots = [];
    this.lastDramaEvent = null;
    this.cameraShake = 0;
    this.outpostTacticsTimer = 0;
    this.outpostStalemateTimer = { A: 0, B: 0 };
    this.timeSinceLastDamage = 0;
    this.incomingForA = [];
    this.incomingForB = [];
    this.hasSmoothHotspot = false;
    this.stickyHeroId = null;
  }

  retireMeshForReplay(group, mesh) {
    if (!group || !mesh) return;
    mesh.visible = false;
    this.retiredMeshes.push({ group, mesh, age: 0 });
  }

  updateRetiredMeshes(dt) {
    for (let i = this.retiredMeshes.length - 1; i >= 0; i--) {
      const r = this.retiredMeshes[i];
      r.age += dt;
      // Keep destroyed Tanks/Outposts/Walls/Nests hidden for 2.2s sim-time (~5.5s real-time) so Instant Replays can show them intact before destruction!
      if (r.age >= 2.2) {
        r.group.remove(r.mesh);
        this.retiredMeshes.splice(i, 1);
      }
    }
  }

  clearAll() {
    for (const u of this.units) if (u.model) this.unitsGroup.remove(u.model.root);
    for (const c of this.corpses) if (c.mesh) this.unitsGroup.remove(c.mesh);
    for (const n of this.nests) this.nestsGroup.remove(n.model.root);
    for (const t of this.terrain) this.terrainGroup.remove(t.model.root);
    for (const r of this.retiredMeshes) r.group.remove(r.mesh);
    this.units = [];
    this.corpses = [];
    this.nests = [];
    this.terrain = [];
    this.retiredMeshes = [];
    this.nav.reset();
    this.effects.clear();
    this.running = false;
    this.resetStats();
    this.swarmRenderer.sync(this.units, this.corpses, 0, false, null);
  }

  spawnTerrain(type, x, z, rotationY = 0) {
    const def = TERRAIN_DEFS[type];
    if (!def || this.terrain.length >= 280) return null;

    const pad = type === 'wall' || type === 'tree' ? 0.35 : type === 'lake' || type === 'mud' ? 0.75 : 1.15;
    const cx = THREE.MathUtils.clamp(x, -ARENA.HALF_W + pad, ARENA.HALF_W - pad);
    const cz = THREE.MathUtils.clamp(z, -ARENA.HALF_D + pad, ARENA.HALF_D - pad);
    const model = createTerrainPropModel(type, cx, cz, rotationY, false);
    this.terrainGroup.add(model.root);

    const feat = {
      id: this.nextId++,
      type,
      def,
      x: cx,
      z: cz,
      rotationY,
      radius: def.radius,
      hp: def.hp || 9999,
      maxHp: def.hp || 9999,
      alive: true,
      burning: false,
      burnTimer: 0,
      owner: null,
      captureProgress: 0,
      occupants: [],
      model,
    };
    this.terrain.push(feat);
    this.nav.markTerrainDirty();
    return feat;
  }

  removeTerrainById(id) {
    const idx = this.terrain.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    this.terrainGroup.remove(this.terrain[idx].model.root);
    this.terrain.splice(idx, 1);
    this.nav.markTerrainDirty();
    return true;
  }

  eraseTerrainNear(x, z, radius) {
    let removed = 0;
    for (let i = this.terrain.length - 1; i >= 0; i--) {
      const t = this.terrain[i];
      const dx = t.x - x;
      const dz = t.z - z;
      const hitR = radius + t.radius * 0.55;
      if (dx * dx + dz * dz <= hitR * hitR) {
        this.terrainGroup.remove(t.model.root);
        this.terrain.splice(i, 1);
        removed++;
      }
    }
    if (removed > 0) this.nav.markTerrainDirty();
    return removed;
  }

  clearTeam(teamId) {
    for (let i = this.units.length - 1; i >= 0; i--) {
      if (this.units[i].team === teamId) {
        if (this.units[i].model) this.unitsGroup.remove(this.units[i].model.root);
        this.units.splice(i, 1);
      }
    }
  }

  clearTerrainOnly() {
    for (const t of this.terrain) this.terrainGroup.remove(t.model.root);
    this.terrain = [];
    this.nav.reset();
  }

  /**
   * Nudges any unit overlapping impassable Water, Walls, Forts or Outposts cleanly onto dry ground
   * (used after randomizing terrain or spawning clusters near lakes/walls!).
   */
  pushPointOutOfSolidTerrain(x, z, unitRadius = 0.55) {
    let px = x;
    let pz = z;
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < this.terrain.length; i++) {
        const obs = this.terrain[i];
        if (!obs.alive || obs.type === 'mud') continue;
        const pad = obs.type === 'lake' ? 0.25 : 0.15;
        const minDist = obs.radius + unitRadius + pad;
        const dx = px - obs.x;
        const dz = pz - obs.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDist * minDist) {
          const d = Math.sqrt(dSq);
          const nx = d > 0.001 ? dx / d : (px <= 0 ? -1 : 1);
          const nz = d > 0.001 ? dz / d : 0;
          px = THREE.MathUtils.clamp(obs.x + nx * minDist, -ARENA.HALF_W + 1.4, ARENA.HALF_W - 1.4);
          pz = THREE.MathUtils.clamp(obs.z + nz * minDist, -ARENA.HALF_D + 1.4, ARENA.HALF_D - 1.4);
        }
      }
    }
    return { x: px, z: pz };
  }

  nudgeUnitsOutOfBlockedTerrain() {
    for (const u of this.units) {
      if (!u.alive || u.garrisonOutpostId) continue;
      const safe = this.pushPointOutOfSolidTerrain(u.x, u.z, u.def.radius);
      // Keep setup units on their original team side!
      if (!this.running) {
        const team = TEAMS[u.team];
        safe.x = THREE.MathUtils.clamp(safe.x, team.minX, team.maxX);
      }
      u.x = safe.x;
      u.z = safe.z;
      if (u.model) {
        u.model.root.position.set(u.x, getTerrainHeight(u.x, u.z), u.z);
      }
    }
    this.swarmRenderer.sync(this.units, this.corpses, this.elapsed, this.finished, this.winner);
  }

  spawnUnit(type, teamId, x, z, opts = {}) {
    if (this.units.length >= MAX_TOTAL_UNITS && !opts.force) return null;
    const def = UNIT_DEFS[type];
    if (!def) return null;

    let cx = THREE.MathUtils.clamp(x, -ARENA.HALF_W + 1.2, ARENA.HALF_W - 1.2);
    let cz = THREE.MathUtils.clamp(z, -ARENA.HALF_D + 1.2, ARENA.HALF_D - 1.2);
    // Never spawn any unit inside impassable water!
    if (this.terrain.length > 0) {
      for (let i = 0; i < this.terrain.length; i++) {
        const t = this.terrain[i];
        if (!t.alive || t.type !== 'lake') continue;
        const minDist = t.radius + def.radius + 0.2;
        const dx = cx - t.x;
        const dz = cz - t.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDist * minDist) {
          const d = Math.sqrt(dSq);
          const nx = d > 0.001 ? dx / d : (teamId === 'A' ? -1 : 1);
          const nz = d > 0.001 ? dz / d : 0;
          cx = THREE.MathUtils.clamp(t.x + nx * minDist, -ARENA.HALF_W + 1.2, ARENA.HALF_W - 1.2);
          cz = THREE.MathUtils.clamp(t.z + nz * minDist, -ARENA.HALF_D + 1.2, ARENA.HALF_D - 1.2);
        }
      }
    }
    const cy = getTerrainHeight(cx, cz);

    const isInstanced = SWARM_TYPES.has(type);
    const facing = teamId === 'A' ? Math.PI / 2 : -Math.PI / 2;
    let model = null;

    if (!isInstanced) {
      model = createUnitModel(type, teamId);
      // When field is heavily populated (>300 units), skip shadow-casting on additional infantry to keep FPS silky
      if (this.units.length > 300 && def.corpseMass <= 2.5) {
        model.root.traverse((obj) => {
          if (obj.isMesh) obj.castShadow = false;
        });
      }
      model.root.position.set(cx, cy, cz);
      model.root.rotation.y = facing;
      const popScale = opts.instant ? 1 : 0.01;
      model.root.scale.setScalar(popScale);
      model.root.userData.replayBody = model.parts.body;
      if (model.parts.turret) model.root.userData.replayTurret = model.parts.turret;
      this.unitsGroup.add(model.root);
    }

    const unit = {
      id: this.nextId++,
      type,
      team: teamId,
      def,
      isInstanced,
      x: cx,
      z: cz,
      vx: 0,
      vz: 0,
      facing,
      turretAngle: facing,
      hp: def.hp,
      maxHp: def.hp,
      alive: true,
      model,
      popProgress: opts.instant ? 1 : 0,
      walkPhase: Math.random() * Math.PI * 2,
      attackTimer: Math.random() * 0.35,
      attackAnim: 0,
      throwAnim: 0,
      hitFlash: 0,
      // Soldier burst
      burstLeft: 0,
      burstTimer: 0,
      burstTargetId: null,
      burstTargetIsNest: false,
      burstTargetIsOutpost: false,
      // Outpost garrisoning
      garrisonOutpostId: null,
      garrisonSlot: 0,
      yOffset: 0,
      outpostCooldown: 0,
      // Unicorn charge
      chargeMomentum: 0,
      // Zombie infection
      infectedByTeam: null,
      infectedTimer: 0,
      infectBubbleTimer: 0,
      // Flamethrower burn DoT & volatile fuel tank flag
      burnTimer: 0,
      burnTeam: null,
      burnTickTimer: 0,
      fuelExploded: false,
      // Ant burrowing & foraging
      burrowState: 'emerged',
      homeNestId: null,
      carryingCorpseId: null,
      targetCorpseId: null,
      // Cat cornered fury & timed skittish dart
      corneredFuryTimer: 0,
      catSkittishTimer: 0,
      catSkittishCooldown: 0,
      // Rat rapid breeding & red-eye frenzy
      reproduceTimer: def.reproduceInterval ? (6.5 + Math.random() * 4.5) : 99,
      redEyesActive: false,
      // Roman shield wall
      shieldWallActive: false,
      // Morale / Fleeing
      fleeTimer: 0,
      rallyGrace: 0,
      moraleCheckTimer: 0.3 + Math.random() * 0.4,
      // T-Rex / Ape alternating attacks & target scan throttling
      attackCount: 0,
      stepTimer: Math.random() * 0.4,
      targetId: null,
      targetIsNest: false,
      targetIsOutpost: false,
      retargetTimer: Math.random() * 0.2,
      // Ranged evasion & smoothed ground velocity tracking
      evadeTimer: 0,
      evadeTilt: 0,
      evadeDustCd: 0,
      underRangedFireTimer: 0,
      rangedThreatX: cx,
      rangedThreatZ: cz,
      moveVx: 0,
      moveVz: 0,
      // Universal anti-stuck progress watchdog + temporary phase-release failsafe
      stuckTimer: 0,
      stuckAnchorX: cx,
      stuckAnchorZ: cz,
      unstuckTimer: 0,
      stuckPhaseCount: 0,
      phaseReleaseTimer: 0,
      // AI Murderbot short jetpack flight
      jetpackTimer: 0,
      jetpackCooldown: type === 'terminator' ? (1.4 + Math.random() * 1.8) : 99,
      jetpackFlightY: 0,
      // Elephant 2s stampede charge (10s real / 4.0s sim recharge) & tusk head-swings
      elephantChargeTimer: 0,
      elephantChargeCooldown: type === 'elephant' ? (0.8 + Math.random() * 0.6) : 99,
      elephantChargeDirX: teamId === 'A' ? 1 : -1,
      elephantChargeDirZ: 0,
      elephantChargeHitIds: type === 'elephant' ? new Set() : null,
      elephantSwingSide: 1,
      // Airborne launch physics (when hurled into the sky by an Elephant stampede!)
      airY: 0,
      airVy: 0,
    };

    this.units.push(unit);
    return unit;
  }

  removeUnitById(id) {
    const idx = this.units.findIndex((u) => u.id === id);
    if (idx === -1) return false;
    if (this.units[idx].model) this.unitsGroup.remove(this.units[idx].model.root);
    this.units.splice(idx, 1);
    return true;
  }

  eraseNear(teamId, x, z, radius) {
    let removed = 0;
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (teamId !== null && u.team !== teamId) continue;
      const dx = u.x - x;
      const dz = u.z - z;
      if (dx * dx + dz * dz <= radius * radius) {
        if (u.model) this.unitsGroup.remove(u.model.root);
        this.units.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }

  snapshotRoster() {
    this.savedRoster = this.units.map((u) => ({
      type: u.type,
      team: u.team,
      x: u.x,
      z: u.z,
    }));
    this.savedTerrain = this.terrain.map((t) => ({
      type: t.type,
      x: t.x,
      z: t.z,
      rotationY: t.rotationY,
    }));
  }

  restoreSavedRoster() {
    this.clearAll();
    for (const t of this.savedTerrain) {
      this.spawnTerrain(t.type, t.x, t.z, t.rotationY);
    }
    for (const item of this.savedRoster) {
      this.spawnUnit(item.type, item.team, item.x, item.z, { instant: true });
    }
  }

  getTeamCounts() {
    let countA = 0, countB = 0, powerA = 0, powerB = 0;
    for (const u of this.units) {
      if (!u.alive) continue;
      if (u.team === 'A') {
        countA++;
        powerA += u.def.power;
      } else {
        countB++;
        powerB += u.def.power;
      }
    }
    // Include hidden ants stockpiling inside active Ant Hills so the player sees the ambush force building up!
    for (const n of this.nests) {
      if (!n.alive || !n.stockpile) continue;
      if (n.team === 'A') {
        countA += n.stockpile;
        powerA += n.stockpile;
      } else {
        countB += n.stockpile;
        powerB += n.stockpile;
      }
    }
    return { countA, countB, powerA, powerB };
  }

  startBattle() {
    this.snapshotRoster();
    this.resetStats();
    this.nav.markTerrainDirty();
    this.running = true;

    for (const teamId of ['A', 'B']) {
      const ants = this.units.filter((u) => u.team === teamId && u.type === 'ant');
      if (ants.length === 0) continue;
      this.startAntBurrowingForTeam(teamId, ants);
    }

    this.onFeedEvent('⚔️ Battle begins across the Open Plains!', 'neutral');
  }

  startAntBurrowingForTeam(teamId, ants) {
    const clusters = [];
    if (ants.length >= 24) {
      const top = ants.filter((a) => a.z < 0);
      const bot = ants.filter((a) => a.z >= 0);
      if (top.length >= 6 && bot.length >= 6) clusters.push(top, bot);
      else clusters.push(ants);
    } else {
      clusters.push(ants);
    }

    for (const group of clusters) {
      let sx = 0, sz = 0;
      for (const a of group) {
        sx += a.x;
        sz += a.z;
      }
      const nx = THREE.MathUtils.clamp(sx / group.length, -ARENA.HALF_W + 3.2, ARENA.HALF_W - 3.2);
      const nz = THREE.MathUtils.clamp(sz / group.length, -ARENA.HALF_D + 3.2, ARENA.HALF_D - 3.2);
      const ny = getTerrainHeight(nx, nz);

      const model = createAntNestModel(teamId);
      model.root.position.set(nx, ny, nz);
      model.root.scale.setScalar(0.08);
      this.nestsGroup.add(model.root);

      // Proportional Colony Strength: few ants build a modest nest that grows over time;
      // a large ant army builds a fortified, rapid-spawning mega-colony!
      const startSize = Math.max(1, group.length);
      const targetScale = THREE.MathUtils.clamp(0.74 + (startSize / 38) * 0.68, 0.76, 1.48);
      const startHp = Math.min(540, Math.round(95 + startSize * 8.5));

      const nest = {
        id: this.nextId++,
        team: teamId,
        x: nx,
        z: nz,
        radius: ANT_HILL_RADIUS * Math.max(0.85, targetScale * 0.92),
        hp: startHp,
        maxHp: startHp,
        colonySize: startSize,
        visualScale: targetScale,
        breedTimer: Math.max(1.2, 2.8 - startSize * 0.03),
        boostTimer: 0,
        boostMult: 1.0,
        expansionCooldown: 4.5,
        stockpile: 0,
        ambushMode: false,
        ambushTimer: 0,
        ambushCooldown: 2.5,
        alive: true,
        state: 'building',
        buildTimer: 0,
        dirtTimer: 0,
        biomass: 0,
        pulse: 0.4,
        hitFlash: 0,
        emergencySpawns: 3,
        model,
      };
      this.nests.push(nest);

      for (const ant of group) {
        ant.burrowState = 'to_nest';
        ant.homeNestId = nest.id;
      }

      this.effects.spawnDirtPuff(nx, nz, TEAMS[teamId].colorInt, 10);
    }

    this.onFeedEvent(
      `🐜 ${TEAMS[teamId].label} Ants are burrowing ${clusters.length > 1 ? '2 Ant Hills' : 'an Ant Hill'}!`,
      teamId
    );
  }

  recordDrama(x, z, label, priority = 1, unitId = null) {
    const now = this.elapsed;
    const ev = { x, z, label, priority, unitId, time: now };
    if (!this.lastDramaEvent || priority >= this.lastDramaEvent.priority || now - this.lastDramaEvent.time > 2.2) {
      this.lastDramaEvent = ev;
    }
    if (priority >= 3.2 && this.onSpectacularEvent) {
      this.onSpectacularEvent(ev);
    }
  }

  update(dt) {
    for (const u of this.units) {
      if (u.burrowState === 'digging') continue;
      if (u.popProgress < 1) {
        u.popProgress = Math.min(1, u.popProgress + dt * 5.2);
        if (u.model) {
          const t = u.popProgress;
          const s = t < 0.7 ? (t / 0.7) * 1.14 : 1.14 - ((t - 0.7) / 0.3) * 0.14;
          u.model.root.scale.setScalar(Math.max(0.01, s));
        }
      }
    }

    this.effects.update(dt);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.8);

    if (!this.running) {
      this.swarmRenderer.sync(this.units, this.corpses, this.elapsed, false, null);
      return;
    }

    this.elapsed += dt;
    this.timeSinceLastDamage += dt;

    this.updateRetiredMeshes(dt);
    this.updateNests(dt);
    this.updateCorpses(dt);

    // Prune dead units once per frame so this.units only holds living units (keeps cap & loops tight!)
    for (let i = this.units.length - 1; i >= 0; i--) {
      if (!this.units[i].alive) this.units.splice(i, 1);
    }

    const teamA = [];
    const teamB = [];
    const surfaceA = [];
    const surfaceB = [];
    const ratCounts = { A: 0, B: 0 };

    for (const u of this.units) {
      if (!u.alive) continue;
      if (u.type === 'rat') ratCounts[u.team]++;
      if (u.team === 'A') {
        teamA.push(u);
        if (u.burrowState !== 'digging') surfaceA.push(u);
      } else {
        teamB.push(u);
        if (u.burrowState !== 'digging') surfaceB.push(u);
      }
    }

    const nestsA = this.nests.filter((n) => n.alive && n.team === 'A');
    const nestsB = this.nests.filter((n) => n.alive && n.team === 'B');

    if (teamA.length === 0 && nestsA.length > 0 && !this.onlyHillNotified.A) {
      this.onlyHillNotified.A = true;
      this.onFeedEvent('🏰 Only Blue Ant Hill remains — destroy it to win!', 'B');
    }
    if (teamB.length === 0 && nestsB.length > 0 && !this.onlyHillNotified.B) {
      this.onlyHillNotified.B = true;
      this.onFeedEvent('🏰 Only Red Ant Hill remains — destroy it to win!', 'A');
    }

    const resurrectingA = this.corpses.some((c) => c.resurrectingForTeam === 'A');
    const resurrectingB = this.corpses.some((c) => c.resurrectingForTeam === 'B');
    const aliveA = teamA.length > 0 || nestsA.length > 0 || resurrectingA;
    const aliveB = teamB.length > 0 || nestsB.length > 0 || resurrectingB;

    if (!this.finished && (!aliveA || !aliveB)) {
      this.finished = true;
      this.winner = aliveA ? 'A' : aliveB ? 'B' : 'DRAW';
      this.victorySparkleTimer = 0.6;
      if (this.winner === 'DRAW') {
        this.onFeedEvent('🤝 Mutual wipeout! The plains fall silent.', 'neutral');
      } else {
        this.onFeedEvent(`🏆 ${TEAMS[this.winner].label} claims the Plains!`, this.winner);
        this.effects.sound.playVictoryFanfare();
        // Burst celebratory confetti over up to 8 surviving champions!
        const winners = this.units.filter((u) => u.alive && u.team === this.winner && u.burrowState !== 'digging');
        const step = Math.max(1, Math.floor(winners.length / 8));
        for (let i = 0; i < winners.length; i += step) {
          const w = winners[i];
          w.fleeTimer = 0;
          if (w.model?.parts.panicBadge) w.model.parts.panicBadge.visible = false;
          this.effects.spawnVictoryConfetti(w.x, w.z, TEAMS[this.winner].colorInt, 9);
        }
      }
    }

    // Periodic celebratory confetti sparkles over surviving winners
    if (this.finished && this.winner && this.winner !== 'DRAW') {
      this.victorySparkleTimer -= dt;
      if (this.victorySparkleTimer <= 0) {
        this.victorySparkleTimer = 0.75;
        const winners = this.units.filter((u) => u.alive && u.team === this.winner && u.burrowState !== 'digging');
        if (winners.length > 0) {
          const champ = winners[Math.floor(Math.random() * winners.length)];
          this.effects.spawnVictoryConfetti(champ.x, champ.z, TEAMS[this.winner].colorInt, 5);
        }
      }
    }

    const foragingCounts = { A: 0, B: 0 };
    const antTotals = { A: 0, B: 0 };
    for (const u of this.units) {
      if (!u.alive || u.type !== 'ant' || u.burrowState !== 'emerged') continue;
      antTotals[u.team]++;
      if (u.carryingCorpseId || u.targetCorpseId) foragingCounts[u.team]++;
    }

    // Build O(N) spatial grid once per frame for fast separation & nearby queries
    const allSurfaced = surfaceA.concat(surfaceB);
    this.rebuildSpatialGrid(allSurfaced);

    // Update burning trees, Fort capture zones & Outpost garrisons/HP bars
    this.updateTerrain(dt);

    const outpostsA = this.terrain.filter((t) => t.alive && t.type === 'outpost' && t.owner === 'A' && t.occupants.length > 0);
    const outpostsB = this.terrain.filter((t) => t.alive && t.type === 'outpost' && t.owner === 'B' && t.occupants.length > 0);

    // Smart Outpost Garrison & Sally-Out Controller: prevents Outpost-only stalemates & dispatches attack waves!
    this.updateOutpostTactics(surfaceA, surfaceB, nestsA, nestsB, outpostsA, outpostsB, dt);

    // Refresh terrain-aware flow fields (include enemy-occupied Outposts as attackable goals!)
    this.nav.update(dt, this.terrain, surfaceA, surfaceB, nestsA.concat(outpostsA), nestsB.concat(outpostsB));

    // Snapshot active enemy projectiles in flight so all grounded units can actively dodge them!
    this.incomingForA.length = 0;
    this.incomingForB.length = 0;
    const activeProj = this.effects.projectiles;
    for (let i = 0; i < activeProj.length; i++) {
      const pr = activeProj[i];
      if (!pr.team) continue;
      const timeLeft = Math.max(0.01, pr.duration - pr.t);
      if (timeLeft > 1.1) continue;
      const entry = {
        tx: pr.tx,
        tz: pr.tz,
        dirX: pr.dirX,
        dirZ: pr.dirZ,
        dangerRadius: pr.dangerRadius,
        timeLeft,
        isAoE: pr.isAoE,
      };
      if (pr.team === 'B') this.incomingForA.push(entry);
      else if (pr.team === 'A') this.incomingForB.push(entry);
    }

    this.hotspots = [];
    for (const u of this.units) {
      if (!u.alive) continue;
      u.prevX = u.x;
      u.prevZ = u.z;
      const allies = u.team === 'A' ? surfaceA : surfaceB;
      const enemyUnits = u.team === 'A' ? surfaceB : surfaceA;
      const enemyNests = u.team === 'A' ? nestsB : nestsA;
      const enemyOutposts = u.team === 'A' ? outpostsB : outpostsA;
      this.updateUnit(u, allies, enemyUnits, enemyNests, enemyOutposts, dt, foragingCounts, antTotals, ratCounts);
    }

    this.applySeparation(allSurfaced, dt);
    this.applyTerrainObstacles(allSurfaced, dt);

    for (const u of this.units) {
      if (!u.alive || u.burrowState === 'digging') continue;
      if (!u.garrisonOutpostId) {
        const prevX = u.prevX !== undefined ? u.prevX : u.x;
        const prevZ = u.prevZ !== undefined ? u.prevZ : u.z;
        u.x = THREE.MathUtils.clamp(u.x + u.vx * dt, -ARENA.HALF_W + 1.1, ARENA.HALF_W - 1.1);
        u.z = THREE.MathUtils.clamp(u.z + u.vz * dt, -ARENA.HALF_D + 1.1, ARENA.HALF_D - 1.1);

        // Parabolic airborne launch arc (units hurled skyward by Elephant stampede charges!)
        if (u.airY > 0 || u.airVy > 0) {
          u.airVy -= 24.0 * dt;
          u.airY += u.airVy * dt;
          if (u.airY <= 0) {
            u.airY = 0;
            u.airVy = 0;
            this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.15, u.z, 0xd9c293, 3);
          }
          if (u.isInstanced) u.yOffset = u.airY;
        } else if (u.isInstanced && u.yOffset > 0) {
          u.yOffset = 0;
        }

        // Hard post-velocity boundary for impassable Lakes AND solid Stone Walls
        // (skipped while Murderbot is jetpack-flying over them or during temporary stuck failsafe release!)
        const isFlying = u.jetpackFlightY > 0.75;
        const isPhaseReleased = u.phaseReleaseTimer > 0;
        if (!isFlying && (this.nav.hasLakes || (this.nav.hasWalls && !isPhaseReleased))) {
          const checkSolid = (list, extraPad) => {
            for (let si = 0; si < list.length; si++) {
              const obs = list[si];
              if (!obs.alive) continue;
              const minD = obs.radius + u.def.radius + extraPad;
              const odx = u.x - obs.x;
              const odz = u.z - obs.z;
              const dSq = odx * odx + odz * odz;
              if (dSq < minD * minD) {
                // Push back toward the side the unit came from so units NEVER pop through to the opposite side!
                const pdx = prevX - obs.x;
                const pdz = prevZ - obs.z;
                const pDist = Math.hypot(pdx, pdz);
                const d = Math.sqrt(dSq);
                const lnx = pDist > 0.01 ? pdx / pDist : d > 0.001 ? odx / d : (u.team === 'A' ? -1 : 1);
                const lnz = pDist > 0.01 ? pdz / pDist : d > 0.001 ? odz / d : 0;
                u.x = THREE.MathUtils.clamp(obs.x + lnx * minD, -ARENA.HALF_W + 1.1, ARENA.HALF_W - 1.1);
                u.z = THREE.MathUtils.clamp(obs.z + lnz * minD, -ARENA.HALF_D + 1.1, ARENA.HALF_D - 1.1);
                const vn = u.vx * lnx + u.vz * lnz;
                if (vn < 0) {
                  u.vx -= lnx * vn;
                  u.vz -= lnz * vn;
                }
              }
            }
          };
          if (this.nav.hasLakes) checkSolid(this.nav.lakes, 0.08);
          if (this.nav.hasWalls && !isPhaseReleased) checkSolid(this.nav.walls, 0.04);
        }
        // Track actual ground velocity for hitscan evasion & realistic projectile leading
        const invDt = 1 / Math.max(0.004, dt);
        const rawVx = THREE.MathUtils.clamp((u.x - prevX) * invDt, -16, 16);
        const rawVz = THREE.MathUtils.clamp((u.z - prevZ) * invDt, -16, 16);
        const vBlend = Math.min(1, dt * 10);
        u.moveVx = THREE.MathUtils.lerp(u.moveVx || 0, rawVx, vBlend);
        u.moveVz = THREE.MathUtils.lerp(u.moveVz || 0, rawVz, vBlend);
      } else {
        u.moveVx = 0;
        u.moveVz = 0;
      }
      const damp = Math.exp(-7.5 * dt);
      u.vx *= damp;
      u.vz *= damp;

      if (!u.isInstanced) this.animateUnitModel(u, dt);
    }

    // Batch-sync ALL instanced swarm units (Ants, Rats, Zombies, Soldiers) in ~12 GPU draw calls!
    this.swarmRenderer.sync(this.units, this.corpses, this.elapsed, this.finished, this.winner);
  }

  canUseOutpost(u) {
    // Any ranged unit EXCEPT Tanks & Cyclopses can climb into an Outpost for 2x attack range!
    return (
      u.type === 'elf_archer' ||
      u.type === 'mage' ||
      u.type === 'soldier' ||
      u.type === 'roman_spearman' ||
      u.type === 'flamethrower' ||
      u.type === 'terminator'
    );
  }

  getOutpostSlotOffset(slot) {
    const slots = [
      [-1.05, -1.02],
      [0.0, -1.08],
      [1.05, -1.02],
      [1.08, 0.0],
      [1.05, 1.02],
      [0.0, 1.08],
      [-1.05, 1.02],
      [-1.08, 0.0],
      [-0.42, -0.35],
      [0.42, 0.35],
    ];
    return slots[slot % slots.length];
  }

  tryBoardOutpost(u, outpost) {
    if (!outpost || !outpost.alive || outpost.type !== 'outpost') return false;
    if (outpost.owner && outpost.owner !== u.team) return false;
    const maxCap = outpost.def.maxOccupants || 10;
    if (outpost.occupants.length >= maxCap) return false;

    // Pick first unused deck slot 0..9
    const usedSlots = new Set();
    for (const occId of outpost.occupants) {
      const member = this.units.find((item) => item.id === occId && item.alive);
      if (member) usedSlots.add(member.garrisonSlot);
    }
    let freeSlot = 0;
    while (usedSlots.has(freeSlot) && freeSlot < maxCap) freeSlot++;

    outpost.owner = u.team;
    outpost.occupants.push(u.id);
    u.garrisonOutpostId = outpost.id;
    u.garrisonSlot = freeSlot;
    u.yOffset = outpost.def.deckHeight || 3.1;
    u.vx = 0;
    u.vz = 0;

    const off = this.getOutpostSlotOffset(freeSlot);
    u.x = outpost.x + off[0];
    u.z = outpost.z + off[1];

    if (outpost.model?.flagMat) {
      outpost.model.flagMat.color.setHex(TEAMS[u.team].colorInt);
    }
    if (outpost.occupants.length === 1) {
      this.effects.spawnRingPulse(outpost.x, outpost.z, TEAMS[u.team].colorInt, 3.0);
    }
    return true;
  }

  ejectUnitFromOutpost(u, outpost, aimX, aimZ, cooldown = 18.0) {
    if (!u || !outpost) return;
    const idx = outpost.occupants.indexOf(u.id);
    if (idx !== -1) outpost.occupants.splice(idx, 1);
    u.garrisonOutpostId = null;
    u.yOffset = 0;
    u.outpostCooldown = cooldown;

    // Place unit cleanly on dry ground on the enemy-facing side of the Outpost base
    const dx = aimX - outpost.x;
    const dz = aimZ - outpost.z;
    const baseAng = Math.hypot(dx, dz) > 0.1 ? Math.atan2(dz, dx) : (u.team === 'A' ? 0 : Math.PI);
    const spreadAng = baseAng + (Math.random() - 0.5) * 1.1;
    const dist = outpost.radius + u.def.radius + 0.85;
    const rawX = THREE.MathUtils.clamp(outpost.x + Math.cos(spreadAng) * dist, -ARENA.HALF_W + 1.4, ARENA.HALF_W - 1.4);
    const rawZ = THREE.MathUtils.clamp(outpost.z + Math.sin(spreadAng) * dist, -ARENA.HALF_D + 1.4, ARENA.HALF_D - 1.4);
    const safe = this.pushPointOutOfSolidTerrain(rawX, rawZ, u.def.radius);
    u.x = safe.x;
    u.z = safe.z;
    u.prevX = safe.x;
    u.prevZ = safe.z;
    u.vx = Math.cos(spreadAng) * 2.2;
    u.vz = Math.sin(spreadAng) * 2.2;
    this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.4, u.z, 0xd9c293, 4);

    if (outpost.occupants.length === 0) {
      outpost.owner = null;
      outpost.threatRange = 0;
      if (outpost.model?.flagMat) outpost.model.flagMat.color.setHex(0xefe6d0);
    }
  }

  /**
   * Decides how many ranged units stay on 2x Outpost overwatch vs sally out to attack.
   * Guarantees zero Outpost-vs-Outpost stalemates: if a team has no ground attackers left while
   * enemies remain (especially when both teams are sitting inside Outposts), a strike squad exits
   * to attack — and if that wave falls, more Outpost defenders exit until battle concludes!
   */
  updateOutpostTactics(surfaceA, surfaceB, nestsA, nestsB, outpostsA, outpostsB, dt) {
    if (this.finished || this.nav.outposts.length === 0) return;

    this.outpostTacticsTimer -= dt;
    if (this.outpostTacticsTimer > 0) return;
    const step = 0.45;
    this.outpostTacticsTimer = step;

    const evaluateTeam = (teamId, allies, enemies, enemyNests, enemyOutposts) => {
      const garrisoned = [];
      let groundCount = 0;
      for (let i = 0; i < allies.length; i++) {
        if (allies[i].garrisonOutpostId) garrisoned.push(allies[i]);
        else groundCount++;
      }
      if (garrisoned.length === 0) {
        this.outpostStalemateTimer[teamId] = 0;
        return;
      }

      let enemyGroundCount = 0;
      const enemyTargets = [];
      for (let i = 0; i < enemies.length; i++) {
        if (!enemies[i].garrisonOutpostId) {
          enemyGroundCount++;
          enemyTargets.push(enemies[i]);
        }
      }
      for (let i = 0; i < enemyOutposts.length; i++) enemyTargets.push(enemyOutposts[i]);
      for (let i = 0; i < enemyNests.length; i++) enemyTargets.push(enemyNests[i]);
      if (enemyTargets.length === 0) return;

      // Stalemate-proof Outpost sally-out:
      // 1) If we have NO ground attackers left -> sally out!
      // 2) If ZERO damage has occurred anywhere for >= 2.6s sim (~6.5s real) -> break any deadlock immediately!
      // 3) If only enemy Outpost defenders remain, our tower can't shoot them, and we have < 3 ground troops -> send reinforcements!
      const globalStalemate = this.timeSinceLastDamage >= 2.6;
      const understaffedAssault = enemyGroundCount === 0 && groundCount < 3;
      if (groundCount > 0 && !globalStalemate && !understaffedAssault) {
        this.outpostStalemateTimer[teamId] = 0;
        return;
      }

      // Check how many garrisoned units can currently shoot at least one enemy target from their Outpost
      let canShootCount = 0;
      const unitCanShoot = new Map();
      for (let i = 0; i < garrisoned.length; i++) {
        const u = garrisoned[i];
        const maxR = u.def.attackRange * 2.0 + 1.8;
        let canHit = false;
        for (let j = 0; j < enemyTargets.length; j++) {
          if (Math.hypot(enemyTargets[j].x - u.x, enemyTargets[j].z - u.z) <= maxR) {
            canHit = true;
            break;
          }
        }
        unitCanShoot.set(u.id, canHit);
        if (canHit) canShootCount++;
      }

      const bothOnlyInOutposts = enemyGroundCount === 0;
      if (canShootCount > 0 && !bothOnlyInOutposts && !globalStalemate) {
        // Enemy ground troops are still marching into our 2x sniper fire — hold the tower!
        this.outpostStalemateTimer[teamId] = 0;
        return;
      }

      if (understaffedAssault && canShootCount > 0 && !globalStalemate) {
        // Our tower CAN shoot the enemy Outpost directly, so keep firing from the tower!
        this.outpostStalemateTimer[teamId] = 0;
        return;
      }

      this.outpostStalemateTimer[teamId] += step;
      const triggerDelay = globalStalemate ? 0.45 : canShootCount === 0 ? 0.8 : 1.8;
      if (this.outpostStalemateTimer[teamId] < triggerDelay) return;
      this.outpostStalemateTimer[teamId] = 0;
      if (globalStalemate) this.timeSinceLastDamage = 0.8;

      // Decide how many to send out vs keep on overwatch:
      // - If only 1 unit left in Outposts -> MUST exit and attack!
      // - If nobody can shoot -> send ~55% (at least 1), keeping a reserve squad if >= 2
      // - If snipers CAN provide covering fire -> send ~50% (shortest-range first!) to storm enemy Outpost
      let toSend = 1;
      if (garrisoned.length > 1) {
        toSend = canShootCount === 0
          ? Math.max(1, Math.ceil(garrisoned.length * 0.55))
          : Math.max(1, Math.floor(garrisoned.length * 0.5));
      }

      // Sort shortest-range & unable-to-shoot units FIRST so longest-range snipers stay on the deck!
      garrisoned.sort((a, b) => {
        const hitA = unitCanShoot.get(a.id) ? 1 : 0;
        const hitB = unitCanShoot.get(b.id) ? 1 : 0;
        if (hitA !== hitB) return hitA - hitB;
        return a.def.attackRange - b.def.attackRange;
      });

      // Compute enemy centroid so sallying units step out on the enemy-facing side
      let ex = 0, ez = 0;
      for (let i = 0; i < enemyTargets.length; i++) {
        ex += enemyTargets[i].x;
        ez += enemyTargets[i].z;
      }
      ex /= enemyTargets.length;
      ez /= enemyTargets.length;

      for (let i = 0; i < toSend && i < garrisoned.length; i++) {
        const u = garrisoned[i];
        const op = this.terrain.find((t) => t.id === u.garrisonOutpostId && t.alive && t.type === 'outpost');
        if (op) {
          this.ejectUnitFromOutpost(u, op, ex, ez, 20.0);
        }
      }
    };

    evaluateTeam('A', surfaceA, surfaceB, nestsB, outpostsB);
    evaluateTeam('B', surfaceB, surfaceA, nestsA, outpostsA);
  }

  isInFriendlyFort(u) {
    if (!this.nav.forts || this.nav.forts.length === 0) return false;
    for (let i = 0; i < this.nav.forts.length; i++) {
      const f = this.nav.forts[i];
      if (!f.alive || f.owner !== u.team) continue;
      const r = f.def.auraRadius || 7.2;
      const dx = u.x - f.x;
      const dz = u.z - f.z;
      if (dx * dx + dz * dz <= r * r) return true;
    }
    return false;
  }

  destroyOutpost(outpost) {
    if (!outpost.alive) return;
    outpost.alive = false;
    this.retireMeshForReplay(this.terrainGroup, outpost.model.root);
    this.effects.spawnExplosion(outpost.x, outpost.z, 3.2, true);
    this.cameraShake = Math.min(1, this.cameraShake + 0.45);
    const idx = this.terrain.indexOf(outpost);
    if (idx !== -1) this.terrain.splice(idx, 1);
    this.nav.markTerrainDirty();

    // Eject all garrisoned units onto the ground with small fall damage and let them keep fighting!
    let ejected = 0;
    for (const u of this.units) {
      if (!u.alive || u.garrisonOutpostId !== outpost.id) continue;
      u.garrisonOutpostId = null;
      u.yOffset = 0;
      const ang = (ejected / Math.max(1, outpost.occupants.length)) * Math.PI * 2 + 0.3;
      const r = 1.45 + (ejected % 2) * 0.65;
      u.x = THREE.MathUtils.clamp(outpost.x + Math.cos(ang) * r, -ARENA.HALF_W + 1.2, ARENA.HALF_W - 1.2);
      u.z = THREE.MathUtils.clamp(outpost.z + Math.sin(ang) * r, -ARENA.HALF_D + 1.2, ARENA.HALF_D - 1.2);
      u.vx = Math.cos(ang) * 4.2;
      u.vz = Math.sin(ang) * 4.2;
      u.hitFlash = 1.0;

      // Small fall damage (~14% maxHP, capped so healthy troops survive to fight on!)
      const fallDmg = Math.min(Math.max(1, u.hp - 4), Math.max(6, Math.round(u.maxHp * 0.14)));
      if (fallDmg > 0 && u.hp > 1) {
        u.hp = Math.max(1, u.hp - fallDmg);
      }
      this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.45, u.z, 0xd9c293, 5);
      ejected++;
    }
    outpost.occupants.length = 0;
    this.recordDrama(outpost.x, outpost.z, 'Outpost Collapsed!', 4.0);
  }

  updateTerrain(dt) {
    for (let i = this.terrain.length - 1; i >= 0; i--) {
      const t = this.terrain[i];
      if (!t.alive) continue;

      // --- FORT: Capturable Bastion granting 35% Defense Buff to controlling team ---
      if (t.type === 'fort') {
        if (t.model.flag) {
          t.model.flag.rotation.y = Math.sin(this.elapsed * 4.6 + t.id) * 0.24;
        }
        const auraR = t.def.auraRadius || 7.2;
        let weightA = 0;
        let weightB = 0;
        this.forEachNearby(t.x, t.z, auraR, (u) => {
          if (u.fleeTimer > 0) return;
          const w = Math.min(4.0, 0.7 + u.def.power * 0.14);
          if (u.team === 'A') weightA += w;
          else weightB += w;
        });

        if (weightA > weightB + 0.1) {
          const speed = Math.min(1.25, 0.55 + (weightA - weightB) * 0.1);
          t.captureProgress = Math.max(-1, t.captureProgress - speed * dt);
          if (t.captureProgress <= -0.55 && t.owner !== 'A') {
            t.owner = 'A';
            if (t.model.flagMat) t.model.flagMat.color.setHex(TEAMS.A.colorInt);
            if (t.model.auraMat) {
              t.model.auraMat.color.setHex(TEAMS.A.colorInt);
              t.model.auraMat.opacity = 0.5;
            }
            this.effects.spawnRingPulse(t.x, t.z, TEAMS.A.colorInt, auraR * 0.92);
            this.recordDrama(t.x, t.z, 'Blue Team Captured a Fort!', 2.7);
          }
        } else if (weightB > weightA + 0.1) {
          const speed = Math.min(1.25, 0.55 + (weightB - weightA) * 0.1);
          t.captureProgress = Math.min(1, t.captureProgress + speed * dt);
          if (t.captureProgress >= 0.55 && t.owner !== 'B') {
            t.owner = 'B';
            if (t.model.flagMat) t.model.flagMat.color.setHex(TEAMS.B.colorInt);
            if (t.model.auraMat) {
              t.model.auraMat.color.setHex(TEAMS.B.colorInt);
              t.model.auraMat.opacity = 0.5;
            }
            this.effects.spawnRingPulse(t.x, t.z, TEAMS.B.colorInt, auraR * 0.92);
            this.recordDrama(t.x, t.z, 'Red Team Captured a Fort!', 2.7);
          }
        }
        continue;
      }

      // --- OUTPOST: Watchtower for up to 10 same-team ranged units (2x range!) ---
      if (t.type === 'outpost') {
        if (t.model.flag) {
          t.model.flag.rotation.y = Math.sin(this.elapsed * 5.2 + t.id) * 0.25;
        }
        // Prune dead or exited occupants & compute live 2x threat range for enemy tactical evasion!
        let maxThreatRange = 0;
        const rangeMult = t.def.rangeMult || 2.0;
        for (let k = t.occupants.length - 1; k >= 0; k--) {
          const occ = this.units.find((u) => u.id === t.occupants[k] && u.alive && u.garrisonOutpostId === t.id);
          if (!occ) {
            t.occupants.splice(k, 1);
          } else {
            const r = occ.def.attackRange * rangeMult;
            if (r > maxThreatRange) maxThreatRange = r;
          }
        }
        t.threatRange = maxThreatRange;
        if (t.occupants.length === 0 && t.owner !== null) {
          t.owner = null;
          if (t.model.flagMat) t.model.flagMat.color.setHex(0xefe6d0);
        }
        if (t.hp < t.maxHp && t.model.hpBarGroup) {
          t.model.hpBarGroup.visible = true;
          const pct = Math.max(0.02, t.hp / t.maxHp);
          t.model.hpBarFill.scale.x = 2.28 * pct;
          t.model.hpBarFill.position.x = -(1 - pct) * 1.14;
        }
        continue;
      }

      if (t.type === 'tree' && t.burning) {
        t.burnTimer += dt;
        t.hp -= 12 * dt;
        if (t.model.fireAura) {
          t.model.fireAura.visible = true;
          const f = 0.85 + Math.sin(this.elapsed * 22 + t.id) * 0.22;
          t.model.fireAura.scale.set(f, 0.9 + Math.cos(this.elapsed * 27 + t.id) * 0.25, f);
          t.model.fireAura.rotation.y += dt * 5.0;
        }
        if (Math.random() < dt * 4.5) {
          this.effects.spawnParticle(
            t.x + (Math.random() - 0.5) * 1.2,
            getTerrainHeight(t.x, t.z) + 2.4,
            t.z + (Math.random() - 0.5) * 1.2,
            (Math.random() - 0.5) * 0.9,
            2.4,
            (Math.random() - 0.5) * 0.9,
            Math.random() > 0.4 ? 0xff9224 : 0x454240,
            0.16,
            0.65,
            -2.0,
            false
          );
        }
        // Spread fire to neighboring trees in dense forests!
        if (t.burnTimer > 1.8) {
          t.burnTimer = 0;
          for (const other of this.terrain) {
            if (other.alive && other.type === 'tree' && !other.burning && Math.hypot(other.x - t.x, other.z - t.z) <= 3.8) {
              other.burning = true;
            }
          }
        }
        if (t.hp <= 0) {
          t.alive = false;
          this.terrainGroup.remove(t.model.root);
          this.effects.spawnHitPuff(t.x, getTerrainHeight(t.x, t.z) + 1.0, t.z, 0x5c4a3c, 10);
          this.terrain.splice(i, 1);
          this.nav.markTerrainDirty();
        }
      }
    }
  }

  damageTerrain(feat, amount, isFire = false) {
    if (!feat.alive) return;
    if (feat.type === 'tree' && isFire) {
      feat.burning = true;
    }
    if (feat.type !== 'wall' && feat.type !== 'tree' && feat.type !== 'outpost') return;
    this.timeSinceLastDamage = 0;
    feat.hp -= amount;
    if (Math.random() < 0.65) {
      const col = feat.type === 'wall' ? 0x9ea5b0 : feat.type === 'outpost' ? 0xba824f : 0x6cb84e;
      this.effects.spawnHitPuff(feat.x, getTerrainHeight(feat.x, feat.z) + (feat.type === 'outpost' ? 2.0 : 1.0), feat.z, col, 4);
    }
    if (feat.hp <= 0) {
      if (feat.type === 'outpost') {
        this.destroyOutpost(feat);
        return;
      }
      feat.alive = false;
      this.retireMeshForReplay(this.terrainGroup, feat.model.root);
      this.effects.spawnExplosion(feat.x, feat.z, 2.2, feat.type === 'wall');
      const idx = this.terrain.indexOf(feat);
      if (idx !== -1) this.terrain.splice(idx, 1);
      this.nav.markTerrainDirty();
    }
  }

  isSmallUnit(u) {
    return u.type === 'ant' || u.type === 'rat' || u.type === 'bush_baby' || u.type === 'cat';
  }

  /**
   * Computes terrain speed modifier (Mud = sticky bog slow + breaks Unicorn charge;
   * Large units brushing past sparse Trees slow down slightly while small units pass effortlessly).
   */
  getTerrainMoveMultiplier(u, dt) {
    if (this.terrain.length === 0 || u.jetpackFlightY > 0.6) return 1.0;
    let inMud = false;
    let inTreeBrush = false;
    const isSmall = this.isSmallUnit(u);

    for (let i = 0; i < this.terrain.length; i++) {
      const t = this.terrain[i];
      if (!t.alive) continue;
      if (t.type === 'mud') {
        const dx = u.x - t.x;
        const dz = u.z - t.z;
        if (dx * dx + dz * dz <= t.radius * t.radius) inMud = true;
      } else if (!isSmall && t.type === 'tree') {
        const dx = u.x - t.x;
        const dz = u.z - t.z;
        const brushR = t.radius + u.def.radius * 0.5;
        if (dx * dx + dz * dz <= brushR * brushR) inTreeBrush = true;
      }
    }

    if (inMud) {
      if (u.type === 'unicorn') u.chargeMomentum = 0;
      if (Math.random() < dt * 3.8) {
        this.effects.spawnParticle(
          u.x + (Math.random() - 0.5) * 0.4,
          getTerrainHeight(u.x, u.z) + 0.16,
          u.z + (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 1.2,
          1.4,
          (Math.random() - 0.5) * 1.2,
          0x634023,
          0.09,
          0.35,
          14,
          false
        );
      }
      return u.type === 'tank' ? 0.52 : 0.45;
    }
    if (inTreeBrush) return 0.72;
    return 1.0;
  }

  /**
   * Checks if any solid Stone Wall sits directly along a straight bullet/plasma line of sight.
   */
  findWallBlockingShot(x1, z1, x2, z2) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 0.01) return null;

    let closestWall = null;
    let closestT = 1.0;

    for (let i = 0; i < this.terrain.length; i++) {
      const t = this.terrain[i];
      if (!t.alive || t.type !== 'wall') continue;
      const proj = ((t.x - x1) * dx + (t.z - z1) * dz) / lenSq;
      if (proj <= 0.05 || proj >= 0.95) continue;
      const px = x1 + proj * dx;
      const pz = z1 + proj * dz;
      const distSq = (t.x - px) * (t.x - px) + (t.z - pz) * (t.z - pz);
      if (distSq <= t.radius * t.radius && proj < closestT) {
        closestT = proj;
        closestWall = t;
      }
    }
    return closestWall;
  }

  /**
   * Hard non-penetration boundary for impassable Lakes, Stone Walls, Trees, Forts & Outposts.
   * - Small units (Ants, Rats, Bush Babies, Cats) pass straight through Trees effortlessly!
   * - Larger units collide against Tree trunks (0.62u) so sparse trees are passable while thick clusters block them!
   * - Flying Murderbots (jetpack) & Phase-Released unstuck units temporarily glide cleanly free of pinch traps!
   */
  applyTerrainObstacles(alive, dt) {
    if (this.terrain.length === 0) return;
    for (let tIdx = 0; tIdx < this.terrain.length; tIdx++) {
      const obs = this.terrain[tIdx];
      if (!obs.alive || obs.type === 'mud') continue;
      const isTree = obs.type === 'tree';
      const effObsRadius = isTree ? 0.62 : obs.radius;
      const searchR = effObsRadius + 2.3;
      const isEdgeBlocker = obs.type === 'wall' || obs.type === 'lake';
      const nearNorth = isEdgeBlocker && obs.z <= -ARENA.HALF_D + 2.8;
      const nearSouth = isEdgeBlocker && obs.z >= ARENA.HALF_D - 2.8;
      const nearWest = isEdgeBlocker && obs.x <= -ARENA.HALF_W + 2.8;
      const nearEast = isEdgeBlocker && obs.x >= ARENA.HALF_W - 2.8;

      this.forEachNearby(obs.x, obs.z, searchR, (u) => {
        if (u.garrisonOutpostId) return;
        // Flying Murderbots soar cleanly over terrain obstacles!
        if (u.jetpackFlightY > 0.75) return;
        // Small agile creatures pass right through Trees easily!
        if (isTree && this.isSmallUnit(u)) return;
        // Temporary Stuck Failsafe Release: lets wedged units slip free of Outpost/Wall/Tree/Fort pinches (Lakes remain hard!)
        if (u.phaseReleaseTimer > 0 && obs.type !== 'lake') return;

        const dx = u.x - obs.x;
        const dz = u.z - obs.z;
        const minDist = u.def.radius + effObsRadius + (obs.type === 'lake' ? 0.08 : 0);

        // Hard edge-gap seal: prevent units from squeezing between an edge-touching Wall/Lake and the arena rim!
        if ((nearNorth && u.z < obs.z) || (nearSouth && u.z > obs.z)) {
          if (Math.abs(dx) < minDist) {
            const pushSign = dx >= 0 ? 1 : -1;
            u.x = THREE.MathUtils.clamp(obs.x + pushSign * minDist, -ARENA.HALF_W + 1.2, ARENA.HALF_W - 1.2);
            return;
          }
        }
        if ((nearWest && u.x < obs.x) || (nearEast && u.x > obs.x)) {
          if (Math.abs(dz) < minDist) {
            const pushSign = dz >= 0 ? 1 : -1;
            u.z = THREE.MathUtils.clamp(obs.z + pushSign * minDist, -ARENA.HALF_D + 1.2, ARENA.HALF_D - 1.2);
            return;
          }
        }

        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist && distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minDist - dist;
          u.x += nx * overlap;
          u.z += nz * overlap;
          // Slide tangent along unit's current heading (aligned with flow field) so armies glide cleanly along shorelines & walls
          const fx = Math.sin(u.facing);
          const fz = Math.cos(u.facing);
          const tx = -nz;
          const tz = nx;
          const dot = fx * tx + fz * tz;
          const dirSign = Math.abs(dot) > 0.08 ? Math.sign(dot) : (u.id % 2 === 0 ? 1 : -1);
          const slide = u.def.speed * 0.48 * dt;
          u.x += tx * dirSign * slide;
          u.z += tz * dirSign * slide;
        }
      });
    }
  }

  /**
   * Computes terrain-aware & tactical movement direction (mx, mz) toward target:
   * - Respects impassable Lakes, Stone Walls, Trees & Mud Bogs via per-team flow field
   * - Understands Enemy Outpost 2x sniper kill-zones: skirts outside range, ducks through friendly Forts,
   *   and executes oblique flanking approaches instead of marching blindly down firing lanes
   * - Captures/contests nearby neutral or enemy Forts for the 35% defense buff
   * - Applies unit-role tactics: Roman shield-wall cohesion & Cavalry/Flanker wide sweeps
   */
  computeTacticalAdvance(u, target, targetIsStruct, nx, nz, dist, reachable, outpostThreat = null) {
    let mx = nx;
    let mz = nz;

    // 0. Stuck Failsafe / Unstuck Bypass Mode: ignore Fort/Outpost/weave side-forces and glide cleanly free!
    const isSmall = this.isSmallUnit(u);
    if (u.phaseReleaseTimer > 0) {
      // Phase-released units head directly toward open path around Lakes toward target!
      const flow = this.nav.sampleFlow(u.team, u.x, u.z, true);
      if (flow) return flow;
      return this.nav.getPointSteer(u.x, u.z, target.x, target.z, true);
    }
    if (u.unstuckTimer > 0) {
      const flow = this.nav.sampleFlow(u.team, u.x, u.z, !reachable);
      if (flow) return flow;
      return this.nav.getPointSteer(u.x, u.z, target.x, target.z, isSmall);
    }

    const attackingThisOutpost = outpostThreat && targetIsStruct && target.id === outpostThreat.outpost.id;

    // 1. Strategic Fort Capture: nearby infantry/vanguard push into unclaimed/enemy Forts for the 35% defense aura!
    if (
      this.nav.forts.length > 0 &&
      dist > 5.0 &&
      !attackingThisOutpost &&
      (u.type === 'roman' ||
        u.type === 'roman_spearman' ||
        u.type === 'ape' ||
        u.type === 'elephant' ||
        u.type === 'unicorn' ||
        u.type === 'zombie' ||
        u.type === 'cat' ||
        u.type === 'bush_baby')
    ) {
      // Under enemy Outpost fire, ALL eligible units prioritize grabbing a nearby Fort; otherwise ~65% contest it
      const contestFort =
        outpostThreat || u.id % 3 !== 0
          ? this.nav.findTacticalFort(u.team, u.x, u.z, outpostThreat ? 15.5 : 12.5, 'contest')
          : null;
      if (contestFort) {
        const fDist = Math.hypot(contestFort.x - u.x, contestFort.z - u.z);
        const fortToTarget = Math.hypot(target.x - contestFort.x, target.z - contestFort.z);
        if (fDist > 3.2 && fDist < dist * 0.95 && fortToTarget < dist) {
          const fSteer = this.nav.getPointSteer(u.x, u.z, contestFort.x, contestFort.z);
          return fSteer;
        }
      }
    }

    // 2. Terrain & Outpost/Fort Flow-Field Navigation
    if (this.nav.hasTerrain) {
      const avoidHazards = dist > 3.2;
      // When inside an enemy Outpost's 2x kill-zone, force tactical flow-field/flank routing instead of naive straight-line march!
      const straightClear = !outpostThreat && this.nav.hasClearPath(u.x, u.z, target.x, target.z, avoidHazards, isSmall);
      if (!straightClear) {
        const flow = this.nav.sampleFlow(u.team, u.x, u.z, !reachable);
        if (flow && !isSmall) {
          mx = flow.x;
          mz = flow.z;
        } else if (isSmall) {
          const steer = this.nav.getPointSteer(u.x, u.z, target.x, target.z, true);
          mx = steer.x;
          mz = steer.z;
        } else if (outpostThreat) {
          const sideSign = u.id % 2 === 0 ? 1 : -1;
          const flank = this.nav.getOutpostFlankDir(u.team, u.x, u.z, target.x, target.z, outpostThreat, sideSign);
          mx = flank.x;
          mz = flank.z;
        } else {
          const steer = this.nav.getPointSteer(u.x, u.z, target.x, target.z, false);
          mx = steer.x;
          mz = steer.z;
        }
      }
    }

    // 3. Oblique Flank Maneuver when closing under enemy Outpost 2x fire (duck through friendly Fort or flank!)
    if (outpostThreat && dist > 4.5 && !this.isInFriendlyFort(u)) {
      const sideSign = u.id % 2 === 0 ? 1 : -1;
      const flank = this.nav.getOutpostFlankDir(u.team, u.x, u.z, target.x, target.z, outpostThreat, sideSign);
      mx = mx * 0.45 + flank.x * 0.55;
      mz = mz * 0.45 + flank.z * 0.55;
      const mLen = Math.hypot(mx, mz) || 1;
      mx /= mLen;
      mz /= mLen;
    }

    // 4. Tactical Formation: Roman Legionnaires subtly cohere with nearby advancing allied Romans
    if (u.type === 'roman' && dist > 3.0) {
      let cx = 0;
      let cz = 0;
      let count = 0;
      this.forEachNearby(u.x, u.z, 4.4, (other) => {
        if (other.id !== u.id && other.team === u.team && other.type === 'roman' && other.fleeTimer <= 0) {
          cx += other.x;
          cz += other.z;
          count++;
        }
      });
      if (count > 0) {
        const pullX = cx / count - u.x;
        const pullZ = cz / count - u.z;
        const pLen = Math.hypot(pullX, pullZ);
        if (pLen > 1.15) {
          mx = mx * 0.86 + (pullX / pLen) * 0.14;
          mz = mz * 0.86 + (pullZ / pLen) * 0.14;
          const mLen = Math.hypot(mx, mz) || 1;
          mx /= mLen;
          mz /= mLen;
        }
      }
    }

    // 5. Tactical Flanking: Fast cavalry & flankers sweep wide around frontlines when raiding ranged backliners
    if (
      !targetIsStruct &&
      (u.type === 'unicorn' || u.type === 'bush_baby' || u.type === 'cat') &&
      dist > 5.0 &&
      dist < 22.0 &&
      (target.type === 'elf_archer' || target.type === 'mage' || target.type === 'soldier' || target.type === 'flamethrower')
    ) {
      const side = u.z >= 0 ? 1 : -1;
      const flankX = mx - mz * 0.28 * side;
      const flankZ = mz + mx * 0.28 * side;
      const fLen = Math.hypot(flankX, flankZ) || 1;
      const fx = flankX / fLen;
      const fz = flankZ / fLen;
      if (this.nav.getSpotPenalty(u.x + fx * 2.5, u.z + fz * 2.5, u.team) < 2.0) {
        mx = fx;
        mz = fz;
      }
    }

    // 6. Active Ranged-Fire Evasion: weave obliquely when advancing under fire & flank Flamethrower cones!
    const facingRangedTarget =
      targetIsStruct ||
      target.type === 'elf_archer' ||
      target.type === 'mage' ||
      target.type === 'soldier' ||
      target.type === 'terminator' ||
      target.type === 'flamethrower' ||
      target.type === 'tank' ||
      target.type === 'roman_spearman' ||
      target.type === 'cyclops';

    if (!targetIsStruct && target.type === 'flamethrower' && dist > 2.2 && dist < 9.8) {
      // Peel around a Flamethrower's forward jet cone instead of marching straight into the flames!
      const fDirX = Math.sin(target.facing);
      const fDirZ = Math.cos(target.facing);
      const fromFlameX = -nx;
      const fromFlameZ = -nz;
      const inCone = fromFlameX * fDirX + fromFlameZ * fDirZ;
      if (inCone > 0.52) {
        const cross = fDirX * fromFlameZ - fDirZ * fromFlameX;
        const side = Math.abs(cross) > 0.08 ? Math.sign(cross) : (u.id % 2 === 0 ? 1 : -1);
        const perpX = -mz * side;
        const perpZ = mx * side;
        const candX = mx * 0.52 + perpX * 0.85;
        const candZ = mz * 0.52 + perpZ * 0.85;
        const cLen = Math.hypot(candX, candZ) || 1;
        const cx = candX / cLen;
        const cz = candZ / cLen;
        if (this.nav.getSpotPenalty(u.x + cx * 2.2, u.z + cz * 2.2, u.team) < 6.0) {
          mx = cx;
          mz = cz;
        }
      }
    } else if ((u.underRangedFireTimer > 0 || facingRangedTarget) && dist > 3.2 && dist < 25.0) {
      // Organic serpentine weave makes advancing troops much harder for archers, soldiers, mages & tanks to lead!
      const agility = this.getUnitAgility(u);
      const weaveAmp =
        u.underRangedFireTimer > 0
          ? 0.24 * agility
          : 0.14 * agility;
      const period = 1.05 + (u.id % 5) * 0.14;
      const wave = Math.sin((this.elapsed / period) * Math.PI * 2 + u.id * 1.73);
      const perpX = -mz * wave * weaveAmp;
      const perpZ = mx * wave * weaveAmp;
      const wx = mx + perpX;
      const wz = mz + perpZ;
      const wLen = Math.hypot(wx, wz) || 1;
      const nwx = wx / wLen;
      const nwz = wz / wLen;
      if (this.nav.getSpotPenalty(u.x + nwx * 2.2, u.z + nwz * 2.2, u.team) < 4.5) {
        mx = nwx;
        mz = nwz;
      }
    }

    return { x: mx, z: mz };
  }

  /**
   * Returns an agility score controlling dodge burst speed, serpentine weave amplitude, and hitscan jinking.
   */
  getUnitAgility(u) {
    switch (u.type) {
      case 'ant':
        // Tiny skittering Ants are master ranged evaders (nearly unhittable by projectiles & gunfire!)
        return 2.2;
      case 'bush_baby':
      case 'cat':
      case 'unicorn':
        return 1.48;
      case 'elf_archer':
      case 'rat':
      case 'roman_spearman':
      case 'soldier':
      case 'ape':
        return 1.32;
      case 'roman':
      case 'mage':
      case 'flamethrower':
      case 'zombie':
      case 'terminator':
        return 1.12;
      default:
        // Heavy titans & armored vehicles (Tank, T-Rex, Cyclops, Elephant)
        return 0.84;
    }
  }

  /**
   * Actively detects incoming enemy projectiles (Arrows, Spears, Tank Shells, Cyclops Boulders, Mage Orbs)
   * and triggers a terrain-safe lateral dodge or blast-radius scatter before impact!
   * Returns { evaded, urgentAoE } so urgent AoE blasts preempt slow marches while single-target sidesteps
   * still let armies keep closing distance cleanly.
   */
  applyProjectileEvasion(u, stepDt, dt) {
    const incoming = u.team === 'A' ? this.incomingForA : this.incomingForB;
    if (incoming.length === 0) return { evaded: false, urgentAoE: false };

    let sumX = 0;
    let sumZ = 0;
    let totalW = 0;
    let urgentAoE = false;
    const isAnt = u.type === 'ant';

    for (let i = 0; i < incoming.length; i++) {
      const pr = incoming[i];
      // Huge AoE artillery/boulders/arcane orbs are spotted early (~0.95s);
      // Ants react ultra-fast to arrows/spears (~0.62s) while normal units do a snappy late sidestep (~0.34s)!
      if (!pr.isAoE && pr.timeLeft > (isAnt ? 0.62 : 0.34)) continue;
      const safeR = pr.dangerRadius + u.def.radius + (pr.isAoE ? (isAnt ? 1.5 : 1.0) : (isAnt ? 1.35 : 0.9));
      const ex = u.x - pr.tx;
      const ez = u.z - pr.tz;
      const distSq = ex * ex + ez * ez;
      if (distSq >= safeR * safeR) continue;

      const dist = Math.sqrt(distSq);
      // Perpendicular to incoming shot line
      const perpX = -pr.dirZ;
      const perpZ = pr.dirX;
      const sideDot = ex * perpX + ez * perpZ;
      const side = Math.abs(sideDot) > 0.08 ? Math.sign(sideDot) : (u.id % 2 === 0 ? 1 : -1);

      let escX;
      let escZ;
      if (pr.isAoE) {
        // Scatter radially outward from blast epicenter, blended with perpendicular if near center
        if (dist > 0.45) {
          escX = (ex / dist) * 0.78 + perpX * side * 0.22;
          escZ = (ez / dist) * 0.78 + perpZ * side * 0.22;
        } else {
          escX = perpX * side;
          escZ = perpZ * side;
        }
        if (pr.timeLeft < 0.85 && dist < safeR * 0.88) urgentAoE = true;
      } else {
        // Sharp perpendicular sidestep out of arrow/spear flight path!
        const radX = dist > 0.25 ? ex / dist : 0;
        const radZ = dist > 0.25 ? ez / dist : 0;
        escX = perpX * side * 0.82 + radX * 0.18;
        escZ = perpZ * side * 0.82 + radZ * 0.18;
      }

      const eLen = Math.hypot(escX, escZ) || 1;
      const closeness = 1 - dist / safeR;
      const timeUrgency = Math.min(2.6, 0.95 / (pr.timeLeft + 0.22));
      const w = (0.4 + closeness * 1.2) * timeUrgency * (pr.isAoE ? 1.85 : 1.25);

      sumX += (escX / eLen) * w;
      sumZ += (escZ / eLen) * w;
      totalW += w;
    }

    if (totalW <= 0) return { evaded: false, urgentAoE: false };

    const sLen = Math.hypot(sumX, sumZ) || 1;
    const safeDir = this.nav.getSafeRetreatDir(u.x, u.z, sumX / sLen, sumZ / sLen, u.team);
    const agility = this.getUnitAgility(u);
    const dodgeSpeed = u.def.speed * agility * (urgentAoE ? 1.05 : 0.72);

    u.x += safeDir.x * dodgeSpeed * stepDt;
    u.z += safeDir.z * dodgeSpeed * stepDt;
    u.walkPhase += stepDt * (dodgeSpeed * 2.5);
    u.evadeTimer = Math.max(u.evadeTimer, urgentAoE ? 0.55 : 0.42);
    u.underRangedFireTimer = Math.max(u.underRangedFireTimer, 1.8);

    // Visual dodge lean relative to unit's facing direction
    const rightX = Math.cos(u.facing);
    const rightZ = -Math.sin(u.facing);
    const leanDot = safeDir.x * rightX + safeDir.z * rightZ;
    u.evadeTilt = leanDot >= 0 ? 1 : -1;

    if (urgentAoE && u.evadeDustCd <= 0) {
      u.evadeDustCd = 0.48;
      this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.16, u.z, 0xd9c293, 2);
    }

    return { evaded: true, urgentAoE };
  }

  /**
   * Computes probability of evading an incoming hitscan bullet or plasma bolt based on
   * lateral velocity perpendicular to the shot line, target size, range, and active dodging!
   */
  computeHitscanEvadeChance(target, shotDirX, shotDirZ, dist, maxCap = 0.42) {
    if (!target || target.garrisonOutpostId) return 0;
    // Tiny skittering Ants are masters at evading gunfire & plasma (almost unhittable by ranged fire!)
    if (target.type === 'ant' && dist > 1.6) {
      const distBonus = THREE.MathUtils.clamp((dist - 1.6) / 10.0, 0, 1) * 0.06;
      return Math.min(0.92, 0.86 + distBonus);
    }
    if (dist <= 3.2) return 0;
    const perpX = -shotDirZ;
    const perpZ = shotDirX;
    const latSpeed = Math.abs((target.moveVx || 0) * perpX + (target.moveVz || 0) * perpZ);
    if (latSpeed < 0.45 && target.evadeTimer <= 0) return 0;

    const distFactor = THREE.MathUtils.clamp((dist - 3.2) / 13.0, 0, 1);
    const sizeFactor = THREE.MathUtils.clamp(0.68 / Math.max(0.34, target.def.radius), 0.2, 1.38);
    const speedTerm = Math.min(0.3, (latSpeed / 7.2) * 0.26);
    const dodgeBonus = target.evadeTimer > 0 ? 0.14 : 0;
    const chance = (speedTerm + dodgeBonus) * (0.45 + 0.55 * distFactor) * sizeFactor;
    return THREE.MathUtils.clamp(chance, 0, maxCap);
  }

  /**
   * Marks units in a target zone as under ranged fire so they immediately weave & evade.
   */
  alertUnitsUnderFire(enemyTeam, x, z, radius, shooterX, shooterZ) {
    this.forEachNearby(x, z, radius, (other) => {
      if (other.team !== enemyTeam || other.garrisonOutpostId) return;
      other.underRangedFireTimer = Math.max(other.underRangedFireTimer, 2.0);
      other.rangedThreatX = shooterX;
      other.rangedThreatZ = shooterZ;
    });
  }

  /**
   * Smart ranged repositioning while in combat around Forts & enemy Outposts:
   *  1) Steps INSIDE a nearby friendly Fort (35% defense buff) if close and target remains in range (or under Outpost fire)
   *  2) Steps OUT of an enemy Outpost's 2x sniper range when out-ranged or exposed while fighting ground foes
   *  3) Maneuvers obliquely to a stronger firing position instead of standing still in an Outpost kill-zone!
   * Returns true if the unit moved tactically this frame.
   */
  tryRangedTacticalReposition(u, target, targetIsOutpost, dist, effectiveRange, stepDt, faceDir, targetAngle, outpostThreat, inFriendlyFort) {
    // 1. Duck inside a nearby friendly Fort for 35% defense aura — ONLY if our target stays cleanly in range!
    if (!inFriendlyFort && this.nav.forts.length > 0) {
      const nearFort = this.nav.findTacticalFort(u.team, u.x, u.z, outpostThreat ? 12.0 : 9.5, 'friendly');
      if (nearFort) {
        const fDist = Math.hypot(nearFort.x - u.x, nearFort.z - u.z);
        const targetFromFort = Math.hypot(target.x - nearFort.x, target.z - nearFort.z);
        if (fDist > 4.2 && targetFromFort <= effectiveRange * 0.98) {
          const steer = this.nav.getPointSteer(u.x, u.z, nearFort.x, nearFort.z);
          u.x += steer.x * u.def.speed * 0.88 * stepDt;
          u.z += steer.z * u.def.speed * 0.88 * stepDt;
          faceDir(targetAngle);
          u.walkPhase += stepDt * 9;
          return true;
        }
      }
    }

    // 2. Exposed inside an enemy Outpost's 2x range while NOT protected in a friendly Fort!
    if (outpostThreat && !inFriendlyFort) {
      const targetingThatOutpost = targetIsOutpost && target.id === outpostThreat.outpost.id;
      const outRangedByOutpost = u.def.attackRange < outpostThreat.threatRange - 2.0;

      // Case A: Fighting another target (or out-ranged at the rim of the Outpost's 2x range) -> pull OUT of Outpost range!
      if (
        !targetingThatOutpost &&
        outRangedByOutpost &&
        (dist < effectiveRange * 0.88 || outpostThreat.dist > outpostThreat.threatRange * 0.65)
      ) {
        const evade = this.nav.getSafeRetreatDir(u.x, u.z, outpostThreat.nx, outpostThreat.nz, u.team);
        u.x += evade.x * u.def.speed * 0.86 * stepDt;
        u.z += evade.z * u.def.speed * 0.86 * stepDt;
        faceDir(targetAngle);
        u.walkPhase += stepDt * 9.5;
        return true;
      }

      // Case B: Firing at the Outpost (or deep inside kill-zone) -> weave laterally for better attack angle & lower exposure!
      if (dist <= effectiveRange * 0.92 && u.attackTimer > 0.25) {
        const sideSign = u.id % 2 === 0 ? 1 : -1;
        const strafe = this.nav.getOutpostFlankDir(u.team, u.x, u.z, target.x, target.z, outpostThreat, sideSign);
        u.x += strafe.x * u.def.speed * 0.65 * stepDt;
        u.z += strafe.z * u.def.speed * 0.65 * stepDt;
        faceDir(targetAngle);
        u.walkPhase += stepDt * 7.5;
        return true;
      }
    }

    // 3. Active Under-Fire Strafe: between reloads, ranged units juke laterally instead of standing as sitting ducks!
    if (u.underRangedFireTimer > 0 && u.attackTimer > 0.22 && u.type !== 'tank') {
      const tdx = (u.rangedThreatX ?? target.x) - u.x;
      const tdz = (u.rangedThreatZ ?? target.z) - u.z;
      const tDist = Math.hypot(tdx, tdz) || 1;
      const phaseSign = Math.sin(this.elapsed * 2.7 + u.id * 1.9) >= 0 ? 1 : -1;
      const rawX = (-tdz / tDist) * phaseSign;
      const rawZ = (tdx / tDist) * phaseSign;
      const safe = this.nav.getSafeRetreatDir(u.x, u.z, rawX, rawZ, u.team);
      const strafeSpd = u.def.speed * 0.72;
      u.x += safe.x * strafeSpd * stepDt;
      u.z += safe.z * strafeSpd * stepDt;
      faceDir(targetAngle);
      u.walkPhase += stepDt * 8.5;
      return true;
    }

    return false;
  }

  /**
   * Melee wall-breaching strike when enemies are completely sealed behind Stone Walls.
   */
  performWallBreachAttack(u, wall) {
    u.attackTimer = u.def.meleeCooldown || u.def.attackCooldown;
    u.attackAnim = 1.0;

    // Giants, Elephants & Apes shatter stone walls fast; regular infantry chip steadily
    const isHeavyBreaker =
      u.type === 'trex' || u.type === 'cyclops' || u.type === 'elephant' || u.type === 'ape' || u.type === 'terminator';
    const baseDmg = u.def.meleeDamage || u.def.damage;
    const wallDmg = baseDmg * (isHeavyBreaker ? 1.45 : 0.75);

    this.damageTerrain(wall, wallDmg, u.type === 'terminator');
    if (isHeavyBreaker) {
      this.effects.spawnStompWave(wall.x, wall.z, 2.8);
      this.cameraShake = Math.min(1, this.cameraShake + 0.22);
    }
    this.hotspots.push({ x: wall.x, z: wall.z, weight: isHeavyBreaker ? 2.4 : 1.0 });
  }

  updateNests(dt) {
    // Pre-compute live per-team surface ant counts, power & enemy unit lists for ambush/bait evaluation
    const surfaceAnts = { A: 0, B: 0 };
    const totalAnts = { A: 0, B: 0 };
    const teamPower = { A: 0, B: 0 };
    const unitsByTeam = { A: [], B: [] };

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.alive) continue;
      if (u.type === 'ant') {
        totalAnts[u.team]++;
        if (u.burrowState === 'emerged') surfaceAnts[u.team]++;
      }
      if (u.burrowState !== 'digging') {
        teamPower[u.team] += u.def.power;
        unitsByTeam[u.team].push(u);
      }
    }
    for (let i = 0; i < this.nests.length; i++) {
      const n = this.nests[i];
      if (n.alive && n.stockpile > 0) totalAnts[n.team] += n.stockpile;
    }

    for (const n of this.nests) {
      if (!n.alive) continue;

      if (n.state === 'building') {
        n.buildTimer += dt;
        n.dirtTimer -= dt;
        const progress = Math.min(1, n.buildTimer / ANT_BURROW_DURATION);
        const s = (0.08 + progress * 0.92) * n.visualScale;
        n.model.root.scale.set(s, s * (0.85 + Math.sin(progress * Math.PI) * 0.2), s);

        if (n.dirtTimer <= 0) {
          n.dirtTimer = 0.24;
          this.effects.spawnDirtPuff(n.x, n.z, TEAMS[n.team].colorInt, 5);
        }

        if (progress >= 1) {
          n.state = 'active';
          n.model.root.scale.setScalar(n.visualScale);
          n.pulse = 1.0;
          this.effects.spawnDirtPuff(n.x, n.z, TEAMS[n.team].colorInt, 14);
          this.effects.spawnRingPulse(n.x, n.z, TEAMS[n.team].colorInt, 2.8 * n.visualScale);
          this.effects.sound.playHatch();

          let emergedCount = 0;
          for (const u of this.units) {
            if (!u.alive || u.type !== 'ant' || u.homeNestId !== n.id) continue;
            if (u.burrowState !== 'emerged') {
              const ang = Math.random() * Math.PI * 2;
              const r = (1.35 + Math.random() * 0.9) * Math.max(0.9, n.visualScale);
              u.x = THREE.MathUtils.clamp(n.x + Math.cos(ang) * r, -ARENA.HALF_W + 1.2, ARENA.HALF_W - 1.2);
              u.z = THREE.MathUtils.clamp(n.z + Math.sin(ang) * r, -ARENA.HALF_D + 1.2, ARENA.HALF_D - 1.2);
              u.burrowState = 'emerged';
              if (u.model) u.model.root.visible = true;
              u.popProgress = 0.05;
              emergedCount++;
            }
          }

          // Bonus brood surge upon finishing the Ant Hill (proportional to starting colony size!)
          const bonusBrood = Math.min(8, Math.max(1, Math.floor(n.colonySize * 0.22)));
          const canSpawn = Math.min(bonusBrood, MAX_ANTS_PER_TEAM - totalAnts[n.team], MAX_TOTAL_UNITS - this.units.length);
          for (let k = 0; k < canSpawn; k++) {
            const ang = Math.random() * Math.PI * 2;
            const r = (1.35 + Math.random() * 0.85) * Math.max(0.9, n.visualScale);
            const spawned = this.spawnUnit('ant', n.team, n.x + Math.cos(ang) * r, n.z + Math.sin(ang) * r);
            if (spawned) {
              spawned.homeNestId = n.id;
              this.stats.antsHatched++;
              totalAnts[n.team]++;
              surfaceAnts[n.team]++;
              emergedCount++;
            }
          }

          if (emergedCount > 0) {
            this.onFeedEvent(
              `🐜 ${TEAMS[n.team].label} Ant Hill completed — ${emergedCount} Ants emerge to attack!`,
              n.team
            );
            this.recordDrama(n.x, n.z, `${TEAMS[n.team].label} Ants Emerge!`, 2.3);
          }
        }
        continue;
      }

      // If battle is already over, let any hidden stockpiled ants pop out to celebrate victory!
      if (this.finished) {
        if (n.stockpile > 0 || n.ambushMode) {
          this.eruptAmbushSwarm(n, false);
        }
      }

      // --- ORGANIC COLONY GROWTH, AMBUSH STOCKPILING & PROPORTIONAL BROOD SPAWNING ---
      if (!this.finished) {
        const enemyTeam = n.team === 'A' ? 'B' : 'A';
        const enemyList = unitsByTeam[enemyTeam];
        let nearestEnemyDist = Infinity;
        for (let ei = 0; ei < enemyList.length; ei++) {
          const e = enemyList[ei];
          if (e.garrisonOutpostId) continue;
          const d = Math.hypot(e.x - n.x, e.z - n.z);
          if (d < nearestEnemyDist) nearestEnemyDist = d;
        }

        // Nest steadily matures over time (even a small nest grows into a bigger colony if left alive!)
        const prevMaxHp = n.maxHp;
        n.colonySize = Math.min(68, n.colonySize + dt * 0.58);
        const desiredScale = THREE.MathUtils.clamp(0.74 + (n.colonySize / 38) * 0.68, 0.76, 1.52);
        n.visualScale = THREE.MathUtils.lerp(n.visualScale, desiredScale, Math.min(1, dt * 1.8));
        n.model.root.scale.setScalar(n.visualScale);
        n.radius = ANT_HILL_RADIUS * Math.max(0.85, n.visualScale * 0.92);

        const nextMaxHp = Math.min(580, Math.round(95 + n.colonySize * 8.5));
        if (nextMaxHp > prevMaxHp) {
          const hpGain = nextMaxHp - prevMaxHp;
          n.maxHp = nextMaxHp;
          n.hp = Math.min(n.maxHp, n.hp + hpGain);
        }

        // --- ANTI-TRICKLE AMBUSH GUARDRAIL ---
        // When surface ants are getting picked off/low while enemies sit back at range (>10u),
        // hide & stockpile ants inside the Ant Hill to bait the enemy closer and burst out in one massive wave!
        n.ambushCooldown = Math.max(0, (n.ambushCooldown || 0) - dt);
        if (!n.ambushMode && n.ambushCooldown <= 0 && enemyList.length > 0 && nearestEnemyDist > 10.0) {
          const lowSurfaceAnts = surfaceAnts[n.team] <= 8;
          const outgunnedTrickle =
            surfaceAnts[n.team] < Math.min(16, Math.max(7, Math.round(n.colonySize * 0.36))) &&
            teamPower[enemyTeam] > teamPower[n.team] * 1.25;
          if (lowSurfaceAnts || outgunnedTrickle) {
            n.ambushMode = true;
            n.ambushTimer = 0;
            // Recall loose nearby surface ants back inside the hill so enemies stop getting distracted & march in!
            for (let ui = 0; ui < this.units.length; ui++) {
              const ant = this.units[ui];
              if (
                !ant.alive ||
                ant.team !== n.team ||
                ant.type !== 'ant' ||
                ant.burrowState !== 'emerged' ||
                ant.carryingCorpseId ||
                ant.targetCorpseId
              ) {
                continue;
              }
              if (Math.hypot(ant.x - n.x, ant.z - n.z) <= 13.5) {
                // Only recall if not already locked in close melee
                let inMelee = false;
                this.forEachNearby(ant.x, ant.z, 3.6, (other) => {
                  if (other.team !== ant.team && !other.garrisonOutpostId) inMelee = true;
                });
                if (!inMelee) {
                  ant.burrowState = 'retreat_to_nest';
                  ant.homeNestId = n.id;
                  surfaceAnts[n.team] = Math.max(0, surfaceAnts[n.team] - 1);
                }
              }
            }
          }
        }

        if (n.ambushMode) {
          n.ambushTimer = (n.ambushTimer || 0) + dt;
          // Menacing underground rumble & occasional dirt puff while ants mass inside the hill!
          if (n.stockpile > 0 && Math.random() < dt * 2.2) {
            this.effects.spawnDirtPuff(n.x, n.z, TEAMS[n.team].colorInt, 2);
            n.pulse = Math.max(n.pulse, 0.32);
          }

          const ambushWaveTarget = Math.max(15, Math.min(36, Math.round(12 + n.colonySize * 0.52)));
          const baitSprung = nearestEnemyDist <= 9.5;
          const massedWaveReady = n.stockpile >= ambushWaveTarget;
          const maxHoldReached = n.ambushTimer >= 7.2 && n.stockpile >= 6;
          if (baitSprung || massedWaveReady || maxHoldReached) {
            const released = this.eruptAmbushSwarm(n, baitSprung);
            surfaceAnts[n.team] += released;
          }
        }

        // Continuous brood wave spawning proportional to current colonySize + Corpse Delivery Breeding Boost!
        let activeMult = 1.0;
        if (n.boostTimer > 0) {
          n.boostTimer = Math.max(0, n.boostTimer - dt);
          activeMult = n.boostMult || 1.5;
          if (n.boostTimer <= 0) n.boostMult = 1.0;
          // Visual shimmer & eager dirt puffs while Ant Hill is in Breeding Overdrive!
          if (Math.random() < dt * 4.5) {
            this.effects.spawnDirtPuff(n.x, n.z, TEAMS[n.team].colorInt, 3);
          }
        }
        n.breedTimer -= dt * activeMult;
        if (n.breedTimer <= 0) {
          const ratePerSimSec = THREE.MathUtils.clamp(0.2 + n.colonySize * 0.04, 0.24, 2.5);
          const batchSize = Math.max(1, Math.min(6, Math.round(1 + n.colonySize / 11)));
          n.breedTimer = batchSize / ratePerSimSec;

          const toSpawn = Math.min(batchSize, MAX_ANTS_PER_TEAM - totalAnts[n.team], MAX_TOTAL_UNITS - this.units.length);
          if (toSpawn > 0) {
            if (n.ambushMode) {
              // Hide newly bred ants underground inside the nest to build up an overwhelming ambush swarm!
              n.stockpile = (n.stockpile || 0) + toSpawn;
              totalAnts[n.team] += toSpawn;
              this.stats.antsHatched += toSpawn;
              n.pulse = 0.55;
            } else {
              for (let k = 0; k < toSpawn; k++) {
                const ang = Math.random() * Math.PI * 2;
                const r = (1.35 + Math.random() * 0.75) * Math.max(0.9, n.visualScale);
                const child = this.spawnUnit('ant', n.team, n.x + Math.cos(ang) * r, n.z + Math.sin(ang) * r);
                if (child) child.homeNestId = n.id;
              }
              totalAnts[n.team] += toSpawn;
              surfaceAnts[n.team] += toSpawn;
              this.stats.antsHatched += toSpawn;
              n.pulse = 0.85;
              this.effects.spawnDirtPuff(n.x, n.z, TEAMS[n.team].colorInt, Math.min(10, 4 + toSpawn));
              if (toSpawn >= 3) this.effects.sound.playHatch();
            }
          }

          // Growing Ant Colony Expansion: establish brand-new satellite Ant Hills across the plains!
          n.expansionCooldown = Math.max(0, (n.expansionCooldown || 0) - (batchSize / ratePerSimSec));
          if (!n.ambushMode && n.colonySize >= 24 && n.expansionCooldown <= 0) {
            this.tryExpandColonyNest(n, totalAnts[n.team]);
          }
        } else {
          n.expansionCooldown = Math.max(0, (n.expansionCooldown || 0) - dt);
        }
      }

      if (n.pulse > 0) {
        n.pulse = Math.max(0, n.pulse - dt * 2.6);
        const s = 1 + Math.sin(n.pulse * Math.PI) * 0.2;
        n.model.mound.scale.set(1.55 * s, 0.92 * (1 + Math.sin(n.pulse * Math.PI) * 0.28), 1.55 * s);
      } else if (n.hitFlash > 0) {
        n.hitFlash = Math.max(0, n.hitFlash - dt * 5.0);
        const sq = 1 + n.hitFlash * 0.1;
        n.model.mound.scale.set(1.55 * sq, 0.92 / sq, 1.55 * sq);
      } else {
        n.model.mound.scale.set(1.55, 0.92, 1.55);
      }

      if (n.hp < n.maxHp) {
        n.model.hpBarGroup.visible = true;
        const pct = Math.max(0.02, n.hp / n.maxHp);
        n.model.hpBarFill.scale.x = 1.98 * pct;
        n.model.hpBarFill.position.x = -(1 - pct) * 0.99;
      }
    }
  }

  /**
   * Springs an Ant Hill's hidden stockpile in a sudden overwhelming swarm eruption!
   */
  eruptAmbushSwarm(nest, isTrap = false) {
    nest.ambushMode = false;
    nest.ambushTimer = 0;
    nest.ambushCooldown = 4.2;

    // Release any ants currently running back to hide in this nest
    let released = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.alive && u.type === 'ant' && u.homeNestId === nest.id && u.burrowState === 'retreat_to_nest') {
        u.burrowState = 'emerged';
        released++;
      }
    }

    const count = nest.stockpile || 0;
    nest.stockpile = 0;
    if (count <= 0) return released;

    const canSpawn = Math.min(count, MAX_TOTAL_UNITS - this.units.length);
    for (let k = 0; k < canSpawn; k++) {
      const ang = (k / Math.max(1, canSpawn)) * Math.PI * 2 + Math.random() * 0.35;
      const r = (1.35 + Math.random() * 1.15) * Math.max(0.9, nest.visualScale || 1);
      const child = this.spawnUnit('ant', nest.team, nest.x + Math.cos(ang) * r, nest.z + Math.sin(ang) * r);
      if (child) {
        child.homeNestId = nest.id;
        released++;
      }
    }

    nest.pulse = 1.0;
    this.effects.spawnDirtPuff(nest.x, nest.z, TEAMS[nest.team].colorInt, Math.min(24, 10 + canSpawn));
    this.effects.spawnRingPulse(nest.x, nest.z, TEAMS[nest.team].colorInt, 3.6 * Math.max(0.95, nest.visualScale || 1));
    this.effects.sound.playHatch();

    const label = isTrap
      ? `${TEAMS[nest.team].label} Ant Ambush!`
      : `${TEAMS[nest.team].label} Ant Swarm Surge!`;
    this.recordDrama(nest.x, nest.z, label, canSpawn >= 14 ? 3.25 : 2.5);
    return released;
  }

  /**
   * When an Ant colony matures and grows large, dispatches a pioneer squad to burrow a brand-new satellite Ant Hill!
   */
  tryExpandColonyNest(parentNest, teamAntCount) {
    const teamNests = this.nests.filter((item) => item.alive && item.team === parentNest.team);
    if (teamNests.length >= MAX_NESTS_PER_TEAM) return false;
    if (teamAntCount < teamNests.length * 20) return false;

    // Pick an open expansion site 10–16u away (biased gently toward the midfield/enemy side)
    const forwardBias = parentNest.team === 'A' ? 0 : Math.PI;
    let bestSpot = null;
    for (let attempt = 0; attempt < 18; attempt++) {
      const ang = forwardBias + (Math.random() - 0.5) * Math.PI * 1.6;
      const dist = 10.5 + Math.random() * 6.0;
      const cx = THREE.MathUtils.clamp(parentNest.x + Math.cos(ang) * dist, -ARENA.HALF_W + 4.2, ARENA.HALF_W - 4.2);
      const cz = THREE.MathUtils.clamp(parentNest.z + Math.sin(ang) * dist, -ARENA.HALF_D + 4.0, ARENA.HALF_D - 4.0);

      // Must be clear of existing Ant Hills
      let blocked = false;
      for (let i = 0; i < this.nests.length; i++) {
        const other = this.nests[i];
        if (other.alive && Math.hypot(other.x - cx, other.z - cz) < 7.8) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      // Must be on dry open ground (clear of Lakes, Walls, Forts, Outposts, Trees)
      for (let i = 0; i < this.terrain.length; i++) {
        const t = this.terrain[i];
        if (!t.alive || t.type === 'mud') continue;
        if (Math.hypot(t.x - cx, t.z - cz) < t.radius + 2.4) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        bestSpot = { x: cx, z: cz };
        break;
      }
    }
    if (!bestSpot) {
      parentNest.expansionCooldown = 3.0;
      return false;
    }

    // Gather a pioneer squad of 6–8 nearby emerged non-carrying ants to burrow the new hill!
    const candidates = [];
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (
        !u.alive ||
        u.team !== parentNest.team ||
        u.type !== 'ant' ||
        u.burrowState !== 'emerged' ||
        u.carryingCorpseId ||
        u.targetCorpseId ||
        u.fleeTimer > 0
      ) {
        continue;
      }
      candidates.push({ u, d: Math.hypot(u.x - bestSpot.x, u.z - bestSpot.z) });
    }
    if (candidates.length < 6) return false;
    candidates.sort((a, b) => a.d - b.d);
    const pioneers = candidates.slice(0, Math.min(8, candidates.length)).map((c) => c.u);

    const ny = getTerrainHeight(bestSpot.x, bestSpot.z);
    const model = createAntNestModel(parentNest.team);
    model.root.position.set(bestSpot.x, ny, bestSpot.z);
    model.root.scale.setScalar(0.08);
    this.nestsGroup.add(model.root);

    const startSize = pioneers.length;
    const targetScale = THREE.MathUtils.clamp(0.74 + (startSize / 38) * 0.68, 0.76, 1.48);
    const startHp = Math.min(540, Math.round(95 + startSize * 8.5));

    const newNest = {
      id: this.nextId++,
      team: parentNest.team,
      x: bestSpot.x,
      z: bestSpot.z,
      radius: ANT_HILL_RADIUS * Math.max(0.85, targetScale * 0.92),
      hp: startHp,
      maxHp: startHp,
      colonySize: startSize,
      visualScale: targetScale,
      breedTimer: 2.2,
      boostTimer: 0,
      boostMult: 1.0,
      expansionCooldown: 6.5,
      stockpile: 0,
      ambushMode: false,
      ambushTimer: 0,
      ambushCooldown: 2.5,
      alive: true,
      state: 'building',
      buildTimer: 0,
      dirtTimer: 0,
      biomass: 0,
      pulse: 0.5,
      hitFlash: 0,
      emergencySpawns: 3,
      model,
    };
    this.nests.push(newNest);

    for (const p of pioneers) {
      p.burrowState = 'to_nest';
      p.homeNestId = newNest.id;
    }

    parentNest.colonySize = Math.max(12, parentNest.colonySize - 7);
    parentNest.expansionCooldown = 6.5;

    this.effects.spawnDirtPuff(bestSpot.x, bestSpot.z, TEAMS[parentNest.team].colorInt, 12);
    this.effects.spawnRingPulse(bestSpot.x, bestSpot.z, TEAMS[parentNest.team].colorInt, 2.8);
    this.recordDrama(bestSpot.x, bestSpot.z, `${TEAMS[parentNest.team].label} New Ant Colony!`, 2.6);
    return true;
  }

  damageNest(nest, amount, attacker) {
    if (!nest.alive) return;
    this.timeSinceLastDamage = 0;
    nest.hp -= amount;
    nest.hitFlash = 1.0;

    if (Math.random() < 0.65) {
      this.effects.spawnDirtPuff(nest.x, nest.z, 0x7c5030, 4);
    }

    // If an enemy starts bombarding or attacking a nest with hidden ambush ants inside, spring the counter-swarm!
    if (
      nest.state === 'active' &&
      nest.ambushMode &&
      (nest.hp < nest.maxHp * 0.72 ||
        (nest.stockpile || 0) >= 10 ||
        (attacker && Math.hypot(attacker.x - nest.x, attacker.z - nest.z) <= 11.0))
    ) {
      this.eruptAmbushSwarm(nest, true);
    }

    if (nest.state === 'active' && nest.emergencySpawns > 0) {
      const hpRatio = nest.hp / nest.maxHp;
      if (
        (nest.emergencySpawns === 3 && hpRatio <= 0.75) ||
        (nest.emergencySpawns === 2 && hpRatio <= 0.5) ||
        (nest.emergencySpawns === 1 && hpRatio <= 0.25)
      ) {
        nest.emergencySpawns--;
        const currentAnts = this.units.filter((u) => u.alive && u.team === nest.team && u.type === 'ant').length;
        const defenderWave = Math.max(2, Math.min(8, Math.round(nest.colonySize * 0.22)));
        const toSpawn = Math.min(defenderWave, MAX_ANTS_PER_TEAM - currentAnts, MAX_TOTAL_UNITS - this.units.length);
        for (let k = 0; k < toSpawn; k++) {
          const ang = Math.random() * Math.PI * 2;
          const child = this.spawnUnit('ant', nest.team, nest.x + Math.cos(ang) * 1.65, nest.z + Math.sin(ang) * 1.65);
          if (child) child.homeNestId = nest.id;
        }
        if (toSpawn > 0) {
          this.stats.antsHatched += toSpawn;
          nest.pulse = 1.0;
          this.effects.spawnDirtPuff(nest.x, nest.z, TEAMS[nest.team].colorInt, 10);
        }
      }
    }

    if (nest.hp <= 0) {
      // Burst any remaining stockpiled ambush ants out of the collapsing Ant Hill rubble!
      if ((nest.stockpile || 0) > 0) {
        this.eruptAmbushSwarm(nest, true);
      }
      nest.alive = false;
      this.stats.hillsDestroyed++;
      this.retireMeshForReplay(this.nestsGroup, nest.model.root);
      this.effects.spawnDirtPuff(nest.x, nest.z, TEAMS[nest.team].colorInt, 22);
      this.effects.spawnStompWave(nest.x, nest.z, 3.6);
      this.cameraShake = Math.min(1, this.cameraShake + 0.5);

      for (const u of this.units) {
        if (u.alive && u.homeNestId === nest.id && u.burrowState !== 'emerged') {
          u.burrowState = 'emerged';
          if (u.model) u.model.root.visible = true;
          u.popProgress = 0.2;
          u.x = nest.x + (Math.random() - 0.5) * 2.2;
          u.z = nest.z + (Math.random() - 0.5) * 2.2;
        }
      }

      const attackerTeam = attacker ? TEAMS[attacker.team].label : 'Enemy';
      this.onFeedEvent(`💥 ${attackerTeam} destroyed a ${TEAMS[nest.team].label} Ant Hill!`, attacker ? attacker.team : 'neutral');
      this.recordDrama(nest.x, nest.z, `${TEAMS[nest.team].label} Ant Hill Destroyed!`, 3.5);
    }
  }

  updateUnit(u, allies, enemyUnits, enemyNests, enemyOutposts, dt, foragingCounts, antTotals, ratCounts) {
    u.attackTimer = Math.max(0, u.attackTimer - dt);
    u.attackAnim = Math.max(0, u.attackAnim - dt * 3.4);
    u.throwAnim = Math.max(0, u.throwAnim - dt * 2.8);
    u.hitFlash = Math.max(0, u.hitFlash - dt * 5.0);
    u.rallyGrace = Math.max(0, u.rallyGrace - dt);
    u.corneredFuryTimer = Math.max(0, u.corneredFuryTimer - dt);
    u.catSkittishTimer = Math.max(0, (u.catSkittishTimer || 0) - dt);
    u.catSkittishCooldown = Math.max(0, (u.catSkittishCooldown || 0) - dt);
    u.evadeTimer = Math.max(0, (u.evadeTimer || 0) - dt);
    u.evadeDustCd = Math.max(0, (u.evadeDustCd || 0) - dt);
    u.underRangedFireTimer = Math.max(0, (u.underRangedFireTimer || 0) - dt);
    u.outpostCooldown = Math.max(0, (u.outpostCooldown || 0) - dt);
    u.unstuckTimer = Math.max(0, (u.unstuckTimer || 0) - dt);
    const wasPhaseReleased = u.phaseReleaseTimer > 0;
    u.phaseReleaseTimer = Math.max(0, (u.phaseReleaseTimer || 0) - dt);
    if (wasPhaseReleased && u.phaseReleaseTimer <= 0 && !u.garrisonOutpostId && u.jetpackFlightY <= 0.5) {
      // Gently ensure unit finishes phase-release cleanly on open dry ground!
      const safe = this.pushPointOutOfSolidTerrain(u.x, u.z, u.def.radius);
      u.x = safe.x;
      u.z = safe.z;
    }
    if (u.type === 'terminator') {
      u.jetpackCooldown = Math.max(0, (u.jetpackCooldown || 0) - dt);
      if (u.jetpackTimer > 0) {
        u.jetpackTimer = Math.max(0, u.jetpackTimer - dt);
        u.jetpackFlightY = THREE.MathUtils.lerp(u.jetpackFlightY || 0, 3.6, Math.min(1, dt * 6.5));
        if (Math.random() < dt * 16) {
          const jy = getTerrainHeight(u.x, u.z) + u.jetpackFlightY + 0.55;
          this.effects.spawnParticle(
            u.x - Math.sin(u.facing) * 0.32 + (Math.random() - 0.5) * 0.24,
            jy,
            u.z - Math.cos(u.facing) * 0.32 + (Math.random() - 0.5) * 0.24,
            (Math.random() - 0.5) * 0.9,
            -3.2,
            (Math.random() - 0.5) * 0.9,
            Math.random() > 0.4 ? 0x38d9ff : 0xffb830,
            0.13,
            0.35,
            0,
            false
          );
        }
      } else if (u.jetpackFlightY > 0) {
        u.jetpackFlightY = Math.max(0, u.jetpackFlightY - dt * 5.2);
        if (u.jetpackFlightY <= 0.02) {
          u.jetpackFlightY = 0;
          // Ensure clean dry landing if Murderbot flew over a Lake or Stone Wall!
          const safe = this.pushPointOutOfSolidTerrain(u.x, u.z, u.def.radius);
          u.x = safe.x;
          u.z = safe.z;
          this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.2, u.z, 0xd9c293, 5);
        }
      }
      if (!u.garrisonOutpostId) u.yOffset = u.jetpackFlightY;
    }
    if (u.type === 'elephant') {
      u.elephantChargeCooldown = Math.max(0, (u.elephantChargeCooldown || 0) - dt);
    }

    // Keep garrisoned ranged units anchored on their Outpost sniper deck (unless tower collapsed)
    let garrisonOutpost = null;
    if (u.garrisonOutpostId) {
      garrisonOutpost = this.terrain.find(
        (t) => t.id === u.garrisonOutpostId && t.alive && t.type === 'outpost'
      ) || null;
      if (!garrisonOutpost) {
        u.garrisonOutpostId = null;
        u.yOffset = 0;
      } else {
        const off = this.getOutpostSlotOffset(u.garrisonSlot);
        u.x = garrisonOutpost.x + off[0];
        u.z = garrisonOutpost.z + off[1];
        u.yOffset = garrisonOutpost.def.deckHeight || 3.1;
        u.vx = 0;
        u.vz = 0;
        u.fleeTimer = 0;
      }
    }

    // --- ANT INITIAL BURROWING & AMBUSH RETREAT PHASE ---
    if (u.type === 'ant' && u.burrowState !== 'emerged') {
      const nest = this.nests.find((n) => n.id === u.homeNestId && n.alive);
      if (u.burrowState === 'retreat_to_nest') {
        if (!nest || !nest.ambushMode) {
          u.burrowState = 'emerged';
        } else {
          const dx = nest.x - u.x;
          const dz = nest.z - u.z;
          const dist = Math.hypot(dx, dz) || 0.001;
          if (dist < nest.radius + 0.65) {
            // Duck safely underground into the Ant Hill's ambush stockpile!
            nest.stockpile = (nest.stockpile || 0) + 1;
            u.alive = false;
            this.effects.spawnDirtPuff(nest.x, nest.z, 0x9b6b43, 2);
            return;
          }
          const steer = this.nav.getPointSteer(u.x, u.z, nest.x, nest.z);
          const antMult = this.getTerrainMoveMultiplier(u, dt);
          u.x += steer.x * u.def.speed * 1.2 * antMult * dt;
          u.z += steer.z * u.def.speed * 1.2 * antMult * dt;
          u.facing = lerpAngle(u.facing, Math.atan2(steer.x, steer.z), Math.min(1, dt * 12));
          u.walkPhase += dt * 16 * antMult;
          return;
        }
      } else if (!nest || nest.state === 'active') {
        u.burrowState = 'emerged';
        if (u.model) u.model.root.visible = true;
      } else if (u.burrowState === 'to_nest') {
        const dx = nest.x - u.x;
        const dz = nest.z - u.z;
        const dist = Math.hypot(dx, dz) || 0.001;
        if (dist < 1.15) {
          u.burrowState = 'digging';
          if (u.model) u.model.root.visible = false;
          this.effects.spawnDirtPuff(nest.x, nest.z, 0x9b6b43, 3);
        } else {
          const nx = dx / dist;
          const nz = dz / dist;
          u.x += nx * u.def.speed * 1.15 * dt;
          u.z += nz * u.def.speed * 1.15 * dt;
          u.facing = lerpAngle(u.facing, Math.atan2(nx, nz), Math.min(1, dt * 12));
          u.walkPhase += dt * 16;
        }
        return;
      } else {
        return;
      }
    }

    // --- BURNING DoT (from WWII Flamethrower! Visible dancing flames + lingering damage) ---
    if (u.burnTimer > 0) {
      u.burnTimer -= dt;
      u.burnTickTimer -= dt;
      if (u.model?.parts.fireAura) {
        u.model.parts.fireAura.visible = true;
      }
      if (u.burnTickTimer <= 0) {
        u.burnTickTimer = 0.35;
        this.effects.spawnParticle(
          u.x + (Math.random() - 0.5) * u.def.radius * 1.2,
          getTerrainHeight(u.x, u.z) + u.def.height * 0.72,
          u.z + (Math.random() - 0.5) * u.def.radius * 1.2,
          (Math.random() - 0.5) * 0.8,
          2.2,
          (Math.random() - 0.5) * 0.8,
          Math.random() > 0.35 ? 0xff9224 : 0x4d4947,
          0.13,
          0.48,
          -2.4,
          false
        );
        // ~9.0 DPS intense lingering burn (~3.15 per 0.35s tick), bypasses shields & tank armor!
        this.damageUnit(u, 3.15, null, 0, 0, 0, { isFire: true });
        if (!u.alive) return;
      }
    } else if (u.model?.parts.fireAura && u.model.parts.fireAura.visible) {
      u.model.parts.fireAura.visible = false;
    }

    // --- ZOMBIE INFECTION AURA ---
    if (u.infectedByTeam) {
      u.infectedTimer -= dt;
      u.infectBubbleTimer -= dt;
      if (u.model?.parts.infectRing) {
        u.model.parts.infectRing.visible = true;
        u.model.parts.infectRing.rotation.z += dt * 2.5;
      }
      if (u.infectBubbleTimer <= 0) {
        u.infectBubbleTimer = 0.45 + Math.random() * 0.35;
        this.effects.spawnParticle(
          u.x + (Math.random() - 0.5) * u.def.radius,
          getTerrainHeight(u.x, u.z) + u.def.height * 0.55,
          u.z + (Math.random() - 0.5) * u.def.radius,
          0,
          1.4,
          0,
          0x9dff4a,
          0.08,
          0.55,
          -1.5,
          false
        );
      }
      if (u.infectedTimer <= 0) {
        u.infectedByTeam = null;
        if (u.model?.parts.infectRing) u.model.parts.infectRing.visible = false;
      }
    }

    // --- ROMAN LEGION SHIELD WALL CHECK (fast spatial grid lookup) ---
    if (u.type === 'roman') {
      let foundAlly = false;
      this.forEachNearby(u.x, u.z, 3.3, (other) => {
        if (!foundAlly && other.id !== u.id && other.team === u.team && other.type === 'roman') {
          foundAlly = true;
        }
      });
      u.shieldWallActive = foundAlly;
    }

    // --- RAT RAPID REPRODUCTION ---
    if (u.type === 'rat' && enemyUnits.length > 0 && u.fleeTimer <= 0) {
      u.reproduceTimer -= dt;
      if (u.reproduceTimer <= 0) {
        u.reproduceTimer = u.def.reproduceInterval * (0.85 + Math.random() * 0.35);
        if (ratCounts[u.team] < MAX_RATS_PER_TEAM && this.units.length < MAX_TOTAL_UNITS) {
          const ang = Math.random() * Math.PI * 2;
          const child = this.spawnUnit('rat', u.team, u.x + Math.cos(ang) * 0.75, u.z + Math.sin(ang) * 0.75);
          if (child) {
            ratCounts[u.team]++;
            this.stats.ratsBorn++;
            this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.35, u.z, 0xff9ec7, 5);
            this.effects.sound.playHatch();
            if (this.elapsed - this.lastRatFeed[u.team] > 6.5) {
              this.lastRatFeed[u.team] = this.elapsed;
              this.onFeedEvent(`🐀 ${TEAMS[u.team].label} Rats are multiplying rapidly!`, u.team);
            }
          }
        }
      }
    }

    // --- MORALE CHECK & FLEEING (Cornered Fury Cats & Garrisoned Tower defenders refuse to flee!) ---
    if (u.def.canFlee && !garrisonOutpost && enemyUnits.length > 0 && u.corneredFuryTimer <= 0) {
      if (u.fleeTimer > 0) {
        u.fleeTimer -= dt;
        if (u.fleeTimer <= 0) {
          u.fleeTimer = 0;
          u.rallyGrace = 3.2;
          if (u.model?.parts.panicBadge) u.model.parts.panicBadge.visible = false;
        } else {
          this.updateFleeMovement(u, enemyUnits, dt);
          return;
        }
      } else if (u.rallyGrace <= 0) {
        u.moraleCheckTimer -= dt;
        if (u.moraleCheckTimer <= 0) {
          u.moraleCheckTimer = 0.36 + Math.random() * 0.2;
          this.evaluateMorale(u);
          if (u.fleeTimer > 0) {
            this.updateFleeMovement(u, enemyUnits, dt);
            return;
          }
        }
      }
    } else if (u.fleeTimer > 0) {
      u.fleeTimer = 0;
      if (u.model?.parts.panicBadge) u.model.parts.panicBadge.visible = false;
    }

    // Handle Modern Soldier active 3-round AR-15 burst
    if (u.type === 'soldier' && u.burstLeft > 0) {
      u.burstTimer -= dt;
      if (u.burstTimer <= 0) {
        const tgt = u.burstTargetIsNest
          ? this.nests.find((n) => n.id === u.burstTargetId && n.alive)
          : u.burstTargetIsOutpost
          ? this.terrain.find((t) => t.id === u.burstTargetId && t.alive && t.type === 'outpost')
          : this.units.find((e) => e.id === u.burstTargetId && e.alive && e.burrowState !== 'digging' && !e.garrisonOutpostId);
        if (tgt) {
          this.fireSoldierBullet(u, tgt, u.burstTargetIsNest, u.burstTargetIsOutpost);
        }
        u.burstLeft--;
        u.burstTimer = u.def.burstInterval;
      }
    }

    // Ant Colony Foraging Behavior
    if (u.type === 'ant') {
      const handled = this.updateAntForaging(u, dt, foragingCounts, antTotals);
      if (handled) return;
    }

    if (enemyUnits.length === 0 && enemyNests.length === 0 && enemyOutposts.length === 0) {
      // Clear any leftover battle panic/burn/red-eye states and celebrate!
      u.fleeTimer = 0;
      u.burnTimer = 0;
      if (u.model?.parts.panicBadge) u.model.parts.panicBadge.visible = false;
      if (u.model?.parts.fireAura) u.model.parts.fireAura.visible = false;
      if (u.type === 'rat') u.redEyesActive = false;
      u.walkPhase += dt * 11;
      return;
    }

    // --- OUTPOST BOARDING: Eligible ranged units (no Tanks/Cyclops!) rush nearby friendly/empty Outposts for 2x range! ---
    // Units recently ordered to sally out (outpostCooldown > 0) stay on the ground to attack instead of re-boarding!
    if (!garrisonOutpost && u.outpostCooldown <= 0 && this.canUseOutpost(u) && this.nav.outposts.length > 0 && u.fleeTimer <= 0) {
      // Keep at least a portion of our team on the ground if all enemies are out of Outpost range!
      let otherGroundAllies = 0;
      for (let i = 0; i < allies.length; i++) {
        if (allies[i].id !== u.id && !allies[i].garrisonOutpostId) otherGroundAllies++;
      }

      let bestOutpost = null;
      let bestODist = 18.0;
      for (let i = 0; i < this.nav.outposts.length; i++) {
        const op = this.nav.outposts[i];
        if (!op.alive || op.occupants.length >= (op.def.maxOccupants || 10)) continue;
        if (op.owner && op.owner !== u.team) continue;
        // If no other ground allies remain, only board if an enemy is actually within 2x range of this Outpost!
        if (otherGroundAllies === 0) {
          const maxR = u.def.attackRange * 2.0 + 2.0;
          let enemyInReach = false;
          for (let j = 0; j < enemyUnits.length; j++) {
            if (!enemyUnits[j].garrisonOutpostId && Math.hypot(enemyUnits[j].x - op.x, enemyUnits[j].z - op.z) <= maxR) {
              enemyInReach = true;
              break;
            }
          }
          if (!enemyInReach) {
            for (let j = 0; j < enemyOutposts.length; j++) {
              if (Math.hypot(enemyOutposts[j].x - op.x, enemyOutposts[j].z - op.z) <= maxR) {
                enemyInReach = true;
                break;
              }
            }
          }
          if (!enemyInReach) continue;
        }
        const d = Math.hypot(op.x - u.x, op.z - u.z);
        if (d < bestODist) {
          bestODist = d;
          bestOutpost = op;
        }
      }
      if (bestOutpost) {
        let immediateThreat = false;
        this.forEachNearby(u.x, u.z, 3.4, (other) => {
          if (other.team !== u.team && !other.garrisonOutpostId) immediateThreat = true;
        });
        if (!immediateThreat) {
          if (bestODist <= bestOutpost.radius + 1.45) {
            if (this.tryBoardOutpost(u, bestOutpost)) {
              garrisonOutpost = bestOutpost;
            }
          } else {
            const oSteer = this.nav.getPointSteer(u.x, u.z, bestOutpost.x, bestOutpost.z);
            const oMult = this.getTerrainMoveMultiplier(u, dt);
            u.x += oSteer.x * u.def.speed * oMult * dt;
            u.z += oSteer.z * u.def.speed * oMult * dt;
            u.facing = lerpAngle(u.facing, Math.atan2(oSteer.x, oSteer.z), Math.min(1, dt * 10));
            u.walkPhase += dt * 10 * oMult;
            return;
          }
        }
      }
    }

    // --- CAT SKITTISH & CORNERED FURY BEHAVIOR ---
    // Cats stay skittish around giants when smaller prey exists (and make brief dart-backs with cooldown),
    // but NEVER get trapped in an endless wide circle around a Cyclops/Giant — they pounce in & unleash Cornered Fury!
    if (u.type === 'cat' && enemyUnits.length > 0) {
      let closeEnemies = 0;
      let bigThreat = null;
      let bigThreatDist = Infinity;
      let closestDist = Infinity;
      let hasSmallerPrey = false;

      for (const e of enemyUnits) {
        if (e.garrisonOutpostId) continue;
        const d = Math.hypot(e.x - u.x, e.z - u.z);
        const edgeDist = Math.max(0, d - e.def.radius);
        if (edgeDist < 2.8) closeEnemies++;
        if (edgeDist < closestDist) closestDist = edgeDist;
        if (e.def.power < 6) {
          hasSmallerPrey = true;
        } else if (edgeDist < 4.4 && edgeDist < bigThreatDist) {
          bigThreatDist = edgeDist;
          bigThreat = e;
        }
      }

      const nearEdge = Math.abs(u.x) > ARENA.HALF_W - 4.5 || Math.abs(u.z) > ARENA.HALF_D - 4.0;
      if (closestDist < 2.3 && (nearEdge || u.hp < u.maxHp * 0.78 || closeEnemies >= 2 || !hasSmallerPrey)) {
        if (u.corneredFuryTimer <= 0) {
          u.corneredFuryTimer = 3.6;
          u.catSkittishTimer = 0;
          this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.6, u.z, 0xffd24c, 6);
        }
      } else if (u.corneredFuryTimer <= 0 && bigThreat && hasSmallerPrey) {
        // Only dart skittishly away from a giant when there is smaller prey to hunt, with a clean cooldown!
        if (u.catSkittishTimer <= 0 && u.catSkittishCooldown <= 0 && bigThreatDist < 4.0 && bigThreatDist > 1.4) {
          u.catSkittishTimer = 0.85;
          u.catSkittishCooldown = 4.2;
        }
        if (u.catSkittishTimer > 0) {
          const dx = u.x - bigThreat.x;
          const dz = u.z - bigThreat.z;
          const d = Math.hypot(dx, dz) || 1;
          const strafe = (u.id % 2 === 0 ? 1 : -1) * 0.35;
          const rawX = dx / d - (dz / d) * strafe;
          const rawZ = dz / d + (dx / d) * strafe;
          const rLen = Math.hypot(rawX, rawZ) || 1;
          const safe = this.nav.getSafeRetreatDir(u.x, u.z, rawX / rLen, rawZ / rLen, u.team);
          const catMult = this.getTerrainMoveMultiplier(u, dt);
          u.x += safe.x * u.def.speed * 0.95 * catMult * dt;
          u.z += safe.z * u.def.speed * 0.95 * catMult * dt;
          u.facing = lerpAngle(u.facing, Math.atan2(safe.x, safe.z), Math.min(1, dt * 12));
          u.walkPhase += dt * 15 * catMult;
          return;
        }
      }
    }

    // Target acquisition with throttled re-scan & terrain/tactical awareness
    u.retargetTimer -= dt;
    let target = null;
    let targetIsNest = u.targetIsNest;
    let targetIsOutpost = u.targetIsOutpost;

    if (u.targetId !== null && u.retargetTimer > 0) {
      if (targetIsNest) {
        target = enemyNests.find((n) => n.id === u.targetId) || null;
      } else if (targetIsOutpost) {
        target = enemyOutposts.find((op) => op.id === u.targetId) || null;
      } else {
        target = enemyUnits.find((e) => e.id === u.targetId && !e.garrisonOutpostId) || null;
      }
    }

    if (!target) {
      u.retargetTimer = 0.24 + Math.random() * 0.14;
      let bestScore = Infinity;
      targetIsNest = false;
      targetIsOutpost = false;

      const isDirectFire = u.type === 'soldier' || u.type === 'terminator' || u.type === 'flamethrower';
      const isFlanker = u.type === 'unicorn' || u.type === 'bush_baby' || u.type === 'cat';
      const isArcing = u.type === 'elf_archer' || u.type === 'mage' || u.type === 'roman_spearman' || u.type === 'tank' || u.type === 'cyclops';
      const isSiegeBreaker =
        u.type === 'tank' || u.type === 'cyclops' || u.type === 'mage' || u.type === 'elephant' || u.type === 'trex' || u.type === 'ape' || u.type === 'terminator';
      const rangeMult = garrisonOutpost ? (garrisonOutpost.def.rangeMult || 2.0) : 1.0;

      const scoreEnemy = (e) => {
        if (e.garrisonOutpostId) return Infinity;
        const dist = Math.hypot(e.x - u.x, e.z - u.z);
        let score = dist;
        if (u.type === 'cat') {
          if (e.type === 'rat' || e.type === 'ant') score *= 0.6;
          else if (e.def.power >= 6) score *= 1.65; // Prefer nimble prey first when available, still attack giants if closest/alone!
        }
        // Garrisoned Outpost defenders prioritize threatening siege units & foes rushing their tower base!
        if (garrisonOutpost) {
          const nearTower = Math.hypot(e.x - garrisonOutpost.x, e.z - garrisonOutpost.z) < 8.5;
          const isThreatSiege = e.type === 'tank' || e.type === 'cyclops' || e.type === 'elephant' || e.type === 'trex' || e.type === 'mage';
          if (nearTower || isThreatSiege) score *= 0.6;
        }
        // Flankers & cavalry hunt exposed ranged backliners!
        if (
          isFlanker &&
          dist < 22 &&
          (e.type === 'elf_archer' || e.type === 'mage' || e.type === 'soldier' || e.type === 'flamethrower')
        ) {
          score *= 0.72;
        }
        // Ground ranged units prefer targets outside enemy Outpost 2x kill-zones when possible
        if (!garrisonOutpost && (isDirectFire || u.type === 'elf_archer' || u.type === 'mage' || u.type === 'roman_spearman')) {
          if (this.nav.getEnemyOutpostThreat(u.team, e.x, e.z)) score *= 1.25;
        }
        // Wall-aware target priority: ground direct-fire & melee units strongly prefer foes with clear LOS
        if (this.nav.hasWalls && !isArcing && !garrisonOutpost && dist < 24) {
          const walled = this.nav.hasWallBetween(u.x, u.z, e.x, e.z);
          if (walled) score *= isDirectFire ? 1.85 : 1.55;
          else if (isDirectFire && dist <= u.def.attackRange * rangeMult + 1.5) score *= 0.62;
        }
        if (e.id === u.targetId) score *= 0.85;
        return score;
      };

      // Fast path: check nearby enemies in spatial grid first (within 11u) before scanning whole map!
      if (!garrisonOutpost) {
        this.forEachNearby(u.x, u.z, 11.0, (e) => {
          if (e.team === u.team || e.garrisonOutpostId) return;
          const score = scoreEnemy(e);
          if (score < bestScore) {
            bestScore = score;
            target = e;
            targetIsNest = false;
            targetIsOutpost = false;
          }
        });
      }

      // Fallback full scan if no nearby exposed enemies (or if perched in an Outpost with 2x sniper range!)
      if (!target) {
        for (const e of enemyUnits) {
          if (e.garrisonOutpostId) continue;
          const score = scoreEnemy(e);
          if (score < bestScore) {
            bestScore = score;
            target = e;
            targetIsNest = false;
            targetIsOutpost = false;
          }
        }
      }

      // Enemy-occupied Outposts: top priority for siege/heavy breakers (0.58x) & counter-sniping towers (0.78x)!
      for (const op of enemyOutposts) {
        const dist = Math.hypot(op.x - u.x, op.z - u.z);
        const weight = isSiegeBreaker ? 0.58 : garrisonOutpost ? 0.78 : 0.92;
        const score = dist * weight;
        if (score < bestScore) {
          bestScore = score;
          target = op;
          targetIsNest = false;
          targetIsOutpost = true;
        }
      }

      for (const n of enemyNests) {
        const dist = Math.hypot(n.x - u.x, n.z - u.z);
        const score = enemyUnits.length > 0 ? dist * 1.25 + 1.5 : dist;
        if (score < bestScore) {
          bestScore = score;
          target = n;
          targetIsNest = true;
          targetIsOutpost = false;
        }
      }
    }

    if (!target) return;
    u.targetId = target.id;
    u.targetIsNest = targetIsNest;
    u.targetIsOutpost = targetIsOutpost;
    const targetIsStruct = targetIsNest || targetIsOutpost;

    const dx = target.x - u.x;
    const dz = target.z - u.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const nx = dx / dist;
    const nz = dz / dist;

    // Terrain movement slowdown (Lake wading & Mud bogs!)
    const terrainMult = garrisonOutpost ? 1.0 : this.getTerrainMoveMultiplier(u, dt);
    let stepDt = dt * terrainMult;

    // Active Incoming Projectile Evasion: sidestep arrows/spears & scatter out of shell/boulder/orb blast circles!
    if (!garrisonOutpost) {
      const evasion = this.applyProjectileEvasion(u, stepDt, dt);
      if (evasion.urgentAoE) {
        // Urgent incoming shell/boulder/arcane orb right on top of us — finish diving clear of the blast radius!
        u.facing = lerpAngle(u.facing, Math.atan2(nx, nz), Math.min(1, dt * 6));
        return;
      }
      if (evasion.evaded) {
        // Blended lateral dodge: keep advancing/attacking at slightly reduced forward step while juking sideways!
        stepDt *= 0.65;
      }
    }

    // Check whether enemies are reachable around obstacles, or walled off by a breachable Stone Wall
    const reachable = garrisonOutpost ? true : this.nav.isReachable(u.team, u.x, u.z);
    const wallSealed = !reachable && this.nav.canBreachReach(u.team, u.x, u.z);
    const outpostThreat = garrisonOutpost ? null : this.nav.getEnemyOutpostThreat(u.team, u.x, u.z);
    const inFriendlyFort = garrisonOutpost ? false : this.isInFriendlyFort(u);
    const advance = garrisonOutpost
      ? { x: nx, z: nz }
      : this.computeTacticalAdvance(u, target, targetIsStruct, nx, nz, dist, !wallSealed, outpostThreat);

    const turnRate = u.type === 'tank' ? 3.2 : 10.0;
    const targetAngle = Math.atan2(nx, nz);
    const moveAngle = Math.atan2(advance.x, advance.z);

    // Rats ignite vivid RED eyes whenever closing in or attacking!
    if (u.type === 'rat') {
      u.redEyesActive = dist < 3.0 || u.attackAnim > 0.05;
    }

    const targetRadius = targetIsStruct ? target.radius : target.def.radius;
    const rangeMult = garrisonOutpost ? (garrisonOutpost.def.rangeMult || 2.0) : 1.0;
    const effectiveRange = u.def.attackRange * rangeMult + targetRadius * 0.85;

    // 2-Stage Universal Anti-Stuck Failsafe:
    //  - Stage 1 (1.2s stalled): Unstuck Bypass steering (+18% speed, direct flow field)
    //  - Stage 2 (still stalled): Temporary Phase-Release (1.75s) freeing unit from Outpost/Tree/Wall/Fort/crowd pinch traps!
    if (!garrisonOutpost && dist > effectiveRange * 0.96 && u.jetpackFlightY <= 0.5) {
      if (Math.hypot(u.x - u.stuckAnchorX, u.z - u.stuckAnchorZ) >= 1.2) {
        u.stuckAnchorX = u.x;
        u.stuckAnchorZ = u.z;
        u.stuckTimer = 0;
        u.stuckPhaseCount = 0;
      } else {
        u.stuckTimer += dt;
        if (u.stuckTimer >= 1.2) {
          u.stuckTimer = 0;
          u.stuckAnchorX = u.x;
          u.stuckAnchorZ = u.z;
          u.stuckPhaseCount = (u.stuckPhaseCount || 0) + 1;
          if (u.stuckPhaseCount >= 2) {
            u.phaseReleaseTimer = 1.75;
            u.unstuckTimer = 1.75;
            u.stuckPhaseCount = 0;
          } else {
            u.unstuckTimer = 1.5;
          }
        }
      }
    } else {
      u.stuckTimer = 0;
      u.stuckPhaseCount = 0;
      u.stuckAnchorX = u.x;
      u.stuckAnchorZ = u.z;
    }
    if (u.phaseReleaseTimer > 0) stepDt *= 1.28;
    else if (u.unstuckTimer > 0) stepDt *= 1.18;

    // Helper: face move direction when marching, or face target when firing/engaging
    const faceDir = (ang) => {
      u.facing = lerpAngle(u.facing, ang, Math.min(1, dt * turnRate));
    };

    // --- RANGED SNIPER: ELF ARCHER (2x Range in Outpost! Uses Forts & evades enemy Outpost fire!) ---
    if (u.type === 'elf_archer') {
      if (garrisonOutpost) {
        faceDir(targetAngle);
      } else {
        const behindWallCover = this.nav.hasWalls && this.nav.hasWallBetween(u.x, u.z, target.x, target.z);
        if (!targetIsStruct && dist < u.def.kiteRange && !behindWallCover) {
          const safe = this.nav.getSafeRetreatDir(u.x, u.z, -nx, -nz, u.team);
          u.x += safe.x * u.def.speed * 0.8 * stepDt;
          u.z += safe.z * u.def.speed * 0.8 * stepDt;
          faceDir(targetAngle);
          u.walkPhase += stepDt * 11;
        } else if (dist > effectiveRange * 0.92) {
          u.x += advance.x * u.def.speed * stepDt;
          u.z += advance.z * u.def.speed * stepDt;
          faceDir(moveAngle);
          u.walkPhase += stepDt * 11;
        } else if (
          !this.tryRangedTacticalReposition(u, target, targetIsOutpost, dist, effectiveRange, stepDt, faceDir, targetAngle, outpostThreat, inFriendlyFort)
        ) {
          faceDir(targetAngle);
        }
      }
      if (dist <= effectiveRange && u.attackTimer <= 0) {
        this.fireElfArrow(u, target, targetIsNest, targetIsOutpost);
        this.hotspots.push({ x: target.x, z: target.z, weight: 1.3 });
      }
      return;
    }

    // --- RANGED EXPLOSIVE CASTER: MAGE (2x Range in Outpost! Uses Forts & evades enemy Outpost fire!) ---
    if (u.type === 'mage') {
      if (garrisonOutpost) {
        faceDir(targetAngle);
      } else {
        const behindWallCover = this.nav.hasWalls && this.nav.hasWallBetween(u.x, u.z, target.x, target.z);
        if (!targetIsStruct && dist < u.def.kiteRange && !behindWallCover) {
          const safe = this.nav.getSafeRetreatDir(u.x, u.z, -nx, -nz, u.team);
          u.x += safe.x * u.def.speed * 0.72 * stepDt;
          u.z += safe.z * u.def.speed * 0.72 * stepDt;
          faceDir(targetAngle);
          u.walkPhase += stepDt * 8;
        } else if (dist > effectiveRange * 0.9) {
          // If completely walled off & out of enemy range, blast the blocking wall to open a breach!
          const breachWall = wallSealed ? this.nav.findBreachWall(u.team, u.x, u.z) : null;
          if (breachWall) {
            const wDist = Math.hypot(breachWall.x - u.x, breachWall.z - u.z);
            if (wDist <= u.def.attackRange + breachWall.radius) {
              faceDir(Math.atan2(breachWall.x - u.x, breachWall.z - u.z));
              if (u.attackTimer <= 0) {
                this.castMageOrb(u, breachWall, true);
                this.hotspots.push({ x: breachWall.x, z: breachWall.z, weight: 2.2 });
              }
              return;
            }
          }
          u.x += advance.x * u.def.speed * stepDt;
          u.z += advance.z * u.def.speed * stepDt;
          faceDir(moveAngle);
          u.walkPhase += stepDt * 8.5;
        } else if (
          !this.tryRangedTacticalReposition(u, target, targetIsOutpost, dist, effectiveRange, stepDt, faceDir, targetAngle, outpostThreat, inFriendlyFort)
        ) {
          faceDir(targetAngle);
        }
      }
      if (dist <= effectiveRange && u.attackTimer <= 0) {
        this.castMageOrb(u, target, targetIsStruct);
        this.hotspots.push({ x: target.x, z: target.z, weight: 2.5 });
      }
      return;
    }

    // --- HYBRID TACTICAL SKIRMISHER / CHARGER: ROMAN SPEARMAN ---
    // Decides dynamically between mid-range javelin volleys and aggressive melee spear charges:
    //  - When facing rival ranged units/Outposts (especially when out-ranged or losing a ranged trade),
    //    most of the squad sprints forward (+24% charge speed) hurling spears on the run before skewering foes in melee,
    //    while a reserve portion gives covering javelin fire (and charges in too if damaged)!
    if (u.type === 'roman_spearman') {
      const meleeDist = u.def.meleeRange + targetRadius * 0.85;
      const wallBetween = !garrisonOutpost && this.nav.hasWalls && this.nav.hasWallBetween(u.x, u.z, target.x, target.z);

      // Melee spear thrust whenever up close!
      if (!garrisonOutpost && dist <= meleeDist && !wallBetween) {
        faceDir(targetAngle);
        this.hotspots.push({ x: (u.x + target.x) * 0.5, z: (u.z + target.z) * 0.5, weight: 1.5 });
        if (u.attackTimer <= 0) {
          u.attackTimer = u.def.meleeCooldown;
          u.attackAnim = 1.0;
          if (targetIsNest) this.damageNest(target, u.def.damage * 1.15, u);
          else if (targetIsOutpost) this.damageTerrain(target, u.def.damage * 1.25, false);
          else {
            const mult = u.def.multipliers[target.type] || 1;
            this.damageUnit(target, u.def.damage * mult, u, nx, nz, u.def.knockback);
            this.effects.sound.playMeleeHit(true);
          }
        }
        return;
      }

      // Tactical decision: charge into melee vs hold mid-range skirmish line
      const targetIsRanged =
        targetIsOutpost ||
        (!targetIsStruct &&
          (target.type === 'elf_archer' ||
            target.type === 'mage' ||
            target.type === 'soldier' ||
            target.type === 'terminator' ||
            target.type === 'flamethrower' ||
            target.type === 'tank' ||
            target.type === 'roman_spearman'));
      const outRanged =
        Boolean(outpostThreat) ||
        (!targetIsStruct && target.def.attackRange > u.def.attackRange + 0.4);
      const hurtInShootout = u.hp < u.maxHp * 0.75;

      // Split squad tactically against ranged foes: ~60-75% charge in while ~25-40% throw covering volleys!
      const isAssaultRole = outRanged ? u.id % 4 !== 0 : u.id % 5 < 3;
      const wantsMeleeCharge =
        !garrisonOutpost &&
        !wallBetween &&
        (dist <= 5.2 ||
          (targetIsRanged && (isAssaultRole || hurtInShootout)) ||
          (outRanged && hurtInShootout));

      if (!garrisonOutpost && wantsMeleeCharge) {
        // Sprint aggressively into melee (+24% battle-charge speed) & hurl a running spear on the way in!
        const chargeSpeed = u.def.speed * 1.24;
        u.x += advance.x * chargeSpeed * stepDt;
        u.z += advance.z * chargeSpeed * stepDt;
        faceDir(moveAngle);
        u.walkPhase += stepDt * 13.5;

        if (dist <= effectiveRange && dist > meleeDist + 1.4 && u.attackTimer <= 0) {
          this.throwRomanSpear(u, target, targetIsNest, targetIsOutpost);
          this.hotspots.push({ x: target.x, z: target.z, weight: 1.5 });
        }
        return;
      }

      // Skirmisher mode: advance into javelin range, use Forts / evade Outpost fire, and hurl spears
      if (!garrisonOutpost && dist > effectiveRange * 0.88) {
        u.x += advance.x * u.def.speed * stepDt;
        u.z += advance.z * u.def.speed * stepDt;
        faceDir(moveAngle);
        u.walkPhase += stepDt * 10;
      } else if (
        garrisonOutpost ||
        !this.tryRangedTacticalReposition(u, target, targetIsOutpost, dist, effectiveRange, stepDt, faceDir, targetAngle, outpostThreat, inFriendlyFort)
      ) {
        faceDir(targetAngle);
      }
      if (dist <= effectiveRange && u.attackTimer <= 0) {
        this.throwRomanSpear(u, target, targetIsNest, targetIsOutpost);
        this.hotspots.push({ x: target.x, z: target.z, weight: 1.4 });
      }
      return;
    }

    // --- RELENTLESS CYBERNETIC JUGGERNAUT: AI MURDERBOT (2x Plasma Range in Outpost + Short Jetpack Flight!) ---
    if (u.type === 'terminator') {
      const isAirborne = u.jetpackFlightY > 0.6;
      const meleeDist = u.def.meleeRange + targetRadius * 0.85;
      const wallBlocking =
        !garrisonOutpost && !isAirborne && this.nav.hasWalls ? this.findWallBlockingShot(u.x, u.z, target.x, target.z) : null;

      // Ignite short Jetpack Flight (~3.4s real / 1.35s sim, 5.5s sim cooldown) to soar over walls/lakes/crowds!
      if (
        !garrisonOutpost &&
        u.jetpackTimer <= 0 &&
        u.jetpackCooldown <= 0 &&
        (wallBlocking || wallSealed || dist > 6.5 || (dist < 3.0 && u.hp < u.maxHp * 0.65))
      ) {
        u.jetpackTimer = 1.35;
        u.jetpackCooldown = 5.4 + Math.random() * 1.4;
        this.effects.spawnRingPulse(u.x, u.z, 0x38d9ff, 1.9);
        this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.35, u.z, 0x38d9ff, 6);
        this.effects.sound.playJetpack();
      }

      if (!garrisonOutpost && !isAirborne && !wallBlocking && dist <= meleeDist) {
        faceDir(targetAngle);
        if (u.attackTimer <= 0) {
          u.attackTimer = u.def.attackCooldown;
          u.attackAnim = 1.0;
          if (targetIsNest) this.damageNest(target, u.def.meleeDamage * 1.2, u);
          else if (targetIsOutpost) this.damageTerrain(target, u.def.meleeDamage * 1.25, true);
          else {
            const mult = u.def.multipliers[target.type] || 1;
            this.damageUnit(target, u.def.meleeDamage * mult, u, nx, nz, u.def.knockback * 1.6, { isExplosive: true });
          }
        }
        return;
      }

      if (isAirborne) {
        // Soar fast directly over obstacles & ground crowds while firing down with plasma (exposed & vulnerable in sky!)
        const flySpeed = u.def.speed * 1.68;
        const desiredFlyDist = 7.5;
        if (dist > desiredFlyDist) {
          u.x += nx * flySpeed * dt;
          u.z += nz * flySpeed * dt;
        } else {
          // Strafe overhead around target while raining down plasma!
          const side = u.id % 2 === 0 ? 1 : -1;
          u.x += (-nz * side * 0.78 + nx * 0.22) * flySpeed * dt;
          u.z += (nx * side * 0.78 + nz * 0.22) * flySpeed * dt;
        }
        faceDir(targetAngle);
        if (dist <= effectiveRange * 1.15 && u.attackTimer <= 0) {
          this.fireTerminatorPlasma(u, target, targetIsNest, targetIsOutpost);
          this.hotspots.push({ x: (u.x + target.x) * 0.5, z: (u.z + target.z) * 0.5, weight: 2.5 });
        }
        return;
      }

      // Advance smoothly around walls/hazards; if wall-sealed, melt the blocking breach wall!
      if (!garrisonOutpost && wallSealed) {
        const breachWall = this.nav.findBreachWall(u.team, u.x, u.z);
        if (breachWall) {
          const wdx = breachWall.x - u.x;
          const wdz = breachWall.z - u.z;
          const wDist = Math.hypot(wdx, wdz) || 0.001;
          if (wDist > 6.5) {
            u.x += advance.x * u.def.speed * stepDt;
            u.z += advance.z * u.def.speed * stepDt;
            faceDir(moveAngle);
            u.walkPhase += stepDt * 8.5;
          } else {
            faceDir(Math.atan2(wdx, wdz));
          }
          if (wDist <= u.def.attackRange && u.attackTimer <= 0) {
            u.attackTimer = u.def.attackCooldown;
            u.attackAnim = 1.0;
            if (u.model?.parts.muzzleFlash) u.model.parts.muzzleFlash.visible = true;
            const sx = u.x + Math.sin(u.facing) * 0.88;
            const sz = u.z + Math.cos(u.facing) * 0.88;
            const sy = getTerrainHeight(u.x, u.z) + 1.02;
            const wy = getTerrainHeight(breachWall.x, breachWall.z) + 0.9;
            this.effects.spawnPlasmaBeam(sx, sy, sz, breachWall.x, wy, breachWall.z);
            this.damageTerrain(breachWall, u.def.damage * 1.15, true);
            this.hotspots.push({ x: breachWall.x, z: breachWall.z, weight: 2.0 });
          }
          return;
        }
      }

      if (garrisonOutpost) {
        faceDir(targetAngle);
      } else if (dist > meleeDist * 0.95 || wallBlocking) {
        u.x += advance.x * u.def.speed * stepDt;
        u.z += advance.z * u.def.speed * stepDt;
        faceDir(wallBlocking ? moveAngle : targetAngle);
        u.walkPhase += stepDt * 8.5;
      }
      if (!wallBlocking && dist <= effectiveRange && u.attackTimer <= 0) {
        this.fireTerminatorPlasma(u, target, targetIsNest, targetIsOutpost);
        this.hotspots.push({ x: (u.x + target.x) * 0.5, z: (u.z + target.z) * 0.5, weight: 2.2 });
      }
      return;
    }

    // --- RANGED: MODERN SOLDIER (2x AR-15 Range in Outpost! Uses Forts & evades Outpost fire!) ---
    if (u.type === 'soldier') {
      const wallBlocking = !garrisonOutpost && this.nav.hasWalls ? this.findWallBlockingShot(u.x, u.z, target.x, target.z) : null;

      if (garrisonOutpost) {
        faceDir(targetAngle);
      } else if (!wallBlocking && !targetIsStruct && dist < u.def.kiteRange) {
        const safe = this.nav.getSafeRetreatDir(u.x, u.z, -nx, -nz, u.team);
        u.x += safe.x * u.def.speed * 0.78 * stepDt;
        u.z += safe.z * u.def.speed * 0.78 * stepDt;
        faceDir(targetAngle);
        u.walkPhase += stepDt * 9;
      } else if (dist > effectiveRange * 0.92 || (wallBlocking && reachable)) {
        u.x += advance.x * u.def.speed * stepDt;
        u.z += advance.z * u.def.speed * stepDt;
        faceDir(moveAngle);
        u.walkPhase += stepDt * 10;
      } else if (
        !this.tryRangedTacticalReposition(u, target, targetIsOutpost, dist, effectiveRange, stepDt, faceDir, targetAngle, outpostThreat, inFriendlyFort)
      ) {
        faceDir(targetAngle);
      }

      // If completely walled off & target is out of range, advance and help chip the blocking breach wall
      if (!garrisonOutpost && wallSealed) {
        const breachWall = this.nav.findBreachWall(u.team, u.x, u.z);
        if (breachWall) {
          const wdx = breachWall.x - u.x;
          const wdz = breachWall.z - u.z;
          const wDist = Math.hypot(wdx, wdz) || 0.001;
          if (wDist > 7.0) {
            u.x += advance.x * u.def.speed * stepDt;
            u.z += advance.z * u.def.speed * stepDt;
            faceDir(moveAngle);
            u.walkPhase += stepDt * 10;
          } else {
            faceDir(Math.atan2(wdx, wdz));
          }
          if (wDist <= u.def.attackRange && u.attackTimer <= 0) {
            u.attackTimer = u.def.attackCooldown;
            u.attackAnim = 1.0;
            const sx = u.x + Math.sin(u.facing) * 0.62;
            const sz = u.z + Math.cos(u.facing) * 0.62;
            const sy = getTerrainHeight(u.x, u.z) + 0.9;
            const wy = getTerrainHeight(breachWall.x, breachWall.z) + 0.85;
            this.effects.spawnTracer(sx, sy, sz, breachWall.x, wy, breachWall.z);
            this.damageTerrain(breachWall, u.def.damage * 0.65, false);
          }
          return;
        }
      }

      // Only open fire when LOS is clear (or from elevated Outpost / if completely walled off)
      if (dist <= effectiveRange && u.attackTimer <= 0 && (!wallBlocking || !reachable)) {
        u.burstLeft = u.def.burstCount;
        u.burstTimer = 0;
        u.burstTargetId = target.id;
        u.burstTargetIsNest = targetIsNest;
        u.burstTargetIsOutpost = targetIsOutpost;
        u.attackTimer = u.def.attackCooldown;
        this.hotspots.push({ x: (u.x + target.x) * 0.5, z: (u.z + target.z) * 0.5, weight: 1.1 });
      }
      return;
    }

    // --- RANGED AoE: WWII FLAMETHROWER (2x Flame Range in Outpost! Uses Forts & evades Outpost fire!) ---
    if (u.type === 'flamethrower') {
      const wallBlocking = !garrisonOutpost && this.nav.hasWalls ? this.findWallBlockingShot(u.x, u.z, target.x, target.z) : null;

      if (garrisonOutpost) {
        faceDir(targetAngle);
      } else if (!wallBlocking && !targetIsStruct && dist < u.def.kiteRange) {
        const safe = this.nav.getSafeRetreatDir(u.x, u.z, -nx, -nz, u.team);
        u.x += safe.x * u.def.speed * 0.65 * stepDt;
        u.z += safe.z * u.def.speed * 0.65 * stepDt;
        faceDir(targetAngle);
        u.walkPhase += stepDt * 8;
      } else if (dist > effectiveRange * 0.86 || (wallBlocking && reachable)) {
        u.x += advance.x * u.def.speed * stepDt;
        u.z += advance.z * u.def.speed * stepDt;
        faceDir(moveAngle);
        u.walkPhase += stepDt * 9.5;
      } else if (
        !this.tryRangedTacticalReposition(u, target, targetIsOutpost, dist, effectiveRange, stepDt, faceDir, targetAngle, outpostThreat, inFriendlyFort)
      ) {
        faceDir(targetAngle);
      }

      if (dist <= effectiveRange && u.attackTimer <= 0 && !wallBlocking) {
        this.fireFlamethrowerCone(u, nx, nz, enemyUnits, enemyNests, rangeMult);
        this.hotspots.push({ x: (u.x + target.x) * 0.5, z: (u.z + target.z) * 0.5, weight: 1.8 });
      }
      return;
    }

    // --- RANGED ARMORED: TANK (Sieges enemy Outposts, uses Forts, arcs HE shells & blasts walls!) ---
    if (u.type === 'tank') {
      const behindWallCover = this.nav.hasWalls && this.nav.hasWallBetween(u.x, u.z, target.x, target.z);
      if (!targetIsStruct && dist < u.def.minRange && !behindWallCover) {
        const safe = this.nav.getSafeRetreatDir(u.x, u.z, -nx, -nz, u.team);
        u.x += safe.x * u.def.speed * 0.55 * stepDt;
        u.z += safe.z * u.def.speed * 0.55 * stepDt;
        faceDir(Math.atan2(-safe.x, -safe.z));
        u.turretAngle = lerpAngle(u.turretAngle, targetAngle, Math.min(1, dt * 6.5));
        u.walkPhase += stepDt * 5;
      } else if (dist > effectiveRange * 0.88) {
        const breachWall = wallSealed ? this.nav.findBreachWall(u.team, u.x, u.z) : null;
        if (breachWall) {
          const wDist = Math.hypot(breachWall.x - u.x, breachWall.z - u.z);
          if (wDist <= u.def.attackRange) {
            u.turretAngle = lerpAngle(u.turretAngle, Math.atan2(breachWall.x - u.x, breachWall.z - u.z), Math.min(1, dt * 6.5));
            if (u.attackTimer <= 0) {
              this.fireTankShell(u, breachWall.x, breachWall.z);
              this.hotspots.push({ x: breachWall.x, z: breachWall.z, weight: 2.6 });
            }
            return;
          }
        }
        u.x += advance.x * u.def.speed * stepDt;
        u.z += advance.z * u.def.speed * stepDt;
        faceDir(moveAngle);
        u.turretAngle = lerpAngle(u.turretAngle, targetAngle, Math.min(1, dt * 6.5));
        u.walkPhase += stepDt * 6;
      } else {
        this.tryRangedTacticalReposition(u, target, targetIsOutpost, dist, effectiveRange, stepDt, faceDir, targetAngle, outpostThreat, inFriendlyFort);
        faceDir(targetAngle);
        u.turretAngle = lerpAngle(u.turretAngle, targetAngle, Math.min(1, dt * 6.5));
      }
      if (dist <= effectiveRange && u.attackTimer <= 0) {
        this.fireTankShell(u, target.x, target.z);
        this.hotspots.push({ x: target.x, z: target.z, weight: 2.8 });
      }
      return;
    }

    // --- HYBRID GIANT: CYCLOPS (No Outposts allowed; smashes/boulders sealed walls & enemy Outposts!) ---
    if (u.type === 'cyclops') {
      const meleeDist = u.def.meleeRange + targetRadius * 0.9;
      const wallBetween = this.nav.hasWalls && this.nav.hasWallBetween(u.x, u.z, target.x, target.z);

      if (dist <= meleeDist && !wallBetween) {
        faceDir(targetAngle);
        if (u.attackTimer > 0.4 && u.throwAnim <= 0.1) {
          u.attackTimer = Math.min(u.attackTimer, 0.35);
        }
        this.hotspots.push({ x: (u.x + target.x) * 0.5, z: (u.z + target.z) * 0.5, weight: 3.4 });
        if (u.attackTimer <= 0) {
          this.performCyclopsClubCleave(u, target, targetIsNest, targetIsOutpost, enemyUnits, enemyNests, nx, nz);
        }
        return;
      }

      // If enemies are completely sealed behind a wall, smash or hurl boulders at the blocking wall!
      if (wallSealed) {
        const breachWall = this.nav.findBreachWall(u.team, u.x, u.z);
        if (breachWall) {
          const wdx = breachWall.x - u.x;
          const wdz = breachWall.z - u.z;
          const wDist = Math.hypot(wdx, wdz) || 0.001;
          if (wDist <= u.def.meleeRange + breachWall.radius + 0.5) {
            faceDir(Math.atan2(wdx, wdz));
            if (u.attackTimer <= 0) this.performWallBreachAttack(u, breachWall);
            return;
          }
          if (dist > effectiveRange && wDist <= u.def.attackRange && u.attackTimer <= 0) {
            faceDir(Math.atan2(wdx, wdz));
            this.throwCyclopsBoulder(u, breachWall.x, breachWall.z);
            this.hotspots.push({ x: breachWall.x, z: breachWall.z, weight: 2.6 });
            return;
          }
        }
      }

      if (dist > effectiveRange * 0.85 || u.attackTimer > 0.35) {
        u.x += advance.x * u.def.speed * stepDt;
        u.z += advance.z * u.def.speed * stepDt;
        faceDir(moveAngle);
        u.walkPhase += stepDt * (u.def.speed * 2.1);
      } else {
        faceDir(targetAngle);
      }

      if (dist <= effectiveRange && u.attackTimer <= 0) {
        const leadX = targetIsStruct ? target.x : target.x + (target.moveVx || target.vx || 0) * 0.28;
        const leadZ = targetIsStruct ? target.z : target.z + (target.moveVz || target.vz || 0) * 0.28;
        this.throwCyclopsBoulder(u, leadX, leadZ);
        this.hotspots.push({ x: leadX, z: leadZ, weight: 2.8 });
      }
      return;
    }

    // --- WAR ELEPHANT: 2-SECOND STAMPEDE CHARGE (HURLS ALL UNITS FLYING!) + 10-SECOND RECHARGE TUSK HEAD-SWINGS ---
    if (u.type === 'elephant') {
      // Trigger explosive 2-second stampede charge (~0.95s sim = ~2.3s real; 4.0s sim = 10s real recharge!)
      if (
        u.elephantChargeTimer <= 0 &&
        u.elephantChargeCooldown <= 0 &&
        !wallSealed &&
        dist >= 2.8 &&
        dist <= 20.0
      ) {
        u.elephantChargeTimer = 0.95;
        u.elephantChargeCooldown = 4.0;
        u.elephantChargeDirX = advance.x;
        u.elephantChargeDirZ = advance.z;
        if (u.elephantChargeHitIds) u.elephantChargeHitIds.clear();
        u.chargeMomentum = 1.0;
        this.effects.sound.playTrumpet();
        this.effects.spawnStompWave(u.x, u.z, 3.2);
        this.recordDrama(u.x, u.z, `${TEAMS[u.team].label} Elephant Stampede!`, 3.25, u.id);
      }

      if (u.elephantChargeTimer > 0) {
        u.elephantChargeTimer = Math.max(0, u.elephantChargeTimer - dt);
        // Gently track target direction while barrelling straight ahead at 2.95x stampede speed!
        const blend = Math.min(1, dt * 1.6);
        const cx = u.elephantChargeDirX * (1 - blend) + advance.x * blend;
        const cz = u.elephantChargeDirZ * (1 - blend) + advance.z * blend;
        const cLen = Math.hypot(cx, cz) || 1;
        u.elephantChargeDirX = cx / cLen;
        u.elephantChargeDirZ = cz / cLen;

        const chargeSpeed = u.def.speed * 2.95 * terrainMult;
        u.x += u.elephantChargeDirX * chargeSpeed * dt;
        u.z += u.elephantChargeDirZ * chargeSpeed * dt;
        faceDir(Math.atan2(u.elephantChargeDirX, u.elephantChargeDirZ));
        u.walkPhase += dt * (chargeSpeed * 2.4);
        u.chargeMomentum = 1.0;

        u.stepTimer -= dt;
        if (u.stepTimer <= 0) {
          u.stepTimer = 0.16;
          this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.18, u.z, 0xd9c293, 5);
          this.cameraShake = Math.min(1, this.cameraShake + 0.14);
        }

        // HURL EVERY UNIT IN THE ELEPHANT'S PATH SKYWARD & FLYING!
        const pathR = u.def.radius + 2.1;
        this.forEachNearby(u.x + u.elephantChargeDirX * 0.9, u.z + u.elephantChargeDirZ * 0.9, pathR, (e) => {
          if (e.id === u.id || e.team === u.team || e.garrisonOutpostId || !e.alive) return;
          if (u.elephantChargeHitIds && u.elephantChargeHitIds.has(e.id)) return;
          if (u.elephantChargeHitIds) u.elephantChargeHitIds.add(e.id);

          const edx = e.x - u.x;
          const edz = e.z - u.z;
          const ed = Math.hypot(edx, edz) || 0.01;
          // Fling forward & outward to clear a dramatic lane through the enemy army!
          const sideSign = (u.elephantChargeDirX * edz - u.elephantChargeDirZ * edx) >= 0 ? 1 : -1;
          const fx = u.elephantChargeDirX * 0.65 - u.elephantChargeDirZ * sideSign * 0.75;
          const fz = u.elephantChargeDirZ * 0.65 + u.elephantChargeDirX * sideSign * 0.75;
          const fLen = Math.hypot(fx, fz) || 1;
          const fnx = fx / fLen;
          const fnz = fz / fLen;

          const mult = u.def.multipliers[e.type] || 1;
          this.damageUnit(e, u.def.chargeDamage * mult, u, fnx, fnz, 0, { isExplosive: true });

          // Launch EVERY unit flying violently through the air (even heavy troops & titans get knocked back!)
          if (e.alive) {
            const tossScale = e.def.corpseMass >= 6 ? 0.55 : e.def.corpseMass >= 3 ? 0.85 : 1.15;
            e.vx += fnx * 20.0 * tossScale;
            e.vz += fnz * 20.0 * tossScale;
            e.airVy = Math.max(e.airVy || 0, 9.8 * tossScale);
            e.airY = Math.max(e.airY || 0, 0.2);
          }
          this.effects.spawnHitPuff(e.x, getTerrainHeight(e.x, e.z) + 0.8, e.z, 0xffe7b3, 6);
        });

        // Smash straight through Stone Walls, Trees, Enemy Outposts & Ant Hills along the charge path!
        for (let i = this.terrain.length - 1; i >= 0; i--) {
          const t = this.terrain[i];
          if (!t.alive || (t.type !== 'wall' && t.type !== 'tree' && t.type !== 'outpost')) continue;
          if (t.type === 'outpost' && t.owner === u.team) continue;
          if (Math.hypot(t.x - u.x, t.z - u.z) <= u.def.radius + t.radius + 0.85) {
            this.damageTerrain(t, u.def.chargeDamage * 1.45 * dt * 3.0, false);
          }
        }
        for (const n of enemyNests) {
          if (n.alive && Math.hypot(n.x - u.x, n.z - u.z) <= u.def.radius + n.radius + 0.85) {
            this.damageNest(n, u.def.chargeDamage * 1.2 * dt * 3.0, u);
          }
        }
        this.hotspots.push({ x: u.x, z: u.z, weight: 3.6 });

        if (u.elephantChargeTimer <= 0) {
          u.chargeMomentum = 0;
        }
        return;
      }
      u.chargeMomentum = 0;
    }

    // --- MELEE UNITS (Ant, Cat, Rat, Ape, Bush Baby, Elephant, Roman, Unicorn, Zombie, T-Rex) ---
    // If completely walled off with no gap around the Stone Wall, actively smash the blocking wall!
    if (wallSealed && this.nav.hasWalls) {
      const breachWall = this.nav.findBreachWall(u.team, u.x, u.z);
      if (breachWall) {
        const wdx = breachWall.x - u.x;
        const wdz = breachWall.z - u.z;
        const wDist = Math.hypot(wdx, wdz) || 0.001;
        const wallReach = u.def.attackRange + breachWall.radius + 0.55;
        if (wDist <= wallReach) {
          faceDir(Math.atan2(wdx, wdz));
          if (u.attackTimer <= 0) this.performWallBreachAttack(u, breachWall);
          return;
        }
      }
    }

    const targetHighAirborne = !targetIsStruct && (target.jetpackFlightY || 0) > 1.3 && u.def.height < 2.2;
    const wallBlocksMelee =
      !targetIsOutpost &&
      this.nav.hasWalls &&
      dist <= effectiveRange + 0.5 &&
      this.nav.hasWallBetween(u.x, u.z, target.x, target.z);
    if (dist > effectiveRange || wallBlocksMelee || targetHighAirborne) {
      let moveSpeed = u.def.speed * terrainMult;
      if (u.type === 'unicorn') {
        u.chargeMomentum = Math.min(1, u.chargeMomentum + dt * 0.75);
        moveSpeed *= 1 + u.chargeMomentum * 0.34;
        if (u.chargeMomentum > 0.65 && Math.random() < dt * 7) {
          this.effects.spawnParticle(
            u.x - advance.x * 0.5,
            getTerrainHeight(u.x, u.z) + 0.18,
            u.z - advance.z * 0.5,
            -advance.x * 1.2,
            0.9,
            -advance.z * 1.2,
            0xfff5c0,
            0.09,
            0.35,
            4,
            false
          );
        }
      } else if (u.type === 'elephant') {
        // Marching between charges while tusks recharge for next 2s stampede
        u.stepTimer -= dt;
        if (u.stepTimer <= 0) {
          u.stepTimer = 0.52;
          this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.14, u.z, 0xd9c293, 3);
        }
      } else if (u.type === 'cat' && u.corneredFuryTimer > 0) {
        moveSpeed *= 1.25;
      } else if (u.type === 'bush_baby' && !wallBlocksMelee && dist <= u.def.pounceRange && u.attackTimer <= 0.15) {
        // Spring-loaded bush baby pounce boost right onto prey!
        u.vx += advance.x * 10.5;
        u.vz += advance.z * 10.5;
        u.attackAnim = 0.85;
      }
      u.x += advance.x * moveSpeed * dt;
      u.z += advance.z * moveSpeed * dt;
      faceDir(moveAngle);
      u.walkPhase += dt * (moveSpeed * 2.2);

      if (u.type === 'trex') {
        u.stepTimer -= dt;
        if (u.stepTimer <= 0) {
          u.stepTimer = 0.52;
          this.effects.spawnHitPuff(u.x, getTerrainHeight(u.x, u.z) + 0.12, u.z, 0xd9c293, 3);
        }
      }
    } else {
      faceDir(targetAngle);
      this.hotspots.push({
        x: (u.x + target.x) * 0.5,
        z: (u.z + target.z) * 0.5,
        weight: u.type === 'trex' ? 3.5 : u.type === 'ape' ? 2.5 : u.type === 'unicorn' ? 2.2 : 1.0,
      });

      if (u.attackTimer <= 0) {
        this.performMeleeAttack(u, target, targetIsNest, targetIsOutpost, allies, enemyUnits, enemyNests, nx, nz);
      }
    }
  }

  fireElfArrow(u, target, targetIsNest, targetIsOutpost = false) {
    u.attackTimer = u.def.attackCooldown;
    u.attackAnim = 1.0;
    const sx = u.x + Math.sin(u.facing) * 0.5;
    const sz = u.z + Math.cos(u.facing) * 0.5;
    const sy = getTerrainHeight(u.x, u.z) + (u.yOffset || 0) + 1.05;
    const isStruct = targetIsNest || targetIsOutpost;
    const tx = isStruct ? target.x : target.x + (target.moveVx || target.vx || 0) * 0.22;
    const tz = isStruct ? target.z : target.z + (target.moveVz || target.vz || 0) * 0.22;
    const dist = Math.hypot(tx - sx, tz - sz);
    const targetId = target.id;
    const enemyTeam = u.team === 'A' ? 'B' : 'A';

    if (!isStruct) {
      target.underRangedFireTimer = Math.max(target.underRangedFireTimer || 0, 2.0);
      target.rangedThreatX = u.x;
      target.rangedThreatZ = u.z;
    }

    this.effects.sound.playBow();
    this.effects.spawnProjectile({
      kind: 'arrow',
      team: u.team,
      dangerRadius: 1.25,
      sx,
      sy,
      sz,
      tx,
      tz,
      flightTime: THREE.MathUtils.clamp(dist / 32, 0.15, 0.72),
      arcHeight: Math.min(3.5, 0.45 + dist * 0.13),
      onImpact: (ix, iz) => {
        if (targetIsNest) {
          const n = this.nests.find((item) => item.id === targetId && item.alive);
          if (n) this.damageNest(n, u.def.damage * 0.9, u);
          this.effects.spawnHitPuff(ix, getTerrainHeight(ix, iz) + 0.5, iz, 0xfff0c4, 3);
        } else if (targetIsOutpost) {
          const op = this.terrain.find((item) => item.id === targetId && item.alive && item.type === 'outpost');
          if (op) this.damageTerrain(op, u.def.damage * 0.85, false);
          this.effects.spawnHitPuff(ix, getTerrainHeight(ix, iz) + 0.5, iz, 0xfff0c4, 3);
        } else {
          // Real spatial hit detection: units that sidestepped out of the arrow's landing spot cleanly evade it!
          let hitUnit = null;
          const primary = this.units.find((e) => e.id === targetId && e.alive && !e.garrisonOutpostId);
          const primaryHitR = primary ? (primary.type === 'ant' ? 0.36 : primary.def.radius + 0.98) : 0;
          if (primary && Math.hypot(primary.x - ix, primary.z - iz) <= primaryHitR) {
            hitUnit = primary;
          } else {
            let closestD = Infinity;
            this.forEachNearby(ix, iz, 2.2, (e) => {
              if (e.team !== enemyTeam || e.garrisonOutpostId) return;
              const d = Math.hypot(e.x - ix, e.z - iz);
              const eHitR = e.type === 'ant' ? 0.32 : e.def.radius + 0.65;
              if (d <= eHitR && d < closestD) {
                closestD = d;
                hitUnit = e;
              }
            });
          }

          // Master ranged evasion: tiny skittering Ants almost always dodge incoming arrows at the last millisecond!
          if (hitUnit && hitUnit.type === 'ant' && Math.random() < 0.86) {
            hitUnit = null;
          }

          if (hitUnit) {
            const mult = u.def.multipliers[hitUnit.type] || 1;
            const dx = hitUnit.x - sx;
            const dz = hitUnit.z - sz;
            const d = Math.hypot(dx, dz) || 1;
            this.damageUnit(hitUnit, u.def.damage * mult, u, dx / d, dz / d, u.def.knockback);
            this.effects.spawnHitPuff(ix, getTerrainHeight(ix, iz) + 0.5, iz, 0xfff0c4, 3);
          } else {
            // Arrow thudded harmlessly into the grass behind a dodging unit!
            this.effects.spawnHitPuff(ix, getTerrainHeight(ix, iz) + 0.22, iz, 0x9ec46a, 2);
          }
        }
      },
    });
  }

  throwRomanSpear(u, target, targetIsNest, targetIsOutpost = false) {
    u.attackTimer = u.def.attackCooldown;
    u.throwAnim = 1.0;
    const sx = u.x + Math.sin(u.facing) * 0.55;
    const sz = u.z + Math.cos(u.facing) * 0.55;
    const sy = getTerrainHeight(u.x, u.z) + (u.yOffset || 0) + 1.25;
    const isStruct = targetIsNest || targetIsOutpost;
    const tx = isStruct ? target.x : target.x + (target.moveVx || target.vx || 0) * 0.2;
    const tz = isStruct ? target.z : target.z + (target.moveVz || target.vz || 0) * 0.2;
    const dist = Math.hypot(tx - sx, tz - sz);
    const targetId = target.id;
    const enemyTeam = u.team === 'A' ? 'B' : 'A';

    if (!isStruct) {
      target.underRangedFireTimer = Math.max(target.underRangedFireTimer || 0, 2.0);
      target.rangedThreatX = u.x;
      target.rangedThreatZ = u.z;
    }

    this.effects.sound.playSpear();
    this.effects.spawnProjectile({
      kind: 'spear',
      team: u.team,
      dangerRadius: 1.4,
      sx,
      sy,
      sz,
      tx,
      tz,
      flightTime: THREE.MathUtils.clamp(dist / 22, 0.22, 0.78),
      arcHeight: Math.min(3.4, 0.6 + dist * 0.16),
      onImpact: (ix, iz) => {
        if (targetIsNest) {
          const n = this.nests.find((item) => item.id === targetId && item.alive);
          if (n) this.damageNest(n, u.def.throwDamage * 1.05, u);
          this.effects.spawnHitPuff(ix, getTerrainHeight(ix, iz) + 0.5, iz, 0xe2e8f0, 4);
        } else if (targetIsOutpost) {
          const op = this.terrain.find((item) => item.id === targetId && item.alive && item.type === 'outpost');
          if (op) this.damageTerrain(op, u.def.throwDamage * 0.95, false);
          this.effects.spawnHitPuff(ix, getTerrainHeight(ix, iz) + 0.5, iz, 0xe2e8f0, 4);
        } else {
          // Real spatial hit detection: agile units can sidestep incoming javelins!
          let hitUnit = null;
          const primary = this.units.find((e) => e.id === targetId && e.alive && !e.garrisonOutpostId);
          const primaryHitR = primary ? (primary.type === 'ant' ? 0.38 : primary.def.radius + 1.05) : 0;
          if (primary && Math.hypot(primary.x - ix, primary.z - iz) <= primaryHitR) {
            hitUnit = primary;
          } else {
            let closestD = Infinity;
            this.forEachNearby(ix, iz, 2.3, (e) => {
              if (e.team !== enemyTeam || e.garrisonOutpostId) return;
              const d = Math.hypot(e.x - ix, e.z - iz);
              const eHitR = e.type === 'ant' ? 0.34 : e.def.radius + 0.75;
              if (d <= eHitR && d < closestD) {
                closestD = d;
                hitUnit = e;
              }
            });
          }

          // Master ranged evasion: tiny skittering Ants almost always dodge thrown spears!
          if (hitUnit && hitUnit.type === 'ant' && Math.random() < 0.85) {
            hitUnit = null;
          }

          if (hitUnit) {
            const mult = u.def.multipliers[hitUnit.type] || 1;
            const dx = hitUnit.x - sx;
            const dz = hitUnit.z - sz;
            const d = Math.hypot(dx, dz) || 1;
            this.damageUnit(hitUnit, u.def.throwDamage * mult, u, dx / d, dz / d, u.def.knockback * 1.3);
            this.effects.spawnHitPuff(ix, getTerrainHeight(ix, iz) + 0.5, iz, 0xe2e8f0, 4);
          } else {
            // Spear planted harmlessly in the turf!
            this.effects.spawnHitPuff(ix, getTerrainHeight(ix, iz) + 0.25, iz, 0xb8a98a, 3);
          }
        }
      },
    });
  }

  castMageOrb(u, target, targetIsStruct) {
    u.attackTimer = u.def.attackCooldown;
    u.attackAnim = 1.0;
    const sx = u.x + Math.sin(u.facing) * 0.5;
    const sz = u.z + Math.cos(u.facing) * 0.5;
    const sy = getTerrainHeight(u.x, u.z) + (u.yOffset || 0) + 1.65;
    const tx = (targetIsStruct ? target.x : target.x + (target.moveVx || target.vx || 0) * 0.24) + (Math.random() - 0.5) * 0.6;
    const tz = (targetIsStruct ? target.z : target.z + (target.moveVz || target.vz || 0) * 0.24) + (Math.random() - 0.5) * 0.6;
    const dist = Math.hypot(tx - sx, tz - sz);

    this.alertUnitsUnderFire(u.team === 'A' ? 'B' : 'A', tx, tz, u.def.splashRadius + 2.2, u.x, u.z);
    this.effects.sound.playMagicCast();
    this.effects.spawnHitPuff(sx, sy, sz, 0x6bf7ff, 5);
    this.effects.spawnProjectile({
      kind: 'magic',
      team: u.team,
      dangerRadius: u.def.splashRadius + 0.55,
      sx,
      sy,
      sz,
      tx,
      tz,
      flightTime: THREE.MathUtils.clamp(dist / 18, 0.28, 1.05),
      arcHeight: Math.min(4.6, 1.0 + dist * 0.18),
      onImpact: (ix, iz) => this.detonateArcaneSplash(u, ix, iz, u.def.splashRadius, u.def.damage),
    });
  }

  detonateArcaneSplash(attacker, ix, iz, radius, baseDmg) {
    this.effects.spawnArcaneExplosion(ix, iz, radius);
    this.cameraShake = Math.min(1, this.cameraShake + 0.35);
    const enemyTeam = attacker.team === 'A' ? 'B' : 'A';

    for (const e of this.units) {
      if (!e.alive || e.team !== enemyTeam || e.burrowState === 'digging' || e.garrisonOutpostId) continue;
      const dx = e.x - ix;
      const dz = e.z - iz;
      const d = Math.hypot(dx, dz);
      if (d <= radius + e.def.radius) {
        // Tiny low-profile Ants duck & skitter out of grazing arcane blast waves (unless right at epicenter!)
        if (e.type === 'ant' && d > 1.05 && Math.random() < 0.82) continue;
        const falloff = 1 - Math.max(0, d / (radius + e.def.radius)) * 0.45;
        const mult = attacker.def.multipliers[e.type] || 1;
        const nx = d > 0.01 ? dx / d : 0;
        const nz = d > 0.01 ? dz / d : 1;
        this.damageUnit(e, baseDmg * mult * falloff, attacker, nx, nz, attacker.def.knockback * falloff, {
          isExplosive: true,
        });
      }
    }

    for (const n of this.nests) {
      if (!n.alive || n.team !== enemyTeam) continue;
      if (Math.hypot(n.x - ix, n.z - iz) <= radius + n.radius) {
        this.damageNest(n, baseDmg * 1.15, attacker);
      }
    }

    for (let i = this.terrain.length - 1; i >= 0; i--) {
      const t = this.terrain[i];
      if (!t.alive || (t.type !== 'wall' && t.type !== 'tree' && t.type !== 'outpost')) continue;
      if (t.type === 'outpost' && t.owner === attacker.team) continue;
      if (Math.hypot(t.x - ix, t.z - iz) <= radius + t.radius) {
        this.damageTerrain(t, baseDmg * 1.25, true);
      }
    }

    this.recordDrama(ix, iz, `${TEAMS[attacker.team].label} Mage Arcane Blast!`, 2.7);
  }

  fireTerminatorPlasma(u, target, isNest = false, isOutpost = false) {
    u.attackTimer = u.def.attackCooldown;
    u.attackAnim = 1.0;
    if (u.model?.parts.muzzleFlash) u.model.parts.muzzleFlash.visible = true;

    const sx = u.x + Math.sin(u.facing) * 0.88;
    const sz = u.z + Math.cos(u.facing) * 0.88;
    const sy = getTerrainHeight(u.x, u.z) + (u.yOffset || 0) + 1.02;

    // Stone Walls block ground-level plasma fire (elevated Outposts & airborne Jetpack Murderbots shoot cleanly over walls!)
    const blockingWall =
      !u.garrisonOutpostId && !(u.jetpackFlightY > 0.6) ? this.findWallBlockingShot(sx, sz, target.x, target.z) : null;
    if (blockingWall) {
      const wy = getTerrainHeight(blockingWall.x, blockingWall.z) + 0.9;
      this.effects.spawnPlasmaBeam(sx, sy, sz, blockingWall.x, wy, blockingWall.z);
      this.damageTerrain(blockingWall, u.def.damage * 0.8, true);
      return;
    }

    const ty =
      getTerrainHeight(target.x, target.z) +
      (isOutpost ? 2.1 : isNest ? 0.65 : target.def.height * 0.55 + (target.yOffset || 0) + (target.airY || 0));

    if (isNest) {
      this.effects.spawnPlasmaBeam(sx, sy, sz, target.x, ty, target.z);
      this.effects.spawnHitPuff(target.x, ty, target.z, 0xff4b8b, 4);
      this.damageNest(target, u.def.damage * 1.1, u);
      return;
    }
    if (isOutpost) {
      this.effects.spawnPlasmaBeam(sx, sy, sz, target.x, ty, target.z);
      this.effects.spawnHitPuff(target.x, ty, target.z, 0xff4b8b, 4);
      this.damageTerrain(target, u.def.damage * 1.15, true);
      return;
    }

    const dx = target.x - u.x;
    const dz = target.z - u.z;
    const d = Math.hypot(dx, dz) || 1;
    const dirX = dx / d;
    const dirZ = dz / d;

    target.underRangedFireTimer = Math.max(target.underRangedFireTimer || 0, 2.0);
    target.rangedThreatX = u.x;
    target.rangedThreatZ = u.z;

    const evadeChance = this.computeHitscanEvadeChance(target, dirX, dirZ, d, 0.34);
    if (evadeChance > 0 && Math.random() < evadeChance) {
      // Target juked the incoming plasma bolt — beam zips past into the grass!
      const side = Math.random() > 0.5 ? 1 : -1;
      const missOff = target.def.radius + 0.65 + Math.random() * 0.45;
      const mx = target.x - dirZ * side * missOff + dirX * 0.9;
      const mz = target.z + dirX * side * missOff + dirZ * 0.9;
      const my = getTerrainHeight(mx, mz) + 0.25;
      this.effects.spawnPlasmaBeam(sx, sy, sz, mx, my, mz);
      this.effects.spawnHitPuff(mx, my, mz, 0xff4b8b, 2);
      target.evadeTimer = Math.max(target.evadeTimer || 0, 0.38);
      target.evadeTilt = -side;
      return;
    }

    this.effects.spawnPlasmaBeam(sx, sy, sz, target.x, ty, target.z);
    this.effects.spawnHitPuff(target.x, ty, target.z, 0xff4b8b, 4);

    const mult = u.def.multipliers[target.type] || 1;
    this.damageUnit(target, u.def.damage * mult, u, dirX, dirZ, u.def.knockback, { isFire: true });
  }

  fireFlamethrowerCone(u, nx, nz, enemyUnits, enemyNests, rangeMult = 1.0) {
    u.attackTimer = u.def.attackCooldown;
    u.attackAnim = 1.0;

    const sx = u.x + nx * 0.72;
    const sz = u.z + nz * 0.72;
    const sy = getTerrainHeight(u.x, u.z) + (u.yOffset || 0) + 0.9;
    this.effects.spawnFlameJet(sx, sy, sz, nx, nz);

    const coneRange = u.def.attackRange * rangeMult + 0.5;
    const minCos = Math.cos(0.54); // ~62° wide sweeping flame cone

    for (const e of enemyUnits) {
      if (e.garrisonOutpostId) continue;
      const ex = e.x - u.x;
      const ez = e.z - u.z;
      const d = Math.hypot(ex, ez) || 0.01;
      if (d > coneRange + e.def.radius) continue;
      const dot = (ex / d) * nx + (ez / d) * nz;
      if (dot >= minCos || d < 1.8) {
        if (!u.garrisonOutpostId && this.nav.hasWalls && this.findWallBlockingShot(u.x, u.z, e.x, e.z)) continue;
        const mult = u.def.multipliers[e.type] || 1;
        this.damageUnit(e, u.def.damage * mult, u, ex / d, ez / d, u.def.knockback, { isFire: true });
        if (e.alive) {
          // Catch enemies on fire (including Tanks!) for intense lingering burn damage
          e.burnTimer = 4.2;
          e.burnTeam = u.team;
        }
      }
    }

    for (const n of enemyNests) {
      const ex = n.x - u.x;
      const ez = n.z - u.z;
      const d = Math.hypot(ex, ez) || 0.01;
      if (d <= coneRange + n.radius) {
        const dot = (ex / d) * nx + (ez / d) * nz;
        if (dot >= minCos) {
          this.damageNest(n, u.def.damage * 1.4, u);
        }
      }
    }

    // Flamethrower ignites trees & torches enemy wooden Outposts in the fire cone!
    for (let i = this.terrain.length - 1; i >= 0; i--) {
      const t = this.terrain[i];
      if (!t.alive || (t.type !== 'tree' && t.type !== 'outpost')) continue;
      if (t.type === 'outpost' && t.owner === u.team) continue;
      const ex = t.x - u.x;
      const ez = t.z - u.z;
      const d = Math.hypot(ex, ez) || 0.01;
      if (d <= coneRange + t.radius) {
        const dot = (ex / d) * nx + (ez / d) * nz;
        if (dot >= minCos) this.damageTerrain(t, u.def.damage * 1.8, true);
      }
    }
  }

  fireTankShell(u, tx, tz) {
    u.attackTimer = u.def.attackCooldown;
    u.attackAnim = 1.0;
    if (u.model.parts.muzzleFlash) u.model.parts.muzzleFlash.visible = true;

    const sx = u.x + Math.sin(u.turretAngle) * 2.1;
    const sz = u.z + Math.cos(u.turretAngle) * 2.1;
    const sy = getTerrainHeight(u.x, u.z) + 1.45;
    const aimX = tx + (Math.random() - 0.5) * 0.8;
    const aimZ = tz + (Math.random() - 0.5) * 0.8;
    const dist = Math.hypot(aimX - sx, aimZ - sz);

    this.alertUnitsUnderFire(u.team === 'A' ? 'B' : 'A', aimX, aimZ, u.def.splashRadius + 2.5, u.x, u.z);
    this.effects.spawnHitPuff(sx, sy, sz, 0xffe49a, 6);
    this.effects.sound.playCannon();

    this.effects.spawnProjectile({
      kind: 'shell',
      team: u.team,
      dangerRadius: u.def.splashRadius + 0.65,
      sx,
      sy,
      sz,
      tx: aimX,
      tz: aimZ,
      flightTime: THREE.MathUtils.clamp(dist / 30, 0.28, 1.05),
      arcHeight: Math.min(4.6, dist * 0.14),
      onImpact: (ix, iz) => this.detonateSplash(u, ix, iz, u.def.splashRadius, u.def.damage, false),
    });
  }

  throwCyclopsBoulder(u, tx, tz) {
    u.attackTimer = u.def.attackCooldown;
    u.throwAnim = 1.0;

    const sx = u.x - Math.cos(u.facing) * 1.1;
    const sz = u.z + Math.sin(u.facing) * 1.1;
    const sy = getTerrainHeight(u.x, u.z) + 3.1;
    const aimX = tx + (Math.random() - 0.5) * 0.9;
    const aimZ = tz + (Math.random() - 0.5) * 0.9;
    const dist = Math.hypot(aimX - sx, aimZ - sz);

    this.alertUnitsUnderFire(u.team === 'A' ? 'B' : 'A', aimX, aimZ, u.def.boulderRadius + 2.2, u.x, u.z);

    this.effects.spawnProjectile({
      kind: 'boulder',
      team: u.team,
      dangerRadius: u.def.boulderRadius + 0.6,
      sx,
      sy,
      sz,
      tx: aimX,
      tz: aimZ,
      flightTime: THREE.MathUtils.clamp(dist / 15, 0.45, 1.05),
      arcHeight: Math.min(5.2, 1.6 + dist * 0.24),
      onImpact: (ix, iz) => this.detonateSplash(u, ix, iz, u.def.boulderRadius, u.def.boulderDamage, true),
    });
  }

  detonateSplash(attacker, ix, iz, radius, baseDmg, isRock) {
    this.effects.spawnExplosion(ix, iz, radius, isRock);
    this.cameraShake = Math.min(1, this.cameraShake + 0.45);
    const enemyTeam = attacker.team === 'A' ? 'B' : 'A';

    for (const e of this.units) {
      if (!e.alive || e.team !== enemyTeam || e.burrowState === 'digging' || e.garrisonOutpostId) continue;
      const dx = e.x - ix;
      const dz = e.z - iz;
      const d = Math.hypot(dx, dz);
      if (d <= radius + e.def.radius) {
        // Tiny low-profile Ants duck & skitter out of grazing shell/boulder splash (unless right at epicenter!)
        if (e.type === 'ant' && d > 1.1 && Math.random() < 0.8) continue;
        const falloff = 1 - Math.max(0, d / (radius + e.def.radius)) * 0.45;
        const mult = attacker.def.multipliers[e.type] || 1;
        const nx = d > 0.01 ? dx / d : 0;
        const nz = d > 0.01 ? dz / d : 1;
        this.damageUnit(e, baseDmg * mult * falloff, attacker, nx, nz, attacker.def.knockback * falloff, {
          isExplosive: true,
        });
      }
    }

    for (const n of this.nests) {
      if (!n.alive || n.team !== enemyTeam) continue;
      if (Math.hypot(n.x - ix, n.z - iz) <= radius + n.radius) {
        this.damageNest(n, baseDmg * 1.25, attacker);
      }
    }

    for (let i = this.terrain.length - 1; i >= 0; i--) {
      const t = this.terrain[i];
      if (!t.alive || (t.type !== 'wall' && t.type !== 'tree' && t.type !== 'outpost')) continue;
      if (t.type === 'outpost' && t.owner === attacker.team) continue;
      if (Math.hypot(t.x - ix, t.z - iz) <= radius + t.radius) {
        this.damageTerrain(t, baseDmg * 1.6, !isRock);
      }
    }

    const blastLabel = isRock
      ? `${TEAMS[attacker.team].label} Cyclops Boulder Smash!`
      : attacker.type === 'flamethrower'
      ? `${TEAMS[attacker.team].label} Fuel Tank Explosion!`
      : `${TEAMS[attacker.team].label} Tank Shell Blast!`;
    this.recordDrama(ix, iz, blastLabel, 2.9);
  }

  performCyclopsClubCleave(u, target, targetIsNest, targetIsOutpost, enemyUnits, enemyNests, nx, nz) {
    u.attackTimer = u.def.meleeCooldown;
    u.attackAnim = 1.0;
    const hitX = u.x + nx * 2.0;
    const hitZ = u.z + nz * 2.0;
    this.effects.spawnStompWave(hitX, hitZ, 3.6);
    this.effects.sound.playRoar();
    this.cameraShake = Math.min(1, this.cameraShake + 0.35);

    if (targetIsNest) {
      this.damageNest(target, u.def.damage * 1.35, u);
    } else if (targetIsOutpost) {
      this.damageTerrain(target, u.def.damage * 1.4, false);
    }

    for (const e of enemyUnits) {
      if (e.garrisonOutpostId) continue;
      const dx = e.x - u.x;
      const dz = e.z - u.z;
      const d = Math.hypot(dx, dz) || 0.01;
      // Wide sweeping giant club hits ALL enemies in the cleave arc (no small target cap!)
      if (d <= u.def.meleeRange + e.def.radius + 0.4) {
        const mult = u.def.multipliers[e.type] || 1;
        this.damageUnit(e, u.def.damage * mult, u, dx / d, dz / d, u.def.knockback, { isExplosive: true });
      }
    }
    this.recordDrama(u.x, u.z, `${TEAMS[u.team].label} Cyclops Club Smash!`, 2.8, u.id);
  }

  evaluateMorale(u) {
    let allyPower = u.def.power;
    let enemyPower = 0;
    let enemyCount = 0;
    let nearGiant = false;

    this.forEachNearby(u.x, u.z, 7.2, (other) => {
      if (other.id === u.id) return;
      if (other.team === u.team) {
        if (other.fleeTimer <= 0) allyPower += other.def.power;
      } else {
        enemyPower += other.def.power;
        enemyCount++;
        if (
          (other.type === 'trex' || other.type === 'cyclops' || other.type === 'tank') &&
          Math.hypot(other.x - u.x, other.z - u.z) <= 6.2
        ) {
          nearGiant = true;
        }
      }
    });

    if (enemyCount === 0) return;

    const hpRatio = u.hp / u.maxHp;
    let shouldFlee = false;

    // Classic charm: Elephants get spooked if swarmed by tiny Rats!
    if (u.type === 'elephant') {
      let nearbyRats = 0;
      this.forEachNearby(u.x, u.z, 5.2, (other) => {
        if (other.team !== u.team && other.type === 'rat') nearbyRats++;
      });
      if (nearbyRats >= 5) shouldFlee = true;
      else shouldFlee = hpRatio < 0.3 && enemyPower > allyPower * 1.5 && enemyCount >= 4;
    } else if (u.type === 'trex' || u.type === 'cyclops') {
      shouldFlee = hpRatio < 0.28 && enemyPower > allyPower * 1.45 && enemyCount >= 4;
    } else if (u.type === 'roman' && u.shieldWallActive) {
      // Disciplined Roman shield wall resists panic much better!
      shouldFlee = hpRatio < 0.45 && enemyPower > allyPower * 3.4 && enemyCount >= 3;
    } else if (u.type === 'ant' && this.nests.some((n) => n.alive && n.team === u.team)) {
      // Colony-backed Ants are fiercely loyal and rarely break while their Ant Hill stands!
      shouldFlee = hpRatio < 0.35 && enemyPower > allyPower * 4.8 && enemyCount >= 3;
    } else {
      const heavilyOutnumbered = enemyPower > allyPower * 3.1 && enemyCount >= 2;
      const hurtAndOverwhelmed = hpRatio < 0.68 && enemyPower > allyPower * 1.9 && enemyCount >= 2;
      const terrifiedByGiant = nearGiant && allyPower < 14 && hpRatio < 0.65;
      shouldFlee = heavilyOutnumbered || hurtAndOverwhelmed || terrifiedByGiant;
    }

    if (!shouldFlee) return;

    u.fleeTimer = 2.3 + Math.random() * 1.3;
    u.burstLeft = 0;
    u.chargeMomentum = 0;

    this.releaseAntFromCorpse(u);

    if (u.model?.parts.panicBadge) u.model.parts.panicBadge.visible = true;
    this.stats.unitsRouted++;

    if (this.elapsed - this.lastFleeFeed[u.team] > 5.5) {
      this.lastFleeFeed[u.team] = this.elapsed;
      this.onFeedEvent(`😱 ${TEAMS[u.team].label} ${u.def.name} are overwhelmed and fleeing!`, u.team);
    }
  }

  updateFleeMovement(u, enemyUnits, dt) {
    let rx = 0, rz = 0;
    this.forEachNearby(u.x, u.z, 10.0, (e) => {
      if (e.team === u.team) return;
      const dx = u.x - e.x;
      const dz = u.z - e.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.01) {
        const w = (e.def.power + 2) / (d * d + 0.5);
        rx += (dx / d) * w;
        rz += (dz / d) * w;
      }
    });

    const edgeMarginX = ARENA.HALF_W - 4.0;
    const edgeMarginZ = ARENA.HALF_D - 3.5;
    if (Math.abs(u.x) > edgeMarginX) rx -= Math.sign(u.x) * 1.8;
    if (Math.abs(u.z) > edgeMarginZ) rz -= Math.sign(u.z) * 1.8;

    const len = Math.hypot(rx, rz);
    if (len > 0.001) {
      const safe = this.nav.getSafeRetreatDir(u.x, u.z, rx / len, rz / len, u.team);
      const fleeMult = this.getTerrainMoveMultiplier(u, dt);
      const fleeSpeed = u.def.speed * 1.24 * fleeMult;
      u.x += safe.x * fleeSpeed * dt;
      u.z += safe.z * fleeSpeed * dt;
      u.facing = lerpAngle(u.facing, Math.atan2(safe.x, safe.z), Math.min(1, dt * 13));
      u.walkPhase += dt * (fleeSpeed * 3.1);
    }
  }

  getRequiredCarriers(type) {
    if (type === 'tank') return 10;
    if (type === 'trex' || type === 'cyclops' || type === 'elephant') return 7;
    if (type === 'ape' || type === 'terminator' || type === 'unicorn') return 4;
    if (type === 'ant' || type === 'rat' || type === 'cat' || type === 'bush_baby') return 1;
    return 2;
  }

  releaseAntFromCorpse(u) {
    const cid = u.carryingCorpseId || u.targetCorpseId;
    if (cid) {
      const c = this.corpses.find((item) => item.id === cid);
      if (c) {
        const ci = c.carrierIds.indexOf(u.id);
        if (ci !== -1) c.carrierIds.splice(ci, 1);
        const li = c.claimerIds.indexOf(u.id);
        if (li !== -1) c.claimerIds.splice(li, 1);
        if (c.carrierIds.length === 0 && c.claimerIds.length === 0) {
          c.carrierTeam = null;
        }
      }
    }
    u.carryingCorpseId = null;
    u.targetCorpseId = null;
  }

  updateAntForaging(u, dt, foragingCounts, antTotals) {
    // Once battle is finished, drop corpses so surviving Ants join the victory celebration cleanly!
    if (this.finished) {
      if (u.carryingCorpseId || u.targetCorpseId) this.releaseAntFromCorpse(u);
      return false;
    }

    const teamNests = this.nests.filter((n) => n.alive && n.state === 'active' && n.team === u.team);
    if (teamNests.length === 0) {
      if (u.carryingCorpseId || u.targetCorpseId) this.releaseAntFromCorpse(u);
      return false;
    }

    // 1. Currently gripping & cooperatively hauling a corpse (from tiny Rats up to T-Rexes & Tanks!)
    if (u.carryingCorpseId) {
      const corpse = this.corpses.find(
        (c) => c.id === u.carryingCorpseId && !c.consumed && c.resurrectingForTeam === null && (c.unreachableTimer || 0) <= 0
      );
      if (!corpse || (corpse.requiredCarriers > 2 && antTotals[u.team] < corpse.requiredCarriers)) {
        this.releaseAntFromCorpse(u);
        return false;
      }

      const nest = findNearest(teamNests, corpse.x, corpse.z);
      const slotIdx = Math.max(0, corpse.carrierIds.indexOf(u.id));
      const totalSlots = Math.max(1, corpse.carrierIds.length);
      const gripAngle = (slotIdx / totalSlots) * Math.PI * 2 + corpse.id * 0.7;
      const gripR = corpse.radius * 0.72 + 0.32;
      const rawGx = THREE.MathUtils.clamp(corpse.x + Math.cos(gripAngle) * gripR, -ARENA.HALF_W + 1.1, ARENA.HALF_W - 1.1);
      const rawGz = THREE.MathUtils.clamp(corpse.z + Math.sin(gripAngle) * gripR, -ARENA.HALF_D + 1.1, ARENA.HALF_D - 1.1);
      const safeGrip = this.terrain.length > 0 ? this.pushPointOutOfSolidTerrain(rawGx, rawGz, u.def.radius) : { x: rawGx, z: rawGz };

      u.x = THREE.MathUtils.lerp(u.x, safeGrip.x, Math.min(1, dt * 14));
      u.z = THREE.MathUtils.lerp(u.z, safeGrip.z, Math.min(1, dt * 14));
      u.facing = lerpAngle(u.facing, Math.atan2(nest.x - corpse.x, nest.z - corpse.z), Math.min(1, dt * 10));
      u.walkPhase += dt * 15;
      return true;
    }

    // 2. Running over to latch onto a claimed enemy corpse (including heavy giants & Tanks!)
    if (u.targetCorpseId) {
      const corpse = this.corpses.find(
        (c) =>
          c.id === u.targetCorpseId &&
          !c.consumed &&
          c.resurrectingForTeam === null &&
          (c.unreachableTimer || 0) <= 0 &&
          (c.carrierTeam === null || c.carrierTeam === u.team)
      );
      if (!corpse || (corpse.requiredCarriers > 2 && antTotals[u.team] < corpse.requiredCarriers)) {
        this.releaseAntFromCorpse(u);
        return false;
      }

      const slotCount = Math.max(1, corpse.requiredCarriers);
      const slotIdx = (u.id % slotCount);
      const ang = (slotIdx / slotCount) * Math.PI * 2 + corpse.id * 0.7;
      const gripR = corpse.radius * 0.72 + 0.32;
      const tx = corpse.x + Math.cos(ang) * gripR;
      const tz = corpse.z + Math.sin(ang) * gripR;
      const dist = Math.hypot(tx - u.x, tz - u.z);

      if (dist < 0.85 + corpse.radius * 0.35) {
        const li = corpse.claimerIds.indexOf(u.id);
        if (li !== -1) corpse.claimerIds.splice(li, 1);
        if (!corpse.carrierIds.includes(u.id)) corpse.carrierIds.push(u.id);
        corpse.carrierTeam = u.team;
        u.carryingCorpseId = corpse.id;
        u.targetCorpseId = null;
        return true;
      }

      const steer = this.nav.getPointSteer(u.x, u.z, tx, tz);
      const antMult = this.getTerrainMoveMultiplier(u, dt);
      u.x += steer.x * u.def.speed * 1.1 * antMult * dt;
      u.z += steer.z * u.def.speed * 1.1 * antMult * dt;
      u.facing = lerpAngle(u.facing, Math.atan2(steer.x, steer.z), Math.min(1, dt * 10));
      u.walkPhase += dt * 14 * antMult;
      return true;
    }

    // 3. Recruit foragers (up to 38% of colony so heavy giants & Tanks quickly assemble a lifting crew!)
    const maxForagers = Math.max(2, Math.floor(antTotals[u.team] * 0.38));
    if (foragingCounts[u.team] < maxForagers && antTotals[u.team] < MAX_ANTS_PER_TEAM) {
      let bestCorpse = null;
      let bestScore = Infinity;
      for (const c of this.corpses) {
        if (c.consumed || c.resurrectingForTeam !== null || c.biomass <= 0 || (c.unreachableTimer || 0) > 0) continue;
        // Ants scavenge ALL fallen corpses — enemy units, friendly allies, and even dead Ants from their own colony!
        if (c.carrierTeam !== null && c.carrierTeam !== u.team) continue;

        const assigned = c.carrierIds.length + c.claimerIds.length;
        if (assigned >= c.requiredCarriers) continue;
        // Need enough ants on our team to be able to lift this weight class!
        if (c.requiredCarriers > 2 && antTotals[u.team] < c.requiredCarriers) continue;

        const maxSearch = c.biomass >= 5 ? 24.0 : c.biomass >= 3 ? 17.5 : 12.5;
        const d = Math.hypot(c.x - u.x, c.z - u.z);
        if (d > maxSearch) continue;

        // Strongly prioritize finishing a lifting crew already assembling on a heavy giant/Tank,
        // with a gentle preference for fresh enemy kills when equally close
        const rallyBonus = assigned > 0 ? 0.55 : 1.0;
        const teamBias = c.team !== u.team ? 0.9 : 1.0;
        const valueBonus = Math.max(0.45, 1.0 - c.biomass * 0.055);
        const score = d * rallyBonus * teamBias * valueBonus;
        if (score < bestScore) {
          bestScore = score;
          bestCorpse = c;
        }
      }
      if (bestCorpse) {
        bestCorpse.carrierTeam = u.team;
        bestCorpse.claimerIds.push(u.id);
        u.targetCorpseId = bestCorpse.id;
        foragingCounts[u.team]++;
        return true;
      }
    }

    return false;
  }

  deliverCorpseToNest(corpse, nest) {
    corpse.consumed = true;
    // Release all ants who helped carry or rally toward this corpse
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.carryingCorpseId === corpse.id) u.carryingCorpseId = null;
      if (u.targetCorpseId === corpse.id) u.targetCorpseId = null;
    }
    corpse.carrierIds.length = 0;
    corpse.claimerIds.length = 0;
    corpse.carrierTeam = null;

    if (corpse.mesh) this.retireMeshForReplay(this.unitsGroup, corpse.mesh);

    const b = Math.max(1, corpse.biomass);
    const isOwnAnt = corpse.team === nest.team && corpse.type === 'ant';
    nest.biomass += b;
    // Bigger corpse = bigger colony growth & breeding/spawning overdrive boost!
    // Recycling own dead ants grants a slightly milder boost so colonies recycle cleanly without infinite loop runaway.
    const growthFactor = isOwnAnt ? 0.65 : 1.0;
    nest.colonySize = Math.min(72, (nest.colonySize || 8) + b * 2.0 * growthFactor);
    const boostMult = THREE.MathUtils.clamp((isOwnAnt ? 1.25 : 1.4) + b * 0.22 * growthFactor, 1.3, 3.6);
    const boostDuration = THREE.MathUtils.clamp((isOwnAnt ? 1.8 : 2.5) + b * 0.65 * growthFactor, 2.0, 9.0);
    nest.boostTimer = Math.min(12.5, (nest.boostTimer || 0) + boostDuration);
    nest.boostMult = Math.max(nest.boostMult || 1.0, boostMult);
    nest.pulse = 1.0;

    this.effects.spawnDirtPuff(nest.x, nest.z, TEAMS[nest.team].colorInt, Math.min(22, 8 + b * 2));
    this.effects.spawnRingPulse(nest.x, nest.z, TEAMS[nest.team].colorInt, Math.min(4.6, 2.2 + b * 0.25) * (nest.visualScale || 1));
    this.effects.sound.playHatch();

    const currentAnts = this.units.filter((u) => u.alive && u.team === nest.team && u.type === 'ant').length +
      this.nests.reduce((acc, item) => acc + (item.alive && item.team === nest.team ? (item.stockpile || 0) : 0), 0);
    const immediateHatch = isOwnAnt ? 1 : Math.max(1, Math.round(b * 1.25));
    const toHatch = Math.min(immediateHatch, MAX_ANTS_PER_TEAM - currentAnts, MAX_TOTAL_UNITS - this.units.length);
    if (toHatch > 0) {
      nest.biomass = Math.max(0, nest.biomass - b);
      if (nest.ambushMode) {
        nest.stockpile = (nest.stockpile || 0) + toHatch;
      } else {
        for (let i = 0; i < toHatch; i++) {
          const ang = Math.random() * Math.PI * 2;
          const r = (1.45 + Math.random() * 0.85) * Math.max(0.9, nest.visualScale || 1);
          const child = this.spawnUnit('ant', nest.team, nest.x + Math.cos(ang) * r, nest.z + Math.sin(ang) * r);
          if (child) child.homeNestId = nest.id;
        }
      }
      this.stats.antsHatched += toHatch;
      const preyName = UNIT_DEFS[corpse.type].singular || UNIT_DEFS[corpse.type].name;
      const article = /^[AEIOU]/i.test(preyName) ? 'an' : 'a';
      this.onFeedEvent(
        `🐜 ${TEAMS[nest.team].label} Colony hauled ${article} ${preyName} home → +${toHatch} Ants & ${boostMult.toFixed(1)}× Breed Boost!`,
        nest.team
      );
      const dramaPrio = b >= 6 ? 3.25 : 2.2;
      this.recordDrama(nest.x, nest.z, `${TEAMS[nest.team].label} ${preyName} Feast!`, dramaPrio);
    }
  }

  fireSoldierBullet(u, target, isNest = false, isOutpost = false) {
    u.attackAnim = 1.0;
    if (u.model?.parts.muzzleFlash) u.model.parts.muzzleFlash.visible = true;

    const sx = u.x + Math.sin(u.facing) * 0.62;
    const sz = u.z + Math.cos(u.facing) * 0.62;
    const sy = getTerrainHeight(u.x, u.z) + (u.yOffset || 0) + 0.9;

    // Stone Walls provide hard cover against ground-level AR-15 gunfire (elevated Outposts shoot over walls!)
    const blockingWall = !u.garrisonOutpostId ? this.findWallBlockingShot(sx, sz, target.x, target.z) : null;
    if (blockingWall) {
      const wy = getTerrainHeight(blockingWall.x, blockingWall.z) + 0.85;
      this.effects.spawnTracer(sx, sy, sz, blockingWall.x, wy, blockingWall.z);
      this.damageTerrain(blockingWall, u.def.damage * 0.35, false);
      return;
    }

    const ty =
      getTerrainHeight(target.x, target.z) +
      (isOutpost ? 2.1 : isNest ? 0.65 : target.def.height * 0.55 + (target.yOffset || 0) + (target.airY || 0));

    if (isNest) {
      this.effects.spawnTracer(sx, sy, sz, target.x, ty, target.z);
      this.damageNest(target, u.def.damage * 1.15, u);
      return;
    }
    if (isOutpost) {
      this.effects.spawnTracer(sx, sy, sz, target.x, ty, target.z);
      this.damageTerrain(target, u.def.damage * 0.85, false);
      return;
    }

    const dx = target.x - u.x;
    const dz = target.z - u.z;
    const d = Math.hypot(dx, dz) || 1;
    const dirX = dx / d;
    const dirZ = dz / d;

    target.underRangedFireTimer = Math.max(target.underRangedFireTimer || 0, 2.0);
    target.rangedThreatX = u.x;
    target.rangedThreatZ = u.z;

    const evadeChance = this.computeHitscanEvadeChance(target, dirX, dirZ, d, 0.42);
    if (evadeChance > 0 && Math.random() < evadeChance) {
      // Bullet tracer zips cleanly past the evading unit into the grass!
      const side = Math.random() > 0.5 ? 1 : -1;
      const missOff = target.def.radius + 0.6 + Math.random() * 0.5;
      const mx = target.x - dirZ * side * missOff + dirX * 1.0;
      const mz = target.z + dirX * side * missOff + dirZ * 1.0;
      const my = getTerrainHeight(mx, mz) + 0.22;
      this.effects.spawnTracer(sx, sy, sz, mx, my, mz);
      this.effects.spawnHitPuff(mx, my, mz, 0xb8a98a, 2);
      target.evadeTimer = Math.max(target.evadeTimer || 0, 0.38);
      target.evadeTilt = -side;
      return;
    }

    this.effects.spawnTracer(
      sx,
      sy,
      sz,
      target.x + (Math.random() - 0.5) * 0.25,
      ty + (Math.random() - 0.5) * 0.2,
      target.z + (Math.random() - 0.5) * 0.25
    );

    const mult = u.def.multipliers[target.type] || 1;
    const dmg = u.def.damage * mult;
    this.damageUnit(target, dmg, u, dirX, dirZ, u.def.knockback);
  }

  performMeleeAttack(u, target, targetIsNest, targetIsOutpost, allies, enemyUnits, enemyNests, nx, nz) {
    const isCatFury = u.type === 'cat' && u.corneredFuryTimer > 0;
    u.attackTimer = isCatFury ? u.def.furyCooldown : u.def.attackCooldown;
    u.attackAnim = 1.0;

    if (targetIsOutpost) {
      const dmg =
        u.type === 'unicorn' && u.chargeMomentum > 0.45 ? u.def.chargeDamage :
        u.type === 'elephant' && u.chargeMomentum > 0.45 ? u.def.chargeDamage :
        u.def.damage;
      const isHeavy = u.type === 'trex' || u.type === 'elephant' || u.type === 'ape';
      this.damageTerrain(target, dmg * (isHeavy ? 1.35 : 1.05), false);
      if (isHeavy) {
        this.effects.spawnStompWave(target.x, target.z, 3.0);
        this.cameraShake = Math.min(1, this.cameraShake + 0.25);
      }
      if (u.type === 'unicorn' || u.type === 'elephant') u.chargeMomentum = 0;
      return;
    }

    if (u.type === 'trex') {
      u.attackCount++;
      const nearbyUnits = enemyUnits.filter((e) => !e.garrisonOutpostId && Math.hypot(e.x - u.x, e.z - u.z) <= u.def.stompRadius);
      const nearbyNests = enemyNests.filter((n) => Math.hypot(n.x - u.x, n.z - u.z) <= u.def.stompRadius + 1.1);

      // Alternate cleanly between devastating Chomp & Seismic Stomp so T-Rex always devours foes in crowds!
      if (nearbyUnits.length >= 2 && u.attackCount % 2 === 0) {
        this.effects.spawnStompWave(u.x, u.z, u.def.stompRadius);
        this.cameraShake = Math.min(1, this.cameraShake + 0.55);
        this.stats.stompHits += nearbyUnits.length;

        for (const e of nearbyUnits) {
          const ex = e.x - u.x;
          const ez = e.z - u.z;
          const ed = Math.hypot(ex, ez) || 0.1;
          const mult = u.def.multipliers[e.type] || 1;
          this.damageUnit(e, u.def.stompDamage * mult, u, ex / ed, ez / ed, u.def.knockback, { isExplosive: true });
        }
        for (const n of nearbyNests) this.damageNest(n, u.def.stompDamage * 1.4, u);
        this.recordDrama(u.x, u.z, `${TEAMS[u.team].label} T-Rex Seismic Stomp`, 3.2, u.id);
        return;
      }

      // Colossal Jaw Chomp (instantly devours primary infantry target + snaps up to 2 adjacent foes right in front!)
      if (targetIsNest) {
        this.damageNest(target, u.def.damage * 1.15, u);
      } else {
        const mult = u.def.multipliers[target.type] || 1;
        this.damageUnit(target, u.def.damage * mult, u, nx, nz, u.def.knockback * 0.9, { isExplosive: true });

        let extraBites = 0;
        for (const e of enemyUnits) {
          if (e.id === target.id || !e.alive) continue;
          if (Math.hypot(e.x - target.x, e.z - target.z) <= 2.2) {
            const em = u.def.multipliers[e.type] || 1;
            this.damageUnit(e, u.def.damage * 0.72 * em, u, nx, nz, u.def.knockback * 0.75, { isExplosive: true });
            extraBites++;
            if (extraBites >= 2) break;
          }
        }
      }
      this.effects.spawnHitPuff(target.x, getTerrainHeight(target.x, target.z) + 1.0, target.z, 0xffd27d, 9);
      this.effects.sound.playRoar();
      this.effects.sound.playMeleeHit(true);
      this.cameraShake = Math.min(1, this.cameraShake + 0.32);
      this.recordDrama(u.x, u.z, `${TEAMS[u.team].label} T-Rex Chomp`, 2.6, u.id);
      return;
    }

    // ELEPHANT VIOLENT TUSK HEAD-SWING IMPALE (used between 10-second stampede charges!)
    if (u.type === 'elephant') {
      u.elephantSwingSide = -(u.elephantSwingSide || 1);
      const baseDmg = u.def.damage;
      this.effects.spawnStompWave(u.x + nx * 1.6, u.z + nz * 1.6, u.def.cleaveRadius * 0.9);
      this.cameraShake = Math.min(1, this.cameraShake + 0.24);

      if (targetIsNest) {
        this.damageNest(target, baseDmg * 1.25, u);
      }

      for (const e of enemyUnits) {
        if (e.garrisonOutpostId) continue;
        const dx = e.x - u.x;
        const dz = e.z - u.z;
        const d = Math.hypot(dx, dz) || 0.01;
        if (d <= u.def.cleaveRadius + e.def.radius) {
          const mult = u.def.multipliers[e.type] || 1;
          // Impale & toss victim sideways/upward with sweeping ivory tusks!
          const tx = dx / d - (dz / d) * u.elephantSwingSide * 0.45;
          const tz = dz / d + (dx / d) * u.elephantSwingSide * 0.45;
          const tLen = Math.hypot(tx, tz) || 1;
          this.damageUnit(e, baseDmg * mult, u, tx / tLen, tz / tLen, u.def.knockback * 0.95, { isExplosive: true });
          if (e.alive && e.def.corpseMass < 6) {
            e.airVy = Math.max(e.airVy || 0, 5.2);
            e.airY = Math.max(e.airY || 0, 0.15);
          }
        }
      }
      for (let i = this.terrain.length - 1; i >= 0; i--) {
        const t = this.terrain[i];
        if (!t.alive || (t.type !== 'wall' && t.type !== 'tree' && t.type !== 'outpost')) continue;
        if (t.type === 'outpost' && t.owner === u.team) continue;
        if (Math.hypot(t.x - u.x, t.z - u.z) <= u.def.cleaveRadius + t.radius) {
          this.damageTerrain(t, baseDmg * 1.15, false);
        }
      }
      this.recordDrama(u.x, u.z, `${TEAMS[u.team].label} Elephant Tusk Impale!`, 2.6, u.id);
      return;
    }

    // APE POWERHOUSE GROUND-POUND SMASH!
    if (u.type === 'ape') {
      this.effects.spawnStompWave(u.x + nx * 0.9, u.z + nz * 0.9, u.def.smashRadius);
      this.effects.sound.playRoar();
      if (targetIsNest) {
        this.damageNest(target, u.def.damage * 1.2, u);
      } else {
        const mult = u.def.multipliers[target.type] || 1;
        this.damageUnit(target, u.def.damage * mult, u, nx, nz, u.def.knockback, { isExplosive: true });
      }
      for (const e of enemyUnits) {
        if (e.id === target.id || e.garrisonOutpostId) continue;
        const dx = e.x - u.x;
        const dz = e.z - u.z;
        const d = Math.hypot(dx, dz) || 0.01;
        if (d <= u.def.smashRadius) {
          const mult = u.def.multipliers[e.type] || 1;
          this.damageUnit(e, u.def.smashDamage * mult, u, dx / d, dz / d, u.def.knockback * 0.8, { isExplosive: true });
        }
      }
      this.recordDrama(u.x, u.z, `${TEAMS[u.team].label} Ape Ground-Pound!`, 2.3, u.id);
      return;
    }

    if (targetIsNest) {
      const dmg = u.type === 'unicorn' && u.chargeMomentum > 0.45 ? u.def.chargeDamage : u.def.damage;
      this.damageNest(target, dmg * 1.1, u);
      if (u.type === 'unicorn') u.chargeMomentum = 0;
      return;
    }

    if (u.type === 'unicorn') {
      const isCharge = u.chargeMomentum > 0.45;
      const baseDmg = isCharge ? u.def.chargeDamage : u.def.damage;
      const mult = u.def.multipliers[target.type] || 1;
      this.damageUnit(target, baseDmg * mult, u, nx, nz, isCharge ? u.def.knockback : u.def.knockback * 0.45);
      this.effects.sound.playMeleeHit(isCharge);
      this.effects.spawnHitPuff(target.x, getTerrainHeight(target.x, target.z) + 0.9, target.z, 0xffe478, isCharge ? 9 : 4);
      if (isCharge) this.recordDrama(u.x, u.z, `${TEAMS[u.team].label} Unicorn Horn Charge`, 2.5, u.id);
      u.chargeMomentum = 0;
      return;
    }

    if (u.type === 'zombie') {
      const mult = u.def.multipliers[target.type] || 1;
      if (target.def.organic && target.infectedByTeam !== u.team) {
        target.infectedByTeam = u.team;
        target.infectedTimer = 9.0;
        this.effects.spawnInfectionBurst(target.x, getTerrainHeight(target.x, target.z) + 0.5, target.z, 5);
      }
      this.damageUnit(target, u.def.damage * mult, u, nx, nz, u.def.knockback);
      return;
    }

    if (u.type === 'cat') {
      const baseDmg = isCatFury ? u.def.furyDamage : u.def.damage;
      const mult = u.def.multipliers[target.type] || 1;
      this.damageUnit(target, baseDmg * mult, u, nx, nz, isCatFury ? u.def.knockback * 1.5 : u.def.knockback);
      this.effects.sound.playMeleeHit(false);

      // Swirling cartoon dust cloud when Cats attack in mass (2+ cats fighting nearby) or in Cornered Fury!
      let nearbyCats = 0;
      for (const a of allies) {
        if (a.type === 'cat' && Math.hypot(a.x - u.x, a.z - u.z) <= 3.8) nearbyCats++;
      }
      if (nearbyCats >= 2 || isCatFury) {
        this.effects.spawnCatFightCloud(
          (u.x + target.x) * 0.5,
          (u.z + target.z) * 0.5,
          nearbyCats >= 3 ? 1.35 : 1.05
        );
      }
      if (isCatFury) {
        this.effects.spawnHitPuff(target.x, getTerrainHeight(target.x, target.z) + 0.65, target.z, 0xffc847, 5);
      }
      return;
    }

    // Ant, Rat, Roman Legion melee strike
    const mult = u.def.multipliers[target.type] || 1;
    this.damageUnit(target, u.def.damage * mult, u, nx, nz, u.def.knockback);
    this.effects.sound.playMeleeHit(u.type === 'roman' || u.type === 'unicorn');
  }

  damageUnit(target, amount, attacker, dirX, dirZ, knockback, opts = {}) {
    if (!target.alive) return;
    this.timeSinceLastDamage = 0;

    let dmg = amount;

    // Fort Defense Buff: 35% incoming damage reduction while fighting inside a Fort owned by your team!
    if (this.isInFriendlyFort(target)) {
      dmg *= 0.65;
      if (Math.random() < 0.32) {
        this.effects.spawnHitPuff(
          target.x,
          getTerrainHeight(target.x, target.z) + 0.95,
          target.z,
          target.team === 'A' ? 0x73b3ff : 0xff8792,
          2
        );
      }
    }

    // Roman Shield Wall blocks 45% of non-fire, non-explosive attacks!
    if (target.type === 'roman' && target.shieldWallActive && !opts.isFire && !opts.isExplosive) {
      dmg *= 0.55;
      if (Math.random() < 0.4) {
        this.effects.spawnHitPuff(target.x, getTerrainHeight(target.x, target.z) + 0.9, target.z, 0xffe478, 3);
        this.effects.sound.playClink();
      }
    }

    // AI Murderbot is MORE VULNERABLE while exposed in mid-air during Jetpack flight (+55% damage & loses armor!)
    const airborneMurderbot = target.type === 'terminator' && target.jetpackFlightY > 0.6;
    if (airborneMurderbot) {
      dmg *= 1.55;
      if (Math.random() < 0.55) {
        this.effects.spawnHitPuff(target.x, getTerrainHeight(target.x, target.z) + target.jetpackFlightY + 1.0, target.z, 0x38d9ff, 4);
      }
    }

    // Heavy Tank Armor: resists bullets, swords, claws, horns & zombie bites (65% reduction),
    // but does NOT protect against small swarmers crawling inside (Ants/Rats), Flamethrowers/Fire, heavy giants/explosives, or airborne Murderbots!
    if (target.def.armored && !airborneMurderbot && !opts.isFire && !opts.isExplosive) {
      const bypassArmor =
        attacker &&
        (attacker.type === 'ant' ||
          attacker.type === 'rat' ||
          attacker.type === 'flamethrower' ||
          attacker.type === 'trex' ||
          attacker.type === 'cyclops' ||
          attacker.type === 'ape' ||
          attacker.type === 'elephant' ||
          attacker.type === 'tank' ||
          attacker.type === 'mage' ||
          attacker.type === 'terminator');
      if (!bypassArmor) {
        dmg *= 0.35;
        if (Math.random() < 0.5) {
          this.effects.spawnHitPuff(target.x, getTerrainHeight(target.x, target.z) + 1.05, target.z, 0xd8e6ff, 3);
          this.effects.sound.playClink();
        }
      }
    }

    target.hp -= dmg;
    target.hitFlash = 1.0;

    // Heavy giants & tanks brace against knockback so titans brawl toe-to-toe instead of getting knockback-locked
    const massFactor =
      target.def.corpseMass >= 6
        ? 0.08
        : 1 / Math.max(1, target.def.corpseMass * 0.75);
    target.vx += dirX * knockback * massFactor;
    target.vz += dirZ * knockback * massFactor;

    const ty = getTerrainHeight(target.x, target.z);

    if (target.type === 'unicorn') {
      this.effects.spawnRainbowBlood(target.x, ty + 0.5, target.z, target.hp <= 0 ? 2.4 : 0.9);
      this.stats.rainbowSplashes++;
    } else if (Math.random() < 0.45) {
      this.effects.spawnHitPuff(target.x, ty + target.def.height * 0.5, target.z, 0xfff2dc, 3);
    }

    // Volatile WWII Flamethrower Fuel Tank Rupture: exact 1-in-20 (5%) chance to explode on any hit
    // (including hits from a nearby fuel blast — no automatic chain-reaction on death!)
    if (
      target.type === 'flamethrower' &&
      !target.fuelExploded &&
      attacker
    ) {
      if (Math.random() < 0.05) {
        target.fuelExploded = true;
        target.hp = 0;
        this.detonateFuelTank(target, attacker, 3.6, 36);
        this.killUnit(target, attacker, dirX, dirZ);
        return;
      }
    }

    if (target.hp <= 0) {
      this.killUnit(target, attacker, dirX, dirZ);
    }
  }

  /**
   * Volatile Flamethrower napalm fuel-tank blast: injures & ignites ALL nearby troops (both enemies AND nearby allies!),
   * creating high-risk / high-reward counterplay and chain-reaction explosions if tightly clustered!
   */
  detonateFuelTank(u, attacker, radius = 3.2, baseDmg = 30) {
    this.effects.spawnExplosion(u.x, u.z, radius, false);
    this.effects.sound.playExplosion(true);
    this.cameraShake = Math.min(1, this.cameraShake + 0.42);

    // Extra fiery napalm sparks!
    const fy = getTerrainHeight(u.x, u.z) + 0.8;
    for (let k = 0; k < 10; k++) {
      const ang = (k / 10) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.5 + Math.random() * 4.5;
      this.effects.spawnParticle(
        u.x,
        fy,
        u.z,
        Math.cos(ang) * spd,
        2.6 + Math.random() * 2.8,
        Math.sin(ang) * spd,
        k % 2 === 0 ? 0xff6b1a : 0xffe066,
        0.18,
        0.55,
        10,
        false
      );
    }

    // Snapshot nearby units so chain explosions never mutate the iteration unexpectedly
    const victims = [];
    for (let i = 0; i < this.units.length; i++) {
      const other = this.units[i];
      if (!other.alive || other.id === u.id || other.burrowState === 'digging' || other.garrisonOutpostId) continue;
      const dx = other.x - u.x;
      const dz = other.z - u.z;
      const d = Math.hypot(dx, dz);
      if (d <= radius + other.def.radius) {
        victims.push({ other, dx, dz, d });
      }
    }

    for (const { other, dx, dz, d } of victims) {
      if (!other.alive) continue;
      const falloff = 1 - Math.max(0, d / (radius + other.def.radius)) * 0.52;
      const nx = d > 0.01 ? dx / d : 0;
      const nz = d > 0.01 ? dz / d : 1;
      // Friendly troops take 80% of fuel blast damage (still very dangerous if clumped!), enemies take 100%!
      const teamScale = other.team === u.team ? 0.8 : 1.0;
      this.damageUnit(other, baseDmg * falloff * teamScale, attacker || u, nx, nz, 7.5 * falloff, {
        isFire: true,
        isExplosive: true,
      });
      if (other.alive) {
        other.burnTimer = Math.max(other.burnTimer, 3.0);
        other.burnTeam = (attacker || u).team;
      }
    }

    for (const n of this.nests) {
      if (!n.alive) continue;
      if (Math.hypot(n.x - u.x, n.z - u.z) <= radius + n.radius) {
        this.damageNest(n, baseDmg * 1.1, attacker || u);
      }
    }

    for (let i = this.terrain.length - 1; i >= 0; i--) {
      const t = this.terrain[i];
      if (!t.alive || (t.type !== 'wall' && t.type !== 'tree' && t.type !== 'outpost')) continue;
      if (Math.hypot(t.x - u.x, t.z - u.z) <= radius + t.radius) {
        this.damageTerrain(t, baseDmg * 1.1, true);
      }
    }

    this.recordDrama(u.x, u.z, `${TEAMS[u.team].label} Fuel Tank Rupture!`, 3.7);
  }

  killUnit(u, attacker, dirX, dirZ) {
    u.alive = false;
    if (u.garrisonOutpostId) {
      const op = this.terrain.find((t) => t.id === u.garrisonOutpostId && t.type === 'outpost');
      if (op) {
        const oi = op.occupants.indexOf(u.id);
        if (oi !== -1) op.occupants.splice(oi, 1);
      }
      u.garrisonOutpostId = null;
      u.yOffset = 0;
    }
    if (attacker) {
      if (attacker.team === 'A') this.stats.killsA++;
      else this.stats.killsB++;
    }

    this.releaseAntFromCorpse(u);

    // AI Murderbot core overload pulse on death!
    if (u.type === 'terminator') {
      this.effects.spawnArcaneExplosion(u.x, u.z, 2.8);
      this.recordDrama(u.x, u.z, 'Murderbot Terminated!', 3.45);
    }

    // Tank blows up in a massive ammo-rack explosion, damaging & launching nearby units!
    if (u.type === 'tank') {
      this.effects.spawnTankDeathExplosion(u.x, u.z);
      this.cameraShake = Math.min(1, this.cameraShake + 0.85);
      const blastRadius = 5.2;
      for (const other of this.units) {
        if (!other.alive || other.id === u.id || other.burrowState === 'digging') continue;
        const dx = other.x - u.x;
        const dz = other.z - u.z;
        const d = Math.hypot(dx, dz);
        if (d <= blastRadius + other.def.radius) {
          const falloff = 1 - Math.max(0, d / (blastRadius + other.def.radius)) * 0.55;
          const nx = d > 0.01 ? dx / d : 0;
          const nz = d > 0.01 ? dz / d : 1;
          this.damageUnit(other, 68 * falloff, u, nx, nz, 14.5 * falloff, { isExplosive: true });
          if (other.alive) {
            other.burnTimer = Math.max(other.burnTimer, 2.8);
            other.burnTeam = u.team;
          }
        }
      }
      for (const n of this.nests) {
        if (!n.alive) continue;
        if (Math.hypot(n.x - u.x, n.z - u.z) <= blastRadius + n.radius) {
          this.damageNest(n, 75, u);
        }
      }
      this.onFeedEvent(`💥 A ${TEAMS[u.team].label} Tank exploded in a massive fireball!`, attacker ? attacker.team : 'neutral');
      this.recordDrama(u.x, u.z, 'Tank Exploded!', 4.5);
      // Leave the wrecked Tank hull on the field so a large Ant colony (10+ Ants) can cooperatively haul it back to the nest!
    }

    const zombieTeam =
      u.def.organic && (attacker?.type === 'zombie' ? attacker.team : u.infectedByTeam);

    if (u.type === 'unicorn') {
      this.recordDrama(u.x, u.z, 'Rainbow Splashdown!', 2.4);
    } else if (u.type === 'trex') {
      this.onFeedEvent(`🦖 A ${TEAMS[u.team].label} T-Rex has fallen!`, attacker ? attacker.team : 'neutral');
      this.recordDrama(u.x, u.z, 'Fallen T-Rex!', 4.2);
    } else if (u.type === 'cyclops') {
      this.onFeedEvent(`👁️ A ${TEAMS[u.team].label} Cyclops toppled!`, attacker ? attacker.team : 'neutral');
      this.recordDrama(u.x, u.z, 'Fallen Cyclops!', 4.1);
    } else if (u.type === 'elephant') {
      this.recordDrama(u.x, u.z, 'Fallen Elephant!', 3.85);
    }

    u.jetpackTimer = 0;
    u.jetpackFlightY = 0;
    u.airY = 0;
    u.airVy = 0;
    u.yOffset = 0;

    const mesh = u.model ? u.model.root : null;
    if (u.model) {
      if (u.model.parts.baseRing) u.model.parts.baseRing.visible = false;
      if (u.model.parts.panicBadge) u.model.parts.panicBadge.visible = false;
      if (u.model.parts.hpBarGroup) u.model.parts.hpBarGroup.visible = false;
      if (u.model.parts.fireAura) u.model.parts.fireAura.visible = false;
      if (u.model.parts.muzzleFlash) u.model.parts.muzzleFlash.visible = false;
      if (u.model.parts.jetpackFlames) u.model.parts.jetpackFlames.visible = false;
      if (u.model.parts.infectRing) u.model.parts.infectRing.visible = Boolean(zombieTeam);
    }

    const corpse = {
      id: this.nextId++,
      type: u.type,
      team: u.team,
      isInstanced: u.isInstanced,
      facing: u.facing,
      x: u.x,
      z: u.z,
      vx: dirX * 2.2,
      vz: dirZ * 2.2,
      radius: u.def.radius,
      biomass: u.def.biomassValue,
      requiredCarriers: this.getRequiredCarriers(u.type),
      carrierIds: [],
      claimerIds: [],
      carrierTeam: null,
      haulStuckTimer: 0,
      haulAnchorX: u.x,
      haulAnchorZ: u.z,
      haulDetourTimer: 0,
      haulDetourSign: Math.random() > 0.5 ? 1 : -1,
      haulDetourTries: 0,
      unreachableTimer: 0,
      mesh,
      tumble: 0,
      tumbleAxis: Math.random() > 0.5 ? 1 : -1,
      age: 0,
      consumed: false,
      resurrectingForTeam: zombieTeam || null,
      resurrectTimer: zombieTeam ? 1.35 : 0,
    };

    this.corpses.push(corpse);

    // Cap total resting corpses on the grass so huge 1200-unit battles keep draw calls low!
    if (this.corpses.length > MAX_CORPSES) {
      const dropIdx = this.corpses.findIndex(
        (c) => c.carrierIds.length === 0 && c.claimerIds.length === 0 && c.resurrectingForTeam === null && !c.consumed
      );
      if (dropIdx !== -1) {
        if (this.corpses[dropIdx].mesh) this.unitsGroup.remove(this.corpses[dropIdx].mesh);
        this.corpses.splice(dropIdx, 1);
      }
    }

    if (zombieTeam) {
      this.effects.spawnInfectionBurst(u.x, getTerrainHeight(u.x, u.z) + 0.4, u.z, 10);
    }
  }

  updateCorpses(dt) {
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      if (c.consumed) {
        this.corpses.splice(i, 1);
        continue;
      }

      c.age += dt;
      c.tumble = Math.min(1, c.tumble + dt * 4.2);
      c.unreachableTimer = Math.max(0, (c.unreachableTimer || 0) - dt);
      c.haulDetourTimer = Math.max(0, (c.haulDetourTimer || 0) - dt);

      // Prune any dead or detached carriers/claimers
      for (let k = c.carrierIds.length - 1; k >= 0; k--) {
        const cid = c.carrierIds[k];
        const ant = this.units.find((u) => u.id === cid && u.alive && u.carryingCorpseId === c.id);
        if (!ant) c.carrierIds.splice(k, 1);
      }
      for (let k = c.claimerIds.length - 1; k >= 0; k--) {
        const cid = c.claimerIds[k];
        const ant = this.units.find((u) => u.id === cid && u.alive && u.targetCorpseId === c.id);
        if (!ant) c.claimerIds.splice(k, 1);
      }
      if (c.carrierIds.length === 0 && c.claimerIds.length === 0) {
        c.carrierTeam = null;
      }

      // Cooperative Heavy Hauling: once enough Ants latch onto the corpse (up to 10 for a Tank!),
      // they lift and march it cleanly around Walls/Lakes/Forts straight back to their nearest Ant Hill!
      const minLift = c.requiredCarriers <= 2 ? 1 : c.requiredCarriers;
      let beingHauled = false;
      if (!this.finished && c.unreachableTimer <= 0 && c.carrierIds.length >= minLift && c.carrierTeam) {
        const teamNests = this.nests.filter((n) => n.alive && n.state === 'active' && n.team === c.carrierTeam);
        if (teamNests.length > 0) {
          beingHauled = true;
          const nest = findNearest(teamNests, c.x, c.z);
          const ndx = nest.x - c.x;
          const ndz = nest.z - c.z;
          const dist = Math.hypot(ndx, ndz) || 0.001;

          let steer;
          if (c.haulDetourTimer > 0) {
            // Swing cleanly perpendicular around the blocking Stone Wall / Fort / Lake corner!
            const px = (-ndz / dist) * c.haulDetourSign;
            const pz = (ndx / dist) * c.haulDetourSign;
            steer = this.nav.getSafeRetreatDir(c.x, c.z, px, pz, null);
          } else {
            steer = this.nav.getPointSteer(c.x, c.z, nest.x, nest.z);
          }

          const crewRatio = Math.min(1.25, c.carrierIds.length / Math.max(1, c.requiredCarriers));
          const baseHaul =
            c.type === 'tank' ? 2.15 :
            c.requiredCarriers >= 7 ? 2.35 :
            c.requiredCarriers >= 4 ? 2.85 : 3.55;
          const haulSpeed = baseHaul * (0.78 + crewRatio * 0.25);

          let nextX = THREE.MathUtils.clamp(c.x + steer.x * haulSpeed * dt, -ARENA.HALF_W + 1.2, ARENA.HALF_W - 1.2);
          let nextZ = THREE.MathUtils.clamp(c.z + steer.z * haulSpeed * dt, -ARENA.HALF_D + 1.2, ARENA.HALF_D - 1.2);

          // Push hauled corpses smoothly outside solid Walls, Lakes, Forts, Outposts & Trees with corner-sliding!
          if (this.terrain.length > 0) {
            const haulRad = Math.min(0.85, c.radius * 0.72);
            for (let ti = 0; ti < this.terrain.length; ti++) {
              const obs = this.terrain[ti];
              if (!obs.alive || obs.type === 'mud') continue;
              const minD = obs.radius + haulRad + 0.14;
              const odx = nextX - obs.x;
              const odz = nextZ - obs.z;
              const dSq = odx * odx + odz * odz;
              if (dSq < minD * minD && dSq > 0.00001) {
                const od = Math.sqrt(dSq);
                const onx = odx / od;
                const onz = odz / od;
                nextX = THREE.MathUtils.clamp(obs.x + onx * minD, -ARENA.HALF_W + 1.2, ARENA.HALF_W - 1.2);
                nextZ = THREE.MathUtils.clamp(obs.z + onz * minD, -ARENA.HALF_D + 1.2, ARENA.HALF_D - 1.2);
                // Tangent slide toward the nest side of the obstacle so corpses round wall ends cleanly!
                const tx = -onz;
                const tz = onx;
                const tDot = (ndx / dist) * tx + (ndz / dist) * tz;
                const slideSign = Math.abs(tDot) > 0.08 ? Math.sign(tDot) : c.haulDetourSign;
                nextX = THREE.MathUtils.clamp(nextX + tx * slideSign * haulSpeed * 0.7 * dt, -ARENA.HALF_W + 1.2, ARENA.HALF_W - 1.2);
                nextZ = THREE.MathUtils.clamp(nextZ + tz * slideSign * haulSpeed * 0.7 * dt, -ARENA.HALF_D + 1.2, ARENA.HALF_D - 1.2);
              }
            }
          }

          c.x = nextX;
          c.z = nextZ;

          // Haul Progress Watchdog: detect wall-corner jams and swing around (or drop truly unreachable corpses!)
          if (Math.hypot(c.x - c.haulAnchorX, c.z - c.haulAnchorZ) >= 1.05) {
            c.haulAnchorX = c.x;
            c.haulAnchorZ = c.z;
            c.haulStuckTimer = 0;
            c.haulDetourTries = 0;
          } else {
            c.haulStuckTimer += dt;
            if (c.haulStuckTimer >= 1.1) {
              c.haulStuckTimer = 0;
              c.haulAnchorX = c.x;
              c.haulAnchorZ = c.z;
              c.haulDetourTries = (c.haulDetourTries || 0) + 1;
              if (c.haulDetourTries <= 2) {
                c.haulDetourSign = c.haulDetourTries === 1 ? c.haulDetourSign : -c.haulDetourSign;
                c.haulDetourTimer = 1.45;
              } else {
                // Truly blocked off from all Ant Hills — release ants cleanly so they never get stuck!
                c.unreachableTimer = 8.0;
                c.haulDetourTries = 0;
                for (let ui = 0; ui < this.units.length; ui++) {
                  const ant = this.units[ui];
                  if (ant.carryingCorpseId === c.id) ant.carryingCorpseId = null;
                  if (ant.targetCorpseId === c.id) ant.targetCorpseId = null;
                }
                c.carrierIds.length = 0;
                c.claimerIds.length = 0;
                c.carrierTeam = null;
                beingHauled = false;
              }
            }
          }

          if (beingHauled && Math.hypot(nest.x - c.x, nest.z - c.z) < nest.radius + c.radius * 0.6 + 0.95) {
            this.deliverCorpseToNest(c, nest);
            this.corpses.splice(i, 1);
            continue;
          }
        }
      }

      if (!beingHauled && c.carrierIds.length === 0) {
        c.x = THREE.MathUtils.clamp(c.x + c.vx * dt, -ARENA.HALF_W + 1.1, ARENA.HALF_W - 1.1);
        c.z = THREE.MathUtils.clamp(c.z + c.vz * dt, -ARENA.HALF_D + 1.1, ARENA.HALF_D - 1.1);
        c.vx *= Math.exp(-6 * dt);
        c.vz *= Math.exp(-6 * dt);
      }

      const y = getTerrainHeight(c.x, c.z);
      if (c.mesh) {
        const carryLift = beingHauled
          ? 0.28 + Math.min(0.26, c.radius * 0.16) + Math.abs(Math.sin(this.elapsed * 10 + c.id)) * 0.06
          : 0.14;
        c.mesh.position.set(c.x, y + carryLift, c.z);
        const tumbleAngle = c.type === 'tank' ? 0.26 : Math.PI * 0.47;
        c.mesh.rotation.z = c.tumble * tumbleAngle * c.tumbleAxis;
      }

      if (c.resurrectingForTeam) {
        c.resurrectTimer -= dt;
        if (c.mesh) c.mesh.position.x += Math.sin(c.age * 45) * 0.05;
        if (Math.random() < dt * 8) {
          this.effects.spawnParticle(
            c.x + (Math.random() - 0.5) * 0.5,
            y + 0.3,
            c.z + (Math.random() - 0.5) * 0.5,
            0,
            2.1,
            0,
            0x8dff42,
            0.1,
            0.5,
            -1.2,
            false
          );
        }
        if (c.resurrectTimer <= 0) {
          const zTeam = c.resurrectingForTeam;
          if (c.mesh) this.unitsGroup.remove(c.mesh);
          this.corpses.splice(i, 1);

          const spawnCount = c.type === 'trex' || c.type === 'cyclops' ? 3 : c.type === 'ape' ? 2 : 1;
          for (let k = 0; k < spawnCount; k++) {
            const ang = (k / spawnCount) * Math.PI * 2;
            const r = spawnCount > 1 ? 0.9 : 0;
            this.spawnUnit('zombie', zTeam, c.x + Math.cos(ang) * r, c.z + Math.sin(ang) * r, { force: true });
          }
          this.stats.zombiesTurned += spawnCount;
          this.effects.spawnInfectionBurst(c.x, y + 0.5, c.z, 14);
          this.effects.spawnRingPulse(c.x, c.z, 0x8dff42, 2.2);
          const victimName = UNIT_DEFS[c.type].singular || UNIT_DEFS[c.type].name;
          this.onFeedEvent(
            `🧟 Infected ${victimName} rose as ${spawnCount > 1 ? `${spawnCount} ` : ''}${TEAMS[zTeam].label} Zombie${spawnCount > 1 ? 's' : ''}!`,
            zTeam
          );
          this.recordDrama(c.x, c.z, 'Zombie Outbreak Conversion!', 2.7);
        }
        continue;
      }

      if (c.carrierIds.length === 0 && c.claimerIds.length === 0 && c.age > 22) {
        const shrink = Math.max(0.01, 1 - (c.age - 22) / 1.5);
        if (c.mesh) c.mesh.scale.setScalar(shrink);
        if (c.age > 23.5) {
          if (c.mesh) this.unitsGroup.remove(c.mesh);
          this.corpses.splice(i, 1);
        }
      }
    }
  }

  applySeparation(alive, dt) {
    // O(N) spatial-grid separation: checks only immediate neighboring cells (scales smoothly to 600+ units!)
    for (let i = 0; i < alive.length; i++) {
      const a = alive[i];
      if (a.garrisonOutpostId || a.phaseReleaseTimer > 0 || a.jetpackFlightY > 0.75) continue;
      const searchR = a.def.radius + 1.85;
      this.forEachNearby(a.x, a.z, searchR, (b) => {
        if (b.id <= a.id || b.garrisonOutpostId || b.phaseReleaseTimer > 0 || b.jetpackFlightY > 0.75) return;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const minDist = (a.def.radius + b.def.radius) * 0.92;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist && distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const overlap = (minDist - dist) * 4.5 * dt;
          const nx = dx / dist;
          const nz = dz / dist;
          const totalMass = a.def.corpseMass + b.def.corpseMass;
          const shareA = b.def.corpseMass / totalMass;
          const shareB = a.def.corpseMass / totalMass;
          a.x -= nx * overlap * shareA;
          a.z -= nz * overlap * shareA;
          b.x += nx * overlap * shareB;
          b.z += nz * overlap * shareB;
        }
      });
    }
  }

  syncUnitHpBar(u) {
    const parts = u.model?.parts;
    if (!parts || !parts.hpBarGroup) return;
    if (u.alive && u.hp < u.maxHp) {
      parts.hpBarGroup.visible = true;
      parts.hpBarGroup.rotation.y = -u.model.root.rotation.y;
      const pct = Math.max(0.02, u.hp / u.maxHp);
      const maxW = parts.hpBarMaxW || 2.08;
      parts.hpBarFill.scale.x = maxW * pct;
      parts.hpBarFill.position.x = -(1 - pct) * (maxW * 0.5);
    } else {
      parts.hpBarGroup.visible = false;
    }
  }

  animateUnitModel(u, dt) {
    const root = u.model.root;
    const parts = u.model.parts;
    const baseY = getTerrainHeight(u.x, u.z) + (u.yOffset || 0) + (u.airY || 0);

    // Joyful celebratory victory dance for all surviving units after battle ends!
    if (this.finished && u.alive && u.team === this.winner) {
      if (parts.jetpackFlames) {
        for (const fl of parts.jetpackFlames) fl.visible = false;
      }
      this.animateVictoryDance(u, baseY, dt);
      this.syncUnitHpBar(u);
      return;
    }

    const hopAmp =
      u.type === 'tank' ? 0.025 :
      u.type === 'bush_baby' ? 0.42 :
      u.type === 'ant' || u.type === 'rat' ? 0.06 :
      u.type === 'trex' || u.type === 'cyclops' || u.type === 'ape' || u.type === 'elephant' ? 0.14 :
      u.type === 'unicorn' || u.type === 'cat' ? 0.16 : 0.09;
    const panicBoost = u.fleeTimer > 0 ? 1.45 : u.evadeTimer > 0 ? 1.28 : 1.0;
    const hop = u.jetpackFlightY > 0.3 || u.airY > 0.05 ? 0 : Math.abs(Math.sin(u.walkPhase)) * hopAmp * panicBoost;

    root.position.set(u.x, baseY + hop, u.z);
    root.rotation.y = u.facing;
    this.syncUnitHpBar(u);

    const dodgeLean =
      u.evadeTimer > 0 && u.type !== 'tank'
        ? (u.evadeTilt || 1) * 0.26 * Math.min(1, u.evadeTimer * 2.4)
        : 0;
    const airTumble = u.airY > 0.05 ? Math.sin(this.elapsed * 16 + u.id) * 0.85 : 0;
    parts.body.rotation.z =
      (u.type === 'tank'
        ? Math.sin(u.walkPhase) * 0.025
        : Math.sin(u.walkPhase) * (u.fleeTimer > 0 ? 0.2 : u.type === 'zombie' ? 0.16 : 0.08)) + dodgeLean + airTumble;

    // Expressive universal attack lunge / recoil + per-unit signature attack animation!
    const atkArc = Math.sin(u.attackAnim * Math.PI);
    parts.body.position.z = 0;
    parts.body.position.y = 0;
    parts.body.rotation.x = 0;
    parts.body.rotation.y = 0;

    // Flickering 3D burning flame aura when on fire!
    if (parts.fireAura && parts.fireAura.visible) {
      const f = 0.85 + Math.sin(this.elapsed * 26 + u.id) * 0.24;
      parts.fireAura.scale.set(f, 0.9 + Math.cos(this.elapsed * 31 + u.id) * 0.28, f);
      parts.fireAura.rotation.y += dt * 7.0;
    }

    if (parts.panicBadge && parts.panicBadge.visible) {
      parts.panicBadge.position.y = parts.panicBaseY + Math.sin(this.elapsed * 16 + u.id) * 0.14;
      parts.panicBadge.rotation.y += dt * 4.5;
    }

    if (u.type === 'trex') {
      parts.body.position.z = atkArc * 0.48;
      parts.body.rotation.x = atkArc * 0.22;
      if (parts.lowerJaw) parts.lowerJaw.rotation.x = 0.08 + atkArc * 0.72;
      if (parts.head) parts.head.rotation.x = atkArc * 0.28;
      if (parts.tail) parts.tail.rotation.y = Math.sin(u.walkPhase * 0.85) * 0.34;
      if (parts.legs) {
        parts.legs[0].rotation.x = Math.sin(u.walkPhase) * 0.45;
        parts.legs[1].rotation.x = -Math.sin(u.walkPhase) * 0.45;
      }
    } else if (u.type === 'cyclops') {
      // Sweeping club cleave twists entire torso + slams club down; boulder throw whips arm overhead!
      parts.body.rotation.y = atkArc * -0.52;
      parts.body.position.z = atkArc * 0.35;
      if (parts.clubArm) {
        const swing = u.attackAnim > 0.55 ? -(u.attackAnim - 0.55) * 4.2 : -atkArc * 1.65;
        parts.clubArm.rotation.x = swing + Math.sin(u.walkPhase) * 0.18;
      }
      if (parts.throwArm) {
        const whip = Math.sin(u.throwAnim * Math.PI);
        parts.throwArm.rotation.x = -whip * 2.1;
      }
      if (parts.handBoulder) {
        parts.handBoulder.visible = u.throwAnim < 0.25;
      }
      if (parts.legs) {
        parts.legs[0].rotation.x = Math.sin(u.walkPhase) * 0.42;
        parts.legs[1].rotation.x = -Math.sin(u.walkPhase) * 0.42;
      }
    } else if (u.type === 'tank') {
      // Heavy hydraulic cannon recoil + hull rocking back on its tracks!
      parts.body.rotation.x = -atkArc * 0.14;
      parts.body.position.z = -atkArc * 0.22;
      if (parts.turret) {
        parts.turret.rotation.y = u.turretAngle - u.facing;
      }
      if (parts.barrelGroup) {
        parts.barrelGroup.position.z = 0.62 - atkArc * 0.36;
      }
      if (parts.muzzleFlash && u.attackAnim < 0.72) {
        parts.muzzleFlash.visible = false;
      }
    } else if (u.type === 'ape') {
      // Explosive silverback double-fist overhead ground-pound!
      parts.body.position.z = atkArc * 0.42;
      parts.body.rotation.x = u.attackAnim > 0.55 ? -0.22 : atkArc * 0.34;
      if (parts.arms) {
        const slam = u.attackAnim > 0.5 ? -(u.attackAnim - 0.5) * 4.6 : atkArc * 1.55;
        parts.arms[0].rotation.x = slam + Math.sin(u.walkPhase) * 0.35;
        parts.arms[1].rotation.x = slam - Math.sin(u.walkPhase) * 0.35;
      }
      if (parts.legs) {
        parts.legs[0].rotation.x = Math.sin(u.walkPhase) * 0.38;
        parts.legs[1].rotation.x = -Math.sin(u.walkPhase) * 0.38;
      }
    } else if (u.type === 'roman') {
      // Crisp shield brace + forward Gladius thrust!
      parts.body.position.z = atkArc * 0.24;
      parts.body.rotation.y = -atkArc * 0.24;
      if (parts.shield) {
        parts.shield.position.x = u.shieldWallActive ? -0.14 : -0.32;
        parts.shield.position.z = u.shieldWallActive ? 0.38 : 0.26;
      }
      if (parts.sword) {
        parts.sword.position.z = 0.16 + atkArc * 0.48;
      }
      if (parts.legs) {
        parts.legs[0].rotation.x = Math.sin(u.walkPhase) * 0.42;
        parts.legs[1].rotation.x = -Math.sin(u.walkPhase) * 0.42;
      }
    } else if (u.type === 'flamethrower') {
      // Braced stance + nozzle vibration while spraying roaring fire!
      parts.body.rotation.x = -atkArc * 0.1;
      if (parts.weapon) {
        parts.weapon.position.z = 0.18 - atkArc * 0.08;
        parts.weapon.rotation.y = atkArc * Math.sin(this.elapsed * 32) * 0.12;
      }
      if (parts.pilotFlame) {
        const s = 0.9 + Math.sin(this.elapsed * 22 + u.id) * 0.25 + u.attackAnim * 0.85;
        parts.pilotFlame.scale.set(0.09 * s, 0.12 * s, 0.09 * s);
      }
      if (parts.legs) {
        parts.legs[0].rotation.x = Math.sin(u.walkPhase) * 0.42;
        parts.legs[1].rotation.x = -Math.sin(u.walkPhase) * 0.42;
      }
    } else if (u.type === 'cat') {
      // Agile pouncing leap & claw swipe + arched fury back!
      const fury = u.corneredFuryTimer > 0;
      parts.body.position.z = atkArc * 0.34;
      parts.body.position.y = atkArc * 0.28;
      parts.body.rotation.x = -atkArc * 0.38;
      if (parts.torso) {
        parts.torso.position.y = fury ? 0.46 : 0.38;
      }
      if (parts.tail) {
        parts.tail.rotation.z = Math.sin(this.elapsed * (fury ? 22 : 7) + u.id) * 0.35;
      }
      if (parts.legs) {
        const s = Math.sin(u.walkPhase) * 0.55;
        parts.legs[0].rotation.x = s - atkArc * 0.95;
        parts.legs[1].rotation.x = s - atkArc * 0.85;
        parts.legs[2].rotation.x = -s;
        parts.legs[3].rotation.x = -s;
      }
    } else if (u.type === 'rat') {
      // Ferocious forward pounce lunge + vivid RED eyes when attacking!
      parts.body.position.z = atkArc * 0.26;
      parts.body.position.y = atkArc * 0.14;
      parts.body.rotation.x = atkArc * 0.24;
      if (parts.eyeMat) {
        parts.eyeMat.color.setHex(u.redEyesActive ? 0xff1426 : 0x1a1c22);
      }
      if (parts.tail) {
        parts.tail.rotation.y = Math.sin(u.walkPhase * 1.6) * 0.42;
      }
    } else if (u.type === 'unicorn') {
      // Charging lunge & horn-stab thrust!
      parts.body.position.z = atkArc * 0.44;
      parts.body.rotation.x = atkArc * 0.2;
      if (parts.head) parts.head.rotation.x = u.chargeMomentum * 0.48 + atkArc * 0.68;
      if (parts.legs) {
        const s = Math.sin(u.walkPhase);
        parts.legs[0].rotation.x = s * 0.55;
        parts.legs[1].rotation.x = s * 0.42;
        parts.legs[2].rotation.x = -s * 0.55;
        parts.legs[3].rotation.x = -s * 0.42;
      }
      if (parts.tail) parts.tail.rotation.x = 0.2 + Math.sin(u.walkPhase * 1.4) * 0.22;
    } else if (u.type === 'soldier') {
      // Crisp AR-15 kickback recoil + shoulder flinch!
      parts.body.rotation.x = -atkArc * 0.12;
      if (parts.muzzleFlash && u.attackAnim < 0.72) parts.muzzleFlash.visible = false;
      if (parts.weapon) parts.weapon.position.z = 0.18 - atkArc * 0.14;
      if (parts.legs) {
        parts.legs[0].rotation.x = Math.sin(u.walkPhase) * 0.45;
        parts.legs[1].rotation.x = -Math.sin(u.walkPhase) * 0.45;
      }
    } else if (u.type === 'zombie') {
      // Shambling lunge + downward chomping grab!
      parts.body.position.z = atkArc * 0.24;
      parts.body.rotation.x = atkArc * 0.26;
      if (parts.arms) {
        const lunge = atkArc * 0.65;
        parts.arms[0].rotation.x = Math.PI * 0.46 - lunge + Math.sin(u.walkPhase) * 0.15;
        parts.arms[1].rotation.x = Math.PI * 0.42 - lunge - Math.sin(u.walkPhase) * 0.15;
      }
      if (parts.legs) {
        parts.legs[0].rotation.x = Math.sin(u.walkPhase) * 0.35;
        parts.legs[1].rotation.x = -Math.sin(u.walkPhase) * 0.35;
      }
    } else if (u.type === 'elephant') {
      const charging = u.elephantChargeTimer > 0;
      const swingSide = u.elephantSwingSide || 1;
      // Charging: lowered battering-ram head & flaring ears; Melee: violent side-to-side tusk impale head-swings!
      parts.body.position.z = charging ? 0.26 : atkArc * 0.42;
      parts.body.rotation.x = charging ? 0.16 : -atkArc * 0.14;
      parts.body.rotation.y = charging ? 0 : atkArc * 0.34 * swingSide;
      if (parts.head) {
        parts.head.rotation.x = charging ? 0.36 : -atkArc * 0.28;
        parts.head.rotation.y = charging ? 0 : atkArc * 0.62 * swingSide;
      }
      if (parts.trunk) {
        parts.trunk.rotation.x = charging ? -0.95 : -atkArc * 1.15 + Math.sin(u.walkPhase * 0.7) * 0.16;
      }
      if (parts.ears) {
        const flap = (charging ? 0.85 : 0.25) + atkArc * 0.5 + Math.sin(u.walkPhase) * 0.14;
        parts.ears[0].rotation.y = -flap;
        parts.ears[1].rotation.y = flap;
      }
      if (parts.legs) {
        const s = Math.sin(u.walkPhase) * (charging ? 0.58 : 0.36);
        parts.legs[0].rotation.x = s;
        parts.legs[1].rotation.x = -s;
        parts.legs[2].rotation.x = -s;
        parts.legs[3].rotation.x = s;
      }
      if (parts.tail) parts.tail.rotation.z = Math.sin(u.walkPhase) * 0.35;
    } else if (u.type === 'bush_baby') {
      parts.body.position.z = atkArc * 0.35;
      parts.body.position.y = atkArc * 0.46;
      parts.body.rotation.x = atkArc * 0.42;
      if (parts.tail) parts.tail.rotation.x = -0.35 + Math.sin(u.walkPhase) * 0.45;
      if (parts.legs) {
        parts.legs[0].rotation.x = Math.sin(u.walkPhase) * 0.6;
        parts.legs[1].rotation.x = Math.sin(u.walkPhase) * 0.6;
      }
    } else if (u.type === 'roman_spearman') {
      const whip = Math.sin(u.throwAnim * Math.PI);
      parts.body.position.z = atkArc * 0.24 + whip * 0.16;
      parts.body.rotation.y = -atkArc * 0.22 - whip * 0.32;
      if (parts.spearArm) {
        parts.spearArm.rotation.x = -whip * 1.85;
        parts.spearArm.position.z = 0.06 + atkArc * 0.44;
      }
      if (parts.spear) parts.spear.visible = u.throwAnim < 0.28;
      if (parts.legs) {
        parts.legs[0].rotation.x = Math.sin(u.walkPhase) * 0.45;
        parts.legs[1].rotation.x = -Math.sin(u.walkPhase) * 0.45;
      }
    } else if (u.type === 'terminator') {
      const flying = u.jetpackFlightY > 0.2;
      parts.body.rotation.x = (flying ? 0.28 : 0) - atkArc * 0.08;
      if (parts.muzzleFlash && u.attackAnim < 0.68) parts.muzzleFlash.visible = false;
      if (parts.weapon) parts.weapon.position.z = 0.18 - atkArc * 0.16;
      if (parts.leftArm) parts.leftArm.rotation.x = (flying ? -0.35 : 0.35) - atkArc * 0.65;
      if (parts.jetpackFlames) {
        for (const fl of parts.jetpackFlames) {
          fl.visible = flying;
          if (flying) {
            const flicker = 0.8 + Math.sin(this.elapsed * 38 + u.id) * 0.32;
            fl.scale.set(1.0, flicker, 1.0);
          }
        }
      }
      if (parts.legs) {
        parts.legs[0].rotation.x = flying ? 0.28 : Math.sin(u.walkPhase) * 0.38;
        parts.legs[1].rotation.x = flying ? 0.18 : -Math.sin(u.walkPhase) * 0.38;
      }
    } else if (u.type === 'elf_archer') {
      parts.body.rotation.x = -atkArc * 0.14;
      if (parts.bow) {
        parts.bow.position.z = 0.3 - atkArc * 0.1;
        parts.bow.rotation.x = -atkArc * 0.18;
      }
      if (parts.legs) {
        parts.legs[0].rotation.x = Math.sin(u.walkPhase) * 0.48;
        parts.legs[1].rotation.x = -Math.sin(u.walkPhase) * 0.48;
      }
    } else if (u.type === 'mage') {
      parts.body.rotation.x = -atkArc * 0.16;
      if (parts.staff) {
        parts.staff.rotation.x = -atkArc * 0.95;
        parts.staff.position.y = 0.85 + atkArc * 0.25;
      }
      if (parts.orb) {
        const os = 1 + Math.sin(this.elapsed * 9 + u.id) * 0.18 + atkArc * 0.85;
        parts.orb.scale.setScalar(0.13 * os);
      }
    } else if (u.type === 'ant') {
      // Forward bite lunge + snapping mandibles!
      parts.body.position.z = atkArc * 0.22;
      if (parts.head) parts.head.rotation.x = atkArc * 0.4;
      if (parts.mandibles) {
        parts.mandibles[0].rotation.z = 0.35 + atkArc * 0.42;
        parts.mandibles[1].rotation.z = -0.35 - atkArc * 0.42;
      }
      if (parts.legs) {
        for (let i = 0; i < parts.legs.length; i++) {
          parts.legs[i].rotation.x = Math.sin(u.walkPhase * 1.5 + i) * 0.4;
        }
      }
    }

    if (u.hitFlash > 0 && u.popProgress >= 1) {
      const sq = 1 + u.hitFlash * 0.12;
      root.scale.set(sq, 1 / sq, sq);
    } else if (u.popProgress >= 1) {
      root.scale.set(1, 1, 1);
    }
  }

  animateVictoryDance(u, baseY, dt) {
    const root = u.model.root;
    const parts = u.model.parts;
    const phase = this.elapsed * 13.5 + u.id * 1.9;
    const bounce = Math.abs(Math.sin(phase));
    const sway = Math.sin(phase * 0.5);

    parts.body.position.set(0, 0, 0);
    parts.body.rotation.set(0, 0, 0);
    if (parts.muzzleFlash) parts.muzzleFlash.visible = false;
    if (parts.panicBadge) parts.panicBadge.visible = false;
    if (parts.fireAura) parts.fireAura.visible = false;

    const jumpHeight =
      u.type === 'tank' ? 0.14 :
      u.type === 'trex' || u.type === 'cyclops' ? 0.42 :
      u.type === 'ant' || u.type === 'rat' ? 0.24 : 0.46;

    root.position.set(u.x, baseY + bounce * jumpHeight, u.z);
    // Gentle cheerful squash-and-stretch on landing & jumping!
    const stretch = 1 + (bounce - 0.35) * 0.14;
    const squash = 1 / Math.sqrt(stretch);
    root.scale.set(squash, stretch, squash);

    // Subtle festive side-to-side shimmy
    parts.body.rotation.z = sway * (u.type === 'tank' ? 0.05 : 0.16);

    if (u.type === 'trex') {
      // Mighty Jurassic victory roar: head tilted skyward, jaw wide open, tail wagging!
      parts.body.rotation.x = -0.18 - bounce * 0.12;
      if (parts.head) parts.head.rotation.x = -0.35;
      if (parts.lowerJaw) parts.lowerJaw.rotation.x = 0.48 + bounce * 0.28;
      if (parts.tail) parts.tail.rotation.y = Math.sin(phase * 1.4) * 0.55;
      if (parts.legs) {
        parts.legs[0].rotation.x = -bounce * 0.35;
        parts.legs[1].rotation.x = bounce * 0.35;
      }
    } else if (u.type === 'cyclops') {
      // Hoists giant club & boulder arm skyward in victory!
      if (parts.clubArm) parts.clubArm.rotation.x = -2.2 - bounce * 0.55;
      if (parts.throwArm) parts.throwArm.rotation.x = -2.0 + bounce * 0.45;
      if (parts.handBoulder) parts.handBoulder.visible = true;
      if (parts.legs) {
        parts.legs[0].rotation.x = sway * 0.35;
        parts.legs[1].rotation.x = -sway * 0.35;
      }
    } else if (u.type === 'ape') {
      // Triumphant gorilla chest-beat & double fist-pump!
      if (parts.arms) {
        parts.arms[0].rotation.x = -2.35 + Math.sin(phase * 1.3) * 0.55;
        parts.arms[1].rotation.x = -2.35 - Math.sin(phase * 1.3) * 0.55;
      }
      if (parts.legs) {
        parts.legs[0].rotation.x = -bounce * 0.3;
        parts.legs[1].rotation.x = -bounce * 0.3;
      }
    } else if (u.type === 'tank') {
      // Joyful 360° turret victory spin!
      u.turretAngle += dt * 4.5;
      if (parts.turret) parts.turret.rotation.y = u.turretAngle - u.facing;
      if (parts.barrelGroup) parts.barrelGroup.position.z = 0.62;
    } else if (u.type === 'unicorn') {
      // Magical prancing rear-up with rainbow tail swish!
      parts.body.rotation.x = -0.22 - bounce * 0.25;
      if (parts.head) parts.head.rotation.x = -0.32;
      if (parts.legs) {
        parts.legs[0].rotation.x = -0.85 * bounce;
        parts.legs[1].rotation.x = -0.75 * bounce;
        parts.legs[2].rotation.x = 0.25 * bounce;
        parts.legs[3].rotation.x = 0.25 * bounce;
      }
      if (parts.tail) parts.tail.rotation.x = 0.35 + Math.sin(phase * 1.6) * 0.35;
    } else if (u.type === 'roman') {
      // Saluting Gladius sword & shield pump!
      if (parts.sword) {
        parts.sword.rotation.x = -1.1 - bounce * 0.45;
        parts.sword.position.z = 0.22;
      }
      if (parts.shield) parts.shield.position.y = 0.82 + bounce * 0.22;
    } else if (u.type === 'soldier') {
      // Rifle raised high in victory cheer!
      if (parts.weapon) {
        parts.weapon.rotation.x = -1.05 - bounce * 0.45;
        parts.weapon.position.z = 0.18;
      }
    } else if (u.type === 'flamethrower') {
      // Victory wand salute + celebratory bright pilot flame!
      if (parts.weapon) parts.weapon.rotation.x = -0.95 - bounce * 0.4;
      if (parts.pilotFlame) {
        const s = 1.6 + bounce * 0.9;
        parts.pilotFlame.scale.set(0.09 * s, 0.14 * s, 0.09 * s);
      }
    } else if (u.type === 'zombie') {
      // Goofy happy zombie victory wave!
      if (parts.arms) {
        parts.arms[0].rotation.x = -1.8 + Math.sin(phase) * 0.65;
        parts.arms[1].rotation.x = -1.8 - Math.sin(phase) * 0.65;
      }
    } else if (u.type === 'cat') {
      // Happy playful zoomie hops & tail wag!
      if (parts.torso) parts.torso.position.y = 0.38;
      if (parts.tail) parts.tail.rotation.z = Math.sin(phase * 1.8) * 0.55;
      if (parts.legs) {
        parts.legs[0].rotation.x = -bounce * 0.65;
        parts.legs[1].rotation.x = -bounce * 0.65;
      }
    } else if (u.type === 'rat') {
      if (parts.eyeMat) parts.eyeMat.color.setHex(0x1a1c22);
      if (parts.tail) parts.tail.rotation.y = Math.sin(phase * 2.0) * 0.65;
    } else if (u.type === 'elephant') {
      parts.body.rotation.x = -0.14 - bounce * 0.12;
      if (parts.head) parts.head.rotation.x = -0.25;
      if (parts.trunk) parts.trunk.rotation.x = -1.65 - bounce * 0.45;
      if (parts.ears) {
        const flap = 0.3 + bounce * 0.75;
        parts.ears[0].rotation.y = -flap;
        parts.ears[1].rotation.y = flap;
      }
    } else if (u.type === 'bush_baby') {
      root.position.y = baseY + bounce * 0.85;
      if (parts.tail) parts.tail.rotation.z = Math.sin(phase * 2.0) * 0.6;
    } else if (u.type === 'roman_spearman') {
      if (parts.spear) parts.spear.visible = true;
      if (parts.spearArm) parts.spearArm.rotation.x = -1.25 - bounce * 0.5;
    } else if (u.type === 'terminator') {
      if (parts.weapon) parts.weapon.rotation.x = -1.05 - bounce * 0.35;
      if (parts.leftArm) parts.leftArm.rotation.x = -1.6 - bounce * 0.4;
    } else if (u.type === 'elf_archer') {
      if (parts.bow) parts.bow.rotation.x = -0.85 - bounce * 0.4;
    } else if (u.type === 'mage') {
      root.position.y = baseY + 0.35 + Math.sin(phase * 0.7) * 0.22;
      if (parts.staff) parts.staff.rotation.x = -0.6 - bounce * 0.45;
      if (parts.orb) parts.orb.scale.setScalar(0.18 + bounce * 0.08);
    } else if (u.type === 'ant') {
      if (parts.mandibles) {
        parts.mandibles[0].rotation.z = 0.35 + bounce * 0.45;
        parts.mandibles[1].rotation.z = -0.35 - bounce * 0.45;
      }
      if (parts.legs) {
        for (let i = 0; i < parts.legs.length; i++) {
          parts.legs[i].rotation.x = Math.sin(phase * 1.8 + i) * 0.55;
        }
      }
    }
  }

  getBroadcastTelemetry() {
    const alive = this.units.filter((u) => u.alive && u.burrowState !== 'digging');
    const standingNests = this.nests.filter((n) => n.alive);

    if (alive.length === 0 && standingNests.length === 0) {
      return {
        center: { x: 0, z: 0 },
        hotspot: { x: 0, z: 0 },
        spread: 14,
        battleAxis: { x: 1, z: 0 },
        teamACenter: { x: -10, z: 0 },
        teamBCenter: { x: 10, z: 0 },
        hero: null,
        drama: this.lastDramaEvent,
      };
    }

    let sumX = 0, sumZ = 0, count = 0;
    let ax = 0, az = 0, aCount = 0;
    let bx = 0, bz = 0, bCount = 0;
    let minX = 99, maxX = -99, minZ = 99, maxZ = -99;
    for (const u of alive) {
      sumX += u.x; sumZ += u.z; count++;
      if (u.team === 'A') { ax += u.x; az += u.z; aCount++; }
      else { bx += u.x; bz += u.z; bCount++; }
      if (u.x < minX) minX = u.x;
      if (u.x > maxX) maxX = u.x;
      if (u.z < minZ) minZ = u.z;
      if (u.z > maxZ) maxZ = u.z;
    }
    for (const n of standingNests) {
      sumX += n.x; sumZ += n.z; count++;
      if (n.team === 'A') { ax += n.x; az += n.z; aCount++; }
      else { bx += n.x; bz += n.z; bCount++; }
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    const center = { x: sumX / count, z: sumZ / count };
    const spread = Math.max(8, Math.hypot(maxX - minX, maxZ - minZ));

    const teamACenter = aCount > 0 ? { x: ax / aCount, z: az / aCount } : { x: center.x - 6, z: center.z };
    const teamBCenter = bCount > 0 ? { x: bx / bCount, z: bz / bCount } : { x: center.x + 6, z: center.z };
    const adx = teamBCenter.x - teamACenter.x;
    const adz = teamBCenter.z - teamACenter.z;
    const aLen = Math.hypot(adx, adz);
    const battleAxis = aLen > 1.2 ? { x: adx / aLen, z: adz / aLen } : { x: 1, z: 0 };

    // Smooth low-pass filtered combat hotspot (eliminates single-frame teleporting/twitching!)
    let rawHotX = center.x;
    let rawHotZ = center.z;
    if (this.hotspots.length > 0) {
      let hx = 0, hz = 0, hw = 0;
      for (const h of this.hotspots) {
        hx += h.x * h.weight;
        hz += h.z * h.weight;
        hw += h.weight;
      }
      rawHotX = hx / hw;
      rawHotZ = hz / hw;
    } else if (aCount > 0 && bCount > 0) {
      rawHotX = (teamACenter.x + teamBCenter.x) * 0.5;
      rawHotZ = (teamACenter.z + teamBCenter.z) * 0.5;
    }

    if (!this.hasSmoothHotspot) {
      this.smoothHotspot.x = rawHotX;
      this.smoothHotspot.z = rawHotZ;
      this.hasSmoothHotspot = true;
    } else {
      // Gentle smoothing so hotspot drifts smoothly toward sustained clash zones
      this.smoothHotspot.x += (rawHotX - this.smoothHotspot.x) * 0.08;
      this.smoothHotspot.z += (rawHotZ - this.smoothHotspot.z) * 0.08;
    }

    // Sticky Hero selection (adds stickiness bonus to current hero so close-up shots never flicker between units!)
    let hero = null;
    let heroScore = -1;
    for (const u of alive) {
      let s = 1;
      if (u.type === 'trex' || u.type === 'cyclops') s = 10;
      else if (u.type === 'elephant') s = 9.4;
      else if (u.type === 'tank') s = 9.0;
      else if (u.type === 'ape') s = 8.0;
      else if (u.type === 'terminator') s = 7.4;
      else if (u.type === 'unicorn') s = 6.5 + u.chargeMomentum * 3.5;
      else if (u.type === 'flamethrower') s = 6.2;
      else if (u.type === 'mage') s = 5.6;
      else if (u.type === 'ant' && u.carryingCorpseId) s = 5.5;
      else if (u.type === 'soldier' || u.type === 'elf_archer' || u.type === 'roman_spearman') s = 4.2;
      else if (u.type === 'zombie' || u.type === 'roman') s = 3.6;
      if (u.attackAnim > 0.2) s += 1.6;
      if (u.id === this.stickyHeroId) s += 3.2; // Strong hysteresis prevents rapid hero-switching!
      if (s > heroScore) {
        heroScore = s;
        hero = u;
      }
    }
    this.stickyHeroId = hero ? hero.id : null;

    return {
      center,
      hotspot: { x: this.smoothHotspot.x, z: this.smoothHotspot.z },
      spread,
      battleAxis,
      teamACenter,
      teamBCenter,
      hero,
      drama: this.lastDramaEvent,
    };
  }
}

function findNearest(list, x, z) {
  let best = list[0];
  let bestD = Infinity;
  for (const item of list) {
    const d = Math.hypot(item.x - x, item.z - z);
    if (d < bestD) {
      bestD = d;
      best = item;
    }
  }
  return best;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
