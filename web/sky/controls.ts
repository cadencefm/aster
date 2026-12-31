// The sliders each open ring offers, for what a hand on the ring can't show.
import { changeStage, mixPart, setOctave } from "../song/edit.ts";
import { find, type Section, type Song, type Sound } from "../song/model.ts";
import { handles } from "../song/sounds.ts";
import { SCORE } from "./layout.ts";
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
  if (look.open === SCORE) return ofSong(song);
  const thing = look.open ? find(song, look.open) : undefined;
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
      return ofSound(thing, look.piece);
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

/** A sound offers what its own stages have, so a kick shows its drop and a bell its bite. */
function ofSound(sound: Sound, piece: number): Slider[] {
  const { patch } = sound.pieces[piece]!;
  const sliders: Slider[] = [];
  patch.stages.forEach((stage, index) => {
    if (stage.kind === "wave") {
      const { shake, bend } = stage;
      const set = (change: Partial<typeof stage>) => (song: Song) =>
        changeStage(song, sound.id, piece, index, "wave", change);
      if (shake) {
        sliders.push({
          name: "Bite",
          range: [0, 8, 0.1],
          value: shake.depth,
          show: (value) => value.toFixed(1),
          set: (song, depth) => set({ shake: { ...shake, depth } })(song),
        });
      }
      if (bend) {
        sliders.push({
          name: "Drop",
          range: [0, 48, 1],
          value: bend.semitones,
          show: (value) => `${value} semitones`,
          set: (song, semitones) => set({ bend: { ...bend, semitones } })(song),
        });
      }
    }
    if (stage.kind === "filter" && index === handles(patch).filter) {
      const { sweep } = stage;
      sliders.push({
        name: "Edge",
        range: [0, 1, 0.01],
        value: stage.peak,
        show: percent,
        set: (song, peak) => changeStage(song, sound.id, piece, index, "filter", { peak }),
      });
      if (sweep) {
        sliders.push({
          name: "Sweep",
          range: [-4, 6, 0.1],
          value: sweep.octaves,
          show: (value) => `${value.toFixed(1)} octaves`,
          set: (song, octaves) =>
            changeStage(song, sound.id, piece, index, "filter", { sweep: { ...sweep, octaves } }),
        });
      }
    }
  });
  return sliders;
}
