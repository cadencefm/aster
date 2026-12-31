// Wiring shapes to what they move.
import { bringIn } from "./edit.ts";
import {
  type Filter,
  find,
  get,
  type Id,
  keepers,
  kept,
  limits,
  type Move,
  needs,
  type Shape,
  type Song,
  soundsOf,
  type Thing,
  type Wave,
} from "./model.ts";
import { heardIn } from "./play.ts";
import { add, type Made, put } from "./things.ts";

/** What a shape can move, and how far it moves it to begin with. */
const starts = { filter: 3, wave: 12 } as const;

/** Whether a shape can move a thing. */
export function movable(thing: Thing | undefined): thing is Filter | Wave {
  return thing?.kind === "filter" || thing?.kind === "wave";
}

/**
 * What a shape could move next: the rest of the sounds it already moves, then one
 * piece of each other sound playing alongside it. Any piece can also reach for a
 * shape itself, so this stays short.
 */
export function couldMove(song: Song, id: Id): Id[] {
  const already = new Set(get(song, id, "shape").moves.map(({ of }) => of));
  const own = new Set([...already].flatMap((each) => soundsOf(song, each)));
  const rest = [...own].flatMap((sound) => [...needs(song, sound), ...kept(song, sound)]);
  const near = heardIn(song, id), inside = keepers(song);
  const beside = song.things.flatMap((each) => {
    if (each.kind !== "sound" || own.has(each.id) || inside.has(each.id)) return [];
    if (near.length && !heardIn(song, each.id).some((section) => near.includes(section))) return [];
    return outlet(song, each.id) ?? [];
  });
  return [...new Set([...rest, ...beside])].filter((each) => movable(find(song, each)) && !already.has(each));
}

/** The piece of a sound a shape changes most: its last filter, or a wave if it has none. */
export function outlet(song: Song, id: Id): Id | undefined {
  const { hears, through } = get(song, id, "sound");
  return through.at(-1) ?? hears.find(({ of }) => find(song, of)?.kind === "wave")?.of;
}

/** Shapes that could move a piece as well, because they play when it does. */
export function couldBeMovedBy(song: Song, of: Id): Shape[] {
  const near = heardIn(song, of);
  return song.things.filter((each): each is Shape =>
    each.kind === "shape" && !each.moves.some((move) => move.of === of) &&
    heardIn(song, each.id).some((section) => near.includes(section))
  );
}

/** Wire a shape to something. If no section plays it yet, it goes in wherever you hear what it moves. */
export function wireTo(song: Song, id: Id, of: Id): Song {
  const shape = get(song, id, "shape"), thing = find(song, of)!;
  if (!movable(thing)) throw new Error(`A shape can't move ${thing.name}.`);
  if (shape.moves.some((each) => each.of === of)) return song;
  if (shape.moves.length >= limits.moves) throw new Error(`${shape.name} can't move any more.`);
  const next = put(song, { ...shape, moves: [...shape.moves, { of, by: starts[thing.kind] }] });
  if (heardIn(song, id).length) return next;
  return heardIn(song, of).reduce((next, section) => bringIn(next, section.id, id), next);
}

/** How far a shape moves something. */
export function setMove(song: Song, id: Id, of: Id, by: number): Song {
  const shape = get(song, id, "shape"), change = (each: Move) => each.of === of ? { of, by } : each;
  return put(song, { ...shape, moves: shape.moves.map(change) });
}

/** A new shape that rises and falls over four bars. */
export function addShape(song: Song, of?: Id): Made {
  const name = of === undefined ? "Shape" : `${find(song, of)!.name} shape`;
  const made = add<Shape>(song, "shape", name, (id, name) => ({
    kind: "shape",
    id,
    name,
    steps: 64,
    corners: [{ at: 0, height: 0 }, { at: 32, height: 1 }],
    moves: [],
  }));
  return of === undefined ? made : { song: wireTo(made.song, made.id, of), id: made.id };
}
