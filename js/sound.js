// Sonidos sintetizados con Web Audio: sin archivos, sin derechos.
// El contexto sólo se crea tras un gesto del usuario, así nunca hay errores de autoplay.
let ctx = null;
let unlocked = false;
let muted = false;

function unlock() {
  if (unlocked) return;
  unlocked = true;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  } catch { ctx = null; }
}
if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, unlock, { capture: true, passive: true });
}

function tone(freq, { type = 'sine', at = 0, dur = 0.06, vol = 0.12, to = null } = {}) {
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noise({ at = 0, dur = 0.03, vol = 0.2, freq = 2500 } = {}) {
  const t = ctx.currentTime + at;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  src.buffer = buf;
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 1.2;
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(t);
}

const SOUNDS = {
  // El "clic" de encajar: dos golpes secos de plástico.
  click: () => { noise({ freq: 3200, vol: 0.5, dur: 0.025 }); noise({ at: 0.045, freq: 1900, vol: 0.4, dur: 0.035 }); tone(180, { type: 'triangle', at: 0.045, dur: 0.05, vol: 0.12 }); },
  // Tic suave al pasar por encima de algo pulsable.
  hover: () => tone(1760, { type: 'sine', dur: 0.018, vol: 0.025 }),
  tick: () => tone(1320, { type: 'sine', dur: 0.025, vol: 0.05 }),
  open: () => tone(520, { type: 'sine', dur: 0.09, vol: 0.08, to: 880 }),
  close: () => tone(820, { type: 'sine', dur: 0.08, vol: 0.07, to: 480 }),
  pop: () => { tone(660, { type: 'triangle', dur: 0.05, vol: 0.1 }); tone(990, { type: 'triangle', at: 0.05, dur: 0.07, vol: 0.09 }); },
  coin: () => { tone(1046.5, { type: 'triangle', dur: 0.05, vol: 0.08 }); tone(1568, { type: 'sine', at: 0.05, dur: 0.18, vol: 0.08 }); },
  fanfare: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, { type: 'triangle', at: i * 0.07, dur: i === 3 ? 0.3 : 0.08, vol: 0.08 })),
  boot: () => [659.25, 880, 1174.66, 1318.5].forEach((f, i) => tone(f, { type: i === 3 ? 'sine' : 'triangle', at: i * 0.085, dur: i === 3 ? 0.45 : 0.12, vol: 0.09 })),
};

export const sound = {
  get muted() { return muted; },
  setMuted(v) { muted = !!v; },
  toggle() { muted = !muted; return muted; },
  play(name) {
    if (muted || !ctx || !SOUNDS[name]) return;
    try {
      if (ctx.state === 'suspended') ctx.resume();
      SOUNDS[name]();
    } catch { /* el audio nunca debe romper la interfaz */ }
  },
};
