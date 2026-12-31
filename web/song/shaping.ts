// Wiring shapes to what they move.
import { bringIn } from "./edit.ts";
import { LOUDEST, QUIETEST } from "./fader.ts";
import { strips } from "./mixing.ts";
import { dialOf } from "./shape.ts";
import {
  clamp,
  type Compressor,
  type Drive,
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
  type Strip,
  type Target,
  type Thing,
  type Wave,
} from "./model.ts";
import { heardIn } from "./play.ts";
import { add, type Made, put } from "./things.ts";

type Movable = Filter | Wave | Drive | Compressor | Strip;
/** Whether a shape can move a thing. */
export function movable(thing: Thing | undefined): thing is Movable {
  return thing !== undefined && ["filter", "wave", "drive", "compressor", "strip"].includes(thing.kind);
}

/** Everything about a thing that a shape can move, starting with what you'd reach for first. */
export function dials(thing: Movable): Target[] {
  const { id: of } = thing;
  if (thing.kind !== "strip") return [{ of }];
  const sends = thing.sends.map(({ to }): Target => ({ of, dial: { sends: to } }));
  return [{ of, dial: "level" }, ...sends, { of, dial: "side" }];
}

/** How far a shape moves something to begin with. What's quiet comes up, and what's loud goes down. */
function start(song: Song, { of, dial }: Target): number {
  const thing = find(song, of)!;
  if (thing.kind === "filter") return 3;
  if (thing.kind === "drive") return thing.push > 24 ? -18 : 18;
  if (thing.kind === "compressor") return thing.over < -24 ? 18 : -18;
  if (thing.kind !== "strip") return 12;
  if (dial === "side") return thing.side > 0 ? -1 : 1;
  if (typeof dial !== "object") return thing.level < 0.1 ? 24 : -24;
  return thing.sends.find(({ to }) => to === dial.sends)!.level > 0.5 ? -24 : 18;
}

/** How far a shape can move something either way. */
export function reach(song: Song, { of, dial }: Target): number {
  if (dial === "side") return 2;
  switch (find(song, of)!.kind) {
    case "filter":
      return 6;
    case "wave":
      return 24;
    case "drive":
      return limits.push[1];
    case "compressor":
      return -limits.over[0];
    default:
      return LOUDEST - QUIETEST;
  }
}

const moves = (shape: Shape, target: Target) => shape.moves.some((each) => dialOf(each) === dialOf(target));

/**
 * What a shape could move next: the rest of the sounds and strips it already moves,
 * then one piece of each other sound playing alongside it, then how loud each of
 * those comes out. Any piece can also reach for a shape itself, so this stays short.
 */
export function couldMove(song: Song, id: Id): Target[] {
  const shape = get(song, id, "shape"), already = new Set(shape.moves.map(({ of }) => of));
  const own = new Set([...already].flatMap((each) => soundsOf(song, each)));
  const rest = [...own].flatMap((sound) => [...needs(song, sound), ...kept(song, sound)]);
  const near = heardIn(song, id), inside = keepers(song);
  const beside = song.things.flatMap((each) => {
    if (each.kind !== "sound" || own.has(each.id) || inside.has(each.id)) return [];
    if (near.length && !heardIn(song, each.id).some((section) => near.includes(section))) return [];
    return outlet(song, each.id) ?? [];
  });
  const out = strips(song).filter((strip) =>
    !near.length || heardIn(song, strip.id).some((section) => near.includes(section))
  );
  const mine = out.filter(({ id }) => already.has(id));
  const all = [
    ...mine.flatMap(dials),
    ...out.flatMap(({ through }) => through).map((of): Target => ({ of })),
    ...[...new Set([...rest, ...beside])].map((of): Target => ({ of })),
    ...(song.visits.length ? out : []).map(({ id: of }): Target => ({ of, dial: "level" })),
  ];
  const seen = new Set<string>();
  return all.filter((target) => {
    const name = dialOf(target);
    if (seen.has(name) || !movable(find(song, target.of)) || moves(shape, target)) return false;
    seen.add(name);
    return true;
  });
}

/** The piece of a sound a shape changes most: its last filter, or a wave if it has none. */
export function outlet(song: Song, id: Id): Id | undefined {
  const { hears, through } = get(song, id, "sound");
  return through.at(-1) ?? hears.find(({ of }) => find(song, of)?.kind === "wave")?.of;
}

/** Shapes that could move something as well, because they play when it does. */
export function couldBeMovedBy(song: Song, target: Target): Shape[] {
  const near = heardIn(song, target.of);
  return song.things.filter((each): each is Shape =>
    each.kind === "shape" && !moves(each, target) &&
    heardIn(song, each.id).some((section) => near.includes(section))
  );
}

/** Wire a shape to something. If no section plays it yet, it goes in wherever you hear what it moves. */
export function wireTo(song: Song, id: Id, target: Target): Song {
  const shape = get(song, id, "shape"), { of } = target, thing = find(song, of)!;
  if (!movable(thing)) throw new Error(`A shape can't move ${thing.name}.`);
  if (moves(shape, target)) return song;
  if (shape.moves.length >= limits.moves) throw new Error(`${shape.name} can't move any more.`);
  const next = put(song, { ...shape, moves: [...shape.moves, { ...target, by: start(song, target) }] });
  if (heardIn(song, id).length) return next;
  return heardIn(song, of).reduce((next, section) => bringIn(next, section.id, id), next);
}

/** How far a shape moves something. */
export function setMove(song: Song, id: Id, target: Target, by: number): Song {
  const shape = get(song, id, "shape"), far = reach(song, target);
  const change = (each: Move) =>
    dialOf(each) === dialOf(target) ? { ...each, by: clamp(by, -far, far) } : each;
  return put(song, { ...shape, moves: shape.moves.map(change) });
}

/** A new shape that rises and falls over four bars. */
export function addShape(song: Song, target?: Target): Made {
  const name = target === undefined ? "Shape" : `${find(song, target.of)!.name} shape`;
  const made = add<Shape>(song, "shape", name, (id, name) => ({
    kind: "shape",
    id,
    name,
    steps: 64,
    corners: [{ at: 0, height: 0 }, { at: 32, height: 1 }],
    moves: [],
  }));
  return target === undefined ? made : { song: wireTo(made.song, made.id, target), id: made.id };
}
