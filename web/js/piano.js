// piano.js — the instrument under the staff, to click, tap, or play with the computer keyboard:
// piano keys, or for some sounds a picture of that instrument that plays the same way (a
// guitar's fretboard, a violin's or cello's strings, a harp, the flute's and trumpet's notes
// with how to finger each). Each note is a button with data-midi; on a fretboard one note
// can be in several places, and all of them light up.

const BLACK = new Set([1, 3, 6, 8, 10]); // pitch classes of black keys (C#, D#, F#, G#, A#)
const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

// Computer keyboard → semitones above the base C (like a piano: the home row is white keys).
const KEYMAP = {
  a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, z: 8, h: 9, u: 10, j: 11,
  k: 12, o: 13, l: 14, p: 15, ";": 16, "ö": 16,
};

// The strings of the fingerboards, highest first (as in guitar tablature), as MIDI numbers.
// frets: how many places up each string there are at least, and at most when a song needs more.
const FINGERBOARDS = {
  guitar: { strings: [64, 59, 55, 50, 45, 40], fretted: true, frets: 12, most: 22 }, // E4 B3 G3 D3 A2 E2
  violin: { strings: [76, 69, 62, 55], fretted: false, frets: 12, most: 17 }, // E5 A4 D4 G3
  cello: { strings: [57, 50, 43, 36], fretted: false, frets: 12, most: 29 }, // A3 D3 G2 C2 (up to D6 in thumb position)
};
// Wind instruments: one button for each note they play, low to high, with its fingering drawn on it.
const WINDS = {
  trumpet: { from: 54, to: 86 }, // F♯3 to D6
  flute: { from: 59, to: 96 }, // B3 (a B footjoint) to C7
};
/** The drawing for each sound: piano keys unless the instrument has its own. */
export const LAYOUT_OF = { guitar: "guitar", violin: "violin", cello: "cello", harp: "harp", trumpet: "trumpet", flute: "flute" };
const noteName = (midi) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

/**
 * Build a piano inside `element`.
 *   from, to: MIDI numbers of the lowest and highest key (48 = C3, 84 = C6)
 *   onPress(midi): called when a key goes down
 *   onRelease(midi): called when it is let go (so the sound can fade, like a real piano)
 *   fingering(layout, midi): the small drawing on a wind instrument's note: { html, words }
 * Returns an object to light up keys and mark scale notes.
 */
export function createPiano(element, { from = 48, to = 84, onPress, onRelease, fingering }) {
  element.classList.add("piano", "layout-keys");
  let wanted = "keys"; // the instrument asked for: "keys" (piano), "harp", a fingerboard ("guitar", "violin", "cello") or a wind ("trumpet", "flute")
  let layout = "keys"; // the one drawn: piano keys instead of a fingerboard the song does not fit on
  const keys = new Map(); // midi → its buttons (one on a piano, several on a fretboard)
  // Which key each pointer (mouse, finger, pen) holds down: pointer id → midi, or null.
  const pointers = new Map();
  const down = new Map(); // midi → how many fingers/keys hold it
  let range = null; // { from, to } of the notes the instrument should have (see fit)
  let built = null; // what was drawn for it, to draw again only when that changes
  let songLow = null, songHigh = null; // the lowest and highest notes played on it: a fingerboard reaches up to them
  let scale = null; // the scale marked on the keys (marked again when the keys are made again)
  let hinted = null; // the keys shown as the next to play
  /** Tell who wants to know (the fingering chart) which note is being played or shown. */
  const shown = (midi) => element.dispatchEvent(new CustomEvent("noteshown", { detail: midi }));

  /** What to draw for notes `low` to `high`: the keys (or harp strings) from a C to a C; on a
   *  fingerboard, how many places up the strings go (far enough for the song's highest note). */
  function plan(low, high) {
    const board = FINGERBOARDS[layout];
    if (WINDS[layout]) return { key: layout }; // always its whole range
    if (!board) return { key: `${layout} ${low} ${high}` };
    const frets = Math.min(board.most, Math.max(board.frets, (songHigh ?? 0) - board.strings[0]));
    return { key: `${layout} ${frets}`, frets };
  }
  /** The instrument asked for, unless the song has notes it cannot play: then the piano keys. */
  function fitting() {
    if (songLow == null) return wanted;
    const board = FINGERBOARDS[wanted], wind = WINDS[wanted];
    if (board) return songLow >= Math.min(...board.strings) && songHigh <= board.strings[0] + board.most ? wanted : "keys";
    if (wind) return songLow >= wind.from && songHigh <= wind.to ? wanted : "keys";
    return wanted;
  }
  /** Draw the instrument for the notes `low` to `high` (MIDI numbers), in place of what is there. */
  function build(low, high) {
    range = { from: low, to: high };
    const drawn = plan(low, high);
    built = drawn.key;
    element.innerHTML = "";
    keys.clear();
    if (FINGERBOARDS[layout]) buildFingerboard(FINGERBOARDS[layout], drawn.frets);
    else if (WINDS[layout]) buildWind(WINDS[layout]);
    else buildKeys(low, high);
    for (const midi of down.keys()) for (const key of keys.get(midi) ?? []) key.classList.add("active"); // still held down
    if (scale) markScale(...scale);
    if (hinted) showHint(hinted, false);
  }
  /** One more button for `midi`. */
  function addKey(midi, key) {
    if (!keys.has(midi)) keys.set(midi, []);
    keys.get(midi).push(key);
    element.appendChild(key);
  }

  // Piano keys, and the harp: its strings stand where the keys would be (sharps and flats
  // are the thin strings between), longest at the low end.
  function buildKeys(low, high) {
    let whiteKeys = 0;
    for (let midi = low; midi <= high; midi++) if (!BLACK.has(midi % 12)) whiteKeys++;
    element.style.setProperty("--white-keys", whiteKeys); // used by the CSS for key sizes
    for (let midi = low; midi <= high; midi++) {
      const key = makeKey(midi);
      // A harp string's length: from the whole height down to half of it, low to high
      if (layout === "harp") key.style.setProperty("--length", (1 - (0.5 * (midi - low)) / Math.max(1, high - low)).toFixed(3));
      addKey(midi, key);
    }
  }

  // A fingerboard: a row of places for each string (the open string first), lower notes
  // further down; frets (on a guitar) between the places, and the dots that help to count them.
  function buildFingerboard(board, frets) {
    element.style.setProperty("--places", frets + 1);
    element.style.setProperty("--strings", board.strings.length);
    board.strings.forEach((open, row) => {
      const name = document.createElement("span");
      name.className = "string-name";
      name.textContent = NAMES[open % 12];
      element.appendChild(name);
      for (let fret = 0; fret <= frets; fret++) {
        const midi = open + fret;
        const key = makeKey(midi, true);
        const where = fret === 0 ? "open string" : `${board.fretted ? "fret" : "place"} ${fret}`;
        key.setAttribute("aria-label", `${noteName(midi)}, ${NAMES[open % 12]} string, ${where}`);
        key.classList.add(fret === 0 ? "open" : "place");
        key.style.setProperty("--thickness", `${1 + row * 0.5}px`); // the low strings are thicker
        addKey(midi, key);
      }
    });
    if (!board.fretted) return;
    element.appendChild(document.createElement("span")); // under the string names
    for (let fret = 0; fret <= frets; fret++) {
      const mark = document.createElement("span");
      mark.className = "fret-mark";
      mark.textContent = fret % 12 === 0 && fret ? "••" : [3, 5, 7, 9].includes(fret % 12) ? "•" : "";
      element.appendChild(mark);
    }
  }

  // A wind instrument: each note it plays, low to high, with how to finger it; sharps and
  // flats a shade darker, like a piano's black keys.
  function buildWind({ from: low, to: high }) {
    element.style.setProperty("--notes", high - low + 1);
    for (let midi = low; midi <= high; midi++) {
      const key = makeKey(midi, true);
      key.className = `key note${BLACK.has(midi % 12) ? " sharp" : ""}`;
      const drawn = fingering?.(layout, midi);
      key.innerHTML = `<span class="label">${noteName(midi)}</span><span class="mini" aria-hidden="true">${drawn?.html ?? ""}</span>`;
      if (drawn) key.setAttribute("aria-label", `${noteName(midi)}, ${drawn.words}`);
      addKey(midi, key);
    }
  }

  function makeKey(midi, onBoard = false) {
    const pc = midi % 12;
    const key = document.createElement("button");
    key.type = "button";
    key.className = onBoard ? "key spot" : BLACK.has(pc) ? "key black" : "key white";
    key.dataset.midi = midi;
    const octave = Math.floor(midi / 12) - 1;
    key.setAttribute("aria-label", noteName(midi));
    if (onBoard) key.innerHTML = `<span class="label">${NAMES[pc]}</span>`;
    else if (!BLACK.has(pc)) key.innerHTML = `<span class="label">${NAMES[pc]}${pc === 0 ? octave : ""}</span>`;
    if (!BLACK.has(pc)) key.dataset.letter = NAMES[pc][0]; // for colouring the notes by letter
    key.addEventListener("pointerdown", (event) => {
      if (event.button > 0) return; // only the main mouse button
      event.preventDefault();
      // Touch screens "capture" the finger on the first key; let go of that so sliding works.
      if (key.hasPointerCapture(event.pointerId)) key.releasePointerCapture(event.pointerId);
      pointerDown(event.pointerId, midi);
    });
    // Sliding over the keys with the button (or finger) down plays each one: a glissando.
    key.addEventListener("pointerenter", (event) => {
      if (pointers.has(event.pointerId)) pointerDown(event.pointerId, midi);
    });
    key.addEventListener("pointerleave", (event) => {
      if (pointers.get(event.pointerId) === midi) {
        release(midi);
        pointers.set(event.pointerId, null); // still down, but between keys
      }
    });
    return key;
  }

  function markScale(pitchClasses, rootPc) {
    scale = [pitchClasses, rootPc];
    for (const [midi, buttons] of keys) {
      const pc = midi % 12;
      for (const key of buttons) {
        key.classList.toggle("in-scale", pitchClasses.has(pc) && pc !== rootPc);
        key.classList.toggle("root", pc === rootPc);
      }
    }
  }

  function showHint(midis, scroll = true) {
    hinted = midis?.length ? midis : null;
    if (hinted) shown(Math.max(...hinted)); // the next note to play (of a chord, the top one)
    for (const [midi, buttons] of keys) for (const key of buttons) key.classList.toggle("hint", midis?.includes(midi) ?? false);
    if (scroll && hinted) reveal(hinted[0], false);
  }

  /**
   * Scroll the piano sideways (only the piano, never the page) so that key `midi` is
   * in sight: in the middle with `center`, else only when it is out of sight.
   */
  function reveal(midi, center = true) {
    const key = keys.get(midi)?.[0];
    const box = element.parentElement;
    if (!key || !box || box.scrollWidth <= box.clientWidth) return;
    const left = key.offsetLeft, right = left + key.offsetWidth;
    if (!center && left >= box.scrollLeft && right <= box.scrollLeft + box.clientWidth) return;
    box.scrollTo({ left: (left + right) / 2 - box.clientWidth / 2, behavior: "smooth" });
  }

  build(from, to);

  // A wide screen (a desktop) gets more octaves rather than very wide keys: about 44 pixels
  // a white key at most, up to C2–C7. Full screen keeps the usual keys, big for fingers.
  let usual = { from, to }; // the keys shown when the song needs no more
  let fitted = [null, null]; // what fit() was last asked, to fit again with more room
  function widen() {
    const box = element.parentElement;
    if (!box || box.closest(".full")) return setUsual(from, to);
    const whiteKeys = Math.round(((to - from) * 7) / 12) + 1; // 22 for C3–C6
    const octaves = Math.max(0, Math.floor((box.clientWidth / 44 - whiteKeys) / 7));
    setUsual(Math.max(36, from - 12 * Math.ceil(octaves / 2)), Math.min(96, to + 12 * Math.floor(octaves / 2)));
  }
  function setUsual(low, high) {
    if (low === usual.from && high === usual.to) return;
    usual = { from: low, to: high };
    api.fit(...fitted);
  }
  if (element.parentElement) new ResizeObserver(widen).observe(element.parentElement);

  /** Draw the instrument the song fits on, if that is not the one drawn. Returns whether it drew. */
  function redraw() {
    const next = fitting();
    if (next === layout) return false;
    element.classList.replace(`layout-${layout}`, `layout-${next}`);
    layout = next;
    build(range.from, range.to);
    element.dispatchEvent(new CustomEvent("layoutchange", { detail: { layout, wanted } }));
    return true;
  }

  function pointerDown(pointerId, midi) {
    const before = pointers.get(pointerId);
    if (before === midi) return;
    if (before != null) release(before);
    pointers.set(pointerId, midi);
    hold(midi);
  }
  function pointerUp(event) {
    if (!pointers.has(event.pointerId)) return;
    const midi = pointers.get(event.pointerId);
    pointers.delete(event.pointerId);
    if (midi != null) release(midi);
  }
  window.addEventListener("pointerup", pointerUp);
  window.addEventListener("pointercancel", pointerUp);

  /** A key goes down: it stays lit and sounding until release(midi). */
  function hold(midi) {
    down.set(midi, (down.get(midi) || 0) + 1);
    for (const key of keys.get(midi) ?? []) {
      clearTimeout(key._timer);
      key.classList.add("active");
    }
    shown(midi);
    onPress?.(midi);
  }
  function release(midi) {
    const count = (down.get(midi) || 0) - 1;
    if (count > 0) return void down.set(midi, count);
    down.delete(midi);
    for (const key of keys.get(midi) ?? []) key.classList.remove("active");
    onRelease?.(midi);
  }

  function flash(midi, ms = 250) {
    if (down.has(midi)) return;
    for (const key of keys.get(midi) ?? []) {
      key.classList.add("active");
      clearTimeout(key._timer);
      key._timer = setTimeout(() => key.classList.remove("active"), ms);
    }
  }

  // Computer keyboard: A W S E D F T G Y H U J K … play from `baseOctave`.
  // Holding a letter holds the note; it fades when the letter is let go.
  let baseOctave = 4;
  const letters = new Map(); // letter → midi it started (the octave may change while held)
  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.("input, select, textarea")) return;
    const k = event.key.toLowerCase();
    if (event.repeat) {
      if (k in KEYMAP) event.preventDefault();
      return;
    }
    if (k === "x" || k === "c") {
      baseOctave = Math.max(2, Math.min(6, baseOctave + (k === "x" ? 1 : -1)));
      element.dispatchEvent(new CustomEvent("octavechange", { detail: baseOctave }));
      return;
    }
    if (k in KEYMAP && !letters.has(k)) {
      event.preventDefault();
      const midi = 12 * (baseOctave + 1) + KEYMAP[k];
      letters.set(k, midi);
      hold(midi);
    }
  });
  window.addEventListener("keyup", (event) => {
    const k = event.key.toLowerCase();
    if (!letters.has(k)) return;
    release(letters.get(k));
    letters.delete(k);
  });
  // Switching to another window would never send the key-up: let everything go.
  window.addEventListener("blur", () => {
    for (const midi of letters.values()) release(midi);
    letters.clear();
    for (const midi of pointers.values()) if (midi != null) release(midi);
    pointers.clear();
  });

  const api = {
    flash,
    /** Tell that these notes sound now (the staff playing): the fingering chart shows the top one. */
    sounding(midis) {
      if (midis.length) shown(Math.max(...midis));
    },
    /** A key goes down from elsewhere (a MIDI keyboard): lit and sounding until up(midi). */
    down: hold,
    up: release,
    get octave() {
      return baseOctave;
    },
    /** Show which key to play next (practice mode), or none with null. */
    showHint,
    /**
     * Have keys for every note from `low` to `high` (MIDI numbers): the piano grows by whole
     * octaves past its usual `from`–`to` when a song goes lower or higher, and shrinks back.
     * `played`: the notes played on the instrument (a fingerboard has to reach them; the
     * other hand's notes may be off it). All of them when not given.
     */
    fit(low, high, played) {
      fitted = [low, high, played];
      songLow = played?.length ? Math.min(...played) : low;
      songHigh = played?.length ? Math.max(...played) : high;
      const wantFrom = Math.min(usual.from, low == null ? usual.from : low - (low % 12)); // down to a C
      const wantTo = Math.max(usual.to, high == null ? usual.to : high + ((12 - (high % 12)) % 12)); // up to a C
      range = { from: wantFrom, to: wantTo }; // (a fingerboard ignores it, but the keys need it later)
      if (!redraw() && plan(wantFrom, wantTo).key !== built) build(wantFrom, wantTo);
    },
    /** Show another instrument: "keys" (the piano), "harp", "guitar", "violin", "cello", "trumpet" or "flute". */
    setLayout(name) {
      wanted = FINGERBOARDS[name] || WINDS[name] || name === "harp" ? name : "keys";
      redraw();
    },
    /** The instrument drawn ("keys" when the song does not fit on the fingerboard asked for). */
    get layout() {
      return layout;
    },
    /** A short red flash: that was not the right key. */
    flashWrong(midi) {
      for (const key of keys.get(midi) ?? []) {
        key.classList.add("wrong");
        setTimeout(() => key.classList.remove("wrong"), 400);
      }
    },
    /** Mark the notes of a scale: rootPc in one colour, the others in another. */
    markScale,
    /** Scroll sideways so that the given key is in the middle (useful on narrow phone screens). */
    scrollTo(midi) {
      reveal(midi, true);
    },
    /** Scroll sideways only when the given key is out of sight (a key played on a MIDI keyboard). */
    reveal(midi) {
      reveal(midi, false);
    },
  };
  return api;
}

/**
 * The ‹ › buttons beside an instrument wider than its box: pressing one moves it most of a
 * screen lower or higher at once, and holding it keeps it gliding until let go (on a touch
 * screen, sliding over the keys plays them instead of scrolling). They show only when there
 * is more to see, and the one at an end is greyed out.
 */
export function setUpSideScroll(box, back, forward) {
  const update = () => {
    const more = box.scrollWidth - box.clientWidth > 1;
    back.hidden = forward.hidden = !more;
    back.disabled = box.scrollLeft <= 1;
    forward.disabled = box.scrollLeft >= box.scrollWidth - box.clientWidth - 1;
  };
  const step = (direction) => box.scrollBy({ left: direction * box.clientWidth * 0.75, behavior: "smooth" });
  // Held down: after the first step, glide on at about a screen and a half a second.
  let held = null;
  const press = (direction) => (event) => {
    if (event.button > 0) return; // only the main mouse button
    event.preventDefault();
    release();
    step(direction);
    held = { frame: 0, timer: 0 };
    held.timer = setTimeout(() => {
      let last = null;
      const glide = (time) => {
        if (!held) return;
        if (last != null) box.scrollLeft += (direction * (time - last) * box.clientWidth * 1.5) / 1000;
        last = time;
        const end = direction < 0 ? box.scrollLeft <= 0 : box.scrollLeft >= box.scrollWidth - box.clientWidth - 1;
        if (end) return release();
        held.frame = requestAnimationFrame(glide);
      };
      held.frame = requestAnimationFrame(glide);
    }, 350);
  };
  function release() {
    if (!held) return;
    clearTimeout(held.timer);
    cancelAnimationFrame(held.frame);
    held = null;
  }
  for (const [button, direction] of [[back, -1], [forward, 1]]) {
    button.addEventListener("pointerdown", press(direction));
    button.addEventListener("contextmenu", (event) => event.preventDefault()); // a long press is a hold, not a menu
  }
  // (on the window: a button greyed out at the end no longer gets the pointer's events)
  for (const type of ["pointerup", "pointercancel", "blur"]) window.addEventListener(type, release);
  // The keyboard (Tab, then Enter or Space) clicks: one step. A mouse or finger click
  // (event.detail > 0) already moved on the press.
  back.addEventListener("click", (event) => event.detail === 0 && step(-1));
  forward.addEventListener("click", (event) => event.detail === 0 && step(1));
  box.addEventListener("scroll", update, { passive: true });
  const watch = new ResizeObserver(update); // the window, full screen, or another instrument drawn
  watch.observe(box);
  if (box.firstElementChild) watch.observe(box.firstElementChild);
  update();
}

/**
 * Make `button` show the piano `card` full screen, with big keys (handy on phones), and back.
 * Where the browser cannot (iPhone), the card just covers the page instead.
 * In full screen the phone turns sideways if it can, and Esc or Back closes it.
 */
export function setUpFullScreen(card, button) {
  let fallback = false; // covering the page ourselves, without the browser's full screen
  const label = button.innerHTML;
  const show = (on) => {
    card.classList.toggle("full", on);
    button.innerHTML = on ? "✕<span> Close</span>" : label;
    button.setAttribute("aria-label", on ? "Close full screen piano" : "Full screen piano");
    if (on) screen.orientation?.lock?.("landscape").catch(() => {});
    else {
      try {
        screen.orientation?.unlock?.(); // some browsers throw when it was never locked
      } catch {}
    }
  };
  async function open() {
    const request = card.requestFullscreen || card.webkitRequestFullscreen;
    try {
      if (!request) throw new Error("no full screen");
      await request.call(card);
      fallback = false;
    } catch {
      fallback = true;
      history.pushState({ pianoFull: true }, ""); // so Back closes it
    }
    show(true);
  }
  function close() {
    if (!card.classList.contains("full")) return;
    if (fallback) {
      fallback = false;
      if (history.state?.pianoFull) history.back();
    } else if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch(() => {});
    }
    show(false);
  }
  button.addEventListener("click", () => (card.classList.contains("full") ? close() : open()));
  // The browser's own way out (Esc, Back, swipe) ends its full screen: tidy up.
  const left = () => {
    if (!fallback && !(document.fullscreenElement || document.webkitFullscreenElement)) close();
  };
  document.addEventListener("fullscreenchange", left);
  document.addEventListener("webkitfullscreenchange", left);
  window.addEventListener("popstate", () => fallback && close());
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && fallback) close();
  });
}
