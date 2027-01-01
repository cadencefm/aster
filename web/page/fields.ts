// The fields you type and choose in: what each one shows, and what it changes. What's in one
// comes from the song, until you're in it. Then it's yours until you leave.
import { CORE, find, limits, type Song, type Where } from "../song/model.ts";
import { scales } from "../song/pitch.ts";
import { changeSong } from "../song/settings.ts";
import { by } from "./elements.ts";
import { rename, title } from "../song/things.ts";

interface Field {
  readonly says: (song: Song) => string;
  /** The song with something else in it. If that's no different it's the same song, and nothing to undo. */
  readonly to: (song: Song, typed: string) => Song;
}

/** Fields with a name in them. */
type Name = "name" | "song-name";

/** What you type in, or choose from. */
function entered(id: string): HTMLInputElement | HTMLSelectElement {
  const field = by(id);
  return field instanceof HTMLSelectElement ? field : by(id, HTMLInputElement);
}

export class Fields {
  readonly #song: () => Song;
  /** What the name at the bottom belongs to. While you're typing it stays the same, wherever you go. */
  #naming: Where = CORE;
  /** The field with something in it that isn't in the song yet, because you're still typing. */
  #typing: HTMLElement | null = null;
  readonly #fields: Readonly<Record<string, Field>> = {
    name: {
      says: (song) => (this.#naming === CORE ? song : find(song, this.#naming))?.name ?? "",
      to: (song, typed) => this.#naming === CORE ? title(song, typed) : rename(song, this.#naming, typed),
    },
    "song-name": { says: ({ name }) => name, to: title },
    tempo: {
      says: ({ tempo }) => String(Math.round(tempo)),
      to: (song, typed) => {
        const next = changeSong(song, { tempo: Number(typed) || song.tempo });
        return next.tempo === song.tempo ? song : next;
      },
    },
    tonic: { says: ({ tonic }) => String(tonic), to: (song, typed) => ({ ...song, tonic: Number(typed) }) },
    scale: {
      says: ({ scale }) => scale,
      to: (song, typed) => ({ ...song, scale: scales.find((each) => each === typed) ?? song.scale }),
    },
  };

  constructor(song: () => Song, keep: (change: (song: Song) => Song) => void) {
    this.#song = song;
    for (const [id, { to }] of Object.entries(this.#fields)) {
      const field = entered(id);
      field.oninput = () => this.#typing = field;
      field.onblur = () => this.#typing = null;
      field.onchange = () => {
        this.#typing = null;
        keep((song) => to(song, field.value));
      };
    }
    for (const id of ["name", "song-name"] as const) {
      const field = by(id, HTMLInputElement);
      field.maxLength = limits.name;
      // The first press takes the whole name, so you can type another. After that you can press inside it.
      field.closest("label")!.onmousedown = (event) => {
        if (document.activeElement === field) return;
        event.preventDefault();
        this.over(id);
      };
    }
    // Once you press something else you've finished typing. That counts before what you press begins.
    addEventListener("pointerdown", ({ target }) => {
      const field = document.activeElement;
      if (!(field instanceof HTMLElement && field.id in this.#fields)) return;
      if (!(target instanceof Node && field.closest("label")?.contains(target))) field.blur();
    }, true);
  }

  /** Show what the song says now, and the name of where you are. */
  show(song: Song, near: Where | null): void {
    for (const [id, { says }] of Object.entries(this.#fields)) {
      const field = entered(id);
      if (document.activeElement === field) continue;
      if (id === "name" && near) this.#naming = near;
      const value = says(song);
      if (field.value !== value) field.value = value;
    }
  }

  /** Type over a name. */
  over(id: Name): void {
    const field = by(id, HTMLInputElement);
    field.focus();
    field.select();
  }

  /** Whether you're partway through typing in a field. Stepping a number up or down is done as soon as you do it. */
  typing(field: HTMLElement): boolean {
    return this.#typing === field;
  }

  /** You're going somewhere else, so what you've typed is the name. */
  leave(): void {
    by("name").blur();
  }

  /** Change your mind about what you've typed. */
  putBack(field: HTMLInputElement): void {
    const { says } = this.#fields[field.id] ?? {};
    if (says) field.value = says(this.#song());
  }
}
