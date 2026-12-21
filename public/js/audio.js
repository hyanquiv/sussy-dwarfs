/**
 * Lightweight Web Audio API sound synthesizer (SFX + mechanical clock tick-tock)
 * and optional looping BGM player (/audio/bgm.mp3) with independent mute & volume controls.
 * Fails completely silently if /audio/bgm.mp3 does not exist.
 */

const LEGACY_STORAGE_KEY = 'sussy_dwarfs_sound_muted';
const SFX_STORAGE_KEY = 'sussy_dwarfs_sfx_muted';
const BGM_STORAGE_KEY = 'sussy_dwarfs_bgm_muted';
const SFX_VOLUME_STORAGE_KEY = 'sussy_dwarfs_sfx_volume';
const BGM_VOLUME_STORAGE_KEY = 'sussy_dwarfs_bgm_volume';
const DEFAULT_BGM_VOLUME = 0.01;
const DEFAULT_SFX_VOLUME = 1.0;
const BGM_URL = '/audio/bgm.mp3';
const BGM_STATUS_URL = '/api/audio/bgm-status';

function clampVolume(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

function readStoredBool(key, fallbackKey = null) {
  try {
    const val = localStorage.getItem(key);
    if (val !== null) return val === 'true';
    if (fallbackKey) {
      const legacy = localStorage.getItem(fallbackKey);
      if (legacy !== null) return legacy === 'true';
    }
  } catch {}
  return false;
}

function writeStoredBool(key, value) {
  try {
    localStorage.setItem(key, String(Boolean(value)));
  } catch {}
}

function readStoredVolume(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1) {
        return parsed;
      }
    }
  } catch {}
  return fallback;
}

function writeStoredVolume(key, value) {
  try {
    localStorage.setItem(key, String(clampVolume(value, 1)));
  } catch {}
}

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.sfxMasterGain = null;
    this._tickNoiseBuffer = null;

    // Independent mute & volume state: SFX (includes mechanical turn clock) and BGM
    this.sfxMuted = readStoredBool(SFX_STORAGE_KEY, LEGACY_STORAGE_KEY);
    this.bgmMuted = readStoredBool(BGM_STORAGE_KEY);
    this.sfxVolume = readStoredVolume(SFX_VOLUME_STORAGE_KEY, DEFAULT_SFX_VOLUME);
    this.bgmVolume = readStoredVolume(BGM_VOLUME_STORAGE_KEY, DEFAULT_BGM_VOLUME);

    // BGM state
    this.bgmAudio = null;
    this.bgmAvailable = null; // null = unchecked, true = present, false = missing
    this._bgmChecking = false;
    this._bgmUnlocked = false;
    this._userInteracted = false;
    this._listeners = new Set();

    this._bindFirstInteractionUnlock();
    this._checkBgmAvailability();
  }

  /** Backward-compatible getter for SFX mute status */
  get muted() {
    return this.sfxMuted;
  }

  get effectiveBgmVolume() {
    return this.bgmMuted ? 0 : this.bgmVolume;
  }

  get effectiveSfxVolume() {
    return this.sfxMuted ? 0 : this.sfxVolume;
  }

  onChange(fn) {
    if (typeof fn === 'function') this._listeners.add(fn);
  }

  _notify() {
    for (const fn of this._listeners) {
      try {
        fn(this);
      } catch {}
    }
  }

  _bindFirstInteractionUnlock() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const handleInteraction = () => {
      this._userInteracted = true;
      if (this.ctx && this.ctx.state === 'suspended' && !this.sfxMuted) {
        this.ctx.resume().catch(() => {});
      }
      this._syncBgmPlayback();
      // Keep listener alive until BGM availability is resolved & unlocked (or unavailable)
      if (this.bgmAvailable === false || this._bgmUnlocked) {
        window.removeEventListener('pointerdown', handleInteraction, true);
        window.removeEventListener('click', handleInteraction, true);
        window.removeEventListener('keydown', handleInteraction, true);
      }
    };

    window.addEventListener('pointerdown', handleInteraction, true);
    window.addEventListener('click', handleInteraction, true);
    window.addEventListener('keydown', handleInteraction, true);
  }

  async _checkBgmAvailability() {
    if (typeof fetch === 'undefined' || this._bgmChecking) return false;
    this._bgmChecking = true;
    try {
      const res = await fetch(BGM_STATUS_URL, { cache: 'no-store' });
      if (!res.ok) {
        this.bgmAvailable = false;
        return false;
      }
      const data = await res.json();
      if (data && data.available) {
        this.bgmAvailable = true;
        this._initBgmElement(data.url || BGM_URL);
        this._syncBgmPlayback();
        this._notify();
        return true;
      }
      this.bgmAvailable = false;
      this._notify();
      return false;
    } catch {
      this.bgmAvailable = false;
      return false;
    } finally {
      this._bgmChecking = false;
    }
  }

  _initBgmElement(url) {
    if (this.bgmAudio || typeof Audio === 'undefined') return;
    try {
      const audio = new Audio(url);
      audio.loop = true;
      audio.volume = this.bgmVolume;
      audio.preload = 'auto';
      audio.addEventListener('error', () => {
        // Fail silently if file cannot be decoded or becomes unavailable
        this.bgmAvailable = false;
        try {
          audio.pause();
        } catch {}
        this.bgmAudio = null;
        this._notify();
      });
      this.bgmAudio = audio;
    } catch {
      this.bgmAvailable = false;
      this.bgmAudio = null;
    }
  }

  _syncBgmPlayback() {
    if (!this.bgmAudio || !this.bgmAvailable) return;
    if (this.bgmMuted) {
      try {
        if (!this.bgmAudio.paused) this.bgmAudio.pause();
      } catch {}
      return;
    }
    if (!this._userInteracted) return;
    try {
      this.bgmAudio.volume = this.bgmVolume;
      if (this.bgmAudio.paused) {
        const playPromise = this.bgmAudio.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              this._bgmUnlocked = true;
            })
            .catch(() => {
              // Browser blocked autoplay; will retry cleanly on next user click
            });
        } else {
          this._bgmUnlocked = true;
        }
      }
    } catch {}
  }

  _syncSfxGain() {
    if (!this.ctx || !this.sfxMasterGain) return;
    const target = this.effectiveSfxVolume;
    try {
      const now = this.ctx.currentTime;
      this.sfxMasterGain.gain.cancelScheduledValues(now);
      if (this.ctx.state === 'running') {
        this.sfxMasterGain.gain.setTargetAtTime(target, now, 0.005);
      } else {
        this.sfxMasterGain.gain.setValueAtTime(target, now);
      }
    } catch {
      this.sfxMasterGain.gain.value = target;
    }
  }

  toggleSfxMute() {
    this._userInteracted = true;
    this.sfxMuted = !this.sfxMuted;
    if (!this.sfxMuted && this.sfxVolume <= 0) {
      this.sfxVolume = DEFAULT_SFX_VOLUME;
      writeStoredVolume(SFX_VOLUME_STORAGE_KEY, this.sfxVolume);
    }
    writeStoredBool(SFX_STORAGE_KEY, this.sfxMuted);
    writeStoredBool(LEGACY_STORAGE_KEY, this.sfxMuted);
    this._syncSfxGain();
    if (!this.sfxMuted) this.click();
    this._notify();
    return this.sfxMuted;
  }

  toggleMute() {
    return this.toggleSfxMute();
  }

  setSfxVolume(volume) {
    this._userInteracted = true;
    const clamped = clampVolume(volume, this.sfxVolume);
    if (clamped <= 0) {
      this.sfxMuted = true;
      // Avoid restoring to an almost-inaudible sliver if dragged down to 0
      if (this.sfxVolume < 0.05) {
        this.sfxVolume = DEFAULT_SFX_VOLUME;
        writeStoredVolume(SFX_VOLUME_STORAGE_KEY, this.sfxVolume);
      }
    } else {
      this.sfxVolume = clamped;
      this.sfxMuted = false;
      writeStoredVolume(SFX_VOLUME_STORAGE_KEY, this.sfxVolume);
    }
    writeStoredBool(SFX_STORAGE_KEY, this.sfxMuted);
    writeStoredBool(LEGACY_STORAGE_KEY, this.sfxMuted);
    this._syncSfxGain();
    this._notify();
    return this.effectiveSfxVolume;
  }

  toggleBgmMute() {
    this._userInteracted = true;
    this.bgmMuted = !this.bgmMuted;
    if (!this.bgmMuted && this.bgmVolume <= 0) {
      this.bgmVolume = DEFAULT_BGM_VOLUME;
      writeStoredVolume(BGM_VOLUME_STORAGE_KEY, this.bgmVolume);
    }
    writeStoredBool(BGM_STORAGE_KEY, this.bgmMuted);

    if (!this.bgmMuted) {
      if (this.bgmAvailable === true) {
        this._syncBgmPlayback();
      } else {
        // Re-check silently in case the user added public/audio/bgm.mp3 without reloading
        this._checkBgmAvailability();
      }
    } else {
      this._syncBgmPlayback();
    }

    if (!this.sfxMuted) this.click();
    this._notify();
    return this.bgmMuted;
  }

  setBgmVolume(volume) {
    this._userInteracted = true;
    const wasMuted = this.bgmMuted;
    const clamped = clampVolume(volume, this.bgmVolume);
    if (clamped <= 0) {
      this.bgmMuted = true;
      if (this.bgmVolume <= 0) {
        this.bgmVolume = DEFAULT_BGM_VOLUME;
        writeStoredVolume(BGM_VOLUME_STORAGE_KEY, this.bgmVolume);
      }
    } else {
      this.bgmVolume = clamped;
      this.bgmMuted = false;
      writeStoredVolume(BGM_VOLUME_STORAGE_KEY, this.bgmVolume);
    }
    writeStoredBool(BGM_STORAGE_KEY, this.bgmMuted);

    if (!this.bgmMuted) {
      if (this.bgmAvailable === true) {
        this._syncBgmPlayback();
      } else if (wasMuted || this.bgmAvailable === null) {
        this._checkBgmAvailability();
      }
    } else {
      this._syncBgmPlayback();
    }

    this._notify();
    return this.effectiveBgmVolume;
  }

  _ensureCtx() {
    if (this.sfxMuted || this.sfxVolume <= 0) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.sfxMasterGain = this.ctx.createGain();
      this.sfxMasterGain.gain.value = this.effectiveSfxVolume;
      this.sfxMasterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _getTickNoiseBuffer(ctx) {
    if (this._tickNoiseBuffer && this._tickNoiseBuffer.sampleRate === ctx.sampleRate) {
      return this._tickNoiseBuffer;
    }
    const len = Math.max(1, Math.floor(ctx.sampleRate * 0.025));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      // Sharp exponential decay envelope baked into noise burst for mechanical crispness
      const env = Math.exp(-i / (len * 0.22));
      data[i] = (Math.random() * 2 - 1) * env;
    }
    this._tickNoiseBuffer = buffer;
    return buffer;
  }

  _tone(freq, { type = 'sine', start = 0, duration = 0.14, gain = 0.12, endFreq = null } = {}) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(this.sfxMasterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  _noise({ duration = 0.25, gain = 0.12, filterFreq = 450, start = 0 } = {}) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + start;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.frequency.exponentialRampToValueAtTime(100, now + duration);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxMasterGain);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  /**
   * Clean mechanical clock tick-tock synthesized purely with Web Audio API.
   * Should ONLY be invoked for the player whose turn is currently active.
   */
  clockTick({ isTock = false, urgent = false } = {}) {
    if (this.sfxMuted) return;
    const ctx = this._ensureCtx();
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;

    // 1. Escapement click transient (bandpass filtered impulse)
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = this._getTickNoiseBuffer(ctx);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(
      urgent ? (isTock ? 2950 : 3850) : isTock ? 2150 : 2850,
      now
    );
    bp.Q.setValueAtTime(urgent ? 4.4 : 3.4, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(urgent ? 0.11 : 0.055, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);

    noiseSrc.connect(bp);
    bp.connect(noiseGain);
    noiseGain.connect(this.sfxMasterGain);
    noiseSrc.start(now);
    noiseSrc.stop(now + 0.028);

    // 2. Crisp mechanical wood/metal body ping
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = urgent ? 'triangle' : 'sine';
    const baseFreq = urgent ? (isTock ? 1560 : 2080) : isTock ? 1120 : 1460;
    const pingDur = urgent ? 0.036 : 0.026;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + pingDur);

    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(urgent ? 0.075 : 0.036, now + 0.002);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + pingDur);

    osc.connect(oscGain);
    oscGain.connect(this.sfxMasterGain);
    osc.start(now);
    osc.stop(now + pingDur + 0.01);

    // 3. Subtle metallic high chime accent during final 10 seconds
    if (urgent) {
      const hiOsc = ctx.createOscillator();
      const hiGain = ctx.createGain();
      hiOsc.type = 'sine';
      hiOsc.frequency.setValueAtTime(baseFreq * 1.5, now);
      hiGain.gain.setValueAtTime(0.0001, now);
      hiGain.gain.linearRampToValueAtTime(0.024, now + 0.002);
      hiGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
      hiOsc.connect(hiGain);
      hiGain.connect(this.sfxMasterGain);
      hiOsc.start(now);
      hiOsc.stop(now + 0.034);
    }
  }

  turnTimeout() {
    this._tone(420, { type: 'triangle', start: 0, duration: 0.14, gain: 0.09, endFreq: 310 });
    this._tone(290, { type: 'triangle', start: 0.11, duration: 0.22, gain: 0.09, endFreq: 195 });
  }

  click() {
    this._tone(520, { type: 'triangle', duration: 0.055, gain: 0.06, endFreq: 380 });
  }

  rotate() {
    this._tone(320, { type: 'sine', duration: 0.09, gain: 0.07, endFreq: 560 });
  }

  placePath() {
    this._tone(160, { type: 'triangle', duration: 0.14, gain: 0.16, endFreq: 75 });
    this._noise({ duration: 0.09, gain: 0.08, filterFreq: 700 });
    this._tone(440, { type: 'sine', start: 0.04, duration: 0.12, gain: 0.05 });
  }

  sabotage() {
    this._noise({ duration: 0.22, gain: 0.16, filterFreq: 2200 });
    this._tone(300, { type: 'sawtooth', duration: 0.22, gain: 0.09, endFreq: 95 });
    this._tone(220, { type: 'square', start: 0.06, duration: 0.18, gain: 0.06, endFreq: 70 });
  }

  repair() {
    this._tone(523.25, { type: 'triangle', start: 0, duration: 0.15, gain: 0.11 });
    this._tone(659.25, { type: 'triangle', start: 0.09, duration: 0.16, gain: 0.11 });
    this._tone(783.99, { type: 'sine', start: 0.18, duration: 0.28, gain: 0.12 });
  }

  rockfall() {
    this._noise({ duration: 0.52, gain: 0.22, filterFreq: 380 });
    this._tone(110, { type: 'sawtooth', duration: 0.42, gain: 0.14, endFreq: 38 });
    this._noise({ start: 0.14, duration: 0.28, gain: 0.12, filterFreq: 900 });
  }

  map() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._tone(n, { type: 'sine', start: i * 0.065, duration: 0.26, gain: 0.08 });
    });
  }

  discard() {
    this._noise({ duration: 0.13, gain: 0.08, filterFreq: 1400 });
    this._tone(280, { type: 'sine', duration: 0.11, gain: 0.05, endFreq: 190 });
  }

  revealStone() {
    this._tone(190, { type: 'triangle', duration: 0.26, gain: 0.14, endFreq: 90 });
    this._noise({ duration: 0.18, gain: 0.1, filterFreq: 500 });
  }

  revealGold() {
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    fanfare.forEach((freq, idx) => {
      this._tone(freq, {
        type: 'triangle',
        start: idx * 0.08,
        duration: 0.45,
        gain: 0.13,
      });
    });
  }

  /**
   * Soft ascending metallic rail-chime played sequentially as the golden minecart
   * travels tile by tile along the winning path toward the treasure.
   */
  railStep(stepIndex = 0, totalSteps = 9) {
    const scale = [392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 739.99, 783.99, 880.0, 987.77, 1046.5];
    const ratio = totalSteps > 1 ? Math.min(1, Math.max(0, stepIndex / (totalSteps - 1))) : 0;
    const idx = Math.min(scale.length - 1, Math.round(ratio * (scale.length - 1)));
    const freq = scale[idx];
    this._tone(freq, { type: 'sine', duration: 0.12, gain: 0.055, endFreq: freq * 1.04 });
    this._tone(freq * 2, { type: 'triangle', start: 0.01, duration: 0.08, gain: 0.025 });
  }

  /**
   * Atmospheric subterranean rumble & extinguishing torch sound when Miners fail.
   */
  mineBlackout() {
    this._noise({ duration: 0.72, gain: 0.16, filterFreq: 310 });
    this._tone(135, { type: 'triangle', start: 0, duration: 0.52, gain: 0.12, endFreq: 52 });
    this._tone(210, { type: 'sine', start: 0.18, duration: 0.38, gain: 0.07, endFreq: 88 });
    this._noise({ start: 0.48, duration: 0.45, gain: 0.09, filterFreq: 520 });
  }

  /**
   * Somber low chime when the unreached gold treasure card flips open on Saboteador victory.
   */
  unreachedGoldReveal() {
    this._tone(349.23, { type: 'triangle', start: 0, duration: 0.28, gain: 0.09, endFreq: 329.63 });
    this._tone(277.18, { type: 'sine', start: 0.14, duration: 0.44, gain: 0.09, endFreq: 246.94 });
  }

  yourTurn() {
    this._tone(587.33, { type: 'sine', start: 0, duration: 0.16, gain: 0.08 });
    this._tone(880, { type: 'sine', start: 0.1, duration: 0.26, gain: 0.09 });
  }

  error() {
    this._tone(180, { type: 'sawtooth', duration: 0.14, gain: 0.08, endFreq: 120 });
  }
}

export const sound = new SoundEngine();
