// listen-worker.js — turns a recording into notes (listen.js) in the background, in a
// "Web Worker", so the page stays responsive while a long recording is analysed.
// listen-tab.js sends { samples, rate, options } and gets back { result } or { error }.
import { transcribe } from "./listen.js";

self.onmessage = ({ data: { samples, rate, options } }) => {
  try {
    self.postMessage({ result: transcribe(samples, rate, options) });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
