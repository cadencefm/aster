import assert from "node:assert/strict";
import type { Desk } from "../web/desk.ts";
import { compass } from "../web/sky/compass.ts";
import { controls } from "../web/sky/controls.ts";
import { join } from "../web/sky/join.ts";
import { blank } from "../web/sky/look.ts";
import { orbits } from "../web/sky/orbits.ts";
import { addPhrase, emptySong, remove } from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { read, write } from "../web/song/file.ts";
import { CORE, type Id, type Song } from "../web/song/model.ts";
import { plan } from "../web/song/plan.ts";
import { kits } from "../web/song/patch.ts";
import { rename } from "../web/song/things.ts";

const LONG = "A long walk home through the quiet snow";

/** Someone who does whatever comes to hand. The same seed always does the same things. */
class Wanderer {
  /** Everything they've done, or tried to. */
  readonly did: string[] = [];
  #seed: number;
  constructor(seed: number) {
    this.#seed = seed;
  }

  #chance(): number {
    this.#seed = (this.#seed * 1664525 + 1013904223) >>> 0;
    return this.#seed / 2 ** 32;
  }
  #pick<T>(all: readonly T[]): T | undefined {
    return all[Math.floor(this.#chance() * all.length)];
  }
  /** One of these, or none of them. */
  #perhaps(count: number): number | null {
    return count && this.#chance() < 0.6 ? Math.floor(this.#chance() * count) : null;
  }

  /** Do one thing to a song. You get the same one back if it couldn't be done. */
  step(song: Song): Song {
    const thing = this.#pick(song.things), what = this.#chance();
    if (!thing || what < 0.05) return this.#press(song, song.visits.length ? CORE : null);
    if (what < 0.12) return this.#try(`remove ${thing.name}`, () => remove(song, thing.id), song);
    if (what < 0.17) return this.#try(`rename ${thing.name}`, () => rename(song, thing.id, LONG), song);
    if (what < 0.37) return this.#drag(song, thing.id);
    if (what < 0.5) return this.#turn(song, thing.id);
    return this.#press(song, thing.id);
  }

  /** Aster can say no, in words. Anything else that goes wrong is a mistake of ours. */
  #try(what: string, change: () => Song, song: Song): Song {
    this.did.push(what);
    try {
      return change();
    } catch (error) {
      if (error instanceof Error && error.constructor === Error) return song;
      throw error ?? new Error("It said no without saying why.");
    }
  }

  #look(song: Song, near: Id | null) {
    const thing = song.things.find(({ id }) => id === near);
    const inside = near === CORE
      ? song.visits.length
      : thing?.kind === "chords"
      ? thing.chords.length
      : thing?.kind === "section"
      ? thing.parts.length
      : 0;
    const visits = song.visits.flatMap(({ section }, i) => section === near ? [i] : []);
    const visit = this.#perhaps(visits.length);
    return {
      ...blank(),
      near,
      item: this.#perhaps(inside) ?? (near === CORE ? 0 : null),
      visit: visit === null ? null : visits[visit]!,
    };
  }

  #drag(song: Song, carried: Id): Song {
    const onto = this.#pick(song.things)!;
    const part = onto.kind === "section" ? this.#perhaps(onto.parts.length) : null;
    const made = join(song, carried, onto.id, part === null ? null : { part, bar: 0 });
    if (!made) return song;
    return this.#try(`drop ${carried} on ${onto.id}: ${made.verb}`, () => made.run(song).song, song);
  }

  #turn(song: Song, near: Id): Song {
    const dial = this.#pick(controls(song, this.#look(song, near)));
    if (!dial) return song;
    const [low, high] = dial.range, to = this.#pick([low, high, low + this.#chance() * (high - low)])!;
    return this.#try(`turn ${dial.name} at ${near} to ${to}`, () => dial.set(song, to), song);
  }

  #press(song: Song, near: Id | null): Song {
    let now = song;
    const keep = (change: (song: Song) => Song) => now = this.#try("  and keep it", () => change(now), now);
    const desk = {
      book: { song },
      look: this.#look(song, near),
      came: null,
      player: { playing: false },
      keep,
      make: (change: (song: Song) => { song: Song }) => keep((song) => change(song).song),
      go() {},
      hear() {},
      say() {},
      refresh() {},
    } as unknown as Desk;
    const option = this.#pick(Object.values(compass(desk)).filter((each) => each !== undefined));
    if (!option) return song;
    const what = `press ${option.label} at ${near}`;
    if ("choices" in option) {
      return this.#try(what, () => {
        const choice = this.#pick(option.choices())!;
        this.did.push(`  and choose ${choice.label}`);
        return choice.song;
      }, song);
    }
    this.did.push(what);
    option.act();
    return now;
  }
}

/** Everything in a song as text, with its settings always in the same order. */
const spelled = (song: Song) =>
  JSON.stringify(
    song,
    (_, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1))
        : value,
  );

/** A song that couldn't be opened again would be lost, and one that couldn't be played would fall silent. */
function whole(song: Song): void {
  // Compared as text, because a list of every difference between two songs is no help to anyone.
  assert.ok(spelled(read(write(song))) === spelled(song), "it opens as a different song");
  plan(song, "song");
  for (const { id, kind } of song.things) {
    if (kind === "section" || kind === "shape") plan(song, { thing: id });
  }
  kits(song);
  orbits(song);
}

Deno.test("whatever you do to a song, it still plays and opens again just as you left it", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const someone = new Wanderer(seed);
    let song = seed % 2 ? firstLight() : addPhrase(emptySong()).song;
    for (let i = 0; i < 40; i++) {
      try {
        const next = someone.step(song);
        if (next !== song) whole(song = next);
      } catch (error) {
        const steps = someone.did.slice(-8).map((each) => `\n  ${each}`).join("");
        throw new Error(`Someone ${seed} broke a song. The last of what they did:${steps}`, { cause: error });
      }
    }
  }
});
