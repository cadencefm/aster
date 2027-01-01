// The page's side of the sound. It holds what should be playing, so the audio
// can start late, stall or reconnect without losing the song.
import { emptySong } from "../song/edit.ts";
import { type Id, isVoicing, type Song, type Thing } from "../song/model.ts";
import { type Kits, kits } from "../song/patch.ts";
import { type Alone, byItself, has, type Playing, within } from "../song/playing.ts";
import { liftsAt, plan } from "../song/plan.ts";
import type { ByHand, Press, Way } from "../song/byhand.ts";
import type { Lifts } from "../song/shape.ts";
import {
  afresh,
  type Command,
  type Ending,
  type Heard,
  type Loud,
  type Pressed,
  type Report,
  type Sounding,
} from "./messages.ts";
import { Output } from "./output.ts";

/**
 * What became of pressing play. It's `starting` until there's something to hear. It's `stilled` when the browser
 * has stopped it, for a call or because the computer slept, or won't start it. The place waits until it goes on.
 */
type State = "stopped" | Output["state"];

const silent: Loud = { left: 0, right: 0 };
const none: { readonly all: readonly Sounding[]; readonly time: number } = { all: [], time: 0 };
const nothing = () => ({ main: silent, strips: new Map<Id, Loud>(), presses: new Map<Id, Pressed>() });

const louder = (a: Loud, b: Loud): Loud => ({
  left: Math.max(a.left, b.left),
  right: Math.max(a.right, b.right),
});

export class Player {
  readonly #onChange: () => void;
  readonly #onError: (message: string) => void;
  readonly #output = new Output({
    arrived: () => this.#all(),
    reported: (report) => this.#hear(report),
    changed: () => {
      if (this.#output.state === "running") this.#playHeld();
      else if (this.#output.state === "stilled") this.#sayUnheard();
      this.#onChange();
    },
    gone: () => this.#notes = none,
    refused: () => {
      this.#sayUnheard();
      if (!this.#wanted) return;
      this.pause();
      this.#onError("Your browser isn't letting any sound out. Press play to try again.");
    },
    late: () => {
      if (this.#wanted) this.#onError("The sound is still loading.");
    },
    failed: (why) => {
      this.#waiting = null;
      this.#held.clear();
      this.#unheard = false;
      this.pause();
      this.#onError(why);
    },
  });
  /** How loud everything has been since the page last took it. */
  #since = nothing();
  /** The notes the engine had sounding at a time, by the output's clock. */
  #notes = none;
  /** The last message the engine had read by then. */
  #read = 0;
  #song = emptySong();
  #what: Playing = "song";
  #plan = plan(this.#song, this.#what);
  #kits: Kits = {};
  /** The sounds, kits and what they're made from, as the engine last heard of them. */
  #sounds: readonly Thing[] = [];
  /** Whether you pressed play, and haven't stopped it since. */
  #wanted = false;
  #loop = true;
  /** What you last played by hand, if the engine hasn't arrived to play it. */
  #waiting: ByHand | null = null;
  /** The keys you've held down since before there was any sound. They play once there is. */
  readonly #held = new Map<string, Press>();
  /** Whether you've pressed a key and heard nothing yet. No page may make a sound until you press something on it. */
  #unheard = false;
  /** Where the song waits while you hear something by itself. */
  #place = 0;
  /**
   * What was playing before that, with the last at the end, and where each had got to. The song keeps its own
   * place. There's only something to go back to until you stop.
   */
  #before: readonly { readonly what: Playing; readonly at: number | null }[] = [];
  /** Where it was at a time, by the output's clock. */
  #position = 0;
  #time = 0;
  /** When it last started from somewhere, by the same clock. */
  #started = 0;
  /** The message that last said what to play or where. Until the engine has read that, it's somewhere else. */
  #told = 0;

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
    return this.#wanted ? this.#output.state : "stopped";
  }

  /** Whether you haven't pressed play since you last stopped it. The browser can keep quiet and it's still playing. */
  get stopped(): boolean {
    return !this.#wanted;
  }

  /** Whether you can hear it, or are about to. */
  get going(): boolean {
    return this.state === "running" || this.state === "starting";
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
    this.#output.send({ do: "loop", loop });
    this.#onChange();
  }

  get steps(): number {
    return this.#plan.steps;
  }

  /** Where what you're hearing has got to. Once it has ended, it's back at the start, where it would play from. */
  get position(): number {
    const { steps, speed } = this.#plan;
    if (!this.#wanted || !steps) return this.#position;
    const at = this.#position + Math.max(0, this.#output.now - this.#time) * speed;
    if (this.#loop) return at % steps;
    return at < steps ? at : 0;
  }

  /** How many steps it has played since it last started from somewhere. */
  get played(): number {
    return this.#wanted ? Math.max(0, this.#output.now - this.#started) * this.#plan.speed : 0;
  }

  /** Every note you can hear right now, by the sound it goes through. */
  get sounding(): ReadonlyMap<Id, readonly Sounding[]> {
    const { all, time } = this.#notes, since = Math.max(0, this.#output.now - time);
    return Map.groupBy(all.map((note) => ({ ...note, age: note.age + since })), ({ sound }) => sound);
  }

  /** Whether any note is sounding, or the engine still has something to hear that could start one. */
  get ringing(): boolean {
    return this.#output.state === "running" &&
      (this.#notes.all.length > 0 || this.#read < this.#output.sent);
  }

  /** How loud everything has been since the last time you took it. */
  take(): Heard {
    const since = this.#since;
    this.#since = nothing();
    return since;
  }

  /** How far shapes have moved things there, by the names of what they move. */
  get lifts(): Lifts {
    return liftsAt(this.#plan, this.position);
  }

  /** Play the song. To hear anything else, use `alone`, which remembers the way back. */
  play(from = this.place): void {
    this.#before = [];
    this.#start("song", from);
  }

  /** Hear one thing by itself, and remember what was playing if this is part of it. */
  alone(what: Alone, from: number): void {
    const at = this.#what === "song" ? null : this.position;
    const last = this.#wanted ? [{ what: this.#what, at }] : [];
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
    if (this.#wanted) this.pause();
    if (this.#what === "song") return;
    this.#what = "song";
    this.#follow(at, "ring");
  }

  /** Stop, and be at the start of whatever song comes next. */
  leave(): void {
    this.home();
    this.#waiting = null;
    this.#sounds = [];
    this.#kits = {};
    this.#go(0, { do: "leave" });
    this.#onChange();
  }

  pause(): void {
    const at = this.position;
    this.#stopped();
    this.#go(at, { do: "pause" });
    this.#onChange();
  }

  /** Go somewhere in the song. While something else is playing by itself, the song waits where it is. */
  seek(step: number): void {
    if (this.#wanted) {
      if (this.whole) this.#start(this.#what, step);
      return;
    }
    this.home();
    this.#go(step);
    this.#onChange();
  }

  /** If the browser stopped it, go on from there because you pressed play. Says whether it had. */
  resume(): boolean {
    if (this.state !== "stilled") return false;
    this.#output.ask();
    return true;
  }

  /** The same, if it will. That can take a press, so try again whenever there is one. */
  tryResume(): void {
    if (this.state === "stilled" || this.#unheard) this.#output.wake();
  }

  /** Have the sound ready for what you'll play by hand. Some browsers only allow it once a finger has come up. */
  prepare(): void {
    this.#output.wake();
  }

  /** Play something by hand. If the engine hasn't come yet, the last thing you pressed plays when it does. */
  byHand(notes: ByHand): void {
    this.#output.wake();
    if (this.#output.ready) this.#output.send({ do: "byHand", notes });
    else this.#waiting = notes;
    this.#onChange();
  }

  /** Hold a key down. It sounds until you release it, whatever else plays or stops. */
  press(key: string, notes: Press): void {
    if (this.#output.state === "running") this.#output.send({ do: "press", key, notes });
    else {
      this.#held.set(key, notes);
      this.#unheard = true;
      this.#output.ask();
    }
    this.#onChange();
  }

  release(key: string): void {
    this.#held.delete(key);
    this.#output.send({ do: "release", key });
  }

  #playHeld(): void {
    this.#unheard = false;
    this.#output.send(...Array.from(this.#held, ([key, notes]) => ({ do: "press", key, notes }) as const));
    this.#held.clear();
  }

  #sayUnheard(): void {
    if (!this.#unheard) return;
    this.#onError("Press anything on this page to hear your keys. Your browser keeps it quiet until you do.");
  }

  /** Keys you're holding go another way now, because the song changed. */
  steer(ways: ReadonlyMap<string, Way>): void {
    for (const [key, notes] of this.#held) this.#held.set(key, { ...notes, ...ways.get(key) });
    this.#output.send({ do: "steer", ways });
  }

  #start(what: Playing, from: number): void {
    this.#place = this.place;
    this.#what = what;
    this.#plan = plan(this.#song, what);
    this.#wanted = true;
    const at = this.steps ? from % this.steps : 0;
    this.#told = this.#go(at, { do: "follow", plan: this.#plan, ending: "ring" }, { do: "play", from: at });
    this.#started = this.#output.now;
    this.#output.ask();
  }

  #stopped(): void {
    this.#wanted = false;
    this.#before = [];
  }

  /** Send the engine what you're hearing as it is now. The place stays, or comes round if it's shorter. */
  #follow(at: number, ending: Ending, first: readonly Command[] = []): void {
    this.#plan = plan(this.#song, this.#what);
    this.#told = this.#go(
      this.steps ? at % this.steps : 0,
      ...first,
      { do: "follow", plan: this.#plan, ending },
    );
  }

  /**
   * Be at a step, and have the engine be there too once it has done these. While it plays it gets there by
   * itself. Says which message that was.
   */
  #go(step: number, ...first: readonly Command[]): number {
    this.#position = step;
    this.#time = this.#output.now;
    return this.#output.send(...first, ...(this.#wanted ? [] : [{ do: "move", to: step } as const]));
  }

  /** Everything a new engine needs to know. */
  #all(): Command[] {
    const notes = this.#waiting;
    this.#waiting = null;
    return [
      ...afresh(
        this.#kits,
        this.#plan,
        this.#loop,
        this.#wanted ? { do: "play", from: this.position } : { do: "move", to: this.position },
      ),
      ...(notes ? [{ do: "byHand", notes } as const] : []),
    ];
  }

  #hear(report: Report): void {
    const { main, strips, presses } = this.#since;
    this.#since = { main: louder(main, report), strips, presses };
    report.strips.forEach((id, i) => {
      const now = { left: report.loud[2 * i]!, right: report.loud[2 * i + 1]! };
      strips.set(id, louder(strips.get(id) ?? silent, now));
    });
    report.compressors.forEach((id, i) => {
      const { loud, held } = presses.get(id) ?? { loud: 0, held: 0 };
      presses.set(id, {
        loud: Math.max(loud, report.pressed[2 * i]!),
        held: Math.max(held, report.pressed[2 * i + 1]!),
      });
    });
    this.#notes = { all: report.sounding, time: report.time };
    this.#read = report.read;
    if (!this.#wanted || report.read < this.#told) return;
    this.#position = report.position;
    this.#time = report.time;
    if (report.playing) return;
    this.#stopped();
    this.#onChange();
  }
}
