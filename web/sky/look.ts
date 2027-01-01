// What you're looking at and holding. None of this is part of the song.
import type { Draft } from "../desk/book.ts";
import type { Choice } from "../desk/option.ts";
import {
  CORE,
  find,
  get,
  type Id,
  once,
  type PartId,
  type Song,
  type Thing,
  type Where,
} from "../song/model.ts";
import type { Bead } from "../song/effects.ts";
import { heardOn, strips } from "../song/mixing.ts";
import type { Near, Trigger } from "../song/triggers.ts";
import type { Lifts } from "../song/shape.ts";
import type { Spot } from "../song/visits.ts";
import type { Loud, Pressed, Sounding } from "../sound/messages.ts";
import { type Chosen, nothing, stillChosen } from "./chosen.ts";
import type { Way } from "./fan.ts";
import { type Point, type Slot, type Span, spanOf } from "./ring.ts";

/** Choices open beside the ring you're at. */
export interface Offer {
  readonly way: Way;
  readonly asks: string;
  readonly choices: readonly Choice[];
  /** What you're trying of them. Once it's over, something else has changed the song they were made from. */
  readonly draft: Draft;
  /** The one you're trying. */
  readonly aim: number | null;
}

export interface Look {
  /** The ring you're at, or null for the whole sky. The layout decides it from the view. */
  near: Where | null;
  /** A chord, a part or a visit chosen inside that ring. */
  item: number | null;
  /** The bar you pressed in the chosen part. */
  bar: number;
  /** The visit you came to a section from. Null means every time it plays. */
  visit: number | null;
  /** An empty spot you pressed, waiting for you to choose what goes there. */
  spot: Point | null;
  hover: Where | null;
  carried: { id: Id; at: Point } | null;
  /** What letting go of the carried thing here would do. */
  join: { onto: Where; verb: string; slot?: Slot } | null;
  /** An effect you're pulling along its line or off it, and what letting go here would do. */
  pulled: { bead: Bead; at: Point; verb: string | null } | null;
  /** Notes or hits chosen inside that ring. */
  chosen: Chosen;
  /** The notes or hits under your hand, and what letting go or turning would do to them. */
  held: { notes: readonly number[]; doing: "moving" | "leaving" | "loudness" } | null;
  /** The part of the ring you're sweeping across. */
  sweep: { from: number; to: number; inner: number; outer: number } | null;
  /** Where on the rim you're pointing, in turns. */
  rim: number | null;
  /**
   * The range that ring's notes were written in when you came to it. Nothing you write in it moves the others. It
   * only grows when you take a note out of it altogether, so you can still see that note.
   */
  written: { id: Id; range: Span } | null;
  /** The pitches it has room for while your hand is on it, whatever your hand does. */
  span: { id: Id; span: Span } | null;
  offer: Offer | null;
}

export function blank(): Look {
  return {
    near: null,
    item: null,
    bar: 0,
    visit: null,
    spot: null,
    hover: null,
    carried: null,
    join: null,
    pulled: null,
    chosen: nothing,
    held: null,
    sweep: null,
    rim: null,
    written: null,
    span: null,
    offer: null,
  };
}

/** How many things you can choose one of in a ring: its chords, its parts or the song's visits. */
export function inside(song: Song, near: Where | null): number {
  if (near === CORE) return song.visits.length;
  const thing = find(song, near);
  return thing?.kind === "chords" ? thing.chords.length : thing?.kind === "section" ? thing.parts.length : 0;
}

/** The degrees a ring has room for, which at the ring you're at stay as they were when you came. */
export function spanAt({ written, span }: Look, song: Song, thing: Thing): Span {
  if (span?.id === thing.id) return span.span;
  return spanOf(song, thing, written?.id === thing.id ? written.range : null);
}

/** Let go of whatever a change to the song took away, or moved from where you chose it. */
export function keepUp(look: Look, song: Song, before: Song): void {
  const near = find(song, look.near);
  if (near) look.chosen = stillChosen(look.chosen, near.id, song, before);
  if (look.item !== null && look.item >= inside(song, look.near)) look.item = null;
  if (near?.kind === "section") look.bar = Math.min(look.bar, near.bars - 1);
  if (look.visit !== null && song.visits[look.visit]?.section !== look.near) look.visit = null;
  // An empty sky offers you a start. Once there's something in it again, that's out of the way.
  if (!song.things.length) look.spot ??= { x: 0, y: 0 };
  else if (!before.things.length && !look.offer) look.spot = null;
}

/** No playheads, for when nothing is playing. */
export const nowhere: ReadonlyMap<Id, number> = new Map();

export interface Moment {
  readonly playing: boolean;
  /** How far round it is, if that's the song, or everything in the sky until there is one. */
  readonly turn: number | null;
  /** The visit the song has got to. */
  readonly spot: Spot | undefined;
  /** The parts you hear, when that's not a whole section. */
  readonly parts: ReadonlySet<PartId> | null;
  readonly heads: ReadonlyMap<Id, number>;
  /** The same, without chords that are only being followed. Nobody hears those. */
  readonly struck: ReadonlyMap<Id, number>;
  /** What begins near now, for as far back and on as you ask. */
  readonly begins: (near: Near) => readonly Trigger[];
  /** Every note you can hear, by the sound it goes through. That can go on after the music stops. */
  readonly sounding: ReadonlyMap<Id, readonly Sounding[]>;
  /** How far shapes have moved each thing from where it rests. */
  readonly lifts: Lifts;
  /** How loud each strip is. */
  readonly loud: ReadonlyMap<Id, Loud>;
  /** What each compressor is doing. */
  readonly presses: ReadonlyMap<Id, Pressed>;
  /** How loud all of it is. */
  readonly main: number;
  /** How loud all of it was, round the song, the last time it came by. */
  readonly round: Float32Array;
}

const hues = {
  phrase: ["#ffcb86", "#8fc4ff", "#ffa3a0", "#e9e08c", "#ffb7d5", "#9fe3c0"],
  chords: ["#bba6ff", "#8fa4ff", "#dba0f5"],
  beat: ["#ff8f9f", "#ffad85", "#f58fd0"],
  shape: ["#c6ea8c", "#9fe6a0", "#e4ec94"],
  section: ["#a9c9ff", "#9fd9e8", "#c3bdff", "#b8d6c8"],
  sound: ["#7fdcca"],
  kit: ["#7fdcca"],
  strip: ["#7fdcca"],
} as const;

/** What sounds are made from and go through is coloured by what it does, so you can tell it apart without reading it. */
const makings = {
  wave: { sine: "#86c5ff", triangle: "#8fb0ff", saw: "#a59bff", square: "#c79bf5" },
  filter: { low: "#ffd8a3", band: "#ffc9b0", high: "#fff0b8" },
  envelope: "#f3a8d0",
  noise: "#b4c0dc",
  drive: "#ff7a4d",
  compressor: "#e46bff",
  room: "#8fa0ff",
  echo: "#6fd0ff",
} as const;

/** How many things of its own kind each thing comes after. */
const turns = once((song: Song) => {
  const counts = new Map<string, number>();
  return new Map(song.things.map(({ id, kind }) => {
    const before = counts.get(kind) ?? 0;
    counts.set(kind, before + 1);
    return [id, before];
  }));
});

/** What each strip hears first. */
const first = once((song: Song) => new Map(strips(song).map(({ id }) => [id, heardOn(song, id)[0]])));

/** Each thing keeps a colour of its own, and what it feeds borrows it. */
export function colour(song: Song, thing: Thing): string {
  if (thing.kind === "follow") return colour(song, get(song, thing.phrase, "phrase"));
  if (thing.kind === "strip") {
    // An instrument is the colour of the first thing you hear it play, and a return is the colour of what it does.
    const from = thing.hears.length ? first(song).get(thing.id) : thing.through[0];
    if (from) return colour(song, get(song, from));
  }
  switch (thing.kind) {
    case "wave":
      return makings.wave[thing.shape];
    case "filter":
      return makings.filter[thing.pass];
    case "envelope":
    case "noise":
    case "drive":
    case "compressor":
    case "room":
    case "echo":
      return makings[thing.kind];
  }
  const set = hues[thing.kind];
  return set[(turns(song).get(thing.id) ?? 0) % set.length]!;
}

export function kindName(thing: Thing): string {
  return {
    phrase: "Melody",
    chords: "Chords",
    follow: "Follow",
    beat: "Beat",
    shape: "Shape",
    sound: "Sound",
    kit: "Kit",
    wave: "Wave",
    noise: "Noise",
    envelope: "Envelope",
    filter: "Filter",
    drive: "Drive",
    compressor: "Compressor",
    room: "Room",
    echo: "Echo",
    strip: thing.kind === "strip" && !thing.hears.length ? "Return" : "Strip",
    section: "Section",
  }[
    thing.kind
  ];
}
