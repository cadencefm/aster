// The browser's way out for sound, with the engine running in it. Browsers stop it for a call, close it, or
// won't open it until there's a press, and the engine takes a moment to come. This is what knows.
import { whyOf } from "../why.ts";
import type { Command, Message, Report } from "./messages.ts";

/** How long a browser gets to start the sound before we say it hasn't. Most take a few hundredths of a second. */
const MOMENT = 1000;

/** What it tells whoever is using it. */
interface Listener {
  /** A new engine has come, and knows nothing. This is what to tell it. */
  readonly arrived: () => readonly Command[];
  readonly reported: (report: Report) => void;
  /** Its state has changed. */
  readonly changed: () => void;
  /** The engine has gone, and everything it was playing with it. */
  readonly gone: () => void;
  /** You asked for sound, and the browser said no. */
  readonly refused: () => void;
  /** You asked a while ago, and the engine still hasn't come. */
  readonly late: () => void;
  /** It can't go on. Ask again, and it starts afresh. */
  readonly failed: (why: string) => void;
}

/** An engine only works with the context it was made in, so they come and go together. */
interface Way {
  readonly context: AudioContext;
  /** Nothing until the browser has fetched it. */
  node: AudioWorkletNode | null;
  /** What to add to the context's clock to get ours. */
  ahead: number;
}

export class Output {
  readonly #listener: Listener;
  #way: Way | null = null;
  #stilled = false;
  /** Until the browser has had its moment, since you last asked. */
  #waiting: ReturnType<typeof setTimeout> | undefined;
  #sent = 0;
  /** What the clock had got to when the last engine went. */
  #ran = 0;

  constructor(listener: Listener) {
    this.#listener = listener;
  }

  /** `stilled` is when the browser has stopped it, or has had long enough to start it. */
  get state(): "starting" | "running" | "stilled" {
    if (this.ready && this.#way!.context.state === "running") return "running";
    return this.#stilled ? "stilled" : "starting";
  }

  /** Whether the engine has come. */
  get ready(): boolean {
    return !!this.#way?.node;
  }

  /** How long there has been an engine running, in seconds. One clock for all of them, one after another. */
  get now(): number {
    return this.ready ? this.#way!.context.currentTime + this.#way!.ahead : this.#ran;
  }

  /** The last message sent. */
  get sent(): number {
    return this.#sent;
  }

  /** Get some sound out, because someone pressed something to hear it. */
  ask(): void {
    const way = this.#open(), { context } = way;
    this.#stilled = false;
    clearTimeout(this.#waiting);
    this.#waiting = setTimeout(() => this.#waited(way), MOMENT);
    if (context.state !== "running") {
      context.resume().catch(() => {
        if (this.#way === way && context.state !== "running") this.#listener.refused();
      });
    }
    this.#listener.changed();
  }

  /** The same, if it will. If it won't, nothing changes. */
  wake(): void {
    const { context } = this.#open();
    if (context.state !== "running") context.resume().catch(() => {});
  }

  /** Tell the engine to do these together. Says which message that was. If there's no engine yet, nobody hears. */
  send(...commands: readonly Command[]): number {
    this.#way?.node?.port.postMessage({ number: ++this.#sent, commands } satisfies Message);
    return this.#sent;
  }

  #waited(way: Way): void {
    if (this.#way !== way || this.state === "running") return;
    if (way.context.state === "running") return this.#listener.late();
    this.#stilled = true;
    this.#listener.changed();
  }

  /** Browsers only allow sound after a press, so this runs inside one. One that has closed can't start again. */
  #open(): Way {
    if (this.#way && this.#way.context.state !== "closed") return this.#way;
    this.#ran = this.now;
    const context = new AudioContext({ latencyHint: "interactive" });
    const way: Way = this.#way = { context, node: null, ahead: 0 };
    context.onstatechange = () => {
      if (this.#way !== way) return;
      this.#stilled = context.state !== "running";
      if (context.state === "closed") this.#listener.gone();
      this.#listener.changed();
    };
    this.#fetch(way).catch((error) => this.#fail(way, `Sound couldn't start. ${whyOf(error)}`));
    return way;
  }

  async #fetch(way: Way): Promise<void> {
    const { context } = way;
    await context.audioWorklet.addModule(new URL("./worklet.ts", import.meta.url).href);
    if (this.#way !== way) return;
    const node = new AudioWorkletNode(context, "aster", { numberOfInputs: 0, outputChannelCount: [2] });
    node.port.onmessage = ({ data }: MessageEvent<Report>) => {
      node.port.postMessage("read" satisfies Message);
      if (this.#way === way && context.state !== "closed") {
        this.#listener.reported({ ...data, time: data.time + way.ahead });
      }
    };
    node.onprocessorerror = () =>
      this.#fail(
        way,
        "The sound stopped. Press play to start it again. If it stops again, undo your last change.",
      );
    node.connect(context.destination);
    way.ahead = this.#ran - context.currentTime;
    way.node = node;
    this.send(...this.#listener.arrived());
    this.#listener.changed();
  }

  /** There's no mending an engine that has failed, so the next one starts from nothing. */
  #fail(way: Way, why: string): void {
    if (this.#way !== way) return;
    this.#ran = this.now;
    this.#way = null;
    this.#listener.gone();
    this.#listener.failed(why);
    if (way.context.state !== "closed") way.context.close().catch(() => {});
  }
}
