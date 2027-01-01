// The choices that are open, and the one you're trying. You see it and hear it in the
// song before you keep it.
import { compass } from "../sky/compass.ts";
import { opposite, type Way } from "../sky/fan.ts";
import { Settling } from "../sky/settling.ts";
import type { Desk } from "./desk.ts";
import type { Listening } from "./listening.ts";

export class Choosing {
  readonly #desk: Desk;
  readonly #listening: Listening;
  /** Choices turning past. You try the one that comes to rest. */
  readonly #spinning = new Settling(120, () => this.#rest());

  constructor(desk: Desk, listening: Listening) {
    this.#desk = desk;
    this.#listening = listening;
  }

  /** Whether any are open. */
  get open(): boolean {
    return this.#desk.look.offer !== null;
  }

  /** What one of the four keys does: move among the choices that are open, or do what it says. */
  press(way: Way): void {
    const { look, layout } = this.#desk;
    if (look.offer) return this.#steer(way);
    if (look.near === null && !look.spot) look.spot = layout.toSky(layout.centre);
    else if (!this.offer(way)) {
      const option = compass(this.#desk)[way];
      if (option && "act" in option) option.act();
    }
    this.#desk.refresh();
  }

  /** Open what a key offers. Says whether there was anything to choose between. */
  offer(way: Way): boolean {
    const desk = this.#desk, { look, layout, book } = desk;
    book.finish();
    const option = compass(desk)[way];
    if (!option || !("choices" in option)) return false;
    try {
      const choices = option.choices();
      look.offer = { way, asks: option.asks, choices, draft: book.draft(), aim: null };
      look.hover = null;
      layout.open(way, choices.length, Math.max(0, choices.findIndex((each) => each.likely)));
    } catch (error) {
      desk.say(error instanceof Error ? error.message : String(error));
    }
    desk.refresh();
    return true;
  }

  /** Try one of them, or none. You see and hear it without keeping it. */
  consider(index: number | null): void {
    const { look } = this.#desk, { offer } = look;
    if (!offer || offer.aim === index) return;
    this.#listening.enough();
    look.offer = { ...offer, aim: index };
    const choice = index === null ? undefined : offer.choices[index];
    const shown = offer.draft.show(choice?.song ?? offer.draft.from);
    // One that can't be played leaves you with the song as it was, and not with the last one you tried.
    if (!shown) offer.draft.show(offer.draft.from);
    else if (choice) this.#listening.try(choice);
    this.#desk.refresh();
  }

  /** Turn through choices that don't all fit. You try the one that comes to rest in the middle. */
  turn(by: number, gliding = false): void {
    if (!this.open) return;
    this.#desk.layout.turn(by, gliding);
    this.consider(null);
    this.#spinning.more();
    this.#desk.refresh();
  }

  #rest(): void {
    const { layout } = this.#desk, { facing } = layout;
    layout.face(facing);
    this.consider(facing);
    this.#desk.refresh();
  }

  /** Does this key turn through them, so that holding it goes on turning? */
  turns(way: Way | undefined): boolean {
    const { look: { offer }, layout } = this.#desk;
    return offer !== null && layout.turns && way !== undefined && way !== offer.way &&
      way !== opposite[offer.way];
  }

  /** Keep the one you're trying. */
  decide(): void {
    const { look } = this.#desk;
    if (this.#spinning.going && look.offer?.aim === null) this.#spinning.now();
    const { offer } = look, choice = offer?.choices[offer.aim ?? -1];
    // You can only keep what you've seen, and one that can't be played isn't shown.
    if (!offer || !choice || offer.draft.song !== choice.song) return;
    this.#putAway();
    if (!offer.draft.keep()) return this.#desk.refresh();
    if (choice.goes) this.#desk.go(choice.goes);
    else if (choice.item !== undefined) look.item = choice.item;
    this.#desk.refresh();
  }

  /** Put them away, and leave the song as it was. */
  close(): void {
    const { offer } = this.#desk.look;
    if (!offer) return;
    this.#putAway();
    offer.draft.drop();
    this.#desk.refresh();
  }

  /** They were made from one song. If that has changed some other way, they no longer apply. */
  keepUp(): void {
    const { offer } = this.#desk.look;
    if (offer && !offer.draft.open) this.#putAway();
  }

  #putAway(): void {
    this.#spinning.stop();
    this.#listening.enough();
    this.#desk.look.offer = null;
    this.#desk.layout.fold();
  }

  /** Keys move the way they point: along the choices, out to keep one, or back in to leave. */
  #steer(way: Way): void {
    const { look: { offer }, layout } = this.#desk;
    if (!offer) return;
    const { aim, choices } = offer, likely = choices.findIndex((each) => each.likely);
    if (way === opposite[offer.way]) return this.close();
    const count = choices.length, on = way === "right" || way === "down" ? 1 : -1;
    if (way === offer.way && this.#spinning.going) this.decide();
    else if (aim === null && layout.turns) this.consider(layout.facing);
    else if (aim === null) this.consider(likely < 0 ? Math.floor((count - 1) / 2) : likely);
    else if (way === offer.way) this.decide();
    else if (layout.turns) {
      this.consider((aim + on + count) % count);
      layout.face((aim + on + count) % count);
    } else this.consider(Math.max(0, Math.min(count - 1, aim + on)));
  }
}
