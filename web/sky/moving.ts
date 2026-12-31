// What the keys offer for putting things under a shape, and what to call it.
import type { Choice, Desk, Option } from "../desk.ts";
import { find, type Song, type Target } from "../song/model.ts";
import { dials, movable } from "../song/shape.ts";
import { addShape, couldBeMovedBy, wireTo } from "../song/shaping.ts";
import { MANY, rings } from "./choices.ts";

/** What a shape does to each kind of thing it can move. */
const DOES = { filter: "Open", wave: "Bend", drive: "Push", compressor: "Loosen" } as const;
const does = (song: Song, of: string) => DOES[find(song, of)!.kind as keyof typeof DOES];

/** What moving something does to it, like "Open Glow" or "Fade Bass". */
export function moving(song: Song, { of, dial }: Target): string {
  const { name } = find(song, of)!;
  if (dial === "level") return `Fade ${name}`;
  if (dial === "side") return `Pan ${name}`;
  if (dial) return `Send ${name} to ${find(song, dial.sends)!.name}`;
  return `${does(song, of)} ${name}`;
}

/** The same when it's plain what you're at. */
export function toMove(song: Song, { of, dial }: Target): string {
  if (dial === "level") return "A shape to fade it";
  if (dial === "side") return "A shape to pan it";
  if (dial) return `A shape to send it to ${find(song, dial.sends)!.name}`;
  return `A shape to ${does(song, of).toLowerCase()} it`;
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

/** The shapes that already play when it does, with room left for making something new. */
export function playing(song: Song, target: Target, label?: string): (() => Choice)[] {
  return couldBeMovedBy(song, target).slice(0, MANY - 2).map((each) => () => ({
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
export function moveIt({ book: { song } }: Desk, of: string): Option | undefined {
  const thing = find(song, of);
  if (!movable(thing)) return undefined;
  const still = dials(thing);
  return {
    label: "Move it",
    asks: "What should follow a shape?",
    choices: () =>
      rings([
        ...still.map((target) => () => drawn(toMove(song, target), song, target)),
        ...still.flatMap((target) => playing(song, target, says(song, target))),
      ].slice(0, MANY)),
  };
}
function says(song: Song, { dial }: Target): string {
  if (dial === "level") return "Fade it";
  return dial === "side" ? "Pan it" : `Send it to ${find(song, (dial as { sends: string }).sends)!.name}`;
}
