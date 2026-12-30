import * as THREE from '../../vendor/three.module.min.js';
import { ARENA, TEAMS } from '../config/units.js';

/**
 * Gentle rolling hills across the tabletop plains diorama.
 * Flattens smoothly near the outer bevel edges so the tabletop slab meets neatly.
 */
export function getTerrainHeight(x, z) {
  const edgeX = Math.max(0, 1 - Math.pow(Math.abs(x) / (ARENA.HALF_W - 0.5), 4));
  const edgeZ = Math.max(0, 1 - Math.pow(Math.abs(z) / (ARENA.HALF_D - 0.5), 4));
  const falloff = Math.min(1, edgeX * edgeZ);

  const raw =
    Math.sin(x * 0.14 + 0.6) * Math.cos(z * 0.16 - 0.3) * 0.42 +
    Math.sin(x * 0.28 - z * 0.21) * 0.18 +
    Math.cos(x * 0.08 + z * 0.09) * 0.22;

  // Strictly >= 0 everywhere so rolling valleys never dip below the tabletop turf lip
  return Math.max(0, (raw + 0.82) * 0.54) * falloff;
}

/**
 * Creates a rounded tabletop plains diorama with layered earth strata,
 * oak wooden frame, soft hills, perimeter toy-box trees, pebbles, wildflowers,
 * and interactive planning overlays (team territory tints + brush cursor ring).
 */
export function createPlainsDiorama(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // Soft sunlit sky dome background
  scene.background = new THREE.Color(0xdbeeff);
  scene.fog = new THREE.FogExp2(0xdbeeff, 0.0042);

  // Warm studio-tabletop backdrop plane far beneath expanded diorama
  const tableMat = new THREE.MeshStandardMaterial({
    color: 0xe9e1d2,
    roughness: 0.92,
    metalness: 0.0,
  });
  const tableMesh = new THREE.Mesh(new THREE.CircleGeometry(220, 48), tableMat);
  tableMesh.rotation.x = -Math.PI / 2;
  tableMesh.position.y = -4.2;
  tableMesh.receiveShadow = true;
  group.add(tableMesh);

  // Soft directional sunlight + sky/ground hemisphere bounce
  const hemi = new THREE.HemisphereLight(0xf6fbff, 0xc9b48a, 0.95);
  hemi.position.set(0, 50, 0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff6e5, 1.55);
  sun.position.set(34, 52, 28);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 8;
  sun.shadow.camera.far = 150;
  const d = 46;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0x9bd0ff, 0.42);
  rim.position.set(-28, 18, -22);
  scene.add(rim);

  const width = ARENA.HALF_W * 2;
  const depth = ARENA.HALF_D * 2;

  // --- Sculpted Grass Top Surface (clickable raycast target) ---
  const segX = 96;
  const segZ = 64;
  const groundGeo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  groundGeo.rotateX(-Math.PI / 2);

  const pos = groundGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color(0x74b857);
  const cMid = new THREE.Color(0x88cb62);
  const cHigh = new THREE.Color(0x9fd76f);
  const cPath = new THREE.Color(0xcab683);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    // Subtle meadow variation + soft sunlit hilltops + faint center dirt path
    const t = THREE.MathUtils.clamp(y / 0.88, 0, 1);
    if (t < 0.5) {
      tmpColor.lerpColors(cLow, cMid, t * 2);
    } else {
      tmpColor.lerpColors(cMid, cHigh, (t - 0.5) * 2);
    }
    // Gentle organic mottled patches
    const patch = Math.sin(x * 0.45) * Math.sin(z * 0.45) * 0.04;
    tmpColor.offsetHSL(patch * 0.25, 0, patch);

    // Subtle warm path across the middle plains
    const pathWave = Math.sin(x * 0.12) * 2.4;
    const distFromPath = Math.abs(z - pathWave);
    if (distFromPath < 2.2) {
      const blend = (1 - distFromPath / 2.2) * 0.22;
      tmpColor.lerp(cPath, blend);
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  groundGeo.computeVertexNormals();

  const groundMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.02,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  groundMesh.name = 'plains-ground';
  group.add(groundMesh);

  // --- Tabletop Diorama Layered Base (Turf lip strictly below y=0 + Earth Strata + Wooden Plinth) ---
  const turfLip = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.35, 0.55, depth + 0.35),
    new THREE.MeshStandardMaterial({ color: 0x6ca94e, roughness: 0.82 })
  );
  turfLip.position.y = -0.35;
  turfLip.receiveShadow = true;
  group.add(turfLip);

  const soilStratum = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.55, 1.45, depth + 0.55),
    new THREE.MeshStandardMaterial({ color: 0x9c6e49, roughness: 0.9 })
  );
  soilStratum.position.y = -1.25;
  soilStratum.castShadow = true;
  soilStratum.receiveShadow = true;
  group.add(soilStratum);

  const rockStratum = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.75, 1.1, depth + 0.75),
    new THREE.MeshStandardMaterial({ color: 0x766c65, roughness: 0.88 })
  );
  rockStratum.position.y = -2.45;
  rockStratum.castShadow = true;
  rockStratum.receiveShadow = true;
  group.add(rockStratum);

  // Warm beveled birch/oak toy-box frame plinth at the bottom
  const woodPlinth = new THREE.Mesh(
    new THREE.BoxGeometry(width + 1.9, 1.15, depth + 1.9),
    new THREE.MeshStandardMaterial({ color: 0xd8a872, roughness: 0.55, metalness: 0.04 })
  );
  woodPlinth.position.y = -3.55;
  woodPlinth.castShadow = true;
  woodPlinth.receiveShadow = true;
  group.add(woodPlinth);

  // --- Decorative Toy-Box Perimeter Props (keep combat field wide open!) ---
  const decorGroup = new THREE.Group();
  group.add(decorGroup);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8d5b3c, roughness: 0.75 });
  const leafMats = [
    new THREE.MeshStandardMaterial({ color: 0x5ea649, roughness: 0.62 }),
    new THREE.MeshStandardMaterial({ color: 0x73bc52, roughness: 0.62 }),
    new THREE.MeshStandardMaterial({ color: 0x4f9443, roughness: 0.62 }),
  ];

  // Deterministic pseudo-random helper so diorama looks artfully composed every load
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  function addToyTree(x, z, scale = 1) {
    const t = new THREE.Group();
    const y = getTerrainHeight(x, z);
    t.position.set(x, y, z);

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16 * scale, 0.28 * scale, 1.25 * scale, 10),
      trunkMat
    );
    trunk.position.y = 0.62 * scale;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    t.add(trunk);

    const mat = leafMats[Math.floor(rand() * leafMats.length)];
    const puffOffsets = [
      [0, 1.65, 0, 0.85],
      [0.45, 1.35, 0.2, 0.56],
      [-0.42, 1.4, -0.25, 0.58],
      [0.1, 1.42, -0.42, 0.52],
    ];
    for (const [ox, oy, oz, r] of puffOffsets) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r * scale, 14, 12), mat);
      puff.position.set(ox * scale, oy * scale, oz * scale);
      puff.castShadow = true;
      puff.receiveShadow = true;
      t.add(puff);
    }
    decorGroup.add(t);
  }

  // Place stylized toy trees along the back & corner perimeter edges of the expanded 72x48 plains
  const treeSpots = [
    [-33.8, -21.8, 1.4], [-30.2, -22.4, 1.05], [-23.5, -22.2, 1.18],
    [-15.2, -22.4, 1.0], [-7.5, -22.3, 0.92], [8.2, -22.2, 1.15],
    [16.8, -22.4, 1.05], [24.2, -22.1, 1.12], [31.2, -22.0, 1.38],
    [34.0, -19.8, 1.0], [-34.2, 20.6, 1.28], [-30.0, 22.1, 0.98],
    [29.8, 22.0, 1.18], [33.8, 20.4, 1.04], [-34.4, -7.2, 0.98],
    [-34.2, 6.8, 1.06], [34.4, -6.5, 1.0], [34.2, 8.2, 1.08],
  ];
  for (const [x, z, s] of treeSpots) {
    addToyTree(x, z, s);
  }

  // Smooth river pebble clusters near perimeter
  const pebbleMat = new THREE.MeshStandardMaterial({ color: 0xb9b4ab, roughness: 0.65 });
  const pebbleDarkMat = new THREE.MeshStandardMaterial({ color: 0x9c968d, roughness: 0.7 });
  for (let i = 0; i < 36; i++) {
    const onTopBottom = rand() > 0.35;
    let x, z;
    if (onTopBottom) {
      x = (rand() * 2 - 1) * (ARENA.HALF_W - 2.2);
      z = (rand() > 0.5 ? 1 : -1) * (ARENA.HALF_D - 1.1 - rand() * 1.4);
    } else {
      x = (rand() > 0.5 ? 1 : -1) * (ARENA.HALF_W - 1.1 - rand() * 1.4);
      z = (rand() * 2 - 1) * (ARENA.HALF_D - 2.5);
    }
    const r = 0.22 + rand() * 0.35;
    const stone = new THREE.Mesh(
      new THREE.SphereGeometry(r, 10, 8),
      rand() > 0.5 ? pebbleMat : pebbleDarkMat
    );
    stone.scale.set(1.25, 0.58, 0.95);
    stone.position.set(x, getTerrainHeight(x, z) + r * 0.24, z);
    stone.rotation.y = rand() * Math.PI;
    stone.castShadow = true;
    stone.receiveShadow = true;
    decorGroup.add(stone);
  }

  // Scattered tiny wildflower clusters across the open field (flat/tiny so units step right over)
  const flowerPalette = [0xfff49a, 0xffffff, 0xffb3c6, 0xa8d8ff];
  const flowerGeo = new THREE.SphereGeometry(0.11, 6, 5);
  for (let i = 0; i < 125; i++) {
    const x = (rand() * 2 - 1) * (ARENA.HALF_W - 2);
    const z = (rand() * 2 - 1) * (ARENA.HALF_D - 2);
    const col = flowerPalette[Math.floor(rand() * flowerPalette.length)];
    const f = new THREE.Mesh(
      flowerGeo,
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 })
    );
    f.scale.set(1, 0.5, 1);
    f.position.set(x, getTerrainHeight(x, z) + 0.05, z);
    decorGroup.add(f);
  }

  // Tiny wooden corner fence posts along front/back center edges for miniature charm
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0xcfa475, roughness: 0.72 });
  for (const side of [-1, 1]) {
    for (let x = -4; x <= 4; x += 2) {
      const z = side * (ARENA.HALF_D - 0.55);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.72, 8), fenceMat);
      post.position.set(x, getTerrainHeight(x, z) + 0.32, z);
      post.castShadow = true;
      decorGroup.add(post);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.1, 0.08), fenceMat);
    const rz = side * (ARENA.HALF_D - 0.55);
    rail.position.set(0, getTerrainHeight(0, rz) + 0.48, rz);
    rail.castShadow = true;
    decorGroup.add(rail);
  }

  // --- Planning Mode Territory Overlays (Team A Blue Zone, Team B Red Zone, Center Chalk Line) ---
  const planningOverlay = new THREE.Group();
  group.add(planningOverlay);

  function createZoneHighlight(minX, maxX, colorInt) {
    const w = maxX - minX;
    const dZone = (ARENA.HALF_D - ARENA.EDGE_MARGIN) * 2;
    const geo = new THREE.PlaneGeometry(w, dZone, 40, 32);
    geo.rotateX(-Math.PI / 2);
    const cx = (minX + maxX) * 0.5;
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const wx = p.getX(i) + cx;
      const wz = p.getZ(i);
      p.setY(i, getTerrainHeight(wx, wz) + 0.06);
    }
    const mat = new THREE.MeshBasicMaterial({
      color: colorInt,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.x = cx;
    return mesh;
  }

  const zoneA = createZoneHighlight(TEAMS.A.minX, TEAMS.A.maxX, TEAMS.A.colorInt);
  const zoneB = createZoneHighlight(TEAMS.B.minX, TEAMS.B.maxX, TEAMS.B.colorInt);
  planningOverlay.add(zoneA, zoneB);

  // Dashed painted chalk divider line down x = 0
  const chalkMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  for (let z = -ARENA.HALF_D + 1.5; z <= ARENA.HALF_D - 1.5; z += 1.6) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.9), chalkMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(0, getTerrainHeight(0, z) + 0.09, z);
    planningOverlay.add(dash);
  }

  // --- Interactive Battle-Draw Brush Cursor Ring (conforms smoothly to rolling hills!) ---
  const brushRingGroup = new THREE.Group();
  const outerRingGeo = new THREE.RingGeometry(0.86, 1.0, 40, 1);
  outerRingGeo.rotateX(-Math.PI / 2);
  const outerUnitXZ = [];
  {
    const p = outerRingGeo.attributes.position;
    for (let i = 0; i < p.count; i++) outerUnitXZ.push(p.getX(i), p.getZ(i));
  }
  const outerRingMat = new THREE.MeshBasicMaterial({
    color: TEAMS.A.colorInt,
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
  outerRing.frustumCulled = false;

  // Multi-ring radial fill disc so large brush circles hug convex hilltops with zero clipping
  const fillDiscGeo = new THREE.RingGeometry(0.001, 0.86, 40, 4);
  fillDiscGeo.rotateX(-Math.PI / 2);
  const fillUnitXZ = [];
  {
    const p = fillDiscGeo.attributes.position;
    for (let i = 0; i < p.count; i++) fillUnitXZ.push(p.getX(i), p.getZ(i));
  }
  const fillDiscMat = new THREE.MeshBasicMaterial({
    color: TEAMS.A.colorInt,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const fillDisc = new THREE.Mesh(fillDiscGeo, fillDiscMat);
  fillDisc.frustumCulled = false;

  brushRingGroup.add(outerRing, fillDisc);
  brushRingGroup.visible = false;
  group.add(brushRingGroup);

  function setPlanningPhase(phase) {
    if (phase === 'plan') {
      planningOverlay.visible = true;
      zoneA.material.opacity = 0.12;
      zoneB.material.opacity = 0.12;
    } else {
      planningOverlay.visible = false;
      brushRingGroup.visible = false;
    }
  }

  function conformBrushGeo(geo, unitXZ, cx, cz, r, yLift) {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const wx = cx + unitXZ[i * 2] * r;
      const wz = cz + unitXZ[i * 2 + 1] * r;
      p.setXYZ(i, wx, getTerrainHeight(wx, wz) + yLift, wz);
    }
    p.needsUpdate = true;
  }

  function updateBrushCursor(visible, x, z, radius, colorInt) {
    brushRingGroup.visible = visible;
    if (!visible) return;
    const r = Math.max(0.55, radius);
    conformBrushGeo(outerRingGeo, outerUnitXZ, x, z, r, 0.14);
    conformBrushGeo(fillDiscGeo, fillUnitXZ, x, z, r, 0.13);
    outerRingMat.color.setHex(colorInt);
    fillDiscMat.color.setHex(colorInt);
  }

  return {
    group,
    groundMesh,
    setPlanningPhase,
    updateBrushCursor,
  };
}
