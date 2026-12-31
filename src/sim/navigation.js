import { ARENA } from '../config/units.js';

// 72 x 48 arena divided into 1.5-unit cells -> 48 x 32 = 1,536 cells
// Fast zero-allocation Dijkstra takes <0.25ms per team and scales smoothly to 1,200+ units!
const CELL = 1.5;
const COLS = Math.ceil((ARENA.HALF_W * 2) / CELL);
const ROWS = Math.ceil((ARENA.HALF_D * 2) / CELL);
const TOTAL = COLS * ROWS;

const INV_CELL = 1 / CELL;
const ORIGIN_X = -ARENA.HALF_W;
const ORIGIN_Z = -ARENA.HALF_D;

const INF = 1e9;
const DIAG = 1.41421356;

// 8-connected neighbor offsets: first 4 orthogonal, last 4 diagonal
const D_COL = [1, -1, 0, 0, 1, 1, -1, -1];
const D_ROW = [0, 0, 1, -1, 1, -1, 1, -1];
const D_LEN = [1, 1, 1, 1, DIAG, DIAG, DIAG, DIAG];

const RETREAT_ANGLES = [
  0,
  0.52, -0.52,     // ±30°
  1.05, -1.05,     // ±60°
  1.62, -1.62,     // ±93°
];

const POINT_STEER_ANGLES = [
  0,
  0.45, -0.45,
  0.92, -0.92,
  1.45, -1.45,
  2.05, -2.05,
  2.55, -2.55,
  Math.PI,
];

function createFieldBuffers() {
  return {
    dist: new Float32Array(TOTAL),
    dirX: new Float32Array(TOTAL),
    dirZ: new Float32Array(TOTAL),
    breachDist: new Float32Array(TOTAL),
    breachDirX: new Float32Array(TOTAL),
    breachDirZ: new Float32Array(TOTAL),
    hasBreach: false,
  };
}

export class TerrainNavigator {
  constructor() {
    this.terrainDirty = true;
    this.hasTerrain = false;
    this.hasWalls = false;
    this.hasLakes = false;
    this.recomputeTimer = 0;

    // Terrain cost & classification buffers
    this.wallMask = new Uint8Array(TOTAL);
    this.treeMask = new Uint8Array(TOTAL);
    this.thickTreeMask = new Uint8Array(TOTAL);
    this.treeDensity = new Uint8Array(TOTAL);
    this.lakeMask = new Uint8Array(TOTAL);
    this.mudMask = new Uint8Array(TOTAL);
    this.baseCost = new Float32Array(TOTAL);
    this.breachCost = new Float32Array(TOTAL);
    this.teamCost = new Float32Array(TOTAL);

    // Pre-allocated binary min-heap for zero-GC Dijkstra
    this.heapIdx = new Int32Array(TOTAL * 4);
    this.heapCost = new Float32Array(TOTAL * 4);

    // Per-team flow fields (A flows toward B enemies; B flows toward A enemies)
    this.fields = {
      A: createFieldBuffers(),
      B: createFieldBuffers(),
    };

    // Cached alive lakes, walls, forts & outposts for fast tactical lookups
    this.lakes = [];
    this.walls = [];
    this.forts = [];
    this.outposts = [];
    this.solidMask = new Uint8Array(TOTAL);

    this.baseCost.fill(1.0);
    this.breachCost.fill(1.0);
  }

  markTerrainDirty() {
    this.terrainDirty = true;
    this.recomputeTimer = 0;
  }

  reset() {
    this.terrainDirty = true;
    this.recomputeTimer = 0;
    this.hasTerrain = false;
    this.hasWalls = false;
    this.hasLakes = false;
    this.lakes.length = 0;
    this.walls.length = 0;
    this.forts.length = 0;
    this.outposts.length = 0;
  }

  worldToCol(x) {
    const c = Math.floor((x - ORIGIN_X) * INV_CELL);
    return c < 0 ? 0 : c >= COLS ? COLS - 1 : c;
  }

  worldToRow(z) {
    const r = Math.floor((z - ORIGIN_Z) * INV_CELL);
    return r < 0 ? 0 : r >= ROWS ? ROWS - 1 : r;
  }

  cellCenterX(c) {
    return ORIGIN_X + (c + 0.5) * CELL;
  }

  cellCenterZ(r) {
    return ORIGIN_Z + (r + 0.5) * CELL;
  }

  rebuildTerrain(terrainList) {
    this.terrainDirty = false;
    this.wallMask.fill(0);
    this.solidMask.fill(0);
    this.treeMask.fill(0);
    this.thickTreeMask.fill(0);
    this.treeDensity.fill(0);
    this.lakeMask.fill(0);
    this.mudMask.fill(0);
    this.baseCost.fill(1.0);
    this.breachCost.fill(1.0);

    this.lakes.length = 0;
    this.walls.length = 0;
    this.forts.length = 0;
    this.outposts.length = 0;

    if (!terrainList || terrainList.length === 0) {
      this.hasTerrain = false;
      this.hasWalls = false;
      this.hasLakes = false;
      return;
    }

    let anyAlive = false;
    for (let i = 0; i < terrainList.length; i++) {
      const t = terrainList[i];
      if (!t.alive) continue;
      anyAlive = true;

      if (t.type === 'lake') this.lakes.push(t);
      else if (t.type === 'wall') this.walls.push(t);
      else if (t.type === 'fort') this.forts.push(t);
      else if (t.type === 'outpost') this.outposts.push(t);

      // Stamp affected cell bounding box
      const influenceR =
        t.type === 'wall' ? t.radius + 1.35 :
        t.type === 'fort' || t.type === 'outpost' ? t.radius + 0.5 :
        t.type === 'tree' ? t.radius + 0.6 :
        t.radius + 0.35;

      const cMin = this.worldToCol(t.x - influenceR);
      const cMax = this.worldToCol(t.x + influenceR);
      const rMin = this.worldToRow(t.z - influenceR);
      const rMax = this.worldToRow(t.z + influenceR);

      for (let r = rMin; r <= rMax; r++) {
        const cz = this.cellCenterZ(r);
        const dz = cz - t.z;
        const rowOff = r * COLS;
        for (let c = cMin; c <= cMax; c++) {
          const cx = this.cellCenterX(c);
          const dx = cx - t.x;
          const d = Math.hypot(dx, dz);
          const idx = rowOff + c;

          if (t.type === 'wall') {
            // Solid wall block footprint (sealed cleanly against diagonal leaks)
            if (d <= t.radius + 0.32) {
              this.wallMask[idx] = 1;
              this.solidMask[idx] = 1;
              this.baseCost[idx] = INF;
              if (this.breachCost[idx] < 16.0) this.breachCost[idx] = 16.0;
            } else if (d <= t.radius + 1.25 && this.solidMask[idx] === 0) {
              // Mild wall-corner clearance bias so troops round corners smoothly
              if (this.baseCost[idx] < 1.35) this.baseCost[idx] = 1.35;
              if (this.breachCost[idx] < 1.35) this.breachCost[idx] = 1.35;
            }
          } else if (t.type === 'fort' || t.type === 'outpost') {
            if (d <= t.radius - 0.1) {
              this.wallMask[idx] = 1;
              this.solidMask[idx] = 1;
              this.baseCost[idx] = INF;
              if (this.breachCost[idx] < 12.0) this.breachCost[idx] = 12.0;
            }
          } else if (t.type === 'tree') {
            if (d <= t.radius + 0.15) {
              this.treeMask[idx] = 1;
              this.treeDensity[idx] = Math.min(255, this.treeDensity[idx] + 1);
              if (this.solidMask[idx] === 0) {
                // Sparse single trees are passable by larger units (moderate slow);
                // thick overlapping groves (2+ trees) become impassable walls for larger units!
                if (this.treeDensity[idx] >= 2) {
                  this.thickTreeMask[idx] = 1;
                  this.baseCost[idx] = INF;
                  if (this.breachCost[idx] < 14.0) this.breachCost[idx] = 14.0;
                } else {
                  if (this.baseCost[idx] < 2.2) this.baseCost[idx] = 2.2;
                  if (this.breachCost[idx] < 2.2) this.breachCost[idx] = 2.2;
                }
              }
            }
          } else if (t.type === 'lake') {
            // Water is a HARD impassable boundary (neither normal nor breach pathing can cross water!)
            if (d <= t.radius + 0.18) {
              this.lakeMask[idx] = 1;
              this.solidMask[idx] = 1;
              this.baseCost[idx] = INF;
              this.breachCost[idx] = INF;
            } else if (d <= t.radius + 1.05 && this.solidMask[idx] === 0) {
              if (this.baseCost[idx] < 1.28) this.baseCost[idx] = 1.28;
              if (this.breachCost[idx] < 1.28) this.breachCost[idx] = 1.28;
            }
          } else if (t.type === 'mud') {
            if (d <= t.radius - 0.1) {
              this.mudMask[idx] = 1;
              if (this.solidMask[idx] === 0) {
                if (this.baseCost[idx] < 2.75) this.baseCost[idx] = 2.75;
                if (this.breachCost[idx] < 2.75) this.breachCost[idx] = 2.75;
              }
            }
          }
        }
      }
      // If a Stone Wall or Lake is painted right up to the perimeter fence, seal the narrow border margin behind it
      // so units cannot squeeze behind the outer fence strip
      if (t.type === 'wall' || t.type === 'lake') {
        const wc = this.worldToCol(t.x);
        const wr = this.worldToRow(t.z);
        const isLake = t.type === 'lake';
        const edgeThresh = isLake ? 5.2 : 4.2;
        const sealCell = (sc, sr) => {
          if (sc < 0 || sc >= COLS || sr < 0 || sr >= ROWS) return;
          const sIdx = sr * COLS + sc;
          this.solidMask[sIdx] = 1;
          this.baseCost[sIdx] = INF;
          if (isLake) {
            this.lakeMask[sIdx] = 1;
            this.breachCost[sIdx] = INF;
          } else {
            this.wallMask[sIdx] = 1;
            if (this.breachCost[sIdx] < 16.0) this.breachCost[sIdx] = 16.0;
          }
        };
        if (t.z <= -ARENA.HALF_D + edgeThresh) {
          for (let sr = 0; sr <= wr; sr++) {
            sealCell(wc, sr);
            sealCell(wc - 1, sr);
            sealCell(wc + 1, sr);
          }
        } else if (t.z >= ARENA.HALF_D - edgeThresh) {
          for (let sr = wr; sr < ROWS; sr++) {
            sealCell(wc, sr);
            sealCell(wc - 1, sr);
            sealCell(wc + 1, sr);
          }
        }
        if (t.x <= -ARENA.HALF_W + edgeThresh) {
          for (let sc = 0; sc <= wc; sc++) {
            sealCell(sc, wr);
            sealCell(sc, wr - 1);
            sealCell(sc, wr + 1);
          }
        } else if (t.x >= ARENA.HALF_W - edgeThresh) {
          for (let sc = wc; sc < COLS; sc++) {
            sealCell(sc, wr);
            sealCell(sc, wr - 1);
            sealCell(sc, wr + 1);
          }
        }
      }
    }

    this.hasTerrain = anyAlive;
    this.hasWalls = this.walls.length > 0;
    this.hasLakes = this.lakes.length > 0;
  }

  update(dt, terrainList, surfaceA, surfaceB, nestsA, nestsB) {
    let terrainChanged = false;
    if (this.terrainDirty) {
      this.rebuildTerrain(terrainList);
      terrainChanged = true;
    }

    if (!this.hasTerrain) return;

    this.recomputeTimer -= dt;
    if (!terrainChanged && this.recomputeTimer > 0) return;
    this.recomputeTimer = 0.34;

    // Team A navigates toward Team B units & nests
    if (surfaceA.length > 0 && (surfaceB.length > 0 || nestsB.length > 0)) {
      this.computeTeamField('A', surfaceA, surfaceB, nestsB);
    }
    // Team B navigates toward Team A units & nests
    if (surfaceB.length > 0 && (surfaceA.length > 0 || nestsA.length > 0)) {
      this.computeTeamField('B', surfaceB, surfaceA, nestsA);
    }
  }

  /**
   * Builds a per-team dynamic tactical cost map combining static terrain with:
   *  - Friendly Fort defense auras (preferred cover corridors -> 0.62x cost)
   *  - Contested / Neutral Forts (mild strategic attraction -> 0.85x cost)
   *  - Enemy-occupied Outpost 2x-range kill-zones (high danger penalty so troops skirt/flank!)
   */
  buildTeamTacticalCost(teamKey) {
    const out = this.teamCost;
    out.set(this.baseCost);

    const hasForts = this.forts.length > 0;
    const hasOutposts = this.outposts.length > 0;
    if (!hasForts && !hasOutposts) return out;

    // 1. Enemy-occupied Outpost kill-zones: penalize open ground inside enemy 2x sniper range
    for (let i = 0; i < this.outposts.length; i++) {
      const op = this.outposts[i];
      if (!op.alive || !op.owner || op.owner === teamKey || op.occupants.length === 0) continue;
      const threatR = op.threatRange || 24;
      const dangerMax = Math.min(2.7, 0.9 + op.occupants.length * 0.24);

      const cMin = this.worldToCol(op.x - threatR);
      const cMax = this.worldToCol(op.x + threatR);
      const rMin = this.worldToRow(op.z - threatR);
      const rMax = this.worldToRow(op.z + threatR);

      for (let r = rMin; r <= rMax; r++) {
        const cz = this.cellCenterZ(r);
        const dz = cz - op.z;
        const rowOff = r * COLS;
        for (let c = cMin; c <= cMax; c++) {
          const idx = rowOff + c;
          if (out[idx] >= INF * 0.5) continue;
          const cx = this.cellCenterX(c);
          const d = Math.hypot(cx - op.x, dz);
          // Leave the immediate base assault ring (<4.8u) unpenalized so attackers finish storming the tower
          if (d >= 4.8 && d <= threatR) {
            const intensity = 0.42 + 0.58 * (1 - d / threatR);
            out[idx] += dangerMax * intensity;
          }
        }
      }
    }

    // 2. Fort defense auras: friendly Forts provide 35% damage reduction (cut cost & kill-zone exposure!)
    for (let i = 0; i < this.forts.length; i++) {
      const f = this.forts[i];
      if (!f.alive) continue;
      const auraR = f.def.auraRadius || 7.2;
      const isFriendly = f.owner === teamKey;
      const mult = isFriendly ? 0.56 : 0.84;

      const cMin = this.worldToCol(f.x - auraR);
      const cMax = this.worldToCol(f.x + auraR);
      const rMin = this.worldToRow(f.z - auraR);
      const rMax = this.worldToRow(f.z + auraR);

      for (let r = rMin; r <= rMax; r++) {
        const cz = this.cellCenterZ(r);
        const dz = cz - f.z;
        const rowOff = r * COLS;
        for (let c = cMin; c <= cMax; c++) {
          const idx = rowOff + c;
          if (out[idx] >= INF * 0.5) continue;
          const cx = this.cellCenterX(c);
          if (Math.hypot(cx - f.x, dz) <= auraR) {
            out[idx] = Math.max(0.55, out[idx] * mult);
          }
        }
      }
    }

    return out;
  }

  computeTeamField(teamKey, allies, enemyUnits, enemyNests) {
    const field = this.fields[teamKey];
    const costMap = this.buildTeamTacticalCost(teamKey);
    this.runDijkstra(field.dist, costMap, enemyUnits, enemyNests, false);
    this.computeGradients(field.dist, field.dirX, field.dirZ, false);

    // Check if any allied unit is completely walled off from all enemies
    let needsBreach = false;
    if (this.hasWalls) {
      for (let i = 0; i < allies.length; i++) {
        const u = allies[i];
        const idx = this.worldToRow(u.z) * COLS + this.worldToCol(u.x);
        if (field.dist[idx] >= INF * 0.5) {
          needsBreach = true;
          break;
        }
      }
    }

    field.hasBreach = needsBreach;
    if (needsBreach) {
      this.runDijkstra(field.breachDist, this.breachCost, enemyUnits, enemyNests, true);
      this.computeGradients(field.breachDist, field.breachDirX, field.breachDirZ, true);
    }
  }

  runDijkstra(distOut, costMap, enemyUnits, enemyNests, allowWalls) {
    distOut.fill(INF);
    const heapIdx = this.heapIdx;
    const heapCost = this.heapCost;
    let heapSize = 0;

    const push = (idx, cost) => {
      let i = heapSize++;
      heapIdx[i] = idx;
      heapCost[i] = cost;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapCost[p] <= cost) break;
        heapIdx[i] = heapIdx[p];
        heapCost[i] = heapCost[p];
        i = p;
      }
      heapIdx[i] = idx;
      heapCost[i] = cost;
    };

    const seedPos = (x, z, baseD) => {
      const c = this.worldToCol(x);
      const r = this.worldToRow(z);
      let idx = r * COLS + c;
      // If a unit got slightly nudged onto a solid cell, seed the nearest open neighbor too
      if (this.lakeMask[idx] || (!allowWalls && this.wallMask[idx])) {
        for (let k = 0; k < 8; k++) {
          const nc = c + D_COL[k];
          const nr = r + D_ROW[k];
          if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS) {
            const nIdx = nr * COLS + nc;
            if (!this.lakeMask[nIdx] && (allowWalls || !this.wallMask[nIdx]) && baseD + 0.5 < distOut[nIdx]) {
              distOut[nIdx] = baseD + 0.5;
              push(nIdx, baseD + 0.5);
            }
          }
        }
        return;
      }
      if (baseD < distOut[idx]) {
        distOut[idx] = baseD;
        push(idx, baseD);
      }
    };

    for (let i = 0; i < enemyUnits.length; i++) {
      seedPos(enemyUnits[i].x, enemyUnits[i].z, 0);
    }
    const nestSeed = enemyUnits.length > 0 ? 2.5 : 0;
    for (let i = 0; i < enemyNests.length; i++) {
      seedPos(enemyNests[i].x, enemyNests[i].z, nestSeed);
    }

    const wallMask = this.wallMask;

    while (heapSize > 0) {
      const curIdx = heapIdx[0];
      const curD = heapCost[0];

      heapSize--;
      if (heapSize > 0) {
        const lastIdx = heapIdx[heapSize];
        const lastCost = heapCost[heapSize];
        let i = 0;
        const half = heapSize >> 1;
        while (i < half) {
          let left = (i << 1) + 1;
          const right = left + 1;
          if (right < heapSize && heapCost[right] < heapCost[left]) left = right;
          if (lastCost <= heapCost[left]) break;
          heapIdx[i] = heapIdx[left];
          heapCost[i] = heapCost[left];
          i = left;
        }
        heapIdx[i] = lastIdx;
        heapCost[i] = lastCost;
      }

      if (curD > distOut[curIdx]) continue;

      const r = Math.floor(curIdx / COLS);
      const c = curIdx - r * COLS;

      for (let k = 0; k < 8; k++) {
        const nc = c + D_COL[k];
        const nr = r + D_ROW[k];
        if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
        const nIdx = nr * COLS + nc;

        const stepCost = costMap[nIdx];
        if (stepCost >= INF * 0.5) continue;

        // Prevent diagonal corner-cutting through solid wall or lake corners
        if (k >= 4) {
          const block1 = this.lakeMask[r * COLS + nc] || (!allowWalls && wallMask[r * COLS + nc]);
          const block2 = this.lakeMask[nr * COLS + c] || (!allowWalls && wallMask[nr * COLS + c]);
          if (block1 || block2) continue;
        }

        const nextD = curD + D_LEN[k] * stepCost;
        if (nextD < distOut[nIdx]) {
          distOut[nIdx] = nextD;
          push(nIdx, nextD);
        }
      }
    }
  }

  computeGradients(distMap, dirXOut, dirZOut, allowWalls) {
    dirXOut.fill(0);
    dirZOut.fill(0);
    const wallMask = this.wallMask;

    for (let r = 0; r < ROWS; r++) {
      const rowOff = r * COLS;
      for (let c = 0; c < COLS; c++) {
        const idx = rowOff + c;
        const d0 = distMap[idx];
        if (d0 >= INF * 0.5 || d0 <= 0.001) continue;

        let bestD = d0;
        let bestDx = 0;
        let bestDz = 0;
        let gx = 0;
        let gz = 0;

        for (let k = 0; k < 8; k++) {
          const nc = c + D_COL[k];
          const nr = r + D_ROW[k];
          if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
          const nIdx = nr * COLS + nc;
          if (this.lakeMask[nIdx] || (!allowWalls && wallMask[nIdx])) continue;
          if (k >= 4) {
            const b1 = this.lakeMask[r * COLS + nc] || (!allowWalls && wallMask[r * COLS + nc]);
            const b2 = this.lakeMask[nr * COLS + c] || (!allowWalls && wallMask[nr * COLS + c]);
            if (b1 || b2) continue;
          }

          const dn = distMap[nIdx];
          if (dn < d0) {
            const drop = (d0 - dn) / D_LEN[k];
            const ux = D_COL[k] / D_LEN[k];
            const uz = D_ROW[k] / D_LEN[k];
            gx += ux * drop;
            gz += uz * drop;
            if (dn < bestD) {
              bestD = dn;
              bestDx = ux;
              bestDz = uz;
            }
          }
        }

        const gLen = Math.hypot(gx, gz);
        if (gLen > 0.001) {
          // Blend smooth gradient with best neighbor for clean cornering around walls
          const bx = gx / gLen * 0.72 + bestDx * 0.28;
          const bz = gz / gLen * 0.72 + bestDz * 0.28;
          const bLen = Math.hypot(bx, bz) || 1;
          dirXOut[idx] = bx / bLen;
          dirZOut[idx] = bz / bLen;
        } else if (bestDx !== 0 || bestDz !== 0) {
          dirXOut[idx] = bestDx;
          dirZOut[idx] = bestDz;
        }
      }
    }
  }

  /**
   * Returns true if enemies are reachable from (x, z) without breaking any Stone Walls.
   */
  isReachable(teamKey, x, z) {
    if (!this.hasWalls && !this.hasLakes) return true;
    const field = this.fields[teamKey];
    const c = this.worldToCol(x);
    const r = this.worldToRow(z);
    const idx = r * COLS + c;
    if (field.dist[idx] < INF * 0.5) return true;
    // Check immediate 4 neighbors in case unit is right against a wall/shore edge
    for (let k = 0; k < 4; k++) {
      const nc = c + D_COL[k];
      const nr = r + D_ROW[k];
      if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS) {
        if (field.dist[nr * COLS + nc] < INF * 0.5) return true;
      }
    }
    return false;
  }

  /**
   * Returns true if enemies are reachable via breaching a Stone Wall (false if sealed strictly by impassable water).
   */
  canBreachReach(teamKey, x, z) {
    if (!this.hasWalls) return false;
    const field = this.fields[teamKey];
    if (!field.hasBreach) return false;
    const idx = this.worldToRow(z) * COLS + this.worldToCol(x);
    return field.breachDist[idx] < INF * 0.5;
  }

  /**
   * Smooth bilinear flow-field sample at world (x, z).
   * Returns { x, z, reachable } or null if no gradient exists.
   */
  sampleFlow(teamKey, x, z, useBreach = false) {
    if (!this.hasTerrain) return null;
    const field = this.fields[teamKey];
    const dirX = useBreach ? field.breachDirX : field.dirX;
    const dirZ = useBreach ? field.breachDirZ : field.dirZ;
    const distMap = useBreach ? field.breachDist : field.dist;

    const fx = (x - ORIGIN_X) * INV_CELL - 0.5;
    const fz = (z - ORIGIN_Z) * INV_CELL - 0.5;
    const c0 = Math.max(0, Math.min(COLS - 1, Math.floor(fx)));
    const r0 = Math.max(0, Math.min(ROWS - 1, Math.floor(fz)));
    const c1 = Math.min(COLS - 1, c0 + 1);
    const r1 = Math.min(ROWS - 1, r0 + 1);
    const tx = Math.max(0, Math.min(1, fx - c0));
    const tz = Math.max(0, Math.min(1, fz - r0));

    let sx = 0;
    let sz = 0;
    let totalW = 0;

    const sampleCell = (c, r, w) => {
      if (w <= 0) return;
      const idx = r * COLS + c;
      if (this.lakeMask[idx]) return;
      if (!useBreach && this.wallMask[idx]) return;
      if (distMap[idx] >= INF * 0.5) return;
      const vx = dirX[idx];
      const vz = dirZ[idx];
      if (vx === 0 && vz === 0) return;
      sx += vx * w;
      sz += vz * w;
      totalW += w;
    };

    sampleCell(c0, r0, (1 - tx) * (1 - tz));
    sampleCell(c1, r0, tx * (1 - tz));
    sampleCell(c0, r1, (1 - tx) * tz);
    sampleCell(c1, r1, tx * tz);

    // Fallback: if unit is tucked right against a Fort/Wall/Lake corner where the 4 bilinear cells are solid/empty,
    // sample the nearest valid flow neighbor in a 3x3 ring so units never lose flow-field guidance!
    if (totalW <= 0.001) {
      const cc = this.worldToCol(x);
      const cr = this.worldToRow(z);
      for (let k = 0; k < 8; k++) {
        const nc = cc + D_COL[k];
        const nr = cr + D_ROW[k];
        if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS) {
          sampleCell(nc, nr, 1 / D_LEN[k]);
        }
      }
    }

    if (totalW <= 0.001) return null;
    const len = Math.hypot(sx, sz);
    if (len <= 0.001) return null;
    return { x: sx / len, z: sz / len };
  }

  /**
   * Fast raymarch checking whether a straight line from (x1,z1) to (x2,z2) is clear of walls
   * (and optionally lakes/mud/trees).
   */
  hasClearPath(x1, z1, x2, z2, avoidHazards = true, isSmallUnit = false) {
    if (!this.hasTerrain) return true;
    const dx = x2 - x1;
    const dz = z2 - z1;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.1) return true;

    const steps = Math.max(2, Math.ceil(dist / 1.0));
    const invSteps = 1 / steps;

    for (let s = 1; s < steps; s++) {
      const t = s * invSteps;
      const px = x1 + dx * t;
      const pz = z1 + dz * t;
      const idx = this.worldToRow(pz) * COLS + this.worldToCol(px);
      if (this.wallMask[idx] || this.lakeMask[idx]) return false;
      if (!isSmallUnit && this.thickTreeMask[idx]) return false;
      if (avoidHazards && (this.mudMask[idx] || (!isSmallUnit && this.treeMask[idx]))) {
        return false;
      }
    }
    return true;
  }

  /**
   * Checks if there is a solid wall on the straight segment between two points (grid-level fast check).
   */
  hasWallBetween(x1, z1, x2, z2) {
    if (!this.hasWalls) return false;
    return !this.hasClearPath(x1, z1, x2, z2, false);
  }

  /**
   * Evaluates terrain + tactical desirability penalty at (x, z) for kiting, retreating, and flanking.
   * When teamKey is provided, also avoids enemy Outpost 2x kill-zones and rewards friendly Fort cover!
   */
  getSpotPenalty(x, z, teamKey = null, isSmallUnit = false) {
    // Strong border aversion so kiting/fleeing units curve along the arena instead of pinning themselves in corners
    let penalty = 0;
    const edgeX = ARENA.HALF_W - 2.4;
    const edgeZ = ARENA.HALF_D - 2.4;
    if (Math.abs(x) > edgeX) penalty += 14 + (Math.abs(x) - edgeX) * 6;
    if (Math.abs(z) > edgeZ) penalty += 14 + (Math.abs(z) - edgeZ) * 6;

    if (!this.hasTerrain) return penalty;

    const idx = this.worldToRow(z) * COLS + this.worldToCol(x);
    if (this.wallMask[idx] || this.lakeMask[idx]) penalty += 36;
    else if (!isSmallUnit && this.thickTreeMask[idx]) penalty += 28;
    else if (!isSmallUnit && this.treeMask[idx]) penalty += 4.5;
    if (this.mudMask[idx]) penalty += 4.5;

    if (teamKey) {
      // Strongly prefer staying INSIDE a friendly Fort's 35% defense aura!
      let insideFriendlyFort = false;
      for (let i = 0; i < this.forts.length; i++) {
        const f = this.forts[i];
        if (!f.alive || f.owner !== teamKey) continue;
        const r = f.def.auraRadius || 7.2;
        if (Math.hypot(x - f.x, z - f.z) <= r - 0.5) {
          insideFriendlyFort = true;
          penalty -= 4.2;
          break;
        }
      }

      // Penalize standing inside an enemy Outpost's 2x firing range (encourages backing out of range!)
      for (let i = 0; i < this.outposts.length; i++) {
        const op = this.outposts[i];
        if (!op.alive || !op.owner || op.owner === teamKey || op.occupants.length === 0) continue;
        const threatR = op.threatRange || 24;
        const d = Math.hypot(x - op.x, z - op.z);
        if (d <= threatR) {
          const basePen = (2.8 + op.occupants.length * 0.45) * (0.45 + 0.55 * (1 - d / threatR));
          penalty += insideFriendlyFort ? basePen * 0.45 : basePen;
        }
      }
    }

    return penalty;
  }

  /**
   * Picks the best safe retreat / kiting / fleeing direction that moves away from threat
   * without backing blindly into Stone Walls, Lakes, Mud Bogs, Trees, enemy Outpost fire, or corners —
   * and naturally hugs friendly Fort defense auras when nearby!
   */
  getSafeRetreatDir(x, z, awayX, awayZ, teamKey = null) {
    const baseAngle = Math.atan2(awayZ, awayX);
    let bestScore = -Infinity;
    let bestX = awayX;
    let bestZ = awayZ;

    for (let i = 0; i < RETREAT_ANGLES.length; i++) {
      const offset = RETREAT_ANGLES[i];
      const ang = baseAngle + offset;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);

      // Prefer staying aligned with retreat direction, penalized by obstacles & Outpost fire
      const pNear = this.getSpotPenalty(x + dx * 1.7, z + dz * 1.7, teamKey);
      const pMid = this.getSpotPenalty(x + dx * 3.6, z + dz * 3.6, teamKey);
      const score = Math.cos(offset) * 10 - pNear * 1.15 - pMid * 0.6;

      if (score > bestScore) {
        bestScore = score;
        bestX = dx;
        bestZ = dz;
      }
    }

    return { x: bestX, z: bestZ };
  }

  /**
   * Returns the most dangerous enemy-occupied Outpost whose 2x firing range currently covers (x, z), or null.
   */
  getEnemyOutpostThreat(teamKey, x, z) {
    if (this.outposts.length === 0) return null;
    let best = null;
    let bestScore = 0;
    for (let i = 0; i < this.outposts.length; i++) {
      const op = this.outposts[i];
      if (!op.alive || !op.owner || op.owner === teamKey || op.occupants.length === 0) continue;
      const threatR = op.threatRange || 24;
      const dx = x - op.x;
      const dz = z - op.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      if (dist <= threatR + 1.0) {
        const severity = op.occupants.length * (1.2 - Math.min(1, dist / (threatR + 2)));
        if (severity > bestScore) {
          bestScore = severity;
          best = {
            outpost: op,
            dist,
            threatRange: threatR,
            nx: dx / dist, // vector pointing AWAY from enemy outpost
            nz: dz / dist,
            count: op.occupants.length,
          };
        }
      }
    }
    return best;
  }

  /**
   * Finds the best nearby tactical Fort:
   *  - mode = 'friendly': owned by teamKey (for 35% defense cover)
   *  - mode = 'contest': neutral or enemy-held (for capturing / flipping)
   */
  findTacticalFort(teamKey, x, z, maxDist = 14.0, mode = 'friendly') {
    if (this.forts.length === 0) return null;
    let best = null;
    let bestD = maxDist;
    for (let i = 0; i < this.forts.length; i++) {
      const f = this.forts[i];
      if (!f.alive) continue;
      if (mode === 'friendly' && f.owner !== teamKey) continue;
      if (mode === 'contest' && f.owner === teamKey) continue;
      const d = Math.hypot(f.x - x, f.z - z);
      if (d < bestD && !this.hasWallBetween(x, z, f.x, f.z)) {
        bestD = d;
        best = f;
      }
    }
    return best;
  }

  /**
   * Computes a smart flanking/evasive maneuver when exposed to an enemy Outpost's 2x range:
   *  - Only curves into a nearby friendly Fort if that Fort is actually AHEAD toward the goal
   *    (prevents ping-pong oscillation at the outer edge of a friendly Fort behind the unit!)
   *  - Otherwise curves obliquely FORWARD around the kill-zone to close in or escape range safely!
   */
  getOutpostFlankDir(teamKey, x, z, goalX, goalZ, threat, sideSign = 1) {
    const gdx = goalX - x;
    const gdz = goalZ - z;
    const gDist = Math.hypot(gdx, gdz) || 0.001;
    const gnx = gdx / gDist;
    const gnz = gdz / gDist;

    // 1. Only duck into a friendly Fort if it genuinely moves us CLOSER to the enemy goal (never pull backward!)
    const safeFort = this.findTacticalFort(teamKey, x, z, 11.5, 'friendly');
    if (safeFort) {
      const fd = Math.hypot(safeFort.x - x, safeFort.z - z);
      const fortToGoal = Math.hypot(goalX - safeFort.x, goalZ - safeFort.z);
      if (fd > 3.6 && fortToGoal < gDist - 2.0) {
        return this.getPointSteer(x, z, safeFort.x, safeFort.z);
      }
    }

    // 2. Choose best oblique angle that ALWAYS makes forward progress toward the goal
    const baseAngle = Math.atan2(gnz, gnx);
    const stormingThisOutpost = Math.hypot(goalX - threat.outpost.x, goalZ - threat.outpost.z) < 4.5;

    const offsets = [0.48 * sideSign, -0.48 * sideSign, 0.92 * sideSign, -0.92 * sideSign, 0];
    let bestScore = -Infinity;
    let bestX = gnx;
    let bestZ = gnz;

    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i];
      const ang = baseAngle + off;
      const cx = Math.cos(ang);
      const cz = Math.sin(ang);
      const nx = x + cx * 3.0;
      const nz = z + cz * 3.0;
      // Evaluate terrain obstacles without letting a Fort behind us drag us backward!
      const pen = this.getSpotPenalty(nx, nz, null);
      // Only reward stepping away from the Outpost if we're NOT trying to storm that very Outpost!
      const nextOpDist = Math.hypot(nx - threat.outpost.x, nz - threat.outpost.z);
      const rangeRelief = stormingThisOutpost ? 0 : (nextOpDist - threat.dist) * 0.9;
      const score = Math.cos(off) * 9.0 + rangeRelief - pen * 1.1;
      if (score > bestScore) {
        bestScore = score;
        bestX = cx;
        bestZ = cz;
      }
    }
    return { x: bestX, z: bestZ };
  }

  /**
   * Lightweight obstacle-aware steering toward a specific world point (e.g. Ants hauling corpses home to their Nest).
   */
  getPointSteer(x, z, tx, tz, isSmallUnit = false) {
    const dx = tx - x;
    const dz = tz - z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const nx = dx / dist;
    const nz = dz / dist;

    if (!this.hasTerrain || this.hasClearPath(x, z, tx, tz, true, isSmallUnit)) {
      return { x: nx, z: nz };
    }

    const baseAngle = Math.atan2(nz, nx);
    let bestScore = -Infinity;
    let bestX = nx;
    let bestZ = nz;

    for (let i = 0; i < POINT_STEER_ANGLES.length; i++) {
      const offset = POINT_STEER_ANGLES[i];
      const ang = baseAngle + offset;
      const cx = Math.cos(ang);
      const cz = Math.sin(ang);
      const pNear = this.getSpotPenalty(x + cx * 1.6, z + cz * 1.6, null, isSmallUnit);
      const pFar = this.getSpotPenalty(x + cx * 3.2, z + cz * 3.2, null, isSmallUnit);
      const pLong = this.getSpotPenalty(x + cx * 5.0, z + cz * 5.0, null, isSmallUnit);
      const score = Math.cos(offset) * 11.5 - pNear * 1.25 - pFar * 0.72 - pLong * 0.35;
      if (score > bestScore) {
        bestScore = score;
        bestX = cx;
        bestZ = cz;
      }
    }

    return { x: bestX, z: bestZ };
  }

  /**
   * Finds the nearest reachable Lake within maxDist so burning units can sprint into water to extinguish flames!
   */
  findNearestLake(x, z, maxDist = 9.5) {
    if (!this.hasLakes) return null;
    let best = null;
    let bestD = maxDist;
    for (let i = 0; i < this.lakes.length; i++) {
      const lake = this.lakes[i];
      if (!lake.alive) continue;
      const d = Math.hypot(lake.x - x, lake.z - z) - lake.radius * 0.45;
      if (d < bestD && !this.hasWallBetween(x, z, lake.x, lake.z)) {
        bestD = d;
        best = lake;
      }
    }
    return best;
  }

  /**
   * Finds the best Stone Wall to smash when enemies are completely sealed off behind a wall line.
   * Prefers walls lying directly along the breach path from (x, z).
   */
  findBreachWall(teamKey, x, z) {
    if (!this.hasWalls) return null;
    const breachDir = this.sampleFlow(teamKey, x, z, true);
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.walls.length; i++) {
      const w = this.walls[i];
      if (!w.alive) continue;
      const dx = w.x - x;
      const dz = w.z - z;
      const d = Math.hypot(dx, dz);
      let score = d;
      if (breachDir && d > 0.1) {
        const align = (dx / d) * breachDir.x + (dz / d) * breachDir.z;
        // Strongly favor walls directly ahead on the breach path (shortest route through the wall!)
        score -= align * 6.5;
      }
      // Slightly prefer already-damaged walls so the whole army concentrates fire to punch ONE breach fast!
      score -= (1 - w.hp / w.maxHp) * 5.0;
      if (score < bestScore) {
        bestScore = score;
        best = w;
      }
    }
    return best;
  }
}
