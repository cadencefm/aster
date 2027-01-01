// What the page says about where you are, and how far a change you make there would be heard.
import { counted } from "../sky/amounts.ts";
import { kindName, type Look, type Offer } from "../sky/look.ts";
import { goingThrough } from "../song/effects.ts";
import { isPart } from "../song/making.ts";
import { heardOn, sendersTo } from "../song/mixing.ts";
import {
  find,
  get,
  type Id,
  isEffect,
  isMaking,
  type PartId,
  type Section,
  sectionOn,
  type Song,
  soundsOf,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  stretchAt,
  type Strip,
  users,
  type Where,
} from "../song/model.ts";
import { type Playing, thingIn, visitAt } from "../song/playing.ts";
import { spots, spotsOf } from "../song/visits.ts";
import { heardIn } from "../song/ways.ts";

const list = new Intl.ListFormat("en");
const places = new Intl.PluralRules("en", { type: "ordinal" });
const endings: Partial<Record<Intl.LDMLPluralRule, string>> = { one: "st", two: "nd", few: "rd" };
/** 1st, 2nd, 3rd, 4th and so on. */
export const nth = (count: number): string => `${count}${endings[places.select(count)] ?? "th"}`;

/** What you can do from the sky, when you aren't at a ring. Without a keyboard, there's only what fingers can do. */
export function hint(song: Song, { near }: Look, moved: boolean, keyboard: boolean): string {
  if (near || !song.things.length) return "";
  if (moved && !keyboard) return "Drag to look around, and pinch to come closer.";
  return moved
    ? "Scroll to look around, pinch to come closer, Shift and scroll to spread things out."
    : "Press a ring to go to it, or pinch towards it. Drag one onto another to join them. Press the sky to add something.";
}

/** What kind of ring you're at, unless its name already says. */
export function kind(song: Song, near: Where): string {
  const thing = find(song, near), name = thing ? kindName(thing) : "Core";
  return (thing ?? song).name.startsWith(name) ? "" : name;
}

/** What you're choosing, or how to keep the one you're trying. There's a key for it if you have a keyboard. */
export function asked({ asks, choices, aim }: Offer, key: string | null, turns: boolean): string {
  const trying = choices[aim ?? -1];
  if (trying) return `${trying.label}. Press it ${key === null ? "" : `or ${key} `}to keep it.`;
  return turns ? `${asks} ${key === null ? "Drag" : "Scroll or drag"} through all ${choices.length}.` : asks;
}

/** Say how far a change made here would be heard. */
export function reach(song: Song, look: Look): string {
  const thing = find(song, look.near);
  if (!thing) {
    return `${counted(song.visits.length, "visit")}. Drag one to move it.`;
  }
  if (thing.kind === "section") return played(song, thing, look);
  if (thing.kind === "strip") return mixed(song, thing);
  if (isEffect(thing)) return passing(song, thing.id);
  const sounds = isMaking(thing)
    ? soundsOf(song, thing.id)
    : isPart(song, thing)
    ? users(song, thing.id)
    : [];
  const shared = sounds.length > 1 ? `Shared by ${few(song, sounds, "sounds", Infinity)}. ` : "";
  const heard = heardIn(song, thing.id).map((section) => {
    const times = spotsOf(song, section.id).length;
    return times === 1 ? section.name : `${section.name} ×${times}`;
  });
  if (!heard.length) return `${shared}Not in a section yet`;
  // Past a few, how many says more than which.
  return `${shared}Changes here reach ${heard.length > 5 ? `${heard.length} sections` : list.format(heard)}`;
}

/** A few names, or how many there are. */
function few(song: Song, ids: readonly Id[], what: string, most = 4): string {
  return ids.length > most ? `${ids.length} ${what}` : list.format(ids.map((each) => get(song, each).name));
}

/** When a section is heard, or what the part you chose plays. */
function played(song: Song, section: Section, look: Look): string {
  const visit = look.visit === null ? undefined : song.visits[look.visit];
  const part = look.item === null ? undefined : sectionOn(section, visit).parts[look.item];
  const how = look.visit === null ? times(song, section, part?.id) : `Only ${turnOf(song, look.visit)} time`;
  if (!part) return how;
  const plays = part.stretches[stretchAt(part, look.bar)]!.plays;
  return `${plays === null ? "A rest" : get(song, plays).name}. ${how}`;
}

/** How often a section is heard, and how many of those are different, in all of it or in one part. */
function times(song: Song, { id }: Section, part: PartId | undefined): string {
  const heard = spotsOf(song, id);
  if (!heard.length) return "Not in the song yet";
  if (heard.length === 1) return "Heard once";
  const own = heard.filter(({ visit: { changes } }) =>
    part === undefined ? Object.keys(changes).length : changes[part]
  );
  return `Heard ${heard.length} times, ${
    own.length ? `${own.length} of them its own way` : "always like this"
  }`;
}

/** Which of a section's visits this is. */
function turnOf(song: Song, visit: number): string {
  const { section } = spots(song)[visit]!;
  const count = spotsOf(song, section.id).findIndex(({ index }) => index === visit) + 1;
  return `the ${["first", "second", "third"][count - 1] ?? nth(count)}`;
}

/** What goes through an effect, and where. */
function passing(song: Song, id: Id): string {
  const all = goingThrough(song, id), using = users(song, id);
  if (!using.length) return "Nothing goes through it yet";
  if (!all.length) return `On ${few(song, using, "strips", 2)}`;
  const goes = all.length === 1 ? "goes" : "go";
  return `${few(song, all, "parts")} ${goes} through it in ${few(song, using, "sections")}`;
}

/** What comes out on a strip. */
function mixed(song: Song, { id, hears }: Strip): string {
  if (!hears.length) {
    return `Sent some of ${few(song, sendersTo(song, id).map((each) => each.id), "strips", 2)}`;
  }
  const all = heardOn(song, id);
  return `${few(song, all, "parts", 2)} ${all.length === 1 ? "comes" : "come"} out here`;
}

/** What's playing and where it has got to, in bars and beats. */
export function whereabouts(
  song: Song,
  { what, whole, position }: { what: Playing; whole: boolean; position: number },
): string {
  const spot = whole ? visitAt(song, what, position) : undefined, local = position - (spot?.start ?? 0);
  const name = spot
    ? spot.section.name
    : whole
    ? song.things.length ? "Everything" : ""
    : thingIn(song, what)?.name ?? "";
  const bar = Math.floor(local / STEPS_PER_BAR) + 1;
  const beat = Math.floor(local % STEPS_PER_BAR / STEPS_PER_BEAT) + 1;
  return `${name} ${bar}.${beat}`.trimStart();
}
