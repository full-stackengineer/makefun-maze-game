// Synthesised sound: no audio files, everything is oscillators and noise.
let ctx = null;
let muted = false;
let droneNodes = null;

export function setMuted(value) {
  muted = value;
  if (muted) stopDrone();
}

export function isMuted() { return muted; }

function ensure() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', gain = 0.12, slideTo = null, delay = 0) {
  const ac = ensure();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise(dur, gain = 0.08, freq = 900, delay = 0) {
  const ac = ensure();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const len = Math.floor(ac.sampleRate * dur);
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  step() { noise(0.05, 0.02, 500); },
  shard() { tone(1320, 0.14, 'triangle', 0.08, 1980); },
  key() { tone(880, 0.12, 'triangle', 0.1); tone(1318, 0.2, 'triangle', 0.1, null, 0.09); },
  door() { noise(0.45, 0.12, 240); tone(98, 0.5, 'sawtooth', 0.05, 65); },
  brazier() { noise(0.5, 0.07, 1600); tone(523, 0.3, 'sine', 0.06, 784); },
  trap() { noise(0.16, 0.14, 2600); tone(220, 0.2, 'square', 0.05, 110); },
  portal() { tone(392, 0.4, 'sine', 0.09, 1568); },
  hurt() { tone(330, 0.35, 'sawtooth', 0.12, 82); noise(0.25, 0.1, 700); },
  hollow() { tone(196, 0.7, 'sine', 0.05, 185); tone(207, 0.7, 'sine', 0.04, 196, 0.05); },
  hint() { tone(1046, 0.25, 'sine', 0.07, 1568); },
  flare() { noise(0.55, 0.13, 3200); tone(1568, 0.5, 'triangle', 0.1, 392); tone(2093, 0.35, 'sine', 0.07, 1046, 0.05); },
  denied() { tone(160, 0.15, 'square', 0.06, 130); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.42, 'triangle', 0.11, null, i * 0.13)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.5, 'triangle', 0.1, null, i * 0.18)); },
  click() { tone(740, 0.06, 'triangle', 0.05); },
};

export function startDrone() {
  const ac = ensure();
  if (!ac || droneNodes) return;
  const g = ac.createGain();
  g.gain.value = 0.016;
  const o1 = ac.createOscillator(); o1.type = 'sine'; o1.frequency.value = 73.4;
  const o2 = ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = 110.2;
  const lfo = ac.createOscillator(); lfo.frequency.value = 0.07;
  const lfoGain = ac.createGain(); lfoGain.gain.value = 0.006;
  lfo.connect(lfoGain).connect(g.gain);
  o1.connect(g); o2.connect(g); g.connect(ac.destination);
  o1.start(); o2.start(); lfo.start();
  droneNodes = { g, o1, o2, lfo };
}

export function stopDrone() {
  if (!droneNodes) return;
  const { g, o1, o2, lfo } = droneNodes;
  try {
    g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3);
    setTimeout(() => { o1.stop(); o2.stop(); lfo.stop(); }, 400);
  } catch { /* already stopped */ }
  droneNodes = null;
}
