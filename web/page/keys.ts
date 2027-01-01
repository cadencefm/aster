// What each key does, and when it's yours to type with instead.
import { Desk } from "../desk/desk.ts";
import { Dials } from "../sky/dials.ts";
import { type Way, ways } from "../sky/fan.ts";
import { Hands } from "../sky/hands.ts";
import { by } from "./elements.ts";
import type { Fields } from "./fields.ts";

/** Everything with a name that you can do. A button and a key for the same thing go by the same one. */
export type Does = "play" | "back" | "fit" | "take" | "alone" | "name" | "undo" | "redo" | "all";

/** What a key does by itself. It goes by where the key is, so your left hand can stay in one place. */
const letters: Readonly<Record<Way, string>> = { up: "W", left: "A", down: "S", right: "D" };
const wayOf = (code: string) => ways.find((way) => code === `Key${letters[way]}`);
const keys: Readonly<Record<string, Does>> = {
  Space: "play",
  KeyQ: "back",
  KeyE: "fit",
  KeyX: "take",
  KeyF: "alone",
  KeyR: "name",
};

/** Whether you have a keyboard. Beside a screen you touch, there's no telling until you press a key. */
export class Keyboard {
  readonly #touch = matchMedia("(hover: none)");
  readonly #changed: () => void;
  #used = false;

  constructor(changed: () => void) {
    this.#changed = changed;
    this.#touch.addEventListener("change", () => this.#tell());
    this.#show();
  }

  get here(): boolean {
    return this.#used || !this.#touch.matches;
  }

  /** The letter on the key for a way, if there is a key. */
  letter(way: Way): string | null {
    return this.here ? letters[way] : null;
  }

  /** You pressed a key that wasn't for typing with, and only a real keyboard has those. */
  use(): void {
    if (this.here) return;
    this.#used = true;
    this.#tell();
  }

  #tell(): void {
    this.#show();
    this.#changed();
  }

  /** The letters beside what you can do are only worth their room if you can press them. */
  #show(): void {
    document.body.classList.toggle("keys", this.here);
  }
}

/** What a key does with ⌘ or Ctrl. It goes by the letter, which isn't in the same place on every keyboard. */
function shortcut({ key, code, ctrlKey, metaKey, shiftKey, altKey }: KeyboardEvent): Does | null {
  // Ctrl and Alt together is how Windows says AltGr, which types another letter.
  if (altKey) return null;
  // Greek and Russian keyboards, among others, type letters of their own and have ours where a US one does.
  const ours = key.charCodeAt(0) < 128, letter = (ours ? key : code.replace("Key", "")).toLowerCase();
  if (letter === "a") return "all";
  if (letter === "z") return shiftKey ? "redo" : "undo";
  return letter === "y" && ctrlKey && !metaKey && !shiftKey ? "redo" : null;
}

/**
 * Whether a key is for the field you're in, and not for the sky. A list you pressed has done its job once
 * you've chosen, so letters go to the sky. If you came to it with Tab, they still go through its choices.
 */
function takes(field: HTMLInputElement | HTMLSelectElement, event: KeyboardEvent, pressed: boolean): boolean {
  const held = event.metaKey || event.ctrlKey, types = event.key.length === 1;
  if (event.altKey) return true;
  if (field instanceof HTMLSelectElement) return held ? !shortcut(event) : !types || !pressed;
  // None of the sky's keys can be part of a number, so they come after it. Except that one of them opens a
  // name, which would get the rest of the number if you'd only slipped.
  return field.type !== "number" || held || keys[event.code] === "name" ||
    !(wayOf(event.code) || event.code in keys);
}

interface Asks {
  readonly does: Readonly<Record<Does, () => void>>;
  readonly desk: Desk;
  readonly fields: Fields;
  readonly hands: Hands;
  readonly dials: Dials;
  readonly keyboard: Keyboard;
}

/** Listen to the keyboard for as long as the page is open. */
export function listen({ does, desk, fields, hands, dials, keyboard }: Asks): void {
  const { choosing } = desk;
  /** The list you're in, if you pressed it. */
  let pressed: HTMLSelectElement | null = null;
  /** The key that brought you to a name. Until you let go of it, it isn't a letter you're typing. */
  let brought = "";
  /** The key that opened the choices, while it's still down. */
  let opener: string | null = null;

  addEventListener("pointerdown", ({ target }) => {
    if (target instanceof HTMLSelectElement) pressed = target;
  }, true);
  addEventListener("focusout", ({ target }) => {
    // Looking at another window isn't leaving it. You come back to the same place.
    if (target === pressed && document.hasFocus()) pressed = null;
  });
  addEventListener("keydown", (event) => {
    const { target } = event;
    // These keys choose a character, in Japanese and other languages that need more than one for each. Safari
    // says so with the number.
    if (event.isComposing || event.keyCode === 229) return;
    if (
      target instanceof HTMLInputElement && target.type !== "range" || target instanceof HTMLSelectElement
    ) {
      if (event.code !== brought || !event.repeat) brought = "";
      else return event.preventDefault();
      if (event.key === "Escape" && target instanceof HTMLInputElement) fields.putBack(target);
      if (event.key === "Enter" || event.key === "Escape") {
        target.blur();
        return by("files").hidePopover();
      }
      if (takes(target, event, target === pressed)) return;
      target.blur();
    } else keyboard.use();
    if (event.metaKey || event.ctrlKey) {
      const wants = shortcut(event);
      if (!wants) return;
      event.preventDefault();
      hands.cancel();
      dials.cancel();
      return choosing.open ? choosing.close() : does[wants]();
    }
    if (event.altKey || by("files").matches(":popover-open")) return;
    const way = wayOf(event.code), what = keys[event.code];
    if (event.key === "Escape") {
      if (hands.busy) hands.cancel();
      else if (dials.busy) dials.cancel();
      else if (choosing.open) choosing.close();
      else desk.out();
    } else if (hands.busy || event.repeat && !choosing.turns(way)) return;
    else if (what === "play") does.play();
    else if (dials.busy) return;
    else if (way) {
      const before = choosing.open;
      choosing.press(way);
      if (!before && choosing.open) opener = event.code;
    } else if (!what) return;
    // These are about the ring you have, and you're choosing one you don't have yet.
    else if (choosing.open && (what === "take" || what === "alone" || what === "name")) return;
    else {
      if (what === "name") brought = event.code;
      does[what]();
    }
    event.preventDefault();
  });
  // Hold a key, choose with either hand and let go to keep it. A tap leaves the choices open.
  addEventListener("keyup", (event) => {
    if (event.code !== opener) return;
    opener = null;
    if (choosing.open && !hands.busy) choosing.decide();
  });
  // The key could come up in another window, where nothing here would know.
  addEventListener("blur", () => opener = null);
}
