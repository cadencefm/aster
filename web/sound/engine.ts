// Plays a plan. The same code runs in the browser's audio thread and in tests,
// and every gain between a note and the speakers is one the song set.
import type { Song } from "../song/model.ts";
import { type Patch, patchOf } from "../song/patch.ts";
import { levelAt } from "../song/shape.ts";
import type { Plan } from "../song/play.ts";
import { Echo, Room } from "./space.ts";
import { Tables } from "./tables.ts";
import { BLOCK, Voice } from "./voice.ts";

const VOICES = 64;
/** A note played by hand goes through its own channel, after the plan's. */
const HAND = "hand";

/** What each sound and kit runs. A sound has one patch, and a kit one for each drum. */
export type Kits = Readonly<Record<string, readonly Patch[]>>;

export interface Touch {
  readonly sound: string;
  readonly piece: number;
  readonly pitches: readonly number[];
  readonly force: number;
  readonly seconds: number;
}

export interface Command {
  readonly plan?: Plan;
  readonly kits?: Kits;
  readonly loop?: boolean;
  /** Start from this step. */
  readonly play?: number;
  readonly pause?: true;
  readonly touch?: Touch;
}

export function kits(song: Pick<Song, "things">): Kits {
  return Object.fromEntries(
    song.things.flatMap((thing) =>
      thing.kind === "sound"
        ? [[thing.id, [patchOf(song, thing.id)]]]
        : thing.kind === "kit"
        ? [[thing.id, thing.sounds.map((id) => patchOf(song, id))]]
        : []
    ),
  );
}

/** A channel's gains, gliding to where the song puts them. */
class Channel {
  readonly key: string;
  readonly now = new Float64Array(4);
  readonly goal = new Float64Array(4);
  readonly step = new Float64Array(4);
  fresh = true;
  peak = 0;
  constructor(key: string) {
    this.key = key;
  }
  set(level: number, side: number, room: number, echo: number): void {
    const angle = (side + 1) * Math.PI / 4;
    this.goal[0] = level * Math.cos(angle) * Math.SQRT2;
    this.goal[1] = level * Math.sin(angle) * Math.SQRT2;
    this.goal[2] = room;
    this.goal[3] = echo;
    if (this.fresh) this.now.set(this.goal);
    this.fresh = false;
  }
}

const still: Plan = { steps: 16, tempo: 120, level: 0.8, room: 2, echo: 3, tracks: [], cues: [], rides: [] };

export class Engine {
  /** Where the music is, in steps. */
  position = 0;
  playing = false;
  left = 0;
  right = 0;
  readonly #rate: number;
  readonly #voices: Voice[];
  readonly #room: Room;
  readonly #echo: Echo;
  #plan = still;
  #kits: Kits = {};
  #channels: Channel[] = [new Channel(HAND)];
  #loop = true;
  #cursor = 0;
  /** How far each thing a shape moves is from where it rests. */
  readonly #lifts = new Map<string, number>();
  #level = still.level;
  #quiet = Infinity;
  /** What a stolen note was doing, fading while the new one starts. */
  #restLeft = 0;
  #restRight = 0;
  readonly #restFade: number;

  constructor(rate: number) {
    this.#rate = rate;
    const tables = new Tables(rate);
    this.#voices = Array.from({ length: VOICES }, (_, i) => new Voice(rate, tables, 7919 * (i + 1)));
    this.#room = new Room(rate);
    this.#echo = new Echo(rate);
    this.#restFade = Math.exp(-1 / (rate * 0.002));
    this.#channels[0]!.set(0.7, 0, 0.25, 0.1);
  }

  get voices(): number {
    return this.#voices.reduce((sum, voice) => sum + (voice.active ? 1 : 0), 0);
  }

  /** How loud each channel has been since the last call, in the plan's order. */
  peaks(into: Float32Array): void {
    for (let i = 1; i < this.#channels.length && i <= into.length; i++) {
      into[i - 1] = this.#channels[i]!.peak;
      this.#channels[i]!.peak = 0;
    }
  }

  send(command: Command): void {
    if (command.kits) this.#retune(command.kits);
    if (command.plan) this.#change(command.plan);
    if (command.loop !== undefined) this.#loop = command.loop;
    if (command.pause) {
      this.playing = false;
      this.#letGo();
    }
    if (command.play !== undefined) {
      this.#letGo();
      this.position = this.#plan.steps > 0 ? command.play % this.#plan.steps : 0;
      this.#cursor = this.#find(this.position);
      this.playing = true;
      this.#quiet = 0;
    }
    if (command.touch) {
      const { sound, piece, pitches, force, seconds } = command.touch;
      for (const voice of this.#voices) if (voice.active && voice.track === 0) voice.release();
      const patch = this.#kits[sound]?.[piece];
      if (patch) { for (const pitch of pitches) this.#start(patch, pitch, force, seconds * this.#rate, 0); }
      this.#quiet = 0;
    }
  }

  /** Notes already sounding move to the new version of their sound. */
  #retune(next: Kits): void {
    const swap = new Map<Patch, Patch>();
    for (const [id, pieces] of Object.entries(this.#kits)) {
      pieces.forEach((patch, i) => {
        const to = next[id]?.[i];
        const same = to?.stages.length === patch.stages.length &&
          to.stages.every((stage, index) => stage.kind === patch.stages[index]!.kind);
        if (to && same) swap.set(patch, to);
      });
    }
    for (const voice of this.#voices) if (voice.patch) voice.patch = swap.get(voice.patch) ?? voice.patch;
    this.#kits = next;
  }

  #change(plan: Plan): void {
    const before = this.#channels;
    this.#channels = [before[0]!];
    for (const track of plan.tracks) {
      const channel = before.find((each) => each.key === track.key) ?? new Channel(track.key);
      channel.set(track.level, track.side, track.room, track.echo);
      this.#channels.push(channel);
    }
    for (const voice of this.#voices) {
      if (!voice.active) continue;
      const kept = this.#channels.indexOf(before[voice.track]!);
      // A channel that has gone keeps its gains until its last note has rung out.
      if (kept < 0) {
        voice.release();
        voice.track = this.#channels.push(before[voice.track]!) - 1;
      } else voice.track = kept;
    }
    this.#plan = plan;
    if (plan.steps > 0) this.position %= plan.steps;
    this.#cursor = this.#find(this.position);
  }

  #find(step: number): number {
    const at = this.#plan.cues.findIndex((cue) => cue.at >= step - 1e-9);
    return at < 0 ? this.#plan.cues.length : at;
  }

  #letGo(): void {
    for (const voice of this.#voices) if (voice.active) voice.release();
  }

  #start(patch: Patch, pitch: number, force: number, gate: number, track: number): void {
    let voice = this.#voices.find((each) => !each.active);
    if (!voice) {
      voice = this.#voices.reduce((quietest, each) => each.loudness < quietest.loudness ? each : quietest);
      const gains = this.#channels[voice.track]!.now;
      this.#restLeft += voice.out[BLOCK - 1]! * gains[0]!;
      this.#restRight += voice.out[BLOCK - 1]! * gains[1]!;
    }
    voice.start(patch, pitch, force, gate);
    voice.track = track;
  }

  render(left: Float32Array, right: Float32Array): void {
    for (let from = 0; from < left.length;) {
      const count = this.#until(Math.min(BLOCK, left.length - from));
      this.#mix(left, right, from, count);
      from += count;
    }
  }

  /** Start what is due now, and say how far to render before the next change. */
  #until(most: number): number {
    if (!this.playing || this.#plan.steps <= 0) return most;
    const perSample = this.#plan.tempo * 4 / 60 / this.#rate;
    const { cues, tracks, steps } = this.#plan;
    if (this.position >= steps - perSample / 2) {
      if (!this.#loop) {
        this.playing = false;
        this.position = 0;
        this.#letGo();
        return most;
      }
      this.position = Math.max(0, this.position - steps);
      this.#cursor = 0;
    }
    while (this.#cursor < cues.length && cues[this.#cursor]!.at < this.position + perSample / 2) {
      const cue = cues[this.#cursor++]!;
      const patch = this.#kits[tracks[cue.track]!.sound]?.[cue.piece];
      if (patch) this.#start(patch, cue.pitch, cue.force, cue.length / perSample, cue.track + 1);
    }
    const next = this.#cursor < cues.length ? cues[this.#cursor]!.at : steps;
    const count = Math.max(1, Math.min(most, Math.round((next - this.position) / perSample)));
    this.position += count * perSample;
    return count;
  }

  /** Let every shape that's playing move what it moves. */
  #ride(): void {
    this.#lifts.clear();
    for (const { from, to, shape } of this.#plan.rides) {
      if (this.position < from || this.position >= to) continue;
      const height = levelAt(shape, (this.position - from) % shape.steps);
      for (const { of, by } of shape.moves) this.#lifts.set(of, (this.#lifts.get(of) ?? 0) + by * height);
    }
  }

  #mix(left: Float32Array, right: Float32Array, from: number, count: number): void {
    left.fill(0, from, from + count);
    right.fill(0, from, from + count);
    let sounding = false;
    this.#ride();
    const glide = 1 - Math.exp(-count / (this.#rate * 0.012));
    for (const channel of this.#channels) {
      for (let i = 0; i < 4; i++) channel.step[i] = (channel.goal[i]! - channel.now[i]!) * glide / count;
    }
    for (const voice of this.#voices) {
      if (!voice.active) continue;
      sounding = true;
      voice.render(count, this.#lifts);
      const { now, step } = this.#channels[voice.track]!;
      let l = now[0]!, r = now[1]!, room = now[2]!, echo = now[3]!;
      let peak = 0;
      for (let n = 0; n < count; n++) {
        const value = voice.out[n]!;
        l += step[0]!;
        r += step[1]!;
        room += step[2]!;
        echo += step[3]!;
        const a = value * l, b = value * r;
        left[from + n]! += a;
        right[from + n]! += b;
        sendRoomLeft[n]! += a * room;
        sendRoomRight[n]! += b * room;
        sendEchoLeft[n]! += a * echo;
        sendEchoRight[n]! += b * echo;
        peak = Math.max(peak, Math.abs(a), Math.abs(b));
      }
      const channel = this.#channels[voice.track]!;
      channel.peak = Math.max(channel.peak, peak);
    }
    for (const channel of this.#channels) {
      for (let i = 0; i < 4; i++) channel.now[i]! += channel.step[i]! * count;
    }
    this.#quiet = sounding ? 0 : this.#quiet + count;
    // Long after the last echo there is nothing left to compute.
    if (this.#quiet > this.#rate * 24) return;
    this.#room.set(this.#plan.room);
    const distance = this.#plan.echo * 60 / (this.#plan.tempo * 4) * this.#rate;
    const change = (this.#plan.level - this.#level) * glide / count;
    for (let n = 0; n < count; n++) {
      this.#echo.pass(sendEchoLeft[n]!, sendEchoRight[n]!, distance);
      this.#room.pass(
        sendRoomLeft[n]! + this.#echo.left * 0.25,
        sendRoomRight[n]! + this.#echo.right * 0.25,
      );
      this.#restLeft *= this.#restFade;
      this.#restRight *= this.#restFade;
      this.#level += change;
      const i = from + n;
      left[i] = (left[i]! + this.#room.left + this.#echo.left + this.#restLeft) * this.#level;
      right[i] = (right[i]! + this.#room.right + this.#echo.right + this.#restRight) * this.#level;
      this.left = Math.max(this.left, Math.abs(left[i]!));
      this.right = Math.max(this.right, Math.abs(right[i]!));
    }
    sendRoomLeft.fill(0, 0, count);
    sendRoomRight.fill(0, 0, count);
    sendEchoLeft.fill(0, 0, count);
    sendEchoRight.fill(0, 0, count);
  }
}

const sendRoomLeft = new Float32Array(BLOCK);
const sendRoomRight = new Float32Array(BLOCK);
const sendEchoLeft = new Float32Array(BLOCK);
const sendEchoRight = new Float32Array(BLOCK);
