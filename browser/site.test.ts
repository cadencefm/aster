// Opens the built site in Chrome and writes some music in it.
import assert from "node:assert/strict";
import { files } from "../tools/files.ts";
import { browse, type Page } from "./chrome.ts";

/** The song in the tab, as it's kept. */
const song = "JSON.parse(localStorage.getItem(sessionStorage.getItem('aster:here')) ?? 'null')";
const loudness = `Math.max(...[...document.querySelectorAll("#meter i")].map((bar) =>
  parseFloat(getComputedStyle(bar).getPropertyValue("--level")) || 0))`;

const playing = "(document.querySelector('#play').ariaLabel === 'Pause')";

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

const pressing = (page: Page) => async (what: string) => {
  const { x, y } = await page.middle(what);
  await page.press(x, y);
};
/** The names of the songs in this browser, in the order the menu has them. */
const listed = "[...document.querySelectorAll('#songs span')].map((each) => each.textContent).join()";

Deno.test("a new song leaves the last one in the menu, and you can go back to it", async () => {
  await visit(async (page) => {
    const press = pressing(page);
    await press("#example");
    await page.until("document.title.startsWith('First light')", "the small song");
    await press("#menu");
    await press("#new");
    await page.until("document.title.startsWith('New song')", "a new song");
    await page.key("w");
    await page.until(`${song}?.things.length > 0`, "a melody");
    await page.reload();
    await page.until("document.title.startsWith('New song')", "the new song to come back");

    await press("#menu");
    assert.equal(
      await page.ask("document.querySelector('#songs [aria-current]').textContent.slice(0, 8)"),
      "New song",
    );
    await press("#songs button:not([aria-current])");
    await page.until("document.title.startsWith('First light')", "the small song again");
    assert.equal(await page.ask("document.querySelector('#files').matches(':popover-open')"), false);

    // Taking it away leaves a quiet, empty sky with somewhere to start, and undo puts it all back.
    const start = "document.querySelector('[data-way=up]').checkVisibility()";
    await press("#play");
    await page.until(playing, "it to play");
    await press("#menu");
    await press("#discard");
    await page.until(`${song} === null && ${start} && !${playing}`, "an empty sky");
    const said = "document.querySelector('#message').textContent";
    assert.equal(await page.ask(said), "First light is gone. Undo brings it back until you close this page.");
    await press("#undo");
    await page.until(`${song}?.things.length > 0 && !${start}`, "the small song without the start over it");
    assert.equal(await page.ask(said), "");
  });
});

Deno.test("whichever way you open a song, the one you had is still there", async () => {
  await visit(async (page) => {
    const press = pressing(page);
    await page.key("w");
    await page.until(`${song}?.things.length > 0`, "a melody");
    await press("#play");
    await page.until(playing, "it to play");
    await press("#menu");
    await press("#first");
    await page.until(
      `document.title.startsWith('First light') && !${playing}`,
      "the small song, from its start",
    );

    await page.ask(`(() => {
      const chosen = new DataTransfer(), file = document.querySelector("#file");
      const text = JSON.stringify({ ...${song}, name: "From a file" });
      chosen.items.add(new File([text], "song.aster.json"));
      file.files = chosen.files;
      file.dispatchEvent(new Event("change"));
    })()`);
    await page.until("document.title.startsWith('From a file')", "the song in the file");
    await press("#menu");
    assert.equal(await page.ask(listed), "From a file,First light,New song");
  });
});

Deno.test("two pages with the same song follow each other, and so does the list of songs", async () => {
  await visit(async (page) => {
    const press = pressing(page);
    await press("#example");
    await page.until("document.title.startsWith('First light')", "the small song");
    await page.ask(`(() => {
      const other = document.createElement("iframe");
      other.src = location.href;
      other.style = "position: fixed; right: 0; bottom: 0; width: 800px; height: 600px";
      document.body.append(other);
    })()`);
    const other = "document.querySelector('iframe').contentDocument";
    await page.until(`${other}?.title.startsWith("First light")`, "the same song in another page");
    await press("#menu");
    const set = (what: string, value: string) =>
      page.ask(`(() => {
        const field = ${other}.querySelector("${what}");
        field.value = "${value}";
        field.dispatchEvent(new Event("change"));
      })()`);
    await set("#tempo", "111");
    await page.until("document.querySelector('#tempo').value === '111'", "the other page's tempo");
    await page.ask(`${other}.querySelector("#new").click()`);
    await set("#tempo", "77");
    await page.until(`${listed} === "New song,First light"`, "the other page's new song in the list");
    assert.equal(
      await page.ask("document.querySelector('#songs [aria-current] span').textContent"),
      "First light",
    );
  });
});

Deno.test("in a browser that won't keep songs, you can still make one and save it", async () => {
  await visit(async (page) => {
    await page.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `for (const each of ["localStorage", "sessionStorage"]) {
        Object.defineProperty(window, each, { get() { throw new DOMException("No", "SecurityError"); } });
      }`,
    });
    await page.reload();
    await page.until(
      "document.querySelector('#message').textContent.includes('Save yours to a file')",
      "a warning",
    );
    await page.key("w");
    await page.until("document.querySelector('#welcome').hidden", "a melody");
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

Deno.test("you can hear one section or one part by itself, then the song again from where it was", async () => {
  await visit(async (page) => {
    const place = "document.querySelector('#place').textContent";
    const says = "document.querySelector('#alone span').textContent";
    const settle = () => new Promise((done) => setTimeout(done, 1500));
    await pressing(page)("#example");
    await settle();
    // The core, then the first thing round it, then into that.
    const { x, y } = await page.middle("#sky");
    await page.press(x, y - 24);
    await settle();
    await page.press(x + 100, y - 90);
    await page.key("s");
    await page.key(" ");
    await page.until(`${place}.startsWith("Dawn 2")`, "the song's second bar");
    await page.key("f");
    await page.until(`${place}.startsWith("Dawn 1")`, "the section by itself, from its start");
    await page.key("f");
    await page.until(`${place}.startsWith("Dawn 2")`, "the song where it was", 1);
    assert.ok(await page.ask(playing));
    assert.equal(await page.ask(says), "Hear just this");

    // A part you choose starts from its bar, and stops with the song still waiting where it was.
    await settle();
    await page.press(x + 100, y - 100);
    await page.key("f");
    await page.until(`${says} !== "Hear just this"`, "the part by itself");
    await page.key(" ");
    await page.until(`!${playing}`, "a stop");
    await page.key(" ");
    await page.until(`${playing} && ${says} === "Hear just this"`, "the song again");
  });
});

/** Count the frames that are drawn, and make the next few go wrong part of the way through. */
const spoil = (frames: number) =>
  `(() => {
  const canvas = CanvasRenderingContext2D.prototype;
  window.sound ??= { reset: canvas.reset, stroke: canvas.stroke };
  let left = ${frames}, bad = false;
  window.drawn = 0;
  canvas.reset = function () {
    bad = left-- > 0;
    if (!bad) window.drawn++;
    window.sound.reset.call(this);
  };
  canvas.stroke = function (...path) {
    if (bad) throw new Error("This frame is spoilt.");
    window.sound.stroke.apply(this, path);
  };
})()`;

Deno.test("a frame that goes wrong doesn't stop the ones after it, and you're told if they all do", async () => {
  await visit(async (page) => {
    await pressing(page)("#example");
    await pressing(page)("#play");
    await page.until(playing, "it to play");
    const said = "document.querySelector('#message').textContent";
    await page.ask(`(() => {
      window.reported = [];
      addEventListener("error", (event) => {
        event.preventDefault();
        window.reported.push(event.message);
      });
    })()`);

    await page.ask(spoil(1));
    await page.until("window.drawn > 5", "the picture to go on");
    assert.equal(await page.ask("window.reported.length"), 1);
    assert.equal(await page.ask(said), "");

    await page.ask(spoil(Infinity));
    await page.until(`${said}.startsWith("The picture is stuck")`, "it to say so");
    assert.equal(await page.ask("window.reported.length"), 2);
    assert.ok(await page.ask(playing), "the music goes on");
    // It says to try undo, so that has to be there, and so do the rest.
    await pressing(page)("#play");
    await page.until(`!${playing}`, "the button to say it stopped");
    await page.key("Escape");
    await page.key("w");
    await page.until("!document.querySelector('#undo').disabled", "undo");
    await page.ask(spoil(0));
    await page.until("window.drawn > 5", "the picture to come back");
  });
});

Deno.test("a sharp is heard as soon as you choose it, before the melody is in a section", async () => {
  await visit(async (page) => {
    await page.ask(`(() => {
      window.heard = [];
      const send = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function (message, ...rest) {
        window.heard.push(...(message?.command?.touch?.pitches ?? []));
        return send.call(this, message, ...rest);
      };
    })()`);
    await page.key("w");
    await page.until(`${song}?.things.some(({ kind }) => kind === "phrase")`, "a melody");
    await new Promise((done) => setTimeout(done, 1500));
    const { x, y } = await page.middle("#sky");
    await page.press(x, y - 150);
    await page.until("window.heard.length > 0", "the note");
    // Press it again to choose it.
    await page.press(x, y - 150);
    await page.until("document.querySelectorAll('#chips button').length === 3", "something to choose for it");
    const note = await page.ask("window.heard.at(-1)") as number;
    await page.ask("window.heard.length = 0");
    await pressing(page)("#chips button:last-child");
    await page.until("window.heard.length > 0", "the sharp");
    assert.deepEqual(await page.ask("window.heard"), [note + 1]);
  });
});

Deno.test("a window too short for the sky still draws, and so does a taller one after it", async () => {
  await visit(async (page) => {
    await pressing(page)("#example");
    for (const height of [265, 120, 800]) {
      await page.size(1280, height);
      await page.ask(spoil(0));
      await page.key("x");
      await page.until("window.drawn > 0", `a window ${height} pixels tall to draw`);
    }
  });
});
