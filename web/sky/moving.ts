// What the keys offer for putting things under a shape, and what to call it.
import type { Desk } from "../desk/desk.ts";
import type { Choice, Option } from "../desk/option.ts";
import { get, type Song, type Strip, type Target } from "../song/model.ts";
import { dials, type Movable, movable } from "../song/shape.ts";
import { addShape, couldBeMovedBy, wireTo } from "../song/shaping.ts";
import { rings } from "./choices.ts";

/** What a shape does to each kind of thing it can move. */
const DOES: Readonly<Record<Movable["kind"], string>> = {
  filter: "Open",
  wave: "Bend",
  drive: "Push",
  compressor: "Loosen",
  strip: "Fade",
};

/** What moving something does to it. `name` is what to call it. */
function says(song: Song, { of, dial }: Target, name: string): string {
  if (dial === "level") return `Fade ${name}`;
  if (dial === "side") return `Pan ${name}`;
  if (dial) return `Send ${name} to ${get(song, dial.sends).name}`;
  return `${DOES[get(song, of, movable).kind]} ${name}`;
}

/** Like "Open Glow" or "Fade Bass". */
export const moving = (song: Song, target: Target) => says(song, target, get(song, target.of).name);

/** The same when it's plain what you're at. */
export function toMove(song: Song, target: Target): string {
  const what = says(song, target, "it");
  return `A shape to ${what[0]!.toLowerCase()}${what.slice(1)}`;
}

/** Put something under a shape: one you draw, or one that already plays when it does. */
export function shaped(desk: Desk, target: Target): Option {
  const { song } = desk.book, label = toMove(song, target), ready = playing(song, target);
  if (!ready.length) return { label, act: () => desk.make((song) => addShape(song, target)) };
  return {
    label,
    asks: "Which shape should it follow?",
    choices: () => rings([() => drawn("One you draw", song, target), ...ready]),
  };
}

/** The shapes that already play when it does. */
export function playing(song: Song, target: Target, label?: string): (() => Choice)[] {
  return couldBeMovedBy(song, target).map((each) => () => ({
    label: label ? `${label}, with ${each.name}` : each.name,
    song: wireTo(song, each.id, target),
    shows: each.id,
  }));
}

/** A new shape that moves something. You go to it, because the next thing is to draw. */
export function drawn(label: string, song: Song, target: Target): Choice {
  const made = addShape(song, target);
  return { label, song: made.song, shows: made.id, goes: made.id };
}

/** Everything about a strip that could follow a shape. */
export function moveIt({ book: { song } }: Desk, strip: Strip): Option {
  const still = dials(strip);
  return {
    label: "Move it",
    asks: "What should follow a shape?",
    choices: () =>
      rings([
        ...still.map((target) => () => drawn(toMove(song, target), song, target)),
        ...still.flatMap((target) => playing(song, target, says(song, target, "it"))),
      ]),
  };
}
