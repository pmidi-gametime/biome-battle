import * as THREE from '../../vendor/three.module.min.js';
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
    const ox = lx * wobble;
    const oz = lz * wobble;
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
