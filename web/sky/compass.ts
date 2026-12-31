// The compass points at what you can do next with what you're holding. It starts
// with three ways to begin, and every thing you make adds a direction.
import type { Choice, Desk, Option } from "../desk.ts";
import {
  addBeat,
  addChord,
  addChords,
  addPhrase,
  addSection,
  again,
  andThen,
  another,
  apartFrom,
  bringIn,
  changeChord,
  changePart,
  changeStage,
  follow,
  moveVisit,
  ownSound,
  remove,
  removeChord,
  removePart,
  removeVisit,
  setHow,
  setSound,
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
  isMaterial,
  type Material,
  partOn,
  type Section,
  sections,
  type Song,
  type Sound,
  type Wave,
} from "../song/model.ts";
import { chordName, chordNumeral, chordTones, pitch } from "../song/pitch.ts";
import { heads } from "../song/play.ts";
import { handles, presets } from "../song/sounds.ts";
import { type Chosen, isWritten, nothing, source, type Written } from "./chosen.ts";
import type { Way } from "./fan.ts";
import { CORE } from "./seats.ts";

export type Compass = Partial<Record<Way, Option>>;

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
      return material(desk, thing);
    case "sound":
      return sound(desk, thing);
    case "section":
      return section(desk, thing);
    default:
      return {};
  }
}

/** The rings you could have. One that can't be made is left out, unless none of them can. */
function rings(makes: readonly (() => Choice)[]): Choice[] {
  let why: unknown;
  const made = makes.flatMap((make) => {
    try {
      return [make()];
    } catch (error) {
      why = error;
      return [];
    }
  });
  if (!made.length) throw why;
  return made;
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
  return section.parts.some((part) => part.plays === heard || part.plays === id);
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
  return {
    label: "Into a section",
    asks: "Which section should play it?",
    choices: () =>
      rings([
        ...open.map((each) => () => ({
          label: each.name,
          song: bringIn(song, each.id, thing.id),
          shows: each.id,
          goes: each.id,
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
  points.left = {
    label: "Another like it",
    act: () => desk.make((song) => another(song, thing.id)),
  };
  return points;
}

const waves: Readonly<Record<Wave, string>> = {
  sine: "Sine",
  triangle: "Triangle",
  saw: "Saw",
  square: "Square",
};

function sound(desk: Desk, thing: Sound): Compass {
  const { song } = desk.book, { piece } = desk.look;
  const patch = thing.pieces[piece]?.patch ?? thing.pieces[0]!.patch;
  const wave = handles(patch).wave, stage = patch.stages[wave];
  const using = users(song, thing.id);
  const points: Compass = {};
  if (stage?.kind === "wave") {
    const others = (Object.keys(waves) as Wave[]).filter((each) => each !== stage.wave);
    points.up = {
      label: "Another wave",
      asks: "What should it be made from?",
      choices: () =>
        rings(others.map((each) => () => ({
          label: waves[each],
          song: changeStage(song, thing.id, piece, wave, "wave", { wave: each }),
          shows: thing.id,
        }))),
    };
  }
  if (thing.pieces.length === 1) {
    // The one it still is, untouched, wouldn't be another.
    const now = JSON.stringify(thing.pieces);
    const others = presets.filter((each) => each.pieces.length === 1 && JSON.stringify(each.pieces) !== now);
    points.right = {
      label: "Another sound",
      asks: "Which sound should it start from?",
      choices: () =>
        rings(others.map((each) => () => ({
          label: each.name,
          song: setSound(song, thing.id, each),
          shows: thing.id,
        }))),
    };
  }
  const user = using[0];
  if (user) {
    if (using.length > 1) {
      points.left = {
        label: "Split it off",
        asks: "Which one should have its own copy?",
        choices: () =>
          rings(using.map((each) => () => {
            const made = ownSound(song, each.id);
            return { label: each.name, song: made.song, shows: each.id, goes: made.id };
          })),
      };
    }
    points.down = { label: `Back to ${user.name}`, act: () => desk.go(user.id) };
  }
  return points;
}

/** What plays through a sound. */
function users(song: Song, sound: Id) {
  return song.things.filter((each) => isMaterial(each) && each.kind !== "follow").filter((each) =>
    each.sound === sound
  );
}

/** Play the home note through a sound, in the range of what uses it. */
export function sample(desk: Desk, sound: Id): void {
  const { song } = desk.book, user = users(song, sound)[0];
  if (!user) return;
  const home = user.kind === "beat" ? 60 : pitch(song, 0, user.octave);
  desk.hear(user.id, [home], 0.75, desk.look.piece);
}

/** Play one chord by itself. */
export function strum(desk: Desk, chords: Id, item: number): void {
  const { song } = desk.book, thing = get(song, chords, "chords");
  desk.hear(chords, chordTones(thing.chords[item]!).map((tone) => pitch(song, tone, thing.octave)), 0.7);
}

/** Whether a thing is part of what's playing at this moment. */
export function sounding({ book: { song }, player }: Desk, id: Id): boolean {
  if (!player.playing) return false;
  const now = heads(song, player.what, player.position);
  return now.has(id) || users(song, id).some((each) => now.has(each.id));
}

function section(desk: Desk, thing: Section): Compass {
  const { song } = desk.book, { item, visit: at } = desk.look;
  const part = item === null ? undefined : thing.parts[item];
  if (part) {
    const now = partOn(part, at === null ? undefined : song.visits[at]);
    const change = (what: Parameters<typeof changePart>[3]) => () =>
      desk.keep((song) => changePart(song, thing.id, part.id, what, at ?? undefined));
    const pitched = find(song, part.plays)!.kind !== "beat";
    return {
      ...(pitched
        ? {
          up: { label: "Octave up", act: change({ octave: Math.min(3, now.octave + 1) }) },
          down: { label: "Octave down", act: change({ octave: Math.max(-3, now.octave - 1) }) },
        }
        : {}),
      left: { label: now.silent ? "Let it play" : "Silence it", act: change({ silent: !now.silent }) },
      right: { label: `Open ${find(song, part.plays)!.name}`, act: () => desk.go(part.plays) },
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
      act: () => desk.make((song) => andThen(song, thing.id)),
    },
    down: { label: "Go to the core", act: () => desk.go(CORE, { item: at ?? Math.max(0, last) }) },
  };
  const [first, ...more] = outside;
  if (first && !more.length) {
    points.left = {
      label: `Bring in ${first.name}`,
      act: () => desk.keep((song) => bringIn(song, thing.id, first.id)),
    };
  } else if (first) {
    const bring = (ids: readonly Id[]) => ids.reduce((next, id) => bringIn(next, thing.id, id), song);
    points.left = {
      label: "Bring in",
      asks: "What should it play?",
      choices: () =>
        rings([
          ...outside.map((each) => () => ({ label: each.name, song: bring([each.id]), shows: each.id })),
          () => ({ label: "All of them", song: bring(outside.map((each) => each.id)), shows: thing.id }),
        ]),
    };
  }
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
    desk.go(null);
    const others = before - desk.book.song.things.length - 1;
    desk.say(
      `Removed ${thing.name}${others > 0 ? ` and ${others} that needed it` : ""}. Undo brings it back.`,
    );
  }
}
