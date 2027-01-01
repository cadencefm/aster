// How things get heard: what goes through what, in which parts, and which sections end up playing it.
import { heardOn, strips } from "./mixing.ts";
import {
  find,
  get,
  type Id,
  isEffect,
  isMaterial,
  isPlayed,
  once,
  type Part,
  partOn,
  type Played,
  playedBy,
  type Section,
  sections,
  type Song,
  users,
} from "./model.ts";
import { spotsOf } from "./visits.ts";

/** What a material goes through in the first part that plays it. By itself it sounds the same way. */
export function usual(song: Song, id: Id): readonly Id[] {
  return ways(song).get(id) ?? [];
}

const ways = once((song: Song) => firstWay(sections(song).flatMap((section) => section.parts)));

/** What each thing goes through in the first of some parts that plays it. */
export function firstWay(parts: readonly Part[]): ReadonlyMap<Id, readonly Id[]> {
  const first = new Map<Id, readonly Id[]>();
  for (const part of parts) {
    for (const id of playedBy(part)) if (!first.has(id)) first.set(id, part.through);
  }
  return first;
}

/** Every way a section's parts play: as they're written, and however a visit changes them. */
export function waysOf(song: Song, section: Section): Part[] {
  const visits = spotsOf(song, section.id);
  // A visit that changes nothing plays a part as it's written.
  return section.parts.flatMap((
    part,
  ) => [...new Set([part, ...visits.map(({ visit }) => partOn(part, visit))])]);
}

/** Every part that goes through an effect, whenever it plays or only on one visit. */
export function partsThrough(song: Song, effect: Id): readonly Part[] {
  return goers(song).get(effect) ?? [];
}

const goers = once((song: Song): ReadonlyMap<Id, readonly Part[]> => {
  const all = new Map<Id, Part[]>();
  for (const part of sections(song).flatMap((section) => waysOf(song, section))) {
    for (const effect of part.through) {
      const others = all.get(effect);
      if (others) others.push(part);
      else all.set(effect, [part]);
    }
  }
  return all;
});

/** Everything you hear through a strip, or through an effect on parts or strips. */
export function heardThrough(song: Song, id: Id): Id[] {
  const thing = get(song, id);
  if (thing.kind === "strip") return heardOn(song, id);
  if (!isEffect(thing)) return [];
  const on = strips(song).filter(({ through }) => through.includes(id));
  return [...partsThrough(song, id).flatMap(playedBy), ...on.flatMap((strip) => heardOn(song, strip.id))];
}

/** The first thing that goes through an effect, and everything on its way. An effect by itself is heard on that. */
export function firstThrough(song: Song, effect: Id): { of: Played; through: readonly Id[] } | undefined {
  for (const part of partsThrough(song, effect)) {
    const of = playedBy(part).map((id) => get(song, id)).find(isPlayed);
    if (of) return { of, through: part.through };
  }
  return undefined;
}

/** Every section that ends up playing a thing, by whatever way it gets there. */
export function heardIn(song: Song, id: Id): Section[] {
  const carriers = carriersOf(song, id);
  return sections(song).filter((section) => section.id !== id && carriers.has(section.id));
}

/** A thing and everything it's part of, however far away. */
export function carriersOf(song: Song, id: Id): ReadonlySet<Id> {
  const carriers = new Set([id]);
  // A set visits what's added to it on the way, so this reaches everything.
  for (const each of carriers) {
    const thing = find(song, each);
    for (const user of users(song, each)) carriers.add(user);
    if (thing?.kind === "strip") { for (const sound of thing.hears) carriers.add(sound); }
  }
  return carriers;
}

/** Everything that plays through a sound, or through any sound that uses a piece. */
export function playersOf(song: Song, id: Id): Id[] {
  return [
    ...new Set(
      users(song, id).flatMap((user) => isMaterial(get(song, user)) ? [user] : playersOf(song, user)),
    ),
  ];
}
