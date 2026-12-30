// Browser tests of the app: playing: Play and Stop, scales, songs, sounds, the metronome, Repeat, MIDI keyboards.
// Run with:  cd dev && npm install && npx playwright install chromium && npm test
// (one file of several app-*.test.mjs, which run at the same time; shared helpers in app-helpers.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { useBrowser, page, errors, URL, newPage, openApp, more, events, listenToSounds, pickSong, chooseSynth } from "./app-helpers.mjs";

useBrowser();

test("scales: pattern, keyboard colours and staff", async () => {
  await openApp();
  await page.click('[data-tab="scales"]');
  await page.selectOption("#root", "D");
  await page.selectOption("#scale", "harmonicMinor");
  assert.equal(await page.textContent("#pattern"), "W–H–W–W–H–3H–H");
  assert.equal(await page.locator(".key.root").count(), 3); // D3, D4, D5
  await page.click("#scale-write");
  assert.equal(await events(), "D4 E4 F4 G4 A4 Bb4 C#5 D5");
  assert.match(await page.textContent("#scale-guess"), /D Harmonic Minor/);
  // Black keys are now spelled to fit the scale: A#/Bb is Bb.
  await page.click('[data-tab="keyboard"]');
  await page.click('.key[data-midi="70"]');
  assert.match(await events(), / Bb4$/);
  await page.close();
});

test("play highlights each note and finishes", async () => {
  await openApp();
  await page.click('[data-tab="scales"]');
  await more();
  await page.fill("#tempo", "600");
  await page.click("#scale-write");
  await page.evaluate(() => (window.firstSvg = document.querySelector("#staff svg")));
  await page.click("#play");
  await page.waitForFunction(() => nsp.state.highlight >= 3);
  // The playing note is lit, without drawing the whole staff again.
  assert.equal(await page.locator("#staff .vf-stavenote.playing").count(), 1);
  assert.ok(await page.evaluate(() => document.querySelector("#staff svg") === firstSvg));
  await page.waitForFunction(() => nsp.state.highlight === -1, null, { timeout: 5000 });
  assert.equal(await page.locator("#staff .playing").count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test("playing a scale stops the staff playback and its highlight", async () => {
  await openApp();
  await page.click('[data-tab="scales"]');
  await more();
  await page.fill("#tempo", "60");
  await page.click("#scale-write");
  await page.click("#play");
  await page.waitForFunction(() => nsp.state.highlight >= 1);
  await page.click("#scale-play");
  assert.equal(await page.evaluate(() => nsp.state.highlight), -1);
  await page.close();
});

test("a held key keeps sounding until it is let go, like a real piano", async () => {
  await openApp();
  await chooseSynth();
  // Note when sounds start and stop.
  await page.evaluate(() => {
    window.sounds = [];
    const proto = Tone.PolySynth.prototype;
    const attack = proto.triggerAttack, release = proto.triggerRelease;
    proto.triggerAttack = function (...a) { sounds.push("on"); return attack.apply(this, a); };
    proto.triggerRelease = function (...a) { sounds.push("off"); return release.apply(this, a); };
  });
  const sounds = () => page.evaluate(() => sounds.join(" "));
  const center = async (midi) => {
    const key = page.locator(`.key[data-midi="${midi}"]`);
    await key.scrollIntoViewIfNeeded(); // the staff is tall: the piano may be below the window
    const box = await key.boundingBox();
    return [box.x + box.width / 2, box.y + box.height * 0.85];
  };
  await page.mouse.move(...(await center(60)));
  await page.mouse.down();
  await page.waitForFunction(() => sounds.length === 1);
  await page.waitForTimeout(400); // still held: no release yet
  assert.equal(await sounds(), "on");
  assert.equal(await page.locator('.key[data-midi="60"].active').count(), 1);
  await page.mouse.move(...(await center(62)), { steps: 4 }); // slide to D4: a glissando
  await page.waitForFunction(() => sounds.length === 3);
  assert.equal(await sounds(), "on off on");
  await page.mouse.up();
  assert.equal(await sounds(), "on off on off");
  assert.equal(await page.locator(".key.active").count(), 0);
  // The computer keyboard holds notes the same way.
  await page.keyboard.down("e"); // D#4
  await page.waitForFunction(() => sounds.length === 5);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.key[data-midi="63"].active').count(), 1);
  await page.keyboard.up("e");
  assert.equal(await sounds(), "on off on off on off");
  assert.equal(await events(), "C4 D4 D#4");
  assert.deepEqual(errors, []);
  await page.close();
});

test("songs are drawn in bars, with their time signature", async () => {
  await openApp();
  await pickSong("happy-birthday");
  await page.click("#stop");
  assert.equal(await page.inputValue("#time"), "3/4");
  assert.equal(await page.locator("#staff .vf-timesignature").count(), 1);
  // A pickup bar and 8 full bars: 8 bar lines between them, plus the staff's own lines.
  assert.ok((await page.locator("#staff .vf-stavebarline").count()) >= 8);
  // A different time signature regroups the same notes.
  const before = await page.locator("#staff .vf-stavebarline").count();
  await more();
  await page.selectOption("#time", "4/4");
  assert.notEqual(await page.locator("#staff .vf-stavebarline").count(), before);
  assert.deepEqual(errors, []);
  await page.close();
});

test("metronome and count-in", async () => {
  await openApp();
  await listenToSounds();
  for (const midi of [60, 62, 64, 65]) await page.click(`.key[data-midi="${midi}"]`); // one bar of 4/4
  await page.evaluate(() => (heard.length = 0));
  await more();
  await page.check("#metronome");
  await more();
  await page.check("#count-in");
  await more();
  await page.fill("#tempo", "600");
  await page.evaluate(() => {
    window.counts = [];
    const count = document.querySelector("#count");
    new MutationObserver(() => !count.hidden && counts.at(-1) !== count.textContent && counts.push(count.textContent))
      .observe(count, { childList: true, attributes: true, characterData: true, subtree: true });
  });
  await page.click("#play");
  await page.waitForFunction(() => nsp.state.highlight === 3);
  await page.waitForFunction(() => !nsp.state.playing, null, { timeout: 5000 });
  // A bar of clicks first, then a click with every note; the first beat of each bar is loud.
  assert.equal(await page.evaluate(() => heard.join(" ")), "TICK tick tick tick TICK note tick note tick note tick note");
  // The count-in is also shown, big over the staff, and gone once the music plays.
  assert.equal(await page.evaluate(() => counts.join(" ")), "1 2 3 4");
  assert.equal(await page.isHidden("#count"), true);
  assert.deepEqual(errors, []);
  await page.close();
});

test("a loop plays its bars again and again", async () => {
  await openApp();
  for (const midi of [60, 62, 64, 65, 67, 69, 71, 72]) await page.click(`.key[data-midi="${midi}"]`); // two bars
  await page.click("#loop"); // 🔁 Repeat, on the top bar
  assert.equal(await page.getAttribute("#loop", "aria-pressed"), "true");
  assert.equal(await page.inputValue("#loop-to"), "2");
  await more();
  await page.fill("#loop-from", "2");
  await page.dispatchEvent("#loop-from", "change");
  await more();
  await page.fill("#tempo", "600");
  await page.evaluate(() => {
    window.seen = [];
    setInterval(() => nsp.state.highlight >= 0 && seen.at(-1) !== nsp.state.highlight && seen.push(nsp.state.highlight), 5);
  });
  await page.click("#play");
  await page.waitForFunction(() => seen.filter((i) => i === 4).length >= 2, null, { timeout: 5000 }); // bar 2 came round again
  await page.click("#stop");
  const seen = await page.evaluate(() => seen);
  assert.ok(seen.every((i) => i >= 4 && i <= 7), `only bar 2 plays: ${seen}`);
  assert.equal(await page.evaluate(() => nsp.state.playing), false);
  assert.deepEqual(errors, []);
  await page.close();
});

test("the bars to repeat are numbered as on the staff, a pickup as bar 0", async () => {
  await openApp();
  await pickSong("saints"); // 3 beats of pickup ("Oh when the"), then 4/4
  await page.click("#stop");
  await page.click("#loop");
  const range = () => page.evaluate(async () => (await import("/js/playback.js")).playRange());
  assert.equal(await page.getAttribute("#loop-from", "min"), "0");
  assert.equal(await page.inputValue("#loop-from"), "0");
  await more();
  for (const [id, value] of [["#loop-to", "1"], ["#loop-from", "1"]]) {
    await page.fill(id, value);
    await page.dispatchEvent(id, "change");
  }
  assert.deepEqual(await range(), { from: 3, to: 7 }); // bar 1: the first full bar
  await page.fill("#loop-from", "0");
  await page.dispatchEvent("#loop-from", "change");
  assert.deepEqual(await range(), { from: 0, to: 7 }); // with the pickup
  assert.deepEqual(errors, []);
  await page.close();
});

test("a selected note: Play starts from there", async () => {
  await openApp();
  for (const midi of [60, 62, 64, 65, 67, 69, 71, 72]) await page.click(`.key[data-midi="${midi}"]`);
  await page.locator("#staff .note-target").nth(5).click(); // A4
  assert.equal((await page.textContent("#play")).trim(), "▶ Play from here");
  await more();
  await page.fill("#tempo", "600");
  await page.evaluate(() => {
    window.seen = [];
    setInterval(() => nsp.state.highlight >= 0 && seen.at(-1) !== nsp.state.highlight && seen.push(nsp.state.highlight), 5);
  });
  await page.click("#play");
  await page.waitForFunction(() => !nsp.state.playing && seen.length, null, { timeout: 5000 });
  const seen = await page.evaluate(() => seen);
  assert.equal(seen[0], 5, `starts at the selected note: ${seen}`);
  assert.ok(seen.every((i) => i >= 5));
  // With 🔁 Repeat on, it repeats from the selected note.
  await page.click("#loop");
  assert.equal((await page.textContent("#play")).trim(), "▶ Play from here");
  await page.evaluate(() => (seen.length = 0));
  await page.click("#play");
  await page.waitForFunction(() => seen.filter((i) => i === 5).length >= 2, null, { timeout: 5000 }); // came round again
  await page.click("#stop");
  const repeated = await page.evaluate(() => seen);
  assert.ok(repeated.every((i) => i >= 5), `repeats from the selected note: ${repeated}`);
  // Repeat switched off while playing: it plays to the end and stops.
  await page.click("#play");
  await page.waitForFunction(() => nsp.state.playing);
  await page.click("#loop");
  await page.waitForFunction(() => !nsp.state.playing, null, { timeout: 5000 });
  await page.click('[data-edit="done"]');
  assert.equal((await page.textContent("#play")).trim(), "▶ Play");
  assert.deepEqual(errors, []);
  await page.close();
});

test("chords: hold a key and press others; a MIDI keyboard plays along", async () => {
  await newPage();
  // A pretend USB keyboard: the test plays it with window.midiKey(type, note).
  await page.addInitScript(() => {
    const input = { state: "connected", type: "input", onmidimessage: null };
    window.midiKey = (status, note) => input.onmidimessage({ data: [status, note, status === 0x90 ? 100 : 0] });
    navigator.requestMIDIAccess = async () => ({ inputs: new Map([["k", input]]), onstatechange: null });
  });
  await page.goto(URL);
  await page.waitForFunction(() => window.nsp);
  await page.keyboard.down("a"); // C4, held
  await page.waitForTimeout(150);
  await page.keyboard.press("d"); // E4 while C4 is held
  await page.keyboard.press("g"); // G4
  await page.keyboard.up("a");
  await page.waitForTimeout(150);
  await page.keyboard.press("f"); // nothing held any more: a new note
  assert.equal(await events(), "C4+E4+G4 F4");
  await page.click("#undo");
  assert.equal(await events(), "C4+E4+G4"); // the chord is undone in one go
  // The MIDI keyboard
  await page.click('[data-tab="keyboard"]'); // the settings are on the Keyboard tab
  await page.click("#midi-connect");
  await page.waitForFunction(() => document.querySelector("#midi-status").textContent.includes("connected"));
  await page.evaluate(() => midiKey(0x90, 72));
  await page.evaluate(() => midiKey(0x80, 72));
  assert.equal(await events(), "C4+E4+G4 C5");
  // Legato on a real piano: the next key goes down before the last comes up. Two notes, not a chord.
  await page.evaluate(() => midiKey(0x90, 74));
  await page.waitForTimeout(150);
  await page.evaluate(() => midiKey(0x90, 76));
  await page.evaluate(() => midiKey(0x80, 74));
  await page.evaluate(() => midiKey(0x80, 76));
  // Struck together: a chord.
  await page.evaluate(() => (midiKey(0x90, 60), midiKey(0x90, 64)));
  await page.evaluate(() => (midiKey(0x80, 60), midiKey(0x80, 64)));
  assert.equal(await events(), "C4+E4+G4 C5 D5 E5 C4+E4");
  assert.deepEqual(errors, []);
  await page.close();
});

test("the piano grows to have a key for every note of the song", async () => {
  await openApp();
  assert.equal(await page.locator(".key").count(), 37); // C3 … C6
  await page.evaluate(() =>
    nsp.setSong({ parts: [{ clef: "bass", events: [{ notes: [{ letter: "D", accidental: "", octave: 2 }], duration: "q" }] }] })
  );
  assert.equal(await page.locator('.key[data-midi="38"]').count(), 1); // D2
  assert.equal(await page.locator(".key").count(), 49); // C2 … C6
  // Practising that note: its key lights up, and playing it finishes.
  await page.click("#practice");
  await page.click("#practice-wait");
  assert.equal(await page.locator('.key.hint[data-midi="38"]').count(), 1);
  await page.click('.key[data-midi="38"]');
  assert.match(await page.textContent("#practice-hint"), /Well done/);
  await page.click("#undo"); // back to the empty staff: the usual piano again
  assert.equal(await page.locator(".key").count(), 37);
  assert.deepEqual(errors, []);
  await page.close();
});

test("every instrument plays: single notes, held notes and chords", async () => {
  await openApp();
  await page.click('[data-tab="keyboard"]'); // the settings are on the Keyboard tab
  const sounds = await page.$$eval("#sound option", (options) => options.map((o) => o.value));
  assert.deepEqual(sounds, ["piano", "violin", "cello", "flute", "trumpet", "harp", "guitar", "synth"]);
  await page.uncheck("#write"); // just play
  for (const sound of sounds) {
    await page.selectOption("#sound", sound); // plays a chord to hear it
    await page.click('.key[data-midi="60"]');
    // A held chord, let go together: every note stops (nothing keeps ringing).
    await page.evaluate(async () => {
      const audio = await import("/js/audio.js");
      const c = { letter: "C", accidental: "", octave: 4 }, e = { letter: "E", accidental: "", octave: 4 };
      await Promise.all([audio.noteOn("a", c), audio.noteOn("b", e)]);
      audio.noteOff("a");
      audio.noteOff("b");
      audio.stop();
    });
  }
  // Each one really sounds, not too soft and not too loud: a chord rendered without speakers.
  const levels = await page.evaluate(async (names) => {
    const { pluckedStrings, RECORDED } = await import("/js/audio.js");
    const out = {};
    for (const name of names) {
      const chord = name === "flute" ? ["C5", "E5", "G5"] : ["C4", "E4", "G4"]; // (a flute starts at C4)
      // A guitar's pluck starts with random noise, so each strum is a little different: four of them
      const times = name === "guitar" ? 4 : 1;
      let peak = 0, sum = 0, samples = 0;
      for (let i = 0; i < times; i++) {
        const buffer = await Tone.Offline(async () => {
          if (name === "guitar") return pluckedStrings().triggerAttackRelease(chord.map((n) => Tone.Frequency(n).toFrequency()), 0.5, 0.05);
          const { notes, volume } = RECORDED[name];
          const urls = Object.fromEntries(notes.split(" ").map((n) => [n.replace("s", "#"), `${n}.mp3`]));
          const sampler = new Tone.Sampler({ urls, baseUrl: `sounds/${name}/`, volume }).toDestination();
          await Tone.loaded();
          sampler.triggerAttackRelease(chord, 0.5, 0.05);
        }, 1.2);
        const data = buffer.getChannelData(0);
        for (const x of data) (peak = Math.max(peak, Math.abs(x))), (sum += x * x);
        samples += data.length;
      }
      out[name] = { peak: +peak.toFixed(3), rms: +Math.sqrt(sum / samples).toFixed(4) };
    }
    return out;
  }, sounds.filter((s) => s !== "synth"));
  for (const [name, { peak, rms }] of Object.entries(levels)) {
    assert.ok(rms > 0.03 && rms < 0.11, `${name} is about as loud as the others, the piano about 0.07 (rms ${rms})`);
    assert.ok(peak < 1, `${name} does not clip (peak ${peak})`);
  }
  // Playing the staff with another instrument
  await page.check("#write");
  for (const midi of [60, 64, 67]) await page.click(`.key[data-midi="${midi}"]`);
  await page.selectOption("#sound", "guitar");
  await page.click("#play");
  await page.waitForFunction(() => nsp.state.highlight === 2);
  await page.click("#stop");
  assert.equal(await events(), "C4 E4 G4");
  assert.deepEqual(errors, []);
  await page.close();
});

test("a song from the list is loaded and played", async () => {
  await openApp();
  await page.click('[data-tab="songs"]');
  assert.ok((await page.locator(".song").count()) >= 8);
  await pickSong("ode-to-joy");
  assert.equal(await page.inputValue("#tempo"), "100");
  assert.match(await events(0), /^E4 E4 F4 G4/);
  assert.match(await events(1), /^C3\+E3\+G3 /);
  await page.waitForFunction(() => nsp.state.highlight >= 1);
  await page.click("#stop");
  await pickSong("fur-elise");
  assert.equal(await page.evaluate(() => nsp.state.song.parts.length), 1);
  assert.match(await events(), /^E5 D#5 E5/);
  assert.equal(await page.locator(".song.selected").count(), 1);
  // Stop right away, while the song may still be starting: it must not start afterwards.
  await page.click("#stop");
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => nsp.state.highlight), -1);
  assert.deepEqual(errors, []);
  await page.close();
});

test("a guitar, violin, cello or harp sound shows that instrument, which plays and writes like the piano", async () => {
  await openApp();
  await page.click('[data-tab="keyboard"]');
  await page.selectOption("#sound", "guitar");
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-guitar");
  assert.equal(await page.locator("#piano .string-name").count(), 6);
  assert.equal(await page.locator("#piano .key.spot").count(), 6 * 13); // open strings and 12 frets
  // C4 is on three strings: any of them writes it, and all of them light up
  assert.equal(await page.locator('#piano [data-midi="60"]').count(), 3);
  await page.locator('#piano [data-midi="60"]').first().click();
  await page.locator('#piano [data-midi="64"]').last().click(); // the open high E string
  assert.equal(await events(), "C4 E4");
  // Practice shows the next note in every place it can be played
  await page.click("#practice");
  await page.click("#practice-wait");
  assert.equal(await page.locator('#piano .hint[data-midi="60"]').count(), 3);
  await page.click("#practice"); // stop practising
  // A song higher than 12 frets: the fingerboard reaches up to its highest note
  await page.evaluate(() => nsp.setSong({ parts: [{ clef: "treble", events: [{ notes: [{ letter: "A", accidental: "", octave: 5 }], duration: "q" }] }] }));
  assert.equal(await page.locator("#piano .key.spot").count(), 6 * 18); // A5 is the 17th fret of the high E string
  // As high as D6 (Blue Danube, Eine kleine Nachtmusik): 22 frets, still a guitar
  await page.evaluate(() => nsp.setSong({ parts: [{ clef: "treble", events: [{ notes: [{ letter: "D", accidental: "", octave: 6 }], duration: "q" }] }] }));
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-guitar");
  assert.equal(await page.locator("#piano .key.spot").count(), 6 * 23);
  await page.evaluate(() => nsp.setSong({ parts: [{ clef: "treble", events: [{ notes: [{ letter: "A", accidental: "", octave: 5 }], duration: "q" }] }] }));
  // Violin and cello: four strings, no frets; harp: strings where the keys were
  await page.selectOption("#sound", "violin");
  assert.deepEqual(await page.$$eval("#piano .string-name", (s) => s.map((x) => x.textContent)), ["E", "A", "D", "G"]);
  assert.equal(await page.locator("#piano .fret-mark").count(), 0);
  assert.equal(await page.isVisible("#board-note"), false);
  // D6 (the highest of the sample songs) is still on a cello, up the A string
  await page.evaluate(() => nsp.setSong({ parts: [{ clef: "treble", events: [{ notes: [{ letter: "D", accidental: "", octave: 6 }], duration: "q" }] }] }));
  await page.selectOption("#sound", "cello");
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-cello");
  // E6 is higher than a cello goes: piano keys instead, and a note says why
  await page.evaluate(() => nsp.setSong({ parts: [{ clef: "treble", events: [{ notes: [{ letter: "E", accidental: "", octave: 6 }], duration: "q" }] }] }));
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-keys");
  assert.match(await page.textContent("#board-note"), /notes a cello cannot play/);
  assert.equal(await page.isVisible("#board-note"), true);
  // A song it can play: the cello's strings, and the note goes
  await page.evaluate(() => nsp.setSong({ parts: [{ clef: "bass", events: [{ notes: [{ letter: "C", accidental: "", octave: 3 }], duration: "q" }] }] }));
  assert.deepEqual(await page.$$eval("#piano .string-name", (s) => s.map((x) => x.textContent)), ["A", "D", "G", "C"]);
  assert.equal(await page.getAttribute('#piano [data-midi="48"]', "aria-label").then((l) => l.includes("G string, place 5")), true);
  assert.equal(await page.isVisible("#board-note"), false);
  // Two hands on a violin: its strings for the melody; practising the left hand (below a violin), piano keys
  await page.selectOption("#sound", "violin");
  await page.evaluate(() =>
    nsp.setSong({
      parts: [
        { clef: "treble", events: [{ notes: [{ letter: "E", accidental: "", octave: 5 }], duration: "q" }] },
        { clef: "bass", events: [{ notes: [{ letter: "C", accidental: "", octave: 3 }], duration: "q" }] },
      ],
    })
  );
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-violin");
  await page.click("#practice");
  await page.click('#hand-choice [data-hand="left"]');
  await page.click("#practice-wait");
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-keys");
  assert.equal(await page.locator('#piano .hint[data-midi="48"]').count(), 1); // the C3 to play is there
  assert.match(await page.textContent("#board-note"), /notes a violin cannot play/);
  await page.click("#practice"); // stop: the melody fits again
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-violin");
  await page.selectOption("#sound", "harp");
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-harp");
  await page.click('#piano [data-midi="69"]');
  assert.match(await events(), /E5 A4$/);
  // Back to a piano sound: piano keys again, also after a reload
  await page.selectOption("#sound", "synth");
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-keys");
  assert.ok((await page.locator("#piano .key.white").count()) >= 22);
  await page.selectOption("#sound", "guitar");
  await page.reload();
  await page.waitForFunction(() => window.nsp);
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-guitar");
  assert.deepEqual(errors, []);
  await page.close();
});

test("flute and trumpet show how to finger the note just played", async () => {
  await openApp();
  await page.click('[data-tab="keyboard"]');
  assert.equal(await page.isVisible("#fingering"), false); // the piano has no chart
  await page.selectOption("#sound", "trumpet");
  assert.equal(await page.isVisible("#fingering"), true);
  // The trumpet's own picture: each note from F♯3 to D6, with its valves drawn on it
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-trumpet");
  assert.equal(await page.locator("#piano .key.note").count(), 33);
  assert.equal(await page.getAttribute('#piano [data-midi="62"]', "aria-label"), "D4, valves 1 + 3");
  assert.equal(await page.locator('#piano [data-midi="62"] .mini i.down').count(), 2);
  const valves = () => page.$$eval("#fingering .valve.down", (v) => v.map((x) => x.textContent).join(""));
  await page.click('.key[data-midi="60"]'); // C4: open
  assert.equal(await valves(), "");
  assert.match(await page.textContent("#fingering"), /C4.*Open/);
  await page.click('.key[data-midi="62"]'); // D4: valves 1 and 3
  assert.equal(await valves(), "13");
  await page.keyboard.press("c"); // an octave lower on the computer keyboard
  await page.keyboard.press("w"); // C♯3: below a trumpet
  await page.keyboard.press("x");
  assert.match(await page.textContent("#fingering"), /C♯3 \/ D♭3.*Not on a trumpet/);
  // A song with a note the trumpet does not have: piano keys, and a note says why
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-keys");
  assert.match(await page.textContent("#board-note"), /notes a trumpet cannot play/);
  // Flute: its own picture (B3 to C7) for a song it can play
  await page.selectOption("#sound", "flute");
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-keys"); // (C♯3 is below a flute too)
  await page.keyboard.press("Control+z"); // take the C♯3 back
  assert.equal(await events(), "C4 D4");
  assert.equal(await page.getAttribute("#piano", "class"), "piano layout-flute");
  assert.equal(await page.locator("#piano .key.note").count(), 38);
  assert.match(await page.getAttribute('#piano [data-midi="70"]', "aria-label"), /^A♯4, thumb on B♭, left 1, E♭ key$/);
  await page.keyboard.press("c");
  await page.keyboard.press("w"); // C♯3 again, for the practice below
  await page.keyboard.press("x");
  const closed = () => page.$$eval("#fingering .down", (k) => k.map((x) => x.title).join(", "));
  await page.click('.key[data-midi="67"]'); // G4: thumb, the left hand's three fingers, the E♭ key
  assert.equal(await closed(), "Left thumb, Left index, Left middle, Left ring, E♭ key (right little finger)");
  await page.click('.key[data-midi="70"]'); // B♭4: the thumb on the B♭ lever
  assert.match(await closed(), /^Left thumb on the B♭ lever, Left index, E♭ key/);
  // Practising: the chart shows the next note to play
  await page.click("#practice");
  await page.click("#practice-wait");
  assert.match(await page.textContent("#fingering"), /^C4/); // the first note written (C4 D4 C♯3 G4 B♭4)
  await page.click("#practice");
  // Every note of each range has a fingering
  const missing = await page.evaluate(async () => {
    const { FINGERINGS } = await import("/js/fingering.js");
    const gaps = [];
    for (let m = 59; m <= 96; m++) if (!FINGERINGS.FLUTE[m]) gaps.push(`flute ${m}`);
    for (let m = 54; m <= 86; m++) if (FINGERINGS.TRUMPET[m] == null) gaps.push(`trumpet ${m}`);
    return gaps;
  });
  assert.deepEqual(missing, []);
  // A new song: the chart starts at its first note (not the last note of the old song)
  await page.evaluate(() => nsp.setSong({ parts: [{ clef: "treble", events: [{ notes: [{ letter: "E", accidental: "", octave: 5 }], duration: "q" }] }] }));
  assert.match(await page.textContent("#fingering"), /^E5/);
  await page.selectOption("#sound", "synth");
  assert.equal(await page.isVisible("#fingering"), false);
  assert.deepEqual(errors, []);
  await page.close();
});

test("violin, cello, flute, trumpet and harp are recordings, loaded when chosen", async () => {
  await openApp();
  await page.click('[data-tab="keyboard"]');
  const loaded = [];
  page.on("response", (r) => /sounds\/(violin|cello|trumpet|flute|harp)\//.test(r.url()) && loaded.push(r.url().split("/sounds/")[1]));
  for (const [sound, files] of [["violin", 15], ["cello", 13], ["trumpet", 11], ["flute", 10], ["harp", 21]]) {
    await page.selectOption("#sound", sound); // its chord to hear it starts the loading
    await page.evaluate(async (s) => { // (waitForFunction would not wait for an async check)
      const audio = await import("/js/audio.js");
      for (let waited = 0; !audio.soundReady(s); waited += 100) {
        if (waited > 20000) throw new Error(`${s} did not load`);
        await new Promise((r) => setTimeout(r, 100));
      }
    }, sound);
    assert.equal(loaded.filter((f) => f.startsWith(sound + "/")).length, files);
    // A key played now sounds through the recordings
    const played = await page.evaluate(async () => {
      const calls = [];
      const proto = Tone.Sampler.prototype, attack = proto.triggerAttack;
      proto.triggerAttack = function (...a) { calls.push(a[0]); return attack.apply(this, a); };
      const audio = await import("/js/audio.js");
      await audio.noteOn("t", { letter: "A", accidental: "", octave: 4 });
      audio.noteOff("t");
      proto.triggerAttack = attack;
      return calls;
    });
    assert.equal(played.length, 1, `${sound} plays a recording`);
  }
  assert.deepEqual(errors, []);
  await page.close();
});
