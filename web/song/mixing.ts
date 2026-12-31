// Where instruments come out. Each sound something plays through has a strip, and
// strips send to each other, so everything ends up in one place in the end.
import {
  clamp,
  find,
  get,
  type Id,
  isPlayed,
  limits,
  once,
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

/** The sound of one drum of a kit. A sound by itself is its own. */
export function drumOf(song: Song, sound: Id, piece: number): Id {
  const thing = find(song, sound);
  return (thing?.kind === "kit" ? thing.sounds[piece] : undefined) ?? sound;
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

/** Every melody, beat or set of chords that comes out on a strip. A return has whatever is sent to it. */
export function heardOn(song: Song, id: Id): Id[] {
  const { hears } = get(song, id, "strip");
  if (!hears.length) {
    return [
      ...new Set(
        strips(song).filter(({ sends }) => sends.some(({ to }) => to === id))
          .flatMap((strip) => heardOn(song, strip.id)),
      ),
    ];
  }
  const sounds = new Set(hears);
  return song.things.filter(isPlayed).filter((thing) => {
    const sound = find(song, soundOf(song, thing))!;
    return sounds.has(sound.id) || sound.kind === "kit" && sound.sounds.some((drum) => sounds.has(drum));
  }).map(({ id }) => id);
}

/**
 * Every strip you'd hear with only this one turned up. For a return, that's
 * everything on its way there, though all you hear is what comes back.
 */
export function onlyThrough(song: Song, id: Id): ReadonlySet<Id> {
  return new Set(strips(song).filter((each) => reaches(song, each.id, id)).map((each) => each.id));
}

export function changeStrip(
  song: Song,
  id: Id,
  change: Partial<Pick<Strip, "level" | "side">>,
): Song {
  const next = { ...get(song, id, "strip"), ...change };
  return put(song, { ...next, level: clamp(next.level, ...limits.level), side: clamp(next.side, -1, 1) });
}

/** Whether what a strip sends ends up somewhere, by whatever way it gets there. */
function reaches(song: Song, from: Id, to: Id): boolean {
  return from === to || get(song, from, "strip").sends.some((send) => reaches(song, send.to, to));
}

/** Send some of a strip to another. Turned all the way down, it's still there to turn up. */
export function sendTo(song: Song, id: Id, to: Id, level: number): Song {
  const strip = get(song, id, "strip"), at = strip.sends.findIndex((send) => send.to === to);
  const send = { to, level: clamp(level, ...limits.level) };
  if (at >= 0) return put(song, { ...strip, sends: strip.sends.with(at, send) });
  if (reaches(song, to, id)) throw new Error("That would go round in a circle.");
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

/** The kit that a strip's one drum can go back to. */
function home(song: Song, { hears }: Strip): Strip | undefined {
  const kit = song.things.find((each) =>
    each.kind === "kit" && hears.length > 0 && hears.every((id) => each.sounds.includes(id))
  );
  return kit && stripFor(song, kit.id);
}

/** Whether a strip can go. An instrument has to come out somewhere. */
export function canRemove(song: Song, strip: Strip): boolean {
  return !strip.hears.length || home(song, strip) !== undefined;
}

/** Take a strip away. A drum comes out with the rest of its kit again, and nothing sends to a return. */
export function removeStrip(song: Song, id: Id): Song {
  const strip = get(song, id, "strip");
  if (!canRemove(song, strip)) throw new Error(`${strip.name} has to come out somewhere.`);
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
  const made = addStrip(without, { level, side, through, sends, hears: [sound] }, find(song, sound)!.name);
  return { song: moveCopies(made.song, new Map([[from.id, made.id]])), id: made.id };
}
