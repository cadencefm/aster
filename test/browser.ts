// A browser with nothing in it but sound, for tests that listen to the player. It runs the real engine.

export const rate = 48000;

/** One way between the page and the audio thread. What's sent waits until it's delivered. */
class Port {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  readonly #waiting: unknown[] = [];
  other!: Port;
  postMessage(message: unknown) {
    this.other.#waiting.push(structuredClone(message));
  }
  deliver() {
    for (const data of this.#waiting.splice(0)) this.onmessage?.({ data });
  }
}
interface Processor {
  process(inputs: [], outputs: Float32Array[][]): boolean;
}
/** The engine, as the audio thread runs it. */
class Thread {
  readonly page = new Port();
  readonly audio = new Port();
  readonly processor: Processor;
  broken = () => {};
  constructor() {
    this.page.other = this.audio;
    this.audio.other = this.page;
    made = this.audio;
    this.processor = new Aster();
  }
}
let made: Port, Aster: new () => Processor;

class Context {
  state = browser.starts;
  currentTime = 0;
  onstatechange = () => {};
  readonly audioWorklet = {
    addModule: () =>
      browser.arrives === null
        ? new Promise<void>((done) => browser.arrive = done)
        : browser.arrives
        ? Promise.resolve()
        : Promise.reject(new Error("No network.")),
  };
  constructor() {
    browser.context = this;
    browser.thread = null;
  }
  turn(state: string) {
    this.state = state;
    this.onstatechange();
  }
  resume() {
    if (browser.willing === null) return new Promise(() => {});
    if (!browser.willing || this.state === "closed") return Promise.reject(new Error("Not now."));
    this.turn("running");
    return Promise.resolve();
  }
  close() {
    this.turn("closed");
    return Promise.resolve();
  }
}

/** The browser's side of the sound, with the real engine in it. Its clock only moves as you listen. */
export const browser = {
  context: null as Context | null,
  thread: null as Thread | null,
  /** How many times the page has been told to look again. */
  told: 0,
  /** What a new way out for sound starts as. */
  starts: "running",
  /** Whether it lets the sound go on when it's asked to. It can also take its time to answer. */
  willing: true as boolean | null,
  /** Whether the engine arrives when the page sends for it. It can take its time over that too. */
  arrives: true as boolean | null,
  arrive: () => {},
  waits: new Map<number, () => void>(),
  /** Stop the sound or let it go on, the way a call does. */
  turn: (state: string) => browser.context!.turn(state),
  /** Let whatever the page is waiting for have its time. */
  wait() {
    const all = [...browser.waits.values()];
    browser.waits.clear();
    for (const each of all) each();
  },
};
const { setTimeout: soon, clearTimeout: forget } = globalThis;
let waits = 0;
Object.assign(globalThis, {
  setTimeout: (run: () => void, after?: number) => {
    if (!after) return soon(run);
    browser.waits.set(--waits, run);
    return waits;
  },
  clearTimeout: (id?: number) => browser.waits.delete(id ?? 0) || forget(id),
  sampleRate: rate,
  currentTime: 0,
  registerProcessor: (_: string, processor: typeof Aster) => Aster = processor,
  AudioWorkletProcessor: class {
    readonly port = made;
  },
  AudioContext: Context,
  AudioWorkletNode: class {
    readonly port: Port;
    constructor() {
      this.port = (browser.thread = new Thread()).page;
    }
    connect() {}
    set onprocessorerror(broken: () => void) {
      browser.thread!.broken = broken;
    }
  },
});
await import("../web/sound/worklet.ts");
/** Let everything that has been promised happen. */
export const turn = () => new Promise<void>((done) => soon(done));

/** Be a browser that has just opened a page. */
export function opens(): void {
  browser.waits.clear();
  browser.starts = "running";
  browser.willing = browser.arrives = true;
}

/** Listen for a while. Unless you hold them up, messages arrive between one block of sound and the next. */
export const listen = (seconds: number, deliver = true) => listenToBoth(seconds, deliver).left;

/** The same, with what comes out on each side. */
export function listenToBoth(seconds: number, deliver = true): { left: Float32Array; right: Float32Array } {
  const long = Math.round(seconds * rate / 128) * 128;
  const left = new Float32Array(long), right = new Float32Array(long);
  const { context, thread } = browser;
  if (!thread || context?.state !== "running") return { left, right };
  for (let at = 0; at < left.length; at += 128) {
    if (deliver) thread.audio.deliver();
    Object.assign(globalThis, { currentTime: context.currentTime });
    thread.processor.process([], [[left.subarray(at, at + 128), right.subarray(at, at + 128)]]);
    context.currentTime += 128 / rate;
    if (deliver) thread.page.deliver();
  }
  if (deliver) thread.audio.deliver();
  return { left, right };
}
export const sounds = (heard: Float32Array) => heard.some((value) => Math.abs(value) > 0.01);
