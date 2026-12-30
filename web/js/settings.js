// settings.js — the settings on the Keyboard tab (sound, tuning), the install button and offline support.
import { setTuning, setSound, isAppleMobile, SOUND_NAMES, playNote, ensureAudio, soundLoaded } from "./audio.js";
import { $, loadSetting, saveSetting, removeSetting, showToast, closeMoreMenu } from "./app.js";
import { LAYOUT_OF } from "./piano.js";
import { piano } from "./keyboard.js";
import { showSongOnPiano, forgetStaff } from "./sheet.js";
import { showFingeringFor } from "./fingering.js";

const SOUND = "playnotes-sound";
const TUNING = "playnotes-tuning";
/** What ↺ Reset settings keeps: your own songs and best scores (everything else kept is forgotten). */
const KEEP = ["playnotes-my-songs", "playnotes-scores"];

/**
 * ↺ Reset settings: start over as on the first visit. The staff is cleared; the settings,
 * colours, welcome and MIDI keyboard are forgotten; the saved copy of the app is deleted, so
 * every file comes fresh from the server (and is saved again for offline use).
 */
async function resetEverything() {
  forgetStaff();
  try {
    for (const name of Object.keys(localStorage)) if (name.startsWith("playnotes-") && !KEEP.includes(name)) removeSetting(name);
  } catch {} // storage off: nothing was kept
  try {
    const workers = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(workers.map((w) => w.unregister()));
    const saved = (await globalThis.caches?.keys()) ?? [];
    await Promise.all(saved.filter((k) => k.startsWith("playnotes-")).map((k) => caches.delete(k)));
  } catch (e) {
    console.warn("The saved copy of the app could not be deleted:", e);
  }
  location.reload();
}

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
  // ↺ Everything back to how it was the first time (My songs and best scores stay).
  $("#reset-settings").addEventListener("click", () => {
    closeMoreMenu();
    const ok = window.confirm(
      "Start over as on the first visit? This clears the staff, puts the settings, colours and help back as they were, and loads the app fresh. My songs and best scores stay."
    );
    if (ok) resetEverything();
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
