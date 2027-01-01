// Plays a plan. The same code runs in the browser's audio thread and in tests,
// and every gain between a note and the speakers is one the song set.
import type { Effect, Id, Song } from "../song/model.ts";
import { type Patch, patchOf } from "../song/patch.ts";
import { dialOf, levelAt } from "../song/shape.ts";
import { aside, faded } from "../song/fader.ts";
import type { Cue, Lane, LaneSend, Plan } from "../song/play.ts";
import { type Around, Chain, type Sides } from "./chain.ts";
import { Tables } from "./tables.ts";
import { BLOCK, Voice } from "./voice.ts";

const VOICES = 64;
/** A note played by hand goes through its own channel, before the plan's. */
const HAND = "hand";
/** How long after the last of a sound there's nothing left of it, in samples. */
const SETTLES = 4 * BLOCK;

/** What each sound and kit runs. A sound has one patch, and a kit one for each drum. */
export type Kits = Readonly<Record<string, readonly Patch[]>>;

export interface Touch {
  readonly sound: string;
  readonly piece: number;
  readonly pitches: readonly number[];
  readonly force: number;
  readonly seconds: number;
  /** The strip it comes out on, and what it goes through on the way, as it would in a section. */
  readonly out: string;
  readonly through: readonly Effect[];
}

export interface Command {
  readonly plan?: Plan;
  readonly kits?: Kits;
  readonly loop?: boolean;
  /** Start from this step. */
  readonly play?: number;
  readonly pause?: true;
  /** Stop at once instead of ringing out: everything, or what you played by hand and the last change took away. */
  readonly cut?: "all" | "gone";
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

/** The first note from a step on, in the order they start. */
function firstFrom(cues: readonly Cue[], step: number): number {
  let low = 0, high = cues.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (cues[middle]!.at < step) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The same note in another plan. It can be longer or shorter there. */
function sameNote({ cues, tracks }: Plan, { at, pitch, piece, length }: Cue, visit: string): Cue | null {
  let found: Cue | null = null;
  for (let i = firstFrom(cues, at); cues[i]?.at === at; i++) {
    const cue = cues[i]!;
    if (cue.pitch !== pitch || cue.piece !== piece || tracks[cue.track]!.visits[cue.visit] !== visit) {
      continue;
    }
    if (cue.length === length) return cue;
    found ??= cue;
  }
  return found;
}

/** A gain nobody could hear anything through. */
const SILENT = 1e-6;

/** Whether every number is one a speaker could play. One that isn't stays in whatever it goes through, and spreads. */
function sane(strip: Float32Array, count: number): boolean {
  let sum = 0;
  for (let n = 0; n < count; n++) sum += strip[n]!;
  return Number.isFinite(sum);
}

/** A gain on its way to where the song puts it, so it never jumps. */
class Gain {
  now = 0;
  goal = 0;
  /** How much further it goes each sample. */
  step = 0;
  #fresh = true;
  set(goal: number): void {
    this.goal = goal;
    if (this.#fresh) this.now = goal;
    this.#fresh = false;
  }
  /** Be there already. Only while nothing is going through. */
  land(): void {
    this.now = this.goal;
  }
  aim(glide: number, count: number): void {
    this.step = (this.goal - this.now) * glide / count;
  }
}

/** One part on its way in. Its notes come together, go through its effects and into a strip. */
class Channel {
  /** The track it's for. One the plan no longer has rings out with no name. */
  key: string;
  readonly strip = new Float32Array(BLOCK);
  readonly sides = [this.strip];
  readonly chain: Chain;
  readonly level = new Gain();
  out: Bus | null = null;
  /** What a note that made room for another was doing, fading while the new one starts. */
  rest = 0;
  /** Samples since a note last came in. */
  quiet = Infinity;
  constructor(key: string, rate: number) {
    this.key = key;
    this.chain = new Chain(1, rate);
  }
  get settled(): boolean {
    return this.quiet >= SETTLES;
  }
}

/** A sound that pushes a compressor, as it's played and before anything else is done to it. */
class Ear {
  readonly by: Id;
  hears: readonly Id[];
  readonly strip = new Float32Array(BLOCK);
  readonly sides: Sides = [this.strip];
  heard = false;
  constructor({ by, hears }: Plan["ears"][number]) {
    this.by = by;
    this.hears = hears;
  }
}

/** What a compressor has been doing since anybody looked. */
class Press {
  readonly id: Id;
  /** How loud what it goes by got. */
  loud = 0;
  /** How far down it held things, in dB. */
  held = 0;
  constructor(id: Id) {
    this.id = id;
  }
}

/** Some of a strip on its way to another. */
interface Sent {
  readonly to: Bus;
  readonly level: Gain;
  /** What the song asks for, until it stops asking. */
  wanted: LaneSend | undefined;
}

/** One strip at work. Everything that comes out on it adds up here. */
class Bus {
  readonly id: string;
  readonly left = new Float32Array(BLOCK);
  readonly right = new Float32Array(BLOCK);
  readonly sides = [this.left, this.right];
  readonly chain: Chain;
  readonly toLeft = new Gain();
  readonly toRight = new Gain();
  /** How much of it is heard, besides what it sends. */
  readonly direct = new Gain();
  /** What it sends, by the strip it goes to. One that's gone turns down to nothing first. */
  sends: Sent[] = [];
  readonly #level: string;
  readonly #side: string;
  #lane: Lane | null = null;
  /** Samples since anything last came in. */
  quiet = Infinity;
  /** The loudest it's been on each side since anyone asked. */
  peakLeft = 0;
  peakRight = 0;
  constructor(id: string, rate: number) {
    this.id = id;
    this.chain = new Chain(2, rate);
    this.#level = dialOf({ of: id, dial: "level" });
    this.#side = dialOf({ of: id, dial: "side" });
  }

  /** Whether all that came in has rung out. */
  settled(around: Around): boolean {
    return this.quiet >= SETTLES + this.chain.tail(around);
  }

  set(lane: Lane): void {
    this.#lane = lane;
    this.direct.set(lane.direct ? 1 : 0);
    this.#turn(lane.level, lane.side);
  }
  /** Go wherever shapes have moved it to, `lifts` from where it rests. */
  ride(lifts: ReadonlyMap<string, number>, silent: boolean): void {
    const lane = this.#lane;
    if (!lane?.moved) return;
    this.#turn(
      faded(lane.level, lifts.get(this.#level) ?? 0),
      aside(lane.side, lifts.get(this.#side) ?? 0),
    );
    for (const { level, wanted } of this.sends) {
      if (wanted) level.set(faded(wanted.level, lifts.get(wanted.dial) ?? 0));
      if (silent) level.land();
    }
    if (!silent) return;
    this.toLeft.land();
    this.toRight.land();
  }
  #turn(level: number, side: number): void {
    const angle = (side + 1) * Math.PI / 4;
    this.toLeft.set(level * Math.cos(angle) * Math.SQRT2);
    this.toRight.set(level * Math.sin(angle) * Math.SQRT2);
  }

  /** Add a part that comes out here, at the level it's asked for. */
  add(strip: Float32Array, level: Gain, count: number): void {
    const { left, right } = this;
    for (let n = 0; n < count; n++) {
      level.now += level.step;
      const value = strip[n]! * level.now;
      left[n]! += value;
      right[n]! += value;
    }
    this.quiet = 0;
  }
}

const still: Plan = {
  steps: 16,
  tempo: 120,
  level: 0.8,
  lanes: [],
  tracks: [],
  cues: [],
  rides: [],
  compressors: [],
  ears: [],
};

export class Engine {
  /** Where the music is, in steps. */
  position = 0;
  playing = false;
  left = 0;
  right = 0;
  readonly #rate: number;
  readonly #voices: Voice[];
  #plan = still;
  #kits: Kits = {};
  #channels: Channel[];
  /** Each comes before any it sends to. Those the plan no longer has come first, until they've rung out. */
  #buses: Bus[] = [];
  #loop = true;
  /** The next note to start. */
  #cursor = 0;
  /** Every note before this step has had its turn. It's half a sample past the last one that started. */
  #done = 0;
  /** How many notes there have been. */
  #started = 0;
  /** How far each thing a shape moves is from where it rests. */
  readonly #lifts = new Map<string, number>();
  readonly #level = new Gain();
  #ears: Ear[] = [];
  #presses: Press[] = [];
  /** The last thing you heard, and what was cut short, fading while whatever is next starts. */
  readonly #last = { left: 0, right: 0 };
  readonly #rest = { left: 0, right: 0 };
  readonly #around: Around & { step: number };
  readonly #restFade: number;

  constructor(rate: number) {
    this.#rate = rate;
    const tables = new Tables(rate);
    this.#voices = Array.from({ length: VOICES }, (_, i) => new Voice(rate, tables, 7919 * (i + 1)));
    this.#around = {
      rate,
      step: rate * 60 / (still.tempo * 4),
      lifts: this.#lifts,
      hear: (sound) => {
        const ear = this.#ears.find((each) => each.by === sound);
        return ear?.heard ? ear.sides : null;
      },
      press: (compressor, loud, held) => {
        const press = this.#presses.find((each) => each.id === compressor);
        if (!press) return;
        press.loud = Math.max(press.loud, loud);
        press.held = Math.max(press.held, held);
      },
    };
    this.#restFade = Math.exp(-1 / (rate * 0.002));
    this.#channels = [new Channel(HAND, rate)];
    this.#channels[0]!.level.set(1);
  }

  get voices(): number {
    return this.#voices.reduce((sum, voice) => sum + (voice.active ? 1 : 0), 0);
  }

  /** How many numbers `meters` fills in. */
  get metered(): number {
    return (this.#plan.lanes.length + this.#presses.length) * 2;
  }
  /**
   * How loud each strip has been since the last call, left then right, in the plan's order.
   * Then how loud what each compressor goes by was, and how far down it held things, in dB.
   */
  meters(into: Float32Array): void {
    const gone = this.#buses.length - this.#plan.lanes.length;
    for (let i = 0; i < this.#plan.lanes.length; i++) {
      const bus = this.#buses[gone + i]!;
      into[2 * i] = bus.peakLeft;
      into[2 * i + 1] = bus.peakRight;
      bus.peakLeft = bus.peakRight = 0;
    }
    for (let i = 0; i < this.#presses.length; i++) {
      const press = this.#presses[i]!, at = 2 * (this.#plan.lanes.length + i);
      into[at] = press.loud;
      into[at + 1] = press.held;
      press.loud = press.held = 0;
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
    if (command.cut === "all") this.#silence();
    else if (command.cut) this.#cut();
    if (command.play !== undefined) {
      this.#letGo();
      this.#go(this.#plan.steps > 0 ? command.play % this.#plan.steps : 0);
      this.playing = true;
    }
    if (command.touch) {
      const { sound, piece, pitches, force, seconds, out, through } = command.touch,
        hand = this.#channels[0]!;
      hand.chain.through(through, hand.settled);
      hand.out = this.#buses.findLast((each) => each.id === out) ?? null;
      for (const voice of this.#voices) if (voice.active && voice.track === 0) voice.release();
      const patch = this.#kits[sound]?.[piece];
      if (patch) { for (const pitch of pitches) this.#start(patch, { pitch, force }, seconds * this.#rate); }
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
    this.#around.step = this.#rate * 60 / (plan.tempo * 4);
    this.#presses = plan.compressors.map((id) =>
      this.#presses.find((each) => each.id === id) ?? new Press(id)
    );
    this.#ears = plan.ears.map((wanted) => {
      const ear = this.#ears.find((each) => each.by === wanted.by) ?? new Ear(wanted);
      ear.hears = wanted.hears;
      return ear;
    });
    const buses = this.#route(plan.lanes), before = this.#channels, hand = before[0]!;
    if (hand.out) hand.out = buses.find((each) => each.id === hand.out!.id) ?? hand.out;
    const notes = this.#voices.filter((voice) => voice.active && voice.track > 0);
    const wanted = new Map(
      plan.tracks.flatMap(({ key, visits }) => visits.map((each) => [each, key] as const)),
    );
    const kept = this.#follow(notes, wanted);
    const channels = plan.tracks.map((track) => {
      const channel = kept.get(track.key) ?? new Channel(track.key, this.#rate);
      channel.key = track.key;
      channel.level.set(track.level);
      channel.chain.through(track.through, channel.settled);
      channel.out = track.out === null ? null : buses[track.out]!;
      return channel;
    });
    // One that's gone keeps its gains until the last of its notes has rung out.
    const used = new Set([hand, ...channels]),
      gone = before.filter((each) => !used.has(each) && !each.settled);
    for (const channel of gone) channel.key = "";
    this.#channels = [...used, ...gone];
    for (const voice of notes) {
      voice.track = this.#channels.indexOf(before[voice.track]!);
      if (!wanted.has(voice.visit)) voice.release();
      this.#match(voice, plan);
    }
    this.#plan = plan;
    // In a shorter song the place comes round, and so does what has had its turn. Less than a sample past the
    // end is only rounding, and it's about to end or start over.
    if (plan.steps > 0 && this.position - plan.steps >= 1 / this.#around.step) {
      const turns = Math.floor(this.position / plan.steps) * plan.steps;
      this.position -= turns;
      this.#done -= turns;
    }
    this.#cursor = this.#next();
  }

  /** Find a note that's sounding in a new plan. It ends where it does there, so it can still get longer. */
  #match(voice: Voice, plan: Plan): void {
    const { cue } = voice, now = cue && sameNote(plan, cue, voice.visit);
    voice.gone = cue !== null && now === null;
    voice.cue = now;
    if (!now || now.length === cue!.length && plan.tempo === this.#plan.tempo) return;
    // One that started before the song came round has been going since the last time.
    const since = this.position - cue!.at, lasted = since < -1e-3 ? since + this.#plan.steps : since;
    voice.hold((now.length - lasted) * this.#around.step);
  }

  /**
   * The channel for each track. It goes with the notes sounding on it, so when one visit gets a mix of its
   * own, what you're hearing glides there and the other visits get another. The latest note decides.
   */
  #follow(notes: readonly Voice[], wanted: ReadonlyMap<string, string>): Map<string, Channel> {
    const goes = new Map<Channel, string>();
    for (const { track, visit } of notes.toSorted((a, b) => a.order - b.order)) {
      const channel = this.#channels[track]!, to = wanted.get(visit);
      if (to === undefined) continue;
      goes.delete(channel);
      goes.set(channel, to);
    }
    const kept = new Map(this.#channels.filter((each) => !goes.has(each)).map((each) => [each.key, each]));
    for (const [channel, to] of goes) kept.set(to, channel);
    return kept;
  }

  /** Set up every strip and where it sends. One that's gone goes on until it has rung out. */
  #route(lanes: readonly Lane[]): Bus[] {
    const before = this.#buses, around = this.#around;
    const buses = lanes.map((lane) =>
      before.find((each) => each.id === lane.id) ?? new Bus(lane.id, this.#rate)
    );
    lanes.forEach((lane, i) => {
      const bus = buses[i]!;
      bus.set(lane);
      bus.chain.through(lane.through, bus.settled(around));
      const wanted = new Map(lane.sends.map((send) => [buses[send.to]!, send]));
      const kept = bus.sends.filter(({ to, level }) => wanted.has(to) || level.now > SILENT);
      for (const send of kept) {
        send.wanted = wanted.get(send.to);
        send.level.set(send.wanted?.level ?? 0);
      }
      for (const [to, send] of wanted) {
        if (kept.some((send) => send.to === to)) continue;
        const level = new Gain();
        // A strip that's already sounding turns it up from nothing.
        if (!bus.settled(around)) level.set(0);
        level.set(send.level);
        kept.push({ to, level, wanted: send });
      }
      bus.sends = kept;
    });
    const gone = before.filter((each) => !buses.includes(each) && !each.settled(around));
    this.#buses = [...gone, ...buses];
    return buses;
  }

  /** Move to a step, with everything from there on still to come. */
  #go(step: number): void {
    this.position = step;
    this.#done = step - 1e-9;
    this.#cursor = this.#next();
  }
  /** The first note that hasn't had its turn. */
  #next(): number {
    return firstFrom(this.#plan.cues, this.#done);
  }

  #letGo(): void {
    for (const voice of this.#voices) if (voice.active) voice.release();
  }

  /** Stop the notes the last change took away and those played by hand. Everything else goes on. */
  #cut(): void {
    for (const voice of this.#voices) {
      if (voice.active && (voice.track === 0 || voice.gone)) this.#end(voice);
    }
  }
  /** Stop everything, echoes and all. */
  #silence(): void {
    for (const voice of this.#voices) voice.stop();
    for (const channel of this.#channels) {
      channel.chain.clear();
      channel.rest = 0;
      channel.quiet = Infinity;
    }
    for (const bus of this.#buses) {
      bus.chain.clear();
      bus.quiet = Infinity;
    }
    this.#rest.left = this.#last.left;
    this.#rest.right = this.#last.right;
  }
  /** Stop a note where it is. Its track fades it out too fast to hear, and without a click. */
  #end(voice: Voice): void {
    this.#channels[voice.track]!.rest += voice.last;
    voice.stop();
  }

  #start(
    patch: Patch,
    { pitch, force }: { pitch: number; force: number },
    gate: number,
    track = 0,
    visit = "",
    cue: Cue | null = null,
  ): void {
    let voice = this.#voices.find((each) => !each.active);
    if (!voice) {
      voice = this.#voices.reduce((least, each) => each.worth < least.worth ? each : least);
      this.#end(voice);
    }
    voice.start(patch, pitch, force, gate);
    voice.track = track;
    voice.visit = visit;
    voice.cue = cue;
    voice.gone = false;
    voice.order = this.#started++;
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
    this.#done = this.position + perSample / 2;
    while (this.#cursor < cues.length && cues[this.#cursor]!.at < this.#done) {
      const cue = cues[this.#cursor++]!;
      const { sound, visits } = tracks[cue.track]!, patch = this.#kits[sound]?.[cue.piece];
      if (!patch) continue;
      this.#start(patch, cue, cue.length / perSample, cue.track + 1, visits[cue.visit], cue);
    }
    const next = this.#cursor < cues.length ? cues[this.#cursor]!.at : steps;
    const count = Math.max(1, Math.min(most, Math.round((next - this.position) / perSample)));
    this.position += count * perSample;
    return count;
  }

  /** Let every shape that's playing move what it moves. */
  #ride(): void {
    this.#lifts.clear();
    for (const { from, to, shape, moves } of this.#plan.rides) {
      if (this.position < from || this.position >= to) continue;
      const height = levelAt(shape, (this.position - from) % shape.steps);
      for (const { dial, by } of moves) this.#lifts.set(dial, (this.#lifts.get(dial) ?? 0) + by * height);
    }
    for (const bus of this.#buses) bus.ride(this.#lifts, bus.settled(this.#around));
  }

  #mix(left: Float32Array, right: Float32Array, from: number, count: number): void {
    left.fill(0, from, from + count);
    right.fill(0, from, from + count);
    this.#ride();
    const around = this.#around, glide = 1 - Math.exp(-count / (this.#rate * 0.012));
    for (const ear of this.#ears) {
      if (ear.heard) ear.strip.fill(0);
      ear.heard = false;
    }
    for (const voice of this.#voices) {
      if (!voice.active) continue;
      const { track, out } = voice,
        sound = voice.patch!.of,
        channel = this.#channels[track]!,
        { strip } = channel;
      voice.render(count, this.#lifts);
      if (!sane(out, count)) {
        voice.stop();
        continue;
      }
      channel.quiet = 0;
      for (let n = 0; n < count; n++) strip[n]! += out[n]!;
      for (const ear of this.#ears) {
        if (!ear.hears.includes(sound)) continue;
        ear.heard = true;
        for (let n = 0; n < count; n++) ear.strip[n]! += out[n]!;
      }
    }
    for (const channel of this.#channels) {
      const { level, strip } = channel;
      level.aim(glide, count);
      if (channel.settled) {
        level.now += level.step * count;
        channel.chain.wait(count, around);
        continue;
      }
      for (let n = 0; n < count; n++) {
        strip[n]! += channel.rest;
        channel.rest *= this.#restFade;
      }
      channel.chain.run(channel.sides, count, glide, around);
      if (!sane(strip, count)) {
        strip.fill(0);
        channel.chain.clear();
      }
      channel.out?.add(strip, level, count);
      strip.fill(0, 0, count);
      channel.quiet += count;
      if (channel.settled) {
        channel.rest = 0;
        channel.chain.rest();
      }
    }
    for (const bus of this.#buses) this.#pass(bus, left, right, from, count, glide, around);
    this.#level.set(this.#plan.level);
    this.#level.aim(glide, count);
    const rest = this.#rest;
    for (let i = from; i < from + count; i++) {
      this.#level.now += this.#level.step;
      left[i] = left[i]! * this.#level.now + rest.left;
      right[i] = right[i]! * this.#level.now + rest.right;
      rest.left *= this.#restFade;
      rest.right *= this.#restFade;
      this.left = Math.max(this.left, Math.abs(left[i]!));
      this.right = Math.max(this.right, Math.abs(right[i]!));
    }
    if (Math.abs(rest.left) + Math.abs(rest.right) < SILENT) rest.left = rest.right = 0;
    this.#last.left = left[from + count - 1]!;
    this.#last.right = right[from + count - 1]!;
  }

  /** Take what a strip has heard through its effects and its level, and on to wherever it goes. */
  #pass(
    bus: Bus,
    left: Float32Array,
    right: Float32Array,
    from: number,
    count: number,
    glide: number,
    around: Around,
  ): void {
    const { toLeft, toRight, direct, sends } = bus, a = bus.left, b = bus.right;
    toLeft.aim(glide, count);
    toRight.aim(glide, count);
    direct.aim(glide, count);
    for (const { level } of sends) level.aim(glide, count);
    if (bus.settled(around)) {
      bus.chain.wait(count, around);
      toLeft.now += toLeft.step * count;
      toRight.now += toRight.step * count;
      direct.now += direct.step * count;
      for (const { level } of sends) level.now += level.step * count;
      return;
    }
    bus.chain.run(bus.sides, count, glide, around);
    if (!sane(a, count) || !sane(b, count)) {
      a.fill(0);
      b.fill(0);
      bus.chain.clear();
    }
    let { peakLeft, peakRight } = bus;
    for (let n = 0; n < count; n++) {
      toLeft.now += toLeft.step;
      toRight.now += toRight.step;
      direct.now += direct.step;
      const l = a[n]! *= toLeft.now, r = b[n]! *= toRight.now;
      left[from + n]! += l * direct.now;
      right[from + n]! += r * direct.now;
      peakLeft = Math.max(peakLeft, Math.abs(l));
      peakRight = Math.max(peakRight, Math.abs(r));
    }
    bus.peakLeft = peakLeft;
    bus.peakRight = peakRight;
    for (const { to, level } of sends) {
      if (level.goal === 0 && level.now <= SILENT) {
        level.now = 0;
        continue;
      }
      for (let n = 0; n < count; n++) {
        level.now += level.step;
        to.left[n]! += a[n]! * level.now;
        to.right[n]! += b[n]! * level.now;
      }
      to.quiet = 0;
    }
    a.fill(0, 0, count);
    b.fill(0, 0, count);
    bus.quiet += count;
    if (bus.settled(around)) bus.chain.rest();
  }
}
