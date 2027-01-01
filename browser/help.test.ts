// The help, and where it takes you.
import { computers, phones } from "../test/windows.ts";
import assert from "node:assert/strict";
import { melody, playing, pressing, settle, song, visit } from "./aster.ts";

const helping = "document.querySelector('#help').matches(':popover-open')";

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
    assert.deepEqual([await page.ask(song), await page.ask(playing)], [before, false]);
    await page.key("Escape");
    assert.equal(await page.ask(helping), false);
    await open();
    await press(".title button");
    assert.equal(await page.ask(helping), false);
    await open();
    // Beside it.
    await page.press(4, 400);
    assert.equal(await page.ask(helping), false);
    assert.deepEqual(await page.ask(song), before);
    await page.key(" ");
    await page.until(playing, "the keys to be for the sky again");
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
        const help = document.querySelector("#help"), way = document.querySelector(".title button");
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
