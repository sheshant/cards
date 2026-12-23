// Original music and sound effects, synthesised in the browser (no audio files).
// Browsers only allow sound after the first tap, so everything starts from `unlockAudio()`.

type Ctx = BaseAudioContext;

let ctx: AudioContext | null = null;
let master: DynamicsCompressorNode;
let musicBus: GainNode;
let sfxBus: GainNode;
let musicVolume = 0.5;
let sfxVolume = 0.8;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createDynamicsCompressor();
  master.threshold.value = -14;
  master.ratio.value = 3;
  master.connect(ctx.destination);
  musicBus = ctx.createGain();
  musicBus.gain.value = musicVolume;
  musicBus.connect(master);
  sfxBus = ctx.createGain();
  sfxBus.gain.value = sfxVolume;
  sfxBus.connect(master);
  return ctx;
}

/** Call from a tap or click: browsers keep audio silent until then. */
export function unlockAudio() {
  const c = audio();
  if (c?.state === "suspended") void c.resume();
}

export function setVolumes(music: number, effects: number) {
  musicVolume = music;
  sfxVolume = effects;
  if (!ctx) return;
  musicBus.gain.setTargetAtTime(music, ctx.currentTime, 0.05);
  sfxBus.gain.setTargetAtTime(effects, ctx.currentTime, 0.05);
}

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

const noiseCache = new WeakMap<Ctx, AudioBuffer>();
function noise(c: Ctx) {
  let b = noiseCache.get(c);
  if (!b) {
    b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(c, b);
  }
  return b;
}

function env(c: Ctx, t: number, peak: number, attack: number, decay: number) {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}

function tone(c: Ctx, out: AudioNode, t: number, freq: number, type: OscillatorType, g: GainNode, len: number) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + len + 0.1);
}

// ---------- instruments ----------
function pluck(c: Ctx, out: AudioNode, t: number, midi: number, vel = 0.3, decay = 1.6) {
  for (const [mult, amp] of [[1, 1], [2, 0.35], [3, 0.12]]) {
    tone(c, out, t, hz(midi) * mult * (1 + (Math.random() - 0.5) * 0.002), mult === 1 ? "triangle" : "sine", env(c, t, vel * amp, 0.004, decay / mult), decay);
  }
}
function keys(c: Ctx, out: AudioNode, t: number, midi: number, vel = 0.12, len = 1.8) {
  for (const [mult, amp] of [[1, 1], [2, 0.25], [4, 0.05]]) tone(c, out, t, hz(midi) * mult, "sine", env(c, t, vel * amp, 0.02, len), len);
}
function bell(c: Ctx, out: AudioNode, t: number, midi: number, vel = 0.25, len = 1.2) {
  for (const [mult, amp] of [[1, 1], [2.76, 0.3], [5.4, 0.12]]) tone(c, out, t, hz(midi) * mult, "sine", env(c, t, vel * amp, 0.003, len / (mult > 1 ? 2 : 1)), len);
}
function tablaNa(c: Ctx, out: AudioNode, t: number, vel = 0.3) {
  tone(c, out, t, 640, "sine", env(c, t, vel * 0.6, 0.002, 0.18), 0.15);
  const n = c.createBufferSource();
  n.buffer = noise(c);
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 3200;
  f.Q.value = 2;
  n.connect(f).connect(env(c, t, vel * 0.4, 0.001, 0.05)).connect(out);
  n.start(t);
  n.stop(t + 0.1);
}
function tablaDha(c: Ctx, out: AudioNode, t: number, vel = 0.5) {
  const o = c.createOscillator();
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(70, t + 0.25);
  o.connect(env(c, t, vel, 0.003, 0.45)).connect(out);
  o.start(t);
  o.stop(t + 0.5);
  tablaNa(c, out, t, vel * 0.5);
}
function softKick(c: Ctx, out: AudioNode, t: number, vel = 0.35) {
  const o = c.createOscillator();
  o.frequency.setValueAtTime(110, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.18);
  o.connect(env(c, t, vel, 0.003, 0.3)).connect(out);
  o.start(t);
  o.stop(t + 0.35);
}
function hat(c: Ctx, out: AudioNode, t: number, vel = 0.06) {
  const n = c.createBufferSource();
  n.buffer = noise(c);
  const f = c.createBiquadFilter();
  f.type = "highpass";
  f.frequency.value = 7000;
  n.connect(f).connect(env(c, t, vel, 0.001, 0.05)).connect(out);
  n.start(t);
  n.stop(t + 0.08);
}
function drone(c: Ctx, out: AudioNode, t: number, len: number) {
  for (const [midi, amp] of [[48, 0.05], [43, 0.04], [60, 0.025]]) {
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = hz(midi);
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 700;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 1.5);
    g.gain.setValueAtTime(amp, t + len - 1);
    g.gain.linearRampToValueAtTime(0.0001, t + len);
    o.connect(f).connect(g).connect(out);
    o.start(t);
    o.stop(t + len + 0.1);
  }
}

// ---------- music ----------
export type Theme = "lobby" | "callbreak" | "hearts" | "teenpatti" | "rummy";
interface ThemeDef {
  bpm: number;
  steps: number;
  melody: (number | null)[];
  bed?: (c: Ctx, out: AudioNode, t: number, len: number) => void;
  beat: (c: Ctx, out: AudioNode, t: number, step: number) => void;
  voice: (c: Ctx, out: AudioNode, t: number, midi: number) => void;
}

const CHORDS = [[48, 55, 59, 64], [45, 52, 55, 60], [50, 57, 60, 65], [43, 50, 53, 59]];
const THEMES: Record<Theme, ThemeDef> = {
  // Yaman-flavoured melody over a drone and a gentle tabla cycle.
  lobby: {
    bpm: 76,
    steps: 32,
    melody: [72, null, 76, null, 78, 79, null, 76, 74, null, 72, null, 71, null, 74, null, 76, null, 79, 81, null, 79, 78, null, 76, null, 74, 76, 72, null, null, null],
    bed: drone,
    beat(c, out, t, step) {
      const p = step % 8;
      if (p === 0) tablaDha(c, out, t, 0.45);
      else if (p === 3 || p === 6) tablaNa(c, out, t, 0.22);
      else if (p === 4) tablaDha(c, out, t, 0.3);
    },
    voice: (c, out, t, m) => pluck(c, out, t, m, 0.22, 1.8),
  },
  // Mellow seventh chords on soft keys with a light kick and hat.
  callbreak: {
    bpm: 84,
    steps: 32,
    melody: [76, null, null, 79, null, 76, null, null, 72, null, null, 76, null, null, 74, null, 77, null, null, 76, null, 74, null, null, 71, null, 74, null, 72, null, null, null],
    beat(c, out, t, step) {
      if (step % 8 === 0 || step % 8 === 5) softKick(c, out, t, 0.28);
      if (step % 2 === 1) hat(c, out, t, 0.045);
      if (step % 8 === 0) for (const m of CHORDS[Math.floor(step / 8) % 4]) keys(c, out, t, m, 0.07, 2.6);
    },
    voice: (c, out, t, m) => keys(c, out, t, m, 0.1, 1.2),
  },
  // A slow waltz on soft keys: hearts is a quiet, wary game.
  hearts: {
    bpm: 72,
    steps: 24,
    melody: [69, null, null, 72, null, 76, 74, null, null, 71, null, null, 67, null, null, 71, null, 74, 72, null, null, 69, null, null],
    beat(c, out, t, step) {
      const root = [45, 43, 48, 40][Math.floor(step / 6) % 4];
      if (step % 6 === 0) keys(c, out, t, root, 0.12, 2.4);
      else if (step % 2 === 0) for (const m of [root + 12, root + 19]) keys(c, out, t, m, 0.045, 1);
    },
    voice: (c, out, t, m) => bell(c, out, t, m, 0.06, 1.6),
  },
  // Plucked strings over a lively tabla, for a night of chips and bluffing.
  teenpatti: {
    bpm: 96,
    steps: 32,
    melody: [62, null, 65, 67, null, 69, null, 67, 65, null, 62, null, 60, null, 62, null, 69, null, 72, 70, null, 69, null, 67, 65, 67, null, 65, 62, null, null, null],
    beat(c, out, t, step) {
      const p = step % 8;
      if (p === 0) tablaDha(c, out, t, 0.4);
      else if (p === 2 || p === 3 || p === 6) tablaNa(c, out, t, 0.18);
      else if (p === 5) tablaDha(c, out, t, 0.24);
      if (step % 16 === 0) for (const m of [38, 45, 50]) keys(c, out, t, m, 0.07, 4);
    },
    voice: (c, out, t, m) => pluck(c, out, t, m, 0.2, 1.1),
  },
  // Unhurried and airy, to leave room for thinking.
  rummy: {
    bpm: 68,
    steps: 32,
    melody: [79, null, null, null, 76, null, 74, null, 72, null, null, null, null, null, 74, null, 76, null, null, null, 72, null, 69, null, 67, null, null, null, null, null, null, null],
    beat(c, out, t, step) {
      const chord = [[48, 55, 64], [53, 60, 69], [50, 57, 65], [43, 59, 62]][Math.floor(step / 8) % 4];
      if (step % 8 === 0) for (const m of chord) keys(c, out, t, m, 0.065, 3.4);
      if (step % 8 === 4) pluck(c, out, t, chord[1], 0.08, 1.2);
    },
    voice: (c, out, t, m) => pluck(c, out, t, m, 0.13, 1.8),
  },
};

let playing: Theme | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let nextTime = 0;
let step = 0;
let bedAt = 0;

/** Starts (or switches to) a looping theme. A look-ahead scheduler keeps it in time. */
export function playMusic(theme: Theme | null) {
  if (theme === playing) return;
  stopMusic();
  const c = audio();
  if (!theme || !c) return;
  const th = THEMES[theme];
  playing = theme;
  step = 0;
  nextTime = c.currentTime + 0.15;
  bedAt = nextTime;
  const stepLen = 60 / th.bpm / 2;
  const loopLen = stepLen * th.steps;
  const bus = musicBus;
  timer = setInterval(() => {
    if (c.state !== "running") return;
    if (th.bed && bedAt < c.currentTime + 0.3) {
      th.bed(c, bus, bedAt, loopLen + 1.2);
      bedAt += loopLen;
    }
    while (nextTime < c.currentTime + 0.15) {
      const s = step % th.steps;
      th.beat(c, bus, nextTime, s);
      const m = th.melody[s];
      if (m) th.voice(c, bus, nextTime, m);
      nextTime += stepLen;
      step++;
    }
  }, 25);
}

export function stopMusic() {
  if (timer) clearInterval(timer);
  timer = null;
  playing = null;
  if (!ctx) return;
  // Fade the old bus out and start a fresh one, so notes already scheduled don't ring on.
  const old = musicBus;
  const now = ctx.currentTime;
  old.gain.cancelScheduledValues(now);
  old.gain.setValueAtTime(old.gain.value, now);
  old.gain.linearRampToValueAtTime(0.0001, now + 0.4);
  setTimeout(() => old.disconnect(), 500);
  musicBus = ctx.createGain();
  musicBus.gain.value = musicVolume;
  musicBus.connect(master);
}

/** Pause everything while the tab or app is hidden. */
export function suspendAudio(hidden: boolean) {
  if (!ctx) return;
  void (hidden ? ctx.suspend() : ctx.resume());
}

// ---------- sound effects ----------
function cardFlick(c: Ctx, out: AudioNode, t: number, vel = 0.35, tn = 2600) {
  const n = c.createBufferSource();
  n.buffer = noise(c);
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.setValueAtTime(tn, t);
  f.frequency.exponentialRampToValueAtTime(tn * 0.5, t + 0.06);
  f.Q.value = 0.9;
  n.connect(f).connect(env(c, t, vel, 0.002, 0.07)).connect(out);
  n.start(t, Math.random());
  n.stop(t + 0.1);
}
function cardLand(c: Ctx, out: AudioNode, t: number, vel = 0.5) {
  cardFlick(c, out, t, vel * 0.6, 1800);
  const n = c.createBufferSource();
  n.buffer = noise(c);
  const f = c.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 500;
  n.connect(f).connect(env(c, t + 0.01, vel, 0.002, 0.09)).connect(out);
  n.start(t, Math.random());
  n.stop(t + 0.15);
}

const SFX = {
  shuffle(c: Ctx, o: AudioNode, t: number) {
    for (let i = 0; i < 26; i++) cardFlick(c, o, t + i * 0.022 + Math.random() * 0.006, 0.18 + Math.random() * 0.1, 2200 + Math.random() * 1600);
    for (let i = 0; i < 26; i++) cardFlick(c, o, t + 0.75 + i * 0.02 + Math.random() * 0.006, 0.16 + Math.random() * 0.1, 2400 + Math.random() * 1400);
    cardLand(c, o, t + 1.35, 0.4);
  },
  deal(c: Ctx, o: AudioNode, t: number) {
    for (let i = 0; i < 13; i++) cardFlick(c, o, t + i * 0.09, 0.32, 2400 + (i % 4) * 150);
  },
  select(c: Ctx, o: AudioNode, t: number) {
    cardFlick(c, o, t, 0.6, 2800);
    bell(c, o, t, 91, 0.05, 0.15);
  },
  play(c: Ctx, o: AudioNode, t: number) {
    cardFlick(c, o, t, 0.25, 3000);
    cardLand(c, o, t + 0.12, 0.55);
  },
  trick(c: Ctx, o: AudioNode, t: number) {
    for (let i = 0; i < 4; i++) cardFlick(c, o, t + i * 0.04, 0.22, 2000 + i * 300);
    bell(c, o, t + 0.2, 79, 0.18, 0.8);
    bell(c, o, t + 0.32, 84, 0.18, 1.0);
  },
  chips(c: Ctx, o: AudioNode, t: number) {
    for (let i = 0; i < 4; i++) bell(c, o, t + i * 0.045 + Math.random() * 0.01, 98 + (i % 2) * 4 + Math.random(), 0.09, 0.12);
    cardFlick(c, o, t + 0.05, 0.12, 4200);
  },
  turn(c: Ctx, o: AudioNode, t: number) {
    bell(c, o, t, 76, 0.25, 1.0);
    bell(c, o, t + 0.16, 83, 0.25, 1.3);
  },
  warn(c: Ctx, o: AudioNode, t: number) {
    for (let i = 0; i < 3; i++) bell(c, o, t + i * 0.16, 88, 0.14, 0.25);
  },
  error(c: Ctx, o: AudioNode, t: number) {
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 900;
    f.connect(o);
    tone(c, f, t, 140, "square", env(c, t, 0.3, 0.005, 0.22), 0.25);
    tone(c, f, t + 0.12, 118, "square", env(c, t + 0.12, 0.26, 0.005, 0.2), 0.25);
  },
  win(c: Ctx, o: AudioNode, t: number) {
    [72, 76, 79, 84].forEach((m, i) => pluck(c, o, t + i * 0.12, m, 0.3, 2));
    for (const m of [84, 88, 91]) bell(c, o, t + 0.55, m, 0.16, 2.2);
    tablaDha(c, o, t + 0.55, 0.4);
    for (let i = 0; i < 10; i++) bell(c, o, t + 0.7 + i * 0.07, 96 + (i % 3) * 3, 0.04, 0.4);
  },
  reveal(c: Ctx, o: AudioNode, t: number) {
    tablaDha(c, o, t, 0.4);
    for (const [i, m] of [72, 79, 84].entries()) bell(c, o, t + 0.1 + i * 0.09, m, 0.16, 1.6);
  },
};
export type Sfx = keyof typeof SFX;

export function sfx(name: Sfx) {
  const c = audio();
  if (!c || c.state !== "running" || sfxVolume <= 0) return;
  SFX[name](c, sfxBus, c.currentTime + 0.02);
}
