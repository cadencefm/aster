// Takes the pictures in the guide, and the ones other places show for Aster. For the guide it does what each page says, in the real Chrome the page tests use, so a
// picture is always of something you can make by following along. It stops if Aster calls something by another
// name than the guide does.
import { pressing, settle, song, stage, visit } from "../browser/aster.ts";
import type { Page } from "../browser/chrome.ts";
import { kind } from "../web/desk/words.ts";
import { Layout } from "../web/sky/layout.ts";
import type { Point } from "../web/sky/ring.ts";
import { CORE, find, type Song, type Thing, type Where } from "../web/song/model.ts";

const pictures = new URL("../guide/pictures/", import.meta.url);
/** How big the window is, and how much of it a picture of a ring shows. */
const window = { width: 1100, height: 820 }, round = { width: 940, height: 620 };
const taken = new Set<string>();

/** What would make a picture different each time, held still: the clock, and sound, which lights what you hear. */
const still = `(() => {
  const now = new Date(2027, 0, 1, 10, 30).getTime();
  window.Date = class extends Date {
    constructor(...at) { super(...at.length ? at : [now]); }
    static now() { return now; }
  };
  window.AudioContext = class extends AudioContext {
    constructor(...how) { super(...how); this.suspend(); }
    resume() { return new Promise(() => {}); }
  };
})()`;
const ways = { w: "up", a: "left", s: "down", d: "right" } as const;
type Key = keyof typeof ways;

/** Everything there is to do with your hands, by what you'd call it. */
class Reader {
  readonly #page: Page;
  readonly press: (what: string) => Promise<void>;

  constructor(page: Page) {
    this.#page = page;
    this.press = pressing(page);
  }

  song(): Promise<Song> {
    return this.#page.ask(song);
  }

  #says(what: string): Promise<string> {
    return this.#page.ask(`document.querySelector(${JSON.stringify(what)}).textContent`);
  }

  async #type(key: string) {
    await this.#page.key(key);
    await settle(this.#page);
  }

  /** Press one of the four keys, by the letter and what the guide says it does. */
  async key(key: Key, label: string) {
    const says = await this.#says(`[data-way=${ways[key]}] span`);
    if (says !== label) {
      throw new Error(`${key.toUpperCase()} is ${says || "nothing"} here, and not ${label}.`);
    }
    await this.#type(key);
  }

  /** The ring you're at, going by what the page calls it. */
  async #here(): Promise<Where | null> {
    const all = await this.song();
    const { who, name, what } = await this.#page.ask(`({
      who: document.querySelector("#who").checkVisibility(),
      name: document.querySelector("#name").value,
      what: document.querySelector("#kind").textContent,
    })`);
    if (!who) return null;
    const places: readonly Where[] = [CORE, ...all.things.map(({ id }) => id)];
    return one(places.filter((id) => (find(all, id) ?? all).name === name && kind(all, id) === what), name);
  }

  /** Where a ring or a bead is from here, worked out the way the page does. */
  async #find(id: Where): Promise<Point> {
    const layout = new Layout({ matches: true }), all = await this.song();
    layout.resize(await stage(this.#page));
    layout.go(await this.#here());
    while (!layout.advance(all, null, 0.05));
    const ring = layout.beads.find(({ bead, light }) => bead.effect === id && light === 1) ?? layout.ring(id);
    if (!ring) throw new Error(`${find(all, id)?.name ?? "Core"} isn't in sight.`);
    return ring;
  }

  /** Press a ring to go to it, by its name. Say what kind it is if something else has the same name. */
  async go(name: string, kind?: Thing["kind"]) {
    const all = await this.song();
    const called = all.things.filter((each) => each.name === name && (!kind || each.kind === kind));
    const id = name === "Core" ? CORE : one(called, name).id, { x, y } = await this.#find(id);
    await this.#page.press(x, y);
    await settle(this.#page);
    if (await this.#here() !== id) throw new Error(`Pressing ${name} went somewhere else.`);
  }

  /** Open what a key has to choose from, and go along it to the one with this name. */
  async look(key: Key, label: string, name: string) {
    await this.key(key, label);
    await this.#type(key);
    const [back, on] = key === "w" || key === "s" ? ["a", "d"] as const : ["w", "s"] as const;
    const seen = new Set<string>();
    for (let way: string = back, now = ""; !(now = await this.#says("#reach")).startsWith(`${name}. `);) {
      if (seen.has(way + now)) way = on;
      if (seen.has(way + now)) throw new Error(`There's no ${name} to choose. It stopped at: ${now}`);
      seen.add(way + now);
      await this.#type(way);
    }
  }

  /** Keep what you're trying, with the key the page says. */
  async keep() {
    const says = await this.#says("#reach"), key = / or ([WASD]) to keep it\.$/.exec(says)?.[1];
    if (!key) throw new Error(`There's nothing to keep here. It says: ${says}`);
    await this.#type(key.toLowerCase());
  }

  async choose(key: Key, label: string, name: string) {
    await this.look(key, label, name);
    await this.keep();
  }

  /** So far round the ring you're at, clockwise from the top, and so far out from its middle. */
  async #at([round, out]: Place) {
    const { x, y } = await this.#page.middle("#room"), turn = round * 2 * Math.PI;
    return [x + out * Math.sin(turn), y - out * Math.cos(turn)] as const;
  }

  async #kept(): Promise<string> {
    return JSON.stringify(await this.song());
  }

  /** Press something in the ring you're at, to choose it. */
  async inside(...place: Place) {
    const before = await this.#kept();
    await this.#page.press(...await this.#at(place));
    await settle(this.#page);
    if (await this.#kept() !== before) throw new Error(`Pressing at ${place} changed the song.`);
  }

  /** Draw in the ring you're at, going round it from one place to the next. One place is a note. */
  async draw(first: Place, ...rest: readonly Place[]) {
    const before = await this.#kept();
    await this.#page.mouse("mousePressed", ...await this.#at(first));
    for (const place of rest) await this.#page.mouse("mouseMoved", ...await this.#at(place));
    await this.#page.mouse("mouseReleased", ...await this.#at(rest.at(-1) ?? first));
    await settle(this.#page);
    if (await this.#kept() === before) {
      throw new Error(`Drawing from ${first} changed nothing.`);
    }
  }

  /** Step back to the whole sky. */
  async out() {
    await this.#type("Escape");
    if (await this.#here() !== null) throw new Error("Escape didn't go back to the whole sky.");
  }

  /** Save this much of the window round the ring you're at, or all of something on the page. */
  async picture(name: string, what: { readonly width: number; readonly height: number } | string = round) {
    const clip = typeof what === "string"
      ? await this.#page.ask(`(() => {
      const { left, top, right, bottom } = document.querySelector(${
        JSON.stringify(what)
      }).getBoundingClientRect();
      const x = Math.max(0, left - 8), y = Math.max(0, top - 8);
      return { x, y, width: Math.min(innerWidth, right + 8) - x, height: Math.min(innerHeight, bottom + 8) - y };
    })()`)
      : await this.#page.middle("#room").then(({ x, y }) => ({
        x: x - what.width / 2,
        y: y - what.height / 2,
        ...what,
      }));
    if (clip.x < 0 || clip.y < 0) throw new Error(`The picture ${name} goes off the window.`);
    const how = { format: "webp", quality: 90, clip: { ...clip, scale: 1 } };
    const { data } = await this.#page.send("Page.captureScreenshot", how);
    await Deno.writeFile(new URL(`${name}.webp`, pictures), Uint8Array.fromBase64(data));
    taken.add(`${name}.webp`);
    console.log(name);
  }
}
type Place = readonly [round: number, out: number];

/** The only one there is. If there are more, a picture could be of the wrong one. */
function one<T>(all: readonly T[], name: string): T {
  const [only] = all;
  if (only === undefined || all.length > 1) {
    throw new Error(`There are ${all.length} things called ${name} here.`);
  }
  return only;
}

const you = async (follow: (you: Reader, page: Page) => Promise<void>) =>
  await visit(async (page) => {
    await page.calm();
    await page.ask(still);
    await follow(new Reader(page), page);
  }, { ...window, density: 2 });

const small = { width: 420, height: 420 };

// Your first song, from an empty sky.
await you(async (you) => {
  await you.key("w", "Melody");
  for (
    const [round, out] of [[0, 90], [0.19, 120], [0.31, 145], [0.5, 105], [0.69, 130], [0.81, 90]] as const
  ) {
    await you.draw([round, out]);
  }
  await you.picture("first-melody");
  await you.key("w", "Chords for it");
  await you.look("a", "Another chord", "Bm · vi");
  await you.picture("first-chords");
  await you.keep();
  await you.choose("d", "Another chord", "G · IV");
  await you.choose("d", "Another chord", "A · V");
  await you.inside(0, 0);
  await you.key("s", "Into a section");
  await you.choose("a", "Add a part", "Melody over Chords");
  await you.key("w", "Play it again");
  await you.inside(0.4, 135);
  await you.key("a", "Silence it");
  await you.picture("first-twice", "body");
  await you.out();
  await you.picture("first-sky");
});

// Everything else is in First light, so you can open it and look for yourself.
await you(async (you, page) => {
  await you.press("#example");
  await settle(page);
  await you.picture("sky");
  await you.go("Core");
  await you.picture("core");
  await you.go("Dawn");
  await you.picture("section", "body");
  await you.go("Chords");
  await you.go("Melody over Chords");
  await you.go("Melody");
  await you.inside(0, 134);
  await you.picture("melody");
  await you.inside(0, 0);
  await you.go("Glass", "sound");
  await you.picture("sound", small);
  await you.go("Glass body");
  await you.picture("wave", small);
  await you.go("Glass", "sound");
  await you.go("Glass filter");
  await you.picture("filter", small);
  await you.go("Glass strike");
  await you.picture("envelope", small);
  await you.out();
  await you.go("Beat");
  await you.go("Kit", "kit");
  await you.picture("kit", small);
});

// A melody's sound, opening and closing over four bars.
await you(async (you, page) => {
  await you.press("#example");
  await settle(page);
  await you.go("Melody");
  await you.go("Glass", "sound");
  await you.choose("w", "Add to it", "A shape to open it");
  const swell = (round: number) => [round, 80 + 110 * Math.sin(round * Math.PI) ** 2] as const;
  await you.draw(swell(0.01), ...Array.from({ length: 72 }, (_, i) => swell(0.01 + (i + 1) / 74)));
  await you.picture("shape");
});

// A bass through a drive, and the strip a melody is mixed on.
await you(async (you, page) => {
  await you.press("#example");
  await settle(page);
  await you.go("Dawn");
  await you.go("Bass over Chords");
  await you.look("d", "Put it through", "Crunch");
  await you.picture("choices");
  await you.keep();
  await you.picture("bead");
  await you.go("Crunch");
  await you.picture("drive");
  await you.out();
  await you.go("Glass", "strip");
  await you.picture("strip");
  await you.out();
  await you.press("#menu");
  await you.picture("menu", "#files");
});

// What a shared link shows: part of a song, and what Aster is.
await visit(async (page) => {
  await page.calm();
  await page.ask(still);
  const you = new Reader(page);
  await you.press("#example");
  await settle(page);
  await you.go("Dawn");
  await page.ask(`(() => {
    for (const each of document.body.children) if (!each.matches("#night, #sky")) each.style.visibility = "hidden";
    // The core is off to the left, where the words go.
    Object.assign(document.querySelector("#sky").style, {
      transform: "translate(205px, 8px) scale(1.18)",
      clipPath: "inset(0 0 0 24%)",
    });
    const words = document.body.appendChild(document.createElement("div")), icon = new Image(132, 132);
    icon.src = document.querySelector("#menu img").src;
    const name = document.createElement("h1"), line = document.createElement("p");
    name.textContent = "Aster";
    line.textContent = "A galaxy with a railway running through it";
    words.append(icon, name, line);
    Object.assign(words.style, { position: "fixed", left: "72px", top: "112px", width: "370px" });
    Object.assign(name.style, { font: "500 96px/1 var(--display)", margin: "22px 0 18px" });
    Object.assign(line.style, { fontSize: "31px", margin: "0", color: "#c9d1ea" });
    return icon.decode();
  })()`);
  const { data } = await page.send("Page.captureScreenshot", { format: "jpeg", quality: 90 });
  await Deno.writeFile(new URL("../web/share.jpg", import.meta.url), Uint8Array.fromBase64(data));
  console.log("share");
}, { width: 1200, height: 630, density: 1 });

// The icon as a phone's home screen wants it, which can't be a drawing.
await visit(async (page) => {
  const data = await page.ask(`(async () => {
    const icon = new Image(), canvas = Object.assign(document.createElement("canvas"), { width: 512, height: 512 });
    icon.src = document.querySelector("link[rel=icon]").href;
    await icon.decode();
    canvas.getContext("2d").drawImage(icon, 0, 0, 512, 512);
    return canvas.toDataURL("image/png").split(",")[1];
  })()`);
  await Deno.writeFile(new URL("../web/home.png", import.meta.url), Uint8Array.fromBase64(data));
  console.log("home");
});

for await (const { name } of Deno.readDir(pictures)) {
  if (name.endsWith(".webp") && !taken.has(name)) throw new Error(`Nothing here takes ${name} any more.`);
}
