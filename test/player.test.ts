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
const browser = {
  engine: new Engine(rate),
  now: 0,
  /** How many times the page has been told to look again. */
  told: 0,
  state: "running",
  changed: () => {},
  /** Whether it lets the sound go on when it's asked to. It can also take its time to answer. */
  willing: true as boolean | null,
  /** Whether the engine arrives when the page sends for it. */
  arrives: true,
  /** What happens to the page if the engine breaks. */
  broken: () => {},
  /** How much later it is than it really is, in milliseconds. */
  later: 0,
  /** Stop the sound or let it go on, the way a call does. */
  turn(state: string) {
    browser.state = state;
    browser.changed();
  },
};
const now = performance.now.bind(performance);
performance.now = () => now() + browser.later;
class Port {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  postMessage(message: Message) {
    if (message !== "read") browser.engine.send(structuredClone(message.command));
  }
}
Object.assign(globalThis, {
  AudioContext: class {
    constructor() {
      if (browser.state !== "closed") return;
      browser.state = "running";
      browser.now = 0;
    }
    audioWorklet = {
      addModule: () => browser.arrives ? Promise.resolve() : Promise.reject(new Error("No network.")),
    };
    get state() {
      return browser.state;
    }
    set onstatechange(changed: () => void) {
      browser.changed = changed;
    }
    resume() {
      if (browser.willing === null) return new Promise(() => {});
      if (!browser.willing || browser.state === "closed") return Promise.reject(new Error("Not now."));
      browser.turn("running");
      return Promise.resolve();
    }
    get currentTime() {
      return browser.now;
    }
  },
  AudioWorkletNode: class {
    port = new Port();
    connect() {}
    disconnect() {}
    set onprocessorerror(broken: () => void) {
      browser.broken = broken;
    }
  },
});

/** A page that has just opened, and hasn't made a sound yet. */
function open(say: (message: string) => void = (message) => assert.fail(message)): Player {
  browser.engine = new Engine(rate);
  browser.now = 0;
  browser.state = "running";
  browser.willing = browser.arrives = true;
  return new Player(() => browser.told++, say);
}

function listen(seconds: number): Float32Array {
  const left = new Float32Array(Math.round(seconds * rate / 128) * 128),
    right = new Float32Array(left.length);
  if (browser.state !== "running") return left;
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
async function halfway(say?: (message: string) => void) {
  const song = firstLight(), player = open(say), section = song.visits[0]!.section;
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

Deno.test("when the browser stops the sound the page says so, and it carries on from there when it can", async () => {
  for (const state of ["suspended", "interrupted"]) {
    const { player, section } = await halfway();
    player.alone(section, 0);
    listen(1);
    const at = player.position, told = browser.told;
    browser.turn(state);
    assert.ok(browser.told > told, "the page hears about it");
    assert.ok(player.playing && player.stilled);
    listen(2);
    about(player, section, at);
    // A call is still going on, so the browser says no. You didn't ask for anything, so nothing changes.
    browser.willing = false;
    player.carryOn();
    await new Promise((done) => setTimeout(done));
    assert.ok(player.playing && player.stilled);
    browser.willing = true;
    player.carryOn();
    assert.ok(player.playing && !player.stilled);
    about(player, section, at);
    assert.ok(listen(1).some((value) => Math.abs(value) > 0.01), "you can hear it");
    assert.ok(player.position > at);
    player.back();
    assert.equal(player.what, "song", "and there's still a way back");
  }
});

Deno.test("when you press play and the browser refuses, it stays stopped until you press it again", async () => {
  const said: string[] = [], turn = () => new Promise((done) => setTimeout(done));
  const fresh = () => {
    const player = open((message) => said.push(message));
    player.load(firstLight());
    browser.state = "suspended";
    browser.willing = false;
    player.play(20);
    return player;
  };
  const during = async () => {
    const { player } = await halfway((message) => said.push(message));
    browser.turn("interrupted");
    browser.willing = false;
    player.resume();
    return player;
  };
  for (const press of [fresh, during]) {
    const player = await press(), at = player.position;
    await turn();
    assert.equal(player.playing, false);
    assert.match(said.pop() ?? "", /isn't letting any sound out/);
    browser.willing = true;
    browser.turn("running");
    listen(1);
    assert.equal(player.playing, false, "it doesn't start by itself once it could");
    about(player, "song", at);
    player.play(player.place);
    await turn();
    assert.ok(player.playing && !player.stilled);
    assert.ok(listen(1).some((value) => Math.abs(value) > 0.01), "you can hear it");
  }
});

Deno.test("a browser can take a moment to start, and you can stop it before it has", async () => {
  const player = open();
  browser.state = "suspended";
  browser.willing = null;
  player.load(firstLight());
  player.play(20);
  await new Promise((done) => setTimeout(done));
  assert.ok(player.playing && !player.stilled, "it's on its way");
  browser.later += 2000;
  assert.ok(player.playing && player.stilled, "it has had long enough");
  player.resume();
  assert.ok(!player.stilled);
  player.pause();
  browser.turn("running");
  assert.equal(player.playing, false);
  assert.ok(listen(1).every((value) => value === 0), "nothing starts once you've stopped it");
});

Deno.test("music you had stopped yourself stays stopped when the browser lets sound go on", async () => {
  const { player } = await halfway();
  player.pause();
  browser.turn("suspended");
  player.carryOn();
  assert.equal(browser.state, "suspended", "it isn't even asked");
  browser.turn("running");
  assert.equal(player.playing, false);
  const stopped = await halfway();
  browser.turn("suspended");
  stopped.player.leave();
  browser.turn("running");
  assert.equal(stopped.player.playing, false, "nor does it follow you into another song");
});

Deno.test("when the engine doesn't arrive or breaks, it says so, and pressing play starts it again", async () => {
  const said: string[] = [], turn = () => new Promise((done) => setTimeout(done));
  const player = open((message) => said.push(message));
  player.load(firstLight());
  browser.arrives = false;
  player.play(20);
  await turn();
  assert.equal(player.playing, false);
  assert.match(said.pop() ?? "", /couldn't start/);
  browser.arrives = true;
  player.play(player.place);
  await turn();
  listen(1);
  const at = player.position;
  assert.ok(player.playing && at > 20);
  browser.broken();
  assert.equal(player.playing, false);
  assert.match(said.pop() ?? "", /sound stopped/);
  about(player, "song", at);
  browser.engine = new Engine(rate);
  player.play(player.place);
  await turn();
  assert.ok(listen(1).some((value) => Math.abs(value) > 0.01), "you can hear it");
  assert.deepEqual(said, []);
});

Deno.test("if the browser closes the sound for good, pressing anything opens it again where it was", async () => {
  for (const press of [(player: Player) => player.carryOn(), (player: Player) => player.resume()]) {
    const { player } = await halfway(), at = player.position;
    browser.turn("closed");
    assert.ok(player.stilled);
    about(player, "song", at);
    browser.engine = new Engine(rate);
    press(player);
    await new Promise((done) => setTimeout(done));
    about(player, "song", at);
    assert.ok(player.playing && !player.stilled);
    assert.ok(listen(1).some((value) => Math.abs(value) > 0.01), "you can hear it");
  }
});

Deno.test("trying something while the song plays leaves the rest of it sounding", async () => {
  const { song, player, section, part } = await halfway();
  player.play(0);
  listen(0.2);
  const before = browser.engine.voices;
  player.swap(() => player.load(removePart(song, section, part)));
  const after = browser.engine.voices;
  assert.ok(after > 0 && after < before, `${after} of ${before} go on`);
  player.pause();
  player.swap(() => player.load(song));
  assert.equal(browser.engine.voices, 0, "once it's stopped, so does every tail");
});
