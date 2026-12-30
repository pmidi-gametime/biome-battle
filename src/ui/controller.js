import {
  ACTIVE_UNIT_ORDER,
  MATCHUP_PRESETS,
  TEAMS,
  TERRAIN_DEFS,
  TERRAIN_ORDER,
  UNIT_DEFS,
  UPCOMING_UNITS,
} from '../config/units.js';

const UNIT_ICONS = {
  ant: '🐜',
  cat: '🐱',
  rat: '🐀',
  ape: '🦍',
  bush_baby: '🐒',
  elephant: '🐘',
  roman: '🛡️',
  roman_spearman: '🔱',
  soldier: '🪖',
  flamethrower: '🔥',
  tank: '🚜',
  terminator: '🤖',
  trex: '🦖',
  unicorn: '🦄',
  zombie: '🧟',
  cyclops: '👁️',
  elf_archer: '🏹',
  mage: '🧙',
  wall: '🧱',
  lake: '🌊',
  mud: '🟤',
  tree: '🌳',
};

export class UIController {
  constructor(callbacks, unitThumbnails = {}) {
    this.cb = callbacks;
    this.unitThumbnails = unitThumbnails;
    this.phase = 'plan'; // 'plan' | 'battle'
    this.selectedKind = 'unit'; // 'unit' | 'terrain'
    this.selectedUnit = 'ant';
    this.selectedTerrain = 'wall';
    this.category = 'all';
    this.tool = 'paint'; // 'paint' | 'erase'
    this.muted = false;

    this.el = {
      canvas: document.getElementById('game-canvas'),
      btnMute: document.getElementById('btn-mute'),
      setupBalanceHud: document.getElementById('setup-balance-hud'),
      countPillA: document.getElementById('count-pill-a'),
      countPillB: document.getElementById('count-pill-b'),
      broadcastHud: document.getElementById('broadcast-hud'),
      liveCountA: document.getElementById('live-count-a'),
      liveCountB: document.getElementById('live-count-b'),
      tugFillA: document.getElementById('tug-fill-a'),
      battleTimer: document.getElementById('battle-timer'),
      directorStatus: document.getElementById('director-status'),
      btnPresets: document.getElementById('btn-presets'),
      presetsMenu: document.getElementById('presets-menu'),
      presetsWrap: document.getElementById('presets-wrap'),
      territoryBanner: document.getElementById('territory-banner'),
      territoryText: document.getElementById('territory-text'),
      planningDock: document.getElementById('planning-dock'),
      catTabs: document.getElementById('cat-tabs'),
      unitPalette: document.getElementById('unit-palette'),
      toolPaint: document.getElementById('tool-paint'),
      toolErase: document.getElementById('tool-erase'),
      toolMove: document.getElementById('tool-move'),
      btnUndo: document.getElementById('btn-undo'),
      btnClearAll: document.getElementById('btn-clear-all'),
      powerA: document.getElementById('power-a'),
      powerB: document.getElementById('power-b'),
      btnPrimaryCta: document.getElementById('btn-primary-cta'),
      broadcastBar: document.getElementById('broadcast-bar'),
      camPills: document.getElementById('cam-pills'),
      btnRematch: document.getElementById('btn-rematch'),
      btnNewBattle: document.getElementById('btn-new-battle'),
      victoryOverlay: document.getElementById('victory-overlay'),
      victoryBadge: document.getElementById('victory-badge'),
      btnVictoryRematch: document.getElementById('btn-victory-rematch'),
      btnVictoryNew: document.getElementById('btn-victory-new'),
    };

    this.buildPresetsMenu();
    this.renderPalette();
    this.bindEvents();
  }

  buildPresetsMenu() {
    this.el.presetsMenu.innerHTML = '';
    for (const preset of MATCHUP_PRESETS) {
      const btn = document.createElement('button');
      btn.className = 'preset-item';
      btn.innerHTML = `<span class="preset-title">${preset.name}</span><span class="preset-desc">${preset.desc}</span>`;
      btn.addEventListener('click', () => {
        this.el.presetsMenu.classList.add('hidden');
        this.cb.onLoadPreset(preset);
      });
      this.el.presetsMenu.appendChild(btn);
    }
  }

  renderPalette() {
    this.el.unitPalette.innerHTML = '';

    // Terrain Modifier Brushes tab!
    if (this.category === 'terrain') {
      for (const tid of TERRAIN_ORDER) {
        const def = TERRAIN_DEFS[tid];
        const isSel = this.selectedKind === 'terrain' && this.selectedTerrain === tid;
        const card = document.createElement('button');
        card.className = `unit-card ${isSel ? 'selected' : ''}`;
        card.dataset.terrain = tid;
        card.title = def.shortDesc;
        const thumbUrl = this.unitThumbnails[`terrain_${tid}`];
        const iconHtml = thumbUrl
          ? `<img class="unit-thumb" src="${thumbUrl}" alt="${def.name}" />`
          : `${UNIT_ICONS[tid] || '🗺️'}`;
        card.innerHTML = `
          <span class="unit-icon">${iconHtml}</span>
          <span class="unit-name">${def.name}</span>
          <span class="unit-sub">${def.role.split('•')[0].trim()}</span>
        `;
        card.addEventListener('click', () => {
          this.selectedKind = 'terrain';
          this.selectedTerrain = tid;
          this.setTool('paint');
          this.renderPalette();
        });
        this.el.unitPalette.appendChild(card);
      }
      return;
    }

    for (const id of ACTIVE_UNIT_ORDER) {
      const def = UNIT_DEFS[id];
      if (this.category !== 'all' && def.category !== this.category) continue;

      const isSel = this.selectedKind === 'unit' && this.selectedUnit === id;
      const card = document.createElement('button');
      card.className = `unit-card ${isSel ? 'selected' : ''}`;
      card.dataset.unit = id;
      const thumbUrl = this.unitThumbnails[id];
      const iconHtml = thumbUrl
        ? `<img class="unit-thumb" src="${thumbUrl}" alt="${def.name}" />`
        : `${UNIT_ICONS[id] || '🎲'}`;
      card.innerHTML = `
        <span class="unit-power">⚡${def.power}</span>
        <span class="unit-icon">${iconHtml}</span>
        <span class="unit-name">${def.name}</span>
        <span class="unit-sub">${def.role.split('•')[0].trim()}</span>
      `;
      card.addEventListener('click', () => {
        this.selectedKind = 'unit';
        this.selectedUnit = id;
        this.setTool('paint');
        this.renderPalette();
      });
      this.el.unitPalette.appendChild(card);
    }
  }

  setTool(tool) {
    this.tool = tool;
    this.el.toolPaint.classList.toggle('active', tool === 'paint');
    this.el.toolErase.classList.toggle('active', tool === 'erase');
    if (this.el.toolMove) this.el.toolMove.classList.toggle('active', tool === 'move');
    this.el.canvas.classList.toggle('move-cursor', this.phase !== 'battle' && tool === 'move');
  }

  setPhase(phase) {
    this.phase = phase;
    const isBattle = phase === 'battle';

    this.el.canvas.classList.toggle('battle-cursor', isBattle);
    this.el.canvas.classList.toggle('move-cursor', !isBattle && this.tool === 'move');
    this.el.setupBalanceHud.classList.toggle('hidden', isBattle);
    this.el.broadcastHud.classList.toggle('hidden', !isBattle);
    this.el.planningDock.classList.toggle('hidden', isBattle);
    this.el.broadcastBar.classList.toggle('hidden', !isBattle);
    this.el.territoryBanner.classList.toggle('hidden', isBattle);
    this.el.presetsWrap.classList.toggle('hidden', isBattle);
    this.el.victoryOverlay.classList.add('hidden');

    if (!isBattle) {
      this.renderPalette();
    }
  }

  updateCounts({ countA, countB, powerA, powerB }) {
    this.el.countPillA.textContent = countA;
    this.el.countPillB.textContent = countB;
    this.el.powerA.textContent = powerA;
    this.el.powerB.textContent = powerB;

    this.el.liveCountA.textContent = countA;
    this.el.liveCountB.textContent = countB;
    const total = countA + countB;
    const pctA = total > 0 ? (countA / total) * 100 : 50;
    this.el.tugFillA.style.width = `${pctA.toFixed(1)}%`;
  }

  updateBattleTelemetry(elapsed, directorLabel) {
    const mins = Math.floor(elapsed / 60);
    const secs = Math.floor(elapsed % 60);
    this.el.battleTimer.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    this.el.directorStatus.textContent = directorLabel;
  }

  flashSetupHint(html) {
    const defaultHtml =
      'Draw on <strong class="txt-blue">Left (Team A)</strong> or <strong class="txt-red">Right (Team B)</strong> • Scroll to zoom • Use <strong>Move</strong> or right-drag to pan';
    this.el.territoryText.innerHTML = html;
    clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => {
      this.el.territoryText.innerHTML = defaultHtml;
    }, 2600);
  }

  showVictory(winner) {
    if (!this.el.victoryOverlay.classList.contains('hidden')) return;
    this.el.broadcastBar.classList.add('hidden');
    this.el.victoryOverlay.classList.remove('hidden');

    if (winner === 'A') {
      this.el.victoryBadge.className = 'victory-badge blue';
      this.el.victoryBadge.textContent = '🏆 TEAM A VICTORY!';
    } else if (winner === 'B') {
      this.el.victoryBadge.className = 'victory-badge red';
      this.el.victoryBadge.textContent = '🏆 TEAM B VICTORY!';
    } else {
      this.el.victoryBadge.className = 'victory-badge draw';
      this.el.victoryBadge.textContent = '🤝 MUTUAL WIPEOUT';
    }
  }

  setActiveCamera(cam) {
    this.el.camPills.querySelectorAll('.cam-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.cam === cam);
    });
  }

  bindEvents() {
    this.el.btnMute.addEventListener('click', () => {
      this.muted = !this.muted;
      this.el.btnMute.textContent = this.muted ? '🔇' : '🔊';
      this.cb.onToggleMute(this.muted);
    });

    this.el.btnPresets.addEventListener('click', (e) => {
      e.stopPropagation();
      this.el.presetsMenu.classList.toggle('hidden');
    });
    document.addEventListener('click', () => this.el.presetsMenu.classList.add('hidden'));

    this.el.catTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.cat-tab');
      if (!btn) return;
      this.category = btn.dataset.cat;
      this.el.catTabs.querySelectorAll('.cat-tab').forEach((t) => t.classList.toggle('active', t === btn));
      this.renderPalette();
    });

    this.el.toolPaint.addEventListener('click', () => this.setTool('paint'));
    this.el.toolErase.addEventListener('click', () => this.setTool('erase'));
    if (this.el.toolMove) this.el.toolMove.addEventListener('click', () => this.setTool('move'));

    this.el.btnUndo.addEventListener('click', () => this.cb.onUndo());
    this.el.btnClearAll.addEventListener('click', () => this.cb.onClearAll());

    this.el.btnPrimaryCta.addEventListener('click', () => {
      this.cb.onRequestStartBattle();
    });

    this.el.camPills.addEventListener('click', (e) => {
      const btn = e.target.closest('.cam-btn');
      if (!btn) return;
      const cam = btn.dataset.cam;
      this.setActiveCamera(cam);
      this.cb.onSelectCamera(cam);
    });

    this.el.btnRematch.addEventListener('click', () => this.cb.onRematch());
    this.el.btnNewBattle.addEventListener('click', () => this.cb.onNewBattle());
    this.el.btnVictoryRematch.addEventListener('click', () => this.cb.onRematch());
    this.el.btnVictoryNew.addEventListener('click', () => this.cb.onNewBattle());
  }
}
