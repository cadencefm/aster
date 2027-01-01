// Opens the built site in Chrome and writes some music in it.
import { computers, phones } from "../test/windows.ts";
import assert from "node:assert/strict";
import { Layout } from "../web/sky/layout.ts";
import { visit as playAgain } from "../web/song/edit.ts";
import { addReturn, characters } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { write } from "../web/song/file.ts";
import { addWave } from "../web/song/making.ts";
import { sendTo } from "../web/song/mixing.ts";
import { get, type Id, soundOf } from "../web/song/model.ts";
import { spotsOf } from "../web/song/visits.ts";
import { loudness, pressing, settle, song, stage, visit } from "./aster.ts";
import type { Page } from "./chrome.ts";

const playing = "(document.querySelector('#play').ariaLabel === 'Pause')";

Deno.test("you can write a melody, hear it, and find it again when you come back", async () => {
  await visit(async (page) => {
    await page.key("w");
    await page.until(`${song}?.things.some(({ kind }) => kind === "phrase")`, "a melody");
    await settle(page);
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

/** Whether you've moved from how a ring is when you come to it. Then there's a button to fit it again. */
const closer = "document.querySelector('#fit').checkVisibility()";

/** From the whole sky of the example to the core, then the first thing round it, then into that. */
async function toSection(page: Page) {
  const { x, y } = await page.middle("#sky");
  await page.press(x, y - 24);
  await settle(page);
  await page.press(x + 100, y - 90);
  await page.key("s");
}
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

/** Keep what the page saves to files, where a test can read it. */
const filing = `(() => {
  const make = URL.createObjectURL;
  window.filed = [];
  URL.createObjectURL = (blob) => {
    blob.text().then((text) => filed.push(text));
    return make.call(URL, blob);
  };
})()`;
/** Have no room for songs for as long as `window.full` is set. */
const full = `(() => {
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (...what) {
    if (window.full && this === localStorage) throw new DOMException("Full", "QuotaExceededError");
    set.apply(this, what);
  };
})()`;
/** Take hold of a dial, move this far up, and let go. */
async function turn(page: Page, which: number, up: number) {
  const { x, y } = await page.middle(`#dials .dial:nth-child(${which + 1}) svg`);
  await page.mouse("mouseMoved", x, y);
  await page.mouse("mousePressed", x, y);
  await page.mouse("mouseMoved", x, y - up);
  await page.mouse("mouseReleased", x, y - up);
}
/** Whether the browser would ask before it closed the page. */
const asks = "!dispatchEvent(new Event('beforeunload', { cancelable: true }))";

Deno.test("a song there's no room for says so until it's kept or in a file", async () => {
  await visit(async (page) => {
    const press = pressing(page), notice = "document.querySelector('#unkept')";
    const tempo = (to: number) =>
      page.ask(`(() => {
        const field = document.querySelector("#tempo");
        field.value = "${to}";
        field.dispatchEvent(new Event("change"));
      })()`);
    await page.ask(filing);
    await page.ask(full);
    await page.key("w");
    await page.until(`${song}?.things.length > 0`, "a melody");
    assert.deepEqual(await page.ask(`[${notice}.hidden, ${asks}]`), [true, false]);

    await page.ask("window.full = true");
    await tempo(111);
    await page.until(`!${notice}.hidden && ${asks}`, "a warning");
    await page.key("x");
    await page.until("document.querySelector('#message').textContent.startsWith('Removed')", "it to go");
    assert.match(
      await page.ask(`${notice}.textContent`),
      /New song will be gone when you close this page. There's no room left/,
    );
    // What passes is under what stays, and doesn't cover it.
    await press("#unkept button");
    await page.until("filed.length", "a file");
    assert.equal(await page.ask("JSON.parse(filed[0]).tempo"), 111);
    assert.deepEqual(await page.ask(`[${notice}.hidden, ${asks}]`), [true, false]);

    // It's only as safe as the file until you change it again.
    await tempo(112);
    await page.until(`!${notice}.hidden && ${asks}`, "the warning to come back");

    // It's in the menu as you left it, so you can go to another song and come back.
    const shown = "document.querySelector('#tempo').value";
    await press("#menu");
    await press("#first");
    await page.until("document.title.startsWith('First light')", "the small song");
    await press("#menu");
    assert.match(await page.ask("document.querySelector('#songs').textContent"), /New songNot kept/);
    await page.ask("[...document.querySelectorAll('#songs button')].at(-1).click()");
    await page.until(
      `document.title.startsWith("New song") && ${shown} === "112"`,
      "the song as you left it",
    );
    await page.ask("window.full = false");
    await tempo(113);
    await page.until(`${notice}.hidden && ${song}.tempo === 113`, "it to be kept");
    assert.equal(await page.ask(asks), false);
  });
});

Deno.test("a song Aster can't open can still be saved to a file", async () => {
  await visit(async (page) => {
    const press = pressing(page), text = '{ "format": "aster", "version": 9000, "name": "From later" }';
    await page.ask(filing);
    await page.key("w");
    await page.until(`${song}?.things.length > 0`, "a melody");
    await page.ask(`localStorage.setItem("aster:song:later", ${JSON.stringify(text)})`);
    await press("#menu");
    await page.until(`${listed} === "New song,From later"`, "both songs");
    await press("#songs button:last-child");
    await page.until("filed.length", "a file");
    assert.equal(await page.ask("filed[0]"), text);
    assert.match(await page.ask("document.querySelector('#message').textContent"), /newer Aster/);
    assert.equal(await page.ask("document.querySelector('#title').textContent"), "New song");
  });
});

Deno.test("saving while you're trying a choice saves your song, without the choice", async () => {
  await visit(async (page) => {
    const press = pressing(page), asked = "document.querySelector('#reach').textContent";
    await page.ask(filing);
    await page.key("a");
    await page.until(`${song}?.things.length > 0`, "some chords");
    await settle(page);
    await page.key("a");
    await page.until("document.querySelector('#take').disabled", "chords to choose from");
    const asking = await page.ask(asked);
    await page.key("s");
    await page.until(`${asked} !== ${JSON.stringify(asking)}`, "one of them to try");
    await press("#menu");
    await press("#save");
    await page.until("filed.length", "a file");
    assert.deepEqual(JSON.parse(await page.ask("filed[0]")), await page.ask(song));
  });
});

/** Open a song from a file, as the file picker would. `made` is some JavaScript for what's in it. */
async function opening(page: Page, made: string, name: string) {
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

/** Keep the files that are saved instead of saving them, and what they're called. */
const keeping = `(() => {
  const make = URL.createObjectURL;
  window.kept = [];
  let last;
  URL.createObjectURL = (blob) => make.call(URL, last = blob);
  HTMLAnchorElement.prototype.click = function () { kept.push({ name: this.download, blob: last }); };
})()`;
/** Keep hold of everything that works on a thread of its own, and whether it has been stopped. */
const workers = `(() => {
  const Real = Worker;
  window.workers = [];
  window.Worker = class extends Real {
    constructor(...how) { super(...how); workers.push(this); }
    terminate() { this.over = true; super.terminate(); }
  };
})()`;
const said = "document.querySelector('#message').textContent";
/** Long enough that it's nowhere near saved by the end of a test. */
const longer = `{ ...${song}, visits: Array.from({ length: 400 }, (_, i) =>
  ({ ...${song}.visits[i % ${song}.visits.length], id: "v" + i })) }`;
const recording = "!document.querySelector('#recording').hidden";
const loud = "!document.querySelector('#loud').hidden",
  asked = "document.querySelector('#loud span').textContent";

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
    await page.until("kept.length === 1", "a file");
    const first = await heard(1);
    assert.deepEqual([first.name, first.sides], ["First light.wav", 2]);
    assert.ok(first.long > 30 && first.long < 60 && first.peak > 0.1 && first.peak < 1);
    assert.equal(await page.ask(recording), false);
    const level = await page.ask(`${song}.level`);

    await opening(page, `{ ...${song}, level: 2 }`, "Loud");
    await save();
    await page.until(loud, "it to ask");
    assert.match(await page.ask(asked), /^Loud goes \d+(\.\d)? dB over what/);
    assert.equal(await page.ask(recording), false);
    assert.equal(await page.ask("kept.length"), 1);
    await press("#quieter");
    await page.until("kept.length === 2", "a quieter one");
    const second = await heard(2);
    assert.ok(Math.abs(second.peak - 1) < 1e-4, `it's as loud as ${second.peak}`);

    await save();
    await page.until(loud, "it to ask again");
    await press("#cut");
    await page.until("kept.length === 3", "one with its peaks cut off");
    assert.equal(await page.ask(loud), false);
    await save();
    await page.until(loud, "it to ask once more");
    await press("#never");
    assert.deepEqual(await page.ask(`[${loud}, kept.length]`), [false, 3]);

    // However little it's over by, it doesn't say that it's over by nothing.
    await opening(page, `{ ...${song}, level: ${level * 1.001 / first.peak} }`, "Only just");
    await save();
    await page.until(loud, "it to ask about that too");
    assert.match(await page.ask(asked), /^Only just goes 0.1 dB over/);

    // You can go on to another without answering.
    await opening(page, `{ ...${song}, level: ${level} }`, "Another");
    await save();
    await page.until("kept.length === 4", "the other song");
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
        await page.until(`kept.length === ${count}`, "a file");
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
    await page.until(loud, "it to ask");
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

    await opening(page, song, "From a file");
    await press("#menu");
    assert.equal(await page.ask(listed), "From a file,First light,New song");
  });
});

Deno.test("two pages with the same song follow each other, and so does the list of songs", async () => {
  await visit(async (page) => {
    const press = pressing(page);
    await press("#example");
    await page.until("document.title.startsWith('First light')", "the small song");
    const other = await page.beside(await page.ask("location.href"));
    await other.until("document.title.startsWith('First light')", "the same song in another page");
    await press("#menu");
    const set = (what: string, value: string) =>
      other.ask(`(() => {
        const field = document.querySelector("${what}");
        field.value = "${value}";
        field.dispatchEvent(new Event("change"));
      })()`);
    await set("#tempo", "111");
    await page.until("document.querySelector('#tempo').value === '111'", "the other page's tempo");
    await other.ask("document.querySelector('#new').click()");
    await set("#tempo", "77");
    await page.until(`${listed} === "New song,First light"`, "the other page's new song in the list");
    assert.equal(
      await page.ask("document.querySelector('#songs [aria-current] span').textContent"),
      "First light",
    );
    assert.deepEqual(other.wrong, []);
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
    await page.ask(filing);
    await page.key("w");
    const notice = "document.querySelector('#unkept')";
    await page.until(`!${notice}.hidden && ${asks}`, "a warning");
    assert.match(await page.ask(`${notice}.textContent`), /This browser won't keep it/);
    await pressing(page)("#unkept button");
    await page.until(`filed.length && ${notice}.hidden && !${asks}`, "a file");
  });
});

Deno.test("on a small phone, what Aster has to tell you leaves room for what you can do", async () => {
  await visit(async (page) => {
    await page.ask(full);
    await page.ask("window.full = true");
    await page.key("w");
    await page.until("!document.querySelector('#unkept').hidden", "a warning");
    await settle(page);
    const [says, up] = await page.ask(`["#unkept", "[data-way=up]"].map((each) => {
      const { top, bottom } = document.querySelector(each).getBoundingClientRect();
      return { top, bottom };
    })`);
    assert(says.bottom <= up.top, `it ends at ${says.bottom} and the first key is at ${up.top}`);
  }, { width: 375, height: 667 });
});

Deno.test("what you've typed is kept when you press something else, and so is what you press", async () => {
  await visit(async (page) => {
    const press = pressing(page), { x, y } = await page.middle("#sky");
    const notes = `${song}.things.find(({ kind }) => kind === "phrase").notes`;
    await melody(page);
    await settle(page);
    await press("#name");
    for (const letter of "Lead") await page.key(letter);
    await page.press(x, y - 150);
    await page.until(`${notes}.length === 1`, "a note");
    assert.equal(await page.ask(`${song}.things.find(({ kind }) => kind === "phrase").name`), "Lead");

    await press("#tempo");
    await page.ask("document.querySelector('#tempo').select()");
    for (const digit of "97") await page.key(digit);
    await turn(page, 1, 60);
    await page.until(`${song}.tempo === 97`, "the tempo");
    await page.until(`${song}.things.find(({ kind }) => kind === "phrase").swing > 0`, "the dial");
  });
});

Deno.test("a dial turns what you have, and not the choice you were trying", async () => {
  await visit(async (page) => {
    const dials = "document.querySelectorAll('#dials .dial').length";
    const held = `JSON.stringify(${song})`, cents = `${song}.things.map(({ cents }) => cents ?? "").join("")`;
    await melody(page);
    await settle(page);
    const { x, y } = await page.middle("#sky");
    await page.press(x + 200, y + 176);
    await page.until(`${dials} === 2`, "its sound, with a dial for each wave");
    await settle(page);
    await page.press(x + 148, y + 214);
    await page.until(`${dials} === 1`, "one of those waves");
    await settle(page);
    const before = await page.ask(held);
    /** Try another wave that shakes this one. That adds a dial for how far it shakes it. */
    const shake = async () => {
      await page.key("a");
      await page.key("s");
      await page.until(`${dials} === 2`, "something to shake it");
    };
    // That dial is only there for what you're trying, so they go together.
    await shake();
    await turn(page, 1, 60);
    await page.until(`${dials} === 1`, "the choice to go");
    await shake();
    await page.ask("document.querySelector('#dials .dial:last-child input').focus()");
    await page.key("ArrowUp");
    await page.until(`${dials} === 1`, "the choice to go");
    assert.equal(await page.ask(held), before);
    assert.equal(await page.ask("document.querySelector('#message').textContent"), "");

    await shake();
    const [tuned, count] = await page.ask(`[${cents}, ${song}.things.length]`);
    await turn(page, 0, 60);
    await page.until(`${cents} !== ${JSON.stringify(tuned)}`, "the other dial to turn");
    assert.equal(await page.ask(`${song}.things.length`), count);
  });
});

Deno.test("a dial in your hand isn't the arrow keys' to turn, and a scroll is kept if you look away", async () => {
  await visit(async (page) => {
    const octave = `${song}.things.find(({ kind }) => kind === "phrase").octave`;
    await melody(page);
    await settle(page);
    const { x, y } = await page.middle("#dials .dial svg"), before = await page.ask(octave);
    await page.mouse("mousePressed", x, y);
    await page.key("ArrowDown");
    await page.mouse("mouseMoved", x, y - 120);
    await page.mouse("mouseReleased", x, y - 120);
    await page.until(`${octave} > ${before}`, "the dial to go on turning");
    const turned = await page.ask(octave);
    await page.key("ArrowDown");
    await page.until(`${octave} === ${turned - 1}`, "the arrow key to turn it once you've let go");

    const left = await page.ask(`(() => {
      const dial = document.querySelector("#dials .dial");
      dial.dispatchEvent(new WheelEvent("wheel", { deltaY: 1200, bubbles: true, cancelable: true }));
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      delete document.hidden;
      return ${octave};
    })()`);
    assert(left < turned - 1, `it's ${left}`);
  });
});

Deno.test("a dial turns on from what it's set to, even when that's past what it shows", async () => {
  await visit(async (page) => {
    await page.calm();
    await melody(page);
    await settle(page);
    const { x, y } = await page.middle("#sky");
    const cents = `Math.min(...${song}.things.map(({ cents }) => cents ?? Infinity))`;
    const tuned = `{ ...${song}, things: ${song}.things.map((each) =>
      each.kind === "wave" ? { ...each, cents: 300 } : each) }`;
    await opening(page, tuned, "Out of tune");
    await settle(page);
    await page.press(x - 29, y - 46);
    await settle(page);
    await page.press(x + 200, y + 176);
    await settle(page);
    await page.press(x + 148, y + 214);
    await settle(page);
    assert.equal(await page.ask("document.querySelector('#dials span').textContent"), "Tune");
    await turn(page, 0, -22);
    assert.equal(await page.ask(cents), 290);
    await page.key("ArrowDown");
    await page.until(`${cents} === 289`, "one step more");
  });
});

Deno.test("undo while you're in the middle of something only puts that back, and a scroll is there to undo straight away", async () => {
  await visit(async (page) => {
    await page.calm();
    await melody(page);
    await settle(page);
    const held = `JSON.stringify(${song})`, undo = () => page.key("z", { holding: ["ctrl"] });
    const turning = "Boolean(document.querySelector('.dial.held'))";
    const shown = "document.querySelector('#dials b').textContent";
    const before = await page.ask(held), number = await page.ask(shown);
    const dial = await page.middle("#dials .dial svg");

    await page.mouse("mouseMoved", dial.x, dial.y);
    await page.mouse("mousePressed", dial.x, dial.y);
    await page.mouse("mouseMoved", dial.x, dial.y - 120);
    await page.until(`${shown} !== ${JSON.stringify(number)}`, "the dial to turn");
    await undo();
    assert.equal(await page.ask(turning), false);
    await page.until(`${shown} === ${JSON.stringify(number)}`, "the dial to go back");
    await page.mouse("mouseReleased", dial.x, dial.y - 120);
    assert.equal(await page.ask(held), before, "a dial in your hand");

    await page.wheel(dial.x, dial.y, -400);
    await page.until(`${shown} !== ${JSON.stringify(number)}`, "the scroll");
    await undo();
    await page.until(`${shown} === ${JSON.stringify(number)}`, "the scroll to be undone");
    assert.equal(await page.ask(held), before, "a scroll");

    // A label you're pressing says something else once there's nothing here, and that isn't what you pressed.
    const things = `(${song}?.things.length ?? 0)`;
    const label = async (which: string) => {
      const { x, y } = await page.middle(which);
      await page.mouse("mouseMoved", x, y);
      await page.mouse("mousePressed", x, y);
      await undo();
      await page.mouse("mouseReleased", x, y);
      await settle(page);
    };
    await label("[data-way=up]:not([data-opens])");
    assert.equal(await page.ask(things), 0, "a label that does something straight away");

    await pressing(page)("#example");
    await settle(page);
    await toSection(page);
    await settle(page);
    const example = await page.ask(held);
    await label("[data-opens]:not([hidden])");
    assert.equal(await page.ask(held), example, "a label that opens choices");
    assert.ok(await page.ask(things));
  });
});

Deno.test("a label you've reached with Tab does what it says when you press Enter", async () => {
  await visit(async (page) => {
    await page.calm();
    await melody(page);
    await settle(page);
    const things = `${song}.things.length`, before = await page.ask(things);
    await page.ask("document.querySelector('[data-way=up]').focus()");
    await page.key("Enter");
    await page.until(`${things} > ${before}`, "chords for it");
  });
});

Deno.test("pinching over a dial brings the sky closer, and turns nothing", async () => {
  await visit(async (page) => {
    await page.calm();
    await melody(page);
    await settle(page);
    // Swing goes in small steps, so this is far enough to turn it.
    const shown = "document.querySelector('.dial:last-child output').textContent",
      before = await page.ask(shown);
    const { x, y } = await page.middle(".dial:last-child svg");
    await page.wheel(x, y, -40, { ctrl: true });
    await page.until(closer, "the sky to come closer");
    assert.equal(await page.ask(shown), before);
  });
});

Deno.test("a finger that has slid along a label is where it is now when another comes down", async () => {
  await visit(async (page) => {
    await page.calm();
    await pressing(page)("#example");
    await settle(page);
    await pressing(page)("#whole");
    await settle(page);
    const close = "Number(localStorage.getItem('aster:closeness') ?? 1)";
    const straight = "[data-way]:not([hidden]):not([data-opens])";
    const label = await page.middle(straight), { x, y } = await page.middle("#room");
    await page.fingers(label);
    for (let i = 1; i <= 8; i++) await page.fingers({ x: label.x, y: label.y + 11 * i });
    const first = { x: label.x, y: label.y + 88 };
    await page.fingers(first, { x, y });
    await page.fingers({ x: first.x + 2, y: first.y }, { x: x + 2, y });
    await page.fingers();
    await settle(page);
    // How close you are is kept as you leave.
    await page.reload();
    const now = await page.ask(close);
    assert.ok(Math.abs(Math.log2(now)) < 0.1, `it's ${now} times as close`);
  }, { width: 390, height: 664 });
});

Deno.test("while music plays, each choice you try takes the place of the last, and the one you keep rings on", async () => {
  await visit(async (page) => {
    await page.ask(`(() => {
      window.ends = [];
      const send = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function (message, ...rest) {
        for (const each of message?.commands ?? []) if (each.do === "follow") window.ends.push(each.ending);
        return send.call(this, message, ...rest);
      };
    })()`);
    await melody(page);
    await settle(page);
    const { x, y } = await page.middle("#sky");
    await page.press(x, y - 150);
    await page.press(x + 200, y + 176);
    await settle(page);
    await page.key(" ");
    await page.until(playing, "it to play");
    for (const last of ["Escape", "w"]) {
      await page.key("w");
      await page.ask("window.ends.length = 0");
      await page.key("d");
      await page.key("d");
      await page.until(
        "window.ends.length >= 2 && window.ends.every((each) => each === 'cut')",
        "two choices",
      );
      await page.ask("window.ends.length = 0");
      await page.key(last);
      await page.until("window.ends.length > 0", "the last of them");
      assert.equal(await page.ask("window.ends.at(-1)"), "ring", `after ${last}`);
    }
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

Deno.test("a finger can slide from a label to one of its choices and keep it, in one movement", async () => {
  for (const [width, height] of [[1180, 820], [390, 664]] as const) {
    await visit(async (page) => {
      await pressing(page)("#example");
      await settle(page);
      await pressing(page)("#whole");
      await settle(page);
      await page.key("s");
      await settle(page);
      const before = await page.ask(`${song}.things.length`) as number;
      const from = await page.middle("[data-way=left]"), to = await page.middle("#room");
      // What it says is as old as the last picture, so wait for the next.
      const frame = "new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame))";
      const says = () =>
        page.ask(`${frame}.then(() => document.querySelector("#reach").textContent)`) as Promise<string>;
      await page.fingers(from);
      // They open beside the ring or on it, to the left. So go to the middle, then out that way.
      let on = "";
      for (let x = to.x; x > 0 && !/to keep it/.test(on); x -= 12) {
        await page.fingers({ x, y: to.y });
        on = await says();
      }
      assert.match(on, /to keep it/, `${width} wide`);
      await page.fingers();
      await settle(page);
      assert.ok(await page.ask(`${song}.things.length`) as number > before, `${width} wide: ${on}`);
      assert.doesNotMatch(await says(), /to keep it/);
    }, { width, height });
  }
});

Deno.test("a pinch never makes the page bigger, and on a trackpad it brings the sky closer whatever is under it", async () => {
  const things = ["#sky", "[data-way=up]", "#play", "#title", "#who", ".dial", "#reach"];
  type Pinch = (page: Page, at: { x: number; y: number }) => Promise<void>;
  /** Safari says it its own way, and only for itself. Chrome passes on whatever it's given. */
  const safari: Pinch = async (page, { x, y }) => {
    const clear = await page.ask(`["start", "change", "change", "end"].map((when, i) => {
      const at = { scale: 1 + i * 0.15, clientX: ${x}, clientY: ${y} };
      const event = new Event("gesture" + when, { bubbles: true, cancelable: true });
      document.elementFromPoint(${x}, ${y}).dispatchEvent(Object.assign(event, at));
      return when === "end" || event.defaultPrevented;
    })`);
    assert.deepEqual(clear, [true, true, true, true], "Safari would have made the page bigger");
  };
  const trackpad: Pinch = async (page, { x, y }) => {
    await page.ask(
      `window.wheels = [], addEventListener("wheel", (event) => wheels.push(event.defaultPrevented))`,
    );
    for (let i = 0; i < 6; i++) await page.wheel(x, y, -6, { ctrl: true });
    await page.until("wheels.length", "the wheel");
    assert.ok(
      (await page.ask("wheels") as boolean[]).every(Boolean),
      "Chrome would have made the page bigger",
    );
  };
  const fingers: Pinch = async (page, { x, y }) => {
    await page.fingers({ x, y });
    for (let i = 0; i <= 10; i++) await page.fingers({ x, y }, { x: x + 20 + 12 * i, y: y + 10 + 6 * i });
    await page.fingers();
  };
  await visit(async (page) => {
    await page.calm();
    await pressing(page)("#example");
    await settle(page);
    for (const [how, pinch] of Object.entries({ safari, trackpad, fingers })) {
      for (const on of things) {
        await page.key("Escape");
        await page.key("Escape");
        await settle(page);
        await pressing(page)("#whole");
        await settle(page);
        if (await page.ask(closer)) await pressing(page)("#fit");
        await settle(page);
        await pinch(page, await page.middle(on));
        await settle(page);
        assert.equal(await page.ask("visualViewport.scale"), 1, `${how} on ${on}`);
        // Fingers on the glass bring the sky closer from the sky itself or its labels. Each finger on a bar or the
        // panel belongs to what it's on.
        const moves = how !== "fingers" || on === "#sky" || on === "[data-way=up]";
        if (moves) {
          assert.ok(await page.ask(closer), `${how} on ${on}`);
        }
      }
    }
  }, { width: 1180, height: 820 });
});

Deno.test("one finger on a label and one on a ring bring it closer, and neither writes or presses anything", async () => {
  const seen = new Set<unknown>();
  const places = {
    melody,
    async section(page: Page) {
      await pressing(page)("#example");
      await settle(page);
      await pressing(page)("#whole");
      await settle(page);
      await page.key("s");
    },
  };
  const clamp = (at: number, most: number) => Math.min(Math.max(at, 2), most);
  for (const [place, go] of Object.entries(places)) {
    await visit(async (page) => {
      await page.calm();
      await go(page);
      await settle(page);
      const before = await page.ask(`JSON.stringify(${song})`),
        labels = await page.ask(
          `Array.from(document.querySelectorAll("[data-way]")).filter((each) => each.checkVisibility())
          .map((each) => each.dataset.way)`,
        ) as string[];
      for (const way of labels) {
        for (const [first, moves] of [["label", "ring"], ["label", "label"], ["ring", "label"]] as const) {
          const on = await page.middle(`[data-way=${way}]`), { x, y } = await page.middle("#room");
          seen.add(await page.ask(`document.querySelector("[data-way=${way}]").hasAttribute("data-opens")`));
          // One is where it would write a note by itself.
          const inside = { x: x + (on.x - x) * 0.3, y: y + (on.y - y) * 0.3 };
          const at = { label: on, ring: inside }, other = first === "label" ? "ring" : "label";
          await page.fingers(at[first]);
          const [from, still] = moves === "label" ? [on, inside] : [inside, on];
          for (let i = 0; i <= 10; i++) {
            const far = 1 + i / 25;
            const to = { x: still.x + (from.x - still.x) * far, y: still.y + (from.y - still.y) * far };
            at[moves] = { x: clamp(to.x, 388), y: clamp(to.y, 662) };
            await page.fingers(at[first], at[other]);
          }
          await page.fingers();
          await settle(page);
          const which = `${place}, ${way}, the ${first} first, and the ${moves} moves`;
          assert.ok(await page.ask(closer), which);
          assert.equal(await page.ask(`JSON.stringify(${song})`), before, which);
          await pressing(page)("#fit");
          await settle(page);
        }
      }
    }, { width: 390, height: 664 });
  }
  assert.equal(seen.size, 2, "some labels open choices and some do something straight away");
});

Deno.test("after a finger has tapped a label, the next one is only one finger", async () => {
  await visit(async (page) => {
    await page.calm();
    await melody(page);
    await settle(page);
    const label = await page.middle("[data-way=left]");
    await page.tap(label.x, label.y);
    await page.until(`${song}.things.filter(({ kind }) => kind === "phrase").length === 2`, "another melody");
    await settle(page);
    const { x, y } = await page.middle("#room");
    await page.tap(x + 90, y);
    await page.until(`${song}.things.some(({ notes }) => notes?.length)`, "a note");
    assert.equal(await page.ask(closer), false);
  }, { width: 390, height: 664 });
});

Deno.test("with a finger only names can be picked out, and with a mouse you can copy what the page says", async () => {
  await visit(async (page) => {
    await page.calm();
    await pressing(page)("#example");
    await settle(page);
    const said = "document.querySelector('#hint').textContent";
    const picked = "(document.execCommand('selectAll'), String(getSelection()).trim())";
    assert.ok((await page.ask(picked)).includes(await page.ask(said)));

    await page.size(390, 664);
    await page.ask("getSelection().empty()");
    await settle(page);
    assert.ok(await page.ask(said));
    assert.equal(await page.ask(picked), "");
    await pressing(page)("#whole");
    await settle(page);
    const name = await page.ask(`(() => {
      const field = document.querySelector("#name");
      field.focus();
      field.setSelectionRange(0, 0);
      document.execCommand("selectAll");
      return field.value.slice(field.selectionStart, field.selectionEnd);
    })()`);
    assert.equal(name, await page.ask("document.querySelector('#name').value"));
    assert.ok(name);
  });
});

Deno.test("how close you like to be to a ring is how you see it when you come back another day", async () => {
  await visit(async (page) => {
    await page.calm();
    const toCore = async () => {
      await settle(page);
      await pressing(page)("#whole");
      await settle(page);
    };
    await pressing(page)("#example");
    await toCore();
    assert.equal(await page.ask(closer), false);
    const { x, y } = await page.middle("#sky");
    await page.wheel(x, y, -40, { ctrl: true });
    await page.until(closer, "a way to fit it again");
    await page.reload();
    const close = Number(await page.ask("localStorage.getItem('aster:closeness')"));
    assert.ok(Math.abs(close - 1.25) < 0.01, `one notch of a pinch came ${close} times closer`);
    await page.until("document.querySelector('#welcome')?.hidden", "the song to come back");
    await toCore();
    await page.until(closer, "the same view of it");
  });
});

Deno.test("however close you come to a ring, its labels stay clear of the bars, or make way", async () => {
  await visit(async (page) => {
    await page.calm();
    await pressing(page)("#example");
    await settle(page);
    await toSection(page);
    await settle(page);
    const { x, y } = await page.middle("#sky");
    let seen = 0;
    for (let step = 0; step < 24; step++) {
      const { labels, under } = await page.ask(`(() => {
        const shown = (what) => [...document.querySelectorAll(what)].filter((each) => each.checkVisibility());
        const at = (each) => (({ left, right, top, bottom }) => ({ left, right, top, bottom }))(each.getBoundingClientRect());
        const labels = shown("#compass button").map((each) => ({ text: each.textContent, ...at(each) }));
        const bars = shown("header, footer button:not(#compass *), #holding").map(at);
        return {
          labels: labels.length,
          under: labels.filter((one) => bars.some((bar) =>
            one.left < bar.right && one.right > bar.left && one.top < bar.bottom && one.bottom > bar.top
          )).map(({ text }) => text),
        };
      })()`);
      assert.deepEqual(under, [], `${step} steps closer`);
      seen += labels;
      await page.wheel(x, y, -4, { ctrl: true });
      await settle(page);
    }
    assert.ok(seen > 20, `only ${seen} labels`);
    assert.ok(await page.ask(closer));
  }, { width: 1180, height: 670 });
});

Deno.test("you can hear one section or one part by itself, then the song again from where it was", async () => {
  await visit(async (page) => {
    const place = "document.querySelector('#place').textContent";
    const says = "document.querySelector('#alone span').textContent";
    await pressing(page)("#example");
    await settle(page);
    const { x, y } = await page.middle("#sky");
    await toSection(page);
    await page.key(" ");
    await page.until(`${place}.startsWith("Dawn 2")`, "the song's second bar");
    await page.key("f");
    await page.until(`${place}.startsWith("Dawn 1")`, "the section by itself, from its start");
    await page.key("f");
    await page.until(`${place}.startsWith("Dawn 2")`, "the song where it was", 1);
    assert.ok(await page.ask(playing));
    assert.equal(await page.ask(says), "Hear just this");

    // A part you choose starts from its bar, and stops with the song still waiting where it was.
    await settle(page);
    await page.press(x + 100, y - 100);
    await page.key("f");
    await page.until(`${says} !== "Hear just this"`, "the part by itself");
    await page.key(" ");
    await page.until(`!${playing}`, "a stop");
    await page.key(" ");
    await page.until(`${playing} && ${says} === "Hear just this"`, "the song again");
  });
});

Deno.test("when the browser stops the sound, coming back to the page or pressing anything carries on", async () => {
  await visit(async (page) => {
    await page.ask(`(() => {
      window.AudioContext = class extends AudioContext {
        constructor(...how) {
          super(...how);
          window.context = this;
        }
      };
    })()`);
    await pressing(page)("#example");
    await page.key(" ");
    await page.until(`${loudness} > 5`, "sound");
    const says = (what: string) =>
      page.until(`document.querySelector("#play").ariaLabel === "${what}"`, what);
    const press = async (what: string) => {
      const { x, y } = await page.middle(what);
      await page.press(x, y, 100);
    };
    const away = async () => {
      await new Promise((done) => setTimeout(done, 200));
      assert.equal(await page.ask("context.state"), "suspended", "nothing plays while you're away");
    };
    const ways: [string, () => Promise<void>][] = [
      ["looking at another tab and coming back", () => page.leave(away)],
      ["pressing the sky", () => press("#sky")],
      ["pressing play", () => press("#play")],
      ["pressing another button", () => press("#loop")],
      ["pressing space", () => page.key(" ")],
      ["pressing a ring's key", () => page.key("e")],
    ];
    for (const [how, comeBack] of ways) {
      await says("Pause");
      await page.ask("context.suspend()");
      await says("Play");
      await comeBack();
      await page.until("context.state === 'running'", `sound after ${how}`);
      await new Promise((done) => setTimeout(done, 100));
      await says("Pause");
    }
    // The same goes for hearing one section by itself.
    const alone = "document.querySelector('#alone span').textContent";
    await page.key("e");
    await settle(page);
    await toSection(page);
    await settle(page);
    await page.key("f");
    await page.until(`${alone} === "Hear the rest"`, "one ring by itself");
    for (const again of [() => press("#alone"), () => page.key("f"), () => press("#play")]) {
      await page.ask("context.suspend()");
      await page.until(`${alone} !== "Hear the rest"`, "quiet");
      await again();
      await page.until("context.state === 'running'", "sound");
      await new Promise((done) => setTimeout(done, 100));
      assert.equal(await page.ask(alone), "Hear the rest");
    }
  });
});

Deno.test("undo, redo and choosing everything go by the letter, wherever it is on your keyboard", async () => {
  // Where each letter is, on a US, French, German, Dvorak and Greek keyboard. Greek has letters of its own.
  const keyboards = {
    us: { z: ["z", "KeyZ"], y: ["y", "KeyY"], a: ["a", "KeyA"] },
    french: { z: ["z", "KeyW"], y: ["y", "KeyY"], a: ["a", "KeyQ"] },
    german: { z: ["z", "KeyY"], y: ["y", "KeyZ"], a: ["a", "KeyA"] },
    dvorak: { z: ["z", "Slash"], y: ["y", "KeyT"], a: ["a", "KeyA"] },
    greek: { z: ["ζ", "KeyZ"], y: ["υ", "KeyY"], a: ["α", "KeyA"] },
  } as const;
  await visit(async (page) => {
    await page.key("w");
    await page.until(`${song}?.things.length > 0`, "a melody");
    await settle(page);
    const { x, y } = await page.middle("#sky");
    for (const [across, down] of [[0, -150], [150, 0], [0, 150]]) await page.press(x + across!, y + down!);
    const count = `${song}?.things.find(({ kind }) => kind === "phrase")?.notes.length`;
    await page.until(`${count} === 3`, "three notes");
    for (const [name, { z, y, a }] of Object.entries(keyboards)) {
      const press = (key: readonly [string, string], ...holding: ("ctrl" | "meta" | "shift" | "alt")[]) =>
        page.key(key[0], { code: key[1], holding });
      const notes = (wanted: number) => page.until(`${count} === ${wanted}`, `${wanted} notes, ${name}`);
      await press(z, "ctrl");
      await notes(2);
      await press(z, "meta");
      await notes(1);
      await press(y, "ctrl");
      await notes(2);
      await press(z, "meta", "shift");
      await notes(3);
      // AltGr is Ctrl and Alt together on Windows, and types another letter.
      await press(z, "ctrl", "alt");
      await press(a, "ctrl");
      await page.until(
        "document.querySelector('#take').textContent.includes('3 notes')",
        `all of it, ${name}`,
      );
      await notes(3);
      await page.key("Escape");
    }
  });
});

/** A page with one melody in the sky, and what you'd do with the key list. */
async function melody(page: Page) {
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

Deno.test("once you've chosen a key or a scale, the next key you press is for the sky", async () => {
  await visit(async (page) => {
    const { pick, another } = await melody(page);
    await pick("#tonic", "7");
    await page.until(`${song}.tonic === 7`, "another key");
    await another("straight away");

    await pick("#tonic", "5");
    await page.leave();
    await another("after looking at another tab");

    await pick("#tonic", "9");
    const { x, y } = await page.middle("#sky");
    await page.swipe({ x: x - 500, y }, { x: x - 440, y: y + 20 });
    await another("after moving the sky with a finger");

    // Undo works from there too.
    await pick("#scale", "minor");
    await page.until(`${song}.scale === "minor"`, "another scale");
    await page.key("z", { holding: ["ctrl"] });
    await page.until(`${song}.scale !== "minor"`, "the scale from before");
  });
});

Deno.test("someone using Tab can go through a list by letter, and undo from it", async () => {
  await visit(async (page) => {
    const { count, pick } = await melody(page), had = await page.ask(count);
    const list = "document.querySelector('#tonic')", chosen = `${list}.selectedOptions[0].text`;
    await page.ask("document.querySelector('#tempo').focus()");
    await page.key("Tab");
    await page.key("a");
    await page.until(`${chosen}.startsWith("A")`, "the key of A");
    // Copying does nothing here, so you stay where you are.
    await page.key("c", { holding: ["ctrl"] });
    assert.equal(await page.ask(`document.activeElement === ${list}`), true);
    await page.key("z", { holding: ["ctrl"] });
    await page.until(`!${chosen}.startsWith("A")`, "the key from before");

    // Leaving a list you pressed and coming back with Tab is the same as coming to it with Tab.
    await pick("#tonic", "7");
    await page.key("Tab");
    await page.key("Tab", { holding: ["shift"] });
    await page.key("b");
    await page.until(`${chosen}.startsWith("B")`, "the key of B");
    assert.equal(await page.ask(count), had);
  });
});

Deno.test("a tempo keeps the keys you type it with, and the sky has the rest", async () => {
  await visit(async (page) => {
    const { count } = await melody(page), had = await page.ask(count);
    const tempo = "document.querySelector('#tempo')";
    // A slip does nothing, whether it's a letter or what a French keyboard types for 2 without Shift.
    await page.ask(`${tempo}.select()`);
    await page.key("1");
    await page.key("g");
    await page.key("r");
    await page.key("é", { code: "Digit2" });
    await page.key("3");
    await page.key("1");
    assert.equal(await page.ask(`document.activeElement === ${tempo} && ${tempo}.value`), "131");
    // Choosing all of it is about the number, though A by itself is for the sky.
    await page.key("a", { holding: ["meta"] });
    assert.equal(await page.ask(`document.activeElement === ${tempo}`), true);
    assert.equal(await page.ask(count), had);

    await page.ask(`${tempo}.select()`);
    for (const digit of "131") await page.key(digit);
    await page.key(" ");
    await page.until(`${playing} && ${song}.tempo === 131`, "it to play at the new tempo");

    await page.ask(`${tempo}.select()`);
    await page.key("9");
    await page.key("Escape");
    assert.equal(await page.ask(`${tempo}.value`), "131");
  });
});

Deno.test("R names the ring you're at, and then the keys are for the sky again", async () => {
  await visit(async (page) => {
    // Some hands are quicker than the next frame.
    await page.ask(`(() => {
      for (const [key, code] of [["w", "KeyW"], ["r", "KeyR"]]) {
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true }));
      }
    })()`);
    const tunes = `${song}?.things.filter(({ kind }) => kind === "phrase").map(({ name }) => name).join()`;
    await page.until(`${tunes} === "Melody"`, "a melody");
    const field = "document.querySelector('#name')",
      type = async (words: string) => {
        for (const letter of words) await page.key(letter);
      };
    // Holding R for longer doesn't type it.
    await page.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "r",
      code: "KeyR",
      text: "r",
      autoRepeat: true,
    });
    // What you type replaces the old name, and every letter goes into it, even the ones the sky has a use for.
    await type("Raw sax");
    await page.key("Enter");
    await page.until(`${tunes} === "Raw sax"`, "the new name");
    await page.key("r");
    await type("No");
    // In Japanese, Escape and Enter are for the character you're choosing before they're for the name.
    for (const key of ["Escape", "Enter"]) {
      await page.ask(`${field}.dispatchEvent(
        new KeyboardEvent("keydown", { key: "${key}", code: "${key}", isComposing: true, bubbles: true }),
      )`);
    }
    assert.equal(await page.ask(`document.activeElement === ${field} && ${field}.value`), "No");
    await page.key("Escape");
    assert.equal(await page.ask(`${field}.value`), "Raw sax");
    await page.key("r");
    await page.key("Backspace");
    await page.key("Enter");
    await page.until(
      `${field}.value === "Raw sax"`,
      "the name to come back when there's nothing in its place",
    );
    assert.equal(await page.ask(tunes), "Raw sax");

    // One step back is the name it had, because changing your mind isn't a step.
    await page.key("z", { holding: ["ctrl"] });
    await page.until(`${tunes} === "Melody" && ${field}.value === "Melody"`, "the old name");
    await page.key("a");
    await page.until(
      "!document.querySelector('#holding').matches(':focus-within')",
      "the sky to have the keys",
    );
    assert.equal(await page.ask(`${field}.value.includes("a") && ${field}.value !== "Melody"`), false);

    // Moving the view until you're at the other melody is another way to finish.
    await settle(page);
    await page.key("r");
    await type("Low");
    const { x, y } = await page.middle("#sky"), typing = `document.activeElement === ${field}`;
    for (let i = 0; i < 60 && await page.ask(typing); i++) {
      await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: -25, deltaY: 0 });
      await page.ask("new Promise(requestAnimationFrame).then(() => 0)");
    }
    await page.until(`${tunes} === "Melody,Low"`, "the name to be kept");
    assert.equal(await page.ask("document.querySelector('#holding').hidden"), false);
    assert.equal(await page.ask(`${field}.value`), "Melody");
  });
});

Deno.test("a song can be named from its menu before there's anything in it, however you leave", async () => {
  await visit(async (page) => {
    const open = "document.querySelector('#files').matches(':popover-open')";
    const title = "document.querySelector('#title').textContent",
      field = "document.querySelector('#song-name')";
    await page.key("r");
    await page.until(`${open} && document.activeElement === ${field}`, "the song's name");
    for (const letter of "Dew") await page.key(letter);
    await page.key("Enter");
    await page.until(`!${open} && ${title} === "Dew" && ${song}?.name === "Dew"`, "the name to be kept");
    await page.reload();
    await page.until(`${title} === "Dew"`, "the name to be there after a reload");

    // Press the sky halfway through, which closes the menu.
    await pressing(page)("#menu");
    // The first press takes all of it, and the second puts you after the last letter.
    await pressing(page)("#song-name");
    await pressing(page)("#song-name");
    for (const letter of "drop") await page.key(letter);
    await page.press(900, 300);
    await page.until(`!${open} && ${title} === "Dewdrop"`, "what you typed to be kept");

    await pressing(page)("#menu");
    await page.ask(`${field}.select()`);
    await page.key("x");
    await page.key("Escape");
    await page.until(`!${open}`, "the menu to close");
    assert.equal(await page.ask(title), "Dewdrop");
  });
});

Deno.test("a name goes to the ring you were naming, even if you go to another before you've finished", async () => {
  await visit(async (page) => {
    await melody(page);
    await settle(page);
    const named = (kind: string) => `${song}.things.find((each) => each.kind === "${kind}").name`;
    const field = "document.querySelector('#name')",
      tap = async (selector: string) => {
        const { x, y } = await page.middle(selector);
        await page.tap(x, y);
      };
    // Pressing a name takes all of it, so there's nothing to rub out first.
    await tap("#name");
    for (const letter of "Lead") await page.key(letter);
    // Its sound is down and to the right of it.
    await page.tap(333, 558);
    await page.until(`${field}.value === "Glass"`, "its sound");
    assert.deepEqual(await page.ask(`[${named("phrase")}, ${named("sound")}]`), ["Lead", "Glass"]);
    await tap("#name");
    for (const letter of "Chime") await page.key(letter);
    await page.tap(195, 130);
    await page.until(`${named("sound")} === "Chime"`, "the name to be kept when you press the sky");
  }, { width: 390, height: 844 });
});

Deno.test("pressing another song while you're typing this one's name keeps the name, and goes there", async () => {
  await visit(async (page) => {
    const press = pressing(page), title = "document.querySelector('#title').textContent";
    await press("#example");
    await page.until(`${title} === "First light"`, "the small song");
    await press("#menu");
    await press("#new");
    await page.key("w");
    await page.until(`${song}?.things.length > 0`, "something in it");
    await press("#menu");
    assert.equal(await page.ask(listed), "New song,First light");
    await press("#song-name");
    for (const letter of "Dew") await page.key(letter);
    // That leaves the name, which changes the list you're pressing.
    await press("#songs button:last-child");
    await page.until(`${title} === "First light"`, "the song you pressed");
    await press("#menu");
    assert.equal(await page.ask(listed), "Dew,First light");
  });
});

Deno.test("a long name for a song leaves room for everything beside it", async () => {
  await visit(async (page) => {
    await page.key("r");
    const long = "Driving home through the rain at night";
    for (const letter of long) await page.key(letter);
    await page.key("Enter");
    await page.until(`document.querySelector("#title").textContent === "${long}"`, "the new name");
    for (const width of [1280, 800, 700, 390]) {
      await page.size(width, 800);
      const [menu, play, line, title] = await page.ask(`(() => {
        const at = (what) => document.querySelector(what).getBoundingClientRect();
        return [at("#menu").right, at("#play").left, at("#title").height, at("#title").width];
      })()`);
      assert.ok(title > 90, `there's room for ${title} of it, ${width} wide`);
      assert.ok(menu <= play, `it ends at ${menu}, and Play begins at ${play}, ${width} wide`);
      assert.ok(line < 40, `it's ${line} tall, ${width} wide`);
    }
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
        for (const each of message?.commands ?? []) window.heard.push(...(each.notes?.pitches ?? []));
        return send.call(this, message, ...rest);
      };
    })()`);
    await page.key("w");
    await page.until(`${song}?.things.some(({ kind }) => kind === "phrase")`, "a melody");
    await settle(page);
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

Deno.test("the page leaves the room for the sky that the quick tests say it does", async () => {
  await visit(async (page) => {
    await pressing(page)("#example");
    await settle(page);
    const { x, y } = await page.middle("#whole");
    await page.press(x, y);
    for (const window of [...Object.values(phones), ...Object.values(computers)]) {
      const { width, height } = window;
      await page.size(width, height);
      await settle(page);
      assert.deepEqual(await stage(page), window);
    }
  });
});

/** Wider letters than most, for anyone whose computer or phone doesn't have the ones we chose. */
const wide =
  `void document.styleSheets[0].insertRule("* { font-family: Verdana, 'DejaVu Sans', sans-serif !important }")`;
/** Everything that's cut off, or lands on the ring or on something else you can press. */
const clashes = ({ centre: { x, y }, reach }: Layout) =>
  `(() => {
    const x = ${x}, y = ${y}, r = ${reach};
    const all = [...document.querySelectorAll(
      "header button, header input, header select, footer button, #name, #about, .dial",
    )].filter((each) => each.checkVisibility()).flatMap((each) => {
      const name = each.id || each.textContent.trim(), { left, right, top, bottom } = each.getBoundingClientRect();
      // Some of a long row is out of sight, past the ends of what it scrolls in.
      const row = each.closest("#chips, #dials");
      if (!row) return [[name, { left, right, top, bottom }]];
      const in_ = row.getBoundingClientRect(), seen = {
        left: Math.max(left, in_.left), right: Math.min(right, in_.right),
        top: Math.max(top, in_.top), bottom: Math.min(bottom, in_.bottom),
      };
      return seen.left < seen.right && seen.top < seen.bottom ? [[name, seen]] : [];
    });
    const inside = (at, from, to) => Math.min(Math.max(at, from), to);
    return all.flatMap(([name, a], i) => [
      ...(a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight ? [name + " is cut off"] : []),
      ...(Math.hypot(inside(x, a.left, a.right) - x, inside(y, a.top, a.bottom) - y) < r ? [name + " is on the ring"] : []),
      ...all.slice(i + 1).filter(([, b]) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
      ).map(([other]) => name + " is on " + other),
    ]);
  })()`;

Deno.test("in a small window, nothing you can press is on the ring you're at or on anything else you can press", async () => {
  await visit(async (page) => {
    await page.calm();
    await pressing(page)("#example");
    await settle(page);
    for (const [name, window] of [...Object.entries(phones), ["wide", phones.smallest] as const]) {
      if (name === "wide") await page.ask(wide);
      const layout = new Layout({ matches: true });
      layout.resize(window);
      await page.size(window.width, window.height);
      await page.key("Escape");
      await settle(page);
      // Down from the core to a section, to what it plays, and to the sound of that, then with something chosen.
      const { x, y } = await page.middle("#whole");
      await page.press(x, y);
      await settle(page);
      assert.equal(await page.ask("document.querySelector('#kind').textContent"), "Core");
      for (const [at, go] of [["the core", ""], ["a section", "s"], ["all of it", ""]] as const) {
        if (go) await page.key(go);
        else if (at === "all of it") await page.key("a", { holding: ["ctrl"] });
        await settle(page);
        assert.deepEqual(await page.ask(clashes(layout)), [], `${name}, at ${at}`);
      }
    }
  });
});

Deno.test("however often a section is heard, the time you've chosen is in sight, and in a short window they're in one row", async () => {
  let made = firstLight();
  const { id } = made.things.find(({ name }) => name === "Dawn")!;
  for (let i = spotsOf(made, id).length; i < 60; i++) made = playAgain(made, id, 1);
  await visit(async (page) => {
    await page.calm();
    await opening(page, write(made), "Often");
    await settle(page);
    await toSection(page);
    for (const [width, height] of [[1280, 720], [1440, 500], [390, 664], [750, 340]] as const) {
      await page.size(width, height);
      await settle(page);
      for (const which of [59, 0, 30]) {
        await page.ask(`document.querySelectorAll("#chips button")[${which + 1}].click()`);
        await settle(page);
        const { lit, seen, rows } = await page.ask(`(() => {
          const all = [...document.querySelectorAll("#chips button")], box = chips.getBoundingClientRect();
          const lit = all.findIndex((each) => each.getAttribute("aria-pressed") === "true");
          const { left, right, top, bottom } = all[lit].getBoundingClientRect();
          const seen = left > box.left && right < box.right && top > box.top && bottom < box.bottom;
          return { lit, seen, rows: new Set(all.map((each) => each.offsetTop)).size };
        })()`);
        assert.equal(lit, which + 1);
        assert.ok(seen, `${which + 1} at ${width} by ${height}`);
        assert.equal(rows === 1, height < 700);
      }
    }
  });
});

Deno.test("with as much on a ring as it can have, a small window still shows all of the ring", async () => {
  const visits = 60, layers = 8, sends = 16;
  let made = firstLight();
  const named = (name: string) => made.things.find((each) => each.name === name)!.id;
  const section = named("Dawn"), chords = named("Chords"), sound = soundOf(made, get(made, chords, "chords"));
  for (let i = spotsOf(made, section).length; i < visits; i++) made = playAgain(made, section, 1);
  for (let i = get(made, sound, "sound").hears.length; i < layers; i++) {
    made = addWave(made, sound, "sine").song;
  }
  const strip = made.things.find((each) => each.kind === "strip" && each.hears.includes(sound))!.id;
  for (let i = get(made, strip, "strip").sends.length; i < sends; i++) {
    const { song, id } = addReturn(made, characters.room[0]!);
    made = sendTo(song, strip, id, 0.5);
  }
  const places = [[section, "button", visits + 1], [chords], [sound, ".dial", layers], [
    strip,
    ".dial",
    sends + 2,
  ]];
  await visit(async (page) => {
    await page.calm();
    await opening(page, write(made), "Full");
    for (const [name, window] of [...Object.entries(phones), ["wide", phones.smallest] as const]) {
      if (name === "wide") await page.ask(wide);
      await page.size(window.width, window.height);
      await page.key("Escape");
      await settle(page);
      const layout = new Layout({ matches: true });
      layout.resize(window);
      const rest = () => {
        while (!layout.advance(made, null, 1));
      };
      for (const [id, what, count] of places as [Id, string?, number?][]) {
        rest();
        const { x, y } = layout.ring(id)!;
        await page.press(x, y);
        await settle(page);
        layout.go(id);
        rest();
        const at = `${name}, at ${get(made, id).name}`;
        assert.equal(await page.ask("document.querySelector('#name').value"), get(made, id).name, at);
        if (what) {
          assert.equal(await page.ask(`document.querySelectorAll("#tools ${what}").length`), count, at);
        }
        assert.deepEqual(await page.ask(clashes(layout)), [], at);
      }
    }
  });
});

Deno.test("a phone says what its buttons do, and a key's letter is there once you've pressed one", async () => {
  await visit(async (page) => {
    const { x, y } = await page.middle("[data-way=up]");
    await page.tap(x, y);
    await settle(page);
    const shown = (what: string) =>
      page.ask(
        `[...document.querySelectorAll("${what}")].filter((each) => each.checkVisibility() && each.offsetWidth)
        .map((each) => each.textContent)`,
      );
    assert.deepEqual(await shown("kbd"), []);
    assert.deepEqual(await shown(".does span"), ["Hear just this", "Remove", "Back"]);
    await page.key("e");
    await settle(page);
    assert.ok((await shown("kbd")).includes("A"));
  }, { width: 390, height: 664 });
});

const helping = "document.querySelector('#help').open";

Deno.test("help opens over the sky from the menu, leaves your song alone, and closes however you'd expect", async () => {
  await visit(async (page) => {
    const press = pressing(page);
    const open = async () => {
      await press("#menu");
      await press("#how");
      assert.equal(await page.ask(helping), true);
      assert.equal(await page.ask("document.querySelector('#files').matches(':popover-open')"), false);
    };
    assert.equal(await page.ask(helping), false, "nobody asked for it yet");
    await melody(page);
    await settle(page);
    const before = await page.ask(song);
    await open();
    for (const key of ["w", "a", "x", "f", " ", "ArrowUp"]) await page.key(key);
    for (const held of ["meta", "ctrl"] as const) await page.key("z", { holding: [held] });
    const over = await page.middle("#help");
    await page.wheel(over.x, over.y, -40, { ctrl: true });
    for (let i = 0; i < 9; i++) {
      await page.key("Tab");
      const at = await page.ask("document.activeElement.closest('#help, body').id");
      assert.ok(at === "help" || at === "", "Tab goes to something behind it");
    }
    assert.deepEqual([await page.ask(song), await page.ask(playing)], [before, false]);
    await page.key("Escape");
    assert.equal(await page.ask(helping), false);
    assert.equal(await page.ask(closer), false, "the sky came closer behind it");
    await open();
    await press("#enough");
    assert.equal(await page.ask(helping), false);
    await open();
    // Choose some of its words, and go past its edge as you do.
    const words = await page.middle("#help p");
    await page.mouse("mousePressed", words.x, words.y);
    await page.mouse("mouseMoved", 4, 400);
    await page.mouse("mouseReleased", 4, 400);
    assert.equal(await page.ask(helping), true);
    await page.press(4, 400);
    assert.equal(await page.ask(helping), false);
    assert.deepEqual(await page.ask(song), before);
    await page.key(" ");
    await page.until(playing, "the keys to be for the sky again");

    // With only the keyboard, you come back to where you were.
    for (const each of ["#menu", "#how"]) {
      await page.ask(`document.querySelector("${each}").focus()`);
      await page.key("Enter");
    }
    assert.equal(await page.ask(helping), true);
    await page.key("Escape");
    assert.deepEqual([await page.ask(helping), await page.ask("document.activeElement.id")], [false, "menu"]);
  });
});

Deno.test("what the help says to press does what it says", async () => {
  await visit(async (page) => {
    /** The first key it gives you for something. */
    const says = async (what: string): Promise<string> => {
      const all: Record<string, string> = await page.ask(`Object.fromEntries(
        [...document.querySelectorAll("#help dt")].map((each) =>
          [each.textContent, each.nextElementSibling.textContent.replace(/^Press /, "").match(/^[^\\s,.]+/)[0]]))`);
      assert.ok(all[what], `the help has nothing about how to ${what}`);
      return all[what];
    };
    const named = { Space: " ", Esc: "Escape" } as Record<string, string>;
    const key = async (what: string) => {
      const keys = await says(what), last = keys.at(-1)!.toLowerCase();
      if (keys.startsWith("⌘")) await page.key(last, { holding: ["meta"] });
      else await page.key(named[keys] ?? last);
    };
    await melody(page);
    await settle(page);
    await key("Play or pause");
    await page.until(playing, "the music");
    await key("Play or pause");
    await page.until(`!(${playing})`, "it to pause");
    await key("Hear only the ring you’re at");
    await page.until(playing, "the ring by itself");
    await key("Hear only the ring you’re at");
    await page.until(`!(${playing})`, "the ring to stop");

    const before = await page.ask(song), { x, y } = await page.middle("#sky");
    await page.press(x + 100, y);
    await settle(page);
    assert.notDeepEqual(await page.ask(song), before);
    await key("Take anything back");
    assert.deepEqual(await page.ask(song), before);
    const ring = "document.querySelector('#name').value";
    await page.key("s");
    await page.until(`${ring} !== "Melody"`, "a section");
    await key("Go back to where you were");
    await page.until(`${ring} === "Melody"`, "the melody again");
    const labels = "document.querySelector('#compass').innerText", offered = await page.ask(labels);
    await key("See what comes next");
    await page.until(`${labels} !== ${JSON.stringify(offered)}`, "what the key does");
    await key("See the whole sky");
    await page.until("!document.querySelector('#holding').checkVisibility()", "the whole sky");

    // What it calls a button is what's on that button, and so is the letter it gives for it.
    const buttons: [string, string | undefined, string[]][] = await page.ask(`(() => {
      const all = [...document.querySelectorAll("footer button, header button")].filter((each) => !each.closest("dialog"));
      return [...document.querySelectorAll("#help b")].map((name) => {
        const says = name.parentElement.querySelector(".by-key")?.textContent.match(/\\b[A-Z]\\b/)?.[0];
        const called = all.filter((each) => each.querySelector("span")?.textContent === name.textContent);
        return [name.textContent, says, called.map((each) => each.querySelector("kbd")?.textContent)];
      });
    })()`);
    assert.ok(buttons.length > 2);
    for (const [name, says, letters] of buttons) {
      assert.equal(letters.length, 1, `nothing on the page is called ${name}`);
      if (says) assert.equal(letters[0], says, `the key for ${name}`);
    }
  });
});

Deno.test("help is in reach however many songs you have, and however small the window", async () => {
  await visit(async (page) => {
    await melody(page);
    await page.until(`${song}`, "it to be kept");
    await page.ask(`(() => {
      const kept = localStorage.getItem(sessionStorage.getItem("aster:here")), place = sessionStorage.getItem("aster:here");
      for (let i = 0; i < 11; i++) localStorage.setItem(place.slice(0, -1) + "abcdefghijk"[i], kept);
    })()`);
    await page.reload();
    for (const { width, height } of [...Object.values(phones), ...Object.values(computers)]) {
      await page.size(width, height);
      const at = `at ${width} by ${height}`;
      await pressing(page)("#menu");
      assert.ok(await page.ask("document.querySelectorAll('#songs button').length") > 9);
      await pressing(page)("#how");
      assert.equal(await page.ask(helping), true, at);
      await page.key("PageDown");
      await page.until(
        "(({ scrollTop, scrollHeight, clientHeight }) => scrollTop || scrollHeight === clientHeight)(document.querySelector('#help'))",
        `the help to scroll ${at}`,
      );
      await page.key("Escape");
    }
  });
});

Deno.test("pressing beside the song's menu closes it, in a browser that leaves that to Aster", async () => {
  await visit(async (page) => {
    const open = "document.querySelector('#files').matches(':popover-open')";
    await page.ask("document.querySelector('#files').popover = 'manual'");
    await pressing(page)("#menu");
    await pressing(page)("#song-name");
    assert.equal(await page.ask(open), true);
    await page.press(900, 300);
    assert.equal(await page.ask(open), false);
    await pressing(page)("#menu");
    assert.equal(await page.ask(open), true);
    await pressing(page)("#menu");
    assert.equal(await page.ask(open), false);
  });
});

Deno.test("pressing the sky to close the song's menu only closes it", async () => {
  await visit(async (page) => {
    await melody(page);
    await settle(page);
    const before = await page.ask(song), { x, y } = await page.middle("#sky");
    await pressing(page)("#menu");
    await page.press(x + 100, y);
    assert.equal(await page.ask("document.querySelector('#files').matches(':popover-open')"), false);
    assert.deepEqual(await page.ask(song), before);
    await page.press(x + 100, y);
    await settle(page);
    assert.notDeepEqual(await page.ask(song), before, "the next press is for the ring");
  });
});

Deno.test("help fits any window, and says how to do things with what you've got", async () => {
  await visit(async (page) => {
    await pressing(page)("#menu");
    await pressing(page)("#how");
    const words = "document.querySelector('#help').innerText";
    for (const { width, height } of [...Object.values(phones), ...Object.values(computers)]) {
      await page.size(width, height);
      const at = `at ${width} by ${height}`;
      const { box, over, way } = await page.ask(`(() => {
        const help = document.querySelector("#help"), way = document.querySelector("#enough");
        help.scrollTo(0, help.scrollHeight);
        const { left, top, right, bottom } = help.getBoundingClientRect(), out = way.getBoundingClientRect();
        return { box: [left >= 0, top >= 0, right <= innerWidth, bottom <= innerHeight],
          over: help.scrollWidth - help.clientWidth, way: out.top >= top && out.bottom <= bottom };
      })()`);
      assert.deepEqual([box, over, way], [[true, true, true, true], 0, true], at);
      const says = await page.ask(words);
      // Chrome only pretends to be a phone in a window this narrow.
      const finger = width < 768;
      assert.equal(says.includes("two fingers"), finger, at);
      assert.equal(says.includes("Right-click"), !finger, at);
      const answers = await page.ask(`[...document.querySelectorAll("#help dt")].map((each) => {
        let count = 0;
        for (let next = each.nextElementSibling; next?.matches("dd"); next = next.nextElementSibling) {
          count += next.checkVisibility();
        }
        return [each.textContent, count];
      }).filter(([, count]) => count !== 1)`);
      assert.deepEqual(answers, [], `each thing has one way to do it ${at}`);
    }
    await page.size(390, 844);
    await page.reload();
    await pressing(page)("#menu");
    await pressing(page)("#how");
    assert.doesNotMatch(await page.ask(words), /Space|Esc|Ctrl/, "there's no keyboard");
    assert.match(await page.ask(words), /See the whole sky\s+Press Back until/);
    assert.match(await page.ask(words), /Play or pause\s+The button at the top/);
  });
});

Deno.test("reporting a problem says which Aster and which browser it was, and nothing about your song", async () => {
  await visit(async (page) => {
    await pressing(page)("#example");
    await page.until("document.title.startsWith('First light')", "the small song");
    const report = new URL(await page.ask("document.querySelector('#report').href"));
    const fields = Object.fromEntries(report.searchParams);
    const { version } = JSON.parse(await Deno.readTextFile(new URL("../deno.json", import.meta.url)));
    assert.deepEqual(Object.keys(fields), ["template", "version"]);
    assert.ok(fields.version!.startsWith(`Aster ${version} (`), fields.version);
    assert.ok(fields.version!.endsWith(await page.ask("navigator.userAgent")), fields.version);
    assert.ok((await page.ask("document.querySelector('.links').innerText")).includes(`Aster ${version} (`));
    // GitHub quietly leaves out anything the form doesn't ask for.
    const form = await Deno.readTextFile(
      new URL(`../.github/ISSUE_TEMPLATE/${fields.template}`, import.meta.url),
    );
    assert.match(form, /^ +id: version$/m);
  });
});
