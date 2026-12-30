import {
  ACTIVE_UNIT_ORDER,
  MATCHUP_PRESETS,
  TEAMS,
  UNIT_DEFS,
  UPCOMING_UNITS,
} from '../config/units.js';

const UNIT_ICONS = {
  ant: '🐜',
  cat: '🐱',
  rat: '🐀',
  ape: '🦍',
  roman: '🛡️',
  soldier: '🪖',
  flamethrower: '🔥',
  tank: '🚜',
  trex: '🦖',
  unicorn: '🦄',
  zombie: '🧟',
  cyclops: '👁️',
};

export class UIController {
  constructor(callbacks) {
    this.cb = callbacks;
    this.phase = 'plan'; // 'plan' | 'battle'
    this.selectedUnit = 'ant';
    this.category = 'all';
    this.tool = 'paint'; // 'paint' | 'erase'
    this.brushSizeIdx = 1; // 0: Single, 1: Squad, 2: Swarm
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
      battleFeed: document.getElementById('battle-feed'),
      planningDock: document.getElementById('planning-dock'),
      infoName: document.getElementById('info-name'),
      infoRole: document.getElementById('info-role'),
      infoDesc: document.getElementById('info-desc'),
      infoStrong: document.getElementById('info-strong'),
      infoWeak: document.getElementById('info-weak'),
      catTabs: document.getElementById('cat-tabs'),
      unitPalette: document.getElementById('unit-palette'),
      toolPaint: document.getElementById('tool-paint'),
      toolErase: document.getElementById('tool-erase'),
      brushSizeGroup: document.getElementById('brush-size-group'),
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
      victorySubtitle: document.getElementById('victory-subtitle'),
      statDuration: document.getElementById('stat-duration'),
      statKills: document.getElementById('stat-kills'),
      statAnts: document.getElementById('stat-ants'),
      statZombies: document.getElementById('stat-zombies'),
      statRainbows: document.getElementById('stat-rainbows'),
      statRouted: document.getElementById('stat-routed'),
      btnVictoryRematch: document.getElementById('btn-victory-rematch'),
      btnVictoryNew: document.getElementById('btn-victory-new'),
    };

    this.buildPresetsMenu();
    this.renderPalette();
    this.updateUnitInfo(this.selectedUnit);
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

    for (const id of ACTIVE_UNIT_ORDER) {
      const def = UNIT_DEFS[id];
      if (this.category !== 'all' && def.category !== this.category) continue;

      const card = document.createElement('button');
      card.className = `unit-card ${this.selectedUnit === id ? 'selected' : ''}`;
      card.dataset.unit = id;
      card.innerHTML = `
        <span class="unit-power">⚡${def.power}</span>
        <span class="unit-icon">${UNIT_ICONS[id] || '🎲'}</span>
        <span class="unit-name">${def.name}</span>
        <span class="unit-sub">${def.role.split('•')[0].trim()}</span>
      `;
      card.addEventListener('click', () => {
        this.selectedUnit = id;
        this.setTool('paint');
        this.renderPalette();
        this.updateUnitInfo(id);
      });
      card.addEventListener('mouseenter', () => this.updateUnitInfo(id));
      card.addEventListener('mouseleave', () => this.updateUnitInfo(this.selectedUnit));
      this.el.unitPalette.appendChild(card);
    }

    // Show locked upcoming roster units so the full roadmap is visible
    for (const up of UPCOMING_UNITS) {
      if (this.category !== 'all' && up.category !== this.category) continue;
      const card = document.createElement('div');
      card.className = 'unit-card upcoming';
      card.title = `${up.name} (Coming Next): ${up.hint}`;
      card.innerHTML = `
        <span class="unit-icon">${UNIT_ICONS[up.id] || '🔒'}</span>
        <span class="unit-name">${up.name}</span>
        <span class="unit-sub">Coming soon</span>
      `;
      this.el.unitPalette.appendChild(card);
    }
  }

  updateUnitInfo(unitId) {
    const def = UNIT_DEFS[unitId];
    if (!def) return;
    this.el.infoName.textContent = def.name;
    this.el.infoRole.textContent = def.role;
    this.el.infoDesc.textContent = def.shortDesc;
    this.el.infoStrong.textContent = def.strongAgainst;
    this.el.infoWeak.textContent = def.weakAgainst;
  }

  setTool(tool) {
    this.tool = tool;
    this.el.toolPaint.classList.toggle('active', tool === 'paint');
    this.el.toolErase.classList.toggle('active', tool === 'erase');
  }

  setPhase(phase) {
    this.phase = phase;
    const isBattle = phase === 'battle';

    this.el.canvas.classList.toggle('battle-cursor', isBattle);
    this.el.setupBalanceHud.classList.toggle('hidden', isBattle);
    this.el.broadcastHud.classList.toggle('hidden', !isBattle);
    this.el.planningDock.classList.toggle('hidden', isBattle);
    this.el.broadcastBar.classList.toggle('hidden', !isBattle);
    this.el.territoryBanner.classList.toggle('hidden', isBattle);
    this.el.presetsWrap.classList.toggle('hidden', isBattle);
    this.el.victoryOverlay.classList.add('hidden');

    if (!isBattle) {
      this.el.battleFeed.innerHTML = '';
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

  pushFeed(text, teamTag = 'neutral') {
    const toast = document.createElement('div');
    toast.className = `feed-toast team-${teamTag}`;
    toast.textContent = text;
    this.el.battleFeed.prepend(toast);
    while (this.el.battleFeed.children.length > 4) {
      this.el.battleFeed.lastElementChild.remove();
    }
    setTimeout(() => {
      toast.style.transition = 'opacity 0.4s ease';
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 420);
    }, 4800);
  }

  showVictory(winner, elapsed, stats) {
    if (!this.el.victoryOverlay.classList.contains('hidden')) return;
    this.el.broadcastBar.classList.add('hidden');
    this.el.victoryOverlay.classList.remove('hidden');

    if (winner === 'A') {
      this.el.victoryBadge.className = 'victory-badge blue';
      this.el.victoryBadge.textContent = '🏆 TEAM A VICTORY!';
      this.el.victorySubtitle.textContent = 'Blue Team conquered the Open Plains';
    } else if (winner === 'B') {
      this.el.victoryBadge.className = 'victory-badge red';
      this.el.victoryBadge.textContent = '🏆 TEAM B VICTORY!';
      this.el.victorySubtitle.textContent = 'Red Team conquered the Open Plains';
    } else {
      this.el.victoryBadge.className = 'victory-badge draw';
      this.el.victoryBadge.textContent = '🤝 MUTUAL WIPEOUT';
      this.el.victorySubtitle.textContent = 'No survivors left on the plains!';
    }

    const mins = Math.floor(elapsed / 60);
    const secs = Math.floor(elapsed % 60);
    this.el.statDuration.textContent = `${mins}:${String(secs).padStart(2, '0')}`;
    this.el.statKills.textContent = stats.killsA + stats.killsB;
    this.el.statAnts.textContent = stats.antsHatched;
    this.el.statZombies.textContent = stats.zombiesTurned;
    this.el.statRainbows.textContent = stats.rainbowSplashes;
    if (this.el.statRouted) this.el.statRouted.textContent = stats.unitsRouted || 0;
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

    this.el.brushSizeGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      this.brushSizeIdx = Number(btn.dataset.size);
      this.el.brushSizeGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    });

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
