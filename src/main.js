import * as THREE from '../vendor/three.module.min.js';
import { ARENA, TEAMS, TERRAIN_DEFS, UNIT_DEFS } from './config/units.js';
import { generateRandomTerrainLayout } from './config/terrainGenerator.js';
import { createPlainsDiorama } from './scene/diorama.js';
import { generateUnitThumbnails } from './scene/thumbnails.js';
import { EffectsManager, SoundSynth } from './sim/effects.js';
import { MusicManager } from './audio/music.js';
import { BattleEngine, MAX_TOTAL_UNITS } from './sim/engine.js';
import { InstantReplayManager } from './sim/replay.js';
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
const music = new MusicManager();
const effects = new EffectsManager(scene, sound);
const director = new CameraDirector(camera);

let ui = null;
const engine = new BattleEngine(scene, effects);
const instantReplay = new InstantReplayManager(scene, engine, effects);

const INSTANT_REPLAY_ENABLED = false; // Slow-mo instant replay disabled for now

effects.onVfxEvent = (kind, args) => {
  if (INSTANT_REPLAY_ENABLED) instantReplay.recordVfx(kind, args);
};
engine.onSpectacularEvent = (ev) => {
  if (INSTANT_REPLAY_ENABLED && phase === 'battle' && director.preset === 'auto') {
    instantReplay.notifySpectacular(ev);
  }
};

function cancelInstantReplay() {
  if (instantReplay.active || instantReplay.pendingEvent) {
    instantReplay.cancel();
    director.endInstantReplay();
    if (ui) ui.setInstantReplay(false);
  }
}

// --- PLANNING STATE & BATTLE-DRAW BRUSH ---
const BATTLE_SIM_SPEED = 0.4;
let introActive = true;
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
  music.setMode(nextPhase === 'battle' ? 'battle' : 'menu');
}

function loadPreset(preset) {
  cancelInstantReplay();
  instantReplay.reset();
  engine.clearAll();
  undoStack.length = 0;

  if (Array.isArray(preset.terrain)) {
    for (const item of preset.terrain) {
      engine.spawnTerrain(item.type, item.x, item.z, item.rotationY ?? 0);
    }
  }

  for (const group of preset.teamA) {
    spawnCluster('A', group.type, group.x, group.z, group.count, group.spread);
  }
  for (const group of preset.teamB) {
    spawnCluster('B', group.type, group.x, group.z, group.count, group.spread);
  }

  engine.nudgeUnitsOutOfBlockedTerrain();
  ui.updateCounts(engine.getTeamCounts());
  setPhase('plan');
  sound.playPaint(1.2);
}

function applyRandomTerrain({ silent = false, recordUndo = true, showHint = true } = {}) {
  engine.clearTerrainOnly();
  const { name, items } = generateRandomTerrainLayout();
  const spawnedIds = [];
  for (const item of items) {
    const feat = engine.spawnTerrain(item.type, item.x, item.z, item.rotationY ?? 0);
    if (feat) spawnedIds.push(feat.id);
  }
  // Keep any already-placed units safe on dry ground outside newly generated Lakes/Walls/Forts/Outposts
  engine.nudgeUnitsOutOfBlockedTerrain();
  if (recordUndo && spawnedIds.length > 0) {
    undoStack.push({ kind: 'terrain', ids: spawnedIds });
  }
  if (showHint) {
    ui.flashSetupHint(`🎲 Battlefield: <strong>${name}</strong>`);
  }
  if (!silent) {
    sound.playPaint(1.05);
  }
}

function randomizeTerrain() {
  sound.unlock();
  applyRandomTerrain({ silent: false, recordUndo: true, showHint: true });
}

function restageSetup() {
  cancelInstantReplay();
  instantReplay.reset();
  engine.restoreSavedRoster();
  undoStack.length = 0;
  victoryDelayTimer = 0;
  director.resetPlanCamera();
  ui.setTool('paint');
  setPhase('plan');
  sound.playPaint(1.1);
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
  cancelInstantReplay();
  instantReplay.reset();
  victoryDelayTimer = 0;
  director.setBattleDefaultAuto();
  ui.setActiveCamera('auto');
  setPhase('battle');
  engine.startBattle();
}

function rematchBattle() {
  cancelInstantReplay();
  instantReplay.reset();
  engine.restoreSavedRoster();
  victoryDelayTimer = 0;
  director.setBattleDefaultAuto();
  ui.setActiveCamera('auto');
  setPhase('battle');
  engine.startBattle();
}

function newBattle() {
  cancelInstantReplay();
  instantReplay.reset();
  engine.clearAll();
  undoStack.length = 0;
  victoryDelayTimer = 0;
  director.resetPlanCamera();
  ui.setTool('paint');
  setPhase('plan');
  applyRandomTerrain({ silent: true, recordUndo: false, showHint: true });
}

const unitThumbnails = generateUnitThumbnails(200);

function enterGameFromIntro() {
  if (!introActive) return;
  introActive = false;
  sound.unlock();
  music.setMode('menu');
  sound.playPaint(1.15);
  ui.dismissIntro();
}

ui = new UIController({
  onStartFromIntro: () => enterGameFromIntro(),
  onToggleMute: (m) => sound.setMuted(m),
  onToggleMusic: (enabled) => music.setEnabled(enabled),
  onRequestStartBattle: () => requestStartBattle(),
  onLoadPreset: (preset) => {
    sound.unlock();
    loadPreset(preset);
  },
  onUndo: () => {
    const stroke = undoStack.pop();
    if (!stroke) return;
    if (stroke.kind === 'terrain') {
      for (const id of stroke.ids) engine.removeTerrainById(id);
    } else {
      for (const id of stroke.ids) engine.removeUnitById(id);
    }
    ui.updateCounts(engine.getTeamCounts());
  },
  onClearAll: () => {
    engine.clearAll();
    undoStack.length = 0;
    ui.updateCounts(engine.getTeamCounts());
  },
  onRandomizeTerrain: () => randomizeTerrain(),
  onSelectCamera: (cam) => {
    if (cam !== 'auto') cancelInstantReplay();
    director.setPreset(cam);
  },
  onRematch: () => rematchBattle(),
  onEditSetup: () => restageSetup(),
  onNewBattle: () => newBattle(),
}, unitThumbnails);

// --- BATTLE-DRAW POINTER RAYCASTING & INTERACTIVE SETUP / BATTLE CAMERA ---
let camDragMode = null; // 'pan' | 'orbit' | null
let lastCamPointer = null;
let spaceHeld = false;
const keysHeld = new Set();

function activateManualCamera() {
  if (instantReplay.active) cancelInstantReplay();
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
  if (ui.selectedKind === 'terrain') {
    const tdef = TERRAIN_DEFS[ui.selectedTerrain];
    return tdef ? tdef.brushRadius : 2.0;
  }
  const def = UNIT_DEFS[ui.selectedUnit];
  return Math.max(def.radius + 0.35, def.brushSpread[1] + 0.4);
}

function getTerrainEdgeMargin(type) {
  if (type === 'wall' || type === 'tree') return 0.35;
  if (type === 'lake' || type === 'mud') return 0.75;
  return 1.15; // fort / outpost
}

function applyBrushAt(point, isInitialClick) {
  if (ui.tool === 'erase') {
    const r = getCurrentBrushRadius();
    const x = THREE.MathUtils.clamp(point.x, -ARENA.HALF_W + 0.3, ARENA.HALF_W - 0.3);
    const z = THREE.MathUtils.clamp(point.z, -ARENA.HALF_D + 0.3, ARENA.HALF_D - 0.3);
    const removedUnits = engine.eraseNear(null, x, z, r);
    const removedTerrain = engine.eraseTerrainNear(x, z, r);
    if (removedUnits > 0 || removedTerrain > 0) {
      ui.updateCounts(engine.getTeamCounts());
    }
    return;
  }

  // Terrain modifier brush (Wall, Lake, Mud, Trees, Fort, Outpost — paintable all the way to the edge!)
  if (ui.selectedKind === 'terrain') {
    const tdef = TERRAIN_DEFS[ui.selectedTerrain];
    if (!tdef) return;
    const pad = getTerrainEdgeMargin(ui.selectedTerrain);
    const x = THREE.MathUtils.clamp(point.x, -ARENA.HALF_W + pad, ARENA.HALF_W - pad);
    const z = THREE.MathUtils.clamp(point.z, -ARENA.HALF_D + pad, ARENA.HALF_D - pad);
    let rotY =
      ui.selectedTerrain === 'wall' ? Math.PI / 2 :
      ui.selectedTerrain === 'fort' || ui.selectedTerrain === 'outpost' ? 0 :
      Math.random() * Math.PI * 2;
    if (!isInitialClick && lastStrokePos) {
      const dx = x - lastStrokePos.x;
      const dz = z - lastStrokePos.z;
      const d = Math.hypot(dx, dz);
      if (d < tdef.brushSpacing) return;
      if (ui.selectedTerrain === 'wall') {
        rotY = Math.atan2(dx, dz) + Math.PI / 2;
      }
    }
    lastStrokePos = { x, z };
    const feat = engine.spawnTerrain(ui.selectedTerrain, x, z, rotY);
    if (feat) {
      currentStrokeIds.push(feat.id);
      effects.spawnRingPulse(x, z, tdef.cursorColor, tdef.brushRadius * 0.75);
      sound.playPaint(ui.selectedTerrain === 'wall' ? 0.65 : ui.selectedTerrain === 'lake' ? 1.15 : 0.9);
    }
    return;
  }

  // Unit brush: automatically assign Team A (left) or Team B (right) based on pointer side!
  const z = THREE.MathUtils.clamp(
    point.z,
    -ARENA.HALF_D + ARENA.EDGE_MARGIN,
    ARENA.HALF_D - ARENA.EDGE_MARGIN
  );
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
  e.preventDefault();
});

canvas.addEventListener('pointerdown', (e) => {
  if (phase === 'battle') {
    sound.unlock();
    if (e.button === 2 || e.shiftKey) camDragMode = 'orbit';
    else if (e.button === 0) camDragMode = 'pan';
    else return;
    activateManualCamera();
    lastCamPointer = { x: e.clientX, y: e.clientY };
    canvas.classList.add('dragging');
    canvas.setPointerCapture(e.pointerId);
    return;
  }

  // Setup mode: pan map when using Move tool, right-click drag, middle-click drag, or Space+drag!
  const wantsSetupCamera =
    ui.tool === 'move' || e.button === 2 || e.button === 1 || spaceHeld;
  if (wantsSetupCamera) {
    sound.unlock();
    camDragMode = e.shiftKey ? 'orbit' : 'pan';
    lastCamPointer = { x: e.clientX, y: e.clientY };
    diorama.updateBrushCursor(false);
    canvas.classList.add('move-cursor', 'dragging');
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
  if (camDragMode && lastCamPointer) {
    diorama.updateBrushCursor(false);
    const dx = e.clientX - lastCamPointer.x;
    const dy = e.clientY - lastCamPointer.y;
    lastCamPointer = { x: e.clientX, y: e.clientY };
    if (phase === 'battle') {
      if (camDragMode === 'orbit') director.orbitManual(dx, dy);
      else director.panManual(dx, dy);
    } else {
      if (camDragMode === 'orbit') director.orbitPlan(dx, dy);
      else director.panPlan(dx, dy);
    }
    return;
  }

  if (phase === 'battle' || ui.tool === 'move' || spaceHeld) {
    diorama.updateBrushCursor(false);
    return;
  }

  const pt = getGroundHit(e.clientX, e.clientY);
  if (!pt) {
    diorama.updateBrushCursor(false);
    return;
  }

  const isTerrain = ui.tool !== 'erase' && ui.selectedKind === 'terrain';
  const team = getTeamForX(pt.x);
  const pad = ui.tool === 'erase' ? 0.3 : isTerrain ? getTerrainEdgeMargin(ui.selectedTerrain) : ARENA.EDGE_MARGIN;
  const cx = ui.tool === 'erase' || isTerrain
    ? THREE.MathUtils.clamp(pt.x, -ARENA.HALF_W + pad, ARENA.HALF_W - pad)
    : THREE.MathUtils.clamp(pt.x, team.minX, team.maxX);
  const cz = THREE.MathUtils.clamp(
    pt.z,
    -ARENA.HALF_D + pad,
    ARENA.HALF_D - pad
  );

  const cursorColor =
    ui.tool === 'erase'
      ? 0xffb830
      : isTerrain
      ? (TERRAIN_DEFS[ui.selectedTerrain]?.cursorColor || 0x4ca64c)
      : team.colorInt;

  diorama.updateBrushCursor(
    true,
    cx,
    cz,
    getCurrentBrushRadius(),
    cursorColor
  );

  if (isDrawing) {
    applyBrushAt(pt, false);
  }
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (phase === 'battle') {
    activateManualCamera();
    director.zoomManual(e.deltaY);
  } else {
    director.zoomPlan(e.deltaY);
  }
}, { passive: false });

function finishStroke() {
  if (camDragMode) {
    camDragMode = null;
    lastCamPointer = null;
    canvas.classList.remove('dragging');
    if (phase !== 'battle' && ui.tool !== 'move' && !spaceHeld) {
      canvas.classList.remove('move-cursor');
    }
  }
  if (!isDrawing) return;
  isDrawing = false;
  lastStrokePos = null;
  if (currentStrokeIds.length > 0) {
    undoStack.push({ kind: ui.selectedKind, ids: currentStrokeIds });
    if (undoStack.length > 40) undoStack.shift();
  }
  currentStrokeIds = [];
}

canvas.addEventListener('pointerup', finishStroke);
canvas.addEventListener('pointercancel', finishStroke);
canvas.addEventListener('pointerleave', () => {
  if (!isDrawing) diorama.updateBrushCursor(false);
});

// Keyboard shortcuts (Enter/Space on intro starts setup; Space = Auto <-> Full Wide in battle, 1-3 = Battle Cameras, WASD/Arrows = Pan, Space+Drag = Setup Pan, Cmd/Ctrl+Z = Undo)
window.addEventListener('keydown', (e) => {
  if (introActive) {
    if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      enterGameFromIntro();
    }
    return;
  }
  const k = e.key.toLowerCase();
  if (phase === 'battle') {
    if (e.code === 'Space') {
      e.preventDefault();
      if (director.preset === 'auto') {
        cancelInstantReplay();
        director.setPreset('wide');
        ui.setActiveCamera('wide');
      } else {
        director.setPreset('auto');
        ui.setActiveCamera('auto');
      }
    } else if (k === '1') { director.setPreset('auto'); ui.setActiveCamera('auto'); }
    else if (k === '2') { cancelInstantReplay(); director.setPreset('wide'); ui.setActiveCamera('wide'); }
    else if (k === '3') { cancelInstantReplay(); director.setPreset('manual'); ui.setActiveCamera('manual'); }
    else if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      keysHeld.add(k);
      activateManualCamera();
    }
  } else {
    if ((e.metaKey || e.ctrlKey) && k === 'z') {
      e.preventDefault();
      ui.cb.onUndo();
    } else if (e.code === 'Space') {
      e.preventDefault();
      spaceHeld = true;
      canvas.classList.add('move-cursor');
    } else if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      keysHeld.add(k);
    }
  }
});

window.addEventListener('keyup', (e) => {
  keysHeld.delete(e.key.toLowerCase());
  if (e.code === 'Space') {
    spaceHeld = false;
    if (phase !== 'battle' && ui.tool !== 'move' && !camDragMode) {
      canvas.classList.remove('move-cursor');
    }
  }
});

// Resize handling
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (phase === 'plan') director.resetPlanCamera();
});

// --- BOOT WITH A FRESH RANDOMIZED BATTLEFIELD TERRAIN ---
setPhase('plan');
applyRandomTerrain({ silent: true, recordUndo: false, showHint: true });

// --- MAIN ANIMATION LOOP ---
let lastTime = performance.now();
let uiSyncTimer = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // Smooth WASD / Arrow keyboard panning during both Setup and Manual Battle views
  if (keysHeld.size > 0) {
    let kx = 0, ky = 0;
    if (keysHeld.has('a') || keysHeld.has('arrowleft')) kx += 1;
    if (keysHeld.has('d') || keysHeld.has('arrowright')) kx -= 1;
    if (keysHeld.has('w') || keysHeld.has('arrowup')) ky -= 1;
    if (keysHeld.has('s') || keysHeld.has('arrowdown')) ky += 1;
    if (kx !== 0 || ky !== 0) {
      if (phase === 'battle') director.panManual(kx * rawDt * 420, ky * rawDt * 420);
      else director.panPlan(kx * rawDt * 420, ky * rawDt * 420);
    }
  }

  const simDt = phase === 'battle' ? rawDt * BATTLE_SIM_SPEED : rawDt;

  if (INSTANT_REPLAY_ENABLED && phase === 'battle' && instantReplay.active) {
    const stillPlaying = instantReplay.updateReplay(rawDt);
    const replayProgress = Math.min(1, instantReplay.replayWallElapsed / Math.max(0.1, instantReplay.replayWallDuration));
    director.updateInstantReplay(rawDt, replayProgress);
    if (!stillPlaying) {
      director.endInstantReplay();
      ui.setInstantReplay(false);
    }
  } else {
    engine.update(simDt);
    if (INSTANT_REPLAY_ENABLED && phase === 'battle') {
      instantReplay.recordFrame(simDt);
      const allowReplay = director.preset === 'auto' && victoryDelayTimer < 0.8;
      if (instantReplay.maybeStartReplay(rawDt, allowReplay)) {
        director.beginInstantReplay(instantReplay.replayEvent);
        ui.setInstantReplay(true, instantReplay.replayEvent.label);
        director.updateInstantReplay(0.001, 0);
      } else {
        director.update(rawDt, engine);
      }
    } else {
      director.update(rawDt, engine);
    }
  }

  // Keep Ant Hill, Outpost & Large-Unit 3D health bars cleanly facing the broadcast camera
  for (const n of engine.nests) {
    if (n.alive && n.model.hpBarGroup.visible) {
      n.model.hpBarGroup.lookAt(camera.position);
    }
  }
  for (const t of engine.terrain) {
    if (t.alive && t.model.hpBarGroup && t.model.hpBarGroup.visible) {
      t.model.hpBarGroup.lookAt(camera.position);
    }
  }
  for (const u of engine.units) {
    if (u.alive && u.model?.parts.hpBarGroup && u.model.parts.hpBarGroup.visible) {
      u.model.parts.hpBarGroup.lookAt(camera.position);
    }
  }

  if (phase === 'battle') {
    if (engine.finished && !instantReplay.active) {
      victoryDelayTimer += rawDt;
    }
    uiSyncTimer += rawDt;
    if (uiSyncTimer >= 0.12) {
      uiSyncTimer = 0;
      ui.updateCounts(engine.getTeamCounts());
      ui.updateBattleTelemetry(engine.elapsed, director.statusLabel);
      if (engine.finished && !instantReplay.active && victoryDelayTimer >= 1.0) {
        ui.showVictory(engine.winner);
      }
    }
  }

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
