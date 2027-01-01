// What's playing, whether that's the whole song or one thing by itself, and where in it the music is.
import {
  find,
  type Follow,
  get,
  type Id,
  isEffect,
  isMaterial,
  isPlayed,
  joined,
  type Material,
  once,
  partOn,
  type Played,
  playedBy,
  runsIn,
  type Section,
  type Shape,
  type Song,
  soundOf,
  speedOf,
  STEPS_PER_BAR,
  type Strip,
  type Thing,
  users,
  type Visit,
} from "./model.ts";
import { cycle, gcd, passages, strikes } from "./strikes.ts";
import { swingOf, writtenAt } from "./swing.ts";
import { lengthOf, type Spot, spotAt, spots } from "./visits.ts";
import {
  carriersOf,
  firstThrough,
  firstWay,
  heardIn,
  heardThrough,
  partsThrough,
  playersOf,
  usual,
  waysOf,
} from "./ways.ts";

/** The whole song, one thing going round by itself, or only one part of a section. */
export type Playing = "song" | { readonly thing: Id } | OnePart;

interface OnePart {
  readonly section: Id;
  readonly part: Id;
}

export const isOnePart = (playing: Playing): playing is OnePart =>
  typeof playing === "object" && "part" in playing;

/** Whether two of those are the same. */
export function alike(a: Playing, b: Playing): boolean {
  if (a === "song" || b === "song") return a === b;
  if (isOnePart(a)) return isOnePart(b) && a.section === b.section && a.part === b.part;
  return !isOnePart(b) && a.thing === b.thing;
}

/** The thing that goes round by itself, if that's what is playing and the song still has it. */
function lone(song: Song, playing: Playing): Thing | undefined {
  return playing === "song" || isOnePart(playing) ? undefined : find(song, playing.thing);
}

/** The thing that's playing, or the section a part is in. The song isn't one of its things. */
export function thingIn(song: Song, playing: Playing): Thing | undefined {
  return isOnePart(playing) ? find(song, playing.section) : lone(song, playing);
}

/** Whether a song has what's playing. */
export function has(song: Song, playing: Playing): boolean {
  if (!isOnePart(playing)) return playing === "song" || find(song, playing.thing) !== undefined;
  const section = thingIn(song, playing);
  return section?.kind === "section" && section.parts.some(({ id }) => id === playing.part);
}

/** Is there a section with something in it to play? */
function arranged(song: Song): boolean {
  return song.visits.some((visit) => get(song, visit.section, "section").parts.length > 0);
}

/** What you'd hear if everything in the sky went round at once. A tune that follows is heard following. */
function sky(song: Song): Material[] {
  const followed = new Set(song.things.flatMap((each) => each.kind === "follow" ? [each.phrase] : []));
  return song.things.filter(isMaterial).filter((each) => !followed.has(each.id));
}

/** What you hear a shape through when it goes round by itself: everything it moves, on its way through that. */
function movedBy(song: Song, shape: Shape): { material: Played; through: readonly Id[] }[] {
  const heard = new Set(shape.moves.flatMap(({ of }) => heardThrough(song, of)));
  const runs = new Set(shape.moves.flatMap(({ of }) => runsIn(song, of)));
  const way = firstWay(shape.moves.flatMap(({ of }) => partsThrough(song, of)));
  return sky(song).filter(isPlayed).filter((each) => {
    const sound = find(song, soundOf(song, each))!;
    if (heard.has(each.id)) return true;
    return sound.kind === "kit" ? sound.sounds.some((id) => runs.has(id)) : runs.has(sound.id);
  }).map((material) => ({ material, through: way.get(material.id) ?? usual(song, material.id) }));
}

/** Long enough for every ring to come round together, unless that would take all night. */
function together(song: Song, materials: readonly Material[]): number {
  const turns = materials.map((each) => cycle(song, each));
  const all = turns.reduce((a, b) => a * b / gcd(a, b), 1);
  return all <= 64 * STEPS_PER_BAR ? all : Math.max(...turns);
}

/** The strip you're hearing alone, when you're playing one or an effect that's only on strips. */
function onStrip(song: Song, playing: Playing): Strip | undefined {
  const thing = lone(song, playing);
  if (thing?.kind === "strip") return thing;
  if (!thing || !isEffect(thing) || firstThrough(song, thing.id)) return undefined;
  return users(song, thing.id).map((id) => find(song, id)!).find((each) => each.kind === "strip");
}

/** What goes round, and how long that takes: sections one after another, or materials all at once. */
interface Course {
  readonly steps: number;
  readonly sections: readonly {
    readonly section: Section;
    readonly start: number;
    readonly visit?: Visit;
  }[];
  readonly materials: ByItself["materials"];
}

export function course(song: Song, playing: Playing): Course {
  const { song: whole, section, visits, materials } = byItself(song, playing), first = materials[0]?.material;
  if (section) return { steps: cycle(song, section), sections: [{ section, start: 0 }], materials: [] };
  if (first) {
    const steps = whole ? together(song, materials.map(({ material }) => material)) : cycle(song, first);
    return { steps, sections: [], materials };
  }
  if (visits.length) return { steps: lengthOf(song), sections: visits, materials: [] };
  const thing = lone(song, playing);
  return { steps: thing ? cycle(song, thing) : 0, sections: [], materials: [] };
}

/** What plays when the whole song doesn't: one section, or things going round by themselves and what they go through. */
interface ByItself {
  /** The song goes round, or everything in the sky until there is one. */
  readonly song: boolean;
  /** Only what goes through this strip is heard. */
  readonly strip?: Strip;
  readonly section?: Section;
  /** Where the song goes, unless there's nothing in any of it yet. */
  readonly visits: readonly Spot[];
  readonly materials: readonly { readonly material: Material; readonly through: readonly Id[] }[];
}

const none: ByItself = { song: false, visits: [], materials: [] };

/** What's worked out for something you play is kept with its song, as `once` does for the song alone. */
export function oncePlayed<T>(
  work: (song: Song, playing: Playing) => T,
): (song: Song, playing: Playing) => T {
  const found = once((_: Song) => new Map<string | null, T>());
  return (song, playing) => {
    const key = playing === "song"
      ? null
      : isOnePart(playing)
      ? joined(playing.section, playing.part)
      : playing.thing;
    const known = found(song);
    if (!known.has(key)) known.set(key, work(song, playing));
    return known.get(key)!;
  };
}

/** The sky asks many times a second. */
export const byItself = oncePlayed((song, playing): ByItself => {
  if (isOnePart(playing)) return { ...none, ...onlyPart(song, playing) };
  const strip = onStrip(song, playing);
  const each = (material: Material) => ({ material, through: usual(song, material.id) });
  if (playing === "song" || strip) {
    const all = arranged(song) ? { visits: spots(song) } : { materials: sky(song).map(each) };
    return { ...none, song: true, ...(strip ? { strip } : {}), ...all };
  }
  const first = firstThrough(song, playing.thing);
  if (first) return { ...none, materials: [{ material: first.of, through: first.through }] };
  const thing = find(song, playing.thing);
  if (thing?.kind === "section") return { ...none, section: thing };
  if (!thing || !isMaterial(thing)) return none;
  // A shape is heard on everything it moves.
  return { ...none, materials: [each(thing), ...(thing.kind === "shape" ? movedBy(song, thing) : [])] };
});

/**
 * A section with only one of its parts, even if you've silenced it. Shapes make no sound of
 * their own, so they stay and move what they would. If the part is a shape, so does what it moves.
 */
function onlyPart(song: Song, { section, part }: OnePart): Pick<ByItself, "section"> {
  const whole = find(song, section);
  if (whole?.kind !== "section") return {};
  const shape = (id: Id | null) => {
    const thing = id === null ? undefined : find(song, id);
    return thing?.kind === "shape" ? [thing] : [];
  };
  const chosen = whole.parts.find(({ id }) => id === part);
  const moved = new Set(
    (chosen ? playedBy(chosen) : []).flatMap(shape).flatMap((each) => movedBy(song, each))
      .map(({ material }) => material.id),
  );
  const parts = whole.parts.flatMap((each) => {
    const plays = playedBy(each);
    if (each === chosen || plays.some((id) => moved.has(id))) return { ...each, silent: false };
    if (!plays.some((id) => shape(id).length)) return [];
    const stretches = each.stretches.map(({ from, plays }) => ({ from, plays: shape(plays)[0]?.id ?? null }));
    return { ...each, stretches };
  });
  return { section: { ...whole, parts } };
}

/**
 * Where the music is inside each thing that's playing, in the steps it's written
 * in. `struck` leaves out chords that are only being followed: they're read, but
 * nobody hears them.
 */
interface Heads {
  readonly all: ReadonlyMap<Id, number>;
  readonly struck: ReadonlyMap<Id, number>;
}

export function heads(song: Song, playing: Playing, step: number): Heads {
  const all = new Map<Id, number>(), struck = new Map<Id, number>();
  const enter = (thing: Thing, local: number, into = struck) => {
    const step = isMaterial(thing) ? writtenAt(local, swingOf(song, thing)) : local;
    for (const heads of [all, into]) heads.set(thing.id, step % cycle(song, thing));
    if (thing.kind === "follow") {
      enter(get(song, thing.phrase, "phrase"), local);
      enter(get(song, thing.chords, "chords"), local, all);
    }
  };
  const inside = (section: Section, local: number, visit?: Visit) => {
    enter(section, local);
    for (const written of section.parts) {
      const part = partOn(written, visit);
      if (part.silent) continue;
      const now = passages(song, section, part).find(({ from, to }) => local >= from && local < to);
      if (now?.plays) enter(now.plays, local - now.from);
    }
  };
  const { section, materials } = byItself(song, playing), spot = visitAt(song, playing, step);
  if (section) inside(section, step);
  for (const { material } of materials) enter(material, step);
  if (spot) inside(spot.section, step - spot.start, spot.visit);
  return { all, struck };
}

/** Whether anything playing at this moment goes through a sound, or through one that uses this piece. */
export function playsThrough(song: Song, playing: Playing, step: number, id: Id): boolean {
  const { struck } = heads(song, playing, step);
  return playersOf(song, id).some((each) => struck.has(each));
}

/** The visit you're hearing, if what's playing goes round the song and not everything in the sky at once. */
export function visitAt(song: Song, playing: Playing, step: number): Spot | undefined {
  return byItself(song, playing).visits.length ? spotAt(song, step) : undefined;
}

/** Whether something you hear by itself is also in what was playing, so that's where to go back to. */
export function within(song: Song, inner: Playing, outer: Playing): boolean {
  if (outer === "song") return true;
  if (inner === "song") return false;
  if (isOnePart(inner)) return !isOnePart(outer) && outer.thing === inner.section;
  if (!isOnePart(outer)) return heardIn(song, inner.thing).some(({ id }) => id === outer.thing);
  const carriers = carriersOf(song, inner.thing);
  return waysOf(song, get(song, outer.section, "section")).some((part) =>
    part.id === outer.part && [...playedBy(part), ...part.through].some((id) => carriers.has(id))
  );
}

/** A note going through a sound: how long ago it began and how long it's held, in seconds. */
export interface Sounding {
  readonly age: number;
  readonly gate: number;
}

/** Every note a sound could still be playing, from where the music has struck. */
export function notesThrough(song: Song, struck: ReadonlyMap<Id, number>, sound: Id): Sounding[] {
  const perSecond = speedOf(song);
  const { rings, loudness } = get(song, sound, "sound");
  const { rise, fall } = get(song, loudness, "envelope");
  const from = (player: Id, drum: number | null): Sounding[] => {
    const written = find(song, player);
    if (!written || !isMaterial(written)) return [];
    const heard = written.kind === "phrase"
      ? song.things.find((each) => each.kind === "follow" && each.phrase === player && struck.has(each.id)) as
        | Follow
        | undefined ?? written
      : written;
    const head = struck.get(heard.id);
    if (head === undefined) return [];
    const turn = cycle(song, heard);
    return strikes(song, heard.id).filter((strike) => drum === null || strike.piece === drum).map((
      strike,
    ) => ({
      age: ((head - strike.at + turn) % turn) / perSecond,
      gate: rings ? rise + fall : strike.length / perSecond,
    }));
  };
  return users(song, sound).flatMap((user) => {
    const kit = find(song, user);
    if (kit?.kind !== "kit") return from(user, null);
    return users(song, user).flatMap((beat) => from(beat, kit.sounds.indexOf(sound)));
  });
}
