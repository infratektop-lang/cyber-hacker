// Procedural sound effects with the Web Audio API (no audio files needed).
let ctx = null;
let master = null;
let ambientNode = null;
const state = { enabled: true, volume: 0.6 };

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = state.volume;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone({ freq = 440, type = 'square', dur = 0.08, vol = 0.15, slide = 0, delay = 0 }) {
  const c = ensure();
  if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise({ dur = 0.03, vol = 0.12, filter = 3000, delay = 0 }) {
  const c = ensure();
  if (!c) return;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = filter;
  const g = c.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start(c.currentTime + delay);
}

const SOUNDS = {
  key: () => noise({ dur: 0.025, vol: 0.18, filter: 2500 + Math.random() * 2500 }),
  enter: () => { noise({ dur: 0.05, vol: 0.2, filter: 1200 }); tone({ freq: 880, dur: 0.04, vol: 0.05 }); },
  click: () => tone({ freq: 1200, type: 'sine', dur: 0.04, vol: 0.08 }),
  hover: () => tone({ freq: 2000, type: 'sine', dur: 0.02, vol: 0.03 }),
  tick: () => tone({ freq: 1600, type: 'square', dur: 0.02, vol: 0.04 }),
  beep: () => tone({ freq: 740, type: 'square', dur: 0.09, vol: 0.08 }),
  error: () => { tone({ freq: 220, type: 'sawtooth', dur: 0.18, vol: 0.12 }); tone({ freq: 160, type: 'sawtooth', dur: 0.22, vol: 0.1, delay: 0.1 }); },
  success: () => [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, type: 'square', dur: 0.12, vol: 0.08, delay: i * 0.08 })),
  fail: () => [392, 330, 262].forEach((f, i) => tone({ freq: f, type: 'sawtooth', dur: 0.2, vol: 0.09, delay: i * 0.14 })),
  levelup: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.18, vol: 0.12, delay: i * 0.1 })),
  coin: () => { tone({ freq: 988, type: 'square', dur: 0.07, vol: 0.07 }); tone({ freq: 1318, type: 'square', dur: 0.15, vol: 0.07, delay: 0.07 }); },
  alarm: () => { tone({ freq: 880, type: 'sawtooth', dur: 0.15, vol: 0.08, slide: -300 }); },
  block: () => { noise({ dur: 0.08, vol: 0.25, filter: 800 }); tone({ freq: 300, type: 'square', dur: 0.08, vol: 0.06, slide: -150 }); },
  damage: () => { noise({ dur: 0.2, vol: 0.3, filter: 300 }); },
  scan: () => tone({ freq: 400, type: 'sine', dur: 0.4, vol: 0.06, slide: 900 }),
  boot: () => { tone({ freq: 110, type: 'sawtooth', dur: 0.5, vol: 0.06, slide: 330 }); },
  glitch: () => { for (let i = 0; i < 4; i++) noise({ dur: 0.02, vol: 0.15, filter: 500 + Math.random() * 4000, delay: i * 0.03 }); },
};

export const sfx = {
  configure({ enabled, volume }) {
    if (enabled !== undefined) state.enabled = enabled;
    if (volume !== undefined) { state.volume = volume; if (master) master.gain.value = volume; }
    if (!state.enabled) this.ambient(false);
  },
  play(name) {
    if (!state.enabled) return;
    try { SOUNDS[name]?.(); } catch { /* audio not available */ }
  },
  unlock() { if (state.enabled) ensure(); },
  ambient(on) {
    if (!on || !state.enabled) {
      if (ambientNode) { try { ambientNode.stop(); } catch { /* */ } ambientNode = null; }
      return;
    }
    const c = ensure();
    if (!c || ambientNode) return;
    const o = c.createOscillator();
    const lfo = c.createOscillator();
    const lg = c.createGain();
    const g = c.createGain();
    o.type = 'sawtooth'; o.frequency.value = 55;
    lfo.frequency.value = 0.15; lg.gain.value = 8;
    lfo.connect(lg).connect(o.frequency);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    g.gain.value = 0.035;
    o.connect(f).connect(g).connect(master);
    o.start(); lfo.start();
    ambientNode = { stop: () => { o.stop(); lfo.stop(); } };
  },
};
