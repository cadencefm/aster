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
const published = Deno.env.get("SITE");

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
