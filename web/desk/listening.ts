// What you hear from where you are: what Play starts, what you hear by itself, and what
// you're trying before you keep it.
import { isWritten } from "../sky/chosen.ts";
import { chordOn, sampleOf } from "../song/byhand.ts";
import { CORE, find, get, type Id, isMaterial, isVoicing, type Song, STEPS_PER_BAR } from "../song/model.ts";
import { soonest } from "../song/plan.ts";
import { alike, byItself, isOnePart, type Playing, playsThrough } from "../song/playing.ts";
import { strikes } from "../song/strikes.ts";
import { spots } from "../song/visits.ts";
import type { Player } from "../sound/player.ts";
import type { Desk } from "./desk.ts";
import type { Act, Choice } from "./option.ts";

/** Is there nothing to hear in a ring, because nothing has been put there yet? */
function empty(song: Song, id: Id): boolean {
  const thing = find(song, id);
  if (thing?.kind === "section") return !thing.parts.length;
  return isWritten(thing) && !strikes(song, id).length;
}

export class Listening {
  readonly #desk: Desk;
  readonly #player: Player;
  /** Whether what's playing is only a choice you're trying. */
  #trying = false;

  constructor(desk: Desk, player: Player) {
    this.#desk = desk;
    this.#player = player;
  }

  /** Play the song, or everything in the sky until there is one. If it's playing already, stop. */
  toggle(): void {
    // While you're trying choices, Play puts them in the song so you hear them where they'll be.
    this.enough();
    const player = this.#player, { book: { song }, look: { near, visit } } = this.#desk;
    if (player.going) return player.pause();
    if (player.resume()) return;
    if (!song.things.some(isMaterial)) return this.#desk.say("Make something to play first.");
    const at = player.place;
    // From a section on one of its visits, play starts there.
    player.play(near && visit !== null && at === 0 ? spots(song)[visit]!.start : at);
  }

  /** Hear where you are and nothing else, or stop if that's what you're hearing. */
  alone(): Act | null {
    const player = this.#player, { near } = this.#desk.look, { song } = this.#desk.book, here = this.#here();
    if (here === null) return null;
    const thing = find(song, near!), voicing = thing !== undefined && isVoicing(thing);
    const label = here === "song" ? "Hear it all" : voicing ? "Hear a note" : "Hear just this";
    if (!player.stopped && alike(player.what, here)) {
      return {
        label: !player.going ? label : player.aside ? "Hear the rest" : "Stop",
        act: () => player.resume() || player.back(),
      };
    }
    if (voicing) return { label, act: () => this.#desk.hear(sampleOf(song, thing.id)) };
    return {
      label,
      act: () => {
        const from = this.#from(song, here);
        if (here === "song") player.play(from);
        else player.alone(here, from);
      },
    };
  }

  /** Hear a choice. What's playing or what you're holding may already let you. Otherwise it plays by itself. */
  try({ song, shows, item }: Choice): void {
    const player = this.#player, { near } = this.#desk.look;
    if (isVoicing(get(song, shows))) {
      const sample = sampleOf(song, shows);
      const heard = !player.stopped && playsThrough(song, player.what, player.position, shows) ||
        sample && this.#desk.piano.holds(sample);
      if (!heard) this.#desk.hear(sample);
      return;
    }
    if (!player.stopped || empty(song, shows)) return;
    if (item !== undefined) return this.#desk.hear(chordOn(song, shows, item));
    this.#trying = true;
    // What's new is on the strip you're at, so that's what to listen to.
    const here = find(song, near), what = { thing: here?.kind === "strip" ? here.id : shows };
    player.alone(what, this.#from(song, what));
  }

  /** Stop what you were trying, and go back to what was playing before it. */
  enough(): void {
    if (!this.#trying) return;
    this.#trying = false;
    this.#player.back();
  }

  /** What's here: the part you chose, or the ring you're at. */
  #here(): Playing | null {
    const { look: { near, item }, book: { song } } = this.#desk;
    if (near === null) return null;
    if (near === CORE) return "song";
    const thing = find(song, near), part = thing?.kind === "section" && thing.parts[item ?? -1];
    return part ? { section: near, part: part.id } : { thing: near };
  }

  /**
   * Where to start playing something. One strip, or all of them again, carries on from where
   * the song is. A part starts from the bar you pressed.
   */
  #from(song: Song, what: Playing): number {
    if (isOnePart(what)) return soonest(song, what, this.#desk.look.bar * STEPS_PER_BAR);
    return byItself(song, what).song ? soonest(song, what, this.#player.place) : 0;
  }
}
