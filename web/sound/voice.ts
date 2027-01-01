// One sounding note. A voice runs its patch stage by stage, each into its own
// strip of samples. Nothing here allocates once the voices exist.
import { type Patch, type Stage, STAGES } from "../song/patch.ts";
import type { Tables } from "./tables.ts";
import { AWAY, fromDb } from "../song/decibels.ts";

export const BLOCK = 128;
/** Numbers a stage remembers between blocks. */
const MEMORY = 4;
/** Samples between updates of a filter's cutoff. It glides in between. */
const CHUNK = 16;
/** An envelope's fall and tail are the time to drop by 60 dB. */
const DROP = Math.log(fromDb(AWAY));
const SILENT = 1e-4;

/** How far each thing a shape moves is from where it rests, by its id in the song. */
type Lifts = ReadonlyMap<string, number>;
const still: Lifts = new Map();

const strips = Array.from({ length: STAGES }, () => new Float32Array(BLOCK));

const RISING = 0, FALLING = 1, ENDING = 2;

/** How hard a note is played, as a gain. */
function touchGain(force: number): number {
  return force ** 1.4;
}

export class Voice {
  patch: Patch | null = null;
  #loudness = 0;
  /** The sample it got to. */
  last = 0;
  readonly out = new Float32Array(BLOCK);
  readonly #rate: number;
  readonly #tables: Tables;
  readonly #memory = new Float64Array(STAGES * MEMORY);
  #pitch = 60;
  #hz = 261.6;
  #force = 1;
  /** How long it has been sounding, how long it was to be held, and how long until it lets go, in samples. */
  #age = 0;
  #held = 0;
  #gate = 0;
  #seed = 1;
  #ended = true;

  constructor(rate: number, tables: Tables, seed: number) {
    this.#rate = rate;
    this.#tables = tables;
    this.#seed = seed;
  }

  get active(): boolean {
    return !this.#ended;
  }

  /** How long ago it began, and how long after that it lets go or did, in seconds. */
  get life(): { readonly age: number; readonly held: number } {
    return { age: this.#age / this.#rate, held: (this.#age + this.#gate) / this.#rate };
  }

  start(patch: Patch, pitch: number, force: number, gate: number): void {
    this.patch = patch;
    this.#pitch = pitch;
    this.#hz = 440 * 2 ** ((pitch - 69) / 12);
    this.#force = force;
    this.#age = 0;
    this.#held = gate;
    this.#gate = Math.max(1, this.#left);
    this.#memory.fill(0);
    this.#ended = false;
    // Nobody has heard it yet.
    this.#loudness = Infinity;
    this.last = 0;
  }

  /**
   * How much you'd miss it. One that's still rising counts for as loud as it's going to be, and one you've
   * let go of for a tenth, because it's on its way out.
   */
  get worth(): number {
    let risen = 1;
    // Any of them can be what's holding it back: how loud it is, a sound inside it, or a filter that opens.
    this.patch!.stages.forEach(({ kind }, i) => {
      if (kind !== "envelope" || this.#memory[i * MEMORY + 1] !== RISING) return;
      risen = Math.min(risen, Math.max(this.#memory[i * MEMORY]!, SILENT));
    });
    return this.#loudness / risen / (this.#gate > 0 ? 1 : 10);
  }

  /** How long a ringing sound goes on by itself. One that holds lets go once it has risen and fallen. */
  #course({ stages }: Patch): number {
    const last = stages.at(-1)!, life = last.kind === "level" ? stages[last.by] : undefined;
    return life?.kind === "envelope" && life.hold >= SILENT ? (life.rise + life.fall) * this.#rate : Infinity;
  }

  /** How much longer until it lets go. One that rings by itself doesn't mind how long it was to be held. */
  get #left(): number {
    const patch = this.patch!;
    return Math.round((patch.rings ? this.#course(patch) : this.#held) - this.#age);
  }

  /** Hold on for this much longer. Once it's been let go, that can't be taken back. */
  hold(gate: number): void {
    this.#held = this.#age + gate;
    if (this.#gate > 0) this.#gate = Math.max(0, this.#left);
  }

  /** Go on as another version of the same sound. */
  retune(patch: Patch): void {
    this.patch = patch;
    if (this.#gate > 0) this.#gate = Math.max(0, this.#left);
  }

  /** Let go. The sound's own tail still plays out. */
  release(): void {
    this.#gate = Math.min(this.#gate, 0);
  }

  stop(): void {
    this.#ended = true;
    this.patch = null;
  }

  /** Fill `out` with the next samples. `lifts` is where shapes have got to by the end of them. */
  render(count: number, lifts: Lifts = still): void {
    const stages = this.patch!.stages;
    for (let index = 0; index < stages.length; index++) {
      const stage = stages[index]!;
      const strip = strips[index]!;
      const memory = index * MEMORY;
      switch (stage.kind) {
        case "envelope":
          this.#envelope(stage, strip, memory, count);
          break;
        case "wave":
          this.#wave(stage, strip, memory, count, lifts);
          break;
        case "noise":
          this.#noise(stage.level, strip, count);
          break;
        case "filter":
          this.#filter(stage, strip, memory, count, lifts);
          break;
        case "level":
          this.#level(stage, strip, count);
          break;
      }
    }
    const gain = touchGain(this.#force);
    const end = strips[stages.length - 1]!;
    let peak = 0;
    for (let n = 0; n < count; n++) {
      const value = this.out[n] = end[n]! * gain;
      if (value > peak) peak = value;
      else if (-value > peak) peak = -value;
    }
    this.#loudness = peak;
    this.last = this.out[count - 1]!;
    this.#gate -= count;
    this.#age += count;
    if (this.#over(stages, stages.length - 1, count)) this.stop();
  }

  /** Whether a stage has nothing more to say. A sound is over when its loudness has run out, or all its layers have. */
  #over(stages: readonly Stage[], index: number, count: number): boolean {
    const stage = stages[index]!;
    if (stage.kind === "level") {
      const life = stages[stage.by]!;
      if (
        life.kind === "envelope" && this.#memory[stage.by * MEMORY + 1] !== RISING &&
        strips[stage.by]![count - 1]! < SILENT && (this.#gate <= 0 || life.hold < SILENT)
      ) return true;
    } else if (stage.kind !== "filter" || Math.abs(strips[index]![count - 1]!) >= SILENT) return false;
    for (let i = 0; i < stage.hears.length; i++) {
      if (!this.#over(stages, stage.hears[i]!, count)) return false;
    }
    return true;
  }

  #envelope(stage: Extract<Stage, { kind: "envelope" }>, strip: Float32Array, memory: number, count: number) {
    let value = this.#memory[memory]!;
    let phase = this.#memory[memory + 1]!;
    const up = 1 / Math.max(1, stage.rise * this.#rate);
    const down = 1 - Math.exp(-DROP / (stage.fall * this.#rate));
    const away = 1 - Math.exp(-DROP / (stage.tail * this.#rate));
    const gate = this.#gate;
    for (let n = 0; n < count; n++) {
      if (n >= gate) phase = ENDING;
      if (phase === RISING) {
        value += up;
        if (value >= 1) {
          value = 1;
          phase = FALLING;
        }
      } else if (phase === FALLING) value += (stage.hold - value) * down;
      else value -= value * away;
      strip[n] = value;
    }
    this.#memory[memory] = value;
    this.#memory[memory + 1] = phase;
  }

  #wave(
    stage: Extract<Stage, { kind: "wave" }>,
    strip: Float32Array,
    memory: number,
    count: number,
    lifts: Lifts,
  ) {
    const lifted = 2 ** ((lifts.get(stage.of) ?? 0) / 12);
    const hz = this.#hz * stage.ratio * 2 ** (stage.cents / 1200) * lifted;
    const table = this.#tables.pick(stage.shape, stage.bend ? hz * 2 ** (stage.bend.semitones / 12) : hz);
    const size = table.length - 1;
    // It glides from where the shape had it. A new note starts where the shape is now.
    const goal = hz / this.#rate;
    let step = this.#memory[memory + 1]! || goal;
    const change = (goal - step) / count;
    this.#memory[memory + 1] = goal;
    const bend = stage.bend && strips[stage.bend.by]!;
    const shake = stage.shake && strips[stage.shake.by]!;
    const depth = (stage.shake?.depth ?? 0) / (2 * Math.PI);
    const semitones = (stage.bend?.semitones ?? 0) / 12;
    let phase = this.#memory[memory]!;
    for (let n = 0; n < count; n++) {
      let where = shake ? phase + shake[n]! * depth : phase;
      where = (where - Math.floor(where)) * size;
      const whole = where | 0;
      const a = table[whole]!;
      strip[n] = stage.level * (a + (table[whole + 1]! - a) * (where - whole));
      phase += bend ? step * 2 ** (bend[n]! * semitones) : step;
      step += change;
      if (phase >= 1) phase -= Math.floor(phase);
    }
    this.#memory[memory] = phase;
  }

  #noise(level: number, strip: Float32Array, count: number) {
    let seed = this.#seed;
    for (let n = 0; n < count; n++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      strip[n] = level * (seed / 2147483648);
    }
    this.#seed = seed;
  }

  // Zavalishin's state variable filter. It stays steady while the cutoff moves.
  #filter(
    stage: Extract<Stage, { kind: "filter" }>,
    strip: Float32Array,
    memory: number,
    count: number,
    lifts: Lifts,
  ) {
    const sweep = stage.sweep && strips[stage.sweep.by]!;
    const octaves = stage.sweep?.octaves ?? 0;
    const base = Math.log2(stage.cutoff) + stage.track * (this.#pitch - 60) / 12 +
      stage.touch * (this.#force - 0.7) + (lifts.get(stage.of) ?? 0);
    const top = Math.log2(this.#rate * 0.45);
    const damp = 2 * (1 - 0.94 * stage.peak);
    let low = this.#memory[memory]!, band = this.#memory[memory + 1]!;
    let now = this.#memory[memory + 2]!;
    for (let from = 0; from < count; from += CHUNK) {
      const to = Math.min(count, from + CHUNK);
      const goal = Math.min(top, Math.max(4.3, base + (sweep ? sweep[to - 1]! * octaves : 0)));
      if (now === 0) now = goal;
      const start = Math.tan(Math.PI * 2 ** now / this.#rate);
      now += (goal - now) * 0.6;
      const slope = (Math.tan(Math.PI * 2 ** now / this.#rate) - start) / (to - from);
      let g = start;
      for (let n = from; n < to; n++) {
        let input = 0;
        for (let i = 0; i < stage.hears.length; i++) input += strips[stage.hears[i]!]![n]!;
        g += slope;
        const high = (input - (damp + g) * band - low) / (1 + g * (g + damp));
        const mid = g * high + band;
        const bottom = g * mid + low;
        band = g * high + mid;
        low = g * mid + bottom;
        strip[n] = stage.pass === "low" ? bottom : stage.pass === "high" ? high : mid * damp;
      }
    }
    this.#memory[memory] = low;
    this.#memory[memory + 1] = band;
    this.#memory[memory + 2] = now;
  }

  #level(stage: Extract<Stage, { kind: "level" }>, strip: Float32Array, count: number) {
    const by = strips[stage.by]!;
    for (let n = 0; n < count; n++) {
      let input = 0;
      for (let i = 0; i < stage.hears.length; i++) input += strips[stage.hears[i]!]![n]!;
      strip[n] = input * by[n]! * stage.level;
    }
  }
}
