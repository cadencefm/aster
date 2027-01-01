// What you play key by key, on anything that has keys: one you've connected, or the one on the page.
import { keyOn, type Keys, keysAt } from "../song/byhand.ts";
import { find, type Id, isPlayed, playedBy, sectionOn, type Song, stretchAt } from "../song/model.ts";
import type { Player } from "../sound/player.ts";
import type { Desk } from "./desk.ts";

/** A key that's down, or that the pedal is holding. */
interface Down {
  readonly from: string;
  readonly key: number;
  /** Whether a finger is still on it. */
  readonly pressed: boolean;
}

/** What you played last, so it can follow a change to the song. */
interface Last {
  readonly id: Id;
  readonly key: number;
  readonly force: number;
}

export class Piano {
  readonly #desk: Desk;
  readonly #player: Player;
  /** The ring you were last at that plays. You can look anywhere else and go on playing it. */
  #at: Id | null = null;
  #last: Last | null = null;
  readonly #down = new Map<string, Down>();
  /** Where the pedal is down. Two keyboards each have one of their own. */
  readonly #pedals = new Set<string>();

  constructor(desk: Desk, player: Player) {
    this.#desk = desk;
    this.#player = player;
  }

  /** You're about to play, so the first key you press should be heard. This runs inside a press of something else. */
  prepare(): void {
    this.#player.prepare();
  }

  /** Another song is open, and nothing you were playing is in it. */
  leave(): void {
    this.letGo(() => true);
    this.#at = this.#last = null;
  }

  /** You've gone somewhere else. */
  arrive(): void {
    this.#at = this.plays;
  }

  /** What the keys play: the ring you're at, or the last one that could. Before that, whatever was made first. */
  get plays(): Id | null {
    const { song } = this.#desk.book;
    const all = [this.#here(song), this.#at, song.things.find(isPlayed)?.id];
    return all.find((id) => id && find(song, id) && keysAt(song, id)) ?? null;
  }

  get keys(): Keys | undefined {
    const { plays } = this;
    return plays === null ? undefined : keysAt(this.#desk.book.song, plays);
  }

  /** Every key that's down, wherever it is. */
  get down(): ReadonlySet<number> {
    return new Set(Array.from(this.#down.values(), ({ key }) => key));
  }

  /** Press a key, as hard as `force`, where 1 is as hard as it goes. `from` is where the key is. */
  press(from: string, key: number, force: number): void {
    const { plays } = this;
    if (plays === null) {
      return this.#desk.say("Make a melody, chords or a beat first. Then your keys play it.");
    }
    const notes = keyOn(this.#desk.book.song, plays, key, force);
    if (!notes) return;
    this.#at = plays;
    this.#last = { id: plays, key, force };
    this.#down.set(nameOf(from, key), { from, key, pressed: true });
    this.#player.press(nameOf(from, key), notes);
    this.#desk.refresh();
  }

  release(from: string, key: number): void {
    const name = nameOf(from, key), down = this.#down.get(name);
    if (!down) return;
    if (this.#pedals.has(from)) this.#down.set(name, { ...down, pressed: false });
    else this.#up(name);
  }

  /** While the pedal is down, keys go on sounding after you let go of them. */
  pedal(from: string, down: boolean): void {
    if (down) this.#pedals.add(from);
    else if (this.#pedals.delete(from)) this.#drop((each) => each.from === from && !each.pressed);
  }

  /** Let go of everything from some of the places keys can be, because nothing there can say so any more. */
  letGo(gone: (from: string) => boolean): void {
    for (const from of this.#pedals) if (gone(from)) this.#pedals.delete(from);
    this.#drop(({ from }) => gone(from));
  }

  /** The song has changed. If you're holding something, it goes the way it would now. */
  follow(song: Song): void {
    const last = this.#last;
    if (!this.#down.size || !last || !find(song, last.id)) return;
    const notes = keyOn(song, last.id, last.key, last.force);
    if (notes) this.#player.steer(notes);
  }

  #drop(which: (down: Down) => boolean): void {
    for (const [name, down] of this.#down) if (which(down)) this.#up(name);
  }

  #up(name: string): void {
    this.#down.delete(name);
    this.#player.release(name);
    this.#desk.refresh();
  }

  /** The ring you're at, or in a section, what the part you chose plays there. */
  #here(song: Song): Id | null {
    const { near, item, visit, bar } = this.#desk.look, thing = find(song, near);
    if (thing?.kind !== "section") return thing?.id ?? null;
    const { parts } = sectionOn(thing, visit === null ? undefined : song.visits[visit]);
    const part = parts[item ?? 0];
    return part ? part.stretches[stretchAt(part, bar)]?.plays ?? playedBy(part)[0] ?? null : null;
  }
}

const nameOf = (from: string, key: number) => `${from} ${key}`;
