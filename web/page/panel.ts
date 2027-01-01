// The panel along the bottom: the ring you're at, how far a change to it would be heard, and
// what else you can do with it.
import type { Desk } from "../desk/desk.ts";
import { asked, hint, kind, reach } from "../desk/words.ts";
import { type Chip, chips } from "../sky/chips.ts";
import type { Dials } from "../sky/dials.ts";
import { colour } from "../sky/look.ts";
import { taking } from "../sky/taking.ts";
import { find } from "../song/model.ts";
import { button, by, label } from "./elements.ts";
import type { Fields } from "./fields.ts";
import type { Keyboard } from "./keys.ts";

export class Panel {
  readonly #desk: Desk;
  readonly #fields: Fields;
  readonly #dials: Dials;
  readonly #keyboard: Keyboard;
  /** The chips there are, what each says and which of them are lit. */
  #chips = "";

  constructor(desk: Desk, fields: Fields, dials: Dials, keyboard: Keyboard) {
    this.#desk = desk;
    this.#fields = fields;
    this.#dials = dials;
    this.#keyboard = keyboard;
  }

  /** Show what's true of where you are. */
  show(): void {
    const { look, layout, book: { song } } = this.#desk, { near, offer } = look;
    by("welcome").hidden = song.things.length > 0;
    by("hint").textContent = hint(song, look, layout.moved, this.#keyboard.here);
    button("fit").hidden = !layout.moved;
    // From the sky, all there is to do is go back to seeing all of it.
    by("holding").hidden = near === null && !layout.moved;
    for (const each of ["who", "alone", "take", "back"]) by(each).hidden = near === null;
    this.#fields.show(song, near);
    this.#dials.show((of) => {
      const thing = find(song, of ?? near);
      return thing ? colour(song, thing) : "var(--warm)";
    });
    this.#row(chips(this.#desk));
    if (near === null) return;
    by("kind").textContent = kind(song, near);
    by("reach").textContent = offer
      ? asked(offer, this.#keyboard.letter(offer.way), layout.turns)
      : reach(song, look);
    const alone = button("alone"), take = button("take"), what = taking(this.#desk);
    label(alone, this.#desk.listening.alone()!.label);
    take.hidden = what === null || !("act" in what);
    if (what && "act" in what) label(take, what.label);
  }

  /** The same buttons stay for as long as they say the same, so one you're pressing isn't taken away. */
  #row(all: readonly Chip[]): void {
    const row = by("chips"), now = all.map(({ label, says, on }) => [label, says, on].join()).join();
    if (now !== this.#chips) {
      this.#chips = now;
      row.replaceChildren(...all.map(({ label, says, on }) => {
        const each = Object.assign(document.createElement("button"), { type: "button", textContent: label });
        if (says) each.title = each.ariaLabel = says;
        each.ariaPressed = String(on);
        return each;
      }));
      // With many visits, the one that's lit can be out of sight.
      row.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    row.querySelectorAll("button").forEach((each, i) => each.onclick = all[i]!.act);
  }
}
