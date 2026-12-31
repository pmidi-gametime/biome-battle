/**
 * Background Music Manager for BIOME BATTLES.
 * - Loops "Unicorn Heads - Modern Situations_trim" during title page & battle setup ('menu').
 * - Crossfades into "Audionautix - Bustin Loose" when battle begins ('battle').
 * - Keeps volume comfortable low-mid so battle SFX punch through clearly.
 * - Gracefully handles browser autoplay rules by unlocking on first user interaction.
 */
export class MusicManager {
  constructor() {
    this.tracks = {
      menu: {
        audio: this._createAudio('./assets/audio/menu_modern_situations.mp3'),
        targetVolume: 0.15,
      },
      battle: {
        audio: this._createAudio('./assets/audio/battle_bustin_loose.mp3'),
        targetVolume: 0.062,
      },
    };

    this.enabled = true;
    this.currentMode = 'menu'; // 'menu' | 'battle'
    this.unlocked = false;
    this._fadeRaf = null;
    this._lastTick = 0;

    // Bind one-shot global gesture unlock so menu music starts as soon as user interacts
    const onGesture = () => {
      this.unlock();
      if (this.unlocked) {
        window.removeEventListener('pointerdown', onGesture, true);
        window.removeEventListener('keydown', onGesture, true);
      }
    };
    window.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('keydown', onGesture, true);
  }

  _createAudio(src) {
    const a = new Audio(src);
    a.loop = true;
    a.preload = 'auto';
    a.volume = 0;
    return a;
  }

  unlock() {
    if (!this.enabled) {
      this.unlocked = true;
      return;
    }
    const active = this.tracks[this.currentMode]?.audio;
    if (!active) return;
    const p = active.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        this.unlocked = true;
        this._startFadeLoop();
      }).catch(() => {
        // Still awaiting explicit user gesture
      });
    } else {
      this.unlocked = true;
      this._startFadeLoop();
    }
  }

  setMode(mode) {
    const next = mode === 'battle' ? 'battle' : 'menu';
    const changed = next !== this.currentMode;
    this.currentMode = next;

    if (!this.enabled) return;

    const active = this.tracks[this.currentMode]?.audio;
    if (!active) return;

    // Restart battle anthem from top when a fresh battle starts (only when transitioning into battle)
    if (changed && next === 'battle') {
      try {
        active.currentTime = 0;
      } catch {}
    }

    const p = active.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        this.unlocked = true;
        this._startFadeLoop();
      }).catch(() => {});
    } else {
      this.unlocked = true;
      this._startFadeLoop();
    }
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this._stopFadeLoop();
      for (const key of Object.keys(this.tracks)) {
        const a = this.tracks[key].audio;
        a.volume = 0;
        a.pause();
      }
      return;
    }
    this.unlock();
  }

  toggle() {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  _startFadeLoop() {
    if (this._fadeRaf) return;
    this._lastTick = performance.now();
    const step = (now) => {
      const dt = Math.min(0.1, (now - this._lastTick) / 1000);
      this._lastTick = now;

      let stillFading = false;
      for (const key of Object.keys(this.tracks)) {
        const entry = this.tracks[key];
        const desired = this.enabled && key === this.currentMode ? entry.targetVolume : 0;
        const cur = entry.audio.volume;
        const rate = desired > cur ? 0.55 : 0.9; // gentle fade-in, crisp crossfade-out
        const diff = desired - cur;

        if (Math.abs(diff) <= 0.008) {
          entry.audio.volume = desired;
          if (desired === 0 && !entry.audio.paused) {
            entry.audio.pause();
          }
        } else {
          entry.audio.volume = Math.max(0, Math.min(1, cur + Math.sign(diff) * Math.min(Math.abs(diff), rate * dt)));
          stillFading = true;
        }
      }

      if (stillFading) {
        this._fadeRaf = requestAnimationFrame(step);
      } else {
        this._fadeRaf = null;
      }
    };
    this._fadeRaf = requestAnimationFrame(step);
  }

  _stopFadeLoop() {
    if (this._fadeRaf) {
      cancelAnimationFrame(this._fadeRaf);
      this._fadeRaf = null;
    }
  }
}
