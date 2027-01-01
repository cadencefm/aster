// Keyboards you've plugged in. Each has one or more ports, and what comes in on those you've turned on is played.
import type { Piano } from "../desk/piano.ts";
import type { Shelf } from "../desk/shelf.ts";

/** What someone did on a keyboard, from what it says. */
export type Did =
  | { readonly did: "press"; readonly channel: number; readonly key: number; readonly force: number }
  | { readonly did: "release"; readonly channel: number; readonly key: number }
  | { readonly did: "pedal"; readonly channel: number; readonly down: boolean }
  /** Every key has come up. Some keyboards say so whenever the last one does, even with the pedal down. */
  | { readonly did: "lift"; readonly channel: number }
  /** Nothing on this channel should sound any more, whatever is holding it. */
  | { readonly did: "stop"; readonly channel: number };

const PEDAL = 64, SOUND_OFF = 120, NOTES_OFF = 123;

/** Read one message. Many are about things keys don't do, like a clock, and those are nothing to us. */
export function heard([status = 0, one = 0, two = 0]: ArrayLike<number> & Iterable<number>): Did | null {
  const channel = status & 15;
  switch (status >> 4) {
    case 8:
      return { did: "release", channel, key: one };
    case 9:
      // Pressing a key with no force at all is how many keyboards say it came up.
      return two
        ? { did: "press", channel, key: one, force: two / 127 }
        : { did: "release", channel, key: one };
    case 11:
      if (one === PEDAL) return { did: "pedal", channel, down: two >= 64 };
      if (one === NOTES_OFF) return { did: "lift", channel };
      return one === SOUND_OFF ? { did: "stop", channel } : null;
    default:
      return null;
  }
}

/** What a keyboard calls its ports for other things: a mixer in another program, or what's plugged in behind it. */
const aside = /\b(MCU|HUI|Mackie|DAW|ALV|DIN|THRU)\b/i;
/** What Windows calls all but the first port of a keyboard, round that keyboard's name. */
const another = /^MIDIIN\d+ \((.*)\)$/;
const maker = ({ name }: Port) => name.replace(another, "$1").split(" ")[0]!.toLowerCase();

export interface Port {
  readonly id: string;
  readonly name: string;
  readonly on: boolean;
}

/** Which ports to listen to until you say. If one of a keyboard's is clearly for its keys, its others aren't. */
export function listened(
  ports: readonly Omit<Port, "on">[],
  chosen: Readonly<Record<string, boolean>>,
): Port[] {
  const all = ports.map((each) => ({ ...each, on: !aside.test(each.name) && !another.test(each.name) }));
  return all.map((each) => {
    const alone = !all.some((other) => other.on && maker(other) === maker(each));
    return { ...each, on: chosen[each.name] ?? (each.on || alone) };
  });
}

/** Whether we can hear keyboards. It's `missing` in a browser that can't, and `off` until you've let us. */
export type State = "missing" | "off" | "asking" | "on";

export class Midi {
  readonly #piano: Piano;
  readonly #shelf: Shelf;
  readonly #changed: () => void;
  #access: MIDIAccess | null = null;
  /** The ports that are being listened to. */
  #heard: ReadonlySet<string> = new Set();
  #state: State = "requestMIDIAccess" in navigator ? "off" : "missing";

  constructor(piano: Piano, shelf: Shelf, changed: () => void) {
    this.#piano = piano;
    this.#shelf = shelf;
    this.#changed = changed;
    if (this.#state === "off") this.#again();
  }

  get state(): State {
    return this.#state;
  }

  /** What's plugged in. */
  get ports(): readonly Port[] {
    const inputs = [...this.#access?.inputs.values() ?? []].filter(({ state }) => state === "connected");
    return listened(inputs.map(({ id, name }) => ({ id, name: name || "A keyboard" })), this.#shelf.ports);
  }

  /** Ask the browser, and say whether it lets us. It may ask you, and then you've pressed something so you know why. */
  async connect(): Promise<boolean> {
    this.#be("asking");
    try {
      this.#access = await navigator.requestMIDIAccess();
      this.#access.onstatechange = () => this.#listen();
      this.#state = "on";
      this.#listen();
      return true;
    } catch {
      this.#be("off");
      return false;
    }
  }

  /** Turn a port on or off, now and whenever it's plugged in. */
  turn({ name, on }: Port): void {
    this.#shelf.ports = { ...this.#shelf.ports, [name]: !on };
    this.#listen();
  }

  /** If you've let us before, there's nothing to ask. */
  async #again(): Promise<void> {
    try {
      if ((await navigator.permissions.query({ name: "midi" })).state === "granted") await this.connect();
    } catch {
      // Not every browser can say. Then we ask when you do.
    }
  }

  /** Listen to the ports that are on. One that isn't any more can't say that its keys came up, so they do now. */
  #listen(): void {
    const on = new Set(this.ports.filter((each) => each.on).map(({ id }) => id));
    for (const port of this.#heard) {
      if (!on.has(port)) this.#piano.letGo((from) => from.startsWith(`${port}/`));
    }
    this.#heard = on;
    for (const input of this.#access!.inputs.values()) {
      input.onmidimessage = on.has(input.id) ? ({ data }) => data && this.#hear(input.id, data) : null;
    }
    this.#changed();
  }

  #hear(port: string, data: Uint8Array): void {
    const what = heard(data);
    if (!what) return;
    const from = `${port}/${what.channel}`;
    switch (what.did) {
      case "press":
        // Every tab hears the same keyboard. The one you can see plays it.
        if (!document.hidden) this.#piano.press(from, what.key, what.force);
        break;
      case "release":
        this.#piano.release(from, what.key);
        break;
      case "pedal":
        this.#piano.pedal(from, what.down);
        break;
      case "lift":
        this.#piano.lift(from);
        break;
      case "stop":
        this.#piano.letGo((each) => each === from);
        break;
      default:
        what satisfies never;
    }
  }

  #be(state: State): void {
    this.#state = state;
    this.#changed();
  }
}
