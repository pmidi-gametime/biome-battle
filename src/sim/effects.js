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
 * Layered Web Audio Battle SFX Synthesizer (zero external audio files).
 * Uses a master warmth filter + DynamicsCompressor bus, pre-baked white & brown noise
 * buffers, formant filters, inharmonic metallic partials, and subtle pitch randomization
 * so every weapon, creature, and explosion sounds punchy, tactile, and never harsh.
 */
export class SoundSynth {
  constructor() {
    this.ctx = null;
    this.bus = null;
    this.whiteNoise = null;
    this.brownNoise = null;
    this.muted = false;
    this.battleSfxEnabled = false; // Battle SFX silenced for now; setup placement SFX ('paint') stays active
    this.lastPlayed = {};
  }

  _ensureNoiseBuffers() {
    if (!this.ctx || (this.whiteNoise && this.brownNoise)) return;
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * 1.2);

    const wBuf = this.ctx.createBuffer(1, len, sr);
    const wData = wBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      wData[i] = Math.random() * 2 - 1;
    }
    this.whiteNoise = wBuf;

    // Warm pink/brown noise for realistic cannon booms, thunderous explosions, roars & flames
    const bBuf = this.ctx.createBuffer(1, len, sr);
    const bData = bBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.045 * white) / 1.045;
      bData[i] = Math.max(-1, Math.min(1, last * 3.8));
    }
    this.brownNoise = bBuf;
  }

  _setupMasterBus() {
    if (!this.ctx || this.bus) return;
    // Gentle high-shelf warmth tame + broadcast dynamics compressor prevents harsh clipping in huge battles
    const input = this.ctx.createGain();
    input.gain.value = 0.9;

    const warmth = this.ctx.createBiquadFilter();
    warmth.type = 'lowpass';
    warmth.frequency.value = 8800;
    warmth.Q.value = 0.5;

    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 14;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.14;

    const out = this.ctx.createGain();
    out.gain.value = 0.88;

    input.connect(warmth).connect(comp).connect(out).connect(this.ctx.destination);
    this.bus = input;
  }

  _noise(useBrown = false, offsetMax = 0.45) {
    this._ensureNoiseBuffers();
    const buf = useBrown ? this.brownNoise : this.whiteNoise;
    if (!buf) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const startOffset = Math.random() * Math.min(offsetMax, buf.duration * 0.5);
    return { src, startOffset };
  }

  _rand(min, max) {
    return min + Math.random() * (max - min);
  }

  unlock() {
    if (!this.ctx && typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this._setupMasterBus();
      this._ensureNoiseBuffers();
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
    if (!this.battleSfxEnabled && tag !== 'paint') return false;
    if (!this.bus) this._setupMasterBus();
    const now = performance.now();
    if (this.lastPlayed[tag] && now - this.lastPlayed[tag] < minGapMs) return false;
    this.lastPlayed[tag] = now;
    return true;
  }

  // Soft wooden toy-box pop when painting units/terrain in setup
  playPaint(pitchScale = 1) {
    if (!this.canPlay('paint', 45)) return;
    const t = this.ctx.currentTime;
    const pitch = pitchScale * this._rand(0.95, 1.06);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(490 * pitch, t + 0.048);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.1, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.068);
    osc.connect(gain).connect(this.bus);
    osc.start(t);
    osc.stop(t + 0.075);
  }

  // Crisp Modern Soldier AR-15 rifle snap: bandpass noise crack + punchy breech thump!
  playShot() {
    if (!this.canPlay('shot', 52)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.9, 1.12);

    // 1) Supersonic muzzle crack (filtered white noise)
    const n = this._noise(false);
    if (n) {
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2100 * p, t);
      hp.frequency.exponentialRampToValueAtTime(900 * p, t + 0.055);
      hp.Q.value = 0.85;

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, t);
      ng.gain.linearRampToValueAtTime(0.17, t + 0.002);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.068);

      n.src.connect(hp).connect(ng).connect(this.bus);
      n.src.start(t, n.startOffset, 0.075);
    }

    // 2) Short punchy chamber kick
    const body = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(240 * p, t);
    body.frequency.exponentialRampToValueAtTime(62, t + 0.042);
    bg.gain.setValueAtTime(0.14, t);
    bg.gain.exponentialRampToValueAtTime(0.001, t + 0.048);
    body.connect(bg).connect(this.bus);
    body.start(t);
    body.stop(t + 0.052);
  }

  // Heavy Tank main-gun muzzle blast (distinct deep cannon thump + blast crack)
  playCannon() {
    if (!this.canPlay('cannon', 150)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.92, 1.08);

    // 1) Deep breech sub-punch
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145 * p, t);
    sub.frequency.exponentialRampToValueAtTime(36, t + 0.2);
    sg.gain.setValueAtTime(0.32, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    sub.connect(sg).connect(this.bus);
    sub.start(t);
    sub.stop(t + 0.25);

    // 2) Resonant gunpowder blast roar
    const n = this._noise(true);
    if (n) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1150 * p, t);
      lp.frequency.exponentialRampToValueAtTime(180, t + 0.24);
      lp.Q.value = 1.6;

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, t);
      ng.gain.linearRampToValueAtTime(0.28, t + 0.004);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
      n.src.connect(lp).connect(ng).connect(this.bus);
      n.src.start(t, n.startOffset, 0.29);
    }

    // 3) Sharp muzzle pressure snap
    const snap = this._noise(false);
    if (snap) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600, t);
      bp.Q.value = 0.9;
      const snG = this.ctx.createGain();
      snG.gain.setValueAtTime(0.14, t);
      snG.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      snap.src.connect(bp).connect(snG).connect(this.bus);
      snap.src.start(t, snap.startOffset, 0.05);
    }
  }

  // Roaring pressurized WWII Flamethrower stream + fiery ember crackle
  playFlame() {
    if (!this.canPlay('flame', 180)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.9, 1.12);

    // 1) Pressurized rushing fire roar (brown noise through sweeping bandpass)
    const roar = this._noise(true);
    if (roar) {
      const band = this.ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = 1.1;
      band.frequency.setValueAtTime(320 * p, t);
      band.frequency.linearRampToValueAtTime(640 * p, t + 0.09);
      band.frequency.exponentialRampToValueAtTime(220, t + 0.34);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.24, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      roar.src.connect(band).connect(g).connect(this.bus);
      roar.src.start(t, roar.startOffset, 0.38);
    }

    // 2) Hot sizzling hiss layer
    const hiss = this._noise(false);
    if (hiss) {
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2600 * p, t);
      hp.Q.value = 1.4;
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(0.001, t);
      hg.gain.linearRampToValueAtTime(0.055, t + 0.05);
      hg.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      hiss.src.connect(hp).connect(hg).connect(this.bus);
      hiss.src.start(t, hiss.startOffset, 0.3);
    }
  }

  // Multi-layered cinematic explosion (sub-drop + roaring blast wave + flying debris crackle)
  playExplosion(big = false) {
    if (!this.canPlay(big ? 'bigboom' : 'boom', big ? 220 : 140)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.88, 1.1);
    const dur = big ? 0.72 : 0.44;
    const amp = big ? 1.25 : 0.95;

    // 1) Chest-thumping sub-bass shockwave
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime((big ? 105 : 122) * p, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + dur * 0.85);
    sg.gain.setValueAtTime(0.32 * amp, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.9);
    sub.connect(sg).connect(this.bus);
    sub.start(t);
    sub.stop(t + dur);

    // 2) Rolling low-passed brown-noise blast rumble
    const boom = this._noise(true);
    if (boom) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime((big ? 980 : 820) * p, t);
      lp.frequency.exponentialRampToValueAtTime(110, t + dur);
      lp.Q.value = 1.2;

      const bg = this.ctx.createGain();
      bg.gain.setValueAtTime(0.001, t);
      bg.gain.linearRampToValueAtTime(0.34 * amp, t + 0.008);
      bg.gain.exponentialRampToValueAtTime(0.001, t + dur);
      boom.src.connect(lp).connect(bg).connect(this.bus);
      boom.src.start(t, boom.startOffset, dur + 0.04);
    }

    // 3) Crisp shrapnel/detonation transient crack
    const crack = this._noise(false);
    if (crack) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1850 * p, t);
      bp.frequency.exponentialRampToValueAtTime(520, t + 0.14);
      bp.Q.value = 0.7;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.18 * amp, t);
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      crack.src.connect(bp).connect(cg).connect(this.bus);
      crack.src.start(t, crack.startOffset, 0.18);
    }
  }

  // Shimmering Mage Arcane Blast (sub-boom + sparkling crystalline harmonic scatter)
  playArcaneBlast() {
    if (!this.canPlay('arcane_boom', 140)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.92, 1.08);

    // 1) Deep magical concussive thump
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(160 * p, t);
    sub.frequency.exponentialRampToValueAtTime(34, t + 0.34);
    sg.gain.setValueAtTime(0.24, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    sub.connect(sg).connect(this.bus);
    sub.start(t);
    sub.stop(t + 0.38);

    // 2) Airy shimmer burst
    const n = this._noise(false);
    if (n) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3200 * p, t);
      bp.frequency.exponentialRampToValueAtTime(750, t + 0.32);
      bp.Q.value = 1.6;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.14, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      n.src.connect(bp).connect(ng).connect(this.bus);
      n.src.start(t, n.startOffset, 0.36);
    }

    // 3) Sparkling chord chimes
    const freqs = [660, 990, 1320];
    for (let i = 0; i < freqs.length; i++) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freqs[i] * p, t + i * 0.015);
      o.frequency.exponentialRampToValueAtTime(freqs[i] * p * 0.88, t + 0.28);
      g.gain.setValueAtTime(0.045, t + i * 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g).connect(this.bus);
      o.start(t + i * 0.015);
      o.stop(t + 0.32);
    }
  }

  // Earth-shaking stomp (T-Rex, Cyclops, Ape, Elephant, Boulders)
  playStomp() {
    if (!this.canPlay('stomp', 190)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.9, 1.1);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118 * p, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.26);
    gain.gain.setValueAtTime(0.32, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.29);
    osc.connect(gain).connect(this.bus);
    osc.start(t);
    osc.stop(t + 0.31);

    // Dry gravel/earth impact crunch
    const n = this._noise(true);
    if (n) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(420 * p, t);
      lp.frequency.exponentialRampToValueAtTime(95, t + 0.18);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.22, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      n.src.connect(lp).connect(ng).connect(this.bus);
      n.src.start(t, n.startOffset, 0.22);
    }
  }

  // Visceral melee combat impact (swords, claws, bites, clubs, spear thrusts!)
  playMeleeHit(heavy = false) {
    if (!this.canPlay(heavy ? 'melee_heavy' : 'melee', heavy ? 95 : 70)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.86, 1.16);

    // 1) Meaty low thud
    const body = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime((heavy ? 155 : 210) * p, t);
    body.frequency.exponentialRampToValueAtTime(heavy ? 44 : 72, t + (heavy ? 0.11 : 0.065));
    bg.gain.setValueAtTime(heavy ? 0.18 : 0.095, t);
    bg.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.12 : 0.072));
    body.connect(bg).connect(this.bus);
    body.start(t);
    body.stop(t + (heavy ? 0.13 : 0.078));

    // 2) Crisp impact slap/slash texture
    const n = this._noise(false);
    if (n) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime((heavy ? 950 : 1650) * p, t);
      bp.Q.value = 1.1;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(heavy ? 0.11 : 0.065, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.08 : 0.045));
      n.src.connect(bp).connect(ng).connect(this.bus);
      n.src.start(t, n.startOffset, 0.09);
    }
  }

  // Deep beast growl/roar (T-Rex chomp, Ape smash, Cyclops club cleave)
  playRoar() {
    if (!this.canPlay('roar', 360)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.88, 1.12);

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125 * p, t);
    osc.frequency.exponentialRampToValueAtTime(72 * p, t + 0.34);

    // Subtle vocal cord growl modulation
    const lfo = this.ctx.createOscillator();
    const lfoG = this.ctx.createGain();
    lfo.frequency.value = 28;
    lfoG.gain.value = 14;
    lfo.connect(lfoG).connect(osc.frequency);

    const formant = this.ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(340 * p, t);
    formant.frequency.linearRampToValueAtTime(520 * p, t + 0.1);
    formant.frequency.exponentialRampToValueAtTime(210 * p, t + 0.34);
    formant.Q.value = 2.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.15, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);

    osc.connect(formant).connect(gain).connect(this.bus);
    lfo.start(t);
    osc.start(t);
    lfo.stop(t + 0.37);
    osc.stop(t + 0.37);
  }

  // Sparkling magical harp shimmer when Unicorn bleeds rainbow blood
  playRainbow() {
    if (!this.canPlay('rainbow', 140)) return;
    const t = this.ctx.currentTime;
    const base = [587.33, 739.99, 880, 1174.66][Math.floor(Math.random() * 4)];
    const notes = [base, base * 1.25, base * 1.5];
    for (let i = 0; i < notes.length; i++) {
      const start = t + i * 0.032;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.048, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.17);
      osc.connect(gain).connect(this.bus);
      osc.start(start);
      osc.stop(start + 0.18);
    }
  }

  // Eerie wet zombie infection squelch + low hollow moan
  playInfect() {
    if (!this.canPlay('infect', 190)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.88, 1.12);

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140 * p, t);
    osc.frequency.exponentialRampToValueAtTime(92 * p, t + 0.24);

    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(280 * p, t);
    filt.frequency.exponentialRampToValueAtTime(760 * p, t + 0.12);
    filt.frequency.exponentialRampToValueAtTime(240 * p, t + 0.24);
    filt.Q.value = 4.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.085, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);

    osc.connect(filt).connect(gain).connect(this.bus);
    osc.start(t);
    osc.stop(t + 0.27);
  }

  // Warm earthy pop + rustle when Ants/Rats hatch or ambush-erupt
  playHatch() {
    if (!this.canPlay('hatch', 170)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.9, 1.12);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220 * p, t);
    osc.frequency.exponentialRampToValueAtTime(480 * p, t + 0.075);
    gain.gain.setValueAtTime(0.075, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    osc.connect(gain).connect(this.bus);
    osc.start(t);
    osc.stop(t + 0.1);

    const dirt = this._noise(true);
    if (dirt) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 650 * p;
      bp.Q.value = 1.2;
      const dg = this.ctx.createGain();
      dg.gain.setValueAtTime(0.06, t);
      dg.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      dirt.src.connect(bp).connect(dg).connect(this.bus);
      dirt.src.start(t, dirt.startOffset, 0.1);
    }
  }

  // Authentic steel-on-steel shield block & Tank armor ricochet clang (inharmonic metallic partials!)
  playClink() {
    if (!this.canPlay('clink', 95)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.9, 1.15);
    const ratios = [1.0, 1.58, 2.46];
    const base = 1120 * p;

    for (let i = 0; i < ratios.length; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(base * ratios[i], t);
      osc.frequency.exponentialRampToValueAtTime(base * ratios[i] * 0.96, t + 0.13);
      const amp = i === 0 ? 0.055 : i === 1 ? 0.036 : 0.022;
      gain.gain.setValueAtTime(amp, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (0.14 - i * 0.025));
      osc.connect(gain).connect(this.bus);
      osc.start(t);
      osc.stop(t + 0.15);
    }
  }

  // Crisp Elf Archer bowstring twang + whistling arrow release
  playBow() {
    if (!this.canPlay('bow', 80)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.92, 1.1);

    // 1) Taut bowstring pluck
    const str = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    str.type = 'triangle';
    str.frequency.setValueAtTime(290 * p, t);
    str.frequency.exponentialRampToValueAtTime(165 * p, t + 0.065);
    sg.gain.setValueAtTime(0.075, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    str.connect(sg).connect(this.bus);
    str.start(t);
    str.stop(t + 0.08);

    // 2) Crisp arrow-fletching air zip
    const air = this._noise(false);
    if (air) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400 * p, t);
      bp.frequency.exponentialRampToValueAtTime(4200 * p, t + 0.065);
      bp.Q.value = 2.6;
      const ag = this.ctx.createGain();
      ag.gain.setValueAtTime(0.001, t);
      ag.gain.linearRampToValueAtTime(0.075, t + 0.012);
      ag.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      air.src.connect(bp).connect(ag).connect(this.bus);
      air.src.start(t, air.startOffset, 0.095);
    }
  }

  // Heavy wooden Roman Spearman javelin whoosh
  playSpear() {
    if (!this.canPlay('spear', 85)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.9, 1.1);

    const air = this._noise(true);
    if (air) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520 * p, t);
      bp.frequency.exponentialRampToValueAtTime(1350 * p, t + 0.075);
      bp.frequency.exponentialRampToValueAtTime(420 * p, t + 0.14);
      bp.Q.value = 1.9;
      const ag = this.ctx.createGain();
      ag.gain.setValueAtTime(0.001, t);
      ag.gain.linearRampToValueAtTime(0.14, t + 0.025);
      ag.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      air.src.connect(bp).connect(ag).connect(this.bus);
      air.src.start(t, air.startOffset, 0.16);
    }
  }

  // Sci-fi AI Murderbot FM plasma bolt + ionized air snap
  playPlasma() {
    if (!this.canPlay('plasma', 75)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.92, 1.08);

    const carrier = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modG = this.ctx.createGain();
    carrier.type = 'sawtooth';
    mod.type = 'sine';

    carrier.frequency.setValueAtTime(1280 * p, t);
    carrier.frequency.exponentialRampToValueAtTime(175 * p, t + 0.11);
    mod.frequency.setValueAtTime(340 * p, t);
    modG.gain.setValueAtTime(220, t);
    modG.gain.exponentialRampToValueAtTime(15, t + 0.11);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(650, t + 0.11);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.1, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);

    mod.connect(modG).connect(carrier.frequency);
    carrier.connect(lp).connect(gain).connect(this.bus);
    mod.start(t);
    carrier.start(t);
    mod.stop(t + 0.13);
    carrier.stop(t + 0.13);
  }

  // AI Murderbot Jetpack thruster ignition burst
  playJetpack() {
    if (!this.canPlay('jetpack', 260)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.94, 1.06);

    const thrust = this._noise(true);
    if (thrust) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(350 * p, t);
      bp.frequency.exponentialRampToValueAtTime(1250 * p, t + 0.18);
      bp.frequency.exponentialRampToValueAtTime(680 * p, t + 0.36);
      bp.Q.value = 1.1;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      thrust.src.connect(bp).connect(g).connect(this.bus);
      thrust.src.start(t, thrust.startOffset, 0.4);
    }

    const whine = this.ctx.createOscillator();
    const wg = this.ctx.createGain();
    whine.type = 'sine';
    whine.frequency.setValueAtTime(320 * p, t);
    whine.frequency.exponentialRampToValueAtTime(920 * p, t + 0.24);
    wg.gain.setValueAtTime(0.001, t);
    wg.gain.linearRampToValueAtTime(0.045, t + 0.04);
    wg.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    whine.connect(wg).connect(this.bus);
    whine.start(t);
    whine.stop(t + 0.28);
  }

  // Shimmering Mage spell-cast fifth chord + arcane sweep
  playMagicCast() {
    if (!this.canPlay('magic', 135)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.94, 1.08);
    const notes = [440 * p, 659.25 * p];

    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t);
      osc.frequency.exponentialRampToValueAtTime(notes[i] * 1.48, t + 0.16);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(i === 0 ? 0.065 : 0.045, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
      osc.connect(gain).connect(this.bus);
      osc.start(t);
      osc.stop(t + 0.2);
    }
  }

  // Brassy war-Elephant stampede trumpet (dual detuned brass oscillators + vocal formant + vibrato!)
  playTrumpet() {
    if (!this.canPlay('trumpet', 360)) return;
    const t = this.ctx.currentTime;
    const p = this._rand(0.94, 1.06);

    const formant = this.ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(680 * p, t);
    formant.frequency.linearRampToValueAtTime(1450 * p, t + 0.14);
    formant.frequency.exponentialRampToValueAtTime(840 * p, t + 0.44);
    formant.Q.value = 2.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.16, t + 0.055);
    gain.gain.setValueAtTime(0.14, t + 0.24);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);

    const vib = this.ctx.createOscillator();
    const vibG = this.ctx.createGain();
    vib.frequency.value = 18;
    vibG.gain.value = 11;

    for (const detune of [-7, 7]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.detune.value = detune;
      osc.frequency.setValueAtTime(290 * p, t);
      osc.frequency.exponentialRampToValueAtTime(640 * p, t + 0.13);
      osc.frequency.linearRampToValueAtTime(580 * p, t + 0.28);
      osc.frequency.exponentialRampToValueAtTime(390 * p, t + 0.46);
      vib.connect(vibG).connect(osc.frequency);
      osc.connect(formant);
      osc.start(t);
      osc.stop(t + 0.49);
    }

    formant.connect(gain).connect(this.bus);
    vib.start(t);
    vib.stop(t + 0.49);
  }

  // Warm harmonized victory fanfare (C5 - E5 - G5 - C6 with soft brass/chime body)
  playVictoryFanfare() {
    if (!this.battleSfxEnabled || this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (!this.bus) this._setupMasterBus();
    const t = this.ctx.currentTime;
    const melody = [523.25, 659.25, 783.99, 1046.5];
    melody.forEach((freq, idx) => {
      const start = t + idx * 0.095;
      const dur = idx === melody.length - 1 ? 0.52 : 0.18;
      for (const mult of [1, 0.5]) {
        const osc = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = mult === 1 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq * mult, start);
        lp.type = 'lowpass';
        lp.frequency.value = 2800;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(mult === 1 ? 0.11 : 0.07, start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
        osc.connect(lp).connect(gain).connect(this.bus);
        osc.start(start);
        osc.stop(start + dur + 0.03);
      }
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
    this.nextProjId = 1;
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
      id: this.nextProjId++,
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
    this.sound.playArcaneBlast();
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
    this.sound.playExplosion(true);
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
