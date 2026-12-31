// What you can set on the ring you're at, for what a hand on it can't show.
import { changePart, setOctave } from "../song/edit.ts";
import { changeMaking, setLayer } from "../song/making.ts";
import { changeEffect } from "../song/effects.ts";
import { changeStrip, sendTo } from "../song/mixing.ts";
import { reach, setMove } from "../song/shaping.ts";
import { LOUDEST, QUIETEST } from "../song/fader.ts";
import { setSwing, swingOf } from "../song/swing.ts";
import {
  type Chords,
  type Compressor,
  type Drive,
  type Echo,
  type Filter,
  find,
  type Id,
  isPlayed,
  limits,
  partOn,
  type Phrase,
  playedBy,
  type Room,
  type Section,
  type Shape,
  type Song,
  type Sound,
  type Strip,
  type Wave,
} from "../song/model.ts";
import { CORE } from "./seats.ts";
import type { Look } from "./look.ts";

export interface Control {
  readonly name: string;
  /** What it changes, when that isn't the ring you're at. */
  readonly of?: Id;
  readonly range: readonly [low: number, high: number, step: number];
  readonly value: number;
  /** Where nothing happens, when that isn't the low end. */
  readonly from?: number;
  readonly show: (value: number) => string;
  readonly set: (song: Song, value: number) => Song;
}

const percent = (value: number) => `${Math.round(value * 100)}`;
/** To one place, and without it when it's whole. */
const decimal = (value: number) => String(Math.round(value * 10) / 10 || 0).replace("-", "−");

export function controls(song: Song, look: Look): Control[] {
  if (look.near === CORE) return ofSong(song);
  const thing = look.near ? find(song, look.near) : undefined;
  switch (thing?.kind) {
    case "phrase":
      return [octave(thing), swing(swingOf(song, thing), (song, value) => setSwing(song, thing.id, value))];
    case "chords":
      return [octave(thing)];
    case "beat":
      return [swing(swingOf(song, thing), (song, value) => setSwing(song, thing.id, value))];
    case "shape":
      return ofShape(song, thing);
    case "section":
      return look.item === null ? [] : ofPart(song, thing, look.item, look.visit ?? undefined);
    case "sound":
      return ofSound(song, thing);
    case "wave":
      return ofWave(thing);
    case "filter":
      return ofFilter(thing);
    case "drive":
      return ofDrive(thing);
    case "compressor":
      return ofCompressor(thing);
    case "room":
      return ofRoom(thing);
    case "echo":
      return ofEcho(thing);
    case "strip":
      return ofStrip(song, thing);
    case "follow":
    case "kit":
    case "noise":
    case "envelope":
    case undefined:
      return [];
  }
}

function octave({ id, octave }: Phrase | Chords): Control {
  return {
    name: "Octave",
    range: [-3, 3, 1],
    from: 0,
    value: octave,
    show: (value) => value > 0 ? `+${value}` : String(value),
    set: (song, octave) => setOctave(song, id, octave),
  };
}

function swing(value: number, set: Control["set"]): Control {
  return {
    name: "Swing",
    range: [...limits.swing, 0.01],
    value,
    show: (value) => value ? percent(value) : "straight",
    set,
  };
}

/** A level in dB. All the way down is off. */
function loudness(name: string, level: number, set: (song: Song, level: number) => Song): Control {
  return {
    name,
    range: [QUIETEST, LOUDEST, 0.5],
    value: Math.max(QUIETEST, 20 * Math.log10(level)),
    show: (value) => value <= QUIETEST ? "off" : `${value > 0 ? "+" : ""}${decimal(value)} dB`,
    set: (song, value) => set(song, value <= QUIETEST ? 0 : 10 ** (value / 20)),
  };
}

function ofSong({ swing: late, level }: Song): Control[] {
  return [
    swing(late, (song, swing) => ({ ...song, swing })),
    loudness("Level", level, (song, level) => ({ ...song, level })),
  ];
}

/** Where an instrument sits, and how much of it goes to each return. */
function ofStrip(song: Song, { id, level, side, sends }: Strip): Control[] {
  return [
    loudness("Level", level, (song, level) => changeStrip(song, id, { level })),
    {
      name: "Side",
      range: [-1, 1, 0.02],
      from: 0,
      value: side,
      show: (value) =>
        Math.abs(value) < 0.02 ? "middle" : `${percent(Math.abs(value))}% ${value < 0 ? "left" : "right"}`,
      set: (song, side) => changeStrip(song, id, { side }),
    },
    ...sends.map(({ to, level }) => ({
      ...loudness(find(song, to)!.name, level, (song, level) => sendTo(song, id, to, level)),
      of: to,
    })),
  ];
}

function ofCompressor({ id, over, ratio, attack, release, gain }: Compressor): Control[] {
  const set = (change: (value: number) => Partial<Compressor>) => (song: Song, value: number) =>
    changeEffect(song, id, "compressor", change(value));
  // Times are spread so that twice as long is always as far along.
  const time = (
    name: string,
    seconds: number,
    [low, high]: readonly [number, number],
    to: (s: number) => Partial<Compressor>,
  ) => ({
    name,
    range: [Math.log2(low), Math.log2(high), 0.05] as const,
    value: Math.log2(seconds),
    show: (value: number) => {
      const ms = 1000 * 2 ** value;
      return `${ms < 10 ? decimal(ms) : Math.round(ms)} ms`;
    },
    set: set((value) => to(2 ** value)),
  });
  return [
    {
      name: "Start",
      range: [...limits.over, 0.5],
      value: over,
      show: (v) => `${decimal(v)} dB`,
      set: set((over) => ({ over })),
    },
    {
      name: "Ratio",
      range: [...limits.squeeze, 0.1],
      value: ratio,
      show: (v) => `${decimal(v)}:1`,
      set: set((ratio) => ({ ratio })),
    },
    time("Attack", attack, limits.attack, (attack) => ({ attack })),
    time("Release", release, limits.release, (release) => ({ release })),
    {
      name: "Gain",
      range: [...limits.gain, 0.5],
      value: gain,
      show: (v) => `+${decimal(v)} dB`,
      set: set((gain) => ({ gain })),
    },
  ];
}

function ofRoom({ id, seconds }: Room): Control[] {
  return [{
    name: "Lasts",
    range: [0.3, 8, 0.1],
    value: seconds,
    show: (value) => `${value.toFixed(1)} s`,
    set: (song, seconds) => changeEffect(song, id, "room", { seconds }),
  }];
}

function ofEcho({ id, steps, again }: Echo): Control[] {
  return [
    {
      name: "Every",
      range: [1, 8, 1],
      value: steps,
      show: (value) => `${value} ${value === 1 ? "step" : "steps"}`,
      set: (song, steps) => changeEffect(song, id, "echo", { steps }),
    },
    {
      name: "Again",
      range: [...limits.again, 0.01],
      value: again,
      show: percent,
      set: (song, again) => changeEffect(song, id, "echo", { again }),
    },
  ];
}

/** How much louder or quieter a part is than its strip has it, everywhere or on the visit you've chosen. */
function ofPart(song: Song, section: Section, index: number, visit?: number): Control[] {
  const written = section.parts[index];
  if (!written) return [];
  const part = partOn(written, visit === undefined ? undefined : song.visits[visit]);
  // A shape has nothing of its own to hear, so there's nothing to mix.
  if (!playedBy(part).some((id) => isPlayed(find(song, id)!))) return [];
  return [
    loudness("Level", part.level, (song, level) => changePart(song, section.id, part.id, { level }, visit)),
  ];
}

/** How far a shape takes each thing it moves. */
function ofShape(song: Song, { id, moves }: Shape): Control[] {
  return moves.map((move) => {
    const { kind, name } = find(song, move.of)!, far = reach(song, move);
    const sign = (value: number) => value > 0 ? "+" : value < 0 ? "−" : "";
    const size = (value: number) => {
      const by = Math.abs(value);
      if (kind === "filter") return `${by.toFixed(1)} oct`;
      if (kind === "wave") return `${decimal(by)} semitones`;
      return move.dial === "side" ? `${percent(by)}%` : `${decimal(by)} dB`;
    };
    const { dial } = move;
    return {
      name: dial === "side"
        ? `${name} side`
        : dial === "level" && kind === "drive"
        ? `${name} level`
        : typeof dial === "object"
        ? `${name} to ${find(song, dial.sends)!.name}`
        : name,
      range: [-far, far, kind === "filter" ? 0.1 : dial === "side" ? 0.02 : 1] as const,
      of: move.of,
      value: move.by,
      from: 0,
      show: (value) => sign(value) + size(value),
      set: (song, value) => setMove(song, id, move, value),
    };
  });
}

/** How much a sound has of each thing you hear in it. */
function ofSound(song: Song, { id, hears }: Sound): Control[] {
  return hears.map(({ of, level }) => ({
    name: find(song, of)!.name,
    of,
    range: [0, 1, 0.01],
    value: level,
    show: percent,
    set: (song, level) => setLayer(song, id, of, level),
  }));
}

function ofWave({ id, cents, shake, bend }: Wave): Control[] {
  const set = (change: Partial<Wave>) => (song: Song) => changeMaking(song, id, "wave", change);
  const all: Control[] = [{
    name: "Tune",
    range: [-50, 50, 1],
    from: 0,
    value: cents,
    show: (value) => `${Math.round(value)} cents`,
    set: (song, cents) => set({ cents })(song),
  }];
  if (shake) {
    all.push({
      name: "Shake",
      range: [0, 8, 0.1],
      value: shake.depth,
      show: (value) => value.toFixed(1),
      set: (song, depth) => set({ shake: { ...shake, depth } })(song),
    });
  }
  if (bend) {
    all.push({
      name: "Bend",
      range: [-24, 48, 1],
      from: 0,
      value: bend.semitones,
      show: (value) => `${value} semitones`,
      set: (song, semitones) => set({ bend: { ...bend, semitones } })(song),
    });
  }
  return all;
}

function ofDrive({ id, push, edge, level }: Drive): Control[] {
  return [
    {
      name: "Push",
      range: [...limits.push, 0.5],
      value: push,
      show: (value) => `+${decimal(value)} dB`,
      set: (song, push) => changeEffect(song, id, "drive", { push }),
    },
    {
      name: "Edge",
      range: [0, 1, 0.01],
      value: edge,
      show: (value) => value < 0.005 ? "soft" : value > 0.995 ? "hard" : percent(value),
      set: (song, edge) => changeEffect(song, id, "drive", { edge }),
    },
    {
      name: "Level",
      range: [QUIETEST, 0, 0.5],
      value: Math.max(QUIETEST, 20 * Math.log10(level)),
      show: (value) => value <= QUIETEST ? "silent" : `${decimal(value)} dB`,
      set: (song, value) =>
        changeEffect(song, id, "drive", { level: value <= QUIETEST ? 0 : 10 ** (value / 20) }),
    },
  ];
}

function ofFilter({ id, peak, track, touch, sweep }: Filter): Control[] {
  const set = (change: Partial<Filter>) => (song: Song) => changeMaking(song, id, "filter", change);
  const all: Control[] = [
    {
      name: "Edge",
      range: [0, 1, 0.01],
      value: peak,
      show: percent,
      set: (song, peak) => set({ peak })(song),
    },
    {
      name: "Higher notes",
      range: [0, 1, 0.01],
      value: track,
      show: (value) => value < 0.005 ? "the same" : percent(value),
      set: (song, track) => set({ track })(song),
    },
    {
      name: "Harder notes",
      range: [0, 6, 0.1],
      value: touch,
      show: (value) => value < 0.05 ? "the same" : `${value.toFixed(1)} oct`,
      set: (song, touch) => set({ touch })(song),
    },
  ];
  if (sweep) {
    all.push({
      name: "Sweep",
      range: [-4, 6, 0.1],
      from: 0,
      value: sweep.octaves,
      show: (value) => `${value.toFixed(1)} oct`,
      set: (song, octaves) => set({ sweep: { ...sweep, octaves } })(song),
    });
  }
  return all;
}
