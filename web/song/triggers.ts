// What sets off what, from the core outwards, and when. The song sets off a section, the section what it
// plays, and that sets off its sound, once for every note. A shape has nothing to strike, so it says how high
// it is at every step. The song is already written, so you can ask about what hasn't begun yet.
import { CORE, get, type Id, isPlayed, type Material, type Song, soundOf, type Where } from "./model.ts";
import { byItself, type Playing, type Run, runs } from "./playing.ts";
import { levelAt } from "./shape.ts";
import { notesOf, turns } from "./strikes.ts";
import { heardAt, swingOf } from "./swing.ts";

/** One thing setting off another that it points at. */
export interface Trigger {
  readonly from: Where;
  readonly to: Id;
  /** Which visit the core is setting off. Nothing else does. */
  readonly visit: number | null;
  /** What's being played, and the section it's for. */
  readonly plays: Id | null;
  readonly section: Id | null;
  /** How many steps until it begins. Below 0, it already has. */
  readonly due: number;
  /** How hard, or how high for a shape. */
  readonly force: number;
  /** The effects it's asking to be heard through. */
  readonly through: readonly Id[];
}

/** The same, before it's known how soon it is. */
type Sets = Omit<Trigger, "due">;

/** Where the music is in what's playing. */
interface Round {
  readonly position: number;
  /** How long all of it is, and whether it starts over at the end. */
  readonly steps: number;
  readonly loop: boolean;
  /** How many steps it has played since it last started from somewhere. What's before that, nobody heard. */
  readonly played: number;
}

/** How many steps to look back from where the music is, and how many on. */
export interface Near {
  readonly back: number;
  readonly on: number;
}

/** Everything that begins near where the music is now. */
export function triggers(
  song: Song,
  playing: Playing,
  { position, steps, loop, played }: Round,
  { back, on }: Near,
): Trigger[] {
  const found: Trigger[] = [];
  // What's next near the end of a loop is the beginning, and a short one comes round again before you've looked far.
  const lapAt = (step: number) => loop && steps ? Math.floor(step / steps) : 0;
  const heard = Math.min(back, played);
  for (let lap = lapAt(position - heard); lap <= lapAt(position + on); lap++) {
    const now = position - lap * steps, since = now - heard, until = now + on;
    const add = (each: Sets, begins: number) => {
      if (begins >= since && begins <= until) found.push({ ...each, due: begins - now });
    };
    for (const { index, start, section: { id: to } } of byItself(song, playing).visits) {
      add({ from: CORE, to, visit: index, plays: null, section: null, force: 1, through: [] }, start);
    }
    for (const run of runs(song, playing)) {
      if (run.from > until || run.to < since) continue;
      // Swing makes things later, and by less than a step. So nothing written after `until` can begin before it,
      // and a turn that ended before `since` has nothing still to come.
      for (const [each, begins] of sets(song, { ...run, to: Math.min(run.to, until) }, since)) {
        add(each, begins);
      }
    }
  }
  return found;
}

/** Everything a run sets off and when it's heard, from its section out to its sound. */
function* sets(song: Song, run: Run, since: number): Generator<readonly [Sets, number]> {
  const { plays, from: start, to: end, through } = run, section = run.of?.section.id ?? null;
  const base = { visit: null, plays: plays.id, section, through };
  function* comes(from: Id, each: Material, through: readonly Id[]): Generator<readonly [Sets, number]> {
    const swing = swingOf(song, each);
    for (const at of turns(song, { plays: each, from: start, to: end }, since)) {
      yield [{ ...base, from, to: each.id, force: 1, through }, heardAt(at, swing)];
    }
  }
  if (section !== null) yield* comes(section, plays, through);
  if (!isPlayed(plays)) {
    const moved = new Set(plays.moves.map(({ of }) => of));
    for (let at = start + Math.max(0, Math.ceil(since - start)); at < end; at++) {
      const force = levelAt(plays, (at - start) % plays.steps);
      for (const to of moved) yield [{ ...base, from: plays.id, to, force }, at];
    }
    return;
  }
  if (plays.kind === "follow") {
    yield* comes(plays.id, get(song, plays.phrase, "phrase"), through);
    // The chords only say what they are, so nothing goes on from there.
    yield* comes(plays.id, get(song, plays.chords, "chords"), []);
  }
  // Notes together are one attack, as hard as the hardest of them.
  const attacks = new Map<number, number>(), swing = swingOf(song, plays);
  for (const { at, force } of notesOf(song, { plays, from: start, to: end }, run.of?.part, since)) {
    attacks.set(at, Math.max(force, attacks.get(at) ?? 0));
  }
  const from = plays.kind === "follow" ? plays.phrase : plays.id, to = soundOf(song, plays);
  for (const [at, force] of attacks) yield [{ ...base, from, to, force }, heardAt(at, swing)];
}
