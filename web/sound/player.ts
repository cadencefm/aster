// The page's side of the sound. It holds what should be playing, so the audio
// can start late, stall or reconnect without losing the song.
import { isVoicing, type Song, type Thing } from "../song/model.ts";
import { type Plan, plan, type Playing, replayed } from "../song/play.ts";
import { type Command, type Kits, kits, type Touch } from "./engine.ts";
import type { Message, Report } from "./worklet.ts";

export class Player {
  playing = false;
  what: Playing = "song";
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
  #position = 0;
  #time = 0;
  #take = 0;

  constructor(onChange: () => void, onError: (message: string) => void) {
    this.#onChange = onChange;
    this.#onError = onError;
  }

  /** Follow the song as it's edited. Nothing already sounding is cut. */
  load(song: Song): void {
    this.#song = song;
    const sounds = song.things.filter(isVoicing);
    const changed = sounds.length !== this.#sounds.length ||
      sounds.some((each, i) => each !== this.#sounds[i]);
    if (changed) {
      this.#sounds = sounds;
      this.#kits = kits({ things: sounds });
    }
    const now = this.position;
    this.#plan = plan(song, this.what);
    this.#position = this.#plan.steps ? now % this.#plan.steps : 0;
    this.#time = this.#context?.currentTime ?? 0;
    this.#send({ plan: this.#plan, ...(changed ? { kits: this.#kits } : {}) });
  }

  get steps(): number {
    return this.#plan?.steps ?? 0;
  }

  get position(): number {
    if (!this.playing || !this.#context || !this.#node || !this.#plan?.steps) return this.#position;
    const ran = Math.max(0, this.#context.currentTime - this.#time) * this.#plan.tempo * 4 / 60;
    const at = this.#position + ran;
    return this.loop ? at % this.#plan.steps : Math.min(at, this.#plan.steps);
  }

  play(what: Playing, from: number): void {
    this.what = what;
    this.playing = true;
    if (this.#song) this.#plan = plan(this.#song, what);
    this.#position = from;
    this.#time = this.#context?.currentTime ?? 0;
    this.#take++;
    this.#send({ plan: this.#plan!, loop: this.loop, play: from });
    this.#wake();
    this.#onChange();
  }

  pause(): void {
    this.#position = this.position;
    this.playing = false;
    this.#take++;
    this.#send({ pause: true });
    this.#onChange();
  }

  seek(step: number): void {
    if (this.playing) this.play(this.what, step);
    else {
      this.#position = step;
      this.#onChange();
    }
  }

  /** Point the player at something else while it's stopped. */
  aim(what: Playing): void {
    if (this.playing || this.what === what) return;
    this.what = what;
    this.#position = 0;
    if (this.#song) this.load(this.#song);
  }

  /**
   * Change the song to try something in place of what was there, which stops at once.
   * While music plays, that's only the notes the change takes away.
   */
  swap(change: () => void): void {
    const before = this.#plan;
    change();
    this.#send({ cut: !this.playing ? "all" : before && this.#plan ? replayed(before, this.#plan) : [] });
  }

  setLoop(loop: boolean): void {
    this.loop = loop;
    this.#send({ loop });
    this.#onChange();
  }

  touch(touch: Touch): void {
    this.#send({ touch });
    this.#wake(touch);
  }

  #send(command: Command): void {
    this.#node?.port.postMessage({ take: this.#take, command } satisfies Message);
  }

  /** Browsers only allow sound after a press, so this runs inside one. */
  #wake(touch?: Touch): void {
    this.#context ??= new AudioContext({ latencyHint: "interactive" });
    const context = this.#context;
    if (context.state !== "running") context.resume().catch(() => {});
    if (this.#node || this.#starting) return;
    this.#starting = this.#connect(context).then(() => {
      this.#time = context.currentTime;
      this.#send({
        kits: this.#kits,
        loop: this.loop,
        ...(this.#plan ? { plan: this.#plan } : {}),
        ...(this.playing ? { play: this.#position } : {}),
        ...(touch ? { touch } : {}),
      });
    }).catch((error) => {
      this.playing = false;
      this.#onError(`Sound couldn't start. ${error instanceof Error ? error.message : error}`);
      this.#onChange();
    }).finally(() => this.#starting = null);
  }

  async #connect(context: AudioContext): Promise<void> {
    await context.audioWorklet.addModule(new URL("./worklet.ts", import.meta.url).href);
    const node = new AudioWorkletNode(context, "aster", { numberOfInputs: 0, outputChannelCount: [2] });
    node.port.onmessage = ({ data }: MessageEvent<Report>) => {
      node.port.postMessage("read" satisfies Message);
      this.#hear(data);
    };
    node.onprocessorerror = () => {
      node.disconnect();
      this.#node = null;
      this.playing = false;
      this.#onError("Sound stopped unexpectedly. Press play to start it again.");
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
    if (this.playing) {
      this.#position = report.position;
      this.#time = report.time;
      if (!report.playing) {
        this.playing = false;
        this.#onChange();
      }
    }
  }
}
