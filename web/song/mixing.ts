// Where instruments come out. Each sound something plays through has a strip, and
// strips send to each other, so everything ends up in one place in the end.
import {
  clamp,
  comesOut,
  find,
  get,
  type Id,
  isPlayed,
  limits,
  once,
  type Played,
  type Song,
  soundOf,
  type Strip,
  users,
} from "./model.ts";
import { addStrip, type Made, moveCopies, prune, put } from "./things.ts";

/** Every strip, with each one before any it sends to. */
export const strips = once((song: Song): readonly Strip[] => {
  const placed = new Set<Id>(), order: Strip[] = [];
  const place = (strip: Strip) => {
    if (placed.has(strip.id)) return;
    placed.add(strip.id);
    for (const { to } of strip.sends) place(get(song, to, "strip"));
    order.unshift(strip);
  };
  // From the last, because each goes in front of what's there.
  for (const thing of song.things.toReversed()) if (thing.kind === "strip") place(thing);
  return order;
});

const outs = once((song: Song): ReadonlyMap<Id, Strip> =>
  new Map(strips(song).flatMap((strip) => strip.hears.map((id) => [id, strip] as const)))
);

/** The strip a sound comes out on, or a kit when none of its drums has one to itself. */
export function stripFor(song: Song, sound: Id): Strip | undefined {
  return outs(song).get(sound);
}

/** The strip one drum of a kit comes out on: its own, or the one for the whole kit. */
export function stripOf(song: Song, sound: Id, piece: number): Strip | undefined {
  return stripFor(song, drumOf(song, sound, piece)) ?? stripFor(song, sound);
}

/** The sound of one drum in a kit. A sound by itself is its own. */
export function drumOf(song: Song, sound: Id, piece: number): Id {
  const thing = find(song, sound);
  return thing?.kind === "kit" ? thing.sounds[piece]! : sound;
}

/** Where you'd hear a sound that may be inside others: on the strip of the nearest one that has one. */
export function stripAround(song: Song, sound: Id): Strip | undefined {
  const around = new Set([sound]);
  // A set visits what's added to it on the way, so this reaches everything.
  for (const each of around) {
    const strip = stripFor(song, each);
    if (strip) return strip;
    for (const user of users(song, each)) around.add(user);
  }
  return undefined;
}

/** Every strip that something sends to, whether or not it's turned up. */
export function returns(song: Song): readonly Strip[] {
  return strips(song).filter((strip) => !strip.hears.length);
}

/** A melody, a beat or some chords, and the first drum of its kit to come out on a strip. Any other sound is one. */
export interface Out {
  readonly of: Played;
  readonly piece: number;
}

/** Every melody, beat or set of chords that comes out on a strip. A return has whatever is on its way there. */
export const heardOn = (song: Song, id: Id): Id[] => outOn(song, id).map(({ of }) => of.id);

/** The same, with which part of each. */
export function outOn(song: Song, id: Id): Out[] {
  const on = onlyThrough(song, id);
  return song.things.filter(isPlayed).flatMap((of) => {
    const sound = get(song, soundOf(song, of)), pieces = sound.kind === "kit" ? sound.sounds : [sound.id];
    const piece = pieces.findIndex((_, piece) => on.has(stripOf(song, sound.id, piece)?.id ?? id));
    return piece < 0 ? [] : [{ of, piece }];
  });
}

/**
 * Every strip you'd hear with only this one turned up. For a return, that's
 * everything on its way there, though all you hear is what comes back.
 */
export function onlyThrough(song: Song, id: Id): ReadonlySet<Id> {
  const on = new Set([id]);
  // Each comes before any it sends to, so going backwards meets those first.
  for (const each of strips(song).toReversed()) if (each.sends.some(({ to }) => on.has(to))) on.add(each.id);
  return on;
}

/**
 * Send some of a strip to another, enough to hear unless you say how much.
 * Turned all the way down, it's still there to turn up.
 */
export function sendTo(song: Song, id: Id, to: Id, level = 0.25): Song {
  const strip = get(song, id, "strip"), at = strip.sends.findIndex((send) => send.to === to);
  const send = { to, level: clamp(level, ...limits.level) };
  if (at >= 0) return put(song, { ...strip, sends: strip.sends.with(at, send) });
  if (onlyThrough(song, id).has(to)) throw new Error("That would go round in a circle.");
  if (strip.sends.length >= limits.sends) throw new Error(`${strip.name} can't send anywhere else.`);
  return put(song, { ...strip, sends: [...strip.sends, send] });
}

/** Stop sending to a strip. A return nothing sends to is gone. */
export function stopSending(song: Song, id: Id, to: Id): Song {
  const strip = get(song, id, "strip");
  const things = song.things.map((thing) => {
    if (thing.id === id) return { ...strip, sends: strip.sends.filter((send) => send.to !== to) };
    // Nothing is left there for a shape to move.
    if (thing.kind !== "shape") return thing;
    const moves = thing.moves.filter(({ of, dial }) =>
      of !== id || typeof dial !== "object" || dial.sends !== to
    );
    return moves.length === thing.moves.length ? thing : { ...thing, moves };
  });
  return prune({ ...song, things });
}

/** Everything that sends to a strip. */
export function sendersTo(song: Song, id: Id): readonly Strip[] {
  return strips(song).filter(({ sends }) => sends.some(({ to }) => to === id));
}

/**
 * Why a strip has to stay, in words, or null if everything would still come out somewhere. A drum comes out with
 * the rest of its kit.
 */
export function needsStrip(song: Song, strip: Strip): string | null {
  const left = { ...song, things: song.things.filter((each) => each.id !== strip.id) };
  const needed = song.things.some((each) => "sound" in each && !comesOut(left, each.sound));
  return needed ? `${strip.name} has to come out somewhere.` : null;
}

/** Take away a strip nothing needs. A drum comes out with the rest of its kit again, and nothing sends to a return. */
export function removeStrip(song: Song, id: Id): Song {
  const why = needsStrip(song, get(song, id, "strip"));
  if (why !== null) throw new Error(why);
  const left = sendersTo(song, id).reduce((next, from) => stopSending(next, from.id, id), song);
  return prune({ ...left, things: left.things.filter((each) => each.id !== id) });
}

/** Give a sound, or one drum of a kit, a strip that starts out like the one it's on. */
export function comeOutAlone(song: Song, sound: Id): Made {
  const kit = song.things.find((each) => each.kind === "kit" && each.sounds.includes(sound));
  const from = stripFor(song, sound) ?? stripFor(song, kit?.id ?? sound)!;
  if (from.hears.length === 1 && from.hears[0] === sound) return { song, id: from.id };
  const { level, side, through, sends } = from;
  const without = put(song, { ...from, hears: from.hears.filter((id) => id !== sound) });
  const made = addStrip(without, { level, side, through, sends, hears: [sound] }, get(song, sound).name);
  return { song: moveCopies(made.song, new Map([[from.id, made.id]])), id: made.id };
}
