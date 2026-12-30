// settings.js — the settings on the Keyboard tab (sound, tuning), the install button and offline support.
import { setTuning, setSound, isAppleMobile, SOUND_NAMES, playNote, ensureAudio, soundLoaded } from "./audio.js";
import { $, loadSetting, saveSetting, removeSetting, showToast } from "./app.js";
import { LAYOUT_OF } from "./piano.js";
import { piano } from "./keyboard.js";
import { showSongOnPiano } from "./sheet.js";
import { showFingeringFor } from "./fingering.js";

const SOUND = "playnotes-sound";
const TUNING = "playnotes-tuning";
/**
 * What ↺ Reset settings forgets: the settings, the colours, the
 * welcome, and the MIDI keyboard. The notes on the staff, My songs and the scores stay.
 */
const RESET = [SOUND, TUNING, "playnotes-colours", "playnotes-welcomed", "playnotes-midi-input"];

/** Use this sound: hear it, and play it on its own instrument (a guitar: a fretboard; a flute: its fingering chart). */
function applySound(name) {
  setSound(name);
  piano?.setLayout(LAYOUT_OF[name]);
  showFingeringFor(name);
}

/** A chord to hear the sound just chosen: in its recorded sound, once that has loaded (a few seconds at most). */
async function previewSound(name) {
  await ensureAudio(); // now, while the choice counts as the click that allows sound
  const loaded = await soundLoaded(name);
  if ($("#sound").value !== name) return; // another one was chosen meanwhile
  if (loaded === "failed") {
    showToast(`The ${SOUND_NAMES[name].toLowerCase()} sound could not be loaded (offline?), so the synthesizer plays. Choose it again to try once more.`);
  }
  const note = (letter) => ({ letter, accidental: "", octave: 4 });
  playNote([note("C"), note("E"), note("G")], 0.8);
}

export function setUpSettings() {
  // The instruments to choose from.
  $("#sound").replaceChildren(...Object.entries(SOUND_NAMES).map(([value, name]) => new Option(name, value)));
  // Sound and tuning are kept for next time.
  const savedSound = loadSetting(SOUND);
  if ([...$("#sound").options].some((o) => o.value === savedSound)) $("#sound").value = savedSound;
  applySound($("#sound").value);
  const savedTuning = Number(loadSetting(TUNING));
  if (savedTuning >= 400 && savedTuning <= 480) $("#tuning").value = savedTuning;
  setTuning(Number($("#tuning").value) || 440);
  $("#tuning").addEventListener("change", (e) => {
    const a4 = Math.min(480, Math.max(400, Number(e.target.value) || 440));
    e.target.value = a4;
    setTuning(a4);
    saveSetting(TUNING, a4);
  });
  $("#sound").addEventListener("change", (e) => {
    applySound(e.target.value);
    saveSetting(SOUND, e.target.value);
    showSongOnPiano(); // the song's notes in sight on the new instrument
    previewSound(e.target.value);
  });
  // ↺ Everything back to how it was the first time (the notes and songs stay).
  $("#reset-settings").addEventListener("click", () => {
    if (!window.confirm("Reset the settings, colours and help to how they were at first? Your notes and songs stay.")) return;
    for (const name of RESET) removeSetting(name);
    location.reload();
  });
  // Older iPhones and iPads stay silent when the silent switch is on; newer ones are handled in audio.js.
  $("#ios-hint").hidden = !(isAppleMobile && !navigator.audioSession);

  // Install: the browser offers it once; the button shows only then, never in the installed app.
  let installPrompt = null;
  const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e;
    $("#install").hidden = installed();
  });
  // Installed some other way (the browser's menu or address bar): no button any more.
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    $("#install").hidden = true;
  });
  $("#install").addEventListener("click", async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $("#install").hidden = true;
  });

  // Offline: sw.js keeps a copy of the app.
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("Offline mode not available:", e));
  }
}
