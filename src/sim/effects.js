import * as THREE from '../../vendor/three.module.min.js';
import { getTerrainHeight } from '../scene/diorama.js';

const RAINBOW_COLORS = [0xff4b5c, 0xff9f38, 0xffe44d, 0x52e07a, 0x45b6ff, 0xb86bff];
const FIRE_COLORS = [0xffef6b, 0xffa62b, 0xff5a1f, 0xe82c2c];

const GEO_SPHERE = new THREE.SphereGeometry(1, 7, 6);
const GEO_DISC = new THREE.CircleGeometry(1, 14);
GEO_DISC.rotateX(-Math.PI / 2);
const GEO_RING = new THREE.RingGeometry(0.76, 1.0, 28);
GEO_RING.rotateX(-Math.PI / 2);
const GEO_TRACER = new THREE.CylinderGeometry(0.035, 0.035, 1, 6);
GEO_TRACER.rotateX(Math.PI / 2);

const matCache = new Map();
function basicMat(hex, opacity = 1, transparent = false) {
  const key = `${hex}_${opacity}_${transparent}`;
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshBasicMaterial({
    color: hex,
    transparent: transparent || opacity < 1,
    opacity,
    depthWrite: opacity >= 1 && !transparent,
  });
  matCache.set(key, m);
  return m;
}

/**
 * Lightweight Web Audio toy-box sound synthesizer (zero external assets).
 */
export class SoundSynth {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.lastPlayed = {};
  }

  getNoiseBuffer() {
    if (!this.ctx) return null;
    if (this.noiseBuffer) return this.noiseBuffer;
    const len = Math.floor(this.ctx.sampleRate * 0.6);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  unlock() {
    if (!this.ctx && typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m) {
    this.muted = m;
  }

  canPlay(tag, minGapMs = 60) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
    const now = performance.now();
    if (this.lastPlayed[tag] && now - this.lastPlayed[tag] < minGapMs) return false;
    this.lastPlayed[tag] = now;
    return true;
  }

  playPaint(pitchScale = 1) {
    if (!this.canPlay('paint', 45)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340 * pitchScale, t);
    osc.frequency.exponentialRampToValueAtTime(520 * pitchScale, t + 0.06);
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  playShot() {
    if (!this.canPlay('shot', 55)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620 + Math.random() * 140, t);
    osc.frequency.exponentialRampToValueAtTime(120, t + 0.055);
    gain.gain.setValueAtTime(0.065, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.065);
  }

  playFlame() {
    if (!this.canPlay('flame', 190)) return;
    const buf = this.getNoiseBuffer();
    if (!buf) return;
    const t = this.ctx.currentTime;

    // Filtered noise whoosh for an authentic roaring pressurized flame jet
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.setValueAtTime(1.3, t);
    band.frequency.setValueAtTime(380 + Math.random() * 90, t);
    band.frequency.linearRampToValueAtTime(680 + Math.random() * 140, t + 0.09);
    band.frequency.exponentialRampToValueAtTime(280, t + 0.3);

    const low = this.ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.setValueAtTime(1250, t);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);

    src.connect(band).connect(low).connect(gain).connect(this.ctx.destination);
    src.start(t);
    src.stop(t + 0.34);
  }

  playExplosion() {
    if (!this.canPlay('boom', 180)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.34);
    gain.gain.setValueAtTime(0.2, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.38);
  }

  playStomp() {
    if (!this.canPlay('stomp', 240)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.28);
    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.31);
  }

  playRainbow() {
    if (!this.canPlay('rainbow', 120)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const base = 520 + Math.random() * 240;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, t + 0.12);
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  playInfect() {
    if (!this.canPlay('infect', 180)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(290, t + 0.18);
    gain.gain.setValueAtTime(0.055, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.21);
  }

  playHatch() {
    if (!this.canPlay('hatch', 180)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.1);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  playClink() {
    if (!this.canPlay('clink', 110)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980, t);
    osc.frequency.exponentialRampToValueAtTime(620, t + 0.08);
    gain.gain.setValueAtTime(0.05, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.095);
  }

  playBow() {
    if (!this.canPlay('bow', 85)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(680, t + 0.06);
    gain.gain.setValueAtTime(0.055, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.085);
  }

  playPlasma() {
    if (!this.canPlay('plasma', 75)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(940, t);
    osc.frequency.exponentialRampToValueAtTime(210, t + 0.09);
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.105);
  }

  playMagicCast() {
    if (!this.canPlay('magic', 140)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(880, t + 0.14);
    gain.gain.setValueAtTime(0.07, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  playTrumpet() {
    if (!this.canPlay('trumpet', 320)) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(280, t);
    osc.frequency.exponentialRampToValueAtTime(590, t + 0.12);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.28);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.09, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  playVictoryFanfare() {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 - E5 - G5 - C6 cheerful toy-box fanfare!
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.095;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      const dur = idx === notes.length - 1 ? 0.42 : 0.16;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  }
}

/**
 * Manages stylized 3D toy-box particles, arcing projectiles (Tank shells & Cyclops boulders),
 * fire cones, explosions, rainbow blood splashes & decals, tracers, and shockwaves.
 */
export class EffectsManager {
  constructor(scene, sound) {
    this.scene = scene;
    this.sound = sound;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.particles = [];
    this.tracers = [];
    this.rings = [];
    this.decals = [];
    this.projectiles = [];
    this.swirlClouds = [];
    this.maxDecals = 90;
    this.maxParticles = 400;
    this.inReplay = false;
    this.onVfxEvent = null;
  }

  emitVfx(kind, ...args) {
    if (!this.inReplay && this.onVfxEvent) {
      this.onVfxEvent(kind, args);
    }
  }

  clear() {
    for (const p of this.particles) this.group.remove(p.mesh);
    for (const tr of this.tracers) this.group.remove(tr.mesh);
    for (const r of this.rings) this.group.remove(r.mesh);
    for (const d of this.decals) this.group.remove(d.mesh);
    for (const pr of this.projectiles) this.group.remove(pr.mesh);
    for (const sc of this.swirlClouds) this.group.remove(sc.root);
    this.particles = [];
    this.tracers = [];
    this.rings = [];
    this.decals = [];
    this.projectiles = [];
    this.swirlClouds = [];
  }

  spawnParticle(x, y, z, vx, vy, vz, colorHex, size, life, gravity = 16, bounce = true) {
    if (this.particles.length >= this.maxParticles) {
      const oldest = this.particles.shift();
      this.group.remove(oldest.mesh);
    }
    const mesh = new THREE.Mesh(GEO_SPHERE, basicMat(colorHex));
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(size);
    this.group.add(mesh);
    this.particles.push({ mesh, vx, vy, vz, size, life, maxLife: life, gravity, bounce });
  }

  spawnDecal(x, z, colorHex, radius) {
    if (this.decals.length >= this.maxDecals) {
      const oldest = this.decals.shift();
      this.group.remove(oldest.mesh);
    }
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(GEO_DISC, mat);
    mesh.scale.set(radius * (0.85 + Math.random() * 0.35), 1, radius * (0.85 + Math.random() * 0.35));
    mesh.position.set(x, getTerrainHeight(x, z) + 0.055 + this.decals.length * 0.0005, z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    this.group.add(mesh);
    this.decals.push({ mesh, age: 0 });
  }

  /**
   * Classic cartoon swirling dust cloud when Cats attack in mass or in Cornered Fury!
   */
  spawnCatFightCloud(x, z, scale = 1.0) {
    this.emitVfx('catCloud', x, z, scale);
    // Avoid stacking too many clouds on the exact same spot
    for (const existing of this.swirlClouds) {
      if (Math.hypot(existing.x - x, existing.z - z) < 1.8) {
        existing.life = Math.min(existing.maxLife, existing.life + 0.35);
        return;
      }
    }
    const root = new THREE.Group();
    const y = getTerrainHeight(x, z) + 0.55;
    root.position.set(x, y, z);

    const dustMat1 = new THREE.MeshBasicMaterial({ color: 0xf7f1e1, transparent: true, opacity: 0.78 });
    const dustMat2 = new THREE.MeshBasicMaterial({ color: 0xe6dac3, transparent: true, opacity: 0.72 });
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffe047 });

    const puffs = [];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const r = (0.52 + (i % 2) * 0.25) * scale;
      const puff = new THREE.Mesh(GEO_SPHERE, i % 2 === 0 ? dustMat1 : dustMat2);
      const ps = (0.32 + (i % 3) * 0.08) * scale;
      puff.scale.setScalar(ps);
      puff.position.set(Math.cos(ang) * r, (i % 3 - 1) * 0.16 * scale, Math.sin(ang) * r);
      root.add(puff);
      puffs.push(puff);
    }

    // Popping comic fight stars orbiting the dust cloud!
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2 + 0.5;
      const star = new THREE.Mesh(GEO_SPHERE, starMat);
      star.scale.set(0.14 * scale, 0.14 * scale, 0.14 * scale);
      star.position.set(Math.cos(ang) * 0.92 * scale, 0.35 * scale, Math.sin(ang) * 0.92 * scale);
      root.add(star);
    }

    this.group.add(root);
    this.swirlClouds.push({ root, x, z, life: 0.78, maxLife: 0.78, spin: (Math.random() > 0.5 ? 1 : -1) * 9.5, dustMat1, dustMat2, starMat });
  }

  /**
   * Launches an arcing 3D projectile (Tank Shell, Cyclops Boulder, Elf Arrow, Roman Spear, or Mage Arcane Orb).
   */
  spawnProjectile({ kind, team = null, dangerRadius = 1.2, sx, sy, sz, tx, tz, flightTime, arcHeight, onImpact }) {
    let mesh;
    let alignToVelocity = false;

    if (kind === 'boulder') {
      mesh = new THREE.Mesh(GEO_SPHERE, basicMat(0x8e887f));
      mesh.scale.set(0.52, 0.44, 0.48);
    } else if (kind === 'arrow') {
      mesh = new THREE.Group();
      const shaft = new THREE.Mesh(GEO_TRACER, basicMat(0xb88248));
      shaft.scale.set(0.85, 0.85, 0.85);
      const fletch = new THREE.Mesh(GEO_SPHERE, basicMat(0xfff7d6));
      fletch.scale.set(0.06, 0.06, 0.14);
      fletch.position.z = -0.36;
      mesh.add(shaft, fletch);
      alignToVelocity = true;
    } else if (kind === 'spear') {
      mesh = new THREE.Group();
      const shaft = new THREE.Mesh(GEO_TRACER, basicMat(0x8c5a34));
      shaft.scale.set(1.2, 1.2, 1.45);
      const tip = new THREE.Mesh(GEO_SPHERE, basicMat(0xe2e8f0));
      tip.scale.set(0.075, 0.075, 0.24);
      tip.position.z = 0.72;
      mesh.add(shaft, tip);
      alignToVelocity = true;
    } else if (kind === 'magic') {
      mesh = new THREE.Group();
      const core = new THREE.Mesh(GEO_SPHERE, basicMat(0x8cfaff));
      core.scale.setScalar(0.26);
      const halo = new THREE.Mesh(GEO_SPHERE, basicMat(0xa855f7, 0.62, true));
      halo.scale.setScalar(0.42);
      mesh.add(core, halo);
    } else {
      // Glowing bright Tank HE shell with fiery core!
      mesh = new THREE.Group();
      const core = new THREE.Mesh(GEO_SPHERE, basicMat(0xfff176));
      core.scale.set(0.24, 0.24, 0.44);
      const glow = new THREE.Mesh(GEO_SPHERE, basicMat(0xff7722, 0.65, true));
      glow.scale.set(0.36, 0.36, 0.58);
      mesh.add(core, glow);
    }
    mesh.position.set(sx, sy, sz);
    this.group.add(mesh);

    const fdx = tx - sx;
    const fdz = tz - sz;
    const fDist = Math.hypot(fdx, fdz) || 1;

    this.projectiles.push({
      kind,
      team,
      dangerRadius,
      isAoE: kind === 'shell' || kind === 'boulder' || kind === 'magic',
      dirX: fdx / fDist,
      dirZ: fdz / fDist,
      mesh,
      alignToVelocity,
      sx,
      sy,
      sz,
      tx,
      ty: getTerrainHeight(tx, tz) + 0.45,
      tz,
      t: 0,
      duration: Math.max(0.2, flightTime),
      arcHeight,
      trailTimer: 0,
      onImpact,
    });
  }

  spawnArcaneExplosion(x, z, radius = 3.4) {
    this.emitVfx('arcaneExplosion', x, z, radius);
    const y = getTerrainHeight(x, z) + 0.4;
    this.spawnRingPulse(x, z, 0xb86bff, radius * 1.12);
    this.spawnRingPulse(x, z, 0x6bf7ff, radius * 0.78);
    const palette = [0x6bf7ff, 0xc066ff, 0xff6bd6, 0xffe46b];
    for (let i = 0; i < 22; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.4 + Math.random() * 5.6;
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.5,
        y,
        z + (Math.random() - 0.5) * 0.5,
        Math.cos(ang) * spd,
        3.0 + Math.random() * 4.4,
        Math.sin(ang) * spd,
        palette[i % palette.length],
        0.18 + Math.random() * 0.16,
        0.5 + Math.random() * 0.32,
        6,
        false
      );
    }
    this.sound.playExplosion();
  }

  spawnPlasmaBeam(x1, y1, z1, x2, y2, z2) {
    this.emitVfx('plasmaBeam', x1, y1, z1, x2, y2, z2);
    const start = new THREE.Vector3(x1, y1, z1);
    const end = new THREE.Vector3(x2, y2, z2);
    const dist = start.distanceTo(end);
    const mesh = new THREE.Mesh(GEO_TRACER, basicMat(0xff2e6e));
    mesh.position.copy(start).lerp(end, 0.5);
    mesh.scale.set(2.1, 2.1, Math.max(0.2, dist));
    mesh.lookAt(end);
    this.group.add(mesh);
    this.tracers.push({ mesh, life: 0.12, maxLife: 0.12 });
    this.sound.playPlasma();
  }

  spawnFlameJet(sx, sy, sz, dirX, dirZ) {
    this.emitVfx('flameJet', sx, sy, sz, dirX, dirZ);
    // Rich roaring stream of fireballs shooting cleanly across the cone!
    for (let i = 0; i < 9; i++) {
      const spread = (Math.random() - 0.5) * 0.42;
      const cos = Math.cos(spread);
      const sin = Math.sin(spread);
      const speed = 9.0 + Math.random() * 6.5;
      const vx = (dirX * cos - dirZ * sin) * speed;
      const vz = (dirX * sin + dirZ * cos) * speed;
      const col = FIRE_COLORS[i < 2 ? 0 : Math.floor(Math.random() * FIRE_COLORS.length)];
      this.spawnParticle(
        sx + (Math.random() - 0.5) * 0.14,
        sy + (Math.random() - 0.5) * 0.12,
        sz + (Math.random() - 0.5) * 0.14,
        vx,
        0.9 + Math.random() * 1.9,
        vz,
        col,
        0.2 + Math.random() * 0.18,
        0.4 + Math.random() * 0.22,
        -3.2,
        false
      );
    }
    this.sound.playFlame();
  }

  spawnExplosion(x, z, radius = 3.6, isRock = false) {
    this.emitVfx('explosion', x, z, radius, isRock);
    const y = getTerrainHeight(x, z) + 0.35;
    this.spawnRingPulse(x, z, isRock ? 0xd9c5a0 : 0xff8c1a, radius * 1.15);

    const palette = isRock ? [0x8f887d, 0xb5a995, 0x6e6961] : FIRE_COLORS;
    const count = isRock ? 18 : 26;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.4 + Math.random() * 6.2;
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.6,
        y,
        z + (Math.random() - 0.5) * 0.6,
        Math.cos(ang) * spd,
        3.5 + Math.random() * 5.0,
        Math.sin(ang) * spd,
        palette[i % palette.length],
        0.24 + Math.random() * 0.22,
        0.52 + Math.random() * 0.34,
        isRock ? 18 : 7,
        isRock
      );
    }
    if (!isRock) {
      // Rising dark smoke plumes + scorch mark decal!
      for (let i = 0; i < 8; i++) {
        const ang = Math.random() * Math.PI * 2;
        this.spawnParticle(
          x + Math.cos(ang) * 0.7,
          y + 0.4,
          z + Math.sin(ang) * 0.7,
          Math.cos(ang) * 1.2,
          2.6 + Math.random() * 2.2,
          Math.sin(ang) * 1.2,
          0x4a4644,
          0.32 + Math.random() * 0.2,
          0.8 + Math.random() * 0.35,
          -1.8,
          false
        );
      }
      this.spawnDecal(x, z, 0x3b3532, radius * 0.46);
      this.sound.playExplosion();
    } else {
      this.sound.playStomp();
    }
  }

  /**
   * Massive multi-stage ammo-rack explosion when a Tank is destroyed!
   */
  spawnTankDeathExplosion(x, z) {
    this.emitVfx('tankDeath', x, z);
    const y = getTerrainHeight(x, z) + 0.6;
    // Double expanding shockwave rings
    this.spawnRingPulse(x, z, 0xfff078, 5.8);
    this.spawnRingPulse(x, z, 0xff5a1f, 4.4);

    // Blinding fireball burst + flying glowing embers
    for (let i = 0; i < 42; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.8 + Math.random() * 9.5;
      const col = i < 8 ? 0xfff7a8 : FIRE_COLORS[i % FIRE_COLORS.length];
      this.spawnParticle(
        x + (Math.random() - 0.5) * 1.1,
        y + Math.random() * 0.6,
        z + (Math.random() - 0.5) * 1.1,
        Math.cos(ang) * spd,
        4.5 + Math.random() * 7.2,
        Math.sin(ang) * spd,
        col,
        0.3 + Math.random() * 0.28,
        0.65 + Math.random() * 0.42,
        8.5,
        true
      );
    }

    // Flying dark steel armor debris chunks bouncing across the grass!
    for (let i = 0; i < 12; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 3.5 + Math.random() * 7.0;
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.8,
        y + 0.5,
        z + (Math.random() - 0.5) * 0.8,
        Math.cos(ang) * spd,
        6.5 + Math.random() * 6.5,
        Math.sin(ang) * spd,
        i % 2 === 0 ? 0x2e3338 : 0x515c4a,
        0.24 + Math.random() * 0.16,
        1.1 + Math.random() * 0.5,
        18,
        true
      );
    }

    // Tall billowing black smoke mushroom plume
    for (let i = 0; i < 16; i++) {
      const ang = Math.random() * Math.PI * 2;
      this.spawnParticle(
        x + Math.cos(ang) * (0.4 + Math.random() * 1.1),
        y + 0.5 + Math.random() * 0.8,
        z + Math.sin(ang) * (0.4 + Math.random() * 1.1),
        Math.cos(ang) * 1.4,
        3.2 + Math.random() * 3.4,
        Math.sin(ang) * 1.4,
        i % 2 === 0 ? 0x2b2928 : 0x4f4b49,
        0.48 + Math.random() * 0.34,
        1.15 + Math.random() * 0.5,
        -1.6,
        false
      );
    }

    // Large scorched blast crater decal
    this.spawnDecal(x, z, 0x242120, 2.7);
    this.sound.playExplosion();
  }

  spawnRainbowBlood(x, y, z, intensity = 1) {
    this.emitVfx('rainbowBlood', x, y, z, intensity);
    const count = Math.round(7 * intensity);
    for (let i = 0; i < count; i++) {
      const col = RAINBOW_COLORS[i % RAINBOW_COLORS.length];
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.6 + Math.random() * 3.8) * Math.sqrt(intensity);
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.3,
        y + 0.4 + Math.random() * 0.4,
        z + (Math.random() - 0.5) * 0.3,
        Math.cos(ang) * spd,
        2.5 + Math.random() * 3.8,
        Math.sin(ang) * spd,
        col,
        0.1 + Math.random() * 0.09,
        0.65 + Math.random() * 0.45,
        15,
        true
      );
    }
    const decalCount = intensity > 1.5 ? 4 : 2;
    for (let i = 0; i < decalCount; i++) {
      const col = RAINBOW_COLORS[Math.floor(Math.random() * RAINBOW_COLORS.length)];
      this.spawnDecal(
        x + (Math.random() - 0.5) * 1.4,
        z + (Math.random() - 0.5) * 1.4,
        col,
        0.22 + Math.random() * 0.28 * Math.min(1.6, intensity)
      );
    }
    this.sound.playRainbow();
  }

  spawnTracer(x1, y1, z1, x2, y2, z2) {
    this.emitVfx('tracer', x1, y1, z1, x2, y2, z2);
    const start = new THREE.Vector3(x1, y1, z1);
    const end = new THREE.Vector3(x2, y2, z2);
    const dist = start.distanceTo(end);
    const mesh = new THREE.Mesh(GEO_TRACER, basicMat(0xffe97d));
    mesh.position.copy(start).lerp(end, 0.5);
    mesh.scale.set(1, 1, Math.max(0.2, dist));
    mesh.lookAt(end);
    this.group.add(mesh);
    this.tracers.push({ mesh, life: 0.085, maxLife: 0.085 });
    this.sound.playShot();
  }

  spawnHitPuff(x, y, z, colorHex = 0xfff0d4, count = 4) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.4;
      this.spawnParticle(
        x,
        y,
        z,
        Math.cos(ang) * spd,
        1.6 + Math.random() * 2.2,
        Math.sin(ang) * spd,
        colorHex,
        0.08 + Math.random() * 0.06,
        0.35 + Math.random() * 0.2,
        12,
        false
      );
    }
  }

  spawnStompWave(x, z, radius = 4.0) {
    this.emitVfx('stompWave', x, z, radius);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xf7e7c2,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(GEO_RING, mat);
    mesh.position.set(x, getTerrainHeight(x, z) + 0.14, z);
    mesh.scale.setScalar(0.5);
    this.group.add(mesh);
    this.rings.push({ mesh, life: 0.45, maxLife: 0.45, maxRadius: radius });

    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + Math.random() * 0.2;
      const spd = 3.2 + Math.random() * 2.5;
      this.spawnParticle(
        x + Math.cos(ang) * 0.8,
        getTerrainHeight(x, z) + 0.2,
        z + Math.sin(ang) * 0.8,
        Math.cos(ang) * spd,
        2.2 + Math.random() * 2.2,
        Math.sin(ang) * spd,
        0xd9c293,
        0.18 + Math.random() * 0.12,
        0.55,
        14,
        false
      );
    }
    this.sound.playStomp();
  }

  spawnInfectionBurst(x, y, z, count = 8) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.6 + Math.random() * 1.8;
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.4,
        y + 0.2,
        z + (Math.random() - 0.5) * 0.4,
        Math.cos(ang) * spd,
        1.8 + Math.random() * 2.6,
        Math.sin(ang) * spd,
        i % 2 === 0 ? 0x8dff42 : 0xc5ff6b,
        0.11 + Math.random() * 0.08,
        0.6 + Math.random() * 0.4,
        -2.2,
        false
      );
    }
    this.sound.playInfect();
  }

  spawnDirtPuff(x, z, teamColor = 0x9b6b43, count = 10) {
    const y = getTerrainHeight(x, z) + 0.25;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 2.6;
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.5,
        y,
        z + (Math.random() - 0.5) * 0.5,
        Math.cos(ang) * spd,
        2.5 + Math.random() * 2.6,
        Math.sin(ang) * spd,
        i % 3 === 0 ? teamColor : 0x9b6b43,
        0.13 + Math.random() * 0.09,
        0.55 + Math.random() * 0.25,
        15,
        true
      );
    }
  }

  spawnRingPulse(x, z, colorHex, maxRadius = 2.2) {
    this.emitVfx('ringPulse', x, z, colorHex, maxRadius);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(GEO_RING, mat);
    mesh.position.set(x, getTerrainHeight(x, z) + 0.14, z);
    mesh.scale.setScalar(0.3);
    this.group.add(mesh);
    this.rings.push({ mesh, life: 0.42, maxLife: 0.42, maxRadius });
  }

  spawnVictoryConfetti(x, z, teamColorInt, count = 14) {
    const y = getTerrainHeight(x, z) + 1.2;
    const palette = [teamColorInt, 0xffd24c, 0xffffff, 0x52e07a, 0xff6b9d];
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 3.8;
      this.spawnParticle(
        x + (Math.random() - 0.5) * 1.2,
        y + Math.random() * 0.8,
        z + (Math.random() - 0.5) * 1.2,
        Math.cos(ang) * spd,
        4.2 + Math.random() * 4.5,
        Math.sin(ang) * spd,
        palette[i % palette.length],
        0.13 + Math.random() * 0.09,
        1.15 + Math.random() * 0.55,
        6.5,
        true
      );
    }
  }

  update(dt, opts = {}) {
    // Update arcing projectiles (Tank shells & Cyclops boulders) — skipped during slow-mo Instant Replay!
    if (!opts.skipProjectiles) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.t += dt;
      const u = Math.min(1, pr.t / pr.duration);
      const px = THREE.MathUtils.lerp(pr.sx, pr.tx, u);
      const pz = THREE.MathUtils.lerp(pr.sz, pr.tz, u);
      const baseY = THREE.MathUtils.lerp(pr.sy, pr.ty, u);
      const arc = 4 * u * (1 - u) * pr.arcHeight;
      const prevX = pr.mesh.position.x;
      const prevY = pr.mesh.position.y;
      const prevZ = pr.mesh.position.z;
      pr.mesh.position.set(px, baseY + arc, pz);
      if (pr.alignToVelocity) {
        if (Math.hypot(px - prevX, baseY + arc - prevY, pz - prevZ) > 0.001) {
          pr.mesh.lookAt(px + (px - prevX), baseY + arc + (baseY + arc - prevY), pz + (pz - prevZ));
        }
      } else {
        pr.mesh.rotation.x += dt * 7;
        pr.mesh.rotation.z += dt * 5;
      }

      pr.trailTimer -= dt;
      if (pr.trailTimer <= 0 && pr.kind !== 'arrow' && pr.kind !== 'spear') {
        pr.trailTimer = 0.035;
        const trailCol =
          pr.kind === 'boulder' ? 0xd9ccb4 :
          pr.kind === 'magic' ? (Math.random() > 0.5 ? 0x6bf7ff : 0xc066ff) :
          (Math.random() > 0.4 ? 0xff9a26 : 0x5c5856);
        this.spawnParticle(
          px,
          baseY + arc,
          pz,
          0,
          0.6,
          0,
          trailCol,
          pr.kind === 'boulder' ? 0.12 : 0.17,
          0.32,
          0,
          false
        );
      }

      if (u >= 1) {
        this.group.remove(pr.mesh);
        this.projectiles.splice(i, 1);
        if (pr.onImpact) pr.onImpact(pr.tx, pr.tz);
      }
    }
    }

    // Update cartoon swirling Cat fight dust clouds!
    for (let i = this.swirlClouds.length - 1; i >= 0; i--) {
      const sc = this.swirlClouds[i];
      sc.life -= dt;
      if (sc.life <= 0) {
        this.group.remove(sc.root);
        sc.dustMat1.dispose();
        sc.dustMat2.dispose();
        sc.starMat.dispose();
        this.swirlClouds.splice(i, 1);
        continue;
      }
      const ratio = sc.life / sc.maxLife;
      sc.root.rotation.y += sc.spin * dt;
      sc.root.position.y = getTerrainHeight(sc.x, sc.z) + 0.52 + Math.sin(sc.life * 22) * 0.08;
      const grow = ratio > 0.8 ? (1 - ratio) * 5 * 0.35 + 0.75 : 0.85 + (1 - ratio) * 0.35;
      sc.root.scale.setScalar(grow);
      sc.dustMat1.opacity = Math.min(0.8, ratio * 1.15);
      sc.dustMat2.opacity = Math.min(0.74, ratio * 1.05);
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;

      if (p.bounce) {
        const floor = getTerrainHeight(p.mesh.position.x, p.mesh.position.z) + p.size * 0.6;
        if (p.mesh.position.y < floor) {
          p.mesh.position.y = floor;
          p.vy = Math.abs(p.vy) * 0.38;
          p.vx *= 0.68;
          p.vz *= 0.68;
        }
      }

      const ratio = Math.max(0.01, p.life / p.maxLife);
      p.mesh.scale.setScalar(p.size * ratio);
    }

    // Update tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.group.remove(tr.mesh);
        this.tracers.splice(i, 1);
      } else {
        const s = tr.life / tr.maxLife;
        tr.mesh.scale.x = s;
        tr.mesh.scale.y = s;
      }
    }

    // Update shockwaves
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.group.remove(r.mesh);
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
      } else {
        const t = 1 - r.life / r.maxLife;
        r.mesh.scale.setScalar(0.35 + t * r.maxRadius);
        r.mesh.material.opacity = (1 - t) * 0.82;
      }
    }
  }
}
