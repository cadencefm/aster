// Turning, dragging, pinching and pressing, with a mouse or with fingers.
import assert from "node:assert/strict";
import {
  closer,
  loudness,
  melody,
  opening,
  pressing,
  settle,
  song,
  toSection,
  turn,
  visit,
} from "./aster.ts";
import type { Page } from "./page.ts";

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

Deno.test("two fingers on the keys are two notes, and nowhere does the sky move twice because Safari calls them a pinch", async () => {
  await visit(async (page) => {
    await page.calm();
    await pressing(page)("#example");
    await settle(page);
    await pressing(page)("#play-by-hand");
    await settle(page);
    for (const on of ["#bed > :first-child", "#sky"]) {
      const { x, y } = await page.middle(on);
      await page.fingers({ x, y: y + 20 }, { x: x + 90, y: y + 20 });
      await page.ask(`["start", "change", "change", "end"].forEach((when, i) => {
        const at = { scale: 1 + i * 0.3, clientX: ${x + 45}, clientY: ${y + 20} };
        const event = new Event("gesture" + when, { bubbles: true, cancelable: true });
        document.querySelector("${on}").dispatchEvent(Object.assign(event, at));
      })`);
      await settle(page);
      assert.ok(!await page.ask(closer), `fingers that hold still on ${on}`);
      await page.fingers();
      await settle(page);
    }
  }, { width: 820, height: 1180 });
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
