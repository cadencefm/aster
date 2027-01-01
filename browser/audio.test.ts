// Saving a song as audio.
import { computers, phones } from "../test/windows.ts";
import assert from "node:assert/strict";
import type { Page } from "./page.ts";
import {
  asked,
  longer,
  loud,
  melody,
  opening,
  playing,
  pressing,
  said,
  settle,
  song,
  toSection,
  visit,
  wide,
} from "./aster.ts";

/** Keep the files that are saved instead of saving them, and what they're called. */
const keeping = `(() => {
  const make = URL.createObjectURL;
  window.kept = [];
  let last;
  URL.createObjectURL = (blob) => make.call(URL, last = blob);
  HTMLAnchorElement.prototype.click = function () { kept.push({ name: this.download, blob: last }); };
})()`;

const recording = "!document.querySelector('#recording').hidden";

/** Wait for what comes of saving a song. A slow computer can take as long as it needs, while it's getting further. */
const outcome = async (page: Page, expression: string, what: string) => {
  const through = `(${recording} ? document.querySelector("#through").value : -1)`;
  for (let far = -1; !await page.ask(expression); far = await page.ask(through)) {
    await page.until(`${expression} || ${through} > ${far}`, what);
  }
};

Deno.test("a song saved as audio opens as sound, and you're asked first if it's too loud", async () => {
  await visit(async (page) => {
    const press = pressing(page),
      save = async () => {
        await press("#menu");
        await press("#audio");
      };
    /** What another program makes of the last file. */
    const heard = (count: number) =>
      page.ask(`(async () => {
        const { name, blob } = kept[${count - 1}];
        const sound = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await blob.arrayBuffer());
        const peak = Math.max(...[0, 1].map((side) =>
          sound.getChannelData(side).reduce((most, value) => Math.max(most, Math.abs(value)), 0)));
        return { name, peak, long: sound.duration, sides: sound.numberOfChannels };
      })()`);
    await page.ask(keeping);
    await press("#example");
    await page.until("document.title.startsWith('First light')", "the small song");
    await save();
    await outcome(page, "kept.length === 1", "a file");
    const first = await heard(1);
    assert.deepEqual([first.name, first.sides], ["First light.wav", 2]);
    assert.ok(first.long > 30 && first.long < 60 && first.peak > 0.1 && first.peak < 1);
    assert.equal(await page.ask(recording), false);
    const level = await page.ask(`${song}.level`);

    await opening(page, `{ ...${song}, level: 2 }`, "Loud");
    await save();
    await outcome(page, loud, "it to ask");
    assert.match(await page.ask(asked), /^Loud goes \d+(\.\d)? dB over what/);
    assert.equal(await page.ask(recording), false);
    assert.equal(await page.ask("kept.length"), 1);
    await press("#quieter");
    await outcome(page, "kept.length === 2", "a quieter one");
    const second = await heard(2);
    assert.ok(Math.abs(second.peak - 1) < 1e-4, `it's as loud as ${second.peak}`);

    await save();
    await outcome(page, loud, "it to ask again");
    await press("#cut");
    await outcome(page, "kept.length === 3", "one with its peaks cut off");
    assert.equal(await page.ask(loud), false);
    await save();
    await outcome(page, loud, "it to ask once more");
    await press("#never");
    assert.deepEqual(await page.ask(`[${loud}, kept.length]`), [false, 3]);

    // However little it's over by, it doesn't say that it's over by nothing.
    await opening(page, `{ ...${song}, level: ${level * 1.001 / first.peak} }`, "Only just");
    await save();
    await outcome(page, loud, "it to ask about that too");
    assert.match(await page.ask(asked), /^Only just goes 0.1 dB over/);

    // You can go on to another without answering.
    await opening(page, `{ ...${song}, level: ${level} }`, "Another");
    await save();
    await outcome(page, "kept.length === 4", "the other song");
    assert.deepEqual([await page.ask(loud), (await heard(4)).name], [false, "Another.wav"]);
  });
});

Deno.test("what you're only trying isn't in the audio you save", async () => {
  await visit(async (page) => {
    await page.calm();
    const press = pressing(page),
      save = async (count: number) => {
        await press("#menu");
        await press("#audio");
        await outcome(page, `kept.length === ${count}`, "a file");
      };
    await page.ask(keeping);
    await press("#example");
    await settle(page);
    await toSection(page);
    await settle(page);
    await save(1);
    // Once to see what there is, and once more to try the first of them.
    await page.key("a");
    await page.key("a");
    await settle(page);
    await save(2);
    const same = `Promise.all(kept.map(async ({ blob }) => String(new Uint8Array(await blob.arrayBuffer()))))
      .then(([one, other]) => one === other)`;
    assert.equal(await page.ask(same), true);
  });
});

Deno.test("what Aster says about saving audio stays clear of everything you can press", async () => {
  await visit(async (page) => {
    const press = pressing(page);
    const windows = [...Object.values(phones), ...Object.values(computers)];
    const clear = async (notice: string) => {
      const covered = await page.ask(`(() => {
        const box = document.querySelector("${notice}").getBoundingClientRect();
        const pressed = [...document.querySelectorAll("button, input, select, #message")].filter((each) =>
          each.checkVisibility() && !each.closest("${notice}, [popover]"));
        const under = pressed.filter((each) => {
          const { left, right, top, bottom } = each.getBoundingClientRect();
          return left < box.right && right > box.left && top < box.bottom && bottom > box.top;
        });
        return [under.map((each) => each.id || each.innerText), box.left >= 0 && box.right <= innerWidth];
      })()`);
      assert.deepEqual(
        covered,
        [[], true],
        `${notice} at ${await page.ask("innerWidth + ' by ' + innerHeight")}`,
      );
    };
    const around = async (notice: string) => {
      // Whatever else it has to say meanwhile.
      await page.ask(`document.querySelector("#message").textContent =
        "The browser stopped the sound. Press play, and it goes on from here."`);
      for (const { width, height } of windows) {
        await page.size(width, height);
        await settle(page);
        await clear(notice);
      }
      await page.size(1280, 720);
      await settle(page);
    };
    await page.ask(keeping);
    await page.ask(wide);
    await press("#example");
    await page.until("document.title.startsWith('First light')", "the small song");
    await opening(page, `{ ...${song}, level: 2 }`, "Loud");
    await settle(page);
    const { x, y } = await page.middle("#whole");
    await page.press(x, y);
    await settle(page);
    assert.equal(await page.ask("document.querySelector('[data-way=up] span').textContent"), "Dawn again");
    await press("#menu");
    await press("#audio");
    await outcome(page, loud, "it to ask");
    await around("#loud");
    await press("#never");

    await opening(page, longer, "Long");
    await settle(page);
    await page.press(x, y);
    await settle(page);
    await press("#menu");
    await press("#audio");
    await around("#recording");
    await press("#stop");
  });
});

Deno.test("the sky makes room for a question that comes while you draw, and your note is still the one you drew", async () => {
  await visit(async (page) => {
    await melody(page);
    await settle(page);
    const room = await page.middle("#room"), x = room.x + 80, { y } = room;
    const written = () => page.ask(`${song}.things.find(({ kind }) => kind === "phrase").notes`);
    /** Draw a note, with something happening halfway. */
    const draw = async (halfway = "") => {
      await page.mouse("mousePressed", x, y);
      await page.ask(halfway);
      // The page only finds out how much room is left once it has drawn that.
      await page.ask("new Promise(requestAnimationFrame).then(() => {})");
      await settle(page);
      await page.mouse("mouseMoved", x, y + 50);
      await page.mouse("mouseReleased", x, y + 50);
      await settle(page);
      return await written();
    };
    const usual = await draw();
    assert.equal(usual.length, 1);
    await pressing(page)("#undo");
    await settle(page);
    assert.deepEqual(await draw("document.querySelector('#loud').hidden = false"), usual);
    // The ring has moved down since, so the same place on the screen is earlier in the melody.
    await page.press(x, y);
    await settle(page);
    const [, next] = await written();
    assert.ok(next.at < usual[0].at, `it's at ${next.at}`);
  }, { width: 390, height: 664 });
});

/** Keep hold of everything that works on a thread of its own, and whether it has been stopped. */
const workers = `(() => {
  const Real = Worker;
  window.workers = [];
  window.Worker = class extends Real {
    constructor(...how) { super(...how); workers.push(this); }
    terminate() { this.over = true; super.terminate(); }
  };
})()`;

Deno.test("when a song can't be saved as audio, it says why", async () => {
  await visit(async (page) => {
    const press = pressing(page),
      save = async () => {
        await press("#menu");
        await press("#audio");
      };
    await page.ask(keeping);
    await page.ask(workers);
    await save();
    await page.until(`${said} === "There's nothing to hear in New song yet."`, "it to say so");

    await press("#menu");
    await press("#first");
    await page.until("document.title.startsWith('First light')", "the small song");
    // Only its chords, in sections as long as they can be, as often as they can be heard.
    const days = `{ ...${song}, tempo: 40, visits: Array.from({ length: 512 }, (_, i) =>
      ({ ...${song}.visits[0], id: "v" + i, changes: {} })), things: ${song}.things.map((each) =>
      each.kind === "section" ? { ...each, bars: 32, parts: each.parts.slice(0, 1) } : each) }`;
    await opening(page, days, "Days");
    await save();
    await page.until(`${said}.startsWith("Days couldn't be saved as audio. It's too long.")`, "it to say so");

    await save();
    await page.ask("workers.at(-1).dispatchEvent(new ErrorEvent('error'))");
    assert.match(await page.ask(said), /^Days couldn't be saved as audio\. Part of Aster didn't arrive/);
    assert.deepEqual(
      await page.ask(`[${recording}, kept.length, document.querySelector('#audio').disabled]`),
      [
        false,
        0,
        false,
      ],
    );
  });
});

Deno.test("you can carry on while a long song is saved as audio, and stop it", async () => {
  await visit(async (page) => {
    const press = pressing(page);
    await page.ask(keeping);
    await page.ask(workers);
    await press("#example");
    await page.until("document.title.startsWith('First light')", "the small song");
    await opening(page, longer, "Long");
    await press("#menu");
    await press("#audio");
    const far =
      "document.querySelector('#through').checkVisibility() && document.querySelector('#through').value";
    await page.until(`(${far}) > 0`, "it to get somewhere");
    assert.equal(await page.ask("document.querySelector('#audio').disabled"), true);
    const before = await page.ask(far);
    await page.key("n");
    await press("#play");
    await page.until(playing, "it to play meanwhile");
    await page.until(`(${far}) > ${before}`, "it to get further");
    await press("#stop");
    assert.deepEqual(await page.ask(`[${recording}, kept.length]`), [false, 0]);
    assert.equal(await page.ask("workers[0].over"), true);
    assert.equal(await page.ask("document.querySelector('#audio').disabled"), false);
    assert.equal(await page.ask(playing), true);

    // News from one you've stopped has nothing to do with the next.
    await press("#menu");
    await press("#audio");
    await page.ask("workers[0].dispatchEvent(new ErrorEvent('error'))");
    assert.deepEqual(await page.ask(`[${recording}, ${said}]`), [true, ""]);
  });
});
