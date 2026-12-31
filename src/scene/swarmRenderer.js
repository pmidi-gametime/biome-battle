import * as THREE from '../../vendor/three.module.min.js';
import { TEAMS } from '../config/units.js';
import { getTerrainHeight } from './diorama.js';
import { createUnitModel } from './models.js';

export const SWARM_TYPES = new Set(['ant', 'rat', 'zombie', 'soldier']);
const MAX_PER_BUCKET = 1300;

/**
 * Merges a list of { geometry, matrix, color } entries into a single vertex-colored BufferGeometry
 * with zero external dependencies (no BufferGeometryUtils needed).
 */
function mergeVertexColoredGeometries(entries) {
  let totalVerts = 0;
  const prepared = [];

  for (const entry of entries) {
    const g = entry.geometry.index ? entry.geometry.toNonIndexed() : entry.geometry.clone();
    g.applyMatrix4(entry.matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    const count = g.attributes.position.count;
    totalVerts += count;
    prepared.push({ g, color: entry.color, count });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const { g, color, count } of prepared) {
    positions.set(g.attributes.position.array, offset * 3);
    normals.set(g.attributes.normal.array, offset * 3);
    for (let i = 0; i < count; i++) {
      const idx = (offset + i) * 3;
      colors[idx] = color.r;
      colors[idx + 1] = color.g;
      colors[idx + 2] = color.b;
    }
    offset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

/**
 * Bakes all static body sub-meshes of a toy-box unit model into ONE merged vertex-colored BufferGeometry!
 * Guarantees the InstancedMesh miniature looks 100% identical to createUnitModel().
 */
function bakeUnitBodyGeometry(type, teamId) {
  const { root, parts } = createUnitModel(type, teamId);
  if (parts.baseRing) parts.baseRing.visible = false;
  if (parts.infectRing) parts.infectRing.visible = false;
  if (parts.panicBadge) parts.panicBadge.visible = false;
  if (parts.fireAura) parts.fireAura.visible = false;
  if (parts.muzzleFlash) parts.muzzleFlash.visible = false;

  root.updateMatrixWorld(true);
  const entries = [];
  const tmpColor = new THREE.Color();

  parts.body.traverse((obj) => {
    if (!obj.isMesh || !obj.visible) return;
    tmpColor.copy(obj.material.color);
    entries.push({
      geometry: obj.geometry,
      matrix: obj.matrixWorld.clone(),
      color: tmpColor.clone(),
    });
  });

  return mergeVertexColoredGeometries(entries);
}

function buildMergedOverlayGeometries() {
  const m = new THREE.Matrix4();

  // Base disc (unit radius 1.0, scaled per unit type)
  const baseGeo = new THREE.CylinderGeometry(1, 1.08, 0.08, 16);
  baseGeo.translate(0, 0.04, 0);

  // Rat glowing red eyes pair baked at Rat head eye offset
  const eyeSphere = new THREE.SphereGeometry(0.044, 6, 5);
  const ratEyesGeo = mergeVertexColoredGeometries([
    { geometry: eyeSphere, matrix: m.clone().makeTranslation(-0.068, 0.26, 0.32), color: new THREE.Color(0xff1426) },
    { geometry: eyeSphere, matrix: m.clone().makeTranslation(0.068, 0.26, 0.32), color: new THREE.Color(0xff1426) },
  ]);
  eyeSphere.dispose();

  // Soldier muzzle flash at AR-15 barrel tip
  const flashGeo = new THREE.SphereGeometry(1, 7, 5);
  flashGeo.scale(0.15, 0.15, 0.24);
  flashGeo.translate(0.22, 0.86, 0.94);

  // Zombie infection lime ring
  const infectGeo = new THREE.TorusGeometry(1, 0.14, 6, 18);
  infectGeo.rotateX(Math.PI / 2);

  // Floating panic badge (!)
  const cap = new THREE.CapsuleGeometry(0.055, 0.2, 4, 8);
  const dot = new THREE.SphereGeometry(0.08, 6, 5);
  const panicGeo = mergeVertexColoredGeometries([
    { geometry: cap, matrix: m.clone().makeTranslation(0, 0.26, 0), color: new THREE.Color(0xffd23f) },
    { geometry: dot, matrix: m.clone().makeTranslation(0, 0, 0), color: new THREE.Color(0xffd23f) },
  ]);
  cap.dispose();
  dot.dispose();

  // Flickering 3-cone burning flame aura
  const cone = new THREE.ConeGeometry(1, 1, 7);
  const fireGeo = mergeVertexColoredGeometries([
    {
      geometry: cone,
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(0, 0.52, 0), new THREE.Quaternion(), new THREE.Vector3(0.42, 0.92, 0.42)),
      color: new THREE.Color(0xff5a1f),
    },
    {
      geometry: cone,
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(0.14, 0.45, 0.1), new THREE.Quaternion(), new THREE.Vector3(0.3, 0.74, 0.3)),
      color: new THREE.Color(0xffa62b),
    },
    {
      geometry: cone,
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(-0.12, 0.4, -0.08), new THREE.Quaternion(), new THREE.Vector3(0.22, 0.58, 0.22)),
      color: new THREE.Color(0xfff078),
    },
  ]);
  cone.dispose();

  return { baseGeo, ratEyesGeo, flashGeo, infectGeo, panicGeo, fireGeo };
}

/**
 * Renders ALL Ants, Rats, Zombies, and Modern Soldiers (up to 1,200+ units!)
 * in ~12 total WebGL draw calls using merged vertex-colored InstancedMeshes!
 */
export class SwarmInstancedRenderer {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    this.bodyMeshes = {};
    this.bodyCounts = {};

    const bodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.48,
      metalness: 0.04,
    });

    for (const type of SWARM_TYPES) {
      for (const teamId of ['A', 'B']) {
        const key = `${type}_${teamId}`;
        const geo = bakeUnitBodyGeometry(type, teamId);
        const im = new THREE.InstancedMesh(geo, bodyMat, MAX_PER_BUCKET);
        im.count = 0;
        im.frustumCulled = false;
        // Skip shadow-casting on tiny Ants & Rats; Zombies & Soldiers toggle shadows automatically when crowded
        im.castShadow = type === 'soldier' || type === 'zombie';
        im.receiveShadow = true;
        this.group.add(im);
        this.bodyMeshes[key] = im;
        this.bodyCounts[key] = 0;
      }
    }

    const ov = buildMergedOverlayGeometries();

    const makeOverlay = (geo, mat, max = MAX_PER_BUCKET) => {
      const im = new THREE.InstancedMesh(geo, mat, max);
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
      this.group.add(im);
      return im;
    };

    this.baseRingA = makeOverlay(ov.baseGeo, new THREE.MeshStandardMaterial({ color: TEAMS.A.colorInt, roughness: 0.35, metalness: 0.08 }));
    this.baseRingB = makeOverlay(ov.baseGeo, new THREE.MeshStandardMaterial({ color: TEAMS.B.colorInt, roughness: 0.35, metalness: 0.08 }));
    this.ratRedEyes = makeOverlay(ov.ratEyesGeo, new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.soldierFlash = makeOverlay(ov.flashGeo, new THREE.MeshBasicMaterial({ color: 0xffe46b }));
    this.infectRing = makeOverlay(ov.infectGeo, new THREE.MeshBasicMaterial({ color: 0x8dff42, transparent: true, opacity: 0.78 }));
    this.panicBadge = makeOverlay(ov.panicGeo, new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.fireAura = makeOverlay(ov.fireGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.86 }));

    this.dummy = new THREE.Object3D();
    this.ovDummy = new THREE.Object3D();
  }

  pushBody(type, teamId, matrix) {
    const key = `${type}_${teamId}`;
    const idx = this.bodyCounts[key];
    if (idx >= MAX_PER_BUCKET) return;
    this.bodyMeshes[key].setMatrixAt(idx, matrix);
    this.bodyCounts[key] = idx + 1;
  }

  sync(units, corpses, elapsed, finished, winner) {
    // Reset all counters
    for (const key in this.bodyCounts) this.bodyCounts[key] = 0;
    let cntBaseA = 0;
    let cntBaseB = 0;
    let cntRedEyes = 0;
    let cntFlash = 0;
    let cntInfect = 0;
    let cntPanic = 0;
    let cntFire = 0;

    // Auto-skip shadow casting on instanced soldiers/zombies past 450 total units for locked 60fps
    const heavyShadowCast = units.length <= 450;
    this.bodyMeshes.soldier_A.castShadow = heavyShadowCast;
    this.bodyMeshes.soldier_B.castShadow = heavyShadowCast;
    this.bodyMeshes.zombie_A.castShadow = heavyShadowCast;
    this.bodyMeshes.zombie_B.castShadow = heavyShadowCast;

    const d = this.dummy;
    const od = this.ovDummy;

    // --- LIVING SWARM UNITS ---
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u.alive || !u.isInstanced || u.burrowState === 'digging') continue;

      const baseY = getTerrainHeight(u.x, u.z) + (u.yOffset || 0);
      let popScale = 1;
      if (u.popProgress < 1) {
        const t = u.popProgress;
        popScale = Math.max(0.01, t < 0.7 ? (t / 0.7) * 1.14 : 1.14 - ((t - 0.7) / 0.3) * 0.14);
      }

      const isCelebrating = finished && u.team === winner;
      let sx = popScale;
      let sy = popScale;
      let sz = popScale;
      let hop = 0;
      let rotX = 0;
      let rotZ = 0;
      let lunge = 0;

      if (isCelebrating) {
        const phase = elapsed * 13.5 + u.id * 1.9;
        const bounce = Math.abs(Math.sin(phase));
        const jumpH = u.type === 'ant' || u.type === 'rat' ? 0.24 : 0.44;
        hop = bounce * jumpH;
        const stretch = 1 + (bounce - 0.35) * 0.14;
        const sq = 1 / Math.sqrt(stretch);
        sx *= sq;
        sy *= stretch;
        sz *= sq;
        rotZ = Math.sin(phase * 0.5) * 0.18;
      } else {
        const hopAmp = u.type === 'ant' || u.type === 'rat' ? 0.06 : 0.09;
        const panicBoost = u.fleeTimer > 0 ? 1.45 : 1.0;
        hop = Math.abs(Math.sin(u.walkPhase)) * hopAmp * panicBoost;
        rotZ = Math.sin(u.walkPhase) * (u.fleeTimer > 0 ? 0.2 : u.type === 'zombie' ? 0.16 : 0.08);

        const atkArc = Math.sin(u.attackAnim * Math.PI);
        if (u.type === 'soldier') {
          rotX = -atkArc * 0.15;
          lunge = -atkArc * 0.1;
        } else {
          lunge = atkArc * (u.type === 'rat' ? 0.26 : 0.22);
          rotX = atkArc * (u.type === 'zombie' ? 0.28 : 0.24);
          if (u.type === 'rat') hop += atkArc * 0.14;
        }

        if (u.hitFlash > 0 && u.popProgress >= 1) {
          const sq = 1 + u.hitFlash * 0.12;
          sx *= sq;
          sy /= sq;
          sz *= sq;
        }
      }

      const sinF = Math.sin(u.facing);
      const cosF = Math.cos(u.facing);
      const px = u.x + sinF * lunge;
      const pz = u.z + cosF * lunge;

      d.position.set(px, baseY + hop, pz);
      d.rotation.set(rotX, u.facing, rotZ, 'YXZ');
      d.scale.set(sx, sy, sz);
      d.updateMatrix();
      this.pushBody(u.type, u.team, d.matrix);

      // Team Base Ring (flat on ground under living unit)
      const ringR = u.type === 'ant' || u.type === 'rat' ? 0.32 : 0.46;
      od.position.set(u.x, baseY, u.z);
      od.rotation.set(0, 0, 0);
      od.scale.set(ringR * popScale, popScale, ringR * popScale);
      od.updateMatrix();
      if (u.team === 'A') {
        if (cntBaseA < MAX_PER_BUCKET) this.baseRingA.setMatrixAt(cntBaseA++, od.matrix);
      } else {
        if (cntBaseB < MAX_PER_BUCKET) this.baseRingB.setMatrixAt(cntBaseB++, od.matrix);
      }

      // Rat glowing RED eyes when attacking!
      if (u.type === 'rat' && u.redEyesActive && !isCelebrating && cntRedEyes < MAX_PER_BUCKET) {
        this.ratRedEyes.setMatrixAt(cntRedEyes++, d.matrix);
      }

      // Soldier AR-15 bright muzzle flash!
      if (u.type === 'soldier' && u.attackAnim >= 0.72 && !isCelebrating && cntFlash < MAX_PER_BUCKET) {
        this.soldierFlash.setMatrixAt(cntFlash++, d.matrix);
      }

      // Zombie Infection Ring!
      if (u.infectedByTeam && !isCelebrating && cntInfect < MAX_PER_BUCKET) {
        const ir = u.type === 'ant' || u.type === 'rat' ? 0.45 : 0.62;
        od.position.set(u.x, baseY + 0.24, u.z);
        od.rotation.set(0, elapsed * 2.5 + u.id, 0);
        od.scale.setScalar(ir);
        od.updateMatrix();
        this.infectRing.setMatrixAt(cntInfect++, od.matrix);
      }

      // Panic (!) badge when overwhelmed & fleeing!
      if (u.fleeTimer > 0 && !isCelebrating && cntPanic < MAX_PER_BUCKET) {
        const badgeY = u.type === 'ant' || u.type === 'rat' ? 0.92 : 1.95;
        od.position.set(u.x, baseY + badgeY + Math.sin(elapsed * 16 + u.id) * 0.14, u.z);
        od.rotation.set(0, elapsed * 4.5 + u.id, 0);
        od.scale.setScalar(1);
        od.updateMatrix();
        this.panicBadge.setMatrixAt(cntPanic++, od.matrix);
      }

      // Flickering 3D Fire Aura when burning!
      if (u.burnTimer > 0 && !isCelebrating && cntFire < MAX_PER_BUCKET) {
        const fs = u.type === 'ant' || u.type === 'rat' ? 0.55 : 0.82;
        const flick = 0.85 + Math.sin(elapsed * 26 + u.id) * 0.24;
        od.position.set(u.x, baseY + 0.22, u.z);
        od.rotation.set(0, elapsed * 7.0 + u.id, 0);
        od.scale.set(fs * flick, fs * (0.9 + Math.cos(elapsed * 31 + u.id) * 0.28), fs * flick);
        od.updateMatrix();
        this.fireAura.setMatrixAt(cntFire++, od.matrix);
      }
    }

    // --- TUMBLED SWARM CORPSES (dragged by Ants or twitching to resurrect as Zombies!) ---
    for (let i = 0; i < corpses.length; i++) {
      const c = corpses[i];
      if (!c.isInstanced || c.consumed) continue;

      const y = getTerrainHeight(c.x, c.z);
      const hasCarriers = c.carrierIds ? c.carrierIds.length > 0 : Boolean(c.carrierId);
      const lift = hasCarriers ? 0.24 : 0.14;
      const twitch = c.resurrectingForTeam ? Math.sin(c.age * 45) * 0.05 : 0;
      const shrink = !hasCarriers && c.age > 22 ? Math.max(0.01, 1 - (c.age - 22) / 1.5) : 1;

      d.position.set(c.x + twitch, y + lift, c.z);
      d.rotation.set(0, c.facing || 0, c.tumble * (Math.PI * 0.47) * c.tumbleAxis, 'YXZ');
      d.scale.setScalar(shrink);
      d.updateMatrix();
      this.pushBody(c.type, c.team, d.matrix);

      if (c.resurrectingForTeam && cntInfect < MAX_PER_BUCKET) {
        const ir = c.type === 'ant' || c.type === 'rat' ? 0.48 : 0.65;
        od.position.set(c.x, y + 0.24, c.z);
        od.rotation.set(0, elapsed * 3.5 + c.id, 0);
        od.scale.setScalar(ir);
        od.updateMatrix();
        this.infectRing.setMatrixAt(cntInfect++, od.matrix);
      }
    }

    // Commit counts & dirty flags
    for (const key in this.bodyMeshes) {
      const im = this.bodyMeshes[key];
      im.count = this.bodyCounts[key];
      im.instanceMatrix.needsUpdate = true;
    }

    const commit = (im, count) => {
      im.count = count;
      im.instanceMatrix.needsUpdate = true;
    };
    commit(this.baseRingA, cntBaseA);
    commit(this.baseRingB, cntBaseB);
    commit(this.ratRedEyes, cntRedEyes);
    commit(this.soldierFlash, cntFlash);
    commit(this.infectRing, cntInfect);
    commit(this.panicBadge, cntPanic);
    commit(this.fireAura, cntFire);
  }
}
