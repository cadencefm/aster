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

const save = (song: Song, file: Blob) => download(song.name, "wav", file);

const show = (notice: "recording" | "loud", says: string) => {
  by(notice).hidden = false;
  by(notice).querySelector("span")!.textContent = says;
};

export class Recordings {
  readonly #say: (message: string) => void;
  #worker: Worker | null = null;

  constructor(book: Book, say: (message: string) => void) {
    this.#say = say;
    button("audio").onclick = () => {
      // The button is off by the time the browser would close the menu.
      by("files").hidePopover();
      // What you're only trying isn't yours yet.
      book.finish();
      this.#record(book.song);
    };
    button("stop").onclick = button("never").onclick = () => this.#done();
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
      if ("wrong" in data) return failed(data.wrong);
      if ("through" in data) return void (by("through", HTMLProgressElement).value = data.through);
      const { file, peak } = data;
      this.#done();
      if (!peak) this.#say(`There's nothing to hear in ${song.name} yet.`);
      else if (level === 1 && peak > 1) this.#ask(song, file, peak);
      else save(song, file);
    };
    worker.postMessage({ kits: kits(song), plan: plan(song, "song"), level } satisfies ToRecord);
    by("through", HTMLProgressElement).value = 0;
    show("recording", `Saving ${song.name} as audio`);
    button("audio").disabled = true;
  }

  /** Nothing is done to the sound unless you choose it. */
  #ask(song: Song, file: Blob, peak: number): void {
    const over = decimal(Math.ceil(inDb(peak) * 10) / 10);
    button("quieter").onclick = () => this.#record(song, 1 / peak);
    button("cut").onclick = () => {
      this.#done();
      save(song, file);
    };
    show("loud", `${song.name} goes ${over} dB over what an audio file can hold`);
  }

  #done(): void {
    this.#worker?.terminate();
    this.#worker = null;
    by("recording").hidden = by("loud").hidden = true;
    // They hold on to the whole file, and it can be a long one.
    button("quieter").onclick = button("cut").onclick = null;
    button("audio").disabled = false;
  }
}
