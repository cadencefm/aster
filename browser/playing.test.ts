// What you hear, in a real Chrome.
import assert from "node:assert/strict";
import { loudness, melody, playing, pressing, settle, song, toSection, visit } from "./aster.ts";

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
