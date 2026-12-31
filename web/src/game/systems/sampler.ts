// The recorded sounds: one file with every take in it, cut and packed by sounds/build.py.

import clips from "./clips.json";

export type Voice = keyof typeof clips;

/** An MP3. Not called that, because download managers steal requests for .mp3 from the browser. */
const FILE = "/sounds/room.pack";
/** Where the sync pulse at the start of the file was written (s). Decoders move it a little. */
const PULSE_AT = 0.1;

let data: AudioBuffer | null = null;
let loading: Promise<void> | null = null;
/** Seconds this decoder added in front. */
let shift = 0;

/** Safe before the first click: decoding needs no running AudioContext. */
export function loadSounds(): Promise<void> {
  loading ??= fetch(FILE)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${FILE}: ${r.status}`))))
    .then((bytes) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes))
    .then((buffer) => {
      const x = buffer.getChannelData(0);
      const pulse = x.findIndex((v) => Math.abs(v) > 0.45);
      shift = pulse < 0 ? 0 : pulse / buffer.sampleRate - PULSE_AT;
      data = buffer;
    })
    .catch((e) => {
      loading = null; // tried again with the next game
      console.warn("Sounds didn't load", e);
    });
  return loading;
}

export type Take = {
  /** Context time in seconds. */
  when: number;
  gain: number;
  pan?: number;
  /** Playback speed: below 1 sounds bigger and heavier. */
  rate?: number;
  /** Low-pass in Hz, for soft or muffled hits. */
  cutoff?: number;
};

const last = new Map<Voice, number>();

/** Plays one of the takes of `voice`, never the same one twice in a row. False if there is nothing to play yet. */
export function playTake(ctx: BaseAudioContext, dest: AudioNode, voice: Voice, { when, gain, pan = 0, rate = 1, cutoff = 20000 }: Take): boolean {
  if (!data) return false;
  const takes = clips[voice];
  let i = Math.floor(Math.random() * takes.length);
  if (takes.length > 1 && i === last.get(voice)) i = (i + 1) % takes.length;
  last.set(voice, i);
  const [start, length] = takes[i];

  const src = ctx.createBufferSource();
  src.buffer = data;
  src.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
  const level = ctx.createGain();
  level.gain.value = gain;
  let end: AudioNode = src;
  if (cutoff < 16000) {
    const soften = ctx.createBiquadFilter();
    soften.type = "lowpass";
    soften.frequency.value = Math.max(80, cutoff);
    soften.Q.value = 0.5;
    end = src.connect(soften);
  }
  end = end.connect(level);
  if (pan !== 0) {
    const side = ctx.createStereoPanner();
    side.pan.value = Math.max(-1, Math.min(1, pan));
    end = end.connect(side);
  }
  end.connect(dest);
  src.start(when, start + shift, length);
  return true;
}
