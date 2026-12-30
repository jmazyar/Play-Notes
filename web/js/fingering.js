// fingering.js — for the flute and trumpet sounds: a fingering chart above the instrument.
// It shows how to play the note just played, the next one to practise, or the one sounding
// while the staff plays (piano.js tells which with a "noteshown" event). The small drawings
// on each note of the flute and trumpet (see piano.js) come from here too.
import { $, state } from "./app.js";
import { allNotes } from "./song.js";
import { toMidi } from "./music.js";

const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLATS = { 1: "D♭", 3: "E♭", 6: "G♭", 8: "A♭", 10: "B♭" };
const nameOf = (midi) => {
  const octave = Math.floor(midi / 12) - 1, pc = midi % 12;
  return FLATS[pc] ? `${NAMES[pc]}${octave} / ${FLATS[pc]}${octave}` : `${NAMES[pc]}${octave}`;
};

// Trumpet: the valves pressed for each note, as the note is written for trumpet (what a
// B♭ trumpet player reads, or a C trumpet's own pitch), F♯3 to D6.
// "" is open (no valves); the same fingering in another octave comes from the overtones.
const TRUMPET = {
  54: "123", 55: "13", 56: "23", 57: "12", 58: "1", 59: "2", // F♯3 … B3
  60: "", 61: "123", 62: "13", 63: "23", 64: "12", 65: "1", 66: "2", 67: "", // C4 … G4
  68: "23", 69: "12", 70: "1", 71: "2", 72: "", // G♯4 … C5
  73: "12", 74: "1", 75: "2", 76: "", 77: "1", 78: "2", 79: "", // C♯5 … G5
  80: "23", 81: "12", 82: "1", 83: "2", 84: "", // G♯5 … C6
  85: "12", 86: "1", // C♯6, D6
};

// Flute (Boehm system, with a B footjoint for the low B): the keys closed for each note, B3 to C7.
// T thumb (Tb: the thumb on the B♭ lever), L1–L3 left fingers, Gs left little finger (G♯ key),
// R1–R3 right fingers, Eb right little finger (D♯ key), Cs, C and B the low C♯, C and B keys,
// Tr1 and Tr2 the trill keys.
// From the Woodwind Fingering Guide (wfg.woodwind.org), checked against the UNSW flute
// acoustics pages; where they differ (A♯6, B6), the guide's first fingering.
const FLUTE = Object.fromEntries(
  Object.entries({
  59: "T L1 L2 L3 R1 R2 R3 B", // B3 (B footjoint)
  60: "T L1 L2 L3 R1 R2 R3 C", // C4
  61: "T L1 L2 L3 R1 R2 R3 Cs", // C#4
  62: "T L1 L2 L3 R1 R2 R3", // D4
  63: "T L1 L2 L3 R1 R2 R3 Eb", // D#4
  64: "T L1 L2 L3 R1 R2 Eb", // E4
  65: "T L1 L2 L3 R1 Eb", // F4
  66: "T L1 L2 L3 R3 Eb", // F#4
  67: "T L1 L2 L3 Eb", // G4
  68: "T L1 L2 L3 Gs Eb", // G#4
  69: "T L1 L2 Eb", // A4
  70: "Tb L1 Eb", // A#4
  71: "T L1 Eb", // B4
  72: "L1 Eb", // C5
  73: "Eb", // C#5
  74: "T L2 L3 R1 R2 R3", // D5
  75: "T L2 L3 R1 R2 R3 Eb", // D#5
  76: "T L1 L2 L3 R1 R2 Eb", // E5
  77: "T L1 L2 L3 R1 Eb", // F5
  78: "T L1 L2 L3 R3 Eb", // F#5
  79: "T L1 L2 L3 Eb", // G5
  80: "T L1 L2 L3 Gs Eb", // G#5
  81: "T L1 L2 Eb", // A5
  82: "Tb L1 Eb", // A#5
  83: "T L1 Eb", // B5
  84: "L1 Eb", // C6
  85: "Eb", // C#6
  86: "T L2 L3 Eb", // D6
  87: "T L1 L2 L3 Gs R1 R2 R3 Eb", // D#6
  88: "T L1 L2 R1 R2 Eb", // E6
  89: "T L1 L3 R1 Eb", // F6
  90: "T L1 L3 R3 Eb", // F#6
  91: "L1 L2 L3 Eb", // G6
  92: "L2 L3 Gs Eb", // G#6
  93: "T L2 R1 Eb", // A6
  94: "T R1 Tr1", // A#6
  95: "T L1 L3 Tr2", // B6
  96: "L1 L2 L3 Gs R1", // C7
  }).map(([midi, keys]) => [midi, keys.split(" ")])
);

const CHARTS = {
  trumpet: { name: "Trumpet", fingering: (midi) => TRUMPET[midi], range: "F♯3 to D6", draw: drawValves },
  flute: { name: "Flute", fingering: (midi) => FLUTE[midi], range: "B3 to C7", draw: drawFlute },
};

let chart = null; // the chart shown, or null for the other sounds
let shown = null; // the note it shows

/** The three valves, pressed ones filled. */
function drawValves(valves) {
  const caption = valves ? valveWords(valves).replace("v", "V") : "Open: no valves";
  return `<div class="valves" role="img" aria-label="${caption}">${[1, 2, 3]
    .map((v) => `<span class="valve${valves.includes(v) ? " down" : ""}">${v}</span>`)
    .join("")}</div><span class="fingering-caption">${caption}</span>`;
}

/** The flute's closed keys in words: "thumb, left 1 2 3, E♭ key". */
function fluteWords(keys) {
  const has = (k) => keys.includes(k);
  const fingers = (hand, h) => {
    const down = [1, 2, 3].filter((n) => has(h + n));
    return down.length ? `${hand} ${down.join(" ")}` : "";
  };
  const said = [
    has("T") ? "thumb" : has("Tb") ? "thumb on B♭" : "",
    fingers("left", "L"),
    has("Gs") ? "G♯ key" : "",
    fingers("right", "R"),
    has("Eb") ? "E♭ key" : "",
    has("Cs") ? "low C♯ key" : "",
    has("C") ? "low C key" : "",
    has("B") ? "low B key" : "",
    has("Tr1") || has("Tr2") ? `trill key${has("Tr1") && has("Tr2") ? "s 1 + 2" : has("Tr1") ? " 1" : " 2"}` : "",
  ].filter(Boolean);
  return said.length ? said.join(", ") : "all open";
}
const valveWords = (valves) => (valves ? `valve${valves.length > 1 ? "s" : ""} ${valves.split("").join(" + ")}` : "open");

/** The flute's holes and keys, as seen from the player: left hand, then right hand. */
function drawFlute(keys) {
  const has = (k) => keys.includes(k);
  const hole = (k, label) => `<span class="hole${has(k) ? " down" : ""}" title="${label}"></span>`;
  const key = (k, label, text = "") => `<span class="flute-key${has(k) ? " down" : ""}" title="${label}">${text}</span>`;
  const thumb = has("Tb")
    ? `<span class="flute-key thumb down" title="Left thumb on the B♭ lever">B♭</span>`
    : `<span class="flute-key thumb${has("T") ? " down" : ""}" title="Left thumb"></span>`;
  const caption = fluteWords(keys);
  return `<div class="flute" role="img" aria-label="${caption}">
      <span class="flute-hand">${thumb}${hole("L1", "Left index")}${hole("L2", "Left middle")}${hole("L3", "Left ring")}${key("Gs", "G♯ key (left little finger)")}</span>
      <span class="flute-hand">${hole("R1", "Right index")}${key("Tr1", "Trill key 1", "")}${hole("R2", "Right middle")}${key("Tr2", "Trill key 2", "")}${hole("R3", "Right ring")}${key("Eb", "E♭ key (right little finger)")}${key("Cs", "Low C♯ key")}${key("C", "Low C key")}${key("B", "Low B key")}</span>
    </div><span class="fingering-caption">${caption[0].toUpperCase() + caption.slice(1)}</span>`;
}

/**
 * The small drawing on a note of the flute or trumpet picture (piano.js): { html, words },
 * or null outside its range. Trumpet: its three valves. Flute: the thumb, the left hand's
 * three holes, the right hand's three, and a dot for any little-finger or trill key.
 */
export function miniFingering(sound, midi) {
  if (sound === "trumpet") {
    const valves = TRUMPET[midi];
    if (valves == null) return null;
    const html = [1, 2, 3].map((v) => `<i class="${valves.includes(v) ? "down" : ""}"></i>`).join("");
    return { html, words: valveWords(valves) };
  }
  if (sound === "flute") {
    const keys = FLUTE[midi];
    if (!keys) return null;
    const dot = (on, extra = "") => `<i class="${[on ? "down" : "", extra].join(" ").trim()}"></i>`;
    const has = (k) => keys.includes(k);
    const html =
      dot(has("T") || has("Tb"), has("Tb") ? "thumb bflat" : "thumb") +
      ["L1", "L2", "L3"].map((k) => dot(has(k))).join("") +
      `<b></b>` + // between the hands
      ["R1", "R2", "R3"].map((k) => dot(has(k))).join("") +
      dot(["Gs", "Eb", "Cs", "C", "B", "Tr1", "Tr2"].some(has), "little");
    return { html, words: fluteWords(keys) };
  }
  return null;
}

function show(midi) {
  if (!chart || midi == null) return;
  shown = midi;
  const fingering = chart.fingering(midi);
  $("#fingering").innerHTML =
    `<span class="fingering-note">${nameOf(midi)}</span>` +
    (fingering == null ? `<span class="fingering-message">Not on a ${chart.name.toLowerCase()}: it plays ${chart.range}.</span>` : chart.draw(fingering));
}

/** Show the chart for this sound (flute, trumpet), or hide it for the others. */
export function showFingeringFor(sound) {
  chart = CHARTS[sound] ?? null;
  $("#fingering").hidden = !chart;
  if (chart) show(shown ?? firstNote());
}

/** A new song: the chart starts at its first note. */
export function showFingeringFromStart() {
  shown = null;
  if (chart) show(firstNote());
}

function firstNote() {
  const first = allNotes(state.song)[0];
  return first ? toMidi(first) : 60;
}

export function setUpFingering() {
  $("#piano").addEventListener("noteshown", (e) => show(e.detail));
}

export const FINGERINGS = { TRUMPET, FLUTE }; // for the tests
