// Browser tests of the app: the rest of the page: the welcome, hints, My songs, tabs, links, offline use, settings.
// Run with:  cd dev && npm install && npx playwright install chromium && npm test
// (one file of several app-*.test.mjs, which run at the same time; shared helpers in app-helpers.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { useBrowser, page, errors, browser, URL, newPage, openApp, more, events, pickSong } from "./app-helpers.mjs";

useBrowser();

test("the first visit offers three big choices", async () => {
  await newPage();
  await page.goto(URL);
  await page.waitForFunction(() => window.nsp);
  assert.equal(await page.isVisible("#welcome"), true);
  assert.equal(await page.isVisible("#staff"), false);
  await page.click('[data-welcome="songs"]');
  assert.equal(await page.isVisible("#welcome"), false);
  assert.equal(await page.isVisible('[data-panel="songs"]'), true);
  await page.reload();
  await page.waitForFunction(() => window.nsp);
  assert.equal(await page.isVisible("#welcome"), false); // only once
  assert.equal(await page.isVisible("#staff"), true);
  assert.deepEqual(errors, []);
  await page.close();
});

test("hints explain what an option means, in a bubble next to it", async () => {
  await openApp();
  // The bubble shows (hovering: after a moment) with this text, next to `selector`.
  const bubbleAt = async (selector, text) => {
    await page.waitForFunction((re) => new RegExp(re).test(document.querySelector("#tip:not([hidden])")?.textContent ?? ""), text.source);
    const [tip, at] = [await page.locator("#tip").boundingBox(), await page.locator(selector).boundingBox()];
    const near = tip.y + tip.height <= at.y + 1 || tip.y >= at.y + at.height - 1; // above or below it…
    assert.ok(near && Math.abs(tip.y - at.y) < 200, `the bubble is next to ${selector}`); // …and close
    assert.ok(tip.x >= 0 && tip.x + tip.width <= 1200, "the bubble stays in the window");
  };
  assert.equal(await page.isHidden("#tip"), true);
  await page.click('#duration [data-value="q"]');
  await bubbleAt('#duration [data-value="q"]', /Quarter note: 1 beat/);
  await page.hover("#dot");
  await bubbleAt("#dot", /one and a half times/);
  await page.hover("#loop");
  await bubbleAt("#loop", /Repeat/);
  await more();
  await page.hover("#metronome");
  await bubbleAt("#metronome", /click on every beat/);
  await page.keyboard.press("Escape");
  assert.equal(await page.isHidden("#tip"), true);
  assert.deepEqual(errors, []);
  await page.close();
});

test("My songs: save a piece by name, load it again, delete it", async () => {
  await openApp();
  for (const midi of [60, 64, 67]) await page.click(`.key[data-midi="${midi}"]`);
  page.once("dialog", (d) => d.accept("Little tune"));
  await more();
  await page.click("#save-song");
  await page.click("#clear"); // 🗑️ on the top bar
  assert.equal(await events(), "");
  await page.click('[data-tab="songs"]');
  assert.equal(await page.isVisible("#my-songs"), true);
  await page.click('.my-song:has-text("Little tune") .song-open');
  assert.equal(await events(), "C4 E4 G4");
  await page.reload();
  await page.waitForFunction(() => window.nsp);
  await page.click('[data-tab="songs"]');
  page.once("dialog", (d) => d.accept());
  await page.click(".my-song .song-delete");
  assert.equal(await page.isVisible("#my-songs"), false);
  assert.deepEqual(errors, []);
  await page.close();
});

test("My songs: a new piece gets a free name, and replacing another one is asked first", async () => {
  await openApp();
  const save = async (answers) => {
    const asked = [];
    const answer = (d) => {
      asked.push(d.message());
      const reply = answers.shift();
      if (reply === false) d.dismiss();
      else d.accept(reply ?? d.defaultValue());
      if (answers.length) page.once("dialog", answer);
    };
    page.once("dialog", answer);
    await more();
    await page.click("#save-song");
    return asked;
  };
  const titles = () => page.evaluate(() => [...document.querySelectorAll(".my-song strong")].map((s) => s.textContent));
  await page.click('.key[data-midi="60"]');
  await save([undefined]); // "My song 1"
  await page.click("#clear"); // 🗑️ on the top bar
  await page.click('.key[data-midi="62"]');
  await save([undefined]); // "My song 2"
  await page.click('[data-tab="songs"]');
  page.once("dialog", (d) => d.accept());
  await page.click('.my-song:has-text("My song 1") .song-delete');
  // A third piece: "My song 1" is free again; "My song 2" is not overwritten.
  await page.click("#clear"); // 🗑️ on the top bar
  await page.click('.key[data-midi="64"]');
  await save([undefined]);
  assert.deepEqual((await titles()).sort(), ["My song 1", "My song 2"]);
  // Saving under another piece's name asks; saying no keeps it.
  await page.click("#clear"); // 🗑️ on the top bar
  await page.click('.key[data-midi="65"]');
  const asked = await save(["My song 2", false]);
  assert.match(asked[1], /already in My songs/);
  await page.click('.my-song:has-text("My song 2") .song-open');
  assert.equal(await events(), "D4");
  // The More menu leads to My songs.
  await page.click('[data-tab="keyboard"]');
  await more();
  await page.click("#open-my-songs");
  assert.equal(await page.isVisible("#my-songs"), true);
  assert.deepEqual(errors, []);
  await page.close();
});

test("the tabs can be used with the arrow keys", async () => {
  await openApp();
  await page.focus('[data-tab="keyboard"]');
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getAttribute('[data-tab="songs"]', "aria-selected"), "true");
  assert.equal(await page.isVisible('[data-panel="songs"]'), true);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft"); // round to the last tab
  assert.equal(await page.getAttribute('[data-tab="listen"]', "aria-selected"), "true");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.tab), "listen");
  assert.equal(await page.getAttribute('[data-tab="listen"]', "aria-controls"), "panel-listen");
  assert.deepEqual(errors, []);
  await page.close();
});

test("a link carries the notes, and they can be saved as MIDI or a picture", async () => {
  await openApp();
  await pickSong("amazing-grace");
  await page.click("#stop");
  const link = await page.evaluate(async () => (await import("/js/share.js")).linkFor(nsp.state.song, 72));
  const original = await events();
  // Downloads
  for (const [button, name] of [["#export-midi", "notes.mid"], ["#export-png", "notes.png"]]) {
    await page.click("#more-menu summary");
    const [file] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
    assert.equal(file.suggestedFilename(), name);
  }
  await page.close();
  // A new visitor opens the link.
  await newPage({});
  await page.goto(link);
  await page.waitForFunction(() => window.nsp);
  assert.equal(await events(), original);
  assert.equal(await page.inputValue("#tempo"), "72");
  assert.equal(await page.inputValue("#time"), "3/4");
  assert.equal(await page.evaluate(() => location.hash), ""); // a reload keeps the visitor's own changes
  assert.deepEqual(errors, []);
  await page.close();
});

test("the app works offline after the first visit", async () => {
  const context = await browser.newContext();
  const p = await context.newPage();
  await p.goto(URL);
  // The service worker is ready once it has saved every file in its list. A file that is
  // missing from web/ makes that fail, and "ready" would wait for ever: give up after a while.
  const ready = () =>
    p.evaluate(() =>
      Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) => setTimeout(() => reject(new Error("The service worker did not install: is a file in sw.js missing from web/?")), 15000)),
      ])
    );
  await ready();
  await p.reload(); // let the service worker see every file once
  await ready();
  await context.setOffline(true);
  await p.reload();
  assert.equal(await p.title(), "Play Notes");
  await p.waitForFunction(() => window.nsp);
  await context.close();
});

test("sound and tuning are kept, and Reset settings starts over (only My songs stay)", async () => {
  await openApp();
  assert.equal(await page.isVisible("#settings"), true); // on the Keyboard tab, open at first
  await page.click('[data-tab="songs"]');
  assert.equal(await page.isVisible("#settings"), false);
  await page.click('[data-tab="keyboard"]'); // the settings are on the Keyboard tab
  await page.selectOption("#sound", "synth");
  await page.fill("#tuning", "432");
  await page.locator("#tuning").blur(); // leaving the field takes the new tuning
  await page.reload();
  await page.waitForFunction(() => window.nsp);
  assert.equal(await page.inputValue("#sound"), "synth");
  assert.equal(await page.inputValue("#tuning"), "432");
  // Notes on the staff, a song of my own, and an old saved copy of the app
  await page.evaluate(async () => {
    nsp.setSong({ parts: [{ clef: "treble", events: [{ notes: [{ letter: "G", accidental: "", octave: 4 }], duration: "q" }] }] });
    localStorage.setItem("playnotes-my-songs", JSON.stringify([{ name: "Mine", text: "C4 D4" }]));
    localStorage.setItem("playnotes-colours", "1");
    localStorage.setItem("playnotes-scores", JSON.stringify({ twinkle: 90 }));
    await (await caches.open("playnotes-old")).put("/old.txt", new Response("old"));
  });
  assert.equal(await events(), "G4");
  // Reset (in the ⋯ More menu): everything as at first (after a question), and the page loads again.
  await more();
  page.once("dialog", (d) => d.accept());
  await Promise.all([page.waitForEvent("load"), page.click("#reset-settings")]);
  await page.waitForFunction(() => window.nsp);
  assert.equal(await page.inputValue("#sound"), "piano");
  assert.equal(await page.inputValue("#tuning"), "440");
  assert.equal(await events(), ""); // the staff is empty
  assert.equal(await page.isChecked("#colours"), false); // the colours forgotten too
  const kept = await page.evaluate(async () => ({
    mine: localStorage.getItem("playnotes-my-songs"),
    scores: localStorage.getItem("playnotes-scores"),
    oldCopy: await caches.has("playnotes-old"),
  }));
  assert.match(kept.mine, /Mine/); // My songs stay
  assert.equal(kept.scores, null); // the best scores go
  assert.equal(kept.oldCopy, false); // the app's saved copy was deleted
  assert.deepEqual(errors, []);
  await page.close();
});

test("the Install button shows only when the browser offers it, and goes once installed", async () => {
  await openApp();
  assert.equal(await page.isVisible("#install"), false);
  const offer = () =>
    page.evaluate(() => {
      const e = new Event("beforeinstallprompt", { cancelable: true });
      e.prompt = () => {};
      e.userChoice = Promise.resolve({ outcome: "accepted" });
      window.dispatchEvent(e);
    });
  await offer();
  assert.equal(await page.isVisible("#install"), true);
  // Installed from the browser's own menu: the button goes
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  assert.equal(await page.isVisible("#install"), false);
  // Opened as the installed app: no button, even if offered
  await page.evaluate(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q.includes("standalone") ? { matches: true } : real(q));
  });
  await offer();
  assert.equal(await page.isVisible("#install"), false);
  assert.deepEqual(errors, []);
  await page.close();
});

test("sample songs are grouped, folded, and found by name, composer, group and level", async () => {
  await openApp();
  await page.click('[data-tab="songs"]');
  const titles = () => page.$$eval("#song-list .list-title", (h) => h.map((x) => x.textContent));
  const shown = () => page.$$eval("#song-list .song", (cards) => cards.map((c) => c.dataset.song));
  const open = () => page.$$eval("#song-list .song-group", (g) => g.filter((d) => d.open).map((d) => d.dataset.group));
  assert.deepEqual((await titles()).map((t) => t.split(" · ")[0]), ["Children's songs", "Folk songs", "Holidays and celebrations", "Classical"]);
  // The groups start folded, so the tab is short; a tap opens one
  assert.deepEqual(await open(), []);
  assert.equal(await page.isVisible('[data-song="twinkle"]'), false);
  await page.click('.song-group[data-group="children"] summary');
  assert.equal(await page.isVisible('[data-song="twinkle"]'), true);
  // Easiest first within a group
  const classical = await page.$$eval("#song-list .song-group:last-child .badge[class*=level-]", (b) => b.map((x) => x.textContent.split(" ")[1]));
  assert.deepEqual(classical, [...classical].sort((a, b) => ["Beginner", "Easy", "Intermediate", "Advanced"].indexOf(a) - ["Beginner", "Easy", "Intermediate", "Advanced"].indexOf(b)));
  // Search: words in any order, without accents, also the composer; it opens what it finds
  await page.fill("#song-search", "danube");
  assert.deepEqual(await shown(), ["blue-danube"]);
  assert.deepEqual(await open(), ["classical"]);
  await page.fill("#song-search", "frere");
  assert.deepEqual(await shown(), ["frere-jacques"]);
  await page.fill("#song-search", "beethoven");
  assert.deepEqual((await shown()).sort(), ["beethoven-5", "fur-elise", "ode-to-joy"]);
  await page.fill("#song-search", "nothing like this");
  assert.equal(await page.isVisible("#song-none"), true);
  // Cleared: back to how the groups were opened by hand
  await page.fill("#song-search", "");
  assert.deepEqual(await open(), ["children"]);
  // A group, then a level within it
  await page.click('#song-group [data-group="holiday"]');
  assert.deepEqual((await titles()).map((t) => t.split(" · ")[0]), ["Holidays and celebrations"]);
  await page.click('#song-level [data-level="Easy"]');
  assert.ok((await shown()).length > 0);
  for (const id of await shown()) assert.ok(["jingle-bells", "happy-birthday", "silent-night", "deck-the-halls", "we-wish-you", "joy-to-the-world", "o-christmas-tree"].includes(id));
  assert.equal(await page.isVisible('[data-song="silent-night"]'), true);
  await page.click('#song-group [data-group=""]');
  await page.click('#song-level [data-level="Beginner"]');
  assert.ok((await shown()).includes("twinkle") && !(await shown()).includes("silent-night"));
  await page.click('#song-level [data-level=""]');
  // A card still loads its song
  await page.click('[data-song="twinkle"]');
  await page.click("#stop");
  assert.match(await events(), /^C4 C4 G4 G4 A4 A4 G4/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("a broken link changes nothing; Undo brings back the tempo, and an edited song is marked", async () => {
  await openApp();
  // A link with no staves in it: a message, and the app goes on working
  const pack = (o) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await page.goto(URL + "#notes=" + pack({ tempo: 100, time: "4/4", parts: [] }));
  await page.waitForFunction(() => window.nsp);
  assert.match(await page.textContent("#toast"), /could not be read/);
  await page.click('.key[data-midi="60"]');
  assert.equal(await events(), "C4");
  // A song and its tempo, another one, then Undo: the first song with its own tempo
  await pickSong("saints");
  await page.click("#stop");
  const saintsTempo = await page.inputValue("#tempo");
  assert.equal(await page.evaluate(() => nsp.state.edited), false);
  await pickSong("amazing-grace");
  await page.click("#stop");
  assert.notEqual(await page.inputValue("#tempo"), saintsTempo);
  await page.click("#undo");
  assert.equal(await page.evaluate(() => nsp.state.songId), "saints");
  assert.equal(await page.inputValue("#tempo"), saintsTempo);
  // A changed note: no best score for the sample any more, until it is undone
  await page.locator("#staff .note-target").nth(0).click();
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.evaluate(() => nsp.state.edited), true);
  await page.click("#undo");
  assert.equal(await page.evaluate(() => nsp.state.edited), false);
  assert.deepEqual(errors, []);
  await page.close();
});
