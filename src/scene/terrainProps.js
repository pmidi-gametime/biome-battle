import * as THREE from '../../vendor/three.module.min.js';
import { ARENA } from '../config/units.js';
import { getTerrainHeight } from './diorama.js';
import { toyMat } from './models.js';

const GEO = {
  sphere: new THREE.SphereGeometry(1, 12, 10),
  sphereLow: new THREE.SphereGeometry(1, 9, 7),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
  box: new THREE.BoxGeometry(1, 1, 1),
  cone: new THREE.ConeGeometry(1, 1, 8),
};

function makeConformedDisc(cx, cz, radius, yLift, colorHex, roughness, metalness = 0.05, opacity = 1.0, flat = false) {
  const geo = new THREE.RingGeometry(0.001, radius, 28, 4);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    // Gentle organic wavy perimeter so lakes & mud bogs look natural rather than rigid circles
    const ang = Math.atan2(lz, lx);
    const wobble = 1 + Math.sin(ang * 3 + cx * 0.7) * 0.07 + Math.cos(ang * 5 - cz * 0.6) * 0.04;
    let ox = lx * wobble;
    let oz = lz * wobble;
    // Clip live battlefield lakes/mud cleanly to the green diorama edges so edge-placed water forms a crisp cutaway!
    if (!flat) {
      const wx = THREE.MathUtils.clamp(cx + ox, -ARENA.HALF_W + 0.12, ARENA.HALF_W - 0.12);
      const wz = THREE.MathUtils.clamp(cz + oz, -ARENA.HALF_D + 0.12, ARENA.HALF_D - 0.12);
      ox = wx - cx;
      oz = wz - cz;
    }
    const wy = flat ? yLift : getTerrainHeight(cx + ox, cz + oz) + yLift;
    pos.setXYZ(i, ox, wy, oz);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness,
    metalness,
    transparent: opacity < 1,
    opacity,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/**
 * Builds a procedural 3D toy-box battlefield terrain prop (`wall`, `lake`, `mud`, `tree`).
 * When `forThumbnail` is true, builds centered on flat y=0 for crisp 3D dock portraits.
 */
export function createTerrainPropModel(type, x = 0, z = 0, rotationY = 0, forThumbnail = false) {
  const root = new THREE.Group();
  const baseY = forThumbnail ? 0 : getTerrainHeight(x, z);

  if (type === 'wall') {
    root.position.set(x, baseY, z);
    root.rotation.y = rotationY;

    const stoneMat = toyMat(0x9ea5b0, 0.76, 0.04);
    const darkStoneMat = toyMat(0x7c838f, 0.82, 0.04);
    const mossMat = toyMat(0x69a350, 0.78, 0.02);

    // Chunky main castle wall block
    const body = new THREE.Mesh(GEO.box, stoneMat);
    body.scale.set(2.35, 1.45, 1.15);
    body.position.y = 0.72;
    body.castShadow = true;
    body.receiveShadow = true;
    root.add(body);

    // Top stone cornice ledge
    const ledge = new THREE.Mesh(GEO.box, darkStoneMat);
    ledge.scale.set(2.48, 0.22, 1.28);
    ledge.position.y = 1.46;
    ledge.castShadow = true;
    ledge.receiveShadow = true;
    root.add(ledge);

    // 3 sculpted toy battlements / crenellations along top
    for (const bx of [-0.82, 0, 0.82]) {
      const merlon = new THREE.Mesh(GEO.box, stoneMat);
      merlon.scale.set(0.56, 0.42, 0.96);
      merlon.position.set(bx, 1.72, 0);
      merlon.castShadow = true;
      merlon.receiveShadow = true;
      root.add(merlon);
    }

    // Accent corner stones & tiny moss tufts at base
    for (const [ox, oz] of [[-0.95, 0.56], [0.88, -0.54]]) {
      const moss = new THREE.Mesh(GEO.sphereLow, mossMat);
      moss.scale.set(0.32, 0.16, 0.24);
      moss.position.set(ox, 0.12, oz);
      root.add(moss);
    }

    return { root };
  }

  if (type === 'lake') {
    root.position.set(x, 0, z);
    const r = forThumbnail ? 1.55 : 3.05;

    // Pale sandy-aqua shoreline rim + shimmering cerulean water surface
    const shore = makeConformedDisc(x, z, r * 1.12, 0.055, 0x9ce3f5, 0.55, 0.04, 0.85, forThumbnail);
    const water = makeConformedDisc(x, z, r, 0.09, 0x2ea8e6, 0.14, 0.12, 0.92, forThumbnail);
    const deep = makeConformedDisc(x, z, r * 0.62, 0.115, 0x1b83c9, 0.1, 0.15, 0.82, forThumbnail);
    root.add(shore, water, deep);

    // Cute tiny floating lilypad or foam highlight
    const lilyMat = toyMat(0x52b859, 0.5, 0.02);
    const lily = new THREE.Mesh(GEO.cyl, lilyMat);
    lily.scale.set(r * 0.15, 0.05, r * 0.15);
    const ly = forThumbnail ? 0.14 : getTerrainHeight(x + r * 0.3, z - r * 0.2) + 0.14;
    lily.position.set(r * 0.3, ly, -r * 0.2);
    root.add(lily);

    return { root };
  }

  if (type === 'mud') {
    root.position.set(x, 0, z);
    const r = forThumbnail ? 1.5 : 2.75;

    const outer = makeConformedDisc(x, z, r * 1.1, 0.055, 0x875e3b, 0.72, 0.02, 0.9, forThumbnail);
    const mire = makeConformedDisc(x, z, r, 0.088, 0x5c3c22, 0.22, 0.08, 0.96, forThumbnail);
    root.add(outer, mire);

    // Smooth glossy mud bubbles / wet earth clods
    const clodMat = toyMat(0x4b2f1a, 0.2, 0.1);
    const offsets = [
      [0.32, 0.22, 0.24],
      [-0.38, -0.18, 0.2],
      [0.08, -0.42, 0.17],
    ];
    for (const [fx, fz, rad] of offsets) {
      const ox = fx * r;
      const oz = fz * r;
      const clod = new THREE.Mesh(GEO.sphereLow, clodMat);
      clod.scale.set(rad * (forThumbnail ? 0.7 : 1.0), rad * 0.42, rad * (forThumbnail ? 0.7 : 1.0));
      const cy = forThumbnail ? 0.11 : getTerrainHeight(x + ox, z + oz) + 0.11;
      clod.position.set(ox, cy, oz);
      root.add(clod);
    }

    return { root };
  }

  if (type === 'fort') {
    root.position.set(x, baseY, z);
    root.rotation.y = rotationY;

    const stoneMat = toyMat(0xa5abb5, 0.74, 0.04);
    const darkStoneMat = toyMat(0x7c838f, 0.8, 0.04);
    const woodMat = toyMat(0x8d5b3c, 0.72, 0.03);
    const goldMat = toyMat(0xe5b84b, 0.4, 0.35);

    // Chunky central stone bastion keep
    const keep = new THREE.Mesh(GEO.box, stoneMat);
    keep.scale.set(3.0, 1.35, 3.0);
    keep.position.y = 0.68;
    keep.castShadow = true;
    keep.receiveShadow = true;
    root.add(keep);

    // Inner courtyard recess & upper stone trim
    const trim = new THREE.Mesh(GEO.box, darkStoneMat);
    trim.scale.set(3.16, 0.2, 3.16);
    trim.position.y = 1.42;
    trim.castShadow = true;
    trim.receiveShadow = true;
    root.add(trim);

    // 4 stout corner castle turrets with crenellations
    for (const [cx, cz] of [[-1.45, -1.45], [1.45, -1.45], [-1.45, 1.45], [1.45, 1.45]]) {
      const turret = new THREE.Mesh(GEO.cyl, stoneMat);
      turret.scale.set(0.62, 1.95, 0.62);
      turret.position.set(cx, 0.98, cz);
      turret.castShadow = true;
      turret.receiveShadow = true;
      root.add(turret);

      const cap = new THREE.Mesh(GEO.cyl, darkStoneMat);
      cap.scale.set(0.7, 0.24, 0.7);
      cap.position.set(cx, 2.02, cz);
      cap.castShadow = true;
      cap.receiveShadow = true;
      root.add(cap);
    }

    // Timber reinforced front gatehouse door
    const gate = new THREE.Mesh(GEO.box, woodMat);
    gate.scale.set(0.95, 0.95, 0.22);
    gate.position.set(0, 0.48, 1.48);
    root.add(gate);

    // Central flagpole + dynamic team banner (starts neutral cream, flips Blue/Red on capture!)
    const pole = new THREE.Mesh(GEO.cyl, woodMat);
    pole.scale.set(0.08, 3.4, 0.08);
    pole.position.set(0, 2.55, 0);
    pole.castShadow = true;
    root.add(pole);

    const finial = new THREE.Mesh(GEO.sphereLow, goldMat);
    finial.scale.setScalar(0.16);
    finial.position.set(0, 4.28, 0);
    root.add(finial);

    const flagPivot = new THREE.Group();
    flagPivot.position.set(0, 3.78, 0);
    // Dedicated per-instance material so capturing one Fort never mutates other Forts/Outposts!
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xefe6d0, roughness: 0.55, metalness: 0.05 });
    const flagMesh = new THREE.Mesh(GEO.box, flagMat);
    flagMesh.scale.set(1.45, 0.78, 0.09);
    flagMesh.position.set(0.74, 0, 0);
    flagMesh.castShadow = true;
    flagPivot.add(flagMesh);
    root.add(flagPivot);

    // Ground defense aura ring (only on live battlefield, hidden in thumbnail!)
    let auraRing = null;
    let auraMat = null;
    if (!forThumbnail) {
      const auraGeo = new THREE.RingGeometry(6.75, 7.2, 48);
      auraGeo.rotateX(-Math.PI / 2);
      const pos = auraGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i);
        const lz = pos.getZ(i);
        const wy = getTerrainHeight(x + lx, z + lz) - baseY + 0.09;
        pos.setY(i, wy);
      }
      auraGeo.computeVertexNormals();
      auraMat = new THREE.MeshBasicMaterial({
        color: 0xe6d6ad,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      auraRing = new THREE.Mesh(auraGeo, auraMat);
      root.add(auraRing);
    }

    return { root, flag: flagPivot, flagMat, auraRing, auraMat };
  }

  if (type === 'outpost') {
    root.position.set(x, baseY, z);
    root.rotation.y = rotationY;

    const stoneMat = toyMat(0x8e95a1, 0.78, 0.04);
    const timberMat = toyMat(0x9a653c, 0.72, 0.03);
    const darkWoodMat = toyMat(0x6e4425, 0.78, 0.03);
    const plankMat = toyMat(0xba824f, 0.68, 0.02);

    // Solid stone footing
    const base = new THREE.Mesh(GEO.box, stoneMat);
    base.scale.set(2.7, 0.55, 2.7);
    base.position.y = 0.28;
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);

    // 4 tall wooden watchtower support stilts
    for (const [px, pz] of [[-1.08, -1.08], [1.08, -1.08], [-1.08, 1.08], [1.08, 1.08]]) {
      const post = new THREE.Mesh(GEO.box, timberMat);
      post.scale.set(0.28, 3.0, 0.28);
      post.position.set(px, 1.72, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      root.add(post);
    }

    // Horizontal cross-braces halfway up the tower
    for (const [bx, bz, sx, sz] of [
      [0, 1.08, 2.25, 0.16],
      [0, -1.08, 2.25, 0.16],
      [1.08, 0, 0.16, 2.25],
      [-1.08, 0, 0.16, 2.25],
    ]) {
      const brace = new THREE.Mesh(GEO.box, darkWoodMat);
      brace.scale.set(sx, 0.18, sz);
      brace.position.set(bx, 1.65, bz);
      brace.castShadow = true;
      root.add(brace);
    }

    // Front wooden access ladder
    for (const lx of [-0.26, 0.26]) {
      const rail = new THREE.Mesh(GEO.box, darkWoodMat);
      rail.scale.set(0.08, 2.9, 0.08);
      rail.position.set(lx, 1.6, 1.24);
      rail.rotation.x = -0.1;
      root.add(rail);
    }
    for (let r = 0; r < 6; r++) {
      const rung = new THREE.Mesh(GEO.box, plankMat);
      rung.scale.set(0.56, 0.07, 0.07);
      rung.position.set(0, 0.65 + r * 0.44, 1.28 - r * 0.04);
      root.add(rung);
    }

    // Wide elevated sniper deck (y = 3.1) for up to 10 ranged units!
    const deck = new THREE.Mesh(GEO.box, plankMat);
    deck.scale.set(3.25, 0.28, 3.25);
    deck.position.y = 3.02;
    deck.castShadow = true;
    deck.receiveShadow = true;
    root.add(deck);

    // Low wooden parapet walls around the sniper deck
    const railDefs = [
      [0, -1.55, 3.25, 0.52, 0.18],
      [0, 1.55, 3.25, 0.52, 0.18],
      [-1.55, 0, 0.18, 0.52, 3.0],
      [1.55, 0, 0.18, 0.52, 3.0],
    ];
    for (const [rx, rz, sx, sy, sz] of railDefs) {
      const rail = new THREE.Mesh(GEO.box, timberMat);
      rail.scale.set(sx, sy, sz);
      rail.position.set(rx, 3.4, rz);
      rail.castShadow = true;
      rail.receiveShadow = true;
      root.add(rail);
    }

    // Corner pennant flagpole (flips to occupying team's color!)
    const pole = new THREE.Mesh(GEO.cyl, darkWoodMat);
    pole.scale.set(0.06, 1.85, 0.06);
    pole.position.set(1.48, 4.18, -1.48);
    root.add(pole);

    const flagPivot = new THREE.Group();
    flagPivot.position.set(1.48, 4.82, -1.48);
    // Dedicated per-instance material so each Outpost flag independently reflects its garrison team!
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xefe6d0, roughness: 0.55, metalness: 0.05 });
    const flagMesh = new THREE.Mesh(GEO.box, flagMat);
    flagMesh.scale.set(0.95, 0.48, 0.07);
    flagMesh.position.set(0.48, 0, 0);
    flagPivot.add(flagMesh);
    root.add(flagPivot);

    // 3D Health Bar (hidden until tower takes damage!)
    let hpBarGroup = null;
    let hpBarFill = null;
    if (!forThumbnail) {
      hpBarGroup = new THREE.Group();
      hpBarGroup.position.set(0, 5.55, 0);
      hpBarGroup.visible = false;

      const bg = new THREE.Mesh(
        GEO.box,
        new THREE.MeshBasicMaterial({ color: 0x1b202b, transparent: true, opacity: 0.78 })
      );
      bg.scale.set(2.4, 0.24, 0.08);
      hpBarGroup.add(bg);

      hpBarFill = new THREE.Mesh(GEO.box, new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
      hpBarFill.scale.set(2.28, 0.16, 0.1);
      hpBarGroup.add(hpBarFill);
      root.add(hpBarGroup);
    }

    return { root, flag: flagPivot, flagMat, hpBarGroup, hpBarFill };
  }

  // Default: 'tree' — lush sculpted toy-box tree with optional burning flame aura!
  root.position.set(x, baseY, z);
  root.rotation.y = rotationY;
  const scale = forThumbnail ? 1.0 : 0.92 + ((Math.abs(Math.sin(x * 13.7 + z * 7.3)) * 0.34));

  const trunkMat = toyMat(0x8d5b3c, 0.75, 0.02);
  const shades = [0x58a346, 0x6cb84e, 0x4b9140];
  const leafMat = toyMat(shades[Math.floor(Math.abs(x * 3 + z * 5)) % shades.length], 0.6, 0.02);

  const trunk = new THREE.Mesh(GEO.cyl, trunkMat);
  trunk.scale.set(0.24 * scale, 1.4 * scale, 0.24 * scale);
  trunk.position.y = 0.7 * scale;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  root.add(trunk);

  const puffs = [
    [0, 1.85, 0, 0.98],
    [0.52, 1.5, 0.24, 0.64],
    [-0.48, 1.55, -0.28, 0.66],
    [0.12, 1.58, -0.48, 0.58],
  ];
  for (const [ox, oy, oz, pr] of puffs) {
    const puff = new THREE.Mesh(GEO.sphere, leafMat);
    puff.scale.setScalar(pr * scale);
    puff.position.set(ox * scale, oy * scale, oz * scale);
    puff.castShadow = true;
    puff.receiveShadow = true;
    root.add(puff);
  }

  // Hidden burning flame aura for flammable forest fires!
  const fireAura = new THREE.Group();
  const f1 = new THREE.Mesh(GEO.cone, new THREE.MeshBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.82 }));
  f1.scale.set(0.95 * scale, 1.85 * scale, 0.95 * scale);
  f1.position.y = 1.9 * scale;
  const f2 = new THREE.Mesh(GEO.cone, new THREE.MeshBasicMaterial({ color: 0xffe45c, transparent: true, opacity: 0.9 }));
  f2.scale.set(0.62 * scale, 1.45 * scale, 0.62 * scale);
  f2.position.set(0.22 * scale, 1.7 * scale, 0.16 * scale);
  fireAura.add(f1, f2);
  fireAura.visible = false;
  root.add(fireAura);

  return { root, fireAura };
}
