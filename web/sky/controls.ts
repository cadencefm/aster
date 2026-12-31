// The sliders the ring you're at offers, for what a hand on the ring can't show.
import { mixPart, setOctave } from "../song/edit.ts";
import { changeMaking, setLayer } from "../song/making.ts";
import { type Filter, find, type Section, type Song, type Sound, type Wave } from "../song/model.ts";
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

export function controls(song: Song, look: Look): Slider[] {
  if (look.near === CORE) return ofSong(song);
  const thing = look.near ? find(song, look.near) : undefined;
  switch (thing?.kind) {
    case "phrase":
    case "chords":
      return [{
        name: "Octave",
        range: [-3, 3, 1],
        value: thing.octave,
        show: (value) => value > 0 ? `+${value}` : String(value),
        set: (song, octave) => setOctave(song, thing.id, octave),
      }];
    case "section":
      return look.item === null ? [] : ofPart(thing, look.item);
    case "sound":
      return ofSound(song, thing);
    case "wave":
      return ofWave(thing);
    case "filter":
      return ofFilter(thing);
    default:
      return [];
  }
}

function ofSong({ level, room, echo }: Song): Slider[] {
  return [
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

function ofPart(section: Section, index: number): Slider[] {
  const part = section.parts[index];
  if (!part) return [];
  const share = (name: string, key: "level" | "room" | "echo"): Slider => ({
    name,
    range: [0, 1, 0.01],
    value: part[key],
    show: percent,
    set: (song, value) => mixPart(song, section.id, part.id, { [key]: value }),
  });
  return [
    share("Level", "level"),
    {
      name: "Side",
      range: [-1, 1, 0.02],
      value: part.side,
      show: (value) =>
        Math.abs(value) < 0.02 ? "middle" : `${percent(Math.abs(value))} ${value < 0 ? "left" : "right"}`,
      set: (song, side) => mixPart(song, section.id, part.id, { side }),
    },
    share("Room", "room"),
    share("Echo", "echo"),
  ];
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
