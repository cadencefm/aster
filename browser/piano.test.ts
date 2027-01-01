// Playing by hand, on the keys along the bottom and on a keyboard you've plugged in.
import assert from "node:assert/strict";
import { loudness, pressing, said, settle, song, visit } from "./aster.ts";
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

/** Open the example with the keys along the bottom, and say which is the first of them. */
async function keysOf(page: Page): Promise<number> {
  await pressing(page)("#example");
  await settle(page);
  await pressing(page)("#play-by-hand");
  await settle(page);
  return page.ask(`Number(document.querySelector("#bed").firstChild.dataset.key)`);
}

Deno.test("with a mouse, a key comes up when the button does, even if the page never hears about it", async () => {
  await visit(async (page) => {
    const first = await keysOf(page), [a, b] = [await front(page, first), await front(page, first + 12)];
    await page.mouse("mouseMoved", a.x, a.y);
    await page.mouse("mousePressed", a.x, a.y);
    await holds(page, first);
    await page.mouse("mouseMoved", b.x, b.y);
    await holds(page, first + 12);
    // A menu, another window or a dialog can have the button's last word.
    await page.ask(`addEventListener("pointerup", (event) => event.stopImmediatePropagation(), true)`);
    await page.mouse("mouseReleased", b.x, b.y);
    await page.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: a.x,
      y: a.y,
      button: "none",
      buttons: 0,
    });
    await holds(page);
    await page.mouse("mousePressed", a.x, a.y);
    await holds(page, first);
    await page.ask(`dispatchEvent(new Event("blur"))`);
    await holds(page);
    assert.ok(
      await page.ask(`!document.querySelector("#bed").firstChild.dispatchEvent(
        new PointerEvent("contextmenu", { bubbles: true, cancelable: true }))`),
      "no menu opens over the keys",
    );
  });
});

Deno.test("the nearer the front of a key you press, the louder it is", async () => {
  await visit(async (page) => {
    const first = await keysOf(page), { x, y } = await page.middle(`#bed [data-key="${first}"]`);
    const levels: number[] = [];
    for (const from of [-40, 0, 40]) {
      await page.mouse("mouseMoved", x, y + from);
      await page.mouse("mousePressed", x, y + from);
      await loud(page);
      levels.push(
        await page.ask(`new Promise((done) => {
          let most = 0, left = 30;
          const look = () => {
            most = Math.max(most, ${loudness});
            if (--left) requestAnimationFrame(look);
            else done(most);
          };
          look();
        })`),
      );
      await page.mouse("mouseReleased", x, y + from);
      await quiet(page);
    }
    const [back, middle, front] = levels as [number, number, number];
    assert.ok(back < middle - 1 && middle < front - 1, levels.join(", "));
  });
});

Deno.test("the keys go up and down an octave at a time, and no further than there are notes wherever you are", async () => {
  await visit(async (page) => {
    const first = await keysOf(page),
      range = `[...document.querySelectorAll("#bed > *")].map((each) =>
      Number(each.dataset.key)).filter((_, i, all) => !i || i === all.length - 1)`;
    const [, last] = await page.ask(range) as [number, number];
    const until = (...wanted: number[]) =>
      page.until(`JSON.stringify(${range}) === "${JSON.stringify(wanted)}"`, `keys from ${wanted}`);
    await pressing(page)("#higher");
    await until(first + 12, last + 12);
    await pressing(page)("#lower");
    await until(first, last);
    for (const way of ["lower", "higher"]) {
      const more = `!document.querySelector("#${way}").disabled`;
      for (let i = 0; await page.ask(more); i++) {
        assert.ok(i < 11);
        await pressing(page)(`#${way}`);
        await settle(page);
      }
      // Anything else you go to has its own place to start from.
      const names = new Set<string>();
      for (const key of ["Escape", "s", "s", "a", "d", "w"]) {
        await page.key(key);
        await settle(page);
        names.add(await page.ask(`document.querySelector("#plays").textContent`));
        const [low, high] = await page.ask(range) as [number, number];
        assert.ok(low >= 0 && high <= 127, `${low} to ${high} at ${[...names].at(-1)}`);
      }
    }
  });
});

Deno.test("where there's hardly any height, the keys are shorter and the ring keeps the room it needs", async () => {
  await visit(async (page) => {
    await keysOf(page);
    for (const [width, height] of [[1280, 620], [780, 620], [375, 553], [320, 568], [740, 360]] as const) {
      await page.size(width, height);
      await settle(page);
      const [room, keys] = await page.ask(`["#room", "#bed"].map((each) =>
        document.querySelector(each).getBoundingClientRect().height)`) as [number, number];
      assert.ok(
        await page.ask(`(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth)(
          document.querySelector("#plays"))`),
        `${width} by ${height}: you can read what you're playing`,
      );
      assert.ok(keys >= 44, `${width} by ${height}: a finger fits on ${keys}`);
      assert.ok(room >= 100, `${width} by ${height}: the ring has ${room}`);
    }
  });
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

Deno.test("a drum has one pad, and it lights from whichever C you play it", async () => {
  await visit(async (page) => {
    await page.key("d");
    await page.until(`${song}?.things.some(({ kind }) => kind === "beat")`, "a beat");
    await settle(page);
    await page.ask(keyboards);
    await page.key("c");
    await pressing(page)("#ports button");
    await page.until("document.querySelectorAll('#ports button').length === 3", "every port");
    const names = `[...document.querySelectorAll("#bed .pad.down")].map((each) => each.textContent).join()`;
    for (const [key, name] of [[36, "Kick"], [61, "Snare"], [86, "Hat"]] as const) {
      await page.ask(`plays("Piano", 0x90, ${key}, 90)`);
      await page.until(`${names} === "${name}"`, `${name} to light`);
      await page.ask(`plays("Piano", 0x80, ${key}, 0)`);
      await page.until(`${names} === ""`, "it to go dark");
    }
  });
});

Deno.test("if you wave your browser's question away, you can ask it again", async () => {
  await visit(async (page) => {
    await keysOf(page);
    await page.ask(
      `navigator.requestMIDIAccess = () => Promise.reject(new DOMException("No.", "NotAllowedError"))`,
    );
    await pressing(page)("#ports button");
    await page.until(`${said}.includes("isn’t letting")`, "what happened");
    await page.ask(keyboards);
    await pressing(page)("#ports button");
    await page.until("document.querySelectorAll('#ports button').length === 3", "every port");
  });
});
