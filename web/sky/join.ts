// What happens when you drop one thing on another.
import { bringIn, follow, playThrough, visit } from "../song/edit.ts";
import { find, type Id, isMaterial, type Song } from "../song/model.ts";
import { SCORE } from "./layout.ts";

export interface Join {
  /** Shown over the target before you let go. */
  readonly verb: string;
  readonly run: (song: Song) => { song: Song; open: Id };
}

export function join(song: Song, carried: Id, onto: Id): Join | null {
  const thing = find(song, carried);
  if (!thing) return null;
  if (onto === SCORE) {
    if (thing.kind !== "section") return null;
    return {
      verb: `Play ${thing.name} next`,
      run: (song) => ({ song: visit(song, thing.id, song.visits.length), open: SCORE }),
    };
  }
  const target = find(song, onto);
  if (!target) return null;
  if (target.kind === "section" && isMaterial(thing)) {
    if (bringIn(song, onto, carried) === song) return null;
    return {
      verb: `Put ${thing.name} in`,
      run: (song) => ({ song: bringIn(song, onto, carried), open: onto }),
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
        return { song: made.song, open: made.id };
      },
    };
  }
  const [player, sound] = thing.kind === "sound" ? [target, thing] : [thing, target];
  if (sound.kind === "sound" && isMaterial(player)) {
    const drums = sound.pieces.length > 1;
    if (drums !== (player.kind === "beat") || playThrough(song, player.id, sound.id) === song) return null;
    return {
      verb: `Hear ${player.name} through ${sound.name}`,
      run: (song) => ({ song: playThrough(song, player.id, sound.id), open: player.id }),
    };
  }
  return null;
}
