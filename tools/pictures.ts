// Takes the pictures in the guide. It does what each page says, in the real Chrome the page tests use, so a
// picture is always of something you can make by following along.
import { pressing, settle, song, visit } from "../browser/aster.ts";
import type { Page } from "../browser/chrome.ts";
import { Layout, type Stage } from "../web/sky/layout.ts";
import type { Point } from "../web/sky/ring.ts";
import { CORE, type Song, type Thing, type Where } from "../web/song/model.ts";

const pictures = new URL("../guide/pictures/", import.meta.url);
/** How big the window is, and how much of it a picture of a ring shows. */
const window = { width: 1100, height: 820 }, round = { width: 940, height: 620 };

/**
 * What would make a picture different each time, held still: the stars, the clock, and sound, which lights up
 * whatever you've just heard.
 */
const still = `(() => {
  Math.random = () => 0.5;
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

/** Everything there is to do with your hands, by what you'd call it. */
class Reader {
  readonly #page: Page;
  readonly press: (what: string) => Promise<void>;
  #near: Where | null = null;

  constructor(page: Page) {
    this.#page = page;
    this.press = pressing(page);
  }

  song(): Promise<Song> {
    return this.#page.ask(song);
  }

  /** Press a key for each of these, and let the view come to rest after each. */
  async keys(...keys: readonly string[]) {
    for (const key of keys) {
      await this.#page.key(key);
      await settle(this.#page);
    }
  }

  /** Where a ring or a bead is from here, worked out the way the page does. */
  async #find(id: Where): Promise<Point> {
    const stage: Stage = await this.#page.ask(`(() => {
      const room = document.querySelector("#room").getBoundingClientRect();
      const { bottom } = document.querySelector("#whole").getBoundingClientRect();
      return { width: innerWidth, height: innerHeight, top: room.top, bottom: innerHeight - room.bottom,
        under: innerHeight - bottom, side: room.left, lined: false };
    })()`);
    const layout = new Layout({ matches: true }), all = await this.song();
    layout.resize(stage);
    layout.go(this.#near);
    while (!layout.advance(all, null, 0.05));
    const ring = layout.beads.find(({ bead, light }) => bead.effect === id && light === 1) ?? layout.ring(id);
    if (!ring) throw new Error(`${id} isn't in sight.`);
    return ring;
  }

  /** Press a ring to go to it, by its name. An instrument's strip has the same name as the instrument. */
  async go(name: string, kind?: Thing["kind"]) {
    const all = await this.song();
    const thing = all.things.find((each) => each.name === name && (!kind || each.kind === kind));
    const id = name === "Core" ? CORE : thing?.id;
    if (!id) throw new Error(`There's no ${name} in ${all.name}.`);
    const { x, y } = await this.#find(id);
    await this.#page.press(x, y);
    await settle(this.#page);
    const at = await this.#page.ask("document.querySelector('#name').value");
    if (at !== (thing?.name ?? all.name)) throw new Error(`Pressing ${name} went to ${at}.`);
    this.#near = id;
  }

  /** Open the choices a key has, and go along them to the one with this name. Press the key again to keep it. */
  async choose(key: "w" | "a" | "s" | "d", name: string) {
    await this.keys(key, key);
    const trying = (): Promise<string> => this.#page.ask("document.querySelector('#reach').textContent");
    const [back, on] = key === "w" || key === "s" ? ["a", "d"] as const : ["w", "s"] as const;
    const seen = new Set<string>();
    for (let way: string = back, now = await trying(); !now.startsWith(`${name}. `); now = await trying()) {
      if (seen.has(way + now)) way = on;
      if (seen.has(way + now)) throw new Error(`There's no ${name} to choose. It stopped at: ${now}`);
      seen.add(way + now);
      await this.keys(way);
    }
  }

  /** Press in the ring you're at. It's so far round clockwise from the top, and so far out from the middle. */
  async inside(round: number, out: number) {
    const { x, y } = await this.#page.middle("#sky"), turn = round * 2 * Math.PI;
    await this.#page.press(x + out * Math.sin(turn), y - out * Math.cos(turn));
    await settle(this.#page);
  }

  /** Draw in the ring you're at, going round it from one place to the next. */
  async draw(...places: readonly (readonly [round: number, out: number])[]) {
    const { x, y } = await this.#page.middle("#sky");
    const [first, ...rest] = places.map(([round, out]) => {
      const turn = round * 2 * Math.PI;
      return [x + out * Math.sin(turn), y - out * Math.cos(turn)] as const;
    });
    await this.#page.mouse("mousePressed", ...first!);
    for (const place of rest) await this.#page.mouse("mouseMoved", ...place);
    await this.#page.mouse("mouseReleased", ...(rest.at(-1) ?? first!));
    await settle(this.#page);
  }

  /** Step back to the whole sky. */
  async out() {
    await this.keys("Escape");
    this.#near = null;
  }

  /** Save this much of what's round the middle of something, which is the sky unless you say. */
  async picture(name: string, { width, height } = round, what = "#room") {
    const { x, y } = await this.#page.middle(what);
    if (x < width / 2 || y < height / 2) throw new Error(`The picture ${name} goes off the window.`);
    const clip = { x: x - width / 2, y: y - height / 2, width, height, scale: 2 };
    const { data } = await this.#page.send("Page.captureScreenshot", { format: "webp", quality: 90, clip });
    await Deno.writeFile(new URL(`${name}.webp`, pictures), Uint8Array.fromBase64(data));
    console.log(name);
  }
}

const you = async (follow: (you: Reader, page: Page) => Promise<void>) =>
  await visit(async (page) => {
    await page.calm();
    await page.ask(still);
    await follow(new Reader(page), page);
  }, window);

const small = { width: 440, height: 440 };

// Your first song, from an empty sky.
await you(async (you) => {
  await you.keys("w");
  for (const [round, out] of [[0, 90], [0.19, 120], [0.31, 145], [0.5, 105], [0.69, 130], [0.81, 90]]) {
    await you.inside(round!, out!);
  }
  await you.picture("first-melody");
  await you.keys("w");
  await you.choose("a", "Bm · vi");
  await you.picture("first-chords");
  await you.keys("a");
  await you.choose("d", "G · IV");
  await you.keys("d");
  await you.choose("d", "A · V");
  await you.keys("d");
  await you.inside(0, 0);
  await you.keys("s");
  await you.choose("a", "Melody over Chords");
  await you.keys("a", "w");
  await you.inside(0.4, 135);
  await you.keys("a");
  await you.picture("first-twice", window, "body");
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
  await you.picture("section", window, "body");
  await you.go("Chords");
  await you.go("Melody over Chords");
  await you.go("Melody");
  await you.picture("melody");
  await you.go("Glass");
  await you.picture("sound", small);
  await you.go("Glass body");
  await you.picture("wave", small);
  await you.go("Glass");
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
  await you.choose("w", "A shape to open it");
  await you.keys("w");
  await you.draw(...Array.from({ length: 73 }, (_, i) => {
    const round = 0.01 + i / 74;
    return [round, 110 + 70 * Math.sin(round * Math.PI) ** 2] as const;
  }));
  await you.picture("shape");
});

// A bass through a drive, and the strip a melody is mixed on.
await you(async (you, page) => {
  await you.press("#example");
  await settle(page);
  await you.go("Dawn");
  await you.go("Bass over Chords");
  await you.choose("d", "Crunch");
  await you.picture("choices");
  await you.keys("d");
  await you.picture("bead");
  await you.go("Crunch");
  await you.picture("drive");
  await you.out();
  await you.go("Glass", "strip");
  await you.picture("strip");
  await you.out();
  await you.press("#menu");
  await you.picture("menu", { width: 260, height: 370 }, "#files");
});
