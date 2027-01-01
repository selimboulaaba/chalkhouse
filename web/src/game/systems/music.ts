// The jukebox: a slow swing trio (electric piano, walking bass, brushed hat) generated with
// Web Audio. Notes are scheduled a little ahead of time, so frame drops never disturb the beat.
// The improvising comes from the song's seed and the beat, so everyone in the room hears the same.

import { getAudioOut } from "./audio";

const BPM = 92;
const BEAT = 60 / BPM;
/** Off-beat eighths land two thirds into the beat. */
const SWING = 2 / 3;
/** Background tabs only run timers once a second, so stay further ahead than that. */
const LOOKAHEAD = 1.3;
const TICK_MS = 200;
/** The first note comes this long after the song began (s), so the other players' can too. */
const LEAD_IN = 0.25;
/** The audio clock may be this far off (s) before the music jumps to where it should be. */
const DRIFT = 0.08;
/** Full volume within this distance of the jukebox (m), falling off beyond. */
const NEAR = 1.5;
const FAR_LEVEL = 0.28;

type Chord = { root: number; notes: number[]; scale: number[] };
// MIDI notes. ii-V-I with a turnaround in C, then the same idea in F.
const Dm9: Chord = { root: 38, notes: [53, 57, 60, 64], scale: [74, 76, 77, 81, 84] };
const G13: Chord = { root: 43, notes: [53, 57, 59, 64], scale: [74, 76, 79, 83, 86] };
const Cmaj9: Chord = { root: 36, notes: [52, 55, 59, 62], scale: [72, 74, 76, 79, 83] };
const A7: Chord = { root: 45, notes: [55, 58, 61, 64], scale: [73, 76, 79, 81, 82] };
const Gm9: Chord = { root: 43, notes: [53, 58, 62, 65], scale: [74, 77, 79, 82, 84] };
const C13: Chord = { root: 36, notes: [52, 57, 58, 62], scale: [74, 76, 79, 81, 82] };
const Fmaj9: Chord = { root: 41, notes: [52, 57, 60, 67], scale: [72, 76, 77, 79, 81] };
const FORM: Chord[] = [Dm9, G13, Cmaj9, A7, Dm9, G13, Cmaj9, Cmaj9, Gm9, C13, Fmaj9, Fmaj9, Dm9, G13, Cmaj9, A7];

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** `began`: in seconds of performance.now(). */
export type Song = { seed: number; began: number };

type Session = {
  song: Song;
  ctx: AudioContext;
  /** Follows distance and the music volume setting. */
  out: GainNode;
  noise: AudioBuffer;
  timer: ReturnType<typeof setInterval>;
  /** The next beat to schedule. */
  beat: number;
  /** When beat 0 is or was due, on the audio clock. */
  zero: number;
};

let session: Session | null = null;

function electricPiano(s: Session, t: number, midi: number, level: number, dur: number): void {
  const { ctx } = s;
  const f = hz(midi);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + 0.008);
  g.gain.exponentialRampToValueAtTime(level * 0.35, t + dur * 0.5);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(s.out);
  // Two-operator FM: a bright tine that mellows quickly.
  const carrier = ctx.createOscillator();
  carrier.frequency.value = f;
  const mod = ctx.createOscillator();
  mod.frequency.value = f * 2;
  const depth = ctx.createGain();
  depth.gain.setValueAtTime(f * 1.1, t);
  depth.gain.exponentialRampToValueAtTime(f * 0.08, t + 0.35);
  mod.connect(depth).connect(carrier.frequency);
  carrier.connect(g);
  for (const o of [carrier, mod]) {
    o.start(t);
    o.stop(t + dur + 0.05);
  }
}

function bass(s: Session, t: number, midi: number): void {
  const { ctx } = s;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.34, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + BEAT * 0.95);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 520;
  const o = ctx.createOscillator();
  o.type = "triangle";
  o.frequency.value = hz(midi);
  o.connect(lp).connect(g).connect(s.out);
  o.start(t);
  o.stop(t + BEAT);
}

function brush(s: Session, t: number, level: number, dur: number): void {
  const { ctx } = s;
  const n = ctx.createBufferSource();
  n.buffer = s.noise;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 6500;
  const g = ctx.createGain();
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(hp).connect(g).connect(s.out);
  n.start(t, Math.random() * 0.5, dur + 0.02);
}

/** Random numbers that are the same for everyone at this beat of this song. */
function dice(seed: number, beat: number): () => number {
  let a = (seed ^ Math.imul(beat + 1, 0x9e3779b1)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function playBeat(s: Session, t: number, beat: number): void {
  const bar = Math.floor(beat / 4) % FORM.length;
  const inBar = beat % 4;
  const chord = FORM[bar];
  const next = FORM[(bar + 1) % FORM.length];
  const off = t + BEAT * SWING;
  const roll = dice(s.song.seed, beat);

  // Walking bass: root, third, fifth, then a half step into the next root.
  const third = chord.notes.some((n) => (n - chord.root) % 12 === 3) ? 3 : 4;
  bass(s, t, [chord.root, chord.root + third, chord.root + 7, next.root + (next.root > chord.root ? -1 : 1)][inBar]);

  // Comping: a long chord on one, a short one off beat two.
  if (inBar === 0) chord.notes.forEach((n, i) => electricPiano(s, t + i * 0.008, n, 0.06, BEAT * 2.4));
  if (inBar === 2 && roll() < 0.7) chord.notes.forEach((n) => electricPiano(s, off, n, 0.042, BEAT * 0.9));

  // Ride pattern: every beat, with the skip note on two and four.
  brush(s, t, inBar % 2 ? 0.075 : 0.045, inBar % 2 ? 0.11 : 0.06);
  if (inBar % 2) brush(s, off, 0.035, 0.05);

  // Sparse improvised line: rests on every fourth bar.
  if (bar % 4 !== 3) {
    const pick = () => chord.scale[Math.floor(roll() * chord.scale.length)];
    if (roll() < 0.38) electricPiano(s, t, pick(), 0.07, BEAT * 1.3);
    if (roll() < 0.3) electricPiano(s, off, pick(), 0.055, BEAT * 0.8);
  }
}

function schedule(s: Session): void {
  if (s.ctx.state !== "running") return;
  const now = s.ctx.currentTime;
  const zero = now + LEAD_IN - (performance.now() / 1000 - s.song.began);
  if (Math.abs(zero - s.zero) > DRIFT) s.zero = zero;
  // Joining halfway or after a stall: skip ahead instead of playing the missed beats at once.
  s.beat = Math.max(s.beat, 0, Math.ceil((now + 0.05 - s.zero) / BEAT));
  for (; s.zero + s.beat * BEAT < now + LOOKAHEAD; s.beat++) playBeat(s, s.zero + s.beat * BEAT, s.beat);
}

function start(song: Song): void {
  // No sound before the first click or key: this is tried again every frame.
  if ("userActivation" in navigator && !navigator.userActivation.hasBeenActive) return;
  const o = getAudioOut();
  if (!o) return;
  const { ctx, master } = o;
  const out = ctx.createGain();
  out.gain.value = 0;
  // Slightly muffled, like a cabinet speaker.
  const cabinet = ctx.createBiquadFilter();
  cabinet.type = "lowpass";
  cabinet.frequency.value = 5200;
  out.connect(cabinet).connect(master);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s: Session = { song, ctx, out, noise, beat: 0, zero: -Infinity, timer: setInterval(() => schedule(s), TICK_MS) };
  session = s;
  schedule(s);
}

function stop(): void {
  if (!session) return;
  const { ctx, out, timer } = session;
  clearInterval(timer);
  session = null;
  out.gain.cancelScheduledValues(ctx.currentTime);
  out.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
  // Notes already scheduled play into a silent bus, which is then unplugged.
  setTimeout(() => out.disconnect(), 600);
}

export const jukebox = {
  stop,
  /** Call every frame: the song (null: silence), the distance to the jukebox (m) and the music volume setting. */
  update(song: Song | null, distance: number, volume: number): void {
    if (session && session.song !== song) {
      if (song?.seed === session.song.seed) session.song = song; // the same one, after a reconnect
      else stop();
    }
    if (song && !session) start(song);
    if (!session) return;
    const falloff = Math.max(FAR_LEVEL, 1 / (1 + Math.max(0, distance - NEAR) * 0.45));
    session.out.gain.setTargetAtTime(volume * falloff, session.ctx.currentTime, 0.1);
  },
};
