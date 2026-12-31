import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import { get, type Song } from "../web/song/model.ts";
import { drawTo } from "../web/song/shape.ts";
import { addShape, setMove } from "../web/song/shaping.ts";
import { Engine } from "../web/sound/engine.ts";
import { Player } from "../web/sound/player.ts";
import type { Message } from "../web/sound/worklet.ts";
import { same } from "./recordings.ts";

const rate = 48000;

/** The browser's side of the sound, with an engine you can listen to. Its clock only moves as you listen. */
const browser = { engine: new Engine(rate), now: 0 };
class Port {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  postMessage(message: Message) {
    if (message !== "read") browser.engine.send(structuredClone(message.command));
  }
}
Object.assign(globalThis, {
  AudioContext: class {
    state = "running";
    audioWorklet = { addModule: () => Promise.resolve() };
    get currentTime() {
      return browser.now;
    }
  },
  AudioWorkletNode: class {
    port = new Port();
    connect() {}
  },
});

/** A page that has just opened, and hasn't made a sound yet. */
function open(): Player {
  browser.engine = new Engine(rate);
  browser.now = 0;
  return new Player(() => {}, (message) => assert.fail(message));
}

function listen(seconds: number): Float32Array {
  const left = new Float32Array(Math.round(seconds * rate / 128) * 128),
    right = new Float32Array(left.length);
  for (let at = 0; at < left.length; at += 128) {
    browser.engine.render(left.subarray(at, at + 128), right.subarray(at, at + 128));
  }
  browser.now += left.length / rate;
  return left;
}

/** The small song with a shape that opens the filter its chords go through. */
function opened(song: Song): Song {
  const filter = song.things.find(({ name }) => name === "Halo filter")!.id;
  const made = addShape(song, { of: filter }), half = get(made.song, made.id, "shape").steps / 2;
  const high = drawTo(made.song, made.id, { at: 0, height: 1 }, { at: half, height: 1 });
  return setMove(drawTo(high, made.id, { at: half, height: 1 }, { at: 0, height: 1 }), made.id, {
    of: filter,
  }, 48);
}

Deno.test("a shape you draw while the song is open sounds the same as it will when you open it again", async () => {
  const before = firstLight(), after = opened(before);
  const hear = async (...songs: Song[]) => {
    const player = open();
    player.load(songs[0]!);
    player.play("song", 0);
    await new Promise((done) => setTimeout(done));
    for (const song of songs.slice(1)) player.load(song);
    player.play("song", 0);
    return listen(3);
  };
  const [plain, fresh, drawn] = [await hear(before), await hear(after), await hear(before, after)];
  assert.ok(plain.some((value, i) => Math.abs(value - fresh[i]!) > 0.01), "you can hear what the shape does");
  same(drawn, fresh);
});
