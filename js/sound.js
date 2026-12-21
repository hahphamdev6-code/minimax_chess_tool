/**
 * Chess.com Original Sound Engine (Web Audio API + local MP3 buffers).
 * Preloads the official Chess.com default sound assets from ./assets/sounds/
 * and routes all playback through a master compressor + voice-stealing fade-out
 * so sounds never overlap or clip, with a synthesized fallback if offline/blocked.
 */
const SOUND_FILES = {
  move: './assets/sounds/move-self.mp3',
  moveOpponent: './assets/sounds/move-opponent.mp3',
  capture: './assets/sounds/capture.mp3',
  castle: './assets/sounds/castle.mp3',
  check: './assets/sounds/move-check.mp3',
  promote: './assets/sounds/promote.mp3',
  gameStart: './assets/sounds/game-start.mp3',
  gameEnd: './assets/sounds/game-end.mp3',
  draw: './assets/sounds/game-end.mp3',
  illegal: './assets/sounds/illegal.mp3',
};

export class SoundManager {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.rawBuffers = new Map();
    this.decodedBuffers = new Map();
    this.decodingPromises = new Map();
    this.activeVoices = [];
    this.activeHtmlAudio = null;

    this.prefetchAll();
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      if (this.ctx) {
        this.stopActiveVoices(this.ctx.currentTime);
      }
      this.stopHtmlAudio();
    }
  }

  prefetchAll() {
    if (typeof fetch !== 'function') return;
    for (const [key, url] of Object.entries(SOUND_FILES)) {
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => {
          if (buf) {
            this.rawBuffers.set(key, buf);
            if (this.ctx) {
              this.decodeKey(key);
            }
          }
        })
        .catch(() => {});
    }
  }

  ensureContext() {
    if (!this.enabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-12, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(10, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.002, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.08, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.95, this.ctx.currentTime);

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      for (const key of this.rawBuffers.keys()) {
        this.decodeKey(key);
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  decodeKey(key) {
    if (!this.ctx || this.decodedBuffers.has(key) || this.decodingPromises.has(key)) {
      return this.decodingPromises.get(key) || Promise.resolve(this.decodedBuffers.get(key) || null);
    }

    const raw = this.rawBuffers.get(key);
    if (!raw) return Promise.resolve(null);

    // Clone slice because decodeAudioData detaches the ArrayBuffer
    const promise = this.ctx
      .decodeAudioData(raw.slice(0))
      .then((audioBuffer) => {
        this.decodedBuffers.set(key, audioBuffer);
        this.decodingPromises.delete(key);
        return audioBuffer;
      })
      .catch(() => {
        this.decodingPromises.delete(key);
        return null;
      });

    this.decodingPromises.set(key, promise);
    return promise;
  }

  registerVoice(voiceGain, sourceNode, endTime) {
    this.activeVoices.push({ voiceGain, sourceNode, endTime });
  }

  pruneFinishedVoices(now) {
    this.activeVoices = this.activeVoices.filter((v) => v.endTime > now);
  }

  stopActiveVoices(now) {
    const fadeSec = 0.012;
    for (const voice of this.activeVoices) {
      if (voice.endTime <= now) continue;
      try {
        voice.voiceGain.gain.cancelScheduledValues(now);
        voice.voiceGain.gain.setValueAtTime(
          Math.max(0.0001, voice.voiceGain.gain.value || 0.0001),
          now
        );
        voice.voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
        voice.sourceNode.stop(now + fadeSec + 0.005);
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeVoices = [];
  }

  stopHtmlAudio() {
    if (this.activeHtmlAudio) {
      try {
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio.currentTime = 0;
      } catch {
        // Ignore
      }
      this.activeHtmlAudio = null;
    }
  }

  playDecodedBuffer(ctx, audioBuffer) {
    const now = ctx.currentTime;
    this.pruneFinishedVoices(now);
    this.stopActiveVoices(now);
    this.stopHtmlAudio();

    const start = now + 0.003;
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(1.0, start);

    source.connect(gain);
    gain.connect(this.masterGain);
    source.start(start);

    const endTime = start + audioBuffer.duration + 0.01;
    this.registerVoice(gain, source, endTime);
  }

  playHtmlAudioFallback(key) {
    const url = SOUND_FILES[key] || SOUND_FILES.move;
    this.stopHtmlAudio();
    try {
      const audio = new Audio(url);
      audio.volume = 0.9;
      this.activeHtmlAudio = audio;
      audio.play().catch(() => {});
    } catch {
      // Ignore if Audio element unsupported
    }
  }

  play(type, { isOpponent = false } = {}) {
    if (!this.enabled) return;

    const resolvedKey = type === 'move' && isOpponent ? 'moveOpponent' : type;
    const ctx = this.ensureContext();
    if (!ctx) {
      this.playHtmlAudioFallback(resolvedKey);
      return;
    }

    const cached = this.decodedBuffers.get(resolvedKey);
    if (cached) {
      this.playDecodedBuffer(ctx, cached);
      return;
    }

    // If raw buffer is prefetched but not yet decoded, decode immediately; fallback to HTML Audio for instant first click
    if (this.rawBuffers.has(resolvedKey)) {
      this.decodeKey(resolvedKey);
    }
    this.stopActiveVoices(ctx.currentTime);
    this.playHtmlAudioFallback(resolvedKey);
  }
}
