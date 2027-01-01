// Changing sounds and what they're made from. A sound points at its waves,
// filters and envelopes, so two sounds can use the same one, and a change to it
// reaches both.
import {
  clamp,
  type Envelope,
  type Filter,
  get,
  type Id,
  isMaking,
  kept,
  limits,
  needs,
  relinked,
  runsIn,
  type Song,
  type Sound,
  type Thing,
  users,
  type Wave,
  type WaveShape,
  wires,
} from "./model.ts";
import { stagesOf } from "./patch.ts";
import type { Preset } from "./sounds.ts";
import { stripFor } from "./mixing.ts";
import { add, addStrip, copyIn, type Made, named, prune, put } from "./things.ts";

export function addSound(song: Song, from: Preset): Made {
  return copyIn(song, from.things);
}

/** A copy of a sound or a kit with everything it keeps to itself. What it shares stays shared. */
export function copySound(song: Song, id: Id): Made {
  const made = copyIn(song, [id, ...kept(song, id)].map((each) => get(song, each)));
  const strip = stripFor(song, id);
  if (!strip) return made;
  // It comes out the same way, on a strip of its own.
  const { level, side, through, sends } = strip, { name } = get(made.song, made.id);
  return {
    song: addStrip(made.song, { level, side, through, sends, hears: [made.id] }, name).song,
    id: made.id,
  };
}

/** Make a wave go round another way. */
export const reshape = (song: Song, id: Id, shape: WaveShape): Song =>
  put(song, { ...get(song, id, "wave"), shape });

/** Have a filter let something else through. */
export const letThrough = (song: Song, id: Id, pass: Filter["pass"]): Song =>
  put(song, { ...get(song, id, "filter"), pass });

/** Start a sound over from another. Everything that played through it still does. */
export function setSound(song: Song, id: Id, from: Preset): Song {
  const at = song.things.findIndex((thing) => thing.id === id);
  const others = { ...song, things: song.things.toSpliced(at, 1) };
  const made = copyIn(others, from.things);
  const things = made.song.things.filter((thing) => thing.id !== made.id);
  const sound = { ...get(made.song, made.id, "sound"), id, name: named({ ...song, things }, from.name) };
  return roomy(prune({ ...song, things: things.toSpliced(at, 0, sound) }), id);
}

export function setLayer(song: Song, id: Id, of: Id, level: number): Song {
  const sound = get(song, id, "sound");
  return put(song, {
    ...sound,
    hears: sound.hears.map((each) => each.of === of ? { of, level: clamp(level, 0, 1) } : each),
  });
}

/** A voice only has room for so many stages, so no sound that runs this can grow past that. */
function roomy(song: Song, id: Id): Song {
  for (const each of runsIn(song, id)) {
    if (!stagesOf(song, each)) throw new Error(`${get(song, each).name} can't hold any more.`);
  }
  return song;
}

function layered(sound: Sound, of: Id): Sound {
  if (sound.hears.length >= limits.layers) throw new Error(`${sound.name} can't hold any more.`);
  // The new one sits with the others, and the loudest stays the loudest.
  const level = Math.min(...sound.hears.map((each) => each.level), 0.25);
  return { ...sound, hears: [...sound.hears, { of, level }] };
}

export function addWave(song: Song, id: Id, shape: WaveShape): Made {
  const sound = get(song, id, "sound");
  const made = add<Wave>(
    song,
    "wave",
    `${sound.name} ${shape}`,
    (id, name) => ({ kind: "wave", id, name, shape, ratio: 1, cents: 0 }),
  );
  return { song: roomy(put(made.song, layered(sound, made.id)), id), id: made.id };
}

export function addNoise(song: Song, id: Id): Made {
  const sound = get(song, id, "sound");
  const made = add(
    song,
    "noise",
    `${sound.name} noise`,
    (id, name) => ({ kind: "noise", id, name }) as const,
  );
  return { song: roomy(put(made.song, layered(sound, made.id)), id), id: made.id };
}

/** A sound of its own inside another, which fades by itself. It starts as a short click. */
export function addInside(song: Song, id: Id): Made {
  const sound = get(song, id, "sound"), name = `${sound.name} inside`;
  const made = copyIn(song, [
    {
      kind: "sound",
      id: "inside",
      name,
      hears: [{ of: "wave", level: 0.8 }],
      through: [],
      loudness: "loudness",
      rings: false,
    },
    { kind: "wave", id: "wave", name: `${name} wave`, shape: "sine", ratio: 4, cents: 0 },
    {
      kind: "envelope",
      id: "loudness",
      name: `${name} loudness`,
      rise: 0.001,
      fall: 0.06,
      hold: 0,
      tail: 0.06,
    },
  ]);
  return { song: roomy(put(made.song, layered(sound, made.id)), id), id: made.id };
}

const starts: Readonly<Record<Filter["pass"], number>> = { low: 1200, high: 300, band: 900 };

/** Another filter, after the ones a sound already goes through. */
export function addFilter(song: Song, id: Id, pass: Filter["pass"]): Made {
  const sound = get(song, id, "sound");
  const made = add<Filter>(
    song,
    "filter",
    `${sound.name} filter`,
    (id, name) => ({
      kind: "filter",
      id,
      name,
      pass,
      cutoff: starts[pass],
      peak: 0.15,
      track: 0.4,
      touch: 1,
    }),
  );
  const next = put(made.song, { ...sound, through: [...sound.through, made.id] });
  return { song: roomy(next, id), id: made.id };
}

/** An envelope can open a filter or bend a wave, and a wave can shake another. */
export function moves(song: Song, by: Id, onto: Id): Song {
  const mover = get(song, by), thing = get(song, onto);
  if (dependsOn(song, by, onto)) throw new Error(`${thing.name} is already part of ${mover.name}.`);
  let next: Song;
  if (mover.kind === "envelope" && thing.kind === "filter") {
    next = put(song, { ...thing, sweep: { by, octaves: thing.sweep?.octaves ?? 2 } });
  } else if (mover.kind === "envelope" && thing.kind === "wave") {
    next = put(song, { ...thing, bend: { by, semitones: thing.bend?.semitones ?? 12 } });
  } else if (mover.kind === "wave" && thing.kind === "wave") {
    next = put(song, { ...thing, shake: { depth: 1.5, ...thing.shake, by } });
  } else throw new Error(`${mover.name} can't move ${thing.name}.`);
  return roomy(prune(next), onto);
}

/** A new envelope for a filter or a wave, short enough to hear as a movement at the start of the note. */
export function addMover(song: Song, onto: Id): Made {
  const thing = get(song, onto);
  const made = add<Envelope>(
    song,
    "envelope",
    `${thing.name} opening`,
    (id, name) => ({ kind: "envelope", id, name, rise: 0.004, fall: 0.35, hold: 0.15, tail: 0.3 }),
  );
  return { song: moves(made.song, made.id, onto), id: made.id };
}

/** A new wave that shakes another. How many times faster it goes decides the colour. */
export function addShaker(song: Song, onto: Id, ratio: number): Made {
  const thing = get(song, onto, "wave");
  const made = add<Wave>(
    song,
    "wave",
    `${thing.name} shaker`,
    (id, name) => ({ kind: "wave", id, name, shape: "sine", ratio, cents: 0 }),
  );
  return { song: moves(made.song, made.id, onto), id: made.id };
}

function dependsOn(song: Song, id: Id, on: Id): boolean {
  const all = new Set([id]);
  // A set visits what's added to it on the way, so this reaches everything.
  for (const each of all) for (const need of needs(song, each)) all.add(need);
  return all.has(on);
}

/**
 * Use the same thing in another sound. A wave or a whole sound joins the layers it has.
 * A filter or an envelope takes the place of the one it had.
 */
export function share(song: Song, making: Id, into: Id): Song {
  const thing = get(song, making), sound = get(song, into, "sound");
  switch (thing.kind) {
    case "wave":
    case "noise":
    case "sound":
      if (dependsOn(song, making, into)) throw new Error(`${sound.name} is already part of ${thing.name}.`);
      return sound.hears.some(({ of }) => of === making)
        ? song
        : roomy(put(song, layered(sound, making)), into);
    case "filter": {
      if (sound.through.includes(making)) return song;
      const through = [...sound.through.slice(0, -1), making];
      return roomy(prune(put(song, { ...sound, through })), into);
    }
    case "envelope": {
      // It does the same job here as where it came from.
      const jobs = new Set(wires(song).flatMap((wire) => wire.from === making ? [wire.verb] : []));
      if (!jobs.size || jobs.has("shapes")) {
        return sound.loudness === making ? song : prune(put(song, { ...sound, loudness: making }));
      }
      const onto = jobs.has("opens")
        ? sound.through.at(-1)
        : sound.hears.find(({ of }) => get(song, of).kind === "wave")?.of;
      if (!onto) throw new Error(`${sound.name} has nothing for ${thing.name} to move.`);
      return moves(song, making, onto);
    }
    default:
      return song;
  }
}

/** Give one sound its own copy of something it shares. */
export function unshare(song: Song, making: Id, sound: Id): Made {
  const inside = [sound, ...kept(song, sound)].filter((id) => users(song, making).includes(id));
  if (!inside.length) {
    throw new Error(`${get(song, sound).name} only uses it through something else it shares.`);
  }
  const made = copyIn(song, [get(song, making)]);
  const link = (id: Id) => id === making ? made.id : id;
  return {
    song: inside.reduce((next, id) => put(next, relinked(get(next, id), link)), made.song),
    id: made.id,
  };
}

/** Whether a thing is only there as part of sounds, so it can be taken out of them. */
export function isPart(song: Song, thing: Thing): boolean {
  const using = users(song, thing.id).map((id) => get(song, id).kind);
  return isMaking(thing) ||
    thing.kind === "sound" && using.length > 0 && using.every((kind) => kind === "sound");
}

/** Why a sound can't do without something it's made from, in words, or null if they all can. */
export function neededBy(song: Song, making: Id): string | null {
  for (const user of users(song, making).map((id) => get(song, id))) {
    if (user.kind !== "sound") continue;
    if (user.loudness === making) return `${user.name} needs this to know how loud it is.`;
    if (user.hears.every(({ of }) => of === making)) return `${user.name} would have nothing left to hear.`;
  }
  return null;
}

/** Take a wave, a filter, an envelope or a sound out of every sound that uses it. They have to do without it. */
export function takeApart(song: Song, making: Id): Song {
  if (!isPart(song, get(song, making))) return song;
  const why = neededBy(song, making);
  if (why !== null) throw new Error(why);
  const next = users(song, making).reduce((next, id) => put(next, without(get(next, id), making)), song);
  return prune(next);
}

function without(user: Thing, gone: Id): Thing {
  switch (user.kind) {
    case "sound":
      return {
        ...user,
        hears: user.hears.filter(({ of }) => of !== gone),
        through: user.through.filter((id) => id !== gone),
      };
    case "wave": {
      const { bend, shake, ...plain } = user;
      const { fades, ...steady } = shake ?? { by: gone, depth: 0 };
      return {
        ...plain,
        ...(bend && bend.by !== gone ? { bend } : {}),
        ...(shake && shake.by !== gone
          ? { shake: { ...steady, ...(fades && fades !== gone ? { fades } : {}) } }
          : {}),
      };
    }
    case "filter": {
      const { sweep, ...plain } = user;
      return sweep && sweep.by !== gone ? user : plain;
    }
    default:
      return user;
  }
}
