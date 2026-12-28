// audio.js — makes sound with Tone.js (loaded from vendor/tone.js as the global `Tone`).
//
// Instruments (see INSTRUMENTS below):
//   "piano": recordings of a real grand piano (in sounds/piano), used once they are loaded;
//   the others are made by Tone.js from simple waves, so they need no download and are always
//   ready: electric piano, organ, strings, flute, guitar, music box and a plain synthesizer.
import { frequency } from "./music.js";
import { timeline, songLength, beatsOf, barLength, clicks } from "./song.js";

let synth = null; // the plain synthesizer, also used while the piano recordings load
let piano = null;
let click = null; // the metronome
const made = new Map(); // the other instruments, made the first time they are played
let pianoReady = false;
let sound = "piano"; // which instrument to use
let tuningA4 = 440; // reference tuning in Hz
let part = null; // the notes scheduled by playSong

// The piano was recorded every 3 half steps (A, C, D♯, F♯); Tone.js fills in the notes between.
const SAMPLES = {};
for (let octave = 1; octave <= 7; octave++) {
  for (const name of ["A", "C", "Ds", "Fs"]) {
    const note = `${name}${octave}`;
    if ((octave === 1 && name !== "A") || (octave === 7 && name !== "C")) continue;
    SAMPLES[note.replace("s", "#")] = `${note}.mp3`;
  }
}

/** True on iPhone and iPad, where the silent switch also mutes web pages (on older iOS). */
export const isAppleMobile =
  /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Browsers only allow sound after a click or tap, so this runs inside click handlers. */
async function ensureAudio() {
  // Newer Safari: play like a music app, even when the silent switch is on.
  if (navigator.audioSession) navigator.audioSession.type = "playback";
  if (Tone.getContext().state !== "running") await Tone.start();
  if (!synth) {
    synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.005, decay: 0.3, sustain: 0.4, release: 0.8 },
    }).toDestination();
    synth.volume.value = -8;
  }
  if (!click) {
    click = new Tone.Synth({
      oscillator: { type: "square" },
      envelope: { attack: 0.001, decay: 0.04, sustain: 0, release: 0.02 },
    }).toDestination();
    click.volume.value = -14;
  }
  if (!piano) {
    piano = new Tone.Sampler({
      urls: SAMPLES,
      baseUrl: "sounds/piano/",
      release: 1,
      onload: () => (pianoReady = true),
      onerror: (e) => console.warn("Piano sound not available, using the synthesizer:", e),
    }).toDestination();
  }
}

/**
 * The instruments made from waves. Each makes something with Tone's instrument methods
 * (triggerAttack, triggerRelease, triggerAttackRelease, releaseAll) that takes several
 * notes at once (chords).
 */
const INSTRUMENTS = {
  // Electric piano: FM, a bell-like attack that softens (like a Rhodes)
  epiano: () => {
    const p = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3,
      modulationIndex: 2.5,
      oscillator: { type: "sine" },
      modulation: { type: "sine" },
      envelope: { attack: 0.002, decay: 1.6, sustain: 0.15, release: 0.9 },
      modulationEnvelope: { attack: 0.002, decay: 0.4, sustain: 0.1, release: 0.5 },
    });
    p.volume.value = -10;
    return p;
  },
  // Organ: steady pipes (a tone and its overtones) that sound as long as the key is held
  organ: () => {
    const p = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "custom", partials: [1, 0.6, 0.35, 0.25, 0, 0.15, 0, 0.1] },
      envelope: { attack: 0.01, decay: 0.05, sustain: 1, release: 0.12 },
    });
    p.volume.value = -22;
    return p;
  },
  // Strings: several slightly detuned saws, softened by a filter, slow to start and to fade
  strings: () => {
    const filter = new Tone.Filter(1800, "lowpass").toDestination();
    const p = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "fatsawtooth", count: 3, spread: 18 },
      envelope: { attack: 0.18, decay: 0.3, sustain: 0.85, release: 1.1 },
    });
    p.volume.value = -20;
    p.connect(filter);
    return { inst: p };
  },
  // Violin: one bright bowed string (a saw wave), the ring of the wooden body (a boost
  // around 2.5 kHz, the top softened), a slower bow start and a singing vibrato
  violin: () => {
    const vibrato = new Tone.Vibrato(5.5, 0.1).toDestination();
    const top = new Tone.Filter(4200, "lowpass").connect(vibrato);
    const body = new Tone.Filter({ type: "peaking", frequency: 2500, Q: 1.2, gain: 6 }).connect(top);
    const p = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "sawtooth" },
      envelope: { attack: 0.09, decay: 0.2, sustain: 0.85, release: 0.35 },
    });
    p.volume.value = -22;
    p.connect(body);
    return { inst: p };
  },
  // Cello: the same bowed string, but warmer: the body rings lower (around 400 Hz), the
  // top is softer, the bow starts more slowly and the vibrato is wider and slower
  cello: () => {
    const vibrato = new Tone.Vibrato(4.8, 0.12).toDestination();
    const top = new Tone.Filter(2400, "lowpass").connect(vibrato);
    const body = new Tone.Filter({ type: "peaking", frequency: 400, Q: 1, gain: 5 }).connect(top);
    const p = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "sawtooth" },
      envelope: { attack: 0.14, decay: 0.25, sustain: 0.85, release: 0.45 },
    });
    p.volume.value = -23;
    p.connect(body);
    return { inst: p };
  },
  // Flute: an almost pure tone, a soft start and a little vibrato
  flute: () => {
    const vibrato = new Tone.Vibrato(5, 0.08).toDestination();
    const p = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "custom", partials: [1, 0.12, 0.04] },
      envelope: { attack: 0.06, decay: 0.1, sustain: 0.9, release: 0.25 },
    });
    p.volume.value = -24;
    p.connect(vibrato);
    return { inst: p };
  },
  // Trumpet: a buzzing brass tone that brightens as the note starts (the filter opens), then settles
  trumpet: () => {
    const p = new Tone.PolySynth(Tone.MonoSynth, {
      oscillator: { type: "sawtooth" },
      filter: { type: "lowpass", Q: 2, rolloff: -24 },
      envelope: { attack: 0.03, decay: 0.15, sustain: 0.8, release: 0.15 },
      filterEnvelope: { attack: 0.04, decay: 0.25, sustain: 0.55, release: 0.2, baseFrequency: 350, octaves: 3.2 },
    });
    p.volume.value = -21;
    return p;
  },
  // Harp: a soft pluck, rounder than a guitar's, that rings on for a long time
  harp: () => {
    const p = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "custom", partials: [1, 0.45, 0.18, 0.08, 0.03] },
      envelope: { attack: 0.003, decay: 2.6, sustain: 0, release: 2.6 },
    });
    p.volume.value = -17;
    return p;
  },
  // Guitar: a plucked string (Karplus–Strong), one per note so chords ring together
  guitar: () => pluckedStrings(),
  // Music box: a high, glassy ping that dies away
  musicbox: () => {
    const p = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 7,
      modulationIndex: 4,
      oscillator: { type: "sine" },
      envelope: { attack: 0.001, decay: 1.4, sustain: 0, release: 1.4 },
      modulationEnvelope: { attack: 0.001, decay: 0.25, sustain: 0, release: 0.3 },
    });
    p.volume.value = -10;
    return p;
  },
};
/** The names shown in the Sound menu, in its order. */
export const SOUND_NAMES = {
  piano: "Piano",
  epiano: "Electric piano",
  organ: "Organ",
  strings: "Strings",
  violin: "Violin",
  cello: "Cello",
  flute: "Flute",
  trumpet: "Trumpet",
  harp: "Harp",
  guitar: "Guitar",
  musicbox: "Music box",
  synth: "Synthesizer",
};

/**
 * Plucked strings for chords: Tone's PluckSynth plays one note at a time, so a few of them
 * take turns, with the same methods as Tone's other instruments.
 */
function pluckedStrings(voices = 6) {
  const strings = Array.from({ length: voices }, () => {
    const s = new Tone.PluckSynth({ attackNoise: 1.2, dampening: 3800, resonance: 0.97, release: 1 }).toDestination();
    s.volume.value = -4;
    return { synth: s, hz: null };
  });
  let next = 0;
  const free = (hz) => strings.find((s) => s.hz === hz) ?? strings[next++ % voices];
  return {
    triggerAttack(hzs, time) {
      for (const hz of [].concat(hzs)) {
        const s = free(hz);
        s.hz = hz;
        s.synth.triggerAttack(hz, time);
      }
    },
    triggerRelease(hzs, time) {
      for (const hz of [].concat(hzs)) {
        const s = strings.find((x) => x.hz === hz);
        if (!s) continue;
        s.synth.triggerRelease(time);
        s.hz = null;
      }
    },
    triggerAttackRelease(hzs, seconds, time) {
      const at = time ?? Tone.now();
      this.triggerAttack(hzs, at);
      this.triggerRelease(hzs, at + seconds);
    },
    releaseAll() {
      for (const s of strings) {
        if (s.hz == null) continue;
        s.synth.triggerRelease();
        s.hz = null;
      }
    },
  };
}

/** A new instrument made from waves (one of INSTRUMENTS), connected to the speakers. */
export function makeInstrument(name) {
  const built = INSTRUMENTS[name]();
  // A PolySynth goes straight to the speakers; the others connected themselves (filter, vibrato).
  const inst = built.inst ?? built;
  if (!built.inst && inst.toDestination) inst.toDestination();
  return inst;
}

/** The instrument to play with now. */
function instrument() {
  if (sound === "piano") return pianoReady ? piano : synth;
  if (!INSTRUMENTS[sound]) return synth;
  if (!made.has(sound)) made.set(sound, makeInstrument(sound));
  return made.get(sound);
}

/** The instrument to play: one of SOUND_NAMES ("piano", "organ", …). */
export function setSound(name) {
  sound = name in SOUND_NAMES ? name : "piano";
}

/** Set the reference tuning (A4 = 440 Hz by default). */
export function setTuning(a4) {
  tuningA4 = a4;
}

// We turn notes into Hz ourselves (see frequency() in music.js),
// so the tuning setting is respected by both instruments.
const toHz = (notes) => notes.map((n) => frequency(n, tuningA4));

/** Play one note, or an array of notes together (a chord), right now. */
export async function playNote(notes, seconds = 0.6) {
  await ensureAudio();
  instrument().triggerAttackRelease(toHz([].concat(notes)), seconds);
}

// Notes held down on the piano, like a real one: the sound starts when a key goes down,
// rings while it is held, and fades away when the key is let go.
const held = new Map(); // key id → { press, released, inst, hz }
let presses = 0;

/** Start a note and keep it sounding until noteOff(id). */
export async function noteOn(id, note) {
  noteOff(id);
  const press = { id: ++presses, released: false };
  held.set(id, press);
  await ensureAudio();
  if (held.get(id) !== press) return; // the key was pressed again meanwhile
  const [hz] = toHz([note]);
  const inst = instrument();
  if (press.released) {
    // A quick tap that ended before the sound was ready: still play a short note.
    held.delete(id);
    inst.triggerAttackRelease(hz, 0.4);
    return;
  }
  inst.triggerAttack(hz);
  Object.assign(press, { inst, hz });
}

/** Let go of a note started with noteOn: it fades out like a released piano key. */
export function noteOff(id) {
  const press = held.get(id);
  if (!press) return;
  if (!press.inst) return void (press.released = true); // the sound has not started yet
  held.delete(id);
  press.inst.triggerRelease(press.hz);
}

let playId = 0; // goes up on every stop, so a play that is still starting knows it was stopped

/**
 * Play a song (see song.js): all parts together.
 *   from, to:  play only this part of it, in beats (default: all of it)
 *   loop:      start again at `from` when `to` is reached, until stopped
 *   metronome: click on every beat, louder on the first beat of each bar
 *   countIn:   click one bar before the music starts, to get the tempo
 *   mute:      parts (by index) not to play: the hand you play yourself
 * onCount(n) shows the count-in: 1, 2, 3… with each click, and null when the music starts.
 * onStep(index) runs when each moment of the song's timeline starts, so the screen can
 * highlight it; onDone() runs at the end (not when stopped, and never when looping).
 */
export async function playSong(song, { bpm = 100, from = 0, to = songLength(song), loop = false, metronome = false, countIn = false, mute = [], onCount, onStep, onDone } = {}) {
  stop();
  const mine = playId;
  await ensureAudio(); // the piano sounds may still be loading…
  if (mine !== playId) return; // …and Stop (or another Play) was pressed meanwhile
  const beat = 60 / bpm; // seconds per quarter note
  // Count-in: one full bar, plus the part of a bar before `from` when it starts mid-bar
  // (a pickup): "1 2 3 4 | 1" and then the "Oh when the" of the Saints on 2 3 4.
  const bar = barLength(song);
  const intoBar = (((from - (song.pickup || 0)) % bar) + bar) % bar;
  const lead = countIn ? bar + intoBar : 0; // beats of count-in before the music
  const at = (t) => (lead + t - from) * beat; // seconds after the start

  const events = [];
  let count = 0;
  if (countIn) {
    for (const c of clicks(song, from - lead, from)) {
      count = c.accent ? 1 : count + 1; // "1 2 3 4": a new bar starts at 1
      events.push({ time: at(c.time), accent: c.accent, isClick: true, count });
    }
  }
  if (metronome) for (const c of clicks(song, from, to)) events.push({ time: at(c.time), accent: c.accent, isClick: true });
  timeline(song).forEach((step, index) => {
    if (step.time >= from - 1e-9 && step.time < to - 1e-9) events.push({ time: at(step.time), index, step });
  });

  // Sounds are planned a little ahead of time; the screen follows when they are heard.
  // (Not with Tone's Draw: it skips anything late, in a hidden tab or a busy moment, and
  // then the end of the song or of the count-in would never be shown.)
  const later = (time, show) =>
    setTimeout(() => mine === playId && show(), Math.max(0, (time - Tone.getContext().currentTime) * 1000));

  const transport = Tone.getTransport();
  let counting = countIn;
  part = new Tone.Part((time, { index, step, isClick, accent, count }) => {
    if (isClick) {
      if (count) later(time, () => onCount?.(count));
      return click.triggerAttackRelease(accent ? 1760 : 1175, 0.03, time);
    }
    if (counting) {
      counting = false;
      later(time, () => onCount?.(null));
    }
    for (const { event, part: p } of step.items) {
      if (mute.includes(p)) continue;
      // A note may not ring on past the end of the loop.
      const length = Math.min(beatsOf(event), to - step.time) * beat * 0.95;
      if (event.notes.length) instrument().triggerAttackRelease(toHz(event.notes), length, time);
    }
    later(time, () => onStep?.(index));
  }, events).start(0);

  // Looping, the transport jumps back to the loop's start (the count-in is only heard once),
  // so it never reaches the end planned below. Looping can be switched while it plays (setLoop).
  transport.loopStart = at(from);
  transport.loopEnd = at(to);
  transport.loop = loop;
  transport.scheduleOnce((time) => {
    later(time, () => {
      stop();
      onDone?.();
    });
  }, at(to) + 0.3);
  transport.start("+0.05");
}

/** Repeat what is playing now again and again (true), or let it end (false). */
export function setLoop(on) {
  if (part && typeof Tone !== "undefined") Tone.getTransport().loop = on;
}

/** Stop playing. Notes planned for later are cancelled too. */
export function stop() {
  playId++; // highlights and counts planned but not shown yet are dropped (see `later`)
  if (typeof Tone === "undefined") return;
  const transport = Tone.getTransport();
  transport.stop();
  transport.cancel();
  transport.loop = false;
  part?.dispose();
  part = null;
  synth?.releaseAll();
  piano?.releaseAll();
  for (const inst of made.values()) inst.releaseAll();
}
