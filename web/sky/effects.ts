// What the keys offer for putting things through effects.
import type { Desk } from "../desk/desk.ts";
import type { Choice, Option } from "../desk/option.ts";
import {
  addEffect,
  characters,
  duck,
  type Fresh,
  goingThrough,
  ownEffect,
  pushedBy,
  pushers,
  putThrough,
  type Route,
  throughWhere,
  wherePlayed,
} from "../song/effects.ts";
import { strips } from "../song/mixing.ts";
import {
  type Compressor,
  type Effect,
  find,
  type Id,
  isPlayed,
  shapesParts,
  type Song,
  type Thing,
  users,
} from "../song/model.ts";
import { type Compass, nearest, rings } from "./choices.ts";
import { another } from "./mixer.ts";

/** How many sounds to offer to make room for. */
const PUSHERS = 4;

/**
 * Everything something could go through: a new drive or compressor of each character,
 * one that makes room for another sound, or any that's already in the song.
 */
export function waysThrough(song: Song, all: readonly Route[]): (() => Choice)[] {
  const already = song.things.filter(shapesParts);
  const fresh = (label: string, like: Fresh) => () => {
    const made = addEffect(song, all, like);
    return { label, song: made.song, shows: made.id };
  };
  return [
    ...[...characters.drive, ...characters.compressor].map((like) => fresh(like.name, like)),
    ...pushers(song, all).slice(0, PUSHERS).map((id) =>
      fresh(`Duck under ${find(song, id)!.name}`, duck(id))
    ),
    ...already.flatMap((each) => {
      const next = () => putThrough(song, each.id, all);
      return next() === song ? [] : [() => ({ label: `${each.name}, shared`, song: next(), shows: each.id })];
    }),
  ];
}

/** Put something through an effect everywhere it plays. */
export function putIt({ book: { song } }: Desk, id: Id): Option | undefined {
  const all = wherePlayed(song, id);
  if (!all.length) return undefined;
  return {
    label: "Put it through",
    asks: "What should it go through?",
    choices: () => rings(waysThrough(song, all)),
  };
}

export function effect(desk: Desk, thing: Effect): Compass {
  const { song } = desk.book, { id } = thing, using = users(song, id);
  const to = using.find((each) => each === desk.came) ?? using[0];
  // A room or an echo is somewhere to send things, so that's where you'd send more.
  const right = thing.kind === "drive"
    ? more(song, id)
    : thing.kind === "compressor"
    ? pushing(song, thing)
    : undefined;
  return {
    up: another(song, thing),
    ...(right ? { right } : {}),
    ...(using.length > 1
      ? {
        left: {
          label: "Split it off",
          asks: "Which one should have its own copy?",
          choices: () =>
            rings(
              using.map((user) => () => {
                const made = ownEffect(song, id, user);
                return {
                  label: find(song, user)!.name,
                  song: made.song,
                  shows: made.id,
                  goes: made.id,
                  likely: user === desk.came,
                };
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

/** What a compressor goes by, if there's anything else it could. */
function pushing(song: Song, { id, by }: Compressor): Option | undefined {
  const others = pushers(song, throughWhere(song, id)).filter((each) => each !== by);
  if (by === undefined && !others.length) return undefined;
  return {
    label: "What pushes it",
    asks: "What should it make room for?",
    choices: () =>
      rings([
        ...(by === undefined
          ? []
          : [() => ({ label: "What goes through it", song: pushedBy(song, id, null), shows: id })]),
        ...others.map((each) => () => ({
          label: find(song, each)!.name,
          song: pushedBy(song, id, each),
          shows: id,
        })),
      ]),
  };
}

/** What else could go through it: more strips if it's on one, or else more of what sections play. */
function more(song: Song, id: Id): Option | undefined {
  const onStrips = strips(song).some(({ through }) => through.includes(id));
  const already = new Set(goingThrough(song, id));
  const inSection = (id: Id) => users(song, id).some((user) => find(song, user)!.kind === "section");
  const others: readonly Thing[] = onStrips
    ? strips(song).filter(({ through }) => !through.includes(id))
    : song.things.filter((each) => isPlayed(each) && !already.has(each.id) && inSection(each.id));
  if (!others.length) return undefined;
  const routes = (each: Thing): Route[] =>
    each.kind === "strip" ? [{ strip: each.id }] : wherePlayed(song, each.id);
  return {
    label: "Drive more",
    asks: "What else should go through it?",
    choices: () =>
      rings(
        nearest(song, id, others).map((each) => () => ({
          label: each.name,
          song: putThrough(song, id, routes(each)),
          shows: each.id,
        })),
      ),
  };
}
