// Playing by hand, on the keys along the bottom and on a keyboard you've plugged in.
import assert from "node:assert/strict";
import { loudness, pressing, settle, visit } from "./aster.ts";
import type { Page } from "./page.ts";

/** The keys that are down, by their numbers. */
const down = `[...document.querySelectorAll("#bed .down")].map((each) => Number(each.dataset.key))`;
const holds = (page: Page, ...keys: number[]) =>
  page.until(`JSON.stringify(${down}) === "${JSON.stringify(keys)}"`, `these keys to be down: ${keys}`);
const loud = (page: Page) => page.until(`${loudness} > 5`, "some sound");
const quiet = (page: Page) => page.until(`${loudness} === 0`, "quiet");

/** Near the front of a key. */
async function front(page: Page, key: number): Promise<{ x: number; y: number }> {
  const { x, y } = await page.middle(`#bed [data-key="${key}"]`);
  return { x, y: y + 30 };
}

Deno.test("each finger on the keys holds its own, slides along to the next, and lets go of it", async () => {
  await visit(async (page) => {
    await pressing(page)("#example");
    await settle(page);
    await page.ask(`window.AudioContext = class extends AudioContext {
      constructor(...how) {
        window.sound = super(...how);
      }
    }`);
    await pressing(page)("#play-by-hand");
    await page.until("window.sound?.state === 'running'", "the sound to be ready before you touch a key");
    await settle(page);
    assert.ok(
      await page.ask(`[...document.querySelectorAll("footer, #says")].every((each) =>
        each.getBoundingClientRect().bottom <= document.querySelector("#piano").getBoundingClientRect().top)`),
      "they're under everything else",
    );
    const first: number = await page.ask(`Number(document.querySelector("#bed").firstChild.dataset.key)`);
    const [a, b, c] = await Promise.all([0, 4, 5].map((up) => front(page, first + up)));
    await page.fingers(a!, b!);
    await holds(page, first, first + 4);
    await loud(page);
    await page.fingers(a!, c!);
    await holds(page, first, first + 5);
    await page.fingers(a!, await page.middle("#sky"));
    await holds(page, first);
    await loud(page);
    await page.fingers();
    await holds(page);
    await quiet(page);
  }, { width: 390, height: 844 });
});

/** Two keyboards, as a browser would tell the page about them. One has a second port, for working a mixer. */
const keyboards = `
  const ports = ["Small MIDI", "Small MCU", "Piano"].map((name) => ({ id: name, name, state: "connected" }));
  const midi = { inputs: new Map(ports.map((port) => [port.id, port])) };
  navigator.requestMIDIAccess = () => Promise.resolve(midi);
  window.plays = (name, ...data) => midi.inputs.get(name).onmidimessage?.({ data: Uint8Array.from(data) });
  window.unplugs = (name) => {
    const port = Object.assign(midi.inputs.get(name), { state: "disconnected" });
    midi.onstatechange({ port });
  };
`;
const ports =
  `[...document.querySelectorAll("#ports button")].map((each) => each.textContent + " " + each.ariaPressed)`;

Deno.test("a keyboard you plug in plays what you're at, and its keys come up if its cable does", async () => {
  await visit(async (page) => {
    const press = pressing(page);
    await press("#example");
    await settle(page);
    await page.ask(keyboards);
    await page.key("c");
    await page.until("document.querySelector('#ports button')", "the keys");
    await press("#ports button");
    await page.until("document.querySelectorAll('#ports button').length === 3", "every port");
    assert.deepEqual(await page.ask(ports), ["Small MIDI true", "Small MCU false", "Piano true"]);

    await page.ask(
      "plays('Small MIDI', 0x90, 60, 100), plays('Small MCU', 0x90, 62, 100), plays('Piano', 0x90, 64, 9)",
    );
    await holds(page, 60, 64);
    await loud(page);
    await page.ask("plays('Small MIDI', 0x80, 60, 0)");
    await holds(page, 64);
    await page.ask("unplugs('Piano')");
    await holds(page);
    await quiet(page);

    // What you turn on stays on, and what you turn off lets go.
    await press("#ports button:last-child");
    await page.ask("plays('Small MCU', 0x90, 62, 100)");
    await holds(page, 62);
    await press("#ports button:last-child");
    await holds(page);
    assert.deepEqual(await page.ask(ports), ["Small MIDI true", "Small MCU false"]);
  });
});
