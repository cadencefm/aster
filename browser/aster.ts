// The built site in a real Chrome, and what you'd do in it.
import assert from "node:assert/strict";
import { files } from "../tools/files.ts";
import type { Stage } from "../web/sky/layout.ts";
import { browse, type Page } from "./chrome.ts";

/** The song in the tab, as it's kept. */
export const song = "JSON.parse(localStorage.getItem(sessionStorage.getItem('aster:here')) ?? 'null')";
/** How loud it is, as the meter shows it. That's 0 when there's nothing to hear. */
export const loudness = `Math.max(...[...document.querySelectorAll("#meter i")].map((bar) =>
  parseFloat(getComputedStyle(bar).getPropertyValue("--level")) || 0))`;

/** Serve the site from a folder, as some hosts do, so a path that only works from the top goes missing. */
const folder = "/aster/", site = files(new URL("../dist/", import.meta.url));
function serve(request: Request) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(folder)) return new Response("Not found", { status: 404 });
  url.pathname = url.pathname.slice(folder.length - 1);
  return site(new Request(url));
}

/** Somewhere Aster is published already, to try that instead of what's in dist/. */
export const published = Deno.env.get("SITE");

/** Open Aster with an empty sky. Afterwards nothing may have gone wrong in the page. */
export async function visit(use: (page: Page) => Promise<void>, how?: Parameters<typeof browse>[2]) {
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, serve);
  try {
    await browse(published ?? `http://127.0.0.1:${server.addr.port}${folder}`, async (page) => {
      await page.until("!document.querySelector('#welcome').hidden", "an empty sky");
      await use(page);
      assert.deepEqual(page.wrong, []);
    }, how);
  } finally {
    await server.shutdown();
  }
}

/** Press something on the page, by its selector. */
export const pressing = (page: Page) => async (what: string) => {
  const { x, y } = await page.middle(what);
  await page.press(x, y);
};
/** Wait for the view to come to rest. The sky is busy for as long as it's on its way. */
export const settle = (page: Page) =>
  page.until(
    "new Promise(requestAnimationFrame).then(() => document.querySelector('#sky').ariaBusy === 'false')",
    "the view to come to rest",
  );
/** The room the page leaves for the sky, when there's nothing over it. */
export const stage = (page: Page): Promise<Stage> =>
  page.ask(`(() => {
    const at = document.querySelector("#room").getBoundingClientRect();
    return {
      width: innerWidth,
      height: innerHeight,
      top: at.top,
      bottom: innerHeight - at.bottom,
      under: innerHeight - document.querySelector("#whole").getBoundingClientRect().bottom,
      side: at.left,
      lined: getComputedStyle(document.querySelector("#compass")).display === "flex",
    };
  })()`);

export const playing = "(document.querySelector('#play').ariaLabel === 'Pause')";

/** Whether you've moved from how a ring is when you come to it. Then there's a button to fit it again. */
export const closer = "document.querySelector('#fit').checkVisibility()";

/** From the whole sky of the example to the core, then the first thing round it, then into that. */
export async function toSection(page: Page) {
  const { x, y } = await page.middle("#sky");
  await page.press(x, y - 24);
  await settle(page);
  await page.press(x + 100, y - 90);
  await page.key("s");
}

/** Have no room for songs for as long as `window.full` is set. */
export const full = `(() => {
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (...what) {
    if (window.full && this === localStorage) throw new DOMException("Full", "QuotaExceededError");
    set.apply(this, what);
  };
})()`;

/** Take hold of a dial, move this far up, and let go. */
export async function turn(page: Page, which: number, up: number) {
  const { x, y } = await page.middle(`#dials .dial:nth-child(${which + 1}) svg`);
  await page.mouse("mouseMoved", x, y);
  await page.mouse("mousePressed", x, y);
  await page.mouse("mouseMoved", x, y - up);
  await page.mouse("mouseReleased", x, y - up);
}

/** Open a song from a file, as the file picker would. `made` is some JavaScript for what's in it. */
export async function opening(page: Page, made: string, name: string) {
  await page.ask(`(() => {
    const chosen = new DataTransfer(), file = document.querySelector("#file");
    chosen.items.add(new File([JSON.stringify({ ...${made}, name: ${
    JSON.stringify(name)
  } })], "song.aster.json"));
    file.files = chosen.files;
    file.dispatchEvent(new Event("change"));
  })()`);
  await page.until(`document.title.startsWith(${JSON.stringify(name)})`, "the song in the file");
}

export const said = "document.querySelector('#message').textContent";

/** Long enough that it's nowhere near saved by the end of a test. */
export const longer = `{ ...${song}, visits: Array.from({ length: 400 }, (_, i) =>
  ({ ...${song}.visits[i % ${song}.visits.length], id: "v" + i })) }`;

export const loud = "!document.querySelector('#loud').hidden",
  asked = "document.querySelector('#loud span').textContent";

/** A page with one melody in the sky, and what you'd do with the key list. */
export async function melody(page: Page) {
  await page.key("w");
  await page.until(`${song}?.things.length > 0`, "a melody");
  const count = `${song}.things.filter(({ kind }) => kind === "phrase").length`;
  return {
    count,
    /** Press a list and choose from it. */
    async pick(list: string, value: string) {
      // An open list isn't part of the page, and takes the keys. So it's pressed without opening, then set.
      await page.ask(`document.querySelector("${list}").addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.target.focus();
      }, { once: true })`);
      const { x, y } = await page.middle(list);
      await page.press(x, y);
      await page.ask(`(() => {
        const list = document.querySelector("${list}");
        list.value = "${value}";
        list.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
      assert.equal(await page.ask(`document.activeElement.matches("${list}")`), true);
    },
    /** Press A, which should give you another melody and leave the key as it is. */
    async another(when: string) {
      const had = await page.ask(count), tonic = await page.ask(`${song}.tonic`);
      await page.key("a");
      await page.until(`${count} === ${had + 1}`, `another melody, ${when}`);
      assert.equal(await page.ask(`${song}.tonic`), tonic);
      // There's a place to put the next one once you're there.
      await settle(page);
    },
  };
}

/** Wider letters than most, for anyone whose computer or phone doesn't have the ones we chose. */
export const wide =
  `void document.styleSheets[0].insertRule("* { font-family: Verdana, 'DejaVu Sans', sans-serif !important }")`;
