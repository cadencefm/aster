// The page's side of the sound. It holds what should be playing, so the audio
// can start late, stall or reconnect without losing the song.
import { isVoicing, type Song, type Thing } from "../song/model.ts";
import { byItself, has, type Plan, plan, type Playing, within } from "../song/play.ts";
import { type Command, type Kits, kits, type Touch } from "./engine.ts";
import type { Message, Report } from "./worklet.ts";

/** How long a browser gets to start the sound before we say it hasn't. Most take a few hundredths of a second. */
const MOMENT = 1000;

export class Player {
  loop = true;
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
  #context: AudioContext | null = null;
  #node: AudioWorkletNode | null = null;
  #starting: Promise<void> | null = null;
  #plan: Plan | null = null;
  #kits: Kits = {};
  /** The sounds, kits and what they're made from, as the engine last heard of them. */
  #sounds: readonly Thing[] = [];
  #song: Song | null = null;
  #playing = false;
  /** When you last asked to hear something, unless the browser has stopped it since. */
  #asked = -Infinity;
  #what: Playing = "song";
  /** Where the song waits while you hear something by itself. */
  #place = 0;
  /** What was playing before that, with the last at the end. There's only something to go back to until you stop. */
  #before: readonly { readonly what: Playing; readonly at: number }[] = [];
  #position = 0;
  #time = 0;
  #take = 0;

  constructor(onChange: () => void, onError: (message: string) => void) {
    this.#onChange = onChange;
    this.#onError = onError;
  }

  /** Follow the song as it's edited. Nothing already sounding is cut. */
  load(song: Song): void {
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
    const now = this.position;
    this.#plan = plan(song, this.#what);
    this.#position = this.#plan.steps ? now % this.#plan.steps : 0;
    this.#time = this.#context?.currentTime ?? 0;
    this.#send({ plan: this.#plan, ...(changed ? { kits: this.#kits } : {}) });
  }

  /** Whether you've pressed play and haven't stopped it since. */
  get playing(): boolean {
    return this.#playing;
  }

  /**
   * Whether the browser has stopped what's playing, or won't start it. It can be a call, or a computer that
   * slept. The place stays where it was until the sound goes on.
   */
  get stilled(): boolean {
    return this.#playing && this.#context?.state !== "running" && performance.now() - this.#asked > MOMENT;
  }

  get what(): Playing {
    return this.#what;
  }

  /** Where the song is, whether you're hearing all of it, one strip of it or something else by itself. */
  get place(): number {
    return !this.#song || byItself(this.#song, this.#what).song ? this.position : this.#place;
  }

  /** Whether `back` has something to go back to. */
  get aside(): boolean {
    return this.#before.length > 0;
  }

  get steps(): number {
    return this.#plan?.steps ?? 0;
  }

  get position(): number {
    if (!this.#playing || !this.#context || !this.#node || !this.#plan?.steps) return this.#position;
    const ran = Math.max(0, this.#context.currentTime - this.#time) * this.#plan.tempo * 4 / 60;
    const at = this.#position + ran;
    return this.loop ? at % this.#plan.steps : Math.min(at, this.#plan.steps);
  }

  /** Play the song. To hear anything else, use `alone`, which remembers the way back. */
  play(from: number): void {
    this.#before = [];
    this.#start("song", from);
  }

  /** Hear one thing by itself, and remember what was playing if this is part of it. */
  alone(what: Playing, from: number): void {
    const song = this.#song!, last = this.#playing ? [{ what: this.#what, at: this.position }] : [];
    this.#before = [...this.#before, ...last].filter((each) => within(song, what, each.what));
    this.#start(what, from);
  }

  /** Go back to what was playing before that, from where it was. If nothing was, stop. */
  back(): void {
    const last = this.#before.at(-1);
    if (!last) return this.home();
    this.#before = this.#before.slice(0, -1);
    this.#start(last.what, last.what === "song" ? this.place : last.at);
  }

  /** Stop, with the song where it was. */
  home(): void {
    if (this.#playing) this.pause();
    if (this.#what === "song") return;
    this.#position = this.place;
    this.#what = "song";
    if (this.#song) this.load(this.#song);
  }

  /** Stop, and be at the start of whatever song comes next. */
  leave(): void {
    if (this.#playing) this.pause();
    this.#what = "song";
    this.#position = 0;
    this.#onChange();
  }

  #start(what: Playing, from: number): void {
    this.#place = this.place;
    this.#what = what;
    this.#playing = true;
    if (this.#song) this.#plan = plan(this.#song, what);
    this.#position = this.steps ? from % this.steps : 0;
    this.#time = this.#context?.currentTime ?? 0;
    this.#take++;
    this.#send({ plan: this.#plan!, loop: this.loop, play: this.#position });
    this.resume();
  }

  pause(): void {
    this.#position = this.position;
    this.#stopped();
    this.#take++;
    this.#send({ pause: true });
    this.#onChange();
  }

  /** Go somewhere in what you're hearing, or in the song when nothing is playing. */
  seek(step: number): void {
    if (this.#playing) return this.#start(this.#what, step);
    this.home();
    this.#position = step;
    this.#onChange();
  }

  /** Go on from where the browser stopped it, because you pressed play. If it won't, that's the end of it. */
  resume(): void {
    const context = this.#wake();
    this.#asked = performance.now();
    if (context.state !== "running") {
      context.resume().catch(() => {
        if (!this.#playing || context.state === "running") return;
        this.pause();
        this.#onError("Your browser isn't letting any sound out. Press play to try again.");
      });
    }
    this.#onChange();
  }

  /** The same, if it will. That can take a press, so ask again whenever there is one. */
  carryOn(): void {
    if (this.stilled) this.#wake().resume().catch(() => {});
  }

  #stopped(): void {
    this.#playing = false;
    this.#before = [];
  }

  /**
   * Change the song to try something in place of what was there, which stops at once.
   * While music plays, that's only the notes the change takes away.
   */
  swap(change: () => void): void {
    change();
    this.#send({ cut: this.#playing ? "gone" : "all" });
  }

  setLoop(loop: boolean): void {
    this.loop = loop;
    this.#send({ loop });
    this.#onChange();
  }

  touch(touch: Touch): void {
    this.#send({ touch });
    const context = this.#wake(touch);
    if (context.state !== "running") context.resume().catch(() => {});
  }

  #send(command: Command): void {
    this.#node?.port.postMessage({ take: this.#take, command } satisfies Message);
  }

  /** Browsers only allow sound after a press, so this runs inside one. One that has closed can't start again. */
  #wake(touch?: Touch): AudioContext {
    if (this.#context?.state === "closed") {
      this.#position = this.position;
      this.#context = this.#node = null;
    }
    const context = this.#context ??= this.#open();
    if (this.#node || this.#starting) return context;
    this.#starting = this.#connect(context).then(() => {
      this.#time = context.currentTime;
      this.#send({
        kits: this.#kits,
        loop: this.loop,
        ...(this.#plan ? { plan: this.#plan } : {}),
        ...(this.#playing ? { play: this.#position } : {}),
        ...(touch ? { touch } : {}),
      });
    }).catch((error) => {
      this.#stopped();
      this.#onError(`Sound couldn't start. ${error instanceof Error ? error.message : error}`);
      this.#onChange();
    }).finally(() => this.#starting = null);
    return context;
  }

  #open(): AudioContext {
    const context = new AudioContext({ latencyHint: "interactive" });
    context.onstatechange = () => {
      if (context.state !== "running") this.#asked = -Infinity;
      this.#onChange();
    };
    return context;
  }

  async #connect(context: AudioContext): Promise<void> {
    await context.audioWorklet.addModule(new URL("./worklet.ts", import.meta.url).href);
    const node = new AudioWorkletNode(context, "aster", { numberOfInputs: 0, outputChannelCount: [2] });
    node.port.onmessage = ({ data }: MessageEvent<Report>) => {
      node.port.postMessage("read" satisfies Message);
      this.#hear(data);
    };
    node.onprocessorerror = () => {
      this.#position = this.position;
      node.disconnect();
      this.#node = null;
      this.#stopped();
      this.#onError(
        "The sound stopped. Press play to start it again. If it stops again, undo your last change.",
      );
      this.#onChange();
    };
    node.connect(context.destination);
    this.#node = node;
  }

  #hear(report: Report): void {
    this.left = Math.max(this.left, report.left);
    this.right = Math.max(this.right, report.right);
    if (report.left > 1 || report.right > 1) this.over = true;
    // A report from before the last command describes music that has moved on.
    if (report.take !== this.#take) return;
    this.#plan?.lanes.forEach(({ id }, i) => {
      const { left, right } = this.loud.get(id) ?? { left: 0, right: 0 };
      this.loud.set(id, {
        left: Math.max(left, report.meters[2 * i] ?? 0),
        right: Math.max(right, report.meters[2 * i + 1] ?? 0),
      });
    });
    const after = 2 * (this.#plan?.lanes.length ?? 0);
    this.#plan?.compressors.forEach((id, i) => {
      const { loud, held } = this.pressed.get(id) ?? { loud: 0, held: 0 };
      this.pressed.set(id, {
        loud: Math.max(loud, report.meters[after + 2 * i] ?? 0),
        held: Math.max(held, report.meters[after + 2 * i + 1] ?? 0),
      });
    });
    if (this.#playing) {
      this.#position = report.position;
      this.#time = report.time;
      if (!report.playing) {
        this.#stopped();
        this.#onChange();
      }
    }
  }
}
