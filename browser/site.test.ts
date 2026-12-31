// Opens the built site in Chrome and writes some music in it.
import assert from "node:assert/strict";
import { files } from "../tools/files.ts";
import { browse, type Page } from "./chrome.ts";

const song = "JSON.parse(localStorage.getItem('aster:song') ?? 'null')";
const loudness = `Math.max(...[...document.querySelectorAll("#meter i")].map((bar) =>
  parseFloat(getComputedStyle(bar).getPropertyValue("--level")) || 0))`;

/** Serve the site from a folder, as some hosts do, so a path that only works from the top goes missing. */
const folder = "/aster/", site = files(new URL("../dist/", import.meta.url));
function serve(request: Request) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(folder)) return new Response("Not found", { status: 404 });
  url.pathname = url.pathname.slice(folder.length - 1);
  return site(new Request(url));
}

async function visit(use: (page: Page) => Promise<void>, how?: Parameters<typeof browse>[2]) {
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, serve);
  try {
    await browse(`http://127.0.0.1:${server.addr.port}${folder}`, async (page) => {
      await page.until("!document.querySelector('#welcome').hidden", "an empty sky");
      await use(page);
      assert.deepEqual(page.wrong, []);
    }, how);
  } finally {
    await server.shutdown();
  }
}

Deno.test("you can write a melody, hear it, and find it again when you come back", async () => {
  await visit(async (page) => {
    await page.key("w");
    await page.until(`${song}?.things.some(({ kind }) => kind === "phrase")`, "a melody");
    // The view takes a moment to travel to it.
    await new Promise((done) => setTimeout(done, 1500));
    const { x, y } = await page.middle("#sky");
    for (const [across, down] of [[0, -150], [150, 0], [0, 150]]) await page.press(x + across!, y + down!);
    await page.until(`${song}.things.find(({ kind }) => kind === "phrase").notes.length > 1`, "notes in it");
    await page.key("Escape");
    await page.key(" ");
    await page.until(`${loudness} > 5`, "sound");
    await page.until("document.querySelector('#play').ariaLabel === 'Pause'", "it to say it's playing");
    await page.key(" ");
    await page.until("document.querySelector('#play').ariaLabel === 'Play'", "it to stop");

    const kept = await page.ask(`JSON.stringify(${song})`);
    await page.reload();
    await page.until("document.querySelector('#welcome')?.hidden", "the song to come back");
    assert.equal(await page.ask(`JSON.stringify(${song})`), kept);
  });
});

Deno.test("a slow computer, whose frames begin before they're asked for, still draws everything", async () => {
  await visit(async (page) => {
    await page.ask(`(() => {
      const ask = requestAnimationFrame;
      window.requestAnimationFrame = (draw) => ask((now) => draw(now - 40));
    })()`);
    await page.key("w");
    await page.until(`${song}?.things.some(({ kind }) => kind === "phrase")`, "a melody");
    await new Promise((done) => setTimeout(done, 500));
  });
});

Deno.test("a song from a newer Aster is kept until a newer Aster can open it", async () => {
  await visit(async (page) => {
    const example = await page.middle("#example");
    await page.press(example.x, example.y);
    await page.until("document.title.startsWith('First light')", "the small song");
    const saveAs = (from: string, version: number) =>
      page.ask(`localStorage.setItem("${from}", JSON.stringify(
        { ...JSON.parse(localStorage.getItem("${from}")), version: ${version} }))`);
    await saveAs("aster:song", 1000);
    await page.reload();
    await page.until(
      "document.querySelector('#message').textContent.includes('newer Aster')",
      "it to say so",
    );

    // Nothing was written over it, so a newer Aster just opens it.
    const spare = "localStorage.getItem('aster:song:unread')";
    assert.notEqual(await page.ask(spare), null);
    await saveAs("aster:song", 1);
    await saveAs("aster:song:unread", 1);
    await page.reload();
    await page.until(`document.title.startsWith('First light') && ${spare} === null`, "the song to open");
    assert.equal(await page.ask("document.querySelector('#undo').disabled"), true);

    // This time something new is saved where the old song was.
    await saveAs("aster:song", 1000);
    await page.reload();
    await page.until(`${spare} !== null`, "the song to be set aside");
    await page.key("w");
    await page.until(`${song}.name === "New song" && ${song}.things.length > 0`, "a melody");
    await saveAs("aster:song:unread", 1);
    await page.reload();
    await page.until("document.title.startsWith('First light')", "the first song to come back");
    const undo = await page.middle("#undo");
    await page.press(undo.x, undo.y);
    await page.until(
      `${song}.name === "New song" && ${song}.things.length > 0`,
      "undo to go back to the melody",
    );
  });
});

Deno.test("the small song opens and plays on a phone, by touch", async () => {
  await visit(async (page) => {
    const example = await page.middle("#example");
    await page.tap(example.x, example.y);
    await page.until("document.title.startsWith('First light')", "the small song");
    const play = await page.middle("#play");
    await page.tap(play.x, play.y);
    await page.until(`${loudness} > 5`, "sound");
  }, { width: 390, height: 844 });
});
