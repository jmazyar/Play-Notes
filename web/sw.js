// sw.js — the service worker: lets the app open without internet (offline mode).
//
// Network first, so every publish reaches the website and the installed app at once;
// offline (or on a very slow connection), the saved copy.
// The publish workflow writes the commit it publishes in place of "dev": each publish is a
// new sw.js, which the browser notices by itself and then saves all the new files at once.
const BUILD = "dev";
const CACHE = `playnotes-${BUILD}`;

const FILES = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/style.css",
  "js/main.js",
  "js/old-names.js",
  "js/app.js",
  "js/sheet.js",
  "js/editing.js",
  "js/playback.js",
  "js/practice.js",
  "js/keyboard.js",
  "js/tabs.js",
  "js/songs-tab.js",
  "js/image-tab.js",
  "js/sharing.js",
  "js/settings.js",
  "js/music.js",
  "js/audio.js",
  "js/staff.js",
  "js/piano.js",
  "js/fingering.js",
  "js/omr.js",
  "js/image.js",
  "js/midi.js",
  "js/share.js",
  "js/hints.js",
  "js/library.js",
  "js/midi-input.js",
  "js/omr-worker.js",
  "js/crop.js",
  "js/listen.js",
  "js/listen-tab.js",
  "js/listen-worker.js",
  "js/song.js",
  "js/songs.js",
  "vendor/tone.js",
  "vendor/vexflow.js",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "samples/sample.png",
  "samples/piano.png",
  "samples/saints.png",
  "samples/minuet.png",
  "samples/bass.png",
  "samples/dotted.png",
  "samples/flats.png",
  "samples/sharps.png",
  "samples/chords.png",
  "samples/photo.jpg",
  // The piano recordings (A, C, D♯, F♯ in each octave), see js/audio.js. (The violin, cello,
  // flute, trumpet and harp recordings are kept too, the first time they are played: not everyone needs them.)
  ...["A1", "C2", "Ds2", "Fs2", "A2", "C3", "Ds3", "Fs3", "A3", "C4", "Ds4", "Fs4",
    "A4", "C5", "Ds5", "Fs5", "A5", "C6", "Ds6", "Fs6", "A6", "C7"].map((n) => `sounds/piano/${n}.mp3`),
];

// On a very slow connection, the saved copy is used after this long instead of waiting on.
const NETWORK_WAIT_MS = 3000;

self.addEventListener("install", (event) => {
  // Straight from the server, not from the browser's own (possibly older) copies.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  // Delete the caches of earlier publishes.
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(networkFirst(event.request));
});

/** The newest file from the network; the saved copy when offline, or when the network is very slow. */
async function networkFirst(request) {
  const network = fetch(request).then((response) => {
    if (response.ok && new URL(request.url).origin === location.origin) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  });
  network.catch(() => {}); // a failure after the saved copy was used is no error
  const saved = () => caches.match(request, { ignoreSearch: true });
  try {
    const slow = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT_MS));
    const first = await Promise.race([network, slow]); // undefined when the network is slow
    if (first) return first;
    return (await saved()) ?? (await network); // nothing saved: keep waiting for the network
  } catch {
    return (await saved()) ?? Response.error(); // offline
  }
}
