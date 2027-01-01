// Plays a plan. The same code runs in the browser's audio thread and in tests,
// and every gain between a note and the speakers is one the song set.
import type { Id } from "../song/model.ts";
import type { Kits, Patch } from "../song/patch.ts";
import { dialOf, type Lifts } from "../song/shape.ts";
import { aside, faded } from "../song/fader.ts";
import { type Cue, type Lane, type LaneSend, liftsAt, type Plan, VOICES } from "../song/plan.ts";
import type { ByHand, Press, Way } from "../song/byhand.ts";
import { type Around, BLOCK, sane, Setting, type Sides } from "./block.ts";
import { Chain } from "./chain.ts";
import type { Command, Ending, Levels, Sounding } from "./messages.ts";
import { Tables } from "./tables.ts";
import { Voice } from "./voice.ts";

/** How long after the last of a sound there's nothing left of it, in samples. */
const SETTLES = 4 * BLOCK;

/** Somewhere to say how loud each thing in a plan is. */
const levelsOf = ({ lanes, compressors }: Plan) => ({
  strips: lanes.map(({ id }) => id),
  loud: new Float32Array(2 * lanes.length),
  compressors,
  pressed: new Float32Array(2 * compressors.length),
});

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

/** A gain nobody could hear anything through. */
const SILENT = 1e-6;

/** One part on its way in. Its notes come together, go through its effects and into a strip. */
class Channel {
  /** The track it's for. What you play by hand has none, and nor does one the plan no longer has. Those ring out. */
  key: string;
  /** The sound you play on it by hand, for as long as playing that again should carry on here. */
  byHand: Id | null = null;
  readonly strip = new Float32Array(BLOCK);
  readonly sides = [this.strip];
  readonly chain: Chain;
  readonly level = new Setting();
  out: Bus | null = null;
  /** What a note that made room for another was doing, fading while the new one starts. */
  rest = 0;
  /** Samples since a note last came in. */
  quiet = Infinity;
  constructor(key: string, rate: number) {
    this.key = key;
    this.chain = new Chain(1, rate);
  }
  /** Whether all that came in has rung out. */
  settled(around: Around): boolean {
    return this.quiet >= SETTLES + this.chain.tail(around);
  }
}

/** Notes that began less than this many steps apart can be the same one. Swing moves them by less. */
const NEAR = 1;

/** Where a note is in a plan. It began before the start if that was the last time round. */
interface Place {
  readonly cue: Cue;
  readonly began: number;
}

/** Whether a voice can go from one of these to the other without beginning again. */
const alike = ({ stages }: Patch, to: Patch): boolean =>
  to.stages.length === stages.length && to.stages.every(({ kind }, i) => kind === stages[i]!.kind);

/** A voice, and what it's sounding. */
class Note {
  readonly voice: Voice;
  channel: Channel;
  /** The visit it's part of, so a change to the song can find it. A note played by hand has none. */
  visit = "";
  /** What it's playing, as the song last had it. Nothing if it was played by hand. */
  cue: Cue | null = null;
  /** The key that played it, if one did, and whether that's still down. */
  key: string | null = null;
  down = false;
  began = 0;
  /** How many notes started before it. */
  order = 0;
  /** Whether its sound is gone, so nothing in the song is what you're hearing. */
  gone = false;
  constructor(voice: Voice, channel: Channel) {
    this.voice = voice;
    this.channel = channel;
  }

  /** Ring out as it was, because its sound is gone. Something new can have the same id, and this isn't part of it. */
  leave(): void {
    this.voice.release();
    this.gone = true;
    this.cue = null;
    this.down = false;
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

/** Some of a strip on its way to another. */
interface Sent {
  readonly to: Bus;
  readonly level: Setting;
  /** What the song asks for, until it stops asking. */
  wanted: LaneSend | undefined;
}

/** One strip at work. Everything that comes out on it adds up here. */
class Bus {
  /** The strip it is, or null for one that's gone and still ringing. */
  id: Id | null;
  readonly left = new Float32Array(BLOCK);
  readonly right = new Float32Array(BLOCK);
  readonly sides = [this.left, this.right];
  readonly chain: Chain;
  readonly toLeft = new Setting();
  readonly toRight = new Setting();
  /** How much of it is heard, besides what it sends. */
  readonly direct = new Setting();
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
  constructor(id: Id, rate: number) {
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
  ride(lifts: Lifts): void {
    const lane = this.#lane;
    if (!lane?.moved) return;
    this.#turn(
      faded(lane.level, lifts.get(this.#level) ?? 0),
      aside(lane.side, lifts.get(this.#side) ?? 0),
    );
    for (const { level, wanted } of this.sends) {
      if (wanted) level.set(faded(wanted.level, lifts.get(wanted.dial) ?? 0));
    }
  }
  /** Nothing is coming through, so every level can be where it's going. */
  land(): void {
    this.toLeft.land();
    this.toRight.land();
    this.direct.land();
    for (const { level } of this.sends) level.land();
  }
  #turn(level: number, side: number): void {
    const angle = (side + 1) * Math.PI / 4;
    this.toLeft.set(level * Math.cos(angle) * Math.SQRT2);
    this.toRight.set(level * Math.sin(angle) * Math.SQRT2);
  }

  /** Add a part that comes out here, at the level it's asked for. */
  add(strip: Float32Array, level: Setting, count: number): void {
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

/** Each before any it sends to, or has only just stopped sending to. */
function inOrder(buses: readonly Bus[]): Bus[] {
  const sorted: Bus[] = [], left = new Set(buses);
  const add = (bus: Bus) => {
    if (!left.delete(bus)) return;
    for (const { to } of bus.sends) add(to);
    sorted.unshift(bus);
  };
  buses.forEach(add);
  return sorted;
}

const still: Plan = {
  steps: 16,
  speed: 8,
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
  readonly #rate: number;
  /** The loudest it's been since anyone asked. Each strip and compressor keeps its own until then. */
  readonly #loudest = { left: 0, right: 0 };
  /** Somewhere to add up what one compressor did in different places. */
  readonly #most = { loud: 0, held: 0 };
  #levels = levelsOf(still);
  readonly #notes: readonly Note[];
  #plan = still;
  #kits: Kits = {};
  /** The channel for each of the plan's tracks. */
  #tracks: readonly Channel[] = [];
  /** All of those, the one you last played by hand, and any others until they've rung out. */
  #channels: readonly Channel[] = [];
  /** The one you last played by hand, which stays when it has rung out. A compressor still knows what it heard. */
  #hand: Channel | null = null;
  /** The strip for each of the plan's lanes. */
  #strips: readonly Bus[] = [];
  /** All of those, and any the plan no longer has until they've rung out. Each comes before any it sends to. */
  #buses: readonly Bus[] = [];
  #loop = true;
  /** The next note to start. */
  #cursor = 0;
  /** Every note before this step has had its turn. It's half a sample past the last one that started. */
  #done = 0;
  /** How many notes there have been. */
  #started = 0;
  /** How far each thing a shape moves is from where it rests. */
  readonly #lifts = new Map<string, number>();
  /** Whether those stay as they were when the music stopped, so what's dying away does too. */
  #held = false;
  readonly #level = new Setting();
  #ears: Ear[] = [];
  /** The last thing you heard, and what was cut short, fading while whatever is next starts. */
  readonly #last = { left: 0, right: 0 };
  readonly #rest = { left: 0, right: 0 };
  readonly #around: Around & { step: number };
  readonly #restFade: number;

  constructor(rate: number) {
    this.#rate = rate;
    // Nothing goes there. It's only for voices that haven't had a note yet.
    const tables = new Tables(rate), nowhere = new Channel("", rate);
    this.#notes = Array.from(
      { length: VOICES },
      (_, i) => new Note(new Voice(rate, tables, 7919 * (i + 1)), nowhere),
    );
    this.#around = {
      rate,
      step: rate / still.speed,
      lifts: this.#lifts,
      hear: (sound) => {
        const ear = this.#ears.find((each) => each.by === sound);
        return ear?.heard ? ear.sides : null;
      },
    };
    this.#restFade = Math.exp(-1 / (rate * 0.002));
  }

  /** Every note of this song you can hear, however it was played. */
  sounding(): Sounding[] {
    return this.#notes.flatMap(({ gone, voice: { patch, life } }) =>
      patch && !gone ? [{ sound: patch.of, ...life }] : []
    );
  }

  /** How loud everything has been since the last call. The next one writes over this. */
  meters(): Levels {
    const { left, right } = this.#loudest, { loud, compressors, pressed } = this.#levels;
    for (let i = 0; i < this.#strips.length; i++) {
      const bus = this.#strips[i]!;
      loud[2 * i] = bus.peakLeft;
      loud[2 * i + 1] = bus.peakRight;
      bus.peakLeft = bus.peakRight = 0;
    }
    // One can be at work in several places. What's gone from the song can be ringing out through another.
    for (let i = 0; i < compressors.length; i++) {
      const id = compressors[i]!, most = this.#most;
      most.loud = most.held = 0;
      for (const bus of this.#strips) bus.chain.tell(id, most);
      for (const channel of this.#channels) {
        if (channel.key || channel.byHand !== null) channel.chain.tell(id, most);
      }
      pressed[2 * i] = most.loud;
      pressed[2 * i + 1] = most.held;
    }
    this.#loudest.left = this.#loudest.right = 0;
    return { left, right, ...this.#levels };
  }

  /** Do these one after another, before the next sample. */
  send(...commands: readonly Command[]): void {
    for (const command of commands) {
      switch (command.do) {
        case "tune":
          this.#retune(command.kits);
          break;
        case "follow":
          this.#follow(command.plan, command.ending);
          break;
        case "leave":
          this.#leave();
          break;
        case "loop":
          this.#loop = command.loop;
          break;
        case "move":
          this.#move(command.to);
          break;
        case "play":
          this.#letGo();
          this.#move(command.from);
          this.playing = true;
          this.#held = false;
          break;
        case "pause":
          this.#stop();
          break;
        case "byHand":
          this.#byHand(command.notes);
          break;
        case "press":
          this.#press(command.key, command.notes);
          break;
        case "release":
          this.#release(command.key);
          break;
        case "steer":
          this.#steer(command.ways);
          break;
        default:
          command satisfies never;
      }
    }
  }

  /** Play something for as long as it says, in place of the last. What you're holding down goes on. */
  #byHand({ seconds, ...notes }: ByHand): void {
    for (const { voice, cue, key } of this.#notes) if (voice.active && !cue && key === null) voice.release();
    this.#play(notes, seconds * this.#rate, null);
  }

  #press(key: string, notes: Press): void {
    this.#release(key);
    this.#play(notes, Infinity, key);
  }

  /** A key comes up. A sound that rings by itself goes on as long as it does in the song. */
  #release(key: string): void {
    for (const note of this.#notes) {
      if (!note.voice.active || !note.down || note.key !== key) continue;
      note.voice.hold(0);
      note.down = false;
    }
  }

  /** Let what you're holding follow a change to the song. Keys that went the same way until now can part here. */
  #steer(ways: ReadonlyMap<string, Way>): void {
    const steered = new Set<Channel>();
    for (const note of this.#notes) {
      const way = note.voice.active && note.down ? ways.get(note.key!) : undefined;
      if (!way) continue;
      if (!steered.has(note.channel)) this.#lead(note.channel, way);
      else if (!this.#goes(note.channel, way)) {
        note.channel = this.#channelFor(way);
        note.channel.quiet = 0;
      }
      steered.add(note.channel);
    }
  }

  /** Play something by hand, with everything where the page shows it. */
  #play({ piece, pitches, force, ...way }: Press, gate: number, key: string | null): void {
    const patch = this.#kits[way.sound]?.[piece];
    if (!patch) return;
    this.#held = false;
    const channel = this.#hand = this.#channelFor(way);
    for (const pitch of pitches) {
      const note = this.#start(patch, { pitch, force }, gate, channel);
      note.key = key;
      note.down = key !== null;
    }
  }

  /**
   * Where something you play by hand goes. The same sound that goes the same way carries on where it was, so its
   * effects have heard what you played before. Anything else leaves that to ring out.
   */
  #channelFor(way: Way): Channel {
    const again = this.#channels.find((each) => this.#goes(each, way));
    const channel = again ?? new Channel("", this.#rate);
    this.#lead(channel, way);
    if (again) return channel;
    channel.level.set(1);
    this.#channels = [...this.#channels.filter((each) => each.key || this.#needs(each)), channel];
    return channel;
  }

  /** Whether that's the way a channel goes already, however its effects are set. */
  #goes(channel: Channel, { sound, through, out }: Way): boolean {
    return channel.byHand === sound && channel.out === this.#stripOf(out) && channel.chain.goes(through);
  }

  #lead(channel: Channel, { sound, through, out }: Way): void {
    channel.byHand = sound;
    channel.chain.through(through, channel.settled(this.#around));
    channel.out = this.#stripOf(out);
  }

  #stripOf(id: Id | null): Bus | null {
    return this.#strips.find((each) => each.id === id) ?? null;
  }

  /** Whether there's more to come of a channel that isn't for any track. */
  #needs(channel: Channel): boolean {
    return channel === this.#hand || !channel.settled(this.#around);
  }

  /** What's sounding rings out as it was. All it shares with the next song is that one's level and speed. */
  #leave(): void {
    const { level, speed } = this.#plan;
    this.#stop();
    for (const channel of this.#channels) this.#forget(channel);
    this.#follow({ ...still, level, speed }, "ring");
    this.#retune({});
  }

  /** Leave a channel to ring out. Nothing you play from now on goes there, even if it has the same names. */
  #forget(channel: Channel): void {
    channel.byHand = null;
    if (this.#hand === channel) this.#hand = null;
  }

  /**
   * Notes already sounding move to the new version of their sound. If that's made another way they can't, so they
   * go on as they were. What you're holding begins again, because you're waiting to hear it.
   */
  #retune(next: Kits): void {
    const swap = new Map<Patch, Patch>();
    for (const [id, pieces] of Object.entries(this.#kits)) {
      pieces.forEach((patch, i) => {
        const to = next[id]?.[i];
        if (to) swap.set(patch, to);
      });
    }
    for (const note of this.#notes) {
      const { patch } = note.voice, to = patch && swap.get(patch);
      if (to && alike(patch, to)) note.voice.retune(to);
      else if (to && note.down) {
        this.#end(note);
        note.voice.again(to);
      }
      if (patch && !next[patch.of]) note.leave();
    }
    this.#kits = next;
  }

  #follow(plan: Plan, ending: Ending): void {
    this.#around.step = this.#rate / plan.speed;
    const { compressors } = plan;
    for (const channel of this.#channels) {
      const gone = channel.chain.effects.some(({ kind, id }) =>
        kind === "compressor" && !compressors.includes(id)
      );
      if (gone) this.#forget(channel);
    }
    this.#ears = plan.ears.map((wanted) => {
      const ear = this.#ears.find((each) => each.by === wanted.by) ?? new Ear(wanted);
      ear.hears = wanted.hears;
      return ear;
    });
    const buses = this.#route(plan.lanes), before = this.#channels;
    const notes = this.#notes.filter(({ voice, cue }) => voice.active && cue);
    const wanted = new Map(
      plan.tracks.flatMap(({ key, visits }) => visits.map((each) => [each, key] as const)),
    );
    const kept = this.#carry(notes, wanted);
    const tracks = plan.tracks.map((track) => {
      const channel = kept.get(track.key) ?? new Channel(track.key, this.#rate);
      channel.key = track.key;
      channel.level.set(track.level);
      channel.chain.through(track.through, channel.settled(this.#around));
      channel.out = track.out === null ? null : buses[track.out]!;
      return channel;
    });
    // One that's gone keeps its gains until the last of its notes has rung out.
    const gone = before.filter((each) => !tracks.includes(each) && this.#needs(each));
    for (const channel of gone) channel.key = "";
    this.#tracks = tracks;
    this.#channels = [...tracks, ...gone];
    const newSpeed = plan.speed !== this.#plan.speed;
    this.#plan = plan;
    this.#levels = levelsOf(plan);
    // In a shorter song the place comes round. Less than a sample past the end is only rounding, and it's about
    // to end or start over.
    if (plan.steps > 0 && this.position - plan.steps >= 1 / this.#around.step) {
      this.#comeRound(Math.floor(this.position / plan.steps) * plan.steps);
    }
    this.#cursor = this.#next();
    const places = this.#places(notes, plan);
    for (const note of notes) {
      const place = places.get(note);
      if (place) this.#settle(note, place, newSpeed);
      // You're trying one thing after another. What the song still has goes on.
      else if (ending === "cut") this.#end(note);
      else note.voice.release();
    }
    if (ending === "ring") return;
    // What you're holding is how you hear what you're trying.
    const holding = this.#notes.some(({ voice, down }) => voice.active && down);
    if (!this.playing && !holding) return this.#silence();
    for (const note of this.#notes) if (note.voice.active && !note.cue && !note.down) this.#end(note);
  }

  /**
   * Where each note that's sounding is in a new plan. It's there if the same visit still has the same pitch, and
   * that began when it did or would be sounding by now. Each goes to the nearest, and no two to the same.
   */
  #places(notes: readonly Note[], { cues, tracks, steps }: Plan): Map<Note, Place> {
    const found = new Map<Note, Place>();
    if (!notes.length) return found;
    const pitched = Map.groupBy(notes, ({ cue }) => cue!.pitch);
    const near: (Place & { note: Note; far: number })[] = [];
    for (const cue of cues) {
      for (const note of pitched.get(cue.pitch) ?? []) {
        if (cue.piece !== note.cue!.piece || tracks[cue.track]!.visits[cue.visit] !== note.visit) continue;
        // One that hasn't had its turn yet could still be held from the last time round, or the time before.
        const rounds = Math.max(cue.at < this.#done ? 0 : 1, Math.round((cue.at - note.began) / steps));
        const began = cue.at - rounds * steps, off = Math.abs(began - note.began);
        if (off >= NEAR && began + cue.length <= this.position) continue;
        near.push({ cue, began, note, far: off + Math.abs(cue.length - note.cue!.length) });
      }
    }
    for (const { note, cue, began } of near.toSorted((a, b) => a.far - b.far)) {
      if (found.has(note) || [...found.values()].some((each) => each.cue === cue && each.began === began)) {
        continue;
      }
      found.set(note, { cue, began });
    }
    return found;
  }

  /**
   * The channel for each track. It goes with the notes sounding on it, so when one visit gets a mix of its
   * own, what you're hearing glides there and the other visits get another. The latest note decides.
   */
  #carry(notes: readonly Note[], wanted: ReadonlyMap<string, string>): Map<string, Channel> {
    const goes = new Map<Channel, string>();
    for (const { channel, visit } of notes.toSorted((a, b) => a.order - b.order)) {
      const to = wanted.get(visit);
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
        // A strip that's already sounding turns it up from nothing.
        const level = new Setting(bus.settled(around) ? undefined : 0);
        level.set(send.level);
        kept.push({ to, level, wanted: send });
      }
      bus.sends = kept;
    });
    const gone = before.filter((each) => !buses.includes(each) && !each.settled(around));
    for (const bus of gone) bus.id = null;
    this.#strips = buses;
    this.#buses = inOrder([...buses, ...gone]);
    return buses;
  }

  /** Move to a step, with everything from there on still to come. */
  #move(step: number): void {
    this.position = step;
    this.#done = step - 1e-9;
    this.#cursor = this.#next();
  }
  /** Go on with a note as a new plan has it. If that changes when it ends, hold it for as long as is left. */
  #settle(note: Note, { cue, began }: Place, newSpeed: boolean): void {
    const moved = newSpeed || began !== note.began || cue.length !== note.cue!.length;
    note.cue = cue;
    note.began = began;
    if (moved) note.voice.hold((began + cue.length - this.position) * this.#around.step);
  }

  /** Be this many steps earlier, with everything that has happened as long ago as it was. */
  #comeRound(steps: number): void {
    this.position -= steps;
    this.#done -= steps;
    for (const note of this.#notes) note.began -= steps;
  }
  /** The first note that hasn't had its turn. */
  #next(): number {
    return firstFrom(this.#plan.cues, this.#done);
  }

  /** Stop playing, and let what's sounding ring out. What you're holding down is yours to let go of. */
  #stop(): void {
    if (this.playing) this.#held = true;
    this.playing = false;
    this.#letGo();
  }

  #letGo(): void {
    for (const { voice, key } of this.#notes) if (voice.active && key === null) voice.release();
  }

  /** Stop everything, echoes and all. */
  #silence(): void {
    for (const { voice } of this.#notes) voice.stop();
    for (const channel of this.#channels) {
      channel.chain.clear();
      channel.level.land();
      channel.rest = 0;
      channel.quiet = Infinity;
    }
    for (const bus of this.#buses) {
      bus.chain.clear();
      bus.land();
      bus.quiet = Infinity;
    }
    this.#rest.left = this.#last.left;
    this.#rest.right = this.#last.right;
  }
  /** Stop a note where it is. Its channel fades it out too fast to hear, and without a click. */
  #end({ voice, channel }: Note): void {
    channel.rest += voice.last;
    voice.stop();
  }

  #start(
    patch: Patch,
    { pitch, force }: { pitch: number; force: number },
    gate: number,
    channel: Channel,
    visit = "",
    cue: Cue | null = null,
  ): Note {
    let note = this.#notes.find(({ voice }) => !voice.active);
    if (!note) {
      note = this.#notes.reduce((least, each) => each.voice.worth < least.voice.worth ? each : least);
      this.#end(note);
    }
    note.voice.start(patch, pitch, force, gate);
    channel.quiet = 0;
    note.channel = channel;
    note.visit = visit;
    note.cue = cue;
    note.key = null;
    note.down = false;
    note.began = cue?.at ?? 0;
    note.gone = false;
    note.order = this.#started++;
    return note;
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
    const perSample = 1 / this.#around.step;
    const { cues, tracks, steps } = this.#plan;
    if (this.position >= steps - perSample / 2) {
      if (!this.#loop) {
        this.#stop();
        this.#move(0);
        return most;
      }
      this.#comeRound(steps);
      this.position = Math.max(0, this.position);
      this.#cursor = 0;
    }
    this.#done = this.position + perSample / 2;
    while (this.#cursor < cues.length && cues[this.#cursor]!.at < this.#done) {
      const cue = cues[this.#cursor++]!;
      const { sound, visits } = tracks[cue.track]!, patch = this.#kits[sound]?.[cue.piece];
      const channel = this.#tracks[cue.track]!;
      if (patch) this.#start(patch, cue, cue.length / perSample, channel, visits[cue.visit], cue);
    }
    const next = this.#cursor < cues.length ? cues[this.#cursor]!.at : steps;
    const count = Math.max(1, Math.min(most, Math.round((next - this.position) / perSample)));
    this.position += count * perSample;
    return count;
  }

  /** Let every shape that's playing move what it moves. A strip that's gone stays as it was. */
  #ride(): void {
    if (this.#held) this.#held = this.ringing;
    if (!this.#held) liftsAt(this.#plan, this.position, this.#lifts);
    for (const bus of this.#strips) bus.ride(this.#lifts);
  }

  /** Whether anything that has come in is still dying away. */
  get ringing(): boolean {
    const around = this.#around;
    return this.#channels.some((each) => !each.settled(around)) ||
      this.#buses.some((each) => !each.settled(around));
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
    for (const { voice, channel, gone } of this.#notes) {
      if (!voice.active) continue;
      const { out } = voice, sound = voice.patch!.of, { strip } = channel;
      voice.render(count, this.#lifts);
      if (!sane(out, count)) {
        voice.stop();
        continue;
      }
      channel.quiet = 0;
      for (let n = 0; n < count; n++) strip[n]! += out[n]!;
      for (const ear of this.#ears) {
        if (gone || !ear.hears.includes(sound)) continue;
        ear.heard = true;
        for (let n = 0; n < count; n++) ear.strip[n]! += out[n]!;
      }
    }
    for (const channel of this.#channels) {
      const { level, strip } = channel;
      if (channel.settled(around)) {
        level.land();
        channel.chain.wait(count, around);
        continue;
      }
      level.aim(glide, count);
      for (let n = 0; n < count; n++) {
        strip[n]! += channel.rest;
        channel.rest *= this.#restFade;
      }
      channel.chain.run(channel.sides, count, glide, around);
      channel.out?.add(strip, level, count);
      strip.fill(0, 0, count);
      channel.quiet += count;
      if (channel.settled(around)) channel.rest = 0;
    }
    for (const bus of this.#buses) this.#pass(bus, left, right, from, count, glide, around);
    this.#level.set(this.#plan.level);
    this.#level.aim(glide, count);
    const rest = this.#rest, loudest = this.#loudest;
    for (let i = from; i < from + count; i++) {
      this.#level.now += this.#level.step;
      left[i] = left[i]! * this.#level.now + rest.left;
      right[i] = right[i]! * this.#level.now + rest.right;
      rest.left *= this.#restFade;
      rest.right *= this.#restFade;
    }
    if (!sane(left, count, from) || !sane(right, count, from)) {
      left.fill(0, from, from + count);
      right.fill(0, from, from + count);
    }
    for (let i = from; i < from + count; i++) {
      loudest.left = Math.max(loudest.left, Math.abs(left[i]!));
      loudest.right = Math.max(loudest.right, Math.abs(right[i]!));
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
    if (bus.settled(around)) {
      bus.chain.wait(count, around);
      bus.land();
      return;
    }
    toLeft.aim(glide, count);
    toRight.aim(glide, count);
    direct.aim(glide, count);
    for (const { level } of sends) level.aim(glide, count);
    bus.chain.run(bus.sides, count, glide, around);
    for (let n = 0; n < count; n++) {
      a[n]! *= toLeft.now += toLeft.step;
      b[n]! *= toRight.now += toRight.step;
    }
    // Turning it up can be what takes it too far.
    if (!sane(a, count) || !sane(b, count)) {
      a.fill(0, 0, count);
      b.fill(0, 0, count);
    }
    let { peakLeft, peakRight } = bus;
    for (let n = 0; n < count; n++) {
      direct.now += direct.step;
      left[from + n]! += a[n]! * direct.now;
      right[from + n]! += b[n]! * direct.now;
      peakLeft = Math.max(peakLeft, Math.abs(a[n]!));
      peakRight = Math.max(peakRight, Math.abs(b[n]!));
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
  }
}
