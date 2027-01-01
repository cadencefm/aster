// The help, and where it takes you.
import { computers, phones } from "../test/windows.ts";
import assert from "node:assert/strict";
import { closer, melody, playing, pressing, settle, song, visit } from "./aster.ts";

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
