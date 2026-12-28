// songs-tab.js — the Songs tab: the sample songs, "My songs" saved in this browser,
// and the best play-along score on each card.
import { SONGS, GROUPS, songFromText } from "./songs.js";
import { mySongs, saveMySong, deleteMySong, bestScore, starsFor } from "./library.js";
import { $, state, showToast, noNotes, closeMoreMenu } from "./app.js";
import { setSong, validSong } from "./sheet.js";
import { playStaff } from "./playback.js";

const LEVEL_STARS = { Beginner: "★", Easy: "★★", Intermediate: "★★★", Advanced: "★★★★" };
const LEVELS = Object.keys(LEVEL_STARS);

/** A card for one sample song: click it to put the song on the staff and hear it. */
function songCard(song) {
  const button = document.createElement("button");
  button.className = "song";
  button.dataset.song = song.id;
  button.innerHTML = `
    <span class="song-icon" aria-hidden="true">${song.parts.length > 1 ? "🎹" : "🎵"}</span>
    <span class="song-text">
      <strong></strong>
      <small></small>
      <span class="badges"><span class="badge level-${song.level.toLowerCase()}"></span>${song.parts.length > 1 ? '<span class="badge">Two hands</span>' : ""}<span class="badge score"></span></span>
    </span>`;
  button.querySelector("strong").textContent = song.title;
  button.querySelector("small").textContent = song.by;
  button.querySelector(".badge").textContent = `${LEVEL_STARS[song.level]} ${song.level}`;
  button.addEventListener("click", () => {
    for (const b of document.querySelectorAll(".song")) b.classList.toggle("selected", b === button);
    setSong(songFromText(song), song.id, song.tempo);
    playStaff();
  });
  return button;
}

/** The stars of each song's best play-along, on its card. */
export function renderScores() {
  for (const card of document.querySelectorAll(".song[data-song]")) {
    const best = bestScore(card.dataset.song);
    const badge = card.querySelector(".score");
    if (!badge) continue;
    badge.hidden = best == null;
    if (best != null) badge.textContent = `${"★".repeat(starsFor(best)) || "☆"} ${best}%`;
  }
}

/** "My song 1", "My song 2", …: the first one no saved piece is called. */
function freeName(saved) {
  const taken = new Set(saved.map((s) => s.title.toLowerCase()));
  let n = 1;
  while (taken.has(`my song ${n}`)) n++;
  return `My song ${n}`;
}

/** The Songs tab, scrolled to My songs. */
function showMySongs() {
  $('[data-tab="songs"]').click();
  $("#my-songs").scrollIntoView({ behavior: "smooth", block: "start" });
}

// My songs: pieces saved by name in this browser.
function renderMySongs() {
  const songs = mySongs().filter((s) => validSong(s.song));
  $("#my-songs").hidden = songs.length === 0;
  $("#open-my-songs").hidden = songs.length === 0;
  $("#my-song-list").replaceChildren(
    ...songs.map((saved) => {
      const card = document.createElement("div");
      card.className = "song my-song";
      card.dataset.song = saved.id;
      card.innerHTML = `
        <button class="song-open">
          <span class="song-icon" aria-hidden="true">${saved.song.parts.length > 1 ? "🎹" : "✏️"}</span>
          <span class="song-text"><strong></strong><small></small><span class="badges"><span class="badge score" hidden></span></span></span>
        </button>
        <button class="song-delete" aria-label="Delete">✕</button>`;
      card.querySelector("strong").textContent = saved.title;
      card.querySelector("small").textContent = new Date(saved.saved).toLocaleDateString();
      card.querySelector(".song-open").addEventListener("click", () => {
        setSong(structuredClone(saved.song), saved.id, saved.tempo);
        showToast(`“${saved.title}” is on the staff.`);
      });
      card.querySelector(".song-delete").addEventListener("click", () => {
        if (!window.confirm(`Delete “${saved.title}” from My songs?`)) return;
        deleteMySong(saved.id);
        if (state.songId === saved.id) state.songId = null; // the notes stay on the staff, but are no saved piece any more
        renderMySongs();
      });
      return card;
    })
  );
  renderScores();
}

// The sample songs, under their group's heading, easiest first. The cards are made once
// (they keep their scores and which one is chosen) and shown or hidden by the filters.
// The groups start folded, so the tab is short; a search or filter opens what it finds.
const cards = new Map();
const filter = { text: "", group: "", level: "" };
const openGroups = new Set();
/** Lowercase, without accents: "Frère" is found by "frere". */
const plain = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const searchText = new Map(); // song id → what the search looks in, made once

function renderSongList() {
  const words = plain(filter.text).split(/\s+/).filter(Boolean);
  const shown = SONGS.filter((song) => {
    if (filter.group && song.group !== filter.group) return false;
    if (filter.level && song.level !== filter.level) return false;
    const about = searchText.get(song.id);
    return words.every((w) => about.includes(w));
  });
  const filtered = words.length > 0 || filter.group || filter.level;
  const sections = Object.entries(GROUPS).map(([group, name]) => {
    const songs = shown.filter((s) => s.group === group).sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
    if (!songs.length) return null;
    const section = document.createElement("details");
    section.className = "song-group";
    section.dataset.group = group;
    section.open = filtered || openGroups.has(group);
    section.innerHTML = `<summary class="list-title"></summary><div class="song-grid"></div>`;
    section.querySelector("summary").textContent = `${name} · ${songs.length}`;
    section.querySelector(".song-grid").append(...songs.map((s) => cards.get(s.id)));
    // Opened or shut by hand (not while filtering): kept that way when the list is drawn again
    section.addEventListener("toggle", () => {
      if (filtered) return;
      if (section.open) openGroups.add(group);
      else openGroups.delete(group);
    });
    return section;
  });
  $("#song-list").replaceChildren(...sections.filter(Boolean));
  $("#song-none").hidden = shown.length > 0;
}

function setUpSongFilters() {
  const SHORT = { children: "Children", folk: "Folk", holiday: "Holidays", classical: "Classical" };
  for (const group of Object.keys(GROUPS)) {
    const button = document.createElement("button");
    button.dataset.group = group;
    button.textContent = SHORT[group] ?? GROUPS[group];
    $("#song-group").append(button);
  }
  for (const button of document.querySelectorAll("#song-group button")) {
    button.addEventListener("click", () => {
      filter.group = button.dataset.group;
      for (const b of document.querySelectorAll("#song-group button")) b.classList.toggle("selected", b === button);
      renderSongList();
    });
  }
  for (const level of LEVELS) {
    const button = document.createElement("button");
    button.dataset.level = level;
    button.textContent = LEVEL_STARS[level];
    button.title = level;
    button.setAttribute("aria-label", level);
    $("#song-level").append(button);
  }
  for (const button of document.querySelectorAll("#song-level button")) {
    button.addEventListener("click", () => {
      filter.level = button.dataset.level;
      for (const b of document.querySelectorAll("#song-level button")) b.classList.toggle("selected", b === button);
      renderSongList();
    });
  }
  $("#song-search").addEventListener("input", (e) => {
    filter.text = e.target.value;
    renderSongList();
  });
}

export function setUpSongsTab() {
  for (const song of SONGS) {
    cards.set(song.id, songCard(song));
    searchText.set(song.id, plain([song.title, song.by, song.level, GROUPS[song.group]].join(" ")));
  }
  setUpSongFilters();
  renderSongList();
  $("#save-song").addEventListener("click", () => {
    closeMoreMenu();
    if (noNotes()) return;
    const saved = mySongs();
    const current = saved.find((s) => s.id === state.songId);
    const title = window.prompt("Name for this piece:", current?.title ?? freeName(saved))?.trim();
    if (!title) return;
    // Saving under the name of another piece replaces it: only when that is what you want.
    const other = saved.find((s) => s.title.toLowerCase() === title.toLowerCase() && s.id !== state.songId);
    if (other && !window.confirm(`“${other.title}” is already in My songs. Replace it with these notes?`)) return;
    const id = saveMySong(title, state.song, $("#tempo").value);
    if (!id) return showToast("It could not be saved: the browser's storage is full or off.");
    state.songId = id;
    state.edited = false; // these notes are that piece now
    renderMySongs();
    showToast(`Saved as “${title}” in My songs (Songs tab).`);
  });
  $("#open-my-songs").addEventListener("click", () => {
    closeMoreMenu();
    showMySongs();
  });
  renderMySongs();
}
