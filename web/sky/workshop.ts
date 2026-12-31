// What the compass offers inside a sound: what it could be made from, what else
// could use the same piece, and how to give something a copy of its own.
import type { Choice, Desk, Option } from "../desk.ts";
import {
  addFilter,
  addInside,
  addMover,
  addNoise,
  addShaker,
  addWave,
  changeMaking,
  moves,
  setSound,
  share,
  unshare,
} from "../song/making.ts";
import {
  type Filter,
  find,
  get,
  type Id,
  isMaterial,
  kept,
  type Kit,
  type Making,
  needs,
  type Played,
  type Song,
  type Sound,
  soundOf,
  soundsOf,
  users,
  type Wave,
  type WaveShape,
} from "../song/model.ts";
import { ownSound } from "../song/edit.ts";
import { patchOf } from "../song/patch.ts";
import { pitch } from "../song/pitch.ts";
import { heardOn } from "../song/mixing.ts";
import { byItself, firstThrough, heads } from "../song/play.ts";
import { addShape, couldBeMovedBy, outlet, wireTo } from "../song/shaping.ts";
import { type Preset, presets } from "../song/sounds.ts";
import { type Compass, MANY, rings } from "./choices.ts";

const shapes: Readonly<Record<WaveShape, string>> = {
  sine: "Sine",
  triangle: "Triangle",
  saw: "Saw",
  square: "Square",
};
const passes: Readonly<Record<Filter["pass"], string>> = {
  low: "Low filter",
  band: "Band filter",
  high: "High filter",
};
const keysOf = <K extends string>(names: Readonly<Record<K, string>>) => Object.keys(names) as K[];

export function workshop(desk: Desk, thing: Sound | Kit | Making): Compass {
  switch (thing.kind) {
    case "sound":
      return sound(desk, thing);
    case "kit":
      return { ...back(desk, thing.id), ...split(desk, thing) };
    case "wave":
      return wave(desk, thing);
    case "filter":
      return filter(desk, thing);
    case "envelope":
      return {
        ...back(desk, thing.id),
        ...elsewhere(desk, thing),
        ...split(desk, thing),
        ...movement(desk, thing.id),
      };
    case "noise":
      return { ...back(desk, thing.id), ...elsewhere(desk, thing), ...split(desk, thing) };
  }
}

function sound(desk: Desk, thing: Sound): Compass {
  const { song } = desk.book, { id } = thing;
  // The one it still is, untouched, wouldn't be another.
  const now = JSON.stringify(patchOf(song, id));
  const same = (preset: Preset) => JSON.stringify(patchOf(preset, preset.things[0]!.id)) === now;
  const added = (label: string, made: { song: Song; id: Id }) => ({ label, song: made.song, shows: made.id });
  return {
    ...back(desk, id),
    ...split(desk, thing),
    up: {
      label: "Add to it",
      asks: "What should it have more of?",
      choices: () =>
        rings([
          ...keysOf(shapes).map((shape) => () => added(shapes[shape], addWave(song, id, shape))),
          () => added("Noise", addNoise(song, id)),
          () => added("A sound inside", addInside(song, id)),
          ...keysOf(passes).map((pass) => () => added(passes[pass], addFilter(song, id, pass))),
          ...[outlet(song, id) ?? []].flat().map((piece) => () => drawn(toMove(song, piece), song, piece)),
        ]),
    },
    right: {
      label: "Another sound",
      asks: "Which sound should it start from?",
      choices: () =>
        rings(
          presets.filter((each) => !same(each)).map((each) => () => ({
            label: each.name,
            song: setSound(song, id, each),
            shows: id,
          })),
        ),
    },
  };
}

const toMove = (song: Song, id: Id) => `A shape to ${find(song, id)?.kind === "filter" ? "open" : "bend"} it`;

/** Put a piece under a shape: one you draw, or one that already plays when it does. */
function shaped(desk: Desk, id: Id): Option {
  const { song } = desk.book, label = toMove(song, id), ready = playing(song, id);
  if (!ready.length) return { label, act: () => desk.make((song) => addShape(song, id)) };
  return {
    label,
    asks: "Which shape should it follow?",
    choices: () => rings([() => drawn("One you draw", song, id), ...ready]),
  };
}
function playing(song: Song, id: Id): (() => Choice)[] {
  return couldBeMovedBy(song, id).slice(0, MANY).map((each) => () => ({
    label: each.name,
    song: wireTo(song, each.id, id),
    shows: each.id,
  }));
}

/** A new shape that moves something. You go to it, because the next thing is to draw. */
function drawn(label: string, song: Song, of: Id): Choice {
  const made = addShape(song, of);
  return { label, song: made.song, shows: made.id, goes: made.id };
}

function wave(desk: Desk, thing: Wave): Compass {
  const { song } = desk.book, { id } = thing;
  const shaken: Option = {
    label: "Shake it",
    asks: "How fast should it shake, against the note?",
    choices: () =>
      rings([0.5, 1, 2, 3, 5, 7].map((ratio) => () => {
        const made = addShaker(song, id, ratio);
        return {
          label: ratio === 1 ? "The same" : ratio < 1 ? "Half" : `${ratio} times`,
          song: made.song,
          shows: id,
        };
      })),
  };
  return {
    ...back(desk, id),
    ...elsewhere(desk, thing),
    left: thing.shake ? shaped(desk, id) : shaken,
    ...split(desk, thing),
    up: {
      label: "Another wave",
      asks: "What shape should it be?",
      choices: () =>
        rings(
          keysOf(shapes).filter((shape) => shape !== thing.shape).map((shape) => () => ({
            label: shapes[shape],
            song: changeMaking(song, id, "wave", { shape }),
            shows: id,
          })),
        ),
    },
  };
}

function filter(desk: Desk, thing: Filter): Compass {
  const { song } = desk.book, { id } = thing;
  return {
    ...back(desk, id),
    ...elsewhere(desk, thing),
    left: thing.sweep ? shaped(desk, id) : {
      label: "Something to open it",
      asks: "Should it open with each note, or over the music?",
      choices: () =>
        rings([
          () => {
            const made = addMover(song, id);
            return { label: "An envelope, each note", song: made.song, shows: made.id, goes: made.id };
          },
          () => drawn("A shape you draw", song, id),
          ...playing(song, id),
        ]),
    },
    ...split(desk, thing),
    up: {
      label: "Another kind",
      asks: "What should it let through?",
      choices: () =>
        rings(
          keysOf(passes).filter((pass) => pass !== thing.pass).map((pass) => () => ({
            label: passes[pass],
            song: changeMaking(song, id, "filter", { pass }),
            shows: id,
          })),
        ),
    },
  };
}

/** What else in the same sounds an envelope could move. */
function movement({ book: { song } }: Desk, id: Id): Compass {
  const around = [
    ...new Set(soundsOf(song, id).flatMap((sound) => [...needs(song, sound), ...kept(song, sound)])),
  ];
  const still = around.map((each) => find(song, each)!).filter((each) =>
    each.kind === "filter" && each.sweep?.by !== id || each.kind === "wave" && each.bend?.by !== id
  );
  if (!still.length) return {};
  return {
    up: {
      label: "Move something",
      asks: "What should it move as well?",
      choices: () =>
        rings(still.map((each) => () => ({
          label: `${each.kind === "filter" ? "Open" : "Bend"} ${each.name}`,
          song: moves(song, id, each.id),
          shows: each.id,
        }))),
    },
  };
}

/** Other sounds that could use the very same piece. */
function elsewhere({ book: { song } }: Desk, thing: Making): Compass {
  const has = new Set(soundsOf(song, thing.id));
  const others = song.things.filter((each) => each.kind === "sound" && !has.has(each.id));
  if (!others.length) return {};
  return {
    right: {
      label: "Use it in",
      asks: "Which sound should share it?",
      choices: () =>
        rings(others.map((each) => () => ({
          label: each.name,
          song: share(song, thing.id, each.id),
          shows: each.id,
        }))),
    },
  };
}

/** Whatever is shared can be given a copy of its own, wherever it's used. */
function split({ book: { song } }: Desk, thing: Sound | Kit | Making): Compass {
  const making = thing.kind !== "sound" && thing.kind !== "kit";
  const using = making ? soundsOf(song, thing.id) : users(song, thing.id);
  if (using.length < 2) return {};
  return {
    left: {
      label: "Split it off",
      asks: "Which one should have its own copy?",
      choices: () =>
        rings(using.map((user) => () => {
          const made = making ? unshare(song, thing.id, user) : ownSound(song, thing.id, user);
          return { label: find(song, user)!.name, song: made.song, shows: made.id, goes: made.id };
        })),
    },
  };
}

/** To what uses it. If you came from one of those, that's the one. */
function back(desk: Desk, id: Id): Compass {
  const { song } = desk.book, using = users(song, id), came = using.find((each) => each === desk.came);
  const to = came ?? using[0];
  if (!to) return {};
  return { down: { label: `${came ? "Back to" : "To"} ${find(song, to)!.name}`, act: () => desk.go(to) } };
}

/** Everything that plays through a sound, or through any sound that uses a piece. */
function players(song: Song, id: Id): Id[] {
  return [
    ...new Set(
      users(song, id).flatMap((user) => isMaterial(find(song, user)!) ? [user] : players(song, user)),
    ),
  ];
}

/** Play the home note through a sound, in the range of what uses it. A piece plays the first sound it's in. */
export function sample(desk: Desk, id: Id): void {
  const { song } = desk.book, { strip } = byItself(song, id);
  // Where sound comes out, you hear whatever comes out there first.
  if (strip) return sample(desk, soundOf(song, find(song, heardOn(song, strip.id)[0]!) as Played));
  const first = firstThrough(song, id)?.of;
  const sound = first || find(song, id)?.kind === "kit" ? id : soundsOf(song, id)[0];
  if (!sound) return;
  const tuned = first?.kind === "follow" ? get(song, first.phrase, "phrase") : first;
  const player = tuned ?? find(song, players(song, sound)[0] ?? "");
  const home = player?.kind === "phrase" || player?.kind === "chords" ? pitch(song, 0, player.octave) : 60;
  desk.hear(sound, [home], 0.75);
}

/** Whether a thing is part of what's playing at this moment. */
export function sounding({ book: { song }, player }: Desk, id: Id): boolean {
  if (!player.playing) return false;
  const now = heads(song, player.what, player.position).all;
  return now.has(id) || players(song, id).some((each) => now.has(each));
}

/** The sound a material plays through, or the sound itself. */
export function voiceOf(song: Song, id: Id): Id | undefined {
  const thing = find(song, id);
  switch (thing?.kind) {
    case "follow":
      return get(song, thing.phrase, "phrase").sound;
    case "phrase":
    case "chords":
    case "beat":
      return thing.sound;
    case "sound":
    case "kit":
      return id;
    case "drive":
    case "compressor": {
      const first = firstThrough(song, id);
      return first && soundOf(song, first.of);
    }
    default:
      return undefined;
  }
}
