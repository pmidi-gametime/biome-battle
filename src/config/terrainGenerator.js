// Curated Procedural Battlefield Terrain Generator for BIOME BATTLES
// 31 handcrafted tactical archetypes (7 original + 24 new!) with shuffled-bag rotation
// so every click delivers a fresh, balanced, and fun battleground.

let shuffledBag = [];
let lastArchetypeIdx = -1;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function jitter(val, amt) {
  return val + (Math.random() - 0.5) * 2 * amt;
}

function addWallLine(items, x1, z1, x2, z2, spacing = 2.05) {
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

function addLakeLine(items, x1, z1, x2, z2, spacing = 4.2, wobble = 1.2) {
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
  // ===================== ORIGINAL 7 ARCHETYPES =====================
  {
    name: 'Twin Bridges River',
    build() {
      const items = [];
      const dir = Math.random() > 0.5 ? 1 : -1;
      const shiftX = rand(-2.0, 2.0);
      addLakeLine(items, shiftX + dir * 1.5, -22.8, shiftX + dir * 0.6, -14.8, 3.8, 0.7);
      addLakeLine(items, shiftX - dir * 0.6, -3.5, shiftX + dir * 0.6, 3.5, 3.8, 0.9);
      addLakeLine(items, shiftX + dir * 0.6, 14.8, shiftX - dir * 1.5, 22.8, 3.8, 0.7);
      items.push({ type: 'outpost', x: jitter(-11.5, 1.4), z: jitter(-8.5, 1.2), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(11.5, 1.4), z: jitter(8.5, 1.2), rotationY: 0 });
      items.push({ type: 'fort', x: jitter(-10.5, 1.4), z: jitter(8.5, 1.2), rotationY: 0 });
      items.push({ type: 'fort', x: jitter(10.5, 1.4), z: jitter(-8.5, 1.2), rotationY: 0 });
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
      items.push({ type: 'fort', x: cx, z: cz, rotationY: 0 });
      addWallLine(items, cx - 7.5, cz - 8.5, cx - 7.5, cz - 3.6);
      addWallLine(items, cx - 7.5, cz + 3.6, cx - 7.5, cz + 8.5);
      addWallLine(items, cx + 7.5, cz - 8.5, cx + 7.5, cz - 3.6);
      addWallLine(items, cx + 7.5, cz + 3.6, cx + 7.5, cz + 8.5);
      items.push({ type: 'outpost', x: jitter(-17.5, 1.5), z: jitter(-7, 2.2), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(17.5, 1.5), z: jitter(7, 2.2), rotationY: 0 });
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
      addLakeLine(items, -7.5, -21.5, 7.5, -20.5, 4.2, 1.2);
      addLakeLine(items, -4.5, -15.5, 4.5, -15.5, 4.2, 0.7);
      addLakeLine(items, -7.5, 21.5, 7.5, 20.5, 4.2, -1.2);
      addLakeLine(items, -4.5, 15.5, 4.5, 15.5, 4.2, -0.7);
      items.push({ type: 'fort', x: jitter(0, 1.5), z: jitter(0, 1.5), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(-12.5, 1.5), z: jitter(5.2, 1.4), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(12.5, 1.5), z: jitter(-5.2, 1.4), rotationY: 0 });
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
      items.push({ type: 'fort', x: jitter(-14, 1.2), z: jitter(-5.5, 1.5), rotationY: 0 });
      items.push({ type: 'fort', x: jitter(14, 1.2), z: jitter(5.5, 1.5), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(-14, 1.2), z: jitter(8.5, 1.5), rotationY: 0 });
      items.push({ type: 'outpost', x: jitter(14, 1.2), z: jitter(-8.5, 1.5), rotationY: 0 });
      addWallLine(items, -8.5, -11.5, -8.5, -2.5);
      addWallLine(items, 8.5, 2.5, 8.5, 11.5);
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
      addWallLine(items, -12, -13 * flip, -4, -6 * flip);
      addWallLine(items, 4, 6 * flip, 12, 13 * flip);
      addWallLine(items, -3, 12 * flip, 3, 4 * flip);
      addWallLine(items, -3, -4 * flip, 3, -12 * flip);
      items.push({ type: 'fort', x: -11, z: 9 * flip, rotationY: 0 });
      items.push({ type: 'fort', x: 11, z: -9 * flip, rotationY: 0 });
      items.push({ type: 'outpost', x: -20, z: -3 * flip, rotationY: 0 });
      items.push({ type: 'outpost', x: 20, z: 3 * flip, rotationY: 0 });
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
      addLakeLine(items, 0, -14.5, 0, -8.5, 3.9, 0.5);
      addLakeLine(items, 0, 8.5, 0, 14.5, 3.9, -0.5);
      addWallLine(items, 0, -4.2, 0, 4.2);
      items.push({ type: 'outpost', x: -10.5, z: -4.5, rotationY: 0 });
      items.push({ type: 'outpost', x: 10.5, z: 4.5, rotationY: 0 });
      items.push({ type: 'fort', x: -11, z: 11, rotationY: 0 });
      items.push({ type: 'fort', x: 11, z: -11, rotationY: 0 });
      addTreeGrove(items, -19, -12, 4, 3.5);
      addTreeGrove(items, 19, 12, 4, 3.5);
      return items;
    },
  },

  // ===================== 24 NEW TACTICAL ARCHETYPES =====================
  {
    name: 'Moated Island Keep',
    build() {
      const items = [];
      items.push({ type: 'fort', x: 0, z: 0, rotationY: 0 });
      // 4 lake arcs forming a moat around the central Fort with 4 crisp dry causeways (N, S, E, W)!
      const corners = [[-7.2, -7.2], [7.2, -7.2], [-7.2, 7.2], [7.2, 7.2]];
      for (const [lx, lz] of corners) {
        items.push({ type: 'lake', x: lx, z: lz, rotationY: 0 });
      }
      items.push({ type: 'outpost', x: -17, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: 17, z: 0, rotationY: 0 });
      addTreeGrove(items, -17, -14, 4, 3.6);
      addTreeGrove(items, 17, 14, 4, 3.6);
      items.push({ type: 'mud', x: 0, z: -15, rotationY: 0 });
      items.push({ type: 'mud', x: 0, z: 15, rotationY: 0 });
      return items;
    },
  },
  {
    name: 'Sniper Ridge Valley',
    build() {
      const items = [];
      // Dual watchtowers on BOTH sides overlooking a mud-and-timber kill floor!
      items.push({ type: 'outpost', x: -13.5, z: -8.5, rotationY: 0 });
      items.push({ type: 'outpost', x: -13.5, z: 8.5, rotationY: 0 });
      items.push({ type: 'outpost', x: 13.5, z: -8.5, rotationY: 0 });
      items.push({ type: 'outpost', x: 13.5, z: 8.5, rotationY: 0 });
      addWallLine(items, -8.5, -10.5, -8.5, -6.5);
      addWallLine(items, -8.5, 6.5, -8.5, 10.5);
      addWallLine(items, 8.5, -10.5, 8.5, -6.5);
      addWallLine(items, 8.5, 6.5, 8.5, 10.5);
      items.push({ type: 'fort', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'mud', x: 0, z: -9.5, rotationY: 0 });
      items.push({ type: 'mud', x: 0, z: 9.5, rotationY: 0 });
      addTreeGrove(items, 0, -17, 4, 3.4);
      addTreeGrove(items, 0, 17, 4, 3.4);
      return items;
    },
  },
  {
    name: 'The Great Wall',
    build() {
      const items = [];
      const x = rand(-1.5, 1.5);
      // Towering reinforced wall almost edge-to-edge with 2 narrow tactical breach gates!
      addWallLine(items, x, -23.4, x, -12.2);
      addWallLine(items, x, -5.8, x, 5.8);
      addWallLine(items, x, 12.2, x, 23.4);
      items.push({ type: 'fort', x: x - 11.5, z: -9, rotationY: 0 });
      items.push({ type: 'fort', x: x + 11.5, z: 9, rotationY: 0 });
      items.push({ type: 'outpost', x: x - 9.5, z: 9, rotationY: 0 });
      items.push({ type: 'outpost', x: x + 9.5, z: -9, rotationY: 0 });
      addTreeGrove(items, -22, 0, 4, 4.0);
      addTreeGrove(items, 22, 0, 4, 4.0);
      return items;
    },
  },
  {
    name: 'Crossroads Bastions',
    build() {
      const items = [];
      // Central lake with 4 strategic Forts in the 4 quadrants!
      items.push({ type: 'lake', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'fort', x: -12, z: -9.5, rotationY: 0 });
      items.push({ type: 'fort', x: -12, z: 9.5, rotationY: 0 });
      items.push({ type: 'fort', x: 12, z: -9.5, rotationY: 0 });
      items.push({ type: 'fort', x: 12, z: 9.5, rotationY: 0 });
      items.push({ type: 'outpost', x: 0, z: -13.5, rotationY: 0 });
      items.push({ type: 'outpost', x: 0, z: 13.5, rotationY: 0 });
      addTreeGrove(items, -21, 0, 4, 3.6);
      addTreeGrove(items, 21, 0, 4, 3.6);
      return items;
    },
  },
  {
    name: 'Serpent River',
    build() {
      const items = [];
      const flip = Math.random() > 0.5 ? 1 : -1;
      // S-curve winding river with 3 staggered dry ford crossings!
      addLakeLine(items, -4.5 * flip, -22.6, -2.5 * flip, -15.5, 3.8, 0.4);
      addLakeLine(items, 3.5 * flip, -7.2, 4.5 * flip, -1.2, 3.8, 0.4);
      addLakeLine(items, -4.5 * flip, 6.2, -3.5 * flip, 12.8, 3.8, 0.4);
      items.push({ type: 'lake', x: 3.5 * flip, z: 21.8, rotationY: 0 });
      items.push({ type: 'fort', x: -12.5 * flip, z: -3.5, rotationY: 0 });
      items.push({ type: 'fort', x: 12.5 * flip, z: 4.5, rotationY: 0 });
      items.push({ type: 'outpost', x: -11 * flip, z: 12, rotationY: 0 });
      items.push({ type: 'outpost', x: 11 * flip, z: -12, rotationY: 0 });
      addTreeGrove(items, -18, -14, 4, 3.5);
      addTreeGrove(items, 18, 14, 4, 3.5);
      return items;
    },
  },
  {
    name: 'Whispering Woods Maze',
    build() {
      const items = [];
      // Dense flammable groves forming winding forest trails + central clearing Fort!
      const groves = [
        [-11, -13], [0, -14], [11, -13],
        [-14, 0], [14, 0],
        [-11, 13], [0, 14], [11, 13],
      ];
      for (const [gx, gz] of groves) {
        addTreeGrove(items, gx, gz, 5, 4.0);
      }
      items.push({ type: 'fort', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: -8, z: -5.5, rotationY: 0 });
      items.push({ type: 'outpost', x: 8, z: 5.5, rotationY: 0 });
      items.push({ type: 'mud', x: -6, z: 6.5, rotationY: 0 });
      items.push({ type: 'mud', x: 6, z: -6.5, rotationY: 0 });
      return items;
    },
  },
  {
    name: 'Double Moat Zig-Zag',
    build() {
      const items = [];
      // Two parallel lake trenches with offset crossings forcing diagonal maneuvers!
      addLakeLine(items, -7.5, -22.6, -7.5, -5.5, 4.0, 0.4);
      addLakeLine(items, -7.5, 11.5, -7.5, 22.6, 4.0, 0.4);
      addLakeLine(items, 7.5, -22.6, 7.5, -11.5, 4.0, 0.4);
      addLakeLine(items, 7.5, 5.5, 7.5, 22.6, 4.0, 0.4);
      items.push({ type: 'fort', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: -16.5, z: 3, rotationY: 0 });
      items.push({ type: 'outpost', x: 16.5, z: -3, rotationY: 0 });
      addTreeGrove(items, 0, -14, 4, 3.2);
      addTreeGrove(items, 0, 14, 4, 3.2);
      return items;
    },
  },
  {
    name: 'Octagon Gladiators',
    build() {
      const items = [];
      // Hexagonal/octagonal Stone Wall amphitheater framing a central Fort!
      addWallLine(items, -10, -11, -4, -15);
      addWallLine(items, 4, -15, 10, -11);
      addWallLine(items, -10, 11, -4, 15);
      addWallLine(items, 4, 15, 10, 11);
      addWallLine(items, -13, -5, -13, 5);
      addWallLine(items, 13, -5, 13, 5);
      items.push({ type: 'fort', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: 0, z: -18.5, rotationY: 0 });
      items.push({ type: 'outpost', x: 0, z: 18.5, rotationY: 0 });
      items.push({ type: 'mud', x: -21, z: 0, rotationY: 0 });
      items.push({ type: 'mud', x: 21, z: 0, rotationY: 0 });
      return items;
    },
  },
  {
    name: 'Watchtower Diamond',
    build() {
      const items = [];
      // Race for 4 central sniper Outposts arranged in a bold diamond!
      items.push({ type: 'outpost', x: 0, z: -9.5, rotationY: 0 });
      items.push({ type: 'outpost', x: 0, z: 9.5, rotationY: 0 });
      items.push({ type: 'outpost', x: -11, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: 11, z: 0, rotationY: 0 });
      items.push({ type: 'lake', x: -14, z: -14, rotationY: 0 });
      items.push({ type: 'lake', x: 14, z: 14, rotationY: 0 });
      items.push({ type: 'mud', x: -14, z: 14, rotationY: 0 });
      items.push({ type: 'mud', x: 14, z: -14, rotationY: 0 });
      addTreeGrove(items, 0, 0, 4, 3.0);
      return items;
    },
  },
  {
    name: 'Boggy Archipelago',
    build() {
      const items = [];
      // Scattered impassable ponds & mud islands creating wild flanking paths!
      const lakes = [[-10, -10], [10, -10], [0, -17], [-10, 10], [10, 10], [0, 17]];
      for (const [lx, lz] of lakes) {
        items.push({ type: 'lake', x: jitter(lx, 1.2), z: jitter(lz, 1.0), rotationY: 0 });
      }
      const muds = [[-5, 0], [5, 0], [-18, 0], [18, 0]];
      for (const [mx, mz] of muds) {
        items.push({ type: 'mud', x: jitter(mx, 1.0), z: jitter(mz, 1.2), rotationY: 0 });
      }
      items.push({ type: 'fort', x: 0, z: -6.5, rotationY: 0 });
      items.push({ type: 'fort', x: 0, z: 6.5, rotationY: 0 });
      items.push({ type: 'outpost', x: -18, z: -12, rotationY: 0 });
      items.push({ type: 'outpost', x: 18, z: 12, rotationY: 0 });
      return items;
    },
  },
  {
    name: 'Opposing Courtyards',
    build() {
      const items = [];
      // Two facing U-shaped Stone Wall bunkers each cradling a Fort!
      addWallLine(items, -18, -8, -9.5, -8);
      addWallLine(items, -9.5, -8, -9.5, -3.5);
      addWallLine(items, -9.5, 3.5, -9.5, 8);
      addWallLine(items, -18, 8, -9.5, 8);
      items.push({ type: 'fort', x: -15, z: 0, rotationY: 0 });

      addWallLine(items, 9.5, -8, 18, -8);
      addWallLine(items, 9.5, -8, 9.5, -3.5);
      addWallLine(items, 9.5, 3.5, 9.5, 8);
      addWallLine(items, 9.5, 8, 18, 8);
      items.push({ type: 'fort', x: 15, z: 0, rotationY: 0 });

      items.push({ type: 'outpost', x: 0, z: -13, rotationY: 0 });
      items.push({ type: 'outpost', x: 0, z: 13, rotationY: 0 });
      addTreeGrove(items, 0, 0, 5, 4.0);
      return items;
    },
  },
  {
    name: 'Twin Lakes Pinch',
    build() {
      const items = [];
      // Two giant twin lakes left & right of center forming 3 dramatic lanes!
      addLakeLine(items, -5.5, -8.5, -5.5, -4.5, 3.8, 0.3);
      addLakeLine(items, 5.5, 4.5, 5.5, 8.5, 3.8, 0.3);
      addLakeLine(items, -5.5, 13.5, -5.5, 17.5, 3.8, 0.3);
      addLakeLine(items, 5.5, -17.5, 5.5, -13.5, 3.8, 0.3);
      items.push({ type: 'outpost', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'fort', x: -15, z: 6, rotationY: 0 });
      items.push({ type: 'fort', x: 15, z: -6, rotationY: 0 });
      addTreeGrove(items, -14, -14, 4, 3.5);
      addTreeGrove(items, 14, 14, 4, 3.5);
      return items;
    },
  },
  {
    name: 'Diagonal Ridge',
    build() {
      const items = [];
      const flip = Math.random() > 0.5 ? 1 : -1;
      // Diagonal Stone Wall & Lake ridge running SW-to-NE with 2 wide flanking gaps!
      addLakeLine(items, -14, -18 * flip, -8, -11 * flip, 4.0, 0.5);
      addWallLine(items, -3.5, -4.5 * flip, 3.5, 4.5 * flip);
      addLakeLine(items, 8, 11 * flip, 14, 18 * flip, 4.0, 0.5);
      items.push({ type: 'fort', x: -12, z: 10 * flip, rotationY: 0 });
      items.push({ type: 'fort', x: 12, z: -10 * flip, rotationY: 0 });
      items.push({ type: 'outpost', x: -19, z: -2 * flip, rotationY: 0 });
      items.push({ type: 'outpost', x: 19, z: 2 * flip, rotationY: 0 });
      items.push({ type: 'mud', x: 0, z: -14 * flip, rotationY: 0 });
      items.push({ type: 'mud', x: 0, z: 14 * flip, rotationY: 0 });
      return items;
    },
  },
  {
    name: 'Timberline Ambush',
    build() {
      const items = [];
      // Thick central wall of flammable trees with hidden Outposts & rear Forts!
      for (let z = -18; z <= 18; z += 4.5) {
        if (Math.abs(z) < 3) continue;
        items.push({ type: 'tree', x: jitter(-2.2, 1.3), z: jitter(z, 0.9), rotationY: rand(0, 6.2) });
        items.push({ type: 'tree', x: jitter(2.2, 1.3), z: jitter(z, 0.9), rotationY: rand(0, 6.2) });
      }
      items.push({ type: 'fort', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: -13, z: -10, rotationY: 0 });
      items.push({ type: 'outpost', x: 13, z: 10, rotationY: 0 });
      items.push({ type: 'mud', x: -11, z: 9, rotationY: 0 });
      items.push({ type: 'mud', x: 11, z: -9, rotationY: 0 });
      return items;
    },
  },
  {
    name: 'Layered Siege Ramparts',
    build() {
      const items = [];
      // Staggered double defense lines on each half — siege paradise for Tanks & Elephants!
      addWallLine(items, -12, -14, -12, -5);
      addWallLine(items, -12, 5, -12, 14);
      addWallLine(items, -5, -4, -5, 4);
      addWallLine(items, 5, -4, 5, 4);
      addWallLine(items, 12, -14, 12, -5);
      addWallLine(items, 12, 5, 12, 14);
      items.push({ type: 'outpost', x: -17, z: -9, rotationY: 0 });
      items.push({ type: 'outpost', x: 17, z: 9, rotationY: 0 });
      items.push({ type: 'fort', x: 0, z: -13, rotationY: 0 });
      items.push({ type: 'fort', x: 0, z: 13, rotationY: 0 });
      return items;
    },
  },
  {
    name: 'Crescent Bay Headland',
    build() {
      const items = [];
      const flip = Math.random() > 0.5 ? 1 : -1;
      // Giant curved Lake bay along one edge pinching combat onto a scenic fortified headland!
      addLakeLine(items, -13, 21 * flip, -6, 14 * flip, 4.0, 0.5);
      addLakeLine(items, -5, 13 * flip, 5, 13 * flip, 4.0, 0.3);
      addLakeLine(items, 6, 14 * flip, 13, 21 * flip, 4.0, 0.5);
      items.push({ type: 'lake', x: 0, z: 19.5 * flip, rotationY: 0 });
      items.push({ type: 'fort', x: 0, z: -4 * flip, rotationY: 0 });
      items.push({ type: 'outpost', x: -13, z: -12 * flip, rotationY: 0 });
      items.push({ type: 'outpost', x: 13, z: -12 * flip, rotationY: 0 });
      addWallLine(items, -7, -14 * flip, -7, -9 * flip);
      addWallLine(items, 7, -14 * flip, 7, -9 * flip);
      addTreeGrove(items, -20, 4 * flip, 4, 3.6);
      addTreeGrove(items, 20, 4 * flip, 4, 3.6);
      return items;
    },
  },
  {
    name: 'Four Corners Watch',
    build() {
      const items = [];
      // 4 perimeter sniper Outposts + muddy center ring around a prized central Fort!
      items.push({ type: 'outpost', x: -19, z: -13, rotationY: 0 });
      items.push({ type: 'outpost', x: -19, z: 13, rotationY: 0 });
      items.push({ type: 'outpost', x: 19, z: -13, rotationY: 0 });
      items.push({ type: 'outpost', x: 19, z: 13, rotationY: 0 });
      items.push({ type: 'fort', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'mud', x: -7.5, z: 0, rotationY: 0 });
      items.push({ type: 'mud', x: 7.5, z: 0, rotationY: 0 });
      items.push({ type: 'mud', x: 0, z: -8, rotationY: 0 });
      items.push({ type: 'mud', x: 0, z: 8, rotationY: 0 });
      addTreeGrove(items, -10, -14, 3, 2.8);
      addTreeGrove(items, 10, 14, 3, 2.8);
      return items;
    },
  },
  {
    name: 'Checkerboard Ruins',
    build() {
      const items = [];
      // Staggered short stone ruin blocks creating intense urban flanking alleys!
      const blocks = [
        [-10, -11, -10, -7],
        [-10, 7, -10, 11],
        [0, -15, 0, -11],
        [0, -2, 0, 2],
        [0, 11, 0, 15],
        [10, -11, 10, -7],
        [10, 7, 10, 11],
      ];
      for (const [x1, z1, x2, z2] of blocks) {
        addWallLine(items, x1, z1, x2, z2);
      }
      items.push({ type: 'fort', x: -10, z: 0, rotationY: 0 });
      items.push({ type: 'fort', x: 10, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: -19, z: -9, rotationY: 0 });
      items.push({ type: 'outpost', x: 19, z: 9, rotationY: 0 });
      addTreeGrove(items, -18, 10, 3, 2.8);
      addTreeGrove(items, 18, -10, 3, 2.8);
      return items;
    },
  },
  {
    name: 'The Mire Trench',
    build() {
      const items = [];
      // Wide north-to-south Mud Bog belt down the center — cavalry must flank via the rocky wings!
      for (let z = -18; z <= 18; z += 5.8) {
        items.push({ type: 'mud', x: jitter(0, 1.4), z, rotationY: 0 });
      }
      addWallLine(items, -9, -15, -5, -15);
      addWallLine(items, 5, -15, 9, -15);
      addWallLine(items, -9, 15, -5, 15);
      addWallLine(items, 5, 15, 9, 15);
      items.push({ type: 'fort', x: 0, z: -19, rotationY: 0 });
      items.push({ type: 'fort', x: 0, z: 19, rotationY: 0 });
      items.push({ type: 'outpost', x: -13.5, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: 13.5, z: 0, rotationY: 0 });
      addTreeGrove(items, -19, -12, 4, 3.2);
      addTreeGrove(items, 19, 12, 4, 3.2);
      return items;
    },
  },
  {
    name: 'Fortress Triangle',
    build() {
      const items = [];
      const flip = Math.random() > 0.5 ? 1 : -1;
      // 3 Forts in a tactical triangle separated by ponds & groves!
      items.push({ type: 'fort', x: 0, z: -11 * flip, rotationY: 0 });
      items.push({ type: 'fort', x: -13, z: 9 * flip, rotationY: 0 });
      items.push({ type: 'fort', x: 13, z: 9 * flip, rotationY: 0 });
      items.push({ type: 'lake', x: -6.5, z: -1.5 * flip, rotationY: 0 });
      items.push({ type: 'lake', x: 6.5, z: -1.5 * flip, rotationY: 0 });
      items.push({ type: 'outpost', x: 0, z: 12 * flip, rotationY: 0 });
      addTreeGrove(items, -17, -11 * flip, 4, 3.4);
      addTreeGrove(items, 17, -11 * flip, 4, 3.4);
      return items;
    },
  },
  {
    name: 'Bridge of Sighs',
    build() {
      const items = [];
      // Massive north & south Lake seas leaving ONE epic wide fortified land bridge right through the middle!
      addLakeLine(items, -3.5, -22.8, -3.5, -10.5, 4.0, 0.4);
      addLakeLine(items, 3.5, -22.8, 3.5, -10.5, 4.0, -0.4);
      addLakeLine(items, -3.5, 10.5, -3.5, 22.8, 4.0, -0.4);
      addLakeLine(items, 3.5, 10.5, 3.5, 22.8, 4.0, 0.4);
      items.push({ type: 'fort', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: -14, z: -7.5, rotationY: 0 });
      items.push({ type: 'outpost', x: 14, z: 7.5, rotationY: 0 });
      addTreeGrove(items, -16, 10, 4, 3.6);
      addTreeGrove(items, 16, -10, 4, 3.6);
      return items;
    },
  },
  {
    name: 'Timber & Stone Palisade',
    build() {
      const items = [];
      // Alternating stone wall segments & flammable forests with mud traps in the openings!
      addWallLine(items, -4, -18, -4, -12);
      addTreeGrove(items, -4, -5.5, 4, 2.8);
      addWallLine(items, -4, 1, -4, 7);
      addTreeGrove(items, -4, 14, 4, 2.8);

      addTreeGrove(items, 4, -14, 4, 2.8);
      addWallLine(items, 4, -7, 4, -1);
      addTreeGrove(items, 4, 5.5, 4, 2.8);
      addWallLine(items, 4, 12, 4, 18);

      items.push({ type: 'mud', x: 0, z: -10, rotationY: 0 });
      items.push({ type: 'mud', x: 0, z: 10, rotationY: 0 });
      items.push({ type: 'outpost', x: -15, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: 15, z: 0, rotationY: 0 });
      return items;
    },
  },
  {
    name: 'Twin Lagoons',
    build() {
      const items = [];
      // Two mirror-image circular lagoon basins with a forested central spine & flanking Forts!
      items.push({ type: 'lake', x: -11, z: -8, rotationY: 0 });
      items.push({ type: 'lake', x: -7.5, z: -10, rotationY: 0 });
      items.push({ type: 'lake', x: 11, z: 8, rotationY: 0 });
      items.push({ type: 'lake', x: 7.5, z: 10, rotationY: 0 });
      items.push({ type: 'fort', x: -10, z: 10, rotationY: 0 });
      items.push({ type: 'fort', x: 10, z: -10, rotationY: 0 });
      items.push({ type: 'outpost', x: -19, z: 0, rotationY: 0 });
      items.push({ type: 'outpost', x: 19, z: 0, rotationY: 0 });
      addTreeGrove(items, 0, 0, 6, 4.5);
      return items;
    },
  },
  {
    name: 'Grand Combined Arms',
    build() {
      const items = [];
      // Epic full-spectrum battlefield featuring all 6 terrain types in balanced harmony!
      items.push({ type: 'fort', x: 0, z: 0, rotationY: 0 });
      items.push({ type: 'fort', x: -14, z: -12, rotationY: 0 });
      items.push({ type: 'fort', x: 14, z: 12, rotationY: 0 });
      items.push({ type: 'outpost', x: -16, z: 8, rotationY: 0 });
      items.push({ type: 'outpost', x: 16, z: -8, rotationY: 0 });
      items.push({ type: 'lake', x: 0, z: -16.5, rotationY: 0 });
      items.push({ type: 'lake', x: 0, z: 16.5, rotationY: 0 });
      addWallLine(items, -7.5, -5.5, -7.5, 1.5);
      addWallLine(items, 7.5, -1.5, 7.5, 5.5);
      items.push({ type: 'mud', x: -6.5, z: 9.5, rotationY: 0 });
      items.push({ type: 'mud', x: 6.5, z: -9.5, rotationY: 0 });
      addTreeGrove(items, -21, -2, 4, 3.2);
      addTreeGrove(items, 21, 2, 4, 3.2);
      return items;
    },
  },
];

function refillBag() {
  shuffledBag = Array.from({ length: ARCHETYPES.length }, (_, i) => i);
  for (let i = shuffledBag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = shuffledBag[i];
    shuffledBag[i] = shuffledBag[j];
    shuffledBag[j] = tmp;
  }
  // Never repeat the very last archetype back-to-back across bag refills
  if (shuffledBag.length > 1 && shuffledBag[shuffledBag.length - 1] === lastArchetypeIdx) {
    const swap = shuffledBag[0];
    shuffledBag[0] = shuffledBag[shuffledBag.length - 1];
    shuffledBag[shuffledBag.length - 1] = swap;
  }
}

export function generateRandomTerrainLayout() {
  if (shuffledBag.length === 0) refillBag();
  const idx = shuffledBag.pop();
  lastArchetypeIdx = idx;
  const archetype = ARCHETYPES[idx];
  return {
    name: archetype.name,
    items: archetype.build(),
  };
}
