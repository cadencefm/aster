// The page's side of the sound. It holds what should be playing, so the audio
// can start late, stall or reconnect without losing the song.
import { emptySong } from "../song/edit.ts";
import { isVoicing, type Song, type Thing } from "../song/model.ts";
import { type Kits, kits } from "../song/patch.ts";
import { byItself, has, liftsAt, plan, type Playing, within } from "../song/play.ts";
import type { Command, Ending, Message, Report, Touch } from "./messages.ts";

/** How long a browser gets to start the sound before we say it hasn't. Most take a few hundredths of a second. */
const MOMENT = 1000;

/**
 * What became of pressing play. It's `starting` until there's something to hear. It's `stilled` when the browser
 * has stopped it, for a call or because the computer slept, or won't start it. The place waits until it goes on.
 */
export type State = "stopped" | "starting" | "playing" | "stilled";

/** Where the sound comes out. An engine only works with the context it was made in, so they come and go together. */
interface Output {
  readonly context: AudioContext;
  /** Nothing until the browser has fetched it. */
  node: AudioWorkletNode | null;
}

export class Player {
  /** Peaks since the page last looked. `over` stays lit until you press it. */
  left = 0;
  right = 0;
  over = false;
  /** How loud each strip has been since the page last took it, left and right. */
  readonly loud = new Map<string, { left: number; right: number }>();
  /** The same for what each compressor goes by, and how far down it has held things, in dB. */
  readonly pressed = new Map<string, { loud: number; held: number }>();
  readonly #onChange: () => void;
  readonly #onError: (message: string) => void;
  #output: Output | null = null;
  #song = emptySong();
  #what: Playing = "song";
  #plan = plan(this.#song, this.#what);
  #kits: Kits = {};
  /** The sounds, kits and what they're made from, as the engine last heard of them. */
  #sounds: readonly Thing[] = [];
  #state: State = "stopped";
  /** Until the browser has had its moment. */
  #waiting: ReturnType<typeof setTimeout> | undefined;
  #loop = true;
  /** What you last played by hand, if the engine hasn't arrived to play it. */
  #touched: Touch | null = null;
  /** Where the song waits while you hear something by itself. */
  #place = 0;
  /**
   * What was playing before that, with the last at the end, and where each had got to. The song keeps its own
   * place. There's only something to go back to until you stop.
   */
  #before: readonly { readonly what: Playing; readonly at: number | null }[] = [];
  /** Where it was at a time, by the browser's clock for sound. */
  #position = 0;
  #time = 0;
  /** The last message to the engine, and the one that last started it. */
  #sent = 0;
  #started = 0;

  constructor(onChange: () => void, onError: (message: string) => void) {
    this.#onChange = onChange;
    this.#onError = onError;
  }

  /** Follow the song as it's edited. What's already sounding rings out, unless you're only trying something. */
  load(song: Song, ending: Ending = "ring"): void {
    // If what you're hearing by itself is taken away, the song waits where it was.
    if (!has(song, this.#what)) this.home();
    this.#before = this.#before.filter(({ what }) => has(song, what));
    this.#song = song;
    const sounds = song.things.filter(isVoicing);
    const changed = sounds.length !== this.#sounds.length ||
      sounds.some((each, i) => each !== this.#sounds[i]);
    if (changed) {
      this.#sounds = sounds;
      this.#kits = kits({ things: sounds });
    }
    this.#follow(this.position, ending, changed ? [{ do: "tune", kits: this.#kits }] : []);
  }

  get state(): State {
    return this.#state;
  }

  /** Whether you can hear it, or are about to. */
  get going(): boolean {
    return this.#state === "playing" || this.#state === "starting";
  }

  get what(): Playing {
    return this.#what;
  }

  /** Whether that's the song, either all of it or one strip of it. */
  get whole(): boolean {
    return byItself(this.#song, this.#what).song;
  }

  /** Where the song is, whatever you're hearing. */
  get place(): number {
    return this.whole ? this.position : this.#place;
  }

  /** Whether `back` has something to go back to. */
  get aside(): boolean {
    return this.#before.length > 0;
  }

  get loop(): boolean {
    return this.#loop;
  }
  set loop(loop: boolean) {
    this.#loop = loop;
    this.#send({ do: "loop", loop });
    this.#onChange();
  }

  get steps(): number {
    return this.#plan.steps;
  }

  /** Where what you're hearing has got to. */
  get position(): number {
    const { steps, tempo } = this.#plan;
    if (this.#state === "stopped" || !this.#output?.node || !steps) return this.#position;
    const ran = Math.max(0, this.#output.context.currentTime - this.#time) * tempo * 4 / 60;
    const at = this.#position + ran;
    return this.#loop ? at % steps : Math.min(at, steps);
  }

  /** How far shapes have moved things there, by the names of what they move. */
  get lifts(): ReadonlyMap<string, number> {
    return liftsAt(this.#plan.rides, this.position);
  }

  /** Play the song. To hear anything else, use `alone`, which remembers the way back. */
  play(from = this.place): void {
    this.#before = [];
    this.#start("song", from);
  }

  /** Hear one thing by itself, and remember what was playing if this is part of it. */
  alone(what: Playing, from: number): void {
    const at = this.#what === "song" ? null : this.position;
    const last = this.#state === "stopped" ? [] : [{ what: this.#what, at }];
    this.#before = [...this.#before, ...last].filter((each) => within(this.#song, what, each.what));
    this.#start(what, from);
  }

  /** Go back to what was playing before that, from where it was. If nothing was, stop. */
  back(): void {
    const last = this.#before.at(-1);
    if (!last) return this.home();
    this.#before = this.#before.slice(0, -1);
    this.#start(last.what, last.at ?? this.place);
  }

  /** Stop, with the song where it was. */
  home(): void {
    const at = this.place;
    if (this.#state !== "stopped") this.pause();
    if (this.#what === "song") return;
    this.#what = "song";
    this.#follow(at, "ring");
  }

  /** Stop, and be at the start of whatever song comes next. */
  leave(): void {
    this.home();
    this.#move(0);
    this.#onChange();
  }

  pause(): void {
    const at = this.position;
    this.#stopped();
    this.#send({ do: "pause" });
    this.#move(at);
    this.#onChange();
  }

  /** Go somewhere in the song. While something else is playing by itself, the song waits where it is. */
  seek(step: number): void {
    if (this.#state !== "stopped") {
      if (this.whole) this.#start(this.#what, step);
      return;
    }
    this.home();
    this.#move(step);
    this.#onChange();
  }

  /** If the browser stopped it, go on from there because you pressed play. Says whether it had. */
  goOn(): boolean {
    if (this.#state !== "stilled") return false;
    this.#ask();
    return true;
  }

  /** The same, if it will. That can take a press, so try again whenever there is one. */
  carryOn(): void {
    if (this.#state === "stilled") this.#open().context.resume().catch(() => {});
  }

  touch(touch: Touch): void {
    const { context, node } = this.#open();
    if (node) this.#send({ do: "touch", touch });
    else this.#touched = touch;
    if (context.state !== "running") context.resume().catch(() => {});
  }

  #start(what: Playing, from: number): void {
    this.#place = this.place;
    this.#what = what;
    this.#plan = plan(this.#song, what);
    this.#ask();
    this.#move(this.steps ? from % this.steps : 0);
    this.#send(
      { do: "follow", plan: this.#plan, ending: "ring" },
      { do: "play", from: this.#position },
    );
    this.#started = this.#sent;
  }

  /** Send the engine what you're hearing as it is now. The place stays, or comes round if it's shorter. */
  #follow(at: number, ending: Ending, first: readonly Command[] = []): void {
    this.#plan = plan(this.#song, this.#what);
    this.#send(...first, { do: "follow", plan: this.#plan, ending });
    this.#move(this.steps ? at % this.steps : 0);
  }

  /** Be at a step. While it plays the engine gets there by itself, and otherwise it has to be told. */
  #move(step: number): void {
    this.#position = step;
    this.#time = this.#output?.context.currentTime ?? 0;
    if (this.#state === "stopped") this.#send({ do: "move", to: step });
  }

  /** You pressed something to hear it, so ask the browser for sound. If it won't, that's the end of it. */
  #ask(): void {
    const output = this.#open(), { context, node } = output;
    clearTimeout(this.#waiting);
    this.#state = node && context.state === "running" ? "playing" : "starting";
    if (this.#state === "starting") this.#waiting = setTimeout(() => this.#waited(), MOMENT);
    if (context.state !== "running") {
      context.resume().catch(() => {
        if (this.#output !== output || this.#state === "stopped" || context.state === "running") return;
        this.pause();
        this.#onError("Your browser isn't letting any sound out. Press play to try again.");
      });
    }
    this.#onChange();
  }

  /** It's been a moment, and there's still nothing to hear. */
  #waited(): void {
    if (this.#output?.context.state === "running") this.#onError("The sound is still loading.");
    else {
      this.#state = "stilled";
      this.#onChange();
    }
  }

  #stopped(): void {
    clearTimeout(this.#waiting);
    this.#state = "stopped";
    this.#before = [];
  }

  #send(...commands: readonly Command[]): void {
    this.#sent++;
    this.#output?.node?.port.postMessage({ number: this.#sent, commands } satisfies Message);
  }

  /** Browsers only allow sound after a press, so this runs inside one. One that has closed can't start again. */
  #open(): Output {
    if (this.#output && this.#output.context.state !== "closed") return this.#output;
    this.#position = this.position;
    const context = new AudioContext({ latencyHint: "interactive" });
    const output: Output = this.#output = { context, node: null };
    context.onstatechange = () => {
      if (this.#output !== output) return;
      if (context.state !== "running" && this.#state !== "stopped") this.#state = "stilled";
      this.#arrived(output);
    };
    this.#connect(output).catch((error) =>
      this.#broke(output, `Sound couldn't start. ${error instanceof Error ? error.message : error}`)
    );
    return output;
  }

  async #connect(output: Output): Promise<void> {
    const { context } = output;
    await context.audioWorklet.addModule(new URL("./worklet.ts", import.meta.url).href);
    if (this.#output !== output) return;
    const node = new AudioWorkletNode(context, "aster", { numberOfInputs: 0, outputChannelCount: [2] });
    node.port.onmessage = ({ data }: MessageEvent<Report>) => {
      node.port.postMessage("read" satisfies Message);
      if (this.#output === output) this.#hear(data);
    };
    node.onprocessorerror = () =>
      this.#broke(
        output,
        "The sound stopped. Press play to start it again. If it stops again, undo your last change.",
      );
    node.connect(context.destination);
    // Until now it had only the place, so from here the time counts.
    output.node = node;
    this.#time = context.currentTime;
    const touch = this.#touched, at = this.#position;
    this.#touched = null;
    this.#send(
      { do: "tune", kits: this.#kits },
      { do: "follow", plan: this.#plan, ending: "ring" },
      { do: "loop", loop: this.#loop },
      this.#state === "stopped" ? { do: "move", to: at } : { do: "play", from: at },
      ...(touch ? [{ do: "touch", touch } as const] : []),
    );
    this.#started = this.#sent;
    this.#arrived(output);
  }

  /** The sound takes both the browser and the engine, and either can be last. */
  #arrived({ context, node }: Output): void {
    if (this.#state !== "stopped" && context.state === "running") {
      this.#state = node ? "playing" : "starting";
      if (node) clearTimeout(this.#waiting);
    }
    this.#onChange();
  }

  /** There's no mending an engine that has failed, so the next press gets another. */
  #broke(output: Output, why: string): void {
    if (this.#output !== output) return;
    this.#position = this.position;
    this.#output = this.#touched = null;
    if (output.context.state !== "closed") output.context.close().catch(() => {});
    this.#stopped();
    this.#onError(why);
    this.#onChange();
  }

  #hear(report: Report): void {
    this.left = Math.max(this.left, report.left);
    this.right = Math.max(this.right, report.right);
    if (report.left > 1 || report.right > 1) this.over = true;
    report.strips.forEach((id, i) => {
      const { left, right } = this.loud.get(id) ?? { left: 0, right: 0 };
      this.loud.set(id, {
        left: Math.max(left, report.loud[2 * i]!),
        right: Math.max(right, report.loud[2 * i + 1]!),
      });
    });
    report.compressors.forEach((id, i) => {
      const { loud, held } = this.pressed.get(id) ?? { loud: 0, held: 0 };
      this.pressed.set(id, {
        loud: Math.max(loud, report.pressed[2 * i]!),
        held: Math.max(held, report.pressed[2 * i + 1]!),
      });
    });
    // Where it was before you last pressed play is somewhere it isn't any more.
    if (this.#state === "stopped" || report.heard < this.#started) return;
    this.#position = report.position;
    this.#time = report.time;
    if (report.playing) return;
    this.#stopped();
    this.#onChange();
  }
}
