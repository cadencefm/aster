// The compass points at what you can do next with what you're holding. It starts
// with three ways to begin, and every thing you make adds a direction.
import type { Desk, Option } from "../desk.ts";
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
import { handles, presets } from "../song/sounds.ts";
import { type Chosen, isWritten, nothing, source, type Written } from "./chosen.ts";
import { SCORE } from "./seats.ts";

export type Way = "up" | "left" | "down" | "right";
export type Compass = Partial<Record<Way, Option>>;

export function compass(desk: Desk): Compass {
  const { song } = desk.book, { look } = desk;
  if (look.near === null) return look.spot ? begin(desk) : {};
  if (look.near === SCORE) return score(desk);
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
  const { song } = desk.book;
  const fresh = () =>
    desk.make((song) => {
      const made = addSection(song);
      return { song: bringIn(made.song, made.id, thing.id), id: made.id };
    });
  const open = sections(song).filter((each) => !holds(song, each, thing.id));
  if (!open.length) {
    return { label: sections(song).length ? "In a new section" : "Into a section", act: fresh };
  }
  const put = (into: Section) => () => {
    desk.keep((song) => bringIn(song, into.id, thing.id));
    desk.go(into.id);
  };
  return {
    label: open.length === 1 ? `Into ${open[0]!.name}` : "Into a section",
    act: open.length === 1 && sections(song).length === 1 ? put(open[0]!) : () =>
      desk.choose("Put it in", [
        ...open.map((each) => ({ label: each.name, act: put(each) })),
        { label: "A new section", act: fresh },
      ]),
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
      right: {
        label: "Another chord",
        act: () => {
          desk.keep((song) => addChord(song, thing.id, item));
          desk.look.item = item + 1;
        },
      },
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
          act: () =>
            desk.choose(
              "Follow",
              chords.map((each) => ({
                label: each.name,
                act: () => desk.make((song) => follow(song, thing.id, each.id)),
              })),
            ),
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
      points.left = {
        label: "Another chord",
        act: () => {
          desk.keep((song) => addChord(song, thing.id, thing.chords.length - 1));
          desk.look.item = thing.chords.length;
        },
      };
      return points;
    }
  }
  points.left = {
    label: "Another like it",
    act: () => desk.make((song) => another(song, thing.id)),
  };
  return points;
}

const order: readonly Wave[] = ["sine", "triangle", "saw", "square"];

function sound(desk: Desk, thing: Sound): Compass {
  const { song } = desk.book, { piece } = desk.look;
  const patch = thing.pieces[piece]?.patch ?? thing.pieces[0]!.patch;
  const wave = handles(patch).wave, stage = patch.stages[wave];
  const users = song.things.filter((each) =>
    isMaterial(each) && each.kind !== "follow" && each.sound === thing.id
  );
  const points: Compass = {};
  if (stage?.kind === "wave") {
    const next = order[(order.indexOf(stage.wave) + 1) % order.length]!;
    points.up = {
      label: `Try a ${next}`,
      act: () => {
        desk.keep((song) => changeStage(song, thing.id, piece, wave, "wave", { wave: next }));
        sample(desk, thing);
      },
    };
  }
  if (thing.pieces.length === 1) {
    const choices = presets.filter((each) => each.pieces.length === 1);
    points.right = {
      label: "Another sound",
      act: () =>
        desk.choose(
          "Start from",
          choices.map((each) => ({
            label: each.name,
            act: () => {
              desk.keep((song) => setSound(song, thing.id, each));
              sample(desk, thing);
            },
          })),
        ),
    };
  }
  const user = users[0];
  if (user) {
    if (users.length > 1) {
      points.left = {
        label: "Split it off",
        act: () =>
          desk.choose(
            "Its own copy for",
            users.map((each) => ({
              label: each.name,
              act: () => desk.make((song) => ownSound(song, each.id)),
            })),
          ),
      };
    }
    points.down = { label: `Back to ${user.name}`, act: () => desk.go(user.id) };
  }
  return points;
}

/** Play a note through a sound, in the range of what uses it. */
export function sample(desk: Desk, thing: Sound): void {
  const user = desk.book.song.things.find((each) =>
    isMaterial(each) && each.kind !== "follow" && each.sound === thing.id
  );
  if (!user || user.kind === "sound" || user.kind === "section" || user.kind === "follow") return;
  const octave = user.kind === "beat" ? 0 : user.octave;
  desk.hear(user.id, [60 + octave * 12], 0.75, desk.look.piece);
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
    down: { label: "See the song", act: () => desk.go(SCORE, { item: at ?? Math.max(0, last) }) },
  };
  if (outside.length) {
    points.left = {
      label: "Bring in…",
      act: () => {
        const bring = (ids: readonly Id[]) => () =>
          desk.keep((song) => ids.reduce((next, id) => bringIn(next, thing.id, id), song));
        desk.choose("Bring in", [
          ...outside.map((each) => ({ label: each.name, act: bring([each.id]) })),
          ...(outside.length > 1
            ? [{ label: "All of them", act: bring(outside.map((each) => each.id)) }]
            : []),
        ]);
      },
    };
  }
  return points;
}

function score(desk: Desk): Compass {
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
  if (look.near === SCORE) {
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
