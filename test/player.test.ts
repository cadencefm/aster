import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import { removePart } from "../web/song/edit.ts";
import { get, type Id, playedBy, type Song } from "../web/song/model.ts";
import type { Playing } from "../web/song/play.ts";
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
    player.play(0);
    await new Promise((done) => setTimeout(done));
    for (const song of songs.slice(1)) player.load(song);
    player.play(0);
    return listen(3);
  };
  const [plain, fresh, drawn] = [await hear(before), await hear(after), await hear(before, after)];
  assert.ok(plain.some((value, i) => Math.abs(value - fresh[i]!) > 0.01), "you can hear what the shape does");
  same(drawn, fresh);
});

/** The small song playing, some way into its second bar, and what its first section plays. */
async function halfway() {
  const song = firstLight(), player = open(), section = song.visits[0]!.section;
  player.load(song);
  player.play(20);
  await new Promise((done) => setTimeout(done));
  listen(1);
  const { parts } = get(song, section, "section"), [first, second] = parts.map((part) => playedBy(part)[0]!);
  return { song, player, section, part: parts[0]!.id, first: first!, second: second! };
}
const about = (player: Player, what: Playing, at: number) => {
  assert.deepEqual(player.what, what);
  assert.ok(Math.abs(player.position - at) < 0.01, `at ${player.position}, not ${at}`);
};

Deno.test("after hearing one thing by itself, the song goes on from where it was", async () => {
  const { player, section, part, first } = await halfway(), at = player.position;
  for (const what of [first, section, { section, part }]) {
    player.alone(what, 0);
    listen(2);
    assert.ok(player.position < at, "it has a clock of its own");
    assert.equal(player.place, at);
    player.back();
    assert.ok(player.playing);
    about(player, "song", at);
  }
});

Deno.test("something inside a section you're hearing goes back to that section, and then to the song", async () => {
  const { player, section, first } = await halfway(), at = player.position;
  player.alone(section, 0);
  listen(1);
  const inside = player.position;
  player.alone(first, 0);
  listen(2);
  player.back();
  about(player, section, inside);
  player.back();
  about(player, "song", at);
});

Deno.test("what a part plays goes back to that part, and something it doesn't play goes back past it", async () => {
  const { player, section, part, first, second } = await halfway(), at = player.position;
  player.alone({ section, part }, 0);
  listen(1);
  const inside = player.position;
  player.alone(first, 0);
  listen(2);
  player.back();
  about(player, { section, part }, inside);
  player.alone(second, 0);
  player.back();
  about(player, "song", at);
});

Deno.test("going from one thing by itself to another still goes back to the song, and a strip moves it on", async () => {
  const { song, player, first, second } = await halfway(), at = player.position;
  const compare = (...all: Id[]) => {
    for (const each of all) {
      player.alone(each, 0);
      listen(1);
    }
    player.back();
  };
  compare(first, second, first);
  about(player, "song", at);
  const strip = song.things.find(({ kind }) => kind === "strip")!.id;
  player.alone(strip, player.place);
  listen(1);
  const later = player.position;
  assert.ok(later > at);
  player.alone(first, 0);
  listen(2);
  player.back();
  about(player, "song", later);
});

Deno.test("stopping while you hear one thing by itself stops for good, with the song where it was", async () => {
  const { player, first } = await halfway(), at = player.position;
  player.alone(first, 0);
  listen(1);
  player.pause();
  assert.equal(player.place, at);
  player.alone(first, 0);
  player.back();
  assert.equal(player.playing, false);
  about(player, "song", at);
});

Deno.test("going somewhere in the song while nothing plays leaves what you were hearing by itself", async () => {
  const { player, first } = await halfway();
  player.alone(first, 0);
  player.pause();
  player.seek(32);
  about(player, "song", 32);
  assert.equal(player.playing, false);
});

Deno.test("if what you're hearing is taken away, the song waits where it was", async () => {
  const { song, player, section, part } = await halfway(), at = player.position;
  player.alone({ section, part }, 0);
  listen(1);
  player.load(removePart(song, section, part));
  assert.equal(player.playing, false);
  about(player, "song", at);
});
