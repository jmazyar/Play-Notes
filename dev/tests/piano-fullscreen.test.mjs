// Browser test: the ⤢ full screen piano, with big keys for phones.
// Run with:  cd dev && node --test tests/piano-fullscreen.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startServer } from "../serve.mjs";

const PORT = 8772;
const URL = `http://127.0.0.1:${PORT}/`;
let server, browser;

before(async () => {
  server = await startServer(PORT);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

async function openApp(options = {}) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, ...options });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem("playnotes-welcomed", "1")); // no welcome screen
  if (options.noFullscreen) await page.addInitScript(() => {
    // Like an iPhone: no full screen for elements.
    Element.prototype.requestFullscreen = undefined;
    Element.prototype.webkitRequestFullscreen = undefined;
  });
  await page.goto(URL);
  await page.waitForFunction(() => window.nsp);
  return { page, errors };
}

const isFull = (page) =>
  page.evaluate(() => {
    const card = document.querySelector(".piano-card");
    return document.fullscreenElement === card || card.classList.contains("full");
  });
const keyHeight = (page) => page.evaluate(() => document.querySelector('.key[data-midi="60"]').getBoundingClientRect().height);
const written = (page) => page.evaluate(() => nsp.state.song.parts[0].events.length);

async function checkFullScreen(page, errors, closeWith) {
  const before = await keyHeight(page);
  await page.click("#piano-full");
  await page.waitForFunction(() => document.querySelector(".piano-card").classList.contains("full"));
  assert.ok(await isFull(page));
  const tall = await keyHeight(page);
  assert.ok(tall > before * 2, `keys are taller: ${before} → ${tall}`);
  assert.match(await page.getAttribute("#piano-full", "aria-label"), /Close/);
  // A key still sounds and writes a note.
  const notes = await written(page);
  await page.click('.key[data-midi="60"]');
  assert.equal(await written(page), notes + 1);
  await closeWith();
  await page.waitForFunction(() => !document.querySelector(".piano-card").classList.contains("full") && !document.fullscreenElement);
  assert.equal(await isFull(page), false);
  assert.equal(await page.evaluate(() => document.fullscreenElement), null);
  assert.equal(Math.round(await keyHeight(page)), Math.round(before));
  assert.equal(await page.getAttribute("#piano-full", "aria-label"), "Full screen piano");
  assert.deepEqual(errors, []);
}

test("the full screen piano: big keys that still write notes, and back", async () => {
  const { page, errors } = await openApp();
  await checkFullScreen(page, errors, () => page.click("#piano-full"));
  await page.close();
});

test("without the browser's full screen (iPhone), the piano covers the page; Esc and Back close it", async () => {
  const { page, errors } = await openApp({ noFullscreen: true });
  await checkFullScreen(page, errors, () => page.keyboard.press("Escape"));
  await checkFullScreen(page, errors, () => page.goBack());
  assert.equal(new globalThis.URL(page.url()).pathname, "/"); // still in the app
  await checkFullScreen(page, errors, () => page.click("#piano-full"));
  await page.close();
});

test("a piano wider than the screen has ‹ › buttons; a wide screen gets more octaves instead", async () => {
  const { page, errors } = await openApp();
  const scroll = () => page.evaluate(() => document.querySelector(".piano-scroll").scrollLeft);
  assert.equal(await page.isVisible("#piano-forward"), true);
  await page.evaluate(() => (document.querySelector(".piano-scroll").scrollLeft = 0));
  await page.waitForFunction(() => document.querySelector("#piano-back").disabled); // at the low end
  // Pressing moves it at once, before the button is let go
  const box = await page.locator("#piano-forward").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector(".piano-scroll").scrollLeft > 150); // most of a screen higher
  // Held down, it glides on, and stops when let go
  const first = await scroll();
  await page.waitForFunction((was) => document.querySelector(".piano-scroll").scrollLeft > was + 50, first + 100);
  await page.mouse.up();
  const stopped = await scroll();
  await page.waitForTimeout(500);
  assert.ok((await scroll()) - stopped < 20, "it stops when let go");
  // The keyboard: Tab to it, Enter moves one step
  assert.equal(await page.isEnabled("#piano-back"), true);
  const moved = await scroll();
  await page.focus("#piano-back");
  await page.keyboard.press("Enter");
  await page.waitForFunction((was) => document.querySelector(".piano-scroll").scrollLeft < was - 150, moved);
  // A desktop screen: no buttons, and C2–C7 rather than very wide keys
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForFunction(() => document.querySelectorAll("#piano .key.white").length === 36);
  assert.equal(await page.isVisible("#piano-forward"), false);
  // Back to a phone: the usual C3–C6 again
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.querySelectorAll("#piano .key.white").length === 22);
  assert.deepEqual(errors, []);
  await page.close();
});

test("on a touch screen, a tap on › moves once, and a held finger glides on (even sliding a little)", async () => {
  const { page, errors } = await openApp({ isMobile: true });
  const scroll = () => page.evaluate(() => document.querySelector(".piano-scroll").scrollLeft);
  await page.evaluate(() => (document.querySelector(".piano-scroll").scrollLeft = 0));
  const cdp = await page.context().newCDPSession(page);
  const box = await page.locator("#piano-forward").boundingBox();
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const touch = (type, points = [at]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  // A tap: one step (not two: the click after the touch is not counted again)
  await touch("touchStart");
  await touch("touchEnd", []);
  await page.waitForTimeout(600);
  const tapped = await scroll();
  assert.ok(tapped > 150, `a tap moves most of a screen (${tapped})`);
  // A held finger that wobbles: still gliding, no page scroll or menu instead
  await page.evaluate(() => (document.querySelector(".piano-scroll").scrollLeft = 0));
  await touch("touchStart");
  await page.waitForTimeout(450);
  await touch("touchMove", [{ x: at.x + 12, y: at.y + 30 }]);
  const before = await scroll();
  await page.waitForTimeout(300);
  assert.ok((await scroll()) > before + 40, "it keeps gliding while the finger is held");
  await touch("touchEnd", []);
  const stopped = await scroll();
  await page.waitForTimeout(400);
  assert.ok((await scroll()) - stopped < 20, "it stops when the finger lifts");
  assert.deepEqual(errors, []);
  await page.close();
});
