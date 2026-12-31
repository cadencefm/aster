// What the keys offer where sound comes out: what it goes through, where else it
// goes, and which drums come out alone.
import type { Choice, Desk } from "../desk.ts";
import { addReturn, characters, type Fresh, otherKinds } from "../song/effects.ts";
import { comeOutAlone, returns, sendersTo, sendTo, stripFor, strips } from "../song/mixing.ts";
import { type Effect, find, type Id, type Song, type Strip } from "../song/model.ts";
import { type Compass, MANY, rings } from "./choices.ts";
import { waysThrough } from "./effects.ts";

/** How much a new send starts at. */
const SOME = 0.25;

export function mixer(desk: Desk, strip: Strip): Compass {
  return strip.hears.length ? comingOut(desk, strip) : comingBack(desk, strip);
}

/** An instrument. */
function comingOut(desk: Desk, strip: Strip): Compass {
  const { song } = desk.book, { id, hears } = strip;
  const kit = hears.map((each) => find(song, each)!).find((each) => each.kind === "kit");
  const drums = kit?.sounds.filter((drum) => !stripFor(song, drum)) ?? [];
  return {
    up: {
      label: "Put it through",
      asks: "What should it go through?",
      choices: () => rings(waysThrough(song, [{ strip: id }])),
    },
    left: sending(desk, strip),
    ...(drums.length > 1
      ? {
        right: {
          label: "One drum by itself",
          asks: "Which drum should have its own strip?",
          choices: () =>
            rings(drums.map((drum) => () => {
              const made = comeOutAlone(song, drum);
              return { label: find(song, drum)!.name, song: made.song, shows: made.id, goes: made.id };
            })),
        },
      }
      : {}),
    down: { label: `To ${find(song, hears[0]!)!.name}`, act: () => desk.go(hears[0]!) },
  };
}

/** Somewhere others send to. */
function comingBack(desk: Desk, strip: Strip): Compass {
  const { song } = desk.book, { id, through } = strip;
  const effect = through.map((each) => find(song, each) as Effect)[0];
  const already = new Set(sendersTo(song, id).map((each) => each.id));
  const others = strips(song).filter((each) => each.hears.length && !already.has(each.id));
  return {
    ...(effect ? { up: another(song, effect, id) } : {}),
    left: sending(desk, strip),
    ...(others.length
      ? {
        right: {
          label: "Send more to it",
          asks: "What else should go to it?",
          choices: () =>
            rings(
              others.slice(0, MANY).map((each) => () => ({
                label: each.name,
                song: sendTo(song, each.id, id, SOME),
                shows: each.id,
              })),
            ),
        },
      }
      : {}),
    ...(effect ? { down: { label: `To ${effect.name}`, act: () => desk.go(effect.id) } } : {}),
  };
}

const ASKS: Readonly<Record<Effect["kind"], string>> = {
  drive: "How hard should it be pushed?",
  compressor: "How firmly should it hold things down?",
  room: "How big should it be?",
  echo: "How often should it come back?",
};

/** Swap an effect for another of its kind, without touching what goes through it. */
export function another(song: Song, effect: Effect, shows: Id = effect.id) {
  return {
    label: "Another kind",
    asks: ASKS[effect.kind],
    choices: () =>
      rings(otherKinds(song, effect.id).map(({ name, song }) => () => ({ label: name, song, shows }))),
  };
}

function sending({ book: { song } }: Desk, { id, sends }: Strip) {
  const already = new Set([id, ...sends.map(({ to }) => to)]);
  const made = (like: Fresh) => (): Choice => {
    const { song: next, id: to } = addReturn(song, like);
    return { label: like.name, song: sendTo(next, id, to, SOME), shows: to };
  };
  return {
    label: "Send it",
    asks: "Where should some of it go?",
    choices: () =>
      rings([
        ...returns(song).filter((each) => !already.has(each.id)).map((each) => () => ({
          label: `To ${each.name}`,
          song: sendTo(song, id, each.id, SOME),
          shows: each.id,
        })),
        ...[...characters.room, ...characters.echo].map(made),
      ]),
  };
}
