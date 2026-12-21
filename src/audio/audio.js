// Ses ve müzik: WebAudio ile tamamen prosedürel sentez (harici dosya gerekmez).
// public/assets/sounds/manifest.json içinde bir isim için dosya tanımlanırsa
// sentez yerine o dosya çalınır.

const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
};
const TRACKS = {
  menu: { root: 50, scale: 'minor', tempo: 60, chords: [[0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-5, -1, 2]], pad: 0.5, bells: 0.5, drums: 0 },
  village: { root: 50, scale: 'dorian', tempo: 64, chords: [[0, 3, 7], [5, 9, 12], [-2, 2, 5], [3, 7, 10]], pad: 0.45, bells: 0.6, drums: 0 },
  forest: { root: 52, scale: 'phrygian', tempo: 58, chords: [[0, 3, 7], [1, 5, 8], [-2, 1, 5], [0, 3, 8]], pad: 0.45, bells: 0.45, drums: 0 },
  dungeon: { root: 45, scale: 'harmonic', tempo: 52, chords: [[0, 3, 6], [-1, 3, 6], [1, 4, 8], [0, 3, 7]], pad: 0.55, bells: 0.35, drums: 0.2 },
  fortress: { root: 47, scale: 'minor', tempo: 56, chords: [[0, 3, 7], [-4, 0, 3], [-5, -2, 2], [-3, 0, 4]], pad: 0.5, bells: 0.4, drums: 0.15 },
  volcano: { root: 43, scale: 'phrygian', tempo: 70, chords: [[0, 3, 7], [1, 5, 8], [0, 3, 7], [-2, 1, 5]], pad: 0.5, bells: 0.25, drums: 0.35 },
  mountains: { root: 50, scale: 'dorian', tempo: 60, chords: [[0, 7, 12], [-2, 5, 10], [-4, 3, 8], [-5, 2, 7]], pad: 0.5, bells: 0.55, drums: 0 },
  lair: { root: 41, scale: 'harmonic', tempo: 54, chords: [[0, 3, 6], [1, 4, 8], [0, 3, 7], [-1, 3, 6]], pad: 0.6, bells: 0.3, drums: 0.25 },
  boss: { root: 45, scale: 'harmonic', tempo: 150, chords: [[0, 3, 7], [-4, 0, 3], [-2, 1, 5], [-1, 3, 6]], pad: 0.4, bells: 0.15, drums: 1, bass: true, brass: true },
  final: { root: 41, scale: 'phrygian', tempo: 140, chords: [[0, 3, 7], [1, 5, 8], [-2, 1, 5], [-1, 3, 6]], pad: 0.55, bells: 0.1, drums: 1, bass: true, brass: true, choir: true },
  // boss aşama müzikleri: daha hızlı, daha karanlık
  boss2: { root: 44, scale: 'harmonic', tempo: 168, chords: [[0, 3, 7], [1, 4, 8], [-2, 1, 5], [-1, 3, 6]], pad: 0.35, bells: 0.2, drums: 1.2, bass: true, brass: true },
  final2: { root: 40, scale: 'phrygian', tempo: 154, chords: [[0, 3, 7], [1, 4, 8], [-4, 0, 3], [-1, 3, 6]], pad: 0.6, bells: 0.15, drums: 1.15, bass: true, brass: true, choir: true },
  final3: { root: 38, scale: 'harmonic', tempo: 172, chords: [[0, 3, 7], [1, 5, 8], [-1, 2, 6], [-2, 1, 5]], pad: 0.5, bells: 0.25, drums: 1.35, bass: true, brass: true, choir: true },
};

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioManager {
  constructor(assets) {
    this.assets = assets;
    this.ctx = null;
    this.enabled = true;
    this.vol = { music: 0.6, sfx: 0.8 };
    this.buffers = {};
    this.track = null;
    this.trackName = null;
    this.ambKind = null;
    this.lastPlay = {};
  }

  /** Kullanıcı etkileşimiyle çağrılmalı (tarayıcı otomatik oynatma kuralı) */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.musicGain = ctx.createGain();
    this.ambGain = ctx.createGain();
    this.sfx.connect(this.master);
    this.musicGain.connect(this.master);
    this.ambGain.connect(this.master);
    // reverb
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.8, 2.2);
    this.revSend = ctx.createGain();
    this.revSend.gain.value = 0.35;
    this.revSend.connect(this.reverb).connect(this.master);
    // gürültü tamponu
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    this.loadFiles();
    this.scheduler = setInterval(() => this.tick(), 90);
  }

  makeImpulse(dur, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  async loadFiles() {
    const map = this.assets.sounds || {};
    for (const name of Object.keys(map)) {
      try {
        const url = this.assets.soundUrl(name);
        const res = await fetch(url);
        if (!res.ok) continue;
        this.buffers[name] = await this.ctx.decodeAudioData(await res.arrayBuffer());
      } catch (e) {
        console.warn('[Audio] dosya yüklenemedi:', name);
      }
    }
  }

  setSettings({ sound, music, sfx }) {
    this.enabled = sound;
    this.vol.music = music;
    this.vol.sfx = sfx;
    this.applyVolumes();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.enabled ? 0.9 : 0, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.vol.sfx, t, 0.05);
    this.musicGain.gain.setTargetAtTime(this.vol.music * 0.55, t, 0.3);
    this.ambGain.gain.setTargetAtTime(this.vol.sfx * 0.35, t, 0.3);
  }

  // ------------------------------------------------------------------ yardımcı üreteçler
  env(g, t, a, peak, dcy, sus = 0) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sus || 0.0001), t + a + dcy);
  }
  osc(type, freq, t, dur, { gain = 0.3, a = 0.005, to = null, dest = null, detune = 0, rev = 0 } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
    o.detune.value = detune;
    const g = ctx.createGain();
    this.env(g, t, a, gain, dur);
    o.connect(g).connect(dest || this.sfx);
    if (rev) { const s = ctx.createGain(); s.gain.value = rev; g.connect(s).connect(this.revSend); }
    o.start(t);
    o.stop(t + a + dur + 0.05);
    return o;
  }
  noiseBurst(t, dur, { gain = 0.3, type = 'lowpass', f = 1200, f2 = null, q = 1, a = 0.003, dest = null, rev = 0 } = {}) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, t);
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
    fl.Q.value = q;
    const g = ctx.createGain();
    this.env(g, t, a, gain, dur);
    s.connect(fl).connect(g).connect(dest || this.sfx);
    if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r).connect(this.revSend); }
    s.start(t, Math.random());
    s.stop(t + a + dur + 0.05);
  }

  // ------------------------------------------------------------------ efektler
  play(name, { volume = 1, pitch = 1 } = {}) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    // aynı sesin aşırı üst üste binmesini önle
    if (this.lastPlay[name] && now - this.lastPlay[name] < 0.03) return;
    this.lastPlay[name] = now;
    if (this.buffers[name]) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.buffers[name];
      s.playbackRate.value = pitch;
      const g = this.ctx.createGain();
      g.gain.value = volume;
      s.connect(g).connect(this.sfx);
      s.start();
      return;
    }
    const t = now + 0.005;
    const v = volume, p = pitch;
    switch (name) {
      case 'swing': this.noiseBurst(t, 0.2, { gain: 0.22 * v, type: 'bandpass', f: 700 * p, f2: 3800 * p, q: 1.4 }); break;
      case 'swingHeavy':
        this.noiseBurst(t, 0.38, { gain: 0.3 * v, type: 'bandpass', f: 300 * p, f2: 1800 * p, q: 1.1 });
        this.osc('sine', 120 * p, t, 0.3, { gain: 0.15 * v, to: 60 });
        break;
      case 'hit':
        this.noiseBurst(t, 0.12, { gain: 0.35 * v, f: 2400 * p, f2: 600 });
        this.osc('sine', 160 * p, t, 0.16, { gain: 0.4 * v, to: 55 });
        this.osc('square', 900 * p, t, 0.04, { gain: 0.05 * v, to: 300 });
        break;
      case 'hitBone':
        this.noiseBurst(t, 0.08, { gain: 0.3 * v, type: 'highpass', f: 1500 });
        this.osc('square', 1300 * p, t, 0.05, { gain: 0.08 * v, to: 500 });
        this.osc('sine', 200 * p, t, 0.12, { gain: 0.3 * v, to: 80 });
        break;
      case 'slam':
        this.osc('sine', 90 * p, t, 0.7, { gain: 0.6 * v, to: 28 });
        this.noiseBurst(t, 0.6, { gain: 0.4 * v, f: 600 * p, f2: 80, rev: 0.4 });
        break;
      case 'explosion':
        this.osc('sine', 70 * p, t, 0.9, { gain: 0.5 * v, to: 25 });
        this.noiseBurst(t, 1.0, { gain: 0.45 * v, f: 1500 * p, f2: 100, rev: 0.5 });
        break;
      case 'crumble':
        this.noiseBurst(t, 1.6, { gain: 0.4 * v, f: 500, f2: 120, rev: 0.4 });
        for (let i = 0; i < 6; i++) this.osc('sine', 80 + Math.random() * 60, t + i * 0.18, 0.2, { gain: 0.25 * v, to: 40 });
        break;
      case 'playerHurt':
        this.osc('sawtooth', 220 * p, t, 0.18, { gain: 0.12 * v, to: 130 });
        this.noiseBurst(t, 0.12, { gain: 0.2 * v, f: 1400 });
        break;
      case 'playerDeath':
        this.osc('sawtooth', 200, t, 1.2, { gain: 0.15 * v, to: 50, rev: 0.6 });
        this.osc('sine', 55, t, 2.5, { gain: 0.4 * v, a: 0.3, rev: 0.6 });
        break;
      case 'enemyHurt': {
        this.osc('sawtooth', 320 * p, t, 0.14, { gain: 0.09 * v, to: 200 * p });
        break;
      }
      case 'growl': {
        const o = this.osc('sawtooth', 95 * p, t, 0.6, { gain: 0.14 * v, a: 0.05, to: 70 * p, rev: 0.2 });
        this.noiseBurst(t, 0.5, { gain: 0.1 * v, type: 'bandpass', f: 500 * p, q: 2 });
        void o;
        break;
      }
      case 'enemyDeath':
        this.osc('sawtooth', 240 * p, t, 0.55, { gain: 0.12 * v, to: 50, rev: 0.3 });
        this.noiseBurst(t, 0.3, { gain: 0.12 * v, f: 900 });
        break;
      case 'roar': {
        for (const [f, gn] of [[55, 0.25], [82, 0.18], [110, 0.14], [165, 0.08]]) this.osc('sawtooth', f * p * 1.3, t, 2.0, { gain: gn * v, a: 0.25, to: f * p * 0.8, rev: 0.5 });
        this.noiseBurst(t, 2.0, { gain: 0.3 * v, type: 'bandpass', f: 380 * p, f2: 200 * p, q: 1.5, a: 0.2, rev: 0.5 });
        break;
      }
      case 'wing': this.noiseBurst(t, 0.45, { gain: 0.45 * v, f: 400 * p, f2: 90, a: 0.08 }); break;
      case 'bite':
        this.noiseBurst(t, 0.15, { gain: 0.35 * v, f: 2000 });
        this.osc('square', 300 * p, t, 0.08, { gain: 0.1 * v, to: 120 });
        break;
      case 'breath':
        this.noiseBurst(t, 2.6, { gain: 0.35 * v, type: 'lowpass', f: 1800 * p, f2: 600, a: 0.1, rev: 0.3 });
        this.noiseBurst(t, 2.6, { gain: 0.15 * v, type: 'bandpass', f: 300, q: 3, a: 0.1 });
        break;
      case 'fire':
        this.noiseBurst(t, 0.9, { gain: 0.4 * v, f: 3500, f2: 400, rev: 0.3 });
        this.osc('sine', 100, t, 0.5, { gain: 0.3 * v, to: 40 });
        break;
      case 'fireball': this.noiseBurst(t, 0.5, { gain: 0.25 * v, type: 'bandpass', f: 300 * p, f2: 1500 * p, q: 1 }); break;
      case 'thunder':
        this.noiseBurst(t, 0.15, { gain: 0.5 * v, type: 'highpass', f: 2000 });
        this.noiseBurst(t + 0.05, 1.8, { gain: 0.45 * v, f: 400 * p, f2: 60, rev: 0.6 });
        break;
      case 'shadow':
        this.osc('sine', 700 * p, t, 0.6, { gain: 0.18 * v, to: 90, rev: 0.6 });
        this.osc('sawtooth', 350 * p, t, 0.5, { gain: 0.05 * v, to: 60, rev: 0.4 });
        this.noiseBurst(t, 0.4, { gain: 0.15 * v, type: 'bandpass', f: 600, f2: 3000 });
        break;
      case 'summon':
      case 'arise': {
        const base = name === 'arise' ? 45 : 50;
        for (const n of [0, 7, 12, 15, 19]) this.osc('sawtooth', mtof(base + n) * p, t, 1.8, { gain: 0.05 * v, a: 0.4, rev: 0.8, detune: (Math.random() - 0.5) * 14 });
        this.osc('sine', mtof(base - 12), t, 2.2, { gain: 0.35 * v, a: 0.2, rev: 0.5 });
        this.noiseBurst(t, 1.5, { gain: 0.15 * v, type: 'bandpass', f: 200, f2: 2000, a: 0.3, rev: 0.6 });
        break;
      }
      case 'dash': this.noiseBurst(t, 0.25, { gain: 0.3 * v, type: 'bandpass', f: 400 * p, f2: 5000, q: 2 }); break;
      case 'dodge': this.noiseBurst(t, 0.22, { gain: 0.18 * v, type: 'bandpass', f: 500, f2: 2500, q: 1 }); break;
      case 'castStart': this.osc('triangle', 880 * p, t, 0.25, { gain: 0.08 * v, to: 1320, rev: 0.5 }); break;
      case 'jump': this.noiseBurst(t, 0.1, { gain: 0.12 * v, f: 800 }); break;
      case 'land': this.osc('sine', 120, t, 0.12, { gain: 0.25 * v, to: 50 }); break;
      case 'step': this.noiseBurst(t, 0.06, { gain: 0.15 * v, f: 500 * p, f2: 200 }); break;
      case 'levelUp': {
        [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => this.osc('triangle', mtof(n), t + i * 0.07, 0.8, { gain: 0.1 * v, rev: 0.7 }));
        this.osc('sine', mtof(36), t, 2, { gain: 0.3 * v, a: 0.05, rev: 0.4 });
        this.noiseBurst(t, 1.2, { gain: 0.1 * v, type: 'highpass', f: 6000, a: 0.3, rev: 0.6 });
        break;
      }
      case 'quest': [72, 79].forEach((n, i) => this.osc('triangle', mtof(n), t + i * 0.12, 0.5, { gain: 0.1 * v, rev: 0.5 })); break;
      case 'questComplete': [67, 72, 76, 79, 84].forEach((n, i) => this.osc('triangle', mtof(n), t + i * 0.09, 0.7, { gain: 0.1 * v, rev: 0.6 })); break;
      case 'coin': [2000, 2600].forEach((f, i) => this.osc('sine', f, t + i * 0.05, 0.12, { gain: 0.07 * v })); break;
      case 'pickup': this.osc('triangle', 990, t, 0.12, { gain: 0.08 * v, to: 1480 }); break;
      case 'rareDrop': [76, 83, 88, 95].forEach((n, i) => this.osc('triangle', mtof(n), t + i * 0.06, 0.6, { gain: 0.08 * v, rev: 0.7 })); break;
      case 'equip':
        this.osc('square', 420, t, 0.06, { gain: 0.06 * v, to: 260 });
        this.noiseBurst(t, 0.1, { gain: 0.15 * v, type: 'highpass', f: 2500 });
        break;
      case 'potion': for (let i = 0; i < 4; i++) this.osc('sine', 400 + i * 120, t + i * 0.06, 0.1, { gain: 0.08 * v, to: 900 + i * 100 }); break;
      case 'chest':
        this.osc('sawtooth', 110, t, 0.5, { gain: 0.06 * v, to: 160 });
        [72, 76, 79, 84].forEach((n, i) => this.osc('triangle', mtof(n), t + 0.35 + i * 0.07, 0.6, { gain: 0.09 * v, rev: 0.6 }));
        break;
      case 'error': this.osc('square', 140, t, 0.12, { gain: 0.05 * v }); break;
      case 'ui': this.osc('triangle', 1200, t, 0.04, { gain: 0.04 * v }); break;
      case 'spit': this.noiseBurst(t, 0.2, { gain: 0.2 * v, type: 'bandpass', f: 1200, f2: 500, q: 3 }); break;
      case 'gate':
        this.osc('sawtooth', 55, t, 2.4, { gain: 0.1 * v, a: 0.2, rev: 0.4 });
        this.noiseBurst(t, 2.4, { gain: 0.2 * v, type: 'bandpass', f: 250, q: 4, a: 0.2, rev: 0.4 });
        break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ müzik
  music(name) {
    if (!this.ctx || this.trackName === name) return;
    this.trackName = name;
    const def = TRACKS[name] || TRACKS.village;
    const old = this.track;
    if (old) {
      old.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.8);
      setTimeout(() => old.gain.disconnect(), 4000);
    }
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, this.ctx.currentTime + 0.1, 1.2);
    gain.connect(this.musicGain);
    const send = this.ctx.createGain();
    send.gain.value = 0.5;
    gain.connect(send).connect(this.revSend);
    this.track = { def, gain, next: this.ctx.currentTime + 0.2, step: 0, bar: 0 };
  }

  tick() {
    const ctx = this.ctx;
    const tr = this.track;
    if (!ctx || !tr) return;
    const d = tr.def;
    const stepDur = 60 / d.tempo / 2; // sekizlik
    while (tr.next < ctx.currentTime + 0.25) {
      this.scheduleStep(tr, tr.next, stepDur);
      tr.next += stepDur;
      tr.step++;
      if (tr.step % 8 === 0) tr.bar++;
    }
  }

  scheduleStep(tr, t, sd) {
    const d = tr.def;
    const out = tr.gain;
    const s = tr.step % 8;
    const chord = d.chords[tr.bar % d.chords.length];
    const scale = SCALES[d.scale];
    // pad: her ölçünün başında
    if (s === 0 && (tr.bar % (d.drums ? 1 : 2) === 0)) {
      const len = sd * 8 * (d.drums ? 1 : 2);
      for (const n of chord) {
        for (const det of [-7, 7]) {
          const o = this.ctx.createOscillator();
          o.type = d.choir ? 'sawtooth' : 'triangle';
          o.frequency.value = mtof(d.root + 12 + n);
          o.detune.value = det;
          const f = this.ctx.createBiquadFilter();
          f.type = 'lowpass';
          f.frequency.value = d.choir ? 1100 : 900;
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.045 * d.pad, t + len * 0.35);
          g.gain.linearRampToValueAtTime(0.0001, t + len * 1.05);
          o.connect(f).connect(g).connect(out);
          o.start(t); o.stop(t + len * 1.1);
        }
      }
      // derin bas notası
      this.osc('sine', mtof(d.root - 12 + chord[0]), t, sd * 8, { gain: 0.16, a: 0.2, dest: out });
    }
    // çan melodisi
    if (d.bells && Math.random() < d.bells * 0.22 && s % 2 === 0) {
      const deg = scale[Math.floor(Math.random() * scale.length)];
      const oct = Math.random() < 0.5 ? 24 : 12;
      this.osc('sine', mtof(d.root + oct + deg), t, 1.4, { gain: 0.05, a: 0.005, dest: out, rev: 0.6 });
      this.osc('sine', mtof(d.root + oct + deg) * 2.76, t, 0.5, { gain: 0.012, dest: out });
    }
    // davullar
    if (d.drums) {
      const k = d.drums;
      if (s === 0 || s === 3 || (s === 6 && k > 0.5)) this.osc('sine', 120, t, 0.25, { gain: 0.35 * k, to: 40, dest: out });
      if (k > 0.5 && (s === 2 || s === 6)) this.noiseBurst(t, 0.15, { gain: 0.12 * k, type: 'bandpass', f: 1800, q: 0.8, dest: out });
      if (k > 0.5 && s === 7 && tr.bar % 2 === 1) for (let i = 0; i < 3; i++) this.osc('sine', 180 - i * 30, t + i * sd / 3, 0.15, { gain: 0.2 * k, to: 70, dest: out });
      if (k <= 0.5 && s === 0) this.osc('sine', 70, t, 0.6, { gain: 0.3 * k, to: 35, dest: out });
    }
    // bas ostinato
    if (d.bass) {
      const pat = [0, 0, 12, 0, 7, 0, 12, 10];
      const n = d.root - 12 + chord[0] + pat[s];
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = mtof(n);
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(900, t);
      f.frequency.exponentialRampToValueAtTime(180, t + sd * 0.9);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + sd * 0.95);
      o.connect(f).connect(g).connect(out);
      o.start(t); o.stop(t + sd);
    }
    // bakır vuruşlar
    if (d.brass && s === 0 && tr.bar % 2 === 0) {
      for (const n of chord) {
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(d.root + n);
        const f = this.ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(400, t);
        f.frequency.linearRampToValueAtTime(2200, t + 0.08);
        f.frequency.exponentialRampToValueAtTime(500, t + sd * 3);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.06, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, t + sd * 3.5);
        o.connect(f).connect(g).connect(out);
        o.start(t); o.stop(t + sd * 4);
      }
    }
  }

  // ------------------------------------------------------------------ ortam sesi
  ambience(kind) {
    if (!this.ctx || this.ambKind === kind) return;
    this.ambKind = kind;
    if (this.amb) {
      const old = this.amb;
      old.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.6);
      setTimeout(() => { try { old.src.stop(); } catch { /* */ } }, 3000);
    }
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    g.gain.value = 0;
    const cfg = {
      night: ['bandpass', 600, 0.4, 0.1], forest: ['bandpass', 900, 0.5, 0.12], wind: ['bandpass', 450, 0.8, 0.2],
      dungeon: ['lowpass', 200, 0.7, 0.25], lava: ['lowpass', 160, 0.7, 0.35],
    }[kind] || ['lowpass', 300, 0.5, 0.1];
    f.type = cfg[0]; f.frequency.value = cfg[1]; f.Q.value = cfg[2];
    // rüzgâr dalgalanması
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const lg = ctx.createGain();
    lg.gain.value = cfg[1] * 0.4;
    lfo.connect(lg).connect(f.frequency);
    lfo.start();
    src.connect(f).connect(g).connect(this.ambGain);
    g.gain.setTargetAtTime(cfg[3], ctx.currentTime, 1.5);
    src.start();
    this.amb = { src, g };
  }
}
