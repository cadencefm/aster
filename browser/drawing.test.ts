// What's drawn, and the room there is for it in every window.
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
import {
  closer,
  full,
  opening,
  playing,
  pressing,
  published,
  settle,
  song,
  stage,
  toSection,
  visit,
  wide,
} from "./aster.ts";

Deno.test("a tab, a home screen and a shared link each have a picture, and it's where the page says", async () => {
  await visit(async (page) => {
    const seen = await page.ask(`(async () => {
      const says = (name) => document.querySelector("meta[property='og:" + name + "']").content;
      const size = async (at) => {
        const picture = new Image();
        picture.src = at;
        await picture.decode().catch(() => { throw new Error("There's no picture at " + at); });
        return [picture.naturalWidth, picture.naturalHeight];
      };
      const home = new URL(says("url")), shared = new URL(says("image"));
      const [tab, phone] = ["icon", "apple-touch-icon"].map((rel) => document.querySelector("link[rel=" + rel + "]").href);
      await size(tab);
      return {
        phone: await size(phone),
        // That address is only for the published page, so look for the same file next to this one.
        link: await size("." + shared.pathname),
        says: [Number(says("image:width")), Number(says("image:height"))],
        together: home.origin === shared.origin,
        home: home.host + home.pathname,
        here: location.host + location.pathname,
      };
    })()`);
    assert.deepEqual([seen.phone, seen.link, seen.says], [[512, 512], [1200, 630], [1200, 630]]);
    assert.ok(seen.together, "the picture is on another site");
    // Only the published page is where it says it is.
    if (published) assert.equal(seen.here, seen.home);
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

Deno.test("a long name for a song leaves room for everything beside it", async () => {
  await visit(async (page) => {
    await page.key("r");
    const long = "Driving home through the rain at night";
    for (const letter of long) await page.key(letter);
    await page.key("Enter");
    await page.until(`document.querySelector("#title").textContent === "${long}"`, "the new name");
    for (const letters of ["our", "wider"]) {
      if (letters === "wider") await page.ask(wide);
      for (const width of [1280, 921, 800, 781, 700, 390, 320]) {
        await page.size(width, 800);
        const [menu, play, line, title] = await page.ask(`(() => {
          const at = (what) => document.querySelector(what).getBoundingClientRect();
          return [at("#menu").right, at("#play").left, at("#title").height, at("#title").width];
        })()`);
        const where = `${width} wide, in ${letters} letters`;
        assert.ok(title > 90, `there's room for ${title} of it, ${where}`);
        assert.ok(menu <= play, `it ends at ${menu}, and Play begins at ${play}, ${where}`);
        assert.ok(line < 40, `it's ${line} tall, ${where}`);
      }
    }
  });
});

Deno.test("everything in the song's menu is there to press in a narrow window, however long the names", async () => {
  await visit(async (page) => {
    const long = { format: "aster", version: 9000, name: "Driving home through the rain at night" };
    await page.ask(`localStorage.setItem("aster:song:later", ${JSON.stringify(JSON.stringify(long))})`);
    for (const width of [390, 320]) {
      await page.size(width, 640);
      await pressing(page)("#menu");
      const ends = await page.ask(
        `[...document.querySelectorAll("#files button, #files input")].filter((each) =>
        each.checkVisibility()).map((each) => each.getBoundingClientRect().right)`,
      ) as number[];
      assert.ok(ends.length > 6 && Math.max(...ends) <= width, `it ends at ${Math.max(...ends)} of ${width}`);
      const name = await page.ask(
        `document.querySelector("#songs span").getBoundingClientRect().width`,
      ) as number;
      assert.ok(name > 50, `there's room for ${name} of the name`);
      await page.key("Escape");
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
