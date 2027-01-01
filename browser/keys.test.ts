// Keys, and what you type.
import assert from "node:assert/strict";
import { melody, playing, pressing, settle, song, turn, visit } from "./aster.ts";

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

Deno.test("undo takes back a tempo you've stepped to, and not one you're still typing", async () => {
  await visit(async (page) => {
    const field = "document.querySelector('#tempo')", undo = () => page.key("z", { holding: ["ctrl"] });
    const tempo = `${song}?.tempo`;
    await melody(page);
    const was = await page.ask(tempo) as number;
    await page.ask(`${field}.focus()`);
    await page.key("ArrowUp");
    await page.until(`${tempo} === ${was + 1}`, "the next tempo");
    await undo();
    await page.until(`${tempo} === ${was} && ${field}.value === "${was}"`, "the tempo you had");

    await page.ask(`${field}.select()`);
    await page.key("9");
    await undo();
    assert.equal(await page.ask(`document.activeElement === ${field}`), true, "you're still typing");
    assert.equal(await page.ask(`${song}.things.length > 0`), true, "the melody is still there");

    // Once it says what the song does again, nothing in it is yours to undo.
    await page.ask(`${field}.select()`);
    for (const digit of String(was)) await page.key(digit);
    await undo();
    await page.until(`${song} === null`, "the melody to go");
  });
});

Deno.test("Space presses the button you've come to with Tab, and plays from anywhere else", async () => {
  await visit(async (page) => {
    await melody(page);
    const loop = "document.querySelector('#loop').ariaPressed", before = await page.ask(loop);
    await page.ask("document.querySelector('#loop').focus()");
    await page.key(" ");
    await page.until(`${loop} !== "${before}"`, "the button to be pressed");
    assert.equal(await page.ask(playing), false);
    // A key for the sky takes you there.
    await page.key("Escape");
    await page.key(" ");
    await page.until(playing, "it to play");
    assert.notEqual(await page.ask(loop), before, "the button is left alone");
  });
});
