// The browser's audio thread. It owns the engine and reports back at most
// sixty times a second, waiting for the last report to be read.
import { type Command, Engine } from "./engine.ts";

declare const sampleRate: number;
declare const currentTime: number;
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

export interface Report {
  readonly take: number;
  readonly position: number;
  readonly playing: boolean;
  readonly time: number;
  readonly left: number;
  readonly right: number;
  readonly peaks: Float32Array;
}

export type Message = { readonly take: number; readonly command: Command } | "read";

class Aster extends AudioWorkletProcessor {
  readonly #engine = new Engine(sampleRate);
  readonly #peaks = new Float32Array(128);
  #take = 0;
  #waiting = false;
  #frames = 0;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<Message>) => {
      if (data === "read") {
        this.#waiting = false;
        return;
      }
      this.#take = data.take;
      this.#engine.send(data.command);
    };
  }

  process(_: Float32Array[][], [output]: Float32Array[][]): boolean {
    const left = output![0]!, right = output![1]!;
    this.#engine.render(left, right);
    this.#frames += left.length;
    if (this.#frames >= sampleRate / 60 && !this.#waiting) {
      this.#frames = 0;
      this.#waiting = true;
      this.#engine.peaks(this.#peaks);
      const report: Report = {
        take: this.#take,
        position: this.#engine.position,
        playing: this.#engine.playing,
        time: currentTime + left.length / sampleRate,
        left: this.#engine.left,
        right: this.#engine.right,
        peaks: this.#peaks,
      };
      this.port.postMessage(report);
      this.#engine.left = this.#engine.right = 0;
    }
    return true;
  }
}
registerProcessor("aster", Aster);
