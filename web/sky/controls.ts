// The sliders the ring you're at offers, for what a hand on the ring can't show.
import { changePart, setOctave } from "../song/edit.ts";
import { changeMaking, setLayer } from "../song/making.ts";
import { changeEffect } from "../song/effects.ts";
import { setMove } from "../song/shaping.ts";
import { setSwing, swingOf } from "../song/swing.ts";
import {
  type Chords,
  type Drive,
  type Filter,
  find,
  isPlayed,
  limits,
  partOn,
  type Phrase,
  playedBy,
  type Section,
  type Shape,
  type Song,
  type Sound,
  type Wave,
} from "../song/model.ts";
import { CORE } from "./seats.ts";
import type { Look } from "./look.ts";

export interface Slider {
  readonly name: string;
  readonly range: readonly [low: number, high: number, step: number];
  readonly value: number;
  readonly show: (value: number) => string;
  readonly set: (song: Song, value: number) => Song;
}

const percent = (value: number) => `${Math.round(value * 100)}`;
/** To one place, and without it when it's whole. */
const decimal = (value: number) => String(Math.round(value * 10) / 10 || 0).replace("-", "−");
/** The bottom of a level in dB, where it's off. */
const QUIETEST = -40;

export function controls(song: Song, look: Look): Slider[] {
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
    default:
      return [];
  }
}

function octave({ id, octave }: Phrase | Chords): Slider {
  return {
    name: "Octave",
    range: [-3, 3, 1],
    value: octave,
    show: (value) => value > 0 ? `+${value}` : String(value),
    set: (song, octave) => setOctave(song, id, octave),
  };
}

function swing(value: number, set: Slider["set"]): Slider {
  return {
    name: "Swing",
    range: [...limits.swing, 0.01],
    value,
    show: (value) => value ? percent(value) : "straight",
    set,
  };
}

function ofSong({ swing: late, level, room, echo }: Song): Slider[] {
  return [
    swing(late, (song, swing) => ({ ...song, swing })),
    {
      name: "Level",
      range: [0, 1, 0.01],
      value: level,
      show: percent,
      set: (song, level) => ({ ...song, level }),
    },
    {
      name: "Room",
      range: [0.3, 8, 0.1],
      value: room,
      show: (value) => `${value.toFixed(1)} s`,
      set: (song, room) => ({ ...song, room }),
    },
    {
      name: "Echo",
      range: [1, 8, 1],
      value: echo,
      show: (value) => `${value} ${value === 1 ? "step" : "steps"}`,
      set: (song, echo) => ({ ...song, echo }),
    },
  ];
}

/** A part's mix, everywhere or on the visit you've chosen. */
function ofPart(song: Song, section: Section, index: number, visit?: number): Slider[] {
  const written = section.parts[index];
  if (!written) return [];
  const part = partOn(written, visit === undefined ? undefined : song.visits[visit]);
  // A shape has nothing of its own to hear, so there's nothing to mix.
  if (!playedBy(part).some((id) => isPlayed(find(song, id)!))) return [];
  const share = (name: string, key: "level" | "room" | "echo"): Slider => ({
    name,
    range: [0, 1, 0.01],
    value: part[key],
    show: percent,
    set: (song, value) => changePart(song, section.id, part.id, { [key]: value }, visit),
  });
  return [
    share("Level", "level"),
    {
      name: "Side",
      range: [-1, 1, 0.02],
      value: part.side,
      show: (value) =>
        Math.abs(value) < 0.02 ? "middle" : `${percent(Math.abs(value))} ${value < 0 ? "left" : "right"}`,
      set: (song, side) => changePart(song, section.id, part.id, { side }, visit),
    },
    share("Room", "room"),
    share("Echo", "echo"),
  ];
}

/** How far a shape takes each thing it moves. */
function ofShape(song: Song, { id, moves }: Shape): Slider[] {
  return moves.map(({ of, by }) => {
    const { kind, name } = find(song, of)!, sign = (value: number) => value > 0 ? "+" : "";
    return {
      name,
      range: kind === "filter" ? [-6, 6, 0.1] : [-24, 24, 1],
      value: by,
      show: (value) =>
        `${sign(value)}${kind === "filter" ? `${value.toFixed(1)} oct` : `${value} semitones`}`,
      set: (song, value) => setMove(song, id, of, value),
    };
  });
}

/** How much a sound has of each thing you hear in it. */
function ofSound(song: Song, { id, hears }: Sound): Slider[] {
  return hears.map(({ of, level }) => ({
    name: find(song, of)!.name,
    range: [0, 1, 0.01],
    value: level,
    show: percent,
    set: (song, level) => setLayer(song, id, of, level),
  }));
}

function ofWave({ id, cents, shake, bend }: Wave): Slider[] {
  const set = (change: Partial<Wave>) => (song: Song) => changeMaking(song, id, "wave", change);
  const sliders: Slider[] = [{
    name: "Tune",
    range: [-50, 50, 1],
    value: cents,
    show: (value) => `${Math.round(value)} cents`,
    set: (song, cents) => set({ cents })(song),
  }];
  if (shake) {
    sliders.push({
      name: "Shake",
      range: [0, 8, 0.1],
      value: shake.depth,
      show: (value) => value.toFixed(1),
      set: (song, depth) => set({ shake: { ...shake, depth } })(song),
    });
  }
  if (bend) {
    sliders.push({
      name: "Bend",
      range: [-24, 48, 1],
      value: bend.semitones,
      show: (value) => `${value} semitones`,
      set: (song, semitones) => set({ bend: { ...bend, semitones } })(song),
    });
  }
  return sliders;
}

function ofDrive({ id, push, edge, level }: Drive): Slider[] {
  return [
    {
      name: "Push",
      range: [...limits.push, 0.5],
      value: push,
      show: (value) => `+${decimal(value)} dB`,
      set: (song, push) => changeEffect(song, id, { push }),
    },
    {
      name: "Edge",
      range: [0, 1, 0.01],
      value: edge,
      show: (value) => value < 0.005 ? "soft" : value > 0.995 ? "hard" : percent(value),
      set: (song, edge) => changeEffect(song, id, { edge }),
    },
    {
      name: "Level",
      range: [QUIETEST, 0, 0.5],
      value: Math.max(QUIETEST, 20 * Math.log10(level)),
      show: (value) => value <= QUIETEST ? "silent" : `${decimal(value)} dB`,
      set: (song, value) => changeEffect(song, id, { level: value <= QUIETEST ? 0 : 10 ** (value / 20) }),
    },
  ];
}

function ofFilter({ id, peak, track, touch, sweep }: Filter): Slider[] {
  const set = (change: Partial<Filter>) => (song: Song) => changeMaking(song, id, "filter", change);
  const sliders: Slider[] = [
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
    sliders.push({
      name: "Sweep",
      range: [-4, 6, 0.1],
      value: sweep.octaves,
      show: (value) => `${value.toFixed(1)} oct`,
      set: (song, octaves) => set({ sweep: { ...sweep, octaves } })(song),
    });
  }
  return sliders;
}
