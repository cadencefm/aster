import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import { removePart } from "../web/song/edit.ts";
import { addEffect, wherePlayed } from "../web/song/effects.ts";
import { stripOf, strips } from "../web/song/mixing.ts";
import { get, type Id, playedBy, type Song, speedOf, type Thing } from "../web/song/model.ts";
import { liftsAt, plan } from "../web/song/plan.ts";
import { type Playing } from "../web/song/playing.ts";
import { drawTo } from "../web/song/shape.ts";
import { addShape, setMove } from "../web/song/shaping.ts";
import { type ByHand, chordOn, keyOn } from "../web/song/byhand.ts";
import { Player } from "../web/sound/player.ts";
import { browser, listen, opens, rate, sounds, turn } from "./browser.ts";
import { visitId } from "./ids.ts";
import { same } from "./recordings.ts";

/** A page that has just opened, and hasn't made a sound yet. */
function open(say: (message: string) => void = (message) => assert.fail(message)): Player {
  opens();
  return new Player(() => browser.told++, say);
}

const soundOfChords = (song: Song) => song.things.find((each) => each.kind === "chords")!.sound;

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
    await turn();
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
  await turn();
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
  for (const what of [{ thing: first }, { thing: section }, { section, part }]) {
    player.alone(what, 0);
    listen(2);
    assert.ok(player.position < at, "it has a clock of its own");
    assert.equal(player.place, at);
    player.back();
    assert.equal(player.state, "running");
    about(player, "song", at);
  }
});

Deno.test("something inside a section you're hearing goes back to that section, and then to the song", async () => {
  const { player, section, first } = await halfway(), at = player.position;
  player.alone({ thing: section }, 0);
  listen(1);
  const inside = player.position;
  player.alone({ thing: first }, 0);
  listen(2);
  player.back();
  about(player, { thing: section }, inside);
  player.back();
  about(player, "song", at);
});

Deno.test("it knows how long it has played since it last started from somewhere, and a change isn't a new start", async () => {
  const { player, song, first } = await halfway(), speed = speedOf(song);
  const played = (seconds: number) =>
    assert.ok(
      Math.abs(player.played - seconds * speed) < 0.01,
      `${player.played / speed} seconds, not ${seconds}`,
    );
  played(1);
  player.load({ ...song, level: song.level / 2 });
  listen(1);
  played(2);
  player.seek(4);
  played(0);
  listen(1);
  played(1);
  player.alone({ thing: first }, 0);
  played(0);
  listen(1);
  player.back();
  played(0);
  player.pause();
  listen(1);
  played(0);
});

Deno.test("what a part plays goes back to that part, and something it doesn't play goes back past it", async () => {
  const { player, section, part, first, second } = await halfway(), at = player.position;
  player.alone({ section, part }, 0);
  listen(1);
  const inside = player.position;
  player.alone({ thing: first }, 0);
  listen(2);
  player.back();
  about(player, { section, part }, inside);
  player.alone({ thing: second }, 0);
  player.back();
  about(player, "song", at);
});

Deno.test("going from one thing by itself to another still goes back to the song, and a strip moves it on", async () => {
  const { song, player, first, second } = await halfway(), at = player.position;
  const compare = (...all: Id[]) => {
    for (const each of all) {
      player.alone({ thing: each }, 0);
      listen(1);
    }
    player.back();
  };
  compare(first, second, first);
  about(player, "song", at);
  const strip = song.things.find(({ kind }) => kind === "strip")!.id;
  player.alone({ thing: strip }, player.place);
  listen(1);
  const later = player.position;
  assert.ok(later > at);
  player.alone({ thing: first }, 0);
  listen(2);
  player.back();
  about(player, "song", later);
});

Deno.test("stopping while you hear one thing by itself stops for good, with the song where it was", async () => {
  const { player, first } = await halfway(), at = player.position;
  player.alone({ thing: first }, 0);
  listen(1);
  player.pause();
  assert.equal(player.place, at);
  player.alone({ thing: first }, 0);
  player.back();
  assert.equal(player.state, "stopped");
  about(player, "song", at);
});

Deno.test("going somewhere in the song while nothing plays leaves what you were hearing by itself", async () => {
  const { song, player, first } = await halfway();
  player.alone({ thing: first }, 0);
  player.pause();
  player.seek(32);
  about(player, "song", 32);
  assert.equal(player.steps, plan(song, "song").steps);
  assert.equal(player.state, "stopped");
});

Deno.test("going somewhere in the song while you hear one thing by itself changes neither", async () => {
  const { player, first } = await halfway(), { place } = player;
  player.alone({ thing: first }, 0);
  listen(0.5);
  const at = player.position;
  player.seek(32);
  about(player, { thing: first }, at);
  assert.equal(player.place, place);
});

Deno.test("if the song gets shorter than where you were, its place comes round", async () => {
  const { song, player } = await halfway();
  player.pause();
  player.seek(player.steps - 10);
  const at = player.place, shorter = { ...song, visits: song.visits.slice(0, 1) };
  player.load(shorter);
  assert.ok(at > player.steps);
  about(player, "song", at % player.steps);
  const hear = (from: number) => {
    player.pause();
    listen(10);
    player.play(from);
    return listen(0.5);
  };
  const [past, within] = [hear(player.steps + 4), hear(4)];
  assert.ok(past.every((value, i) => Math.abs(value - within[i]!) < 1e-3), "and so does where you play from");
});

Deno.test("turning a sound while it plays is heard at once", async () => {
  const { song, player } = await halfway();
  const hear = (song: Song) => {
    player.pause();
    listen(10);
    player.play(0);
    listen(0.5);
    player.load(song);
    return listen(0.5);
  };
  const shut = (each: Thing): Thing => each.kind === "filter" ? { ...each, cutoff: 100 } : each;
  const before = hear(song), after = hear({ ...song, things: song.things.map(shut) });
  assert.ok(before.some((value, i) => Math.abs(value - after[i]!) > 0.01));
});

Deno.test("if what you're hearing is taken away, the song waits where it was", async () => {
  const { song, player, section, part } = await halfway(), at = player.position;
  player.alone({ section, part }, 0);
  listen(1);
  player.load(removePart(song, section, part));
  assert.equal(player.state, "stopped");
  about(player, "song", at);
});

Deno.test("when the browser stops the sound the page says so, and it carries on from there when it can", async () => {
  for (const state of ["suspended", "interrupted"]) {
    const { player, section } = await halfway();
    player.alone({ thing: section }, 0);
    listen(1);
    const at = player.position, told = browser.told;
    browser.turn(state);
    assert.ok(browser.told > told, "the page hears about it");
    assert.equal(player.state, "stilled");
    listen(2);
    about(player, { thing: section }, at);
    // A call is still going on, so the browser says no. You didn't ask for anything, so nothing changes.
    browser.willing = false;
    player.tryResume();
    await turn();
    assert.equal(player.state, "stilled");
    browser.willing = true;
    player.tryResume();
    assert.equal(player.state, "running");
    about(player, { thing: section }, at);
    assert.ok(sounds(listen(1)), "you can hear it");
    assert.ok(player.position > at);
    player.back();
    assert.equal(player.what, "song", "and there's still a way back");
  }
});

Deno.test("when you press play and the browser refuses, it stays stopped until you press it again", async () => {
  const said: string[] = [];
  const fresh = () => {
    const player = open((message) => said.push(message));
    player.load(firstLight());
    browser.starts = "suspended";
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
    assert.equal(player.state, "stopped");
    assert.match(said.pop() ?? "", /isn't letting any sound out/);
    browser.willing = true;
    browser.turn("running");
    listen(1);
    assert.equal(player.state, "stopped", "it doesn't start by itself once it could");
    about(player, "song", at);
    player.play(player.place);
    await turn();
    assert.equal(player.state, "running");
    assert.ok(sounds(listen(1)), "you can hear it");
  }
});

Deno.test("a browser can take a moment to start, and you can stop it before it has", async () => {
  const player = open();
  browser.starts = "suspended";
  browser.willing = null;
  player.load(firstLight());
  player.play(20);
  await turn();
  assert.equal(player.state, "starting", "it's on its way");
  player.pause();
  player.play(20);
  assert.equal(browser.waits.size, 1, "each press gets a whole moment");
  browser.wait();
  assert.equal(player.state, "stilled", "it has had long enough");
  assert.ok(player.resume());
  assert.equal(player.state, "starting");
  player.pause();
  browser.turn("running");
  assert.equal(player.state, "stopped");
  assert.ok(listen(1).every((value) => value === 0), "nothing starts once you've stopped it");
});

Deno.test("music you had stopped yourself stays stopped when the browser lets sound go on", async () => {
  const { player } = await halfway();
  player.pause();
  browser.turn("suspended");
  player.tryResume();
  assert.equal(browser.context!.state, "suspended", "it isn't even asked");
  browser.turn("running");
  assert.equal(player.state, "stopped");
  assert.equal(player.resume(), false, "there's nothing to go on with");
  assert.equal(player.state, "stopped");
  const stopped = await halfway();
  browser.turn("suspended");
  stopped.player.leave();
  browser.turn("running");
  assert.equal(stopped.player.state, "stopped", "nor does it follow you into another song");
});

Deno.test("when the engine doesn't arrive or breaks, it says so, and pressing play starts it again", async () => {
  const said: string[] = [];
  const player = open((message) => said.push(message));
  player.load(firstLight());
  browser.arrives = false;
  player.play(20);
  await turn();
  assert.equal(player.state, "stopped");
  assert.match(said.pop() ?? "", /couldn't start/);
  browser.arrives = true;
  player.play(player.place);
  await turn();
  listen(1);
  const at = player.position;
  assert.equal(player.state, "running");
  assert.ok(at > 20);
  const { context } = browser;
  browser.thread!.broken();
  assert.equal(context!.state, "closed", "a page can only have a few of these open");
  assert.equal(player.state, "stopped");
  assert.match(said.pop() ?? "", /sound stopped/);
  about(player, "song", at);
  player.play(player.place);
  await turn();
  assert.ok(sounds(listen(1)), "you can hear it");
  assert.deepEqual(said, []);
});

Deno.test("if the browser closes the sound for good, pressing anything opens it again where it was", async () => {
  for (const press of [(player: Player) => player.tryResume(), (player: Player) => player.resume()]) {
    const { player } = await halfway(), at = player.position;
    browser.turn("closed");
    assert.equal(player.state, "stilled");
    about(player, "song", at);
    press(player);
    await turn();
    about(player, "song", at);
    assert.equal(player.state, "running");
    assert.ok(sounds(listen(1)), "you can hear it");
    about(player, "song", at + Math.round(rate / 128) * 128 / rate * speedOf(firstLight()));
  }
});

Deno.test("trying something while the song plays cuts only what it takes away, and once it's stopped, every tail", async () => {
  const { song, player, section, part } = await halfway(), without = removePart(song, section, part);
  const hear = (ending: "ring" | "cut") => {
    player.load(song);
    player.pause();
    listen(10);
    player.play(0);
    listen(0.2);
    player.load(without, ending);
    return listen(0.3);
  };
  const rung = hear("ring"), cut = hear("cut");
  assert.ok(sounds(cut), "the rest goes on");
  assert.ok(rung.some((value, i) => Math.abs(value - cut[i]!) > 0.01), "what's gone doesn't");
  player.pause();
  player.load(song, "cut");
  assert.ok(listen(1).subarray(rate / 50).every((value) => Math.abs(value) < 1e-4));
});

Deno.test("while nothing plays, shapes hold where the page shows them", async () => {
  const plain = firstLight(), filter = plain.things.find(({ name }) => name === "Halo filter")!.id;
  const made = addShape(plain, { of: filter }), half = get(made.song, made.id, "shape").steps / 2;
  const rising = drawTo(made.song, made.id, { at: 0, height: 0 }, { at: half, height: 1 });
  const song = setMove(rising, made.id, { of: filter }, 4);
  const pad = song.things.find((each) => each.kind === "sound" && each.through.includes(filter))!.id;
  /** A note by hand with the song at a step, whatever it has done until then. */
  const hear = async (at: number, before: (player: Player) => void) => {
    const player = open(), touch = { sound: pad, piece: 0, pitches: [60], seconds: 0.5, through: [] };
    const out = stripOf(song, pad, 0)!.id;
    player.load(song);
    player.byHand({ ...touch, out, force: 0 });
    await turn();
    listen(1);
    before(player);
    player.seek(at);
    listen(12);
    assert.equal(player.position, at);
    player.byHand({ ...touch, out, force: 0.8 });
    return { heard: listen(0.5), lift: player.lifts.get(filter) ?? 0 };
  };
  const play = (player: Player) => {
    player.play(half);
    listen(0.5);
    player.pause();
  };
  /** The bass doesn't go through what the shape moves, so by itself it leaves that where it rests. */
  const aside = (player: Player) => {
    player.alone({ thing: song.things.find(({ name }) => name.startsWith("Bass"))!.id }, 0);
    listen(0.5);
    player.home();
  };
  const [rested, played, later, back] = [
    await hear(0, () => {}),
    await hear(0, play),
    await hear(half, () => {}),
    await hear(half, aside),
  ];
  assert.ok(rested.heard.every((value, i) => Math.abs(value - played.heard[i]!) < 1e-4));
  assert.ok(later.heard.every((value, i) => Math.abs(value - back.heard[i]!) < 1e-4), "after one by itself");
  assert.notEqual(rested.lift, later.lift);
  assert.ok(rested.heard.some((value, i) => Math.abs(value - later.heard[i]!) > 1e-3), "and you can hear it");
});

Deno.test("what you press while the sound is still loading plays once it's there, and only the last of it", async () => {
  const song = firstLight(), kit = song.things.find(({ kind }) => kind === "kit")!.id;
  const touch = (piece: number): ByHand => {
    const out = stripOf(song, kit, piece)!.id;
    return { sound: kit, piece, pitches: [60], seconds: 0.5, force: 0.8, out, through: [] };
  };
  const hear = async (...all: ByHand[]) => {
    const player = open();
    browser.arrives = null;
    player.load(song);
    for (const each of all) player.byHand(each);
    browser.arrive();
    await turn();
    return listen(0.5);
  };
  const both = await hear(touch(0), touch(1));
  assert.ok(sounds(both));
  same(both, await hear(touch(1)));
});

Deno.test("if the sound takes long to load it says so, and the song waits until it's there", async () => {
  const said: string[] = [], player = open((message) => said.push(message));
  browser.arrives = null;
  player.load(firstLight());
  player.play(20);
  browser.context!.currentTime += 3;
  browser.wait();
  assert.match(said.pop() ?? "", /still loading/);
  assert.equal(player.state, "starting");
  about(player, "song", 20);
  browser.arrive();
  await turn();
  assert.equal(player.state, "running");
  about(player, "song", 20);
  assert.ok(sounds(listen(1)));
  player.seek(40);
  browser.wait();
  assert.equal(player.state, "running");
  assert.deepEqual(said, [], "it has nothing to say once you can hear it");
});

Deno.test("once you've stopped it, you don't hear about what would have gone wrong", async () => {
  const player = open();
  browser.starts = "suspended";
  browser.willing = false;
  browser.arrives = null;
  player.load(firstLight());
  player.play(20);
  player.pause();
  await turn();
  browser.context!.turn("running");
  browser.wait();
  assert.equal(player.state, "stopped");
});

Deno.test("what you pressed when the sound couldn't load doesn't play later on", async () => {
  const song = firstLight(), pad = song.things.find(({ kind }) => kind === "sound")!.id;
  const hear = async (touched: boolean) => {
    const player = open(() => {});
    player.load(song);
    browser.arrives = false;
    const out = stripOf(song, pad, 0)!.id;
    if (touched) {
      player.byHand({ sound: pad, piece: 0, pitches: [72], seconds: 2, force: 0.8, out, through: [] });
    }
    await turn();
    browser.arrives = true;
    player.play(0);
    await turn();
    return listen(1);
  };
  same(await hear(true), await hear(false));
});

Deno.test("if the browser closes the sound before it has loaded, pressing play again opens another", async () => {
  const player = open();
  browser.arrives = null;
  player.load(firstLight());
  player.play(20);
  const { arrive, context } = browser;
  browser.turn("closed");
  assert.equal(player.state, "stilled");
  browser.arrives = true;
  assert.ok(player.resume());
  // The first one's news is out of date.
  context!.onstatechange();
  arrive();
  assert.equal(player.state, "starting");
  await turn();
  assert.equal(player.state, "running");
  assert.ok(sounds(listen(1)));
});

Deno.test("keys you press before the browser lets any sound out play then, if you're still holding them", async () => {
  const said: string[] = [], song = firstLight(), player = open((message) => said.push(message));
  const chords = song.things.find(({ kind }) => kind === "chords")!.id;
  const press = (key: number) =>
    player.press(String(key), keyOn(song, { thing: chords, part: null }, key, 0.8)!);
  const held = () => [...player.sounding.values()].flat().filter((each) => each.held === Infinity);
  const down = () => held().length;
  player.load(song);
  browser.starts = "suspended";
  browser.willing = null;
  press(60);
  await turn();
  player.release("60");
  press(64);
  assert.deepEqual(said, []);
  browser.wait();
  press(67);
  browser.wait();
  assert.equal(said.length, 2, "it says so each time you try");
  assert.ok(player.stopped, "the song hasn't started");
  // What you press on the page can be anything.
  browser.willing = true;
  player.tryResume();
  listen(0.2);
  assert.equal(down(), 2);
  browser.turn("interrupted");
  browser.turn("running");
  listen(0.2);
  assert.ok(held().every(({ age }) => age > 0.3), "and only once");
  press(60);
  listen(0.2);
  assert.equal(down(), 3);
  for (const key of ["60", "64", "67"]) player.release(key);
  listen(0.2);
  assert.equal(down(), 0);
  assert.equal(said.length, 2);
});

Deno.test("once you've been told to press something, that wakes the sound, whatever became of the key", async () => {
  const said: string[] = [], song = firstLight(), player = open((message) => said.push(message));
  const at = { thing: song.things.find(({ kind }) => kind === "chords")!.id, part: null };
  player.load(song);
  browser.starts = "suspended";
  browser.willing = null;
  player.press("60", keyOn(song, at, 60, 1)!);
  await turn();
  player.release("60");
  browser.wait();
  assert.equal(said.length, 1);
  browser.willing = true;
  player.tryResume();
  await turn();
  assert.equal(browser.context!.state, "running");
  assert.ok(!sounds(listen(0.5)), "it came up long ago");
  player.press("62", keyOn(song, at, 62, 1)!);
  assert.ok(sounds(listen(0.5)));
  assert.equal(said.length, 1);
});

Deno.test("a key you press before there's any sound goes the way it does by the time there is", async () => {
  const song = firstLight(), chords = song.things.find(({ kind }) => kind === "chords")!.id;
  const warm = addEffect(song, wherePlayed(song, chords)).song, at = { thing: chords, part: null };
  const hear = async (from: Song, to: Song) => {
    const player = open();
    player.load(from);
    browser.arrives = null;
    player.press("60", keyOn(from, at, 60, 1)!);
    await turn();
    player.load(to);
    player.steer(new Map([["60", keyOn(to, at, 60, 1)!]]));
    browser.arrive();
    await turn();
    return listen(0.5);
  };
  const [changed, wanted, before] = [await hear(song, warm), await hear(warm, warm), await hear(song, song)];
  assert.ok(sounds(before) && before.some((value, i) => Math.abs(value - wanted[i]!) > 0.01));
  assert.deepEqual(changed, wanted);
});

Deno.test("the page knows every note you can hear, when you play it by hand and after the music stops", async () => {
  const song = firstLight(), player = open();
  const chords = song.things.find(({ kind }) => kind === "chords")!.id, notes = chordOn(song, chords, 0);
  player.load(song);
  player.byHand(notes);
  await turn();
  assert.ok(player.ringing, "it's on its way");
  assert.equal(player.sounding.size, 0);
  listen(0.2);
  const ringing = player.sounding.get(notes.sound)!;
  assert.equal(ringing.length, notes.pitches.length);
  for (const { age, held } of ringing) {
    assert.ok(Math.abs(age - 0.2) < 0.03, `it began ${age} ago`);
    assert.ok(Math.abs(held - notes.seconds) < 1e-3, `it's held for ${held}`);
  }
  // A screen can draw more often than the engine reports.
  browser.context!.currentTime += 0.01;
  assert.ok(Math.abs(player.sounding.get(notes.sound)![0]!.age - ringing[0]!.age - 0.01) < 1e-6);
  listen(20);
  assert.deepEqual([player.ringing, player.sounding.size], [false, 0]);

  player.alone({ thing: chords }, 0);
  listen(1);
  player.pause();
  listen(0.1);
  const [tail] = player.sounding.get(notes.sound)!;
  assert.ok(player.ringing && Math.abs(tail!.age - 1.1) < 0.03 && Math.abs(tail!.held - 1) < 0.03, "let go");
});

Deno.test("what the engine said before you moved on doesn't pull you back", async () => {
  const { song, player } = await halfway();
  // It reports, and before that gets here you go somewhere else.
  listen(0.1, false);
  player.seek(100);
  browser.thread!.page.deliver();
  about(player, "song", 100);
  listen(0.1);
  assert.ok(player.position > 100);

  // The same with a change that moves every strip along by one.
  player.pause();
  player.play(0);
  listen(1);
  const [top, ...rest] = strips(song), names = plan(song, "song").lanes.map(({ id }) => id);
  assert.ok(top && rest.length);
  const { strips: lit } = player.take(), silent = names.find((id) => !lit.get(id)?.left)!;
  assert.ok(silent, "something isn't playing yet");
  const moved = { ...song, things: song.things.toReversed() };
  const now = plan(moved, "song").lanes.map(({ id }) => id);
  assert.notDeepEqual(names, now);
  player.take();
  listen(0.1, false);
  player.load(moved);
  browser.thread!.page.deliver();
  assert.ok(!player.take().strips.get(silent)?.left, "nothing is lit that isn't playing");
});

Deno.test("making the song shorter while it plays brings its place round once, and it stays there", async () => {
  const { song, player } = await halfway();
  player.loop = false;
  const last = song.visits.length - 1, shorter = { ...song, visits: song.visits.slice(0, last) };
  const { steps } = plan(shorter, "song");
  player.play(steps + 8);
  listen(0.1);
  // It reports from the longer song, and that only gets here once it's shorter.
  listen(0.1, false);
  const at = player.position;
  player.load(shorter);
  about(player, "song", at - steps);
  browser.thread!.page.deliver();
  about(player, "song", at - steps);
  listen(0.5);
  assert.ok(player.position > at - steps && player.position < steps / 2);
});

Deno.test("sound the browser has closed has no more say in where you are or how loud it is", async () => {
  const { player } = await halfway(), { thread } = browser;
  listen(0.1, false);
  browser.turn("closed");
  assert.ok(player.resume());
  await turn();
  player.seek(100);
  listen(0.1);
  const { position } = player;
  player.take();
  thread!.page.deliver();
  assert.equal(player.position, position);
  const { main, strips: lit } = player.take();
  assert.deepEqual([main.left, main.right, lit.size], [0, 0, 0]);
});

Deno.test("a page that falls behind gets one report to catch up with, and not all it missed", async () => {
  await halfway();
  const { page } = browser.thread!, hear = page.onmessage!;
  listen(2, false);
  let reports = 0;
  page.onmessage = (event) => {
    reports++;
    hear(event);
  };
  page.deliver();
  assert.equal(reports, 1);
});

Deno.test("if the sound has started by the time the browser says no, it goes on", async () => {
  const player = open();
  browser.starts = "suspended";
  browser.willing = false;
  player.load(firstLight());
  player.play(0);
  browser.turn("running");
  await turn();
  assert.equal(player.state, "running");
  assert.ok(sounds(listen(1)));
});

Deno.test("a song that doesn't loop stops when it ends, and goes back to the start", async () => {
  const player = open();
  player.load(firstLight());
  player.loop = false;
  player.play(player.steps - 4);
  await turn();
  listen(1);
  assert.equal(player.state, "stopped");
  about(player, "song", 0);
  player.play();
  listen(0.1);
  assert.equal(player.state, "running");
  assert.ok(player.position < 2);
});

Deno.test("a song that has ended is at its start, even in the moment before the page hears that it has", async () => {
  const song = firstLight();
  const after: [string, (player: Player) => void][] = [
    ["nothing", () => {}],
    ["stopping it", (player) => player.pause()],
    [
      "a longer song",
      (player) =>
        player.load({ ...song, visits: [...song.visits, { ...song.visits[0]!, id: visitId("more") }] }),
    ],
    ["a shorter song", (player) => player.load({ ...song, visits: song.visits.slice(0, 2) })],
  ];
  for (const [what, act] of after) {
    const player = open();
    player.load(song);
    player.loop = false;
    player.play(player.steps - 1);
    await turn();
    listen(0.05);
    // The engine gets to the end, and its reports are late.
    listen(0.3, false);
    act(player);
    listen(0.1);
    assert.deepEqual([player.state, player.position], ["stopped", 0], what);
  }
});

Deno.test("the song stays where it was however short a thing you hear by itself, and if that's taken away", async () => {
  const { song, player, section, part, first } = await halfway();
  player.play(100);
  listen(1);
  player.pause();
  const { place } = player,
    short = song.things.filter((each) => each.kind === "phrase" || each.kind === "beat");
  assert.ok(short.length > 2 && place > 100);
  for (const { id } of short) {
    for (const leave of [() => player.home(), () => player.back(), () => player.pause()]) {
      player.alone({ thing: id }, 0);
      listen(0.5);
      leave();
      assert.equal(player.place, place);
    }
  }
  player.alone({ section, part }, 0);
  listen(0.5);
  player.load(removePart(song, section, part));
  about(player, "song", place);
  assert.ok(first);
});

Deno.test("no note stays lit once the sound has broken or the browser has closed it", async () => {
  for (const end of [() => browser.thread!.broken(), () => browser.turn("closed")]) {
    const { player, song } = await halfway(() => {});
    assert.ok(player.sounding.size > 0);
    const { thread } = browser;
    listen(0.1, false);
    end();
    thread!.page.deliver();
    assert.equal(player.sounding.size, 0);
    player.byHand(chordOn(song, song.things.find(({ kind }) => kind === "chords")!.id, 0));
    await turn();
    assert.equal(player.sounding.size, 0, "nothing has sounded since");
    listen(0.1);
    assert.ok(player.sounding.size > 0);
  }
});

Deno.test("what you pressed while the sound was loading plays once, and not in the next song", async () => {
  const song = firstLight(), notes = chordOn(song, song.things.find(({ kind }) => kind === "chords")!.id, 0);
  const play = async (player: Player) => {
    player.play(0);
    await turn();
    assert.equal(player.state, "running");
    return listen(1);
  };
  const fresh = open();
  fresh.load(song);
  const clean = await play(fresh);
  for (const end of [() => browser.thread!.broken(), () => browser.turn("closed")]) {
    const player = open(() => {});
    player.load(song);
    player.byHand(notes);
    await turn();
    assert.ok(sounds(listen(1)));
    listen(5);
    end();
    const now = await play(player);
    assert.ok(now.every((value, i) => Math.abs(value - clean[i]!) < 1e-6), "it isn't pressed again");
  }

  const other = open();
  other.load(song);
  other.byHand(notes);
  other.leave();
  other.load({ ...song });
  await turn();
  assert.ok(!sounds(listen(1)));
});

Deno.test("every time you press something, the page is told there's something to see", async () => {
  const song = firstLight(), notes = chordOn(song, song.things.find(({ kind }) => kind === "chords")!.id, 0);
  const player = open();
  player.load(song);
  for (let times = 0; times < 3; times++) {
    const { told } = browser;
    player.byHand(notes);
    assert.ok(browser.told > told);
    await turn();
    listen(1);
    assert.ok(player.ringing);
    listen(10);
    assert.ok(!player.ringing);
  }
});

Deno.test("the next song can be the same one again, and what's still ringing isn't part of it", async () => {
  const song = firstLight(), player = open();
  player.load(song);
  player.play(0);
  await turn();
  const first = listen(1);
  assert.ok(player.sounding.size > 0);
  player.leave();
  player.load(song);
  assert.ok(sounds(listen(0.1)), "it rings out");
  assert.equal(player.sounding.size, 0);
  listen(10);
  player.play(0);
  assert.ok(listen(1).every((value, i) => Math.abs(value - first[i]!) < 1e-6));
});

Deno.test("sound that arrives late is where you are, so what you press is as loud as the page shows it", async () => {
  const song = firstLight(), strip = stripOf(song, soundOfChords(song), 0)!.id;
  const made = addShape(song, { of: strip, dial: "level" });
  const faded = setMove(made.song, made.id, { of: strip, dial: "level" }, -30);
  const { steps } = get(faded, made.id, "shape");
  const press = async (at: number, before: boolean) => {
    const player = open(() => {});
    player.load(faded);
    player.seek(at);
    const notes = chordOn(faded, faded.things.find(({ kind }) => kind === "chords")!.id, 0);
    if (!before) {
      player.byHand({ ...notes, pitches: [] });
      await turn();
      listen(0.1);
    }
    player.byHand(notes);
    await turn();
    return Math.max(...listen(0.5).map(Math.abs));
  };
  const [top, low] = [await press(0, true), await press(steps / 2, true)];
  assert.ok(low > 1e-5 && low < top / 10, `${low} of ${top}`);
  const near = low / await press(steps / 2, false);
  assert.ok(near > 0.9 && near < 1.1, `${near} times as loud as if it had been there already`);
});

Deno.test("shapes are where you are, as soon as you go there", async () => {
  const of = strips(firstLight())[0]!.id,
    made = addShape(firstLight(), { of, dial: "level" }),
    player = open();
  const there = (at: number) => assert.deepEqual(player.lifts, liftsAt(plan(made.song, "song"), at));
  player.load(made.song);
  for (const at of [0, 20, 100]) {
    player.seek(at);
    there(at);
  }
  player.loop = false;
  player.play(player.steps - 1);
  await turn();
  listen(1);
  there(0);
  player.seek(20);
  player.leave();
  there(0);
});
