// What sets off what, from the core outwards, and when. The song sets off a section, the section what it
// plays, and that sets off its sound, once for every note. A shape has nothing to strike, so it says how high
// it is at every step. The song is already written, so you can ask about what hasn't begun yet.
import {
  CORE,
  get,
  type Id,
  isPlayed,
  type Material,
  once,
  type Played,
  type Song,
  soundOf,
  type Where,
} from "./model.ts";
import { byItself, type Playing, type Run, runs } from "./playing.ts";
import { levelAt } from "./shape.ts";
import { strikes, turns } from "./strikes.ts";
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

/** How far through what's playing the music is, how long all of it is, and whether it starts over at the end. */
interface Round {
  readonly position: number;
  readonly steps: number;
  readonly loop: boolean;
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
  { position, steps, loop }: Round,
  { back, on }: Near,
): Trigger[] {
  const found: Trigger[] = [];
  // What's next near the end of a loop is the beginning, and a short one comes round again before you've looked far.
  const laps = loop && steps ? Math.floor((position + on) / steps) : 0;
  for (let lap = 0; lap <= laps; lap++) {
    const now = position - lap * steps, since = now - back, until = now + on;
    const add = (each: Sets, begins: number) => {
      if (begins >= since && begins <= until) found.push({ ...each, due: begins - now });
    };
    for (const { index, start, section: { id: to } } of byItself(song, playing).visits) {
      add({ from: CORE, to, visit: index, plays: null, section: null, force: 1, through: [] }, start);
    }
    for (const run of runs(song, playing)) {
      if (run.from > until || run.to < since) continue;
      // Swing only ever makes things later, so nothing written after that can begin before it.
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
  const from = plays.kind === "follow" ? plays.phrase : plays.id;
  const to = soundOf(song, plays), swing = swingOf(song, plays);
  for (const turn of turns(song, { plays, from: start, to: end }, since)) {
    for (const { at, force } of attacksOf(song, plays)) {
      if (turn + at < end) yield [{ ...base, from, to, force }, heardAt(turn + at, swing)];
    }
  }
}

/** When something strikes, and how hard. Notes together are one attack. */
const attacks = once((_: Song) => new Map<Id, readonly { at: number; force: number }[]>());
function attacksOf(song: Song, { id }: Played): readonly { at: number; force: number }[] {
  const known = attacks(song).get(id);
  if (known) return known;
  const hardest = new Map<number, number>();
  for (const { at, force } of strikes(song, id)) hardest.set(at, Math.max(force, hardest.get(at) ?? 0));
  const made = [...hardest].map(([at, force]) => ({ at, force }));
  attacks(song).set(id, made);
  return made;
}
