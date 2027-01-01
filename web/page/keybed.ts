// The keys along the bottom of the page, for playing what you're at without plugging anything in. Drums are pads.
import type { Desk } from "../desk/desk.ts";
import { colour } from "../sky/look.ts";
import { drumOn, DRUMS, type Keys } from "../song/byhand.ts";
import { get, type Song } from "../song/model.ts";
import { noteName, pitch } from "../song/pitch.ts";
import { button, by } from "./elements.ts";
import type { Midi, State } from "./midi.ts";

/** How wide a key is at least, and the most octaves there are. */
const WIDE = 42, MOST = 3;
/** The lowest and highest keys there are on anything. */
const LOWEST = 0, HIGHEST = 127;
const OCTAVE = 12;
/** How hard you play at the back of a key. At the front it's as hard as it goes. */
const SOFTEST = 0.4;

const black = (key: number) => [1, 3, 6, 8, 10].includes(key % OCTAVE);

/** What to say about keyboards you can plug in, when there aren't any to list. */
const says: Record<State, string> = {
  missing: "This browser can’t hear a MIDI keyboard. On a computer, Chrome, Edge and Firefox can.",
  off: "Connect a MIDI keyboard",
  asking: "Your browser is asking if Aster can use MIDI.",
  refused: "Your browser isn’t letting Aster use MIDI. You can change that beside its address.",
  on: "Plug in a MIDI keyboard to play it here.",
};

export class Keybed {
  readonly #desk: Desk;
  readonly #midi: Midi;
  readonly #bed = by("bed");
  /** How many octaves from where it would start. */
  #moved = 0;
  /** The keys there are, as they're written now, and what there is to say about keyboards. */
  #written = "";
  #ports = "";
  /** The key under each finger that's down. */
  readonly #fingers = new Map<number, number | null>();

  constructor(desk: Desk, midi: Midi) {
    this.#desk = desk;
    this.#midi = midi;
    button("lower").onclick = () => this.#move(-1);
    button("higher").onclick = () => this.#move(1);
    this.#bed.addEventListener("pointerdown", (event) => {
      if (event.button) return;
      event.preventDefault();
      this.#touch(event);
    });
    // On a Mac, holding Ctrl opens a menu, and then nothing here would know that the button came up.
    this.#bed.addEventListener("contextmenu", (event) => event.preventDefault());
    addEventListener("pointermove", (event) => {
      if (!this.#fingers.has(event.pointerId)) return;
      if (event.buttons) this.#touch(event);
      else this.#lift(event.pointerId);
    });
    for (const end of ["pointerup", "pointercancel"] as const) {
      addEventListener(end, ({ pointerId }) => this.#lift(pointerId));
    }
    // A finger can come up in another window, where nothing here would know.
    addEventListener("blur", () => {
      for (const finger of this.#fingers.keys()) this.#lift(finger);
    });
  }

  get open(): boolean {
    return !by("piano").hidden;
  }

  toggle(): void {
    by("piano").hidden = this.open;
    document.body.classList.toggle("piano", this.open);
    if (this.open) this.#desk.piano.prepare();
    this.#desk.refresh();
  }

  /** Show the keys for what you're at, and which are down. */
  show(): void {
    button("play-by-hand").ariaPressed = String(this.open);
    if (!this.open) return;
    const { piano, book: { song } } = this.#desk, { plays, keys } = piano;
    const thing = plays === null ? undefined : get(song, plays);
    by("plays").textContent = thing ? thing.name : "Nothing to play yet";
    by("piano").style.setProperty("--hue", thing ? colour(song, thing) : "var(--soft)");
    this.#write(song, keys);
    const down = new Set(
      Array.from(piano.down, (key) => keys?.drums ? DRUMS + (drumOn(keys.drums, key) ?? NaN) : key),
    );
    for (const each of this.#bed.children) {
      each.classList.toggle("down", down.has(Number((each as HTMLElement).dataset["key"])));
    }
    this.#list();
  }

  #move(octaves: number): void {
    this.#moved += octaves;
    this.#desk.refresh();
  }

  /** The keys stay for as long as they're the same, so one you're pressing isn't taken away. */
  #write(song: Song, keys: Keys | undefined): void {
    const all = !keys ? [] : keys.drums ? pads(song, keys.drums) : this.#piano(song, keys.home);
    const now = JSON.stringify(all);
    for (const each of ["lower", "higher"]) by(each).hidden = !keys || keys.drums !== null;
    if (now === this.#written) return;
    this.#written = now;
    this.#bed.replaceChildren(...all.map(({ key, name, like, after }) => {
      const each = Object.assign(document.createElement("span"), { textContent: name, className: like });
      each.dataset["key"] = String(key);
      each.style.setProperty("--after", String(after));
      return each;
    }));
    this.#bed.style.setProperty("--whites", String(all.filter(({ like }) => !like.includes("black")).length));
  }

  #piano(song: Song, home: number): Key[] {
    const fits = Math.floor(this.#bed.clientWidth / WIDE / 7), octaves = Math.max(1, Math.min(MOST, fits));
    // The home note is in the lowest half, because tunes go up from there more than they go down.
    const start = OCTAVE * Math.floor((home - OCTAVE * Math.floor((octaves - 1) / 2)) / OCTAVE);
    const count = OCTAVE * octaves + 1, highest = OCTAVE * Math.floor((HIGHEST + 1 - count) / OCTAVE);
    // You may have moved them somewhere that started lower, or higher.
    const low = Math.max(LOWEST, Math.min(highest, start + OCTAVE * this.#moved));
    this.#moved = (low - start) / OCTAVE;
    button("lower").disabled = low === LOWEST;
    button("higher").disabled = low === highest;
    const names = new Map(
      Array.from({ length: 7 }, (_, degree) => [pitch(song, degree) % OCTAVE, noteName(song, degree)]),
    );
    let whites = 0;
    return Array.from({ length: count }, (_, i) => {
      const key = low + i, name = names.get(key % OCTAVE) ?? "", after = whites;
      if (!black(key)) whites++;
      const like = [
        black(key) ? "black" : "white",
        name ? "" : "outside",
        key % OCTAVE === pitch(song, 0) % OCTAVE ? "home" : "",
      ];
      return { key, name, after, like: like.filter(Boolean).join(" ") };
    });
  }

  #touch({ pointerId, clientX, clientY }: PointerEvent): void {
    const under = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("#bed > [data-key]");
    const key = under ? Number(under.dataset["key"]) : null, before = this.#fingers.get(pointerId);
    if (key === before) return;
    this.#lift(pointerId);
    this.#fingers.set(pointerId, key);
    if (!under || key === null) return;
    const { top, height } = under.getBoundingClientRect();
    const force = SOFTEST + (1 - SOFTEST) * Math.max(0, Math.min(1, (clientY - top) / height));
    this.#desk.piano.press(nameOf(pointerId), key, force);
  }

  #lift(finger: number): void {
    const key = this.#fingers.get(finger);
    this.#fingers.delete(finger);
    if (key !== undefined && key !== null) this.#desk.piano.release(nameOf(finger), key);
  }

  /** What's plugged in, each a button to turn it on or off. Otherwise, how to get there. */
  #list(): void {
    const { state, ports } = this.#midi, now = JSON.stringify([state, ports]);
    if (now === this.#ports) return;
    this.#ports = now;
    const pressed = (textContent: string, onclick: () => void) =>
      Object.assign(document.createElement("button"), { type: "button", textContent, onclick });
    const connect = () => this.#midi.connect();
    by("ports").replaceChildren(
      ...ports.map((port) => {
        const each = pressed(port.name, () => this.#midi.turn(port));
        each.ariaPressed = String(port.on);
        return each;
      }),
      ...ports.length ? [] : state === "off" ? [pressed(says.off, connect)] : [says[state]],
      ...state === "refused" ? [pressed("Ask again", connect)] : [],
    );
  }
}

/** One key or pad: what it's called, what it's like, and how many white keys come before it. */
interface Key {
  readonly key: number;
  readonly name: string;
  readonly like: string;
  readonly after: number;
}

const pads = (song: Song, drums: NonNullable<Keys["drums"]>): Key[] =>
  drums.map((id, i) => ({ key: DRUMS + i, name: get(song, id).name, like: "pad", after: i }));

const nameOf = (finger: number) => `finger ${finger}`;
