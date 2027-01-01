// Keeping songs, opening them, and going from one to another.
import assert from "node:assert/strict";
import { full, melody, opening, playing, pressing, said, settle, song, visit } from "./aster.ts";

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
    await press("#songs button:first-child:not([aria-current])");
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
    assert.equal(JSON.parse(await page.saved("New song.aster.json")).tempo, 111);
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
    await page.key("Escape");
    // Neither is kept. You hear about the one you're at, and once that's safe, about the other.
    await page.until(
      `${notice}.textContent.includes("First light will be gone")`,
      "a warning about this one",
    );
    await press("#unkept button");
    await page.until(`${notice}.textContent.includes("New song will be gone")`, "a warning about the other");
    await press("#unkept button");
    assert.equal(JSON.parse(await page.saved("New song.aster.json")).tempo, 112);
    await page.until(`${notice}.hidden`, "both to be safe");
    await press("#menu");
    await page.ask("document.querySelector('#songs > :last-child button').click()");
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

/** The names of the songs in this browser, in the order the menu has them. */
const listed = "[...document.querySelectorAll('#songs span')].map((each) => each.textContent).join()";

Deno.test("a song Aster can't open can be saved to a file or removed, and undo brings it back", async () => {
  await visit(async (page) => {
    const press = pressing(page), text = '{ "format": "aster", "version": 9000, "name": "From later" }';
    await page.key("w");
    await page.until(`${song}?.things.length > 0`, "a melody");
    await page.ask(`localStorage.setItem("aster:song:later", ${JSON.stringify(text)})`);
    await press("#menu");
    await page.until(`${listed} === "New song,From later"`, "both songs");
    const removes = "[...document.querySelectorAll('#songs button')].filter((each) => " +
      "each.textContent === 'Remove' && each.checkVisibility()).map((each) => each.ariaLabel)";
    assert.deepEqual(await page.ask(removes), ["Remove From later"]);
    // Pressing in the same place again does the same again.
    const { x, y } = await page.middle("#songs > :last-child small");
    for (let times = 0; times < 2; times++) {
      if (times) await press("#menu");
      await page.press(x, y);
      assert.equal(await page.saved("From later.aster.json"), text);
      assert.match(await page.ask(said), /newer Aster/);
      assert.equal(await page.ask("document.querySelector('#title').textContent"), "New song");
    }

    await press("#menu");
    await press("#songs > :last-child button:last-child");
    assert.equal(await page.ask(said), "From later is gone. Undo brings it back until you close this page.");
    assert.equal(await page.ask("document.querySelector('#files').matches(':popover-open')"), false);
    await press("#menu");
    assert.equal(await page.ask(listed), "New song");
    await page.key("Escape");
    await press("#undo");
    assert.equal(await page.ask(said), "From later is back with your songs.");
    await press("#menu");
    assert.equal(await page.ask(listed), "New song,From later");
  });
});

Deno.test("saving while you're trying a choice saves your song, without the choice", async () => {
  await visit(async (page) => {
    const press = pressing(page), asked = "document.querySelector('#reach').textContent";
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
    assert.deepEqual(JSON.parse(await page.saved("New song.aster.json")), await page.ask(song));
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
    await other.ask("document.querySelector('#discard').click()");
    await page.until(`${listed} === "First light"`, "it to leave the list when the other page removes it");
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
    await page.key("w");
    const notice = "document.querySelector('#unkept')";
    await page.until(`!${notice}.hidden && ${asks}`, "a warning");
    assert.match(await page.ask(`${notice}.textContent`), /This browser won't keep it/);
    await pressing(page)("#unkept button");
    assert.ok(JSON.parse(await page.saved("New song.aster.json")).things.length);
    await page.until(`${notice}.hidden && !${asks}`, "the warning to go");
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
    await press("#songs > :last-child button");
    await page.until(`${title} === "First light"`, "the song you pressed");
    await press("#menu");
    assert.equal(await page.ask(listed), "Dew,First light");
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
