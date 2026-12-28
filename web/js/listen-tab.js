// listen-tab.js — the Listen tab: a recording (from the microphone, or a sound file) of one
// melody → notes on the staff. The sound is analysed on this device by listen.js; nothing
// is uploaded.
import { $ } from "./app.js";
import { setSong } from "./sheet.js";

const LONGEST_SECONDS = 60; // a recording stops by itself after this long

function showStatus(text, isError = false) {
  $("#listen-status").textContent = text;
  $("#listen-status").classList.toggle("error", isError);
}

/** The tempo typed in, or undefined to guess it. */
const chosenTempo = () => {
  const bpm = Number($("#listen-tempo").value);
  return bpm >= 30 && bpm <= 240 ? bpm : undefined;
};

/** The notes of a recording, worked out in the background (listen-worker.js); here on the
 *  page, loading listen.js only now, when the browser cannot start the worker. */
async function transcribeAway(samples, rate, options) {
  try {
    return await new Promise((resolve, reject) => {
      const worker = new Worker("js/listen-worker.js", { type: "module" });
      worker.onmessage = ({ data }) => {
        worker.terminate();
        if (data.error) reject(new Error(data.error));
        else resolve(data.result);
      };
      worker.onerror = (event) => {
        event.preventDefault();
        worker.terminate();
        reject(Object.assign(new Error(event.message || "worker failed"), { workerFailed: true }));
      };
      worker.postMessage({ samples, rate, options }); // copied: the page keeps its own
    });
  } catch (error) {
    if (!error.workerFailed) throw error;
    console.warn("Listening in the background is not possible, listening here instead:", error);
    const { transcribe } = await import("./listen.js");
    return transcribe(samples, rate, options);
  }
}

/** Decode a recording (a Blob or File) and write its melody on the staff. */
async function readRecording(file) {
  showStatus("Listening to the recording…");
  let context;
  try {
    context = new (window.AudioContext || window.webkitAudioContext)();
    const sound = await context.decodeAudioData(await file.arrayBuffer());
    // One channel: the average of all of them.
    const samples = new Float32Array(sound.length);
    for (let c = 0; c < sound.numberOfChannels; c++) {
      const channel = sound.getChannelData(c);
      for (let i = 0; i < samples.length; i++) samples[i] += channel[i] / sound.numberOfChannels;
    }
    const a4 = Number($("#tuning").value) || 440; // a singer tuned to 432 Hz is heard right too
    const { song, bpm } = await transcribeAway(samples, sound.sampleRate, { bpm: chosenTempo(), a4 });
    const count = song.parts[0].events.filter((e) => e.notes.length).length;
    if (!count) return showStatus("No notes were heard. Sing or play a little louder, one note at a time, close to the microphone.", true);
    setSong(song, null, bpm); // played back at the speed it was sung
    showStatus(`Heard ${count} note${count === 1 ? "" : "s"}, at about ${bpm} beats a minute. Press ▶ Play to hear them, or tap a note to fix it.`);
  } catch (error) {
    console.error(error);
    showStatus("Could not read this recording. Try another sound file (MP3, WAV, M4A, OGG).", true);
  } finally {
    context?.close();
  }
}

// Recording from the microphone. The browser asks the first time.
let recorder = null;
let stopTimer = null;
let tickTimer = null;
let asking = false; // waiting for the microphone: more clicks start no second recording

async function startRecording() {
  if (asking) return;
  asking = true;
  let stream;
  try {
    // Without the voice-call filters: they flatten and cut the notes of a melody.
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch {
    return showStatus("The browser did not allow the microphone. Allow it for this page, or choose a sound file.", true);
  } finally {
    asking = false;
  }
  const chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const mine = recorder;
  recorder.onstop = () => {
    for (const track of stream.getTracks()) track.stop(); // the microphone is off again
    clearTimeout(stopTimer);
    clearInterval(tickTimer);
    if (recorder === mine) recorder = null;
    showRecording(false);
    readRecording(new Blob(chunks, { type: chunks[0]?.type || "audio/webm" }));
  };
  recorder.start();
  showRecording(true);
  const started = Date.now();
  tickTimer = setInterval(() => showStatus(`🔴 Recording… ${Math.round((Date.now() - started) / 1000)} s. Press ■ Stop when the tune ends.`), 500);
  stopTimer = setTimeout(() => mine.state !== "inactive" && mine.stop(), LONGEST_SECONDS * 1000);
  showStatus("🔴 Recording… Sing, hum, whistle or play the tune now.");
}

function showRecording(on) {
  const button = $("#listen-record");
  button.innerHTML = on ? "■ Stop recording" : "🎤 Record";
  button.classList.toggle("recording", on);
  button.setAttribute("aria-pressed", on);
}

export function setUpListenTab() {
  const canRecord = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
  $("#listen-record").hidden = !canRecord;
  $("#listen-record").addEventListener("click", () => (recorder ? recorder.stop() : startRecording()));
  $("#listen-file").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // so choosing the same file again is noticed too
    if (file) readRecording(file);
  });
}
