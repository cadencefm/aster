import assert from "node:assert/strict";
import { addBeat, addPhrase, emptySong, ownSound, playThrough, remove } from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { read, write } from "../web/song/file.ts";
import {
  addFilter,
  addInside,
  addMover,
  addNoise,
  addShaker,
  addSound,
  addWave,
  moves,
  setLayer,
  setSound,
  share,
  takeApart,
  unshare,
} from "../web/song/making.ts";
import {
  find,
  get,
  type Id,
  keepers,
  kept,
  runsIn,
  type Song,
  soundsOf,
  type Thing,
  users,
} from "../web/song/model.ts";
import { patchOf, STAGES } from "../web/song/patch.ts";
import { changeSettings } from "../web/song/settings.ts";
import { glass, halo, round } from "../web/song/sounds.ts";
import { thingId } from "./ids.ts";

/** Two melodies, each with a sound of its own. */
function two(): { song: Song; bell: Id; pad: Id } {
  let song = emptySong();
  const [bell, pad] = [glass, halo].map((preset) => {
    const tune = addPhrase(song), sound = addSound(tune.song, preset);
    song = playThrough(sound.song, tune.id, sound.id);
    return sound.id;
  });
  return { song, bell: bell!, pad: pad! };
}
const same = (song: Song) => assert.deepEqual(read(write(song)), song);
/** What a sound does when it plays, whichever waves and filters it does it with. */
const runs = (song: Song, id: Id) => patchOf(song, id).stages.map((stage) => ({ ...stage, of: null }));
const names = (song: Song, ids: readonly Id[]) => ids.map((id) => find(song, id)!.kind);

Deno.test("a sound keeps what only it uses, and a kit keeps its drums", () => {
  const { song, bell, pad } = two();
  for (const id of [bell, pad]) {
    const inside = kept(song, id);
    assert.ok(inside.length >= 3);
    for (const each of inside) assert.deepEqual(soundsOf(song, each), [id]);
  }
  assert.equal(keepers(song).has(bell), false);
  const beat = addBeat(song), kit = get(beat.song, get(beat.song, beat.id, "beat").sound, "kit");
  assert.deepEqual(kept(beat.song, kit.id), [...kit.sounds]);
  for (const drum of kit.sounds) assert.ok(kept(beat.song, drum).length > 0);
});

Deno.test("something two sounds share belongs to neither, and a change to it reaches both", () => {
  const { song, bell, pad } = two(), filter = get(song, pad, "sound").through.at(-1)!;
  const shared = share(song, filter, bell);
  same(shared);
  assert.equal(keepers(shared).has(filter), false);
  assert.deepEqual(new Set(soundsOf(shared, filter)), new Set([bell, pad]));
  // What opens the filter goes with it.
  assert.deepEqual(kept(shared, filter), [get(shared, filter, "filter").sweep!.by]);
  const brighter = changeSettings(shared, filter, "filter", { cutoff: 4321 });
  for (const id of [bell, pad]) {
    assert.ok(patchOf(brighter, id).stages.some((each) => each.kind === "filter" && each.cutoff === 4321));
  }
});

Deno.test("splitting something off sounds the same until you change it, and then only one of them moves", () => {
  const { song, bell, pad } = two(), filter = get(song, pad, "sound").through.at(-1)!;
  const shared = share(song, filter, bell), own = unshare(shared, filter, bell);
  same(own.song);
  for (const id of [bell, pad]) assert.deepEqual(runs(own.song, id), runs(shared, id));
  const changed = changeSettings(own.song, own.id, "filter", { cutoff: 4321 });
  assert.notDeepEqual(patchOf(changed, bell), patchOf(shared, bell));
  assert.deepEqual(patchOf(changed, pad), patchOf(shared, pad));
});

Deno.test("an envelope does the same job in the next sound as it does in the first", () => {
  const { song, bell, pad } = two(), sound = get(song, pad, "sound");
  const louder = share(song, sound.loudness, bell);
  assert.equal(get(louder, bell, "sound").loudness, sound.loudness);
  const filter = get(song, pad, "sound").through.at(-1)!, opening = get(song, filter, "filter").sweep!.by;
  const added = addFilter(song, bell, "low"), opened = share(added.song, opening, bell);
  assert.equal(get(opened, added.id, "filter").sweep!.by, opening);
  assert.equal(get(opened, bell, "sound").loudness, get(song, bell, "sound").loudness);
});

Deno.test("a sound can grow until its voice is full, and says so when it is", () => {
  let { song, bell } = two();
  for (const made of [addWave(song, bell, "saw"), addNoise(song, bell), addFilter(song, bell, "high")]) {
    same(made.song);
    assert.deepEqual(users(made.song, made.id), [bell]);
  }
  const wave = addWave(song, bell, "saw"), shaken = addShaker(wave.song, wave.id, 2);
  assert.equal(get(shaken.song, wave.id, "wave").shake!.by, shaken.id);
  const bent = addMover(wave.song, wave.id);
  assert.equal(get(bent.song, wave.id, "wave").bend!.by, bent.id);
  assert.throws(() => {
    for (let i = 0; i <= STAGES; i++) song = addFilter(song, bell, "low").song;
  }, /can't hold any more/);
  assert.ok(patchOf(song, bell).stages.length <= STAGES);
  same(song);
});

Deno.test("waves can shake each other in a line but never in a circle", () => {
  const { song, bell } = two();
  const first = addWave(song, bell, "sine"), second = addShaker(first.song, first.id, 2);
  assert.throws(() => moves(second.song, first.id, second.id), /already part of/);
  assert.throws(() => moves(second.song, first.id, first.id), /already part of/);
});

Deno.test("taking a piece out leaves everything that used it, and only what it needed goes with it", () => {
  const { song, bell, pad } = two(), sound = get(song, pad, "sound"), filter = sound.through.at(-1)!;
  const opening = get(song, filter, "filter").sweep!.by, without = remove(song, filter);
  same(without);
  assert.equal(find(without, filter), undefined);
  assert.equal(find(without, opening), undefined);
  assert.deepEqual(patchOf(without, bell), patchOf(song, bell));
  assert.throws(() => remove(song, sound.loudness), /how loud it is/);
  const layers = sound.hears.map(({ of }) => of);
  assert.throws(() => layers.reduce(remove, song), /nothing left to hear/);
  assert.throws(() => remove(song, pad), /still plays through this/);
});

Deno.test("another sound takes the place of the old one and leaves shared pieces for the rest", () => {
  const { song, bell, pad } = two(), filter = get(song, pad, "sound").through.at(-1)!;
  const shared = share(song, filter, bell), changed = setSound(shared, bell, round);
  same(changed);
  assert.deepEqual(soundsOf(changed, filter), [pad]);
  assert.deepEqual(users(changed, bell), users(song, bell));
  assert.deepEqual(
    names(changed, kept(changed, bell)).toSorted(),
    round.things.slice(1).map((each) => each.kind).toSorted(),
  );
});

Deno.test("a melody can have its own copy of a sound, and a drum can be played by one", () => {
  const { song, bell, pad } = two(), [melody] = users(song, pad), shared = playThrough(song, melody!, bell);
  assert.equal(find(shared, pad), undefined, "nothing played it any more");
  const own = ownSound(shared, bell, melody!);
  same(own.song);
  assert.deepEqual(users(own.song, own.id), [melody]);
  assert.deepEqual(runs(own.song, own.id), runs(shared, bell));
  const beat = addBeat(song), kit = get(beat.song, get(beat.song, beat.id, "beat").sound, "kit");
  const drummed = playThrough(beat.song, melody!, kit.sounds[0]!);
  same(drummed);
  assert.equal(keepers(drummed).has(kit.sounds[0]!), false);
});

Deno.test("whatever asks for it, a sound keeps what it can't do without", () => {
  const { song, bell } = two(), { loudness, hears } = get(song, bell, "sound");
  assert.throws(() => takeApart(song, loudness), /needs this to know how loud it is/);
  const last = hears.slice(1).reduce((song, { of }) => takeApart(song, of), song);
  assert.throws(() => takeApart(last, hears[0]!.of), /nothing left to hear/);
});

Deno.test("a file with a sound that can't run says why", () => {
  const damage = (change: (thing: (name: string) => Record<string, unknown>) => void) => {
    const data = JSON.parse(write(firstLight()));
    change((kind) => data.things.find((each: { kind: string }) => each.kind === kind));
    return () => read(JSON.stringify(data));
  };
  assert.throws(damage((first) => first("sound").loudness = first("wave").id), /is missing its/);
  assert.throws(damage((first) => first("sound").hears = []), /at least one wave, noise or sound/);
  assert.throws(damage((first) => first("beat").sound = first("sound").id), /is missing its/);
  assert.throws(
    damage((first) => first("wave").shake = { by: first("wave").id, depth: 1 }),
    /made from itself/,
  );
  assert.throws(
    damage((first) => first("sound").hears = [{ of: first("sound").id, level: 0.5 }]),
    /made from itself/,
  );
});

Deno.test("a file can't ask for a sound or a wave that's more than a note can run", () => {
  const { song, bell } = two(), sound = get(song, bell, "sound");
  const wave: Thing = {
    kind: "wave",
    id: thingId("plain"),
    name: "Plain",
    shape: "sine",
    ratio: 1,
    cents: 0,
  };
  const opens = (things: readonly Thing[]) => () =>
    read(JSON.stringify({ format: "aster", ...song, things }));
  const many = /more than 32 stages/;
  // Each sound runs both of the next two, so the first would run more than anything could count.
  const last = 80,
    deep = Array.from({ length: last }, (_, i): Thing => {
      const next = i - i % 2 + 2,
        of = next < last ? [thingId(`deep${next}`), thingId(`deep${next + 1}`)] : [wave.id];
      return {
        ...sound,
        id: thingId(`deep${i}`),
        hears: of.map((of, n) => ({ of, level: 0.5 + n / 4 + i % 2 / 8 })),
      };
    });
  assert.throws(opens([...song.things, wave, ...deep]), many);
  // Nothing plays these waves, and their rings still show what shakes them.
  const shaken = (count: number) =>
    Array.from({ length: count }, (_, i): Thing => ({
      ...wave,
      id: thingId(`shaken${i}`),
      ...(i + 1 < count ? { shake: { by: thingId(`shaken${i + 1}`), depth: 1 } } : {}),
    }));
  assert.throws(opens([...song.things, ...shaken(STAGES + 1)]), many);
  opens([...song.things, ...shaken(STAGES)])();
});

Deno.test("a sound can be a layer in others, and each of them runs it once", () => {
  const { song, bell, pad } = two(), made = addInside(song, bell), inside = made.id;
  same(made.song);
  assert.equal(keepers(made.song).get(inside), bell);
  assert.deepEqual(soundsOf(made.song, kept(made.song, inside)[0]!), [inside]);
  assert.deepEqual(new Set(runsIn(made.song, kept(made.song, inside)[0]!)), new Set([inside, bell]));
  const before = patchOf(song, bell).stages.length;
  assert.equal(patchOf(made.song, bell).stages.length, before + 3, "a loudness, a wave and a level");

  const both = share(made.song, inside, pad);
  same(both);
  assert.equal(keepers(both).has(inside), false, "it's in the open once two sounds use it");
  assert.equal(share(both, inside, pad), both);
  // Reached twice and just as loud each way, it still runs once. Any louder and it's a wave and a level more.
  const twice = share(both, pad, bell);
  const level = get(twice, bell, "sound").hears.find(({ of }) => of === inside)!.level;
  const [alike, louder] = [level, level * 2].map((level) =>
    patchOf(setLayer(twice, pad, inside, level), bell)
  );
  assert.equal(louder!.stages.length, alike!.stages.length + 2);

  assert.throws(() => share(twice, bell, pad), /already part of/);
  assert.throws(() => share(twice, bell, bell), /already part of/);
  assert.throws(() => remove(twice, pad), /still plays through this/, "a melody plays through it too");
  const apart = remove(both, inside);
  same(apart);
  assert.deepEqual(patchOf(apart, bell), patchOf(song, bell));
  assert.deepEqual(patchOf(apart, pad), patchOf(song, pad));
});

Deno.test("a sound that drums of one kit share belongs to the kit", () => {
  const beat = addBeat(emptySong()), kit = get(beat.song, get(beat.song, beat.id, "beat").sound, "kit");
  const [first, second] = kit.sounds, made = addInside(beat.song, first!);
  assert.equal(keepers(made.song).get(made.id), first);
  const shared = share(made.song, made.id, second!);
  assert.equal(keepers(shared).get(made.id), kit.id);
  assert.equal(keepers(shared).get(kept(shared, made.id)[0]!), made.id);
  same(shared);
});
