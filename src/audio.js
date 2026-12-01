// 音效与背景音乐：全部用 Web Audio 即时合成，不需要任何音频文件。

const KEY = 'miniworld-muted';
let ctx = null, master, sfxBus, musicBus, noiseBuf;
let muted = localStorage.getItem(KEY) === '1';

export const isMuted = () => muted;

export function setMuted(m) {
  muted = m;
  localStorage.setItem(KEY, m ? '1' : '0');
  if (master) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.05);
}

/** 必须在玩家点击之后调用（浏览器规定） */
export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 1;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  sfxBus = ctx.createGain();
  sfxBus.gain.value = 0.55;
  sfxBus.connect(master);
  musicBus = ctx.createGain();
  musicBus.gain.value = 0.16;
  musicBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  document.addEventListener('visibilitychange', () => (document.hidden ? ctx.suspend() : ctx.resume()));
}

const midi = (n) => {
  const m = /^([A-G])(#?)(\d)$/.exec(n);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0);
  return 440 * Math.pow(2, (base + (+m[3] + 1) * 12 - 69) / 12);
};

function tone(freq, dur, o = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + (o.when ?? 0);
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'square';
  osc.frequency.setValueAtTime(freq, t);
  if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + o.slide), t + dur);
  const g = ctx.createGain();
  const v = o.vol ?? 0.2;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(v, t + (o.attack ?? 0.005));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let out = g;
  if (o.lp) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.lp;
    g.connect(f);
    out = f;
  }
  osc.connect(g);
  out.connect(o.bus ?? sfxBus);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noise(dur, o = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + (o.when ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = o.filter ?? 'bandpass';
  f.frequency.setValueAtTime(o.freq ?? 1000, t);
  if (o.freqTo) f.frequency.exponentialRampToValueAtTime(o.freqTo, t + dur);
  f.Q.value = o.q ?? 1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(o.vol ?? 0.3, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(o.bus ?? sfxBus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

// ---------- 音效 ----------
export const sfx = {
  swing: () => noise(0.13, { freq: 900, freqTo: 3500, q: 1.5, vol: 0.35 }),
  heavySwing: () => noise(0.22, { freq: 400, freqTo: 1800, q: 1.2, vol: 0.45 }),
  shoot: () => { tone(900, 0.12, { type: 'triangle', slide: -500, vol: 0.18 }); noise(0.06, { freq: 3000, vol: 0.15 }); },
  hit: () => { tone(220, 0.09, { type: 'square', slide: -120, vol: 0.22, lp: 1800 }); noise(0.07, { freq: 1500, q: 0.8, vol: 0.35 }); },
  bigHit: () => { tone(120, 0.18, { type: 'sine', slide: -60, vol: 0.5 }); noise(0.15, { freq: 600, q: 0.7, vol: 0.5 }); },
  kill: () => {
    noise(0.12, { freq: 2500, q: 0.6, vol: 0.3 });
    [784, 1047, 1319].forEach((f, i) => tone(f, 0.14, { type: 'triangle', vol: 0.18, when: 0.04 + i * 0.05 }));
  },
  bossKill: () => {
    tone(80, 0.8, { type: 'sine', slide: -40, vol: 0.6 });
    noise(0.8, { freq: 300, freqTo: 80, filter: 'lowpass', vol: 0.6 });
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.25, { type: 'triangle', vol: 0.2, when: 0.3 + i * 0.08 }));
  },
  pickup: () => [660, 880, 1320].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.1, lp: 3000, when: i * 0.06 })),
  heal: () => [523, 659, 784].forEach((f, i) => tone(f, 0.18, { type: 'sine', vol: 0.18, when: i * 0.07 })),
  levelUp: () => {
    ['C5', 'E5', 'G5', 'C6', 'G5', 'C6'].forEach((n, i) => tone(midi(n), i === 5 ? 0.5 : 0.12, { type: 'square', vol: 0.12, lp: 3500, when: i * 0.09 }));
  },
  jump: () => tone(280, 0.14, { type: 'sine', slide: 320, vol: 0.2 }),
  djump: () => { tone(420, 0.16, { type: 'sine', slide: 500, vol: 0.18 }); noise(0.1, { freq: 4000, vol: 0.08 }); },
  land: () => noise(0.08, { freq: 300, filter: 'lowpass', vol: 0.35 }),
  hurt: () => { tone(300, 0.25, { type: 'sawtooth', slide: -180, vol: 0.18, lp: 1200 }); noise(0.1, { freq: 800, vol: 0.2 }); },
  bossAppear: () => {
    for (let i = 0; i < 6; i++) tone(70, 0.3, { type: 'sine', slide: -20, vol: 0.5, when: i * 0.18 });
    noise(1.2, { freq: 200, freqTo: 1200, filter: 'lowpass', vol: 0.25, when: 0.2 });
  },
  charge: () => noise(0.6, { freq: 200, freqTo: 1500, q: 3, vol: 0.35 }),
  win: () => ['C5', 'D5', 'E5', 'G5', 'E5', 'G5', 'C6'].forEach((n, i) => tone(midi(n), i === 6 ? 0.7 : 0.16, { type: 'square', vol: 0.12, lp: 3000, when: i * 0.13 })),
  click: () => tone(1200, 0.04, { type: 'triangle', vol: 0.08 }),
};

// ---------- 背景音乐（简单的程序化编曲） ----------
const SONGS = {
  // 轻快冒险：C - Am - F - G
  field: {
    bpm: 112,
    bass: ['C3', 'A2', 'F2', 'G2'],
    chords: [['C4', 'E4', 'G4'], ['A3', 'C4', 'E4'], ['F3', 'A3', 'C4'], ['G3', 'B3', 'D4']],
    melody: [
      'E5', null, 'G5', 'A5', 'G5', null, 'E5', 'D5',
      'C5', null, 'E5', null, 'A4', null, 'C5', 'D5',
      'C6', null, 'A5', 'G5', 'A5', null, 'F5', null,
      'G5', null, 'D5', 'E5', 'D5', null, 'B4', null,
      'E5', 'G5', 'A5', null, 'C6', null, 'A5', 'G5',
      'E5', null, 'C5', 'E5', 'A4', null, null, null,
      'F5', 'A5', 'C6', null, 'A5', 'G5', 'F5', null,
      'D5', null, 'G5', null, 'B4', null, 'C5', null,
    ],
    lead: 'square',
  },
  // Boss 战：A 小调，更快更紧张
  boss: {
    bpm: 140,
    bass: ['A2', 'A2', 'F2', 'E2'],
    chords: [['A3', 'C4', 'E4'], ['A3', 'C4', 'E4'], ['F3', 'A3', 'C4'], ['E3', 'G#3', 'B3']],
    melody: [
      'A4', null, 'C5', 'A4', 'E5', null, 'D5', 'C5',
      'A4', null, 'A4', 'B4', 'C5', null, 'B4', null,
      'F5', null, 'E5', 'D5', 'C5', null, 'A4', null,
      'E5', null, 'D5', null, 'G#4', null, 'B4', null,
    ],
    lead: 'sawtooth',
  },
};

let current = null, timer = null, step = 0, nextT = 0;

export function playMusic(name) {
  if (!ctx) return;
  if (current === name) return;
  current = name;
  clearInterval(timer);
  timer = null;
  if (!name) return;
  step = 0;
  nextT = ctx.currentTime + 0.1;
  timer = setInterval(schedule, 25);
}

function schedule() {
  const song = SONGS[current];
  if (!song || ctx.state !== 'running') return;
  const s8 = 60 / song.bpm / 2; // 八分音符长度
  while (nextT < ctx.currentTime + 0.15) {
    const when = nextT - ctx.currentTime;
    const bar = Math.floor(step / 8) % 4;
    const inBar = step % 8;
    // 鼓
    if (inBar % 4 === 0) tone(110, 0.15, { type: 'sine', slide: -60, vol: 0.5, when, bus: musicBus });
    if (inBar % 4 === 2) noise(0.1, { freq: 1800, q: 0.6, vol: 0.25, when, bus: musicBus });
    noise(0.03, { freq: 8000, filter: 'highpass', vol: 0.12, when, bus: musicBus });
    // 贝斯
    if (inBar % 2 === 0) tone(midi(song.bass[bar]), s8 * 1.6, { type: 'triangle', vol: 0.45, when, bus: musicBus });
    // 和弦（每拍轻轻弹一下）
    if (inBar === 0 || inBar === 3 || inBar === 6) {
      for (const n of song.chords[bar]) tone(midi(n), s8 * 1.2, { type: 'triangle', vol: 0.07, when, bus: musicBus });
    }
    // 旋律
    const note = song.melody[step % song.melody.length];
    if (note) tone(midi(note), s8 * 0.9, { type: song.lead, vol: 0.09, lp: 2400, when, bus: musicBus });
    nextT += s8;
    step++;
  }
}
