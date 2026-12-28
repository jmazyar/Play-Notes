// audio.js — makes sound with Tone.js (loaded from vendor/tone.js as the global `Tone`).
//
// Instruments:
//   "piano", "violin", "cello", "flute", "trumpet", "harp": recordings of the real instruments
//   (in sounds/…), loaded the first time they are played and used once they are there (the
//   plain synthesizer plays until then);
//   "guitar" and "synth" are made by Tone.js from simple waves: no download, always ready.
import { frequency } from "./music.js";
import { timeline, songLength, beatsOf, barLength, clicks } from "./song.js";

let synth = null; // the plain synthesizer, also played while a recorded instrument loads
let click = null; // the metronome
let guitar = null; // made the first time it is played
let sound = "piano"; // which instrument to use
let tuningA4 = 440; // reference tuning in Hz
let part = null; // the notes scheduled by playSong

// The recorded instruments: notes recorded a few half steps apart (Tone.js fills in those
// between). The piano is the Salamander Grand Piano (CC BY 3.0); the others are from the
// VS Chamber Orchestra Community Edition (public domain). See sounds/*/LICENSE.txt.
// volume: in dB, so that each is about as loud as the piano.
export const RECORDED = {
  piano: { notes: "A1 C2 Ds2 Fs2 A2 C3 Ds3 Fs3 A3 C4 Ds4 Fs4 A4 C5 Ds5 Fs5 A5 C6 Ds6 Fs6 A6 C7", release: 1, volume: 0 },
  violin: { notes: "G3 A3 C4 E4 G4 A4 C5 E5 G5 A5 C6 E6 G6 A6 C7", release: 0.5, volume: -3 },
  cello: { notes: "C2 E2 G2 B2 D3 F3 A3 C4 E4 G4 B4 D5 F5", release: 0.6, volume: -5 },
  trumpet: { notes: "F3 A3 C4 Ds4 F4 G4 As4 D5 F5 A5 C6", release: 0.25, volume: -7.5 },
  flute: { notes: "C4 E4 A4 C5 E5 A5 C6 E6 A6 C7", release: 0.3, volume: -3.5 },
  harp: { notes: "B1 D2 F2 A2 C3 E3 G3 B3 D4 F4 A4 C5 E5 G5 B5 D6 F6 A6 B6 D7 F7", release: 1.5, volume: -12.5 },
};
const recorded = new Map(); // name → { sampler, ready, loading: a promise of true (loaded) or false (failed) }

/** Start loading the recordings of this instrument (if it has them), once; a failed try is tried again next time. */
function loadRecorded(name) {
  const info = RECORDED[name];
  if (!info) return Promise.resolve(true);
  if (recorded.has(name)) return recorded.get(name).loading;
  const entry = { sampler: null, ready: false, loading: null };
  entry.loading = new Promise((resolve) => {
    entry.sampler = new Tone.Sampler({
      urls: Object.fromEntries(info.notes.split(" ").map((n) => [n.replace("s", "#"), `${n}.mp3`])),
      baseUrl: `sounds/${name}/`,
      release: info.release,
      volume: info.volume,
      onload: () => resolve((entry.ready = true)),
      onerror: (error) => {
        console.warn(`The ${name} sound could not be loaded, the synthesizer plays instead:`, error);
        recorded.delete(name); // offline or a broken download: the next time tries again
        entry.sampler.dispose();
        resolve(false);
      },
    }).toDestination();
  });
  recorded.set(name, entry);
  return entry.loading;
}
/** True once this sound can be heard as itself: always for the sounds made from waves. */
export const soundReady = (name) => (RECORDED[name] ? recorded.get(name)?.ready === true : true);
/**
 * Wait (at most `ms`) for this sound's recordings: "ready", "failed" (they could not be
 * loaded) or "slow" (still loading; the synthesizer plays meanwhile).
 */
export async function soundLoaded(name = sound, ms = 3000) {
  if (typeof Tone === "undefined") return "failed";
  const result = await Promise.race([loadRecorded(name), new Promise((r) => setTimeout(() => r("slow"), ms))]);
  return result === "slow" ? "slow" : result ? "ready" : "failed";
}

/** True on iPhone and iPad, where the silent switch also mutes web pages (on older iOS). */
export const isAppleMobile =
  /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Browsers only allow sound after a click or tap, so this runs inside click handlers. */
export async function ensureAudio() {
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
  loadRecorded(sound);
}

/** The names shown in the Sound menu, in its order. */
export const SOUND_NAMES = {
  piano: "Piano",
  violin: "Violin",
  cello: "Cello",
  flute: "Flute",
  trumpet: "Trumpet",
  harp: "Harp",
  guitar: "Guitar",
  synth: "Synthesizer",
};

/**
 * Plucked strings for chords: Tone's PluckSynth plays one note at a time, so a few of them
 * take turns, with the same methods as Tone's other instruments.
 */
export function pluckedStrings(voices = 6) {
  // A pluck starts with random noise, so the same chord can come out twice as loud one time
  // as the next. A soft curve rounds off only the loudest peaks, so a big strum never clips
  // (a compressor reacts too late for a pluck's sudden start).
  const soft = new Tone.WaveShaper((x) => Math.tanh(x), 1024).toDestination();
  soft.oversample = "2x";
  const strings = Array.from({ length: voices }, () => {
    const s = new Tone.PluckSynth({ attackNoise: 1.2, dampening: 3800, resonance: 0.97, release: 1 }).connect(soft);
    s.volume.value = -2;
    return { synth: s, hz: null };
  });
  let next = 0;
  // The string already playing this note, else a silent one, else the one played longest ago
  const free = (hz) => strings.find((s) => s.hz === hz) ?? strings.find((s) => s.hz == null) ?? strings[next++ % voices];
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


/** The instrument to play with now. */
function instrument() {
  if (sound === "guitar") return (guitar ??= pluckedStrings());
  const rec = recorded.get(sound);
  return rec?.ready ? rec.sampler : synth;
}

/** The instrument to play: one of SOUND_NAMES ("piano", "violin", …). */
export function setSound(name) {
  sound = name in SOUND_NAMES ? name : "piano";
  if (typeof Tone !== "undefined") loadRecorded(sound); // ready sooner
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
  await ensureAudio();
  await soundLoaded(sound); // the whole song in the instrument's own sound (a few seconds at most)…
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
  guitar?.releaseAll();
  for (const { sampler } of recorded.values()) sampler.releaseAll();
}
