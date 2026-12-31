// What happens when you drop one thing on another.
import { bringIn, follow, playFrom, playThrough, visit } from "../song/edit.ts";
import { pushedBy, putThrough, wherePlayed } from "../song/effects.ts";
import { isPart, moves, share } from "../song/making.ts";
import { heardOn, returns, sendTo, strips } from "../song/mixing.ts";
import { dials, movable } from "../song/shape.ts";
import { wireTo } from "../song/shaping.ts";
import {
  find,
  type Id,
  isEffect,
  isMaking,
  isMaterial,
  isPlayed,
  shapesParts,
  type Song,
  type Thing,
} from "../song/model.ts";
import type { Slot } from "./ring.ts";
import { CORE } from "./seats.ts";

/** What a shape does to what you drop it on. */
const VERBS = {
  filter: "opens",
  wave: "bends",
  drive: "pushes",
  compressor: "loosens",
  strip: "fades",
} as const;

export interface Join {
  /** Shown over the target before you let go. */
  readonly verb: string;
  readonly run: (song: Song) => { song: Song; to: Id };
}

export function join(
  song: Song,
  carried: Id,
  onto: Id,
  slot: Slot | null = null,
  visited: number | null = null,
): Join | null {
  const thing = find(song, carried);
  if (!thing) return null;
  if (onto === CORE) {
    if (thing.kind !== "section") return null;
    return {
      verb: `Play ${thing.name} next`,
      run: (song) => ({ song: visit(song, thing.id, song.visits.length), to: CORE }),
    };
  }
  const target = find(song, onto);
  if (!target) return null;
  const shapes = thing.kind === "shape" || target.kind === "shape";
  if (!shapes && (isEffect(thing) || isEffect(target))) {
    return through(song, thing, target, slot, visited);
  }
  if (thing.kind === "strip" && target.kind === "strip" && !target.hears.length) {
    if (thing.sends.some(({ to }) => to === target.id)) return null;
    return fits(
      song,
      `Send ${thing.name} to ${target.name}`,
      onto,
      (song) => sendTo(song, carried, onto, 0.25),
    );
  }
  if (target.kind === "section" && isMaterial(thing)) {
    const part = slot && target.parts[slot.part];
    if (part) {
      const verb = `Play ${thing.name} ${slot.bar ? `from bar ${slot.bar + 1}` : "here"}`;
      return fits(
        song,
        verb,
        onto,
        (song) =>
          playFrom(song, { section: onto, part: part.id, visit: visited ?? undefined }, slot.bar, carried),
      );
    }
    if (bringIn(song, onto, carried) === song) return null;
    return {
      verb: `Put ${thing.name} in`,
      run: (song) => ({ song: bringIn(song, onto, carried), to: onto }),
    };
  }
  const [tune, chords] = thing.kind === "chords" ? [target, thing] : [thing, target];
  if (chords.kind === "chords" && (tune.kind === "phrase" || tune.kind === "follow")) {
    const phrase = tune.kind === "follow" ? tune.phrase : tune.id;
    if (tune.kind === "follow" && tune.chords === chords.id) return null;
    return {
      verb: `${tune.name} follows ${chords.name}`,
      run: (song) => {
        const made = follow(song, phrase, chords.id);
        return { song: made.song, to: made.id };
      },
    };
  }
  const [shape, moved] = thing.kind === "shape" ? [thing, target] : [target, thing];
  if (shape.kind === "shape") {
    // On a whole sound, it's how bright it is that moves.
    const onto = moved.kind === "sound" ? find(song, moved.through.at(-1) ?? "") : moved;
    if (!movable(onto)) return null;
    const verb = `${shape.name} ${VERBS[onto.kind]} ${moved.name}`;
    return fits(song, verb, shape.id, (song) => wireTo(song, shape.id, dials(onto)[0]!));
  }
  const [player, sound] = isMaterial(target) ? [target, thing] : [thing, target];
  if ((sound.kind === "sound" || sound.kind === "kit") && isMaterial(player)) {
    if (
      (sound.kind === "kit") !== (player.kind === "beat") || playThrough(song, player.id, sound.id) === song
    ) return null;
    return {
      verb: `Hear ${player.name} through ${sound.name}`,
      run: (song) => ({ song: playThrough(song, player.id, sound.id), to: player.id }),
    };
  }
  if ((isMaking(thing) || thing.kind === "sound") && target.kind === "sound") {
    return fits(song, `Use ${thing.name} in ${target.name}`, target.id, (song) => share(song, carried, onto));
  }
  if (thing.kind === "envelope" && (target.kind === "filter" || target.kind === "wave")) {
    const verb = target.kind === "filter" ? "opens" : "bends";
    return fits(song, `${thing.name} ${verb} ${target.name}`, onto, (song) => moves(song, carried, onto));
  }
  if (thing.kind === "wave" && target.kind === "wave") {
    return fits(song, `${thing.name} shakes ${target.name}`, onto, (song) => moves(song, carried, onto));
  }
  return null;
}

/** Drop an effect on a melody to put it everywhere that melody plays, or on a part to put it only there. */
function through(song: Song, thing: Thing, target: Thing, slot: Slot | null, visited: number | null) {
  const [effect, other] = isEffect(thing) ? [thing, target] : [target, thing];
  const part = other.kind === "section" && slot ? other.parts[slot.part] : undefined;
  if (part) {
    const at = { section: other.id, part: part.id, ...(visited === null ? {} : { visit: visited }) };
    return fits(song, `Put it through ${effect.name}`, other.id, (song) => putThrough(song, effect.id, [at]));
  }
  if (
    effect.kind === "compressor" && (other.kind === "kit" || other.kind === "sound" && !isPart(song, other))
  ) {
    return fits(
      song,
      `${other.name} pushes ${effect.name}`,
      effect.id,
      (song) => pushedBy(song, effect.id, other.id),
    );
  }
  if (!shapesParts(effect)) return send(song, effect.id, other, target.id);
  if (other.kind === "strip") {
    const verb = `Put all of ${other.name} through ${effect.name}`;
    return fits(song, verb, target.id, (song) => putThrough(song, effect.id, [{ strip: other.id }]));
  }
  if (!isPlayed(other)) return null;
  const verb = `Put ${other.name} through ${effect.name}`;
  return fits(song, verb, target.id, (song) => putThrough(song, effect.id, wherePlayed(song, other.id)));
}

/** A room or an echo adds to a sound, so everything the sound comes out on sends to where that is. */
function send(song: Song, effect: Id, other: Thing, to: Id): Join | null {
  const back = returns(song).find(({ through }) => through.includes(effect));
  if (!back) return null;
  const from = other.kind === "strip"
    ? [other]
    : strips(song).filter(({ id, hears }) => hears.length > 0 && heardOn(song, id).includes(other.id));
  const fresh = from.filter(({ id, sends }) => id !== back.id && !sends.some(({ to }) => to === back.id));
  const name = from.length === 1 ? from[0]!.name : other.name;
  return fits(
    song,
    `Send ${name} to ${back.name}`,
    to,
    (song) => fresh.reduce((next, { id }) => sendTo(next, id, back.id, 0.25), song),
  );
}

/** Offer a change only when there's room for it and it would change something. */
function fits(song: Song, verb: string, to: Id, change: (song: Song) => Song): Join | null {
  try {
    if (change(song) === song) return null;
  } catch {
    return null;
  }
  return { verb, run: (song) => ({ song: change(song), to }) };
}
