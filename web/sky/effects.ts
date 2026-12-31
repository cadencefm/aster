// What the keys offer for putting things through effects.
import type { Choice, Desk, Option } from "../desk.ts";
import {
  addEffect,
  changeEffect,
  characters,
  goingThrough,
  ownEffect,
  putThrough,
  wherePlayed,
} from "../song/effects.ts";
import type { At } from "../song/edit.ts";
import { type Drive, find, type Id, isPlayed, type Song, users } from "../song/model.ts";
import { type Compass, MANY, rings } from "./choices.ts";

/** Every way to drive some parts: a new drive of each character, or one that's already in the song. */
export function waysThrough(song: Song, all: readonly At[]): (() => Choice)[] {
  const already = song.things.filter((each) => each.kind === "drive").slice(0, MANY);
  return [
    ...characters.map((like) => () => {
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

export function driving(desk: Desk, thing: Drive): Compass {
  const { song } = desk.book, { id } = thing, using = users(song, id);
  const already = new Set(goingThrough(song, id));
  const inSection = (id: Id) => users(song, id).some((user) => find(song, user)!.kind === "section");
  const others = song.things.filter((each) => isPlayed(each) && !already.has(each.id) && inSection(each.id));
  const to = using.find((each) => each === desk.came) ?? using[0];
  return {
    up: {
      label: "Another kind",
      asks: "How hard should it be pushed?",
      choices: () =>
        rings(
          characters.map((each) => ({
            each,
            song: changeEffect(song, id, "drive", { push: each.push, edge: each.edge, level: each.level }),
          }))
            .filter(({ each }) =>
              each.push !== thing.push || each.edge !== thing.edge || each.level !== thing.level
            )
            .map(({ each, song }) => () => ({ label: each.name, song, shows: id })),
        ),
    },
    ...(others.length
      ? {
        right: {
          label: "Drive more",
          asks: "What else should go through it?",
          choices: () =>
            rings(
              others.slice(0, MANY).map((each) => () => ({
                label: each.name,
                song: putThrough(song, id, wherePlayed(song, each.id)),
                shows: each.id,
              })),
            ),
        },
      }
      : {}),
    ...(using.length > 1
      ? {
        left: {
          label: "Split it off",
          asks: "Which section should have its own copy?",
          choices: () =>
            rings(
              using.slice(0, MANY).map((section) => () => {
                const made = ownEffect(song, id, section);
                return { label: find(song, section)!.name, song: made.song, shows: made.id, goes: made.id };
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
