// Saving a song as audio. It works away while you carry on, says how far it's got, and asks if it's too loud.
import type { Book } from "../desk/book.ts";
import { decimal } from "../sky/amounts.ts";
import { inDb } from "../song/decibels.ts";
import type { Song } from "../song/model.ts";
import { kits } from "../song/patch.ts";
import { plan } from "../song/plan.ts";
import type { News } from "../sound/recorder.ts";
import type { ToRecord } from "../sound/recording.ts";
import { download } from "./download.ts";
import { button, by } from "./elements.ts";

export class Recordings {
  readonly #say: (message: string) => void;
  #worker: Worker | null = null;

  constructor(book: Book, say: (message: string) => void) {
    this.#say = say;
    button("audio").onclick = () => {
      // While it works there's only this one, so the button is off by the time the browser would close the menu.
      by("files").hidePopover();
      book.finish();
      this.#record(book.song);
    };
    button("stop").onclick = () => this.#done();
  }

  #record(song: Song, level = 1): void {
    this.#done();
    const worker = this.#worker = new Worker(new URL("../sound/recorder.ts", import.meta.url), {
      type: "module",
    });
    const failed = (why: string) => {
      if (this.#worker !== worker) return;
      this.#done();
      this.#say(`${song.name} couldn't be saved as audio. ${why}`);
    };
    worker.onerror = ({ message }) => failed(message || "Part of Aster didn't arrive. Try again.");
    worker.onmessage = ({ data }: MessageEvent<News>) => {
      if (this.#worker !== worker) return;
      if ("wrong" in data) return failed(data.wrong);
      if ("through" in data) return this.#through(data.through);
      const { file, peak } = data;
      this.#done();
      if (!peak) this.#say(`There's nothing to hear in ${song.name} yet.`);
      else if (level === 1 && peak > 1) this.#ask(song, file, peak);
      else download(song.name, "wav", file);
    };
    worker.postMessage({ kits: kits(song), plan: plan(song, "song"), level } satisfies ToRecord);
    this.#show(`Saving ${song.name} as audio`, "Stop");
    this.#through(0);
  }

  /** Show how far through the song it is. Nobody knows how long the end of it will ring. */
  #through(part: number | null): void {
    const bar = by("through", HTMLProgressElement);
    bar.hidden = false;
    if (part === null) bar.removeAttribute("value");
    else bar.value = part;
  }

  /** Nothing is done to the sound unless you choose it. */
  #ask(song: Song, file: Blob, peak: number): void {
    const over = decimal(Math.ceil(inDb(peak) * 10) / 10);
    this.#show(`${song.name} goes ${over} dB over what an audio file can hold`, "Don't save it");
    const fit = button("quieter"), cut = button("cut");
    fit.hidden = cut.hidden = false;
    fit.onclick = () => this.#record(song, 1 / peak);
    cut.onclick = () => {
      this.#done();
      download(song.name, "wav", file);
    };
  }

  #show(says: string, stop: string): void {
    by("recording").hidden = false;
    by("recording").querySelector("span")!.textContent = says;
    button("stop").textContent = stop;
    button("audio").disabled = true;
  }

  #done(): void {
    this.#worker?.terminate();
    this.#worker = null;
    by("recording").hidden =
      by("through").hidden =
      button("quieter").hidden =
      button("cut").hidden =
        true;
    button("audio").disabled = false;
  }
}
