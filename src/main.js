import * as THREE from '../vendor/three.module.min.js';
import { ARENA, TEAMS, UNIT_DEFS } from './config/units.js';
import { createPlainsDiorama } from './scene/diorama.js';
import { generateUnitThumbnails } from './scene/thumbnails.js';
import { EffectsManager, SoundSynth } from './sim/effects.js';
import { BattleEngine, MAX_TOTAL_UNITS } from './sim/engine.js';
import { CameraDirector } from './camera/director.js';
import { UIController } from './ui/controller.js';

// --- THREE.JS RENDERER & SCENE SETUP ---
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.4, 380);

const diorama = createPlainsDiorama(scene);
const sound = new SoundSynth();
const effects = new EffectsManager(scene, sound);
const director = new CameraDirector(camera);

let ui = null;
const engine = new BattleEngine(scene, effects);

// --- PLANNING STATE & BATTLE-DRAW BRUSH ---
const BATTLE_SIM_SPEED = 0.4;
let phase = 'plan'; // 'plan' | 'battle'
let victoryDelayTimer = 0;
let isDrawing = false;
let lastStrokePos = null;
let currentStrokeIds = [];
const undoStack = []; // each entry: { ids: [] }

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

function setPhase(nextPhase) {
  phase = nextPhase;
  diorama.setPlanningPhase(nextPhase);
  director.setMode(nextPhase);
  ui.setPhase(nextPhase);
  ui.updateCounts(engine.getTeamCounts());
}

function loadPreset(preset) {
  engine.clearAll();
  undoStack.length = 0;

  for (const group of preset.teamA) {
    spawnCluster('A', group.type, group.x, group.z, group.count, group.spread);
  }
  for (const group of preset.teamB) {
    spawnCluster('B', group.type, group.x, group.z, group.count, group.spread);
  }

  ui.updateCounts(engine.getTeamCounts());
  setPhase('plan');
  sound.playPaint(1.2);
}

function spawnCluster(teamId, type, cx, cz, count, spread) {
  const team = TEAMS[teamId];
  const ids = [];
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const r = spread > 0 ? Math.sqrt(Math.random()) * spread : 0;
    const x = THREE.MathUtils.clamp(cx + Math.cos(ang) * r, team.minX, team.maxX);
    const z = THREE.MathUtils.clamp(
      cz + Math.sin(ang) * r,
      -ARENA.HALF_D + ARENA.EDGE_MARGIN,
      ARENA.HALF_D - ARENA.EDGE_MARGIN
    );
    const u = engine.spawnUnit(type, teamId, x, z);
    if (u) ids.push(u.id);
  }
  return ids;
}

function requestStartBattle() {
  const counts = engine.getTeamCounts();
  if (counts.countA === 0 || counts.countB === 0) {
    const missing = counts.countA === 0
      ? '<strong class="txt-blue">Team A (left side)</strong>'
      : '<strong class="txt-red">Team B (right side)</strong>';
    ui.flashSetupHint(`Paint at least one unit on ${missing} before starting!`);
    return;
  }

  sound.unlock();
  victoryDelayTimer = 0;
  director.setPreset('auto');
  ui.setActiveCamera('auto');
  setPhase('battle');
  engine.startBattle();
}

function rematchBattle() {
  engine.restoreSavedRoster();
  victoryDelayTimer = 0;
  director.setPreset('auto');
  ui.setActiveCamera('auto');
  setPhase('battle');
  engine.startBattle();
}

function newBattle() {
  engine.clearAll();
  undoStack.length = 0;
  victoryDelayTimer = 0;
  setPhase('plan');
}

const unitThumbnails = generateUnitThumbnails(160);

ui = new UIController({
  onToggleMute: (m) => sound.setMuted(m),
  onRequestStartBattle: () => requestStartBattle(),
  onLoadPreset: (preset) => {
    sound.unlock();
    loadPreset(preset);
  },
  onUndo: () => {
    const stroke = undoStack.pop();
    if (!stroke) return;
    for (const id of stroke.ids) engine.removeUnitById(id);
    ui.updateCounts(engine.getTeamCounts());
  },
  onClearAll: () => {
    engine.clearAll();
    undoStack.length = 0;
    ui.updateCounts(engine.getTeamCounts());
  },
  onSelectCamera: (cam) => director.setPreset(cam),
  onRematch: () => rematchBattle(),
  onNewBattle: () => newBattle(),
}, unitThumbnails);

// --- BATTLE-DRAW POINTER RAYCASTING & MANUAL BATTLE CAMERA ---
let camDragMode = null; // 'pan' | 'orbit' | null
let lastCamPointer = null;
const keysHeld = new Set();

function activateManualCamera() {
  if (director.preset !== 'manual') {
    director.setPreset('manual');
    ui.setActiveCamera('manual');
  }
}

function getGroundHit(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);
  const hits = raycaster.intersectObject(diorama.groundMesh, false);
  return hits.length > 0 ? hits[0].point : null;
}

function getTeamForX(x) {
  return x < 0 ? TEAMS.A : TEAMS.B;
}

function getCurrentBrushRadius() {
  if (ui.tool === 'erase') {
    return 2.8;
  }
  const def = UNIT_DEFS[ui.selectedUnit];
  return Math.max(def.radius + 0.35, def.brushSpread[1] + 0.4);
}

function applyBrushAt(point, isInitialClick) {
  const z = THREE.MathUtils.clamp(
    point.z,
    -ARENA.HALF_D + ARENA.EDGE_MARGIN,
    ARENA.HALF_D - ARENA.EDGE_MARGIN
  );

  if (ui.tool === 'erase') {
    const r = getCurrentBrushRadius();
    const x = THREE.MathUtils.clamp(point.x, -ARENA.HALF_W + 1.2, ARENA.HALF_W - 1.2);
    const removed = engine.eraseNear(null, x, z, r);
    if (removed > 0) {
      ui.updateCounts(engine.getTeamCounts());
    }
    return;
  }

  // Automatically assign Team A (left) or Team B (right) based on pointer side!
  const team = getTeamForX(point.x);
  const x = THREE.MathUtils.clamp(point.x, team.minX, team.maxX);

  const def = UNIT_DEFS[ui.selectedUnit];
  const minStep = def.brushSpacing * 1.15;
  if (!isInitialClick && lastStrokePos) {
    const d = Math.hypot(x - lastStrokePos.x, z - lastStrokePos.z);
    if (d < minStep) return;
  }
  lastStrokePos = { x, z };

  const count = def.brushCluster[1];
  const spread = def.brushSpread[1];
  const spawnedIds = spawnCluster(team.id, ui.selectedUnit, x, z, count, spread);
  if (spawnedIds.length > 0) {
    currentStrokeIds.push(...spawnedIds);
    effects.spawnRingPulse(x, z, team.colorInt, Math.max(0.85, spread * 0.8));
    sound.playPaint(ui.selectedUnit === 'trex' ? 0.55 : ui.selectedUnit === 'ant' ? 1.45 : 1.0);
    ui.updateCounts(engine.getTeamCounts());
  } else if (engine.units.length >= MAX_TOTAL_UNITS) {
    ui.flashSetupHint(`Max field limit reached (<strong>${MAX_TOTAL_UNITS} units</strong>) — hit Start Battle!`);
  }
}

canvas.addEventListener('contextmenu', (e) => {
  if (phase === 'battle') e.preventDefault();
});

canvas.addEventListener('pointerdown', (e) => {
  if (phase === 'battle') {
    sound.unlock();
    // Left-drag pans the map; Right-drag or Shift+drag orbits & tilts camera
    if (e.button === 2 || e.shiftKey) camDragMode = 'orbit';
    else if (e.button === 0) camDragMode = 'pan';
    else return;
    activateManualCamera();
    lastCamPointer = { x: e.clientX, y: e.clientY };
    canvas.classList.add('dragging');
    canvas.setPointerCapture(e.pointerId);
    return;
  }

  if (e.button !== 0) return;
  sound.unlock();
  const pt = getGroundHit(e.clientX, e.clientY);
  if (!pt) return;

  isDrawing = true;
  lastStrokePos = null;
  currentStrokeIds = [];
  canvas.setPointerCapture(e.pointerId);
  applyBrushAt(pt, true);
});

canvas.addEventListener('pointermove', (e) => {
  if (phase === 'battle') {
    diorama.updateBrushCursor(false);
    if (camDragMode && lastCamPointer) {
      const dx = e.clientX - lastCamPointer.x;
      const dy = e.clientY - lastCamPointer.y;
      lastCamPointer = { x: e.clientX, y: e.clientY };
      if (camDragMode === 'orbit') director.orbitManual(dx, dy);
      else director.panManual(dx, dy);
    }
    return;
  }
  const pt = getGroundHit(e.clientX, e.clientY);
  if (!pt) {
    diorama.updateBrushCursor(false);
    return;
  }

  const team = getTeamForX(pt.x);
  const cx = ui.tool === 'erase'
    ? THREE.MathUtils.clamp(pt.x, -ARENA.HALF_W + 1.2, ARENA.HALF_W - 1.2)
    : THREE.MathUtils.clamp(pt.x, team.minX, team.maxX);
  const cz = THREE.MathUtils.clamp(
    pt.z,
    -ARENA.HALF_D + ARENA.EDGE_MARGIN,
    ARENA.HALF_D - ARENA.EDGE_MARGIN
  );

  diorama.updateBrushCursor(
    true,
    cx,
    cz,
    getCurrentBrushRadius(),
    ui.tool === 'erase' ? 0xffb830 : team.colorInt
  );

  if (isDrawing) {
    applyBrushAt(pt, false);
  }
});

canvas.addEventListener('wheel', (e) => {
  if (phase !== 'battle') return;
  e.preventDefault();
  activateManualCamera();
  director.zoomManual(e.deltaY);
}, { passive: false });

function finishStroke() {
  if (camDragMode) {
    camDragMode = null;
    lastCamPointer = null;
    canvas.classList.remove('dragging');
  }
  if (!isDrawing) return;
  isDrawing = false;
  lastStrokePos = null;
  if (currentStrokeIds.length > 0) {
    undoStack.push({ ids: currentStrokeIds });
    if (undoStack.length > 40) undoStack.shift();
  }
  currentStrokeIds = [];
}

canvas.addEventListener('pointerup', finishStroke);
canvas.addEventListener('pointercancel', finishStroke);
canvas.addEventListener('pointerleave', () => {
  if (!isDrawing) diorama.updateBrushCursor(false);
});

// Keyboard shortcuts (1-3 = Cameras, WASD/Arrows = Manual Pan, Cmd/Ctrl+Z = Undo)
window.addEventListener('keydown', (e) => {
  if (phase === 'battle') {
    const k = e.key.toLowerCase();
    if (k === '1') { director.setPreset('auto'); ui.setActiveCamera('auto'); }
    else if (k === '2') { director.setPreset('wide'); ui.setActiveCamera('wide'); }
    else if (k === '3') { director.setPreset('manual'); ui.setActiveCamera('manual'); }
    else if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      keysHeld.add(k);
      activateManualCamera();
    }
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    ui.cb.onUndo();
  }
});

window.addEventListener('keyup', (e) => {
  keysHeld.delete(e.key.toLowerCase());
});

// Resize handling
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- BOOT WITH A CLEAN EMPTY OPEN PLAINS FIELD ---
setPhase('plan');

// --- MAIN ANIMATION LOOP ---
let lastTime = performance.now();
let uiSyncTimer = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // Smooth WASD / Arrow keyboard panning during Manual battle view
  if (phase === 'battle' && keysHeld.size > 0) {
    let kx = 0, ky = 0;
    if (keysHeld.has('a') || keysHeld.has('arrowleft')) kx += 1;
    if (keysHeld.has('d') || keysHeld.has('arrowright')) kx -= 1;
    if (keysHeld.has('w') || keysHeld.has('arrowup')) ky -= 1;
    if (keysHeld.has('s') || keysHeld.has('arrowdown')) ky += 1;
    if (kx !== 0 || ky !== 0) {
      director.panManual(kx * rawDt * 420, ky * rawDt * 420);
    }
  }

  const simDt = phase === 'battle' ? rawDt * BATTLE_SIM_SPEED : rawDt;
  engine.update(simDt);
  director.update(rawDt, engine);

  // Keep Ant Hill 3D health bars cleanly facing the broadcast camera
  for (const n of engine.nests) {
    if (n.alive && n.model.hpBarGroup.visible) {
      n.model.hpBarGroup.lookAt(camera.position);
    }
  }

  if (phase === 'battle') {
    if (engine.finished) {
      victoryDelayTimer += rawDt;
    }
    uiSyncTimer += rawDt;
    if (uiSyncTimer >= 0.12) {
      uiSyncTimer = 0;
      ui.updateCounts(engine.getTeamCounts());
      ui.updateBattleTelemetry(engine.elapsed, director.statusLabel);
      if (engine.finished && victoryDelayTimer >= 1.0) {
        ui.showVictory(engine.winner);
      }
    }
  }

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
