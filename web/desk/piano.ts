// What you play key by key, on anything that has keys: one you've connected, or the one on the page.
import { keyOn, type Keys, keysAt, type Press, type Subject, type Way } from "../song/byhand.ts";
import { drumOf } from "../song/mixing.ts";
import { find, get, type Id, isPlayed, playedBy, sectionOn, type Song, stretchAt } from "../song/model.ts";
import type { Player } from "../sound/player.ts";
import type { Desk } from "./desk.ts";

/** A key that's down, or that the pedal is holding. */
interface Down {
  readonly from: string;
  readonly key: number;
  /** How hard it was pressed, where 1 is as hard as it goes. */
  readonly force: number;
  /** Whether a finger is still on it. */
  readonly pressed: boolean;
  /** What you were at when you pressed it. It goes on playing that wherever you go. */
  readonly at: Subject;
  /** How that sounds in the song now. Nothing if it's gone. */
  readonly notes: Press | undefined;
}

export class Piano {
  readonly #desk: Desk;
  readonly #player: Player;
  /** What you were last at that plays. You can look anywhere else and go on playing it. */
  #at: Subject | null = null;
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
    this.#at = null;
  }

  /** You've gone somewhere else. */
  arrive(): void {
    this.#at = this.#playing;
  }

  /** What the keys play. */
  get plays(): Id | null {
    return this.#playing?.thing ?? null;
  }

  /** The ring you're at, or the last one that could play. Before that, whatever was made first. */
  get #playing(): Subject | null {
    const { song } = this.#desk.book, first = song.things.find(isPlayed);
    const all = [this.#here(song), this.#at, first ? { thing: first.id, part: null } : null];
    return all.find((each) => each && keysAt(song, each.thing)) ?? null;
  }

  get keys(): Keys | undefined {
    const { plays } = this;
    return plays === null ? undefined : keysAt(this.#desk.book.song, plays);
  }

  /** Every key that's down, wherever it is. */
  get down(): ReadonlySet<number> {
    return new Set(Array.from(this.#down.values(), ({ key }) => key));
  }

  /** Whether you can hear a sound through a key you're holding. One that rings by itself is soon over anyway. */
  holds({ sound, piece }: Pick<Press, "sound" | "piece">): boolean {
    const { song } = this.#desk.book, { rings } = get(song, drumOf(song, sound, piece), "sound");
    return !rings &&
      this.#down.values().some(({ notes }) => notes?.sound === sound && notes.piece === piece);
  }

  /** Press a key, as hard as `force`, where 1 is as hard as it goes. `from` is where the key is. */
  press(from: string, key: number, force: number): void {
    const at = this.#playing;
    if (!at) return this.#desk.say("Make a melody, chords or a beat first. Then your keys play it.");
    const notes = keyOn(this.#desk.book.song, at, key, force);
    if (!notes) return;
    this.#down.set(nameOf(from, key), { from, key, force, pressed: true, at, notes });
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

  /** Every finger has come up from one of the places keys can be. The pedal still holds what it was holding. */
  lift(from: string): void {
    for (const down of this.#down.values()) {
      if (down.from === from && down.pressed) this.release(from, down.key);
    }
  }

  /** Let go of everything from some of the places keys can be, because nothing there can say so any more. */
  letGo(gone: (from: string) => boolean): void {
    for (const from of this.#pedals) if (gone(from)) this.#pedals.delete(from);
    this.#drop(({ from }) => gone(from));
  }

  /** The song has changed, so what you're holding goes the way it would now, or begins again if that's another sound. */
  follow(song: Song): void {
    const ways = new Map<string, Way>();
    for (const [name, down] of this.#down) {
      const { at, key, force, notes: before } = down, notes = keyOn(song, at, key, force);
      this.#down.set(name, { ...down, notes });
      if (notes && notes.sound === before?.sound && notes.piece === before.piece) ways.set(name, notes);
      else {
        if (before) this.#player.release(name);
        if (notes) this.#player.press(name, notes);
      }
    }
    if (ways.size) this.#player.steer(ways);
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
  #here(song: Song): Subject | null {
    const { near, item, visit: index, bar } = this.#desk.look, thing = find(song, near);
    if (thing?.kind !== "section") return thing ? { thing: thing.id, part: null } : null;
    const visit = index === null ? undefined : song.visits[index];
    const part = sectionOn(thing, visit).parts[item ?? 0];
    const plays = part && (part.stretches[stretchAt(part, bar)]?.plays ?? playedBy(part)[0]);
    return plays ? { thing: plays, part: { section: thing.id, part: part.id, visit: visit?.id } } : null;
  }
}

const nameOf = (from: string, key: number) => `${from} ${key}`;
