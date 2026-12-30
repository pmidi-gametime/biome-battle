// Curated Procedural Battlefield Terrain Generator for BIOME BATTLES
// Generates varied, playable tactical layouts with clean chokepoints, bridges, forts, and watchtowers!

let lastArchetypeIdx = -1;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function jitter(val, amt) {
  return val + (Math.random() - 0.5) * 2 * amt;
}

function addWallLine(items, x1, z1, x2, z2, spacing = 2.25) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.round(dist / spacing));
  const rotY = Math.atan2(dx, dz) + Math.PI / 2;
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    items.push({ type: 'wall', x: x1 + dx * t, z: z1 + dz * t, rotationY: rotY });
  }
}

function addLakeLine(items, x1, z1, x2, z2, spacing = 4.3, wobble = 1.4) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.round(dist / spacing));
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const wave = Math.sin(t * Math.PI * 1.5) * wobble;
    items.push({
      type: 'lake',
      x: x1 + dx * t + wave,
      z: z1 + dz * t,
      rotationY: Math.random() * Math.PI * 2,
    });
  }
}

function addTreeGrove(items, cx, cz, count, spread) {
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + Math.random() * 0.7;
    const r = rand(0.8, spread);
    items.push({
      type: 'tree',
      x: cx + Math.cos(ang) * r,
      z: cz + Math.sin(ang) * r,
      rotationY: Math.random() * Math.PI * 2,
    });
  }
}

const ARCHETYPES = [
  {
    name: 'Twin Bridges River',
    build() {
      const items = [];
      const dir = Math.random() > 0.5 ? 1 : -1;
      const shiftX = rand(-2.2, 2.2);

      // North, center, and south impassable lake segments leaving 2 wide land bridges at z ≈ -8.5 and z ≈ +8.5!
      addLakeLine(items, shiftX + dir * 1.5, -22.8, shiftX + dir * 0.6, -14.8, 3.8, 0.7);
      addLakeLine(items, shiftX - dir * 0.6, -3.5, shiftX + dir * 0.6, 3.5, 3.8, 0.9);
      addLakeLine(items, shiftX + dir * 0.6, 14.8, shiftX - dir * 1.5, 22.8, 3.8, 0.7);

      // Facing watchtowers overlooking the bridges + strategic Forts on the flanks
      items.push({ type: 'outpost', x: jitter(-11.5, 1.5), z: jitter(-8.5, 1.2), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(11.5, 1.5), z: jitter(8.5, 1.2), rotationY: 0 });
      items.push({ type: 'fort', x: jitter(-10.5, 1.4), z: jitter(8.5, 1.2), rotationY: 0 });
      items.push({ type: 'fort', x: jitter(10.5, 1.4), z: jitter(-8.5, 1.2), rotationY: 0 });

      // Light riverside trees
      addTreeGrove(items, -18, 0, 4, 4.2);
      addTreeGrove(items, 18, 0, 4, 4.2);
      return items;
    },
  },
  {
    name: 'Central Citadel',
    build() {
      const items = [];
      const cx = rand(-1.5, 1.5);
      const cz = rand(-1.5, 1.5);

      // King-of-the-Hill Fort right in the heart of the battlefield!
      items.push({ type: 'fort', x: cx, z: cz, rotationY: 0 });

      // Curved protective Stone Wall wings leaving 4 wide entry gates
      addWallLine(items, cx - 7.5, cz - 8.5, cx - 7.5, cz - 3.6);
      addWallLine(items, cx - 7.5, cz + 3.6, cx - 7.5, cz + 8.5);
      addWallLine(items, cx + 7.5, cz - 8.5, cx + 7.5, cz - 3.6);
      addWallLine(items, cx + 7.5, cz + 3.6, cx + 7.5, cz + 8.5);

      // Twin watchtowers supporting each army's approach
      items.push({ type: 'outpost', x: jitter(-17.5, 1.5), z: jitter(-7, 2.5), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(17.5, 1.5), z: jitter(7, 2.5), rotationY: 0 });

      // Flanking mud bogs to slow cavalry sweeps + scattered trees
      items.push({ type: 'mud', x: cx, z: -15.5, rotationY: 0 });
      items.push({ type: 'mud', x: cx, z: 15.5, rotationY: 0 });
      addTreeGrove(items, -16, 12, 4, 3.8);
      addTreeGrove(items, 16, -12, 4, 3.8);
      return items;
    },
  },
  {
    name: 'Lakeside Canyon Pass',
    build() {
      const items = [];
      // Large impassable lakes pinching both top and bottom edges into a dramatic central valley!
      addLakeLine(items, -7.5, -19.5, 7.5, -18.5, 4.4, 1.4);
      addLakeLine(items, -4.5, -14.8, 4.5, -14.8, 4.4, 0.8);
      addLakeLine(items, -7.5, 19.5, 7.5, 18.5, 4.4, -1.4);
      addLakeLine(items, -4.5, 14.8, 4.5, 14.8, 4.4, -0.8);

      // Fort anchoring the canyon heart + facing Outposts overlooking the pass
      items.push({ type: 'fort', x: jitter(0, 1.5), z: jitter(0, 1.5), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(-12.5, 1.5), z: jitter(5.2, 1.4), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(12.5, 1.5), z: jitter(-5.2, 1.4), rotationY: 0 });

      // Woodland cover along the valley slopes
      addTreeGrove(items, -14, -7.5, 4, 3.5);
      addTreeGrove(items, 14, 7.5, 4, 3.5);
      items.push({ type: 'mud', x: jitter(-6, 1.5), z: jitter(-5.5, 1.0), rotationY: 0 });
      items.push({ type: 'mud', x: jitter(6, 1.5), z: jitter(5.5, 1.0), rotationY: 0 });
      return items;
    },
  },
  {
    name: 'Twin Fortresses',
    build() {
      const items = [];
      // Symmetrical-yet-organic opposing strongholds!
      items.push({ type: 'fort', x: jitter(-14, 1.2), z: jitter(-5.5, 1.5), rotationY: 0 });
      items.push({ type: 'fort', x: jitter(14, 1.2), z: jitter(5.5, 1.5), rotationY: 0 });

      items.push({ type: 'outpost', x: jitter(-14, 1.2), z: jitter(8.5, 1.5), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(14, 1.2), z: jitter(-8.5, 1.5), rotationY: 0 });

      // Forward Stone Wall ramparts in front of each fortress
      addWallLine(items, -8.5, -11.5, -8.5, -2.5);
      addWallLine(items, 8.5, 2.5, 8.5, 11.5);

      // Center mire & twin ponds creating angled flanking routes
      items.push({ type: 'mud', x: jitter(0, 1.5), z: jitter(0, 1.5), rotationY: 0 });
      items.push({ type: 'lake', x: jitter(0, 1.2), z: -13.5, rotationY: 0 });
      items.push({ type: 'lake', x: jitter(0, 1.2), z: 13.5, rotationY: 0 });

      addTreeGrove(items, -3.5, 7.5, 3, 2.8);
      addTreeGrove(items, 3.5, -7.5, 3, 2.8);
      return items;
    },
  },
  {
    name: 'Shattered Castle Ruins',
    build() {
      const items = [];
      const flip = Math.random() > 0.5 ? 1 : -1;

      // Staggered diagonal ruin walls creating fun tactical sightlines & flanking alleys
      addWallLine(items, -12, -13 * flip, -4, -6 * flip);
      addWallLine(items, 4, 6 * flip, 12, 13 * flip);
      addWallLine(items, -3, 12 * flip, 3, 4 * flip);
      addWallLine(items, -3, -4 * flip, 3, -12 * flip);

      // Diagonal Forts + flanking watchtowers
      items.push({ type: 'fort', x: -11, z: 9 * flip, rotationY: 0 });
      items.push({ type: 'fort', x: 11, z: -9 * flip, rotationY: 0 });
      items.push({ type: 'outpost', x: -20, z: -3 * flip, rotationY: 0 });
      items.push({ type: 'outpost', x: 20, z: 3 * flip, rotationY: 0 });

      // Small decorative ruin pond & moss trees
      items.push({ type: 'lake', x: 0, z: 0, rotationY: 0 });
      addTreeGrove(items, -18, 12 * flip, 3, 3.0);
      addTreeGrove(items, 18, -12 * flip, 3, 3.0);
      return items;
    },
  },
  {
    name: 'Wildfire Bog & Timber',
    build() {
      const items = [];
      // Dense flammable forests & sticky mud bogs with high-ground watchtowers!
      addTreeGrove(items, -5.5, -9, 6, 5.2);
      addTreeGrove(items, 5.5, 9, 6, 5.2);
      addTreeGrove(items, 6.5, -9.5, 5, 4.5);
      addTreeGrove(items, -6.5, 9.5, 5, 4.5);

      items.push({ type: 'mud', x: -5, z: 0, rotationY: 0 });
      items.push({ type: 'mud', x: 5, z: 0, rotationY: 0 });
      items.push({ type: 'mud', x: 0, z: -15, rotationY: 0 });
      items.push({ type: 'mud', x: 0, z: 15, rotationY: 0 });

      items.push({ type: 'fort', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: -16, z: -5, rotationY: 0 });
      items.push({ type: 'outpost', x: 16, z: 5, rotationY: 0 });
      items.push({ type: 'lake', x: -16, z: 12, rotationY: 0 });
      items.push({ type: 'lake', x: 16, z: -12, rotationY: 0 });
      return items;
    },
  },
  {
    name: 'Three-Lane Moat Siege',
    build() {
      const items = [];
      // Alternating lakes & breakable stone walls forming 3 tactical lanes!
      addLakeLine(items, 0, -14.5, 0, -8.5, 3.9, 0.5);
      addLakeLine(items, 0, 8.5, 0, 14.5, 3.9, -0.5);

      // Breakable wall barricade blocking the center lane (Tanks/Elephants/T-Rexes can smash right through!)
      addWallLine(items, 0, -4.2, 0, 4.2);

      // Watchtowers behind the curtain + Forts guarding outer approaches
      items.push({ type: 'outpost', x: -10.5, z: -4.5, rotationY: 0 });
      items.push({ type: 'outpost', x: 10.5, z: 4.5, rotationY: 0 });
      items.push({ type: 'fort', x: -11, z: 11, rotationY: 0 });
      items.push({ type: 'fort', x: 11, z: -11, rotationY: 0 });

      addTreeGrove(items, -19, -12, 4, 3.5);
      addTreeGrove(items, 19, 12, 4, 3.5);
      return items;
    },
  },
];

export function generateRandomTerrainLayout() {
  let idx = Math.floor(Math.random() * ARCHETYPES.length);
  if (idx === lastArchetypeIdx) {
    idx = (idx + 1 + Math.floor(Math.random() * (ARCHETYPES.length - 1))) % ARCHETYPES.length;
  }
  lastArchetypeIdx = idx;
  const archetype = ARCHETYPES[idx];
  return {
    name: archetype.name,
    items: archetype.build(),
  };
}
