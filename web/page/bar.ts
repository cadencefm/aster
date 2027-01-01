// The bar along the top: what song this is, what's playing and how loud, its key, and undo.
import type { Desk } from "../desk/desk.ts";
import { whereabouts } from "../desk/words.ts";
import type { Loudness } from "../sky/loudness.ts";
import { upFrom } from "../song/decibels.ts";
import type { Song } from "../song/model.ts";
import { scales, tonicName } from "../song/pitch.ts";
import type { Player } from "../sound/player.ts";
import { button, by, entry } from "./elements.ts";

/** How far down the meter goes, in dB. */
const LOWEST = 54;

export class Bar {
  readonly #desk: Desk;
  readonly #player: Player;
  readonly #loudness: Loudness;
  readonly #bars = by("meter").querySelectorAll("i");
  /** The names of the twelve keys, as they're listed now. */
  #names = "";

  constructor(desk: Desk, player: Player, loudness: Loudness) {
    this.#desk = desk;
    this.#player = player;
    this.#loudness = loudness;
    button("loop").onclick = () => player.loop = !player.loop;
    button("meter").onclick = () => {
      loudness.over = false;
      desk.refresh();
    };
    by("scale").append(...scales.map((name) => entry(name)));
  }

  /** Show what's true of a song. */
  show(song: Song): void {
    by("title").textContent = song.name;
    document.title = `${song.name} · Aster`;
    button("undo").disabled = !this.#desk.book.canUndo;
    button("redo").disabled = !this.#desk.book.canRedo;
    button("loop").setAttribute("aria-pressed", String(this.#player.loop));
    button("play").setAttribute("aria-label", this.#player.going ? "Pause" : "Play");
    document.body.classList.toggle("playing", this.#player.going);
    const names = Array.from({ length: 12 }, (_, tonic) => tonicName({ tonic, scale: song.scale }));
    if (this.#names === names.join()) return;
    this.#names = names.join();
    by("tonic").replaceChildren(...names.map((name, i) => entry(name, String(i))));
  }

  /** Show where the music has got to and how loud it is. */
  follow(song: Song): void {
    const place = by("place"), now = whereabouts(song, this.#player);
    if (place.textContent !== now) place.textContent = now;
    const meter = by("meter"), { main: { left, right }, over } = this.#loudness;
    [left, right].forEach((level, i) =>
      this.#bars[i]!.style.setProperty("--level", `${(upFrom(LOWEST, level) * 100).toFixed(1)}%`)
    );
    meter.classList.toggle("over", over);
    meter.title = over ? "Too loud: the peaks are being cut off. Press to clear." : "";
  }
}
