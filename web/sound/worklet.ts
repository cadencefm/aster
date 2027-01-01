// The browser's audio thread. It owns the engine and reports back at most
// sixty times a second, waiting for the last report to be read.
import { Engine } from "./engine.ts";
import type { Message, Report } from "./messages.ts";

declare const sampleRate: number;
declare const currentTime: number;
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

class Aster extends AudioWorkletProcessor {
  readonly #engine = new Engine(sampleRate);
  #heard = 0;
  #waiting = false;
  #frames = 0;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<Message>) => {
      if (data === "read") {
        this.#waiting = false;
        return;
      }
      this.#heard = data.number;
      this.#engine.send(...data.commands);
    };
  }

  process(_: Float32Array[][], [output]: Float32Array[][]): boolean {
    const left = output![0]!, right = output![1]!;
    this.#engine.render(left, right);
    this.#frames += left.length;
    if (this.#frames >= sampleRate / 60 && !this.#waiting) {
      this.#frames = 0;
      this.#waiting = true;
      const { position, playing } = this.#engine;
      this.port.postMessage(
        {
          heard: this.#heard,
          position,
          playing,
          sounding: this.#engine.sounding(),
          time: currentTime + left.length / sampleRate,
          ...this.#engine.meters(),
        } satisfies Report,
      );
    }
    return true;
  }
}
registerProcessor("aster", Aster);
