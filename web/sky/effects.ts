// What the keys offer for putting things through effects.
import type { Choice, Desk, Option } from "../desk.ts";
import {
  addEffect,
  characters,
  goingThrough,
  ownEffect,
  putThrough,
  type Route,
  wherePlayed,
} from "../song/effects.ts";
import { strips } from "../song/mixing.ts";
import { type Effect, find, type Id, isPlayed, type Song, users } from "../song/model.ts";
import { type Compass, MANY, rings } from "./choices.ts";
import { another } from "./mixer.ts";

/** Every way to drive something: a new drive of each character, or one that's already in the song. */
export function waysThrough(song: Song, all: readonly Route[]): (() => Choice)[] {
  const already = song.things.filter((each) => each.kind === "drive").slice(0, MANY);
  return [
    ...characters.drive.map((like) => () => {
      const made = addEffect(song, all, like);
      return { label: like.name, song: made.song, shows: made.id };
    }),
    ...already.flatMap((each) => {
      const next = () => putThrough(song, each.id, all);
      return next() === song ? [] : [() => ({ label: `${each.name}, shared`, song: next(), shows: each.id })];
    }),
  ];
}

/** Drive something everywhere it plays. */
export function driveIt({ book: { song } }: Desk, id: Id): Option | undefined {
  const all = wherePlayed(song, id);
  if (!all.length) return undefined;
  return {
    label: "Drive it",
    asks: "How hard should it be pushed?",
    choices: () => rings(waysThrough(song, all)),
  };
}

export function effect(desk: Desk, thing: Effect): Compass {
  const { song } = desk.book, { id } = thing, using = users(song, id);
  const to = using.find((each) => each === desk.came) ?? using[0];
  return {
    up: another(song, thing),
    // A room or an echo is somewhere to send things, so that's where you'd send more.
    ...(thing.kind === "drive" ? { right: more(song, id) } : {}),
    ...(using.length > 1
      ? {
        left: {
          label: "Split it off",
          asks: "Which one should have its own copy?",
          choices: () =>
            rings(
              using.slice(0, MANY).map((user) => () => {
                const made = ownEffect(song, id, user);
                return { label: find(song, user)!.name, song: made.song, shows: made.id, goes: made.id };
              }),
            ),
        },
      }
      : {}),
    ...(to
      ? {
        down: {
          label: `${to === desk.came ? "Back to" : "To"} ${find(song, to)!.name}`,
          act: () => desk.go(to),
        },
      }
      : {}),
  };
}

/** What else could go through it: more strips if it's on one, or else more of what sections play. */
function more(song: Song, id: Id): Option {
  const onStrips = strips(song).some(({ through }) => through.includes(id));
  const already = new Set(goingThrough(song, id));
  const inSection = (id: Id) => users(song, id).some((user) => find(song, user)!.kind === "section");
  const others: [Id, readonly Route[]][] = onStrips
    ? strips(song).filter(({ through }) => !through.includes(id)).map((
      each,
    ) => [each.id, [{ strip: each.id }]])
    : song.things.filter((each) => isPlayed(each) && !already.has(each.id) && inSection(each.id))
      .map((each) => [each.id, wherePlayed(song, each.id)]);
  return {
    label: "Drive more",
    asks: "What else should go through it?",
    choices: () =>
      rings(
        others.slice(0, MANY).map(([each, all]) => () => ({
          label: find(song, each)!.name,
          song: putThrough(song, id, all),
          shows: each,
        })),
      ),
  };
}
