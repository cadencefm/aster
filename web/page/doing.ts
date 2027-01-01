// Everything with a name that you can do. A button and a key for the same thing go by the same one. A
// button says which in index.html, with data-does.
import type { Desk } from "../desk/desk.ts";
import { keysOf } from "../song/records.ts";

const always = () => true;
/** About the ring you have. While choices are open, you're choosing one you don't have yet. */
const toRing = ({ choosing }: Desk) => !choosing.open;

/** When you can do each of them. */
const when = {
  play: always,
  back: always,
  fit: always,
  piano: always,
  take: toRing,
  alone: toRing,
  name: toRing,
  all: toRing,
  undo: ({ book }: Desk) => book.canUndo,
  redo: ({ book }: Desk) => book.canRedo,
};
export type Does = keyof typeof when;

export class Doing {
  readonly #desk: Desk;
  readonly #acts: Readonly<Record<Does, () => void>>;
  readonly #buttons: readonly (readonly [Does, HTMLButtonElement])[];

  constructor(desk: Desk, acts: Readonly<Record<Does, () => void>>) {
    this.#desk = desk;
    this.#acts = acts;
    this.#buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>("button[data-does]"),
      (each) => {
        const what = keysOf(when).find((what) => what === each.dataset["does"]);
        if (!what) throw new Error(`The button called ${each.id} does nothing Aster knows.`);
        each.onclick = () => this.do(what);
        return [what, each] as const;
      },
    );
  }

  can(what: Does): boolean {
    return when[what](this.#desk);
  }

  do(what: Does): void {
    if (this.can(what)) this.#acts[what]();
  }

  /** Show which buttons would do something. */
  show(): void {
    for (const [what, each] of this.#buttons) each.disabled = !this.can(what);
  }
}
