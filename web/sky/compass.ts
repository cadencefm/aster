// The compass points at what you can do next with what you're holding. It starts
// with three ways to begin, and every thing you make adds a direction.
import type { Desk, Option } from "../desk.ts";
import {
  addBeat,
  addChord,
  addChords,
  addPart,
  addPhrase,
  addSection,
  again,
  andThen,
  andThenEmpty,
  another,
  apartFrom,
  bringIn,
  changeChord,
  changePart,
  chordsIn,
  follow,
  heardAs,
  moveVisit,
  playFrom,
  playOwn,
  remove,
  removeChord,
  removePart,
  removeVisit,
  type Role,
  setHow,
  shift,
  splitChord,
  takeOut,
  visit,
} from "../song/edit.ts";
import {
  type Chords,
  find,
  get,
  type Id,
  isEffect,
  isMaking,
  isMaterial,
  isPlayed,
  type Material,
  needs,
  type Part,
  partOn,
  playedBy,
  type Section,
  sections,
  type Song,
  soundOf,
  stretchAt,
  users,
} from "../song/model.ts";
import { chordName, chordNumeral, chordTones, pitch } from "../song/pitch.ts";
import { type Turn, turned } from "../song/shape.ts";
import { couldMove, wireTo } from "../song/shaping.ts";
import { type Chosen, isWritten, nothing, source, type Written } from "./chosen.ts";
import { asking, type Compass, MANY, nearest, rings } from "./choices.ts";
import { effect, putIt, waysThrough } from "./effects.ts";
import { mixer } from "./mixer.ts";
import { CORE } from "./seats.ts";
import { moving } from "./moving.ts";
import { workshop } from "./workshop.ts";

export function compass(desk: Desk): Compass {
  const { song } = desk.book, { look } = desk;
  if (look.near === null) return look.spot ? begin(desk) : {};
  if (look.near === CORE) return core(desk);
  const thing = find(song, look.near);
  switch (thing?.kind) {
    case "phrase":
    case "follow":
    case "beat":
    case "chords":
    case "shape":
      return material(desk, thing);
    case "section":
      return section(desk, thing);
    case "drive":
    case "compressor":
    case "room":
    case "echo":
      return effect(desk, thing);
    case "strip":
      return mixer(desk, thing);
    case undefined:
      return {};
    default:
      return workshop(desk, thing!);
  }
}

function begin(desk: Desk): Compass {
  const { song } = desk.book;
  const chords = song.things.findLast((each) => each.kind === "chords");
  const points: Compass = {
    up: { label: "Melody", act: () => desk.make((song) => addPhrase(song)) },
    left: { label: "Chords", act: () => desk.make((song) => addChords(song)) },
    right: { label: "Beat", act: () => desk.make((song) => addBeat(song)) },
  };
  if (chords) {
    points.down = {
      label: "Bass",
      act: () =>
        desk.make((song) => {
          const made = addPhrase(song, "bass");
          return follow(made.song, made.id, chords.id);
        }),
    };
  }
  return points;
}

/** Is a material already in a section, by itself or through what follows it? */
function holds(song: Song, section: Section, id: Id): boolean {
  const heard = song.things.find((each) => each.kind === "follow" && each.phrase === id)?.id ?? id;
  const inside = needs(song, section.id);
  return inside.includes(heard) || inside.includes(id);
}

function intoSection(desk: Desk, thing: Material): Option {
  const { song } = desk.book, all = sections(song);
  const fresh = (song: Song) => {
    const made = addSection(song);
    return { song: bringIn(made.song, made.id, thing.id), id: made.id };
  };
  const open = all.filter((each) => !holds(song, each, thing.id));
  if (!open.length) {
    return { label: all.length ? "In a new section" : "Into a section", act: () => desk.make(fresh) };
  }
  const only = all.length === 1 ? all[0] : undefined;
  if (only) {
    return {
      label: `Into ${only.name}`,
      act: () => desk.make((song) => ({ song: bringIn(song, only.id, thing.id), id: only.id })),
    };
  }
  // What follows some chords most likely belongs where they already play.
  const beside = thing.kind === "follow" ? open.find((each) => holds(song, each, thing.chords)) : undefined;
  return {
    label: "Into a section",
    asks: asking("Which section should play it?", open.length, MANY - 1),
    choices: () =>
      rings([
        ...nearest(song, thing.id, open, MANY - 1).map((each) => () => ({
          label: each.name,
          song: bringIn(song, each.id, thing.id),
          shows: each.id,
          goes: each.id,
          likely: each === beside,
        })),
        () => {
          const made = fresh(song);
          return { label: "A new section", song: made.song, shows: made.id, goes: made.id };
        },
      ]),
  };
}

/** Seven chords the next one could be, the highest first. */
function nextChord(desk: Desk, thing: Chords, after: number): Option {
  const { song } = desk.book, next = after + 1;
  const make = (root?: number) => {
    const made = addChord(song, thing.id, after, root);
    return { song: made, chord: get(made, thing.id, "chords").chords[next]! };
  };
  return {
    label: "Another chord",
    asks: "Where should it go next?",
    choices: () => {
      const likely = make().chord.root;
      return rings([3, 2, 1, 0, -1, -2, -3].map((root) => () => {
        const { song, chord } = make(root);
        return {
          label: `${chordName(song, chord)} · ${chordNumeral(song, chord)}`,
          song,
          shows: thing.id,
          item: next,
          likely: root === likely,
        };
      }));
    },
  };
}

/** What you can do with the notes or hits you've chosen. */
function picked(desk: Desk, thing: Written, chosen: Chosen): Compass {
  const { song } = desk.book, { notes, slice } = chosen, { id, steps } = source(song, thing);
  const points: Compass = {
    left: {
      label: thing.kind === "beat" ? "A beat of these" : "A melody of these",
      act: () => desk.make((song) => apartFrom(song, thing.id, notes)),
    },
  };
  const octave = (up: 7 | -7) => {
    const next = shift(song, id, notes, { up }).song;
    const [before, after] = [song, next].map((each) => get(each, id, "phrase").notes[notes[0]!]!.degree);
    return after! - before! === up ? () => desk.keep(() => next) : null;
  };
  if (thing.kind !== "beat") {
    const up = octave(7), down = octave(-7);
    if (up) points.up = { label: "Octave up", act: up };
    if (down) points.down = { label: "Octave down", act: down };
  }
  // A slice repeats at its own length, unless it takes in more than one time round.
  const long = slice && slice.long <= steps ? slice.long : undefined;
  const next = again(song, id, notes, long);
  if (next) {
    const longer = source(next.song, get(next.song, thing.id, thing.kind) as Written).steps > steps;
    points.right = {
      label: longer ? "Again, twice as long" : "Again",
      act: () => {
        desk.keep(() => next.song);
        // Hold the copy, so you can keep going round.
        desk.look.chosen = {
          notes: next.notes,
          lead: { note: next.notes[0]!, round: chosen.lead?.round ?? 0 },
          slice: longer || !slice || long === undefined ? null : { ...slice, from: slice.from + long },
        };
      },
    };
  }
  return points;
}

function material(desk: Desk, thing: Material): Compass {
  const { song } = desk.book, { item, chosen } = desk.look;
  if (isWritten(thing) && chosen.notes.length) return picked(desk, thing, chosen);
  const points: Compass = { down: intoSection(desk, thing) };
  if (thing.kind === "chords" && item !== null && thing.chords[item]) {
    const chord = thing.chords[item];
    return {
      up: {
        label: chord.seventh ? "Three notes" : "Add the seventh",
        act: () => desk.keep((song) => changeChord(song, thing.id, item, { seventh: !chord.seventh })),
      },
      left: { label: "Split in two", act: () => desk.keep((song) => splitChord(song, thing.id, item)) },
      right: nextChord(desk, thing, item),
      ...(thing.chords.length > 1
        ? {
          down: { label: "Take it out", act: () => desk.keep((song) => removeChord(song, thing.id, item)) },
        }
        : {}),
    };
  }
  switch (thing.kind) {
    case "phrase": {
      const heard = song.things.find((each) => each.kind === "follow" && each.phrase === thing.id);
      const chords = song.things.filter((each) => each.kind === "chords");
      if (heard) points.up = { label: "Hear it with chords", act: () => desk.go(heard.id) };
      else if (chords.length > 1) {
        points.up = {
          label: "Follow chords",
          asks: "Which chords should it follow?",
          choices: () =>
            rings(chords.map((each) => () => {
              const made = follow(song, thing.id, each.id);
              return { label: each.name, song: made.song, shows: made.id, goes: made.id };
            })),
        };
      } else {
        points.up = {
          label: chords.length ? `Follow ${chords[0]!.name}` : "Chords for it",
          act: () => {
            if (chords[0]) desk.make((song) => follow(song, thing.id, chords[0]!.id));
            else {
              desk.make((song) => {
                const made = addChords(song);
                return { song: follow(made.song, thing.id, made.id).song, id: made.id };
              });
            }
          },
        };
      }
      break;
    }
    case "follow":
      points.up = thing.how === "move"
        ? {
          label: "Bend to fit instead",
          act: () => desk.keep((song) => setHow(song, thing.id, "bend")),
        }
        : {
          label: "Move with them instead",
          act: () => desk.keep((song) => setHow(song, thing.id, "move")),
        };
      break;
    case "chords": {
      const sing = (role: "tune" | "bass") => () =>
        desk.make((song) => {
          const made = addPhrase(song, role);
          return follow(made.song, made.id, thing.id);
        });
      points.up = { label: "A melody over them", act: sing("tune") };
      points.right = { label: "A bass under them", act: sing("bass") };
      points.left = nextChord(desk, thing, thing.chords.length - 1);
      return points;
    }
  }
  if (thing.kind === "shape") {
    const turn = (label: string, how: Turn) => () => ({
      label,
      song: turned(song, thing.id, how),
      shows: thing.id,
    });
    const still = couldMove(song, thing.id).slice(0, MANY);
    points.up = {
      label: "Turn it",
      asks: "Which way should it go?",
      choices: () =>
        rings([
          turn("Upside down", "over"),
          turn("Backwards", "back"),
          turn("Twice as slow", "slower"),
          turn("Twice as fast", "faster"),
        ]),
    };
    if (still.length) {
      points.right = {
        label: "Move something",
        asks: "What should it move?",
        choices: () =>
          rings(still.map((each) => () => ({
            label: moving(song, each),
            song: wireTo(song, thing.id, each),
            shows: each.of,
          }))),
      };
    }
  }
  const driven = thing.kind === "shape" ? undefined : putIt(desk, thing.id);
  if (driven) points.right = driven;
  points.left = {
    label: "Another like it",
    act: () => desk.make((song) => another(song, thing.id)),
  };
  return points;
}

/** Play one chord by itself. */
export function strum(desk: Desk, chords: Id, item: number): void {
  const { song } = desk.book, thing = get(song, chords, "chords");
  desk.hear(chords, chordTones(thing.chords[item]!).map((tone) => pitch(song, tone, thing.octave)), 0.7);
}

/** What a part could play from a bar onwards. */
function fromHere(desk: Desk, thing: Section, part: Part, bar: number): Option {
  const { song } = desk.book, at = { section: thing.id, part: part.id, visit: desk.look.visit ?? undefined };
  const { plays: now } = part.stretches[stretchAt(part, bar)]!;
  /** What it's heard through. For a shape, that's whatever it moves. */
  const through = (id: Id): Id[] => {
    const each = find(song, id) as Material;
    return each.kind === "shape" ? each.moves.map(({ of }) => of) : [soundOf(song, each)];
  };
  const already = new Set(playedBy(part).flatMap(through));
  const all = [...new Set(song.things.filter(isMaterial).map((each) => heardAs(song, each.id)))]
    .filter((each) => each.id !== now);
  // Past what you can tell apart, only what plays through the same sound. Its own copy and nothing need room too.
  const room = MANY - 2;
  const some = all.length > room ? all.filter((each) => through(each.id).some((id) => already.has(id))) : all;
  const from = (plays: Id | null) => playFrom(song, at, bar, plays);
  /** Its own copy, which you go to because the point is to change it. */
  const own = (id: Id) => () => {
    const made = playOwn(song, at, bar, id);
    return {
      label: `One like ${find(song, id)!.name}`,
      song: made.song,
      shows: made.id,
      goes: made.id,
      likely: true,
    };
  };
  return {
    label: bar ? `From bar ${bar + 1}` : "Something else",
    asks: asking(
      bar ? `What should it play from bar ${bar + 1}?` : "What should it play?",
      all.length,
      room,
    ),
    choices: () =>
      rings([
        ...(now ? [own(now)] : []),
        ...nearest(song, thing.id, some, room).map((each) => () => ({
          label: each.name,
          song: from(each.id),
          shows: each.id,
        })),
        ...(now ? [() => ({ label: "Nothing", song: from(null), shows: thing.id })] : []),
      ]),
  };
}

function section(desk: Desk, thing: Section): Compass {
  const { song } = desk.book, { item, bar, visit: at } = desk.look;
  const part = item === null ? undefined : thing.parts[item];
  if (part) {
    const now = partOn(part, at === null ? undefined : song.visits[at]);
    const change = (what: Parameters<typeof changePart>[3]) => () =>
      desk.keep((song) => changePart(song, thing.id, part.id, what, at ?? undefined));
    const { plays } = now.stretches[stretchAt(now, bar)]!;
    const heard = playedBy(now).map((id) => find(song, id)!).filter(isPlayed);
    const pitched = heard.some(({ kind }) => kind !== "beat");
    const octaves = [["An octave up", now.octave + 1], ["An octave down", now.octave - 1]] as const;
    const here = { section: thing.id, part: part.id, ...(at === null ? {} : { visit: at }) };
    return {
      up: fromHere(desk, thing, now, bar),
      left: { label: now.silent ? "Let it play" : "Silence it", act: change({ silent: !now.silent }) },
      ...(plays ? { right: { label: `Open ${find(song, plays)!.name}`, act: () => desk.go(plays) } } : {}),
      ...(heard[0]
        ? {
          down: {
            label: "Change its sound",
            asks: "How should it sound here?",
            choices: () =>
              rings([
                ...octaves.filter(([, octave]) => pitched && Math.abs(octave) <= 3).map(
                  ([label, octave]) => () => ({
                    label,
                    song: changePart(song, thing.id, part.id, { octave }, at ?? undefined),
                    shows: thing.id,
                  }),
                ),
                ...waysThrough(song, [here]),
              ]),
          },
        }
        : {}),
    };
  }
  const outside = song.things.filter(isMaterial).filter((each) =>
    !holds(song, thing, each.id) &&
    !song.things.some((other) => other.kind === "follow" && other.phrase === each.id)
  );
  const last = song.visits.findLastIndex((each) => each.section === thing.id);
  const points: Compass = {
    up: {
      label: song.visits.some((each) => each.section === thing.id) ? "Play it again" : "Add it to the song",
      act: () => {
        desk.keep((song) => visit(song, thing.id, last < 0 ? song.visits.length : last + 1));
        desk.go(thing.id, { visit: last < 0 ? desk.book.song.visits.length - 1 : last + 1 });
      },
    },
    right: {
      label: "Then a new section",
      asks: "What should it start with?",
      choices: () =>
        rings([
          () => {
            const made = andThen(song, thing.id);
            return {
              label: `The same as ${thing.name}`,
              song: made.song,
              shows: made.id,
              goes: made.id,
              likely: true,
            };
          },
          () => {
            const made = andThenEmpty(song, thing.id);
            return { label: "Nothing yet", song: made.song, shows: made.id, goes: made.id };
          },
        ]),
    },
    down: { label: "Go to the core", act: () => desk.go(CORE, { item: at ?? Math.max(0, last) }) },
  };
  const bring = (ids: readonly Id[]) => ids.reduce((next, id) => bringIn(next, thing.id, id), song);
  const over = chordsIn(song, thing.id)?.name;
  const fresh = (label: string, role: Role) => () => {
    const made = addPart(song, thing.id, role);
    return { label, song: made.song, shows: made.id, goes: made.id };
  };
  // The new ones always have room.
  const room = MANY - 5;
  points.left = {
    label: "Add a part",
    asks: asking("What should it play?", outside.length, room),
    choices: () =>
      rings([
        ...nearest(song, thing.id, outside, room).map((each, i) => () => ({
          label: each.name,
          song: bring([each.id]),
          shows: each.id,
          likely: i === 0,
        })),
        ...(outside.length > 1 && outside.length <= room
          ? [() => ({ label: "All of them", song: bring(outside.map((each) => each.id)), shows: thing.id })]
          : []),
        fresh(over ? `A melody over ${over}` : "A new melody", "tune"),
        fresh(over ? `A bass under ${over}` : "A new bass", "bass"),
        fresh("New chords", "chords"),
        fresh("A new beat", "beat"),
      ]),
  };
  return points;
}

function core(desk: Desk): Compass {
  const { song } = desk.book;
  const at = desk.look.item;
  const here = at === null ? undefined : song.visits[at];
  if (at === null || !here) return {};
  const name = get(song, here.section, "section").name;
  const shift = (to: number) => () => {
    desk.keep((song) => moveVisit(song, at, to));
    desk.look.item = to;
  };
  return {
    up: {
      label: `${name} again`,
      act: () => {
        desk.keep((song) => visit(song, here.section, at + 1));
        desk.look.item = at + 1;
      },
    },
    down: { label: `Open ${name}`, act: () => desk.go(here.section, { visit: at }) },
    ...(at > 0 ? { left: { label: "Earlier", act: shift(at - 1) } } : {}),
    ...(at < song.visits.length - 1 ? { right: { label: "Later", act: shift(at + 1) } } : {}),
  };
}

/** Take away what you're holding: the chosen thing inside a ring, or the ring itself. */
export function takeAway(desk: Desk): void {
  const { look } = desk, { song } = desk.book;
  if (look.near === null) return;
  const { item } = look;
  if (look.near === CORE) {
    if (item === null) return;
    desk.keep((song) => removeVisit(song, item));
    look.item = desk.book.song.visits.length ? Math.min(item, desk.book.song.visits.length - 1) : null;
    if (look.item === null) desk.go(null);
    return;
  }
  const thing = find(song, look.near)!;
  if (isWritten(thing) && look.chosen.notes.length) {
    desk.keep((song) => takeOut(song, source(song, thing).id, look.chosen.notes));
    look.chosen = nothing;
  } else if (thing.kind === "chords" && item !== null) {
    desk.keep((song) => removeChord(song, thing.id, item));
    look.item = null;
  } else if (thing.kind === "section" && item !== null) {
    desk.keep((song) => removePart(song, thing.id, thing.parts[item]!.id));
    look.item = null;
  } else {
    const before = song.things.length;
    desk.keep((song) => remove(song, thing.id));
    if (desk.book.song === song) return;
    // Without a wave or a filter you're still working on the sound it was in.
    desk.go(isMaking(thing) || isEffect(thing) ? users(song, thing.id)[0] ?? null : null);
    const others = before - desk.book.song.things.length - 1;
    desk.say(
      `Removed ${thing.name}${others > 0 ? ` and ${others} that needed it` : ""}. Undo brings it back.`,
    );
  }
}
