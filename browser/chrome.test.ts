// Chrome for the page tests, and how it goes however a test ends.
import assert from "node:assert/strict";
import { browse, type Page } from "./page.ts";

/** Save a file with this in it, the way a page does. */
const save = (page: Page, name: string, text: string) =>
  page.ask(`(() => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([${text}]));
    link.download = ${JSON.stringify(name)};
    link.click();
  })()`);
const blank = "data:text/html,";

Deno.test("Chrome quits even if a test ends while it's still saving", async () => {
  const over = new AbortController();
  const serve = ({ url }: Request) => {
    if (!url.endsWith("/long")) return new Response("", { headers: { "content-type": "text/html" } });
    // This one never ends.
    const start = (file: ReadableStreamDefaultController) => file.enqueue(new Uint8Array(1));
    return new Response(new ReadableStream({ start }), {
      headers: { "content-type": "application/zip", "content-disposition": "attachment" },
    });
  };
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, signal: over.signal, onListen: () => {} },
    serve,
  );
  try {
    await browse(`http://127.0.0.1:${server.addr.port}/`, async (page) => {
      await page.ask("void (document.body.appendChild(document.createElement('iframe')).src = '/long')");
      // They begin in order, so once a short one is there, the long one has begun.
      await save(page, "Short.txt", '"all of it"');
      assert.equal(await page.saved("Short.txt"), "all of it");
    });
  } finally {
    over.abort();
    await server.finished;
  }
});

Deno.test("Chrome quits even if a test ends just as it begins to save", async () => {
  // It's a matter of moments whether Chrome has begun by then, so try it a few times.
  for (let i = 0; i < 4; i++) await browse(blank, (page) => save(page, "Song.txt", '"x".repeat(1e5)'));
});

Deno.test("you get each file a page saves once, in the order it saved them, even an empty one", async () => {
  await browse(blank, async (page) => {
    for (const text of ["first", "", "third"]) {
      await save(page, "Song.txt", JSON.stringify(text));
      assert.equal(await page.saved("Song.txt"), text);
    }
    for (const text of ["fourth", "fifth"]) await save(page, "Song.txt", JSON.stringify(text));
    assert.deepEqual([await page.saved("Song.txt"), await page.saved("Song.txt")], ["fourth", "fifth"]);
  });
});

Deno.test("what went wrong in a test is what you hear, and Chrome has still gone", async () => {
  let kept: Page | undefined;
  await assert.rejects(
    browse(blank, (page) => {
      kept = page;
      return Promise.reject(new Error("The test's own"));
    }),
    /The test's own/,
  );
  await assert.rejects(kept!.ask("1"), /Chrome has gone/);
});
