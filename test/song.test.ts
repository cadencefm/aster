import assert from "node:assert/strict";
import { kits } from "../web/song/patch.ts";
import {
  addBeat,
  addChord,
  addChords,
  addNote,
  addPhrase,
  addSection,
  alter,
  another,
  bringIn,
  changeChord,
  changeNote,
  changePart,
  emptySong,
  follow,
  playFrom,
  remove,
  removePart,
  resize,
  setHit,
  setHow,
  shift,
  visit,
} from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { read, write } from "../web/song/file.ts";
import {
  find,
  get,
  type Id,
  isMaterial,
  type Kind,
  limits,
  type Material,
  type Played,
  playedBy,
  type Shape,
  type Song,
  soundOf,
  speedOf,
  STEPS_PER_BEAT,
  type Thing,
} from "../web/song/model.ts";
import { stripOf } from "../web/song/mixing.ts";
import { chordName, chordNumeral, chordTones, noteName, pitch } from "../web/song/pitch.ts";
import { busiest, type Plan, plan, VOICES } from "../web/song/plan.ts";
import { cycle, strikes } from "../web/song/strikes.ts";
import { heads, type Playing, visitAt } from "../web/song/playing.ts";
import { heardIn } from "../web/song/ways.ts";
import { addShape } from "../web/song/shaping.ts";
import { addEffect, characters } from "../web/song/effects.ts";
import { put, rename } from "../web/song/things.ts";
import { partId, thingId, visitId } from "./ids.ts";

/** A four-note tune over two chords, in a section heard twice. */
function small(): { song: Song; tune: Id; chords: Id; section: Id } {
  let made = addPhrase(emptySong());
  const tune = made.id;
  let song = made.song;
  for (const [at, degree] of [[0, 0], [4, 2], [8, 4], [12, 1]] as const) {
    song = addNote(song, tune, { at, degree, length: 2, force: 0.7 }).song;
  }
  made = addChords(song);
  const chords = made.id;
  song = get(made.song, chords, "chords") && made.song;
  song = {
    ...song,
    things: song.things.map((each) =>
      each.kind === "chords"
        ? {
          ...each,
          chords: [{ steps: 16, root: 0, seventh: false }, { steps: 16, root: 3, seventh: false }],
        }
        : each
    ),
  };
  made = addSection(song);
  song = visit(bringIn(made.song, made.id, tune), made.id, 1);
  return { song, tune, chords, section: made.id };
}

Deno.test("degrees are spelled the way their key writes them", () => {
  const d = { tonic: 2, scale: "major" } as const;
  assert.equal(noteName(d, 2, 0), "F♯4");
  assert.equal(noteName(d, 6, 0), "C♯5");
  assert.equal(noteName(d, -1, 0), "C♯4");
  assert.equal(noteName({ tonic: 5, scale: "major" }, 3), "B♭");
  assert.equal(noteName({ tonic: 0, scale: "minor" }, 2), "E♭");
  assert.equal(pitch(d, 0), 62);
  assert.equal(pitch(d, 7), 74);
});

Deno.test("chords are named by the notes they hold", () => {
  const d = { tonic: 2, scale: "major" } as const;
  const chord = (root: number) => ({ steps: 16, root, seventh: false });
  assert.deepEqual([0, -2, 3, -3, -1].map((root) => chordName(d, chord(root))), ["D", "Bm", "G", "A", "C♯°"]);
  assert.deepEqual([0, -2, 3, -3, -1].map((root) => chordNumeral(d, chord(root))), [
    "I",
    "vi",
    "IV",
    "V",
    "vii°",
  ]);
});

Deno.test("two chords keep the notes they share in place", () => {
  const tones = (root: number) => new Set(chordTones({ steps: 16, root, seventh: false }));
  assert.equal(tones(0).intersection(tones(-2)).size, 2);
  assert.equal(tones(0).intersection(tones(3)).size, 1);
});

Deno.test("following chords moves the tune, and changing a chord reaches every place it plays", () => {
  const { song, tune, chords, section } = small();
  const made = follow(song, tune, chords);
  const heard = get(made.song, made.id, "follow");
  assert.equal(cycle(made.song, heard), 32);
  assert.deepEqual(strikes(made.song, heard.id).map((each) => each.degree), [0, 2, 4, 1, 3, 5, 7, 4]);
  assert.equal(
    playedBy(get(made.song, section, "section").parts[0]!)[0],
    made.id,
    "the section plays what it hears",
  );

  const lower = changeChord(made.song, chords, 1, { root: -2 });
  assert.deepEqual(strikes(lower, heard.id).slice(4).map((each) => each.degree), [-2, 0, 2, -1]);
  assert.notDeepEqual(plan(lower, "song").cues, plan(made.song, "song").cues);
});

Deno.test("bending keeps notes that fit and moves the others by the least", () => {
  const { song, tune, chords } = small();
  const made = follow(song, tune, chords);
  const bent = setHow(made.song, made.id, "bend");
  // Over D, only the E is outside. Over G, only the D fits.
  const degrees = strikes(bent, made.id).map((each) => each.degree);
  assert.deepEqual(degrees, [0, 2, 4, 0, 0, 3, 3, 0]);
});

Deno.test("changing the written tune changes every copy of that note", () => {
  const { song, tune, chords } = small();
  const made = follow(song, tune, chords);
  const next = changeNote(made.song, tune, 0, { degree: 2 });
  const degrees = strikes(next, made.id).map((each) => each.degree);
  assert.equal(degrees[0], 2);
  assert.equal(degrees[4], 5);
});

Deno.test("one visit can differ, and still hears later changes to its section", () => {
  const { song, section } = small();
  const part = get(song, section, "section").parts[0]!.id;
  const once = changePart(song, section, part, { silent: true }, 0);
  assert.ok(plan(once, "song").cues.every((cue) => cue.at >= 64));
  assert.equal(plan(once, "song").cues.length, plan(song, "song").cues.length / 2);

  const higher = changePart(once, section, part, { octave: 1 });
  assert.equal(plan(higher, "song").cues[0]!.pitch, plan(once, "song").cues[0]!.pitch + 12);
  assert.deepEqual(changePart(once, section, part, { silent: false }, 0).visits[0]!.changes, {});
});

Deno.test("one visit can have its own mix, and what it leaves alone still comes from the section", () => {
  const { song, section } = small(), part = get(song, section, "section").parts[0]!;
  assert.ok(plan(song, "song").tracks.every(({ level }) => level === part.level));
  const quiet = changePart(song, section, part.id, { level: 0.1 }, 1);
  const loud = changePart(quiet, section, part.id, { level: 2 });
  const { tracks, cues } = plan(loud, "song");
  assert.deepEqual(tracks.map(({ level }) => level), [2, 0.1]);
  assert.ok(cues.every((cue) => cue.track === (cue.at < 64 ? 0 : 1)));
  assert.deepEqual(read(write(loud)), loud);
  assert.deepEqual(plan(loud, { thing: section }).tracks.length, 1);
  assert.deepEqual(changePart(quiet, section, part.id, { level: part.level }, 1), song);
});

Deno.test("anything you make can be heard", () => {
  for (const add of [addPhrase, addChords, addBeat]) {
    const made = add(emptySong());
    const thing = find(made.song, made.id)!;
    assert.ok(thing.kind === "phrase" || thing.kind === "chords" || thing.kind === "beat");
    assert.equal(soundOf(made.song, thing), thing.sound);
    assert.ok(kits(made.song)[thing.sound]!.every((patch) => patch.stages.length));
    assert.ok(stripOf(made.song, thing.sound, 0)!.level > 0);
  }
});

Deno.test("removing chords leaves the tune playing on its own", () => {
  const { song, tune, chords, section } = small();
  const made = follow(song, tune, chords);
  const alone = remove(made.song, chords);
  assert.equal(playedBy(get(alone, section, "section").parts[0]!)[0], tune);
  assert.ok(!alone.things.some((each) => each.kind === "follow" || each.id === chords));
  assert.equal(plan(alone, "song").cues.length, plan(song, "song").cues.length);
});

Deno.test("removing a tune takes its uses and its sound with it", () => {
  const { song, tune, chords, section } = small();
  const gone = remove(follow(song, tune, chords).song, tune);
  assert.deepEqual(get(gone, section, "section").parts, []);
  assert.equal(gone.things.filter((each) => each.kind === "sound").length, 1);
});

Deno.test("a copy stays itself when the original changes", () => {
  const { song, tune } = small();
  const copy = another(song, tune);
  const next = changeNote(copy.song, tune, 0, { degree: 5 });
  assert.equal(get(next, copy.id, "phrase").notes[0]!.degree, 0);
});

Deno.test("a shorter round never hides notes past its end", () => {
  const { song, tune } = small();
  const short = resize(song, tune, 6);
  assert.deepEqual(get(short, tune, "phrase").notes.map((note) => note.at), [0, 4]);
  assert.equal(resize(song, tune, 0).things.length, song.things.length);
});

Deno.test("the music is inside everything that's sounding, at its own place in the round", () => {
  const { song, tune, chords, section } = small();
  const made = follow(song, tune, chords);
  const at = heads(made.song, "song", 64 + 20).all;
  assert.equal(at.get(section), 20);
  assert.equal(at.get(tune), 4);
  assert.equal(at.get(chords), 20);
  assert.deepEqual(heardIn(made.song, chords).map((each) => each.id), [section]);
});

Deno.test("the example survives being saved and opened", () => {
  const song = firstLight();
  assert.deepEqual(read(write(song)), song);
});

Deno.test("a name always fits, however long the names it's made from", () => {
  const long = "A long walk home through the quiet snow", { song, id } = addPhrase(emptySong());
  let now = rename(song, id, `${long} at the very end of the year`);
  assert.equal(find(now, id)!.name, long);
  now = another(another(now, id).song, id).song;
  const chords = addChords(now), made = follow(chords.song, id, chords.id);
  // A strip has the same name as what comes out on it.
  const names = made.song.things.filter(({ kind }) => kind !== "strip").map(({ name }) => name);
  assert.ok(names.every(({ length }) => length <= limits.name), names.join("\n"));
  assert.equal(new Set(names).size, names.length, names.join("\n"));
  assert.deepEqual(read(write(made.song)), made.song);
});

Deno.test("a song from another version of Aster says so", () => {
  const from = (version: unknown) => () =>
    read(JSON.stringify({ ...JSON.parse(write(firstLight())), version }));
  assert.throws(from(1000), /made in a newer Aster/);
  assert.throws(from("one"), /version should be/);
  assert.deepEqual(from(undefined)(), firstLight());
});

Deno.test("a damaged file says what's wrong with it", () => {
  const damage = (change: (song: ReturnType<typeof JSON.parse>) => void) => {
    const data = JSON.parse(write(firstLight()));
    change(data);
    return () => read(JSON.stringify(data));
  };
  assert.throws(() => read("nonsense"), /isn't a song/);
  assert.throws(() => read('{"sections":[]}'), /isn't an Aster song/);
  assert.throws(damage((song) => song.tempo = 9000), /tempo should be from 40 to 220/);
  assert.throws(damage((song) => song.visits[0].section = "gone"), /the song is missing its section/);
  assert.throws(
    damage((song) => song.things.find((each: { name: string }) => each.name === "Chords").sound = "gone"),
    /Chords is missing its sound/,
  );
  assert.throws(damage((song) => song.things[1].id = song.things[0].id), /two things share an id/);
  assert.throws(damage((song) => song.visits[0].changes.gone = { silent: true }), /doesn't have/);
});

Deno.test("a file where something leads to the wrong kind of thing isn't opened, and says what it's for", () => {
  const made = firstLight(), strips = made.things.filter((each) => each.kind === "strip");
  const song = Object.values(characters).reduce(
    (all, [like], i) => addEffect(all, [{ strip: strips[i % strips.length]!.id }], like!).song,
    made,
  );
  const of = (kind: Kind) => song.things.find((each) => each.kind === kind)!.id;
  const shaped = addShape(song, { of: of("filter") });
  const wrong: [Kind, unknown][] = [
    ["section", { parts: [{ ...get(song, of("section"), "section").parts[0], through: [of("room")] }] }],
    ["compressor", { by: of("wave") }],
    ["sound", { hears: [{ of: of("filter"), level: 1 }] }],
    ["sound", { through: [of("wave")] }],
    ["sound", { loudness: of("wave") }],
    ["kit", { sounds: [of("kit")] }],
    ["beat", { sound: of("sound") }],
    ["phrase", { sound: of("kit") }],
    ["strip", { hears: [of("phrase")] }],
    ["strip", { through: [of("sound")] }],
    ["strip", { sends: [{ to: of("room"), level: 1 }] }],
    ["shape", { moves: [{ of: of("sound"), by: 1 }] }],
    ["shape", { moves: [{ of: of("filter"), dial: "side", by: 1 }] }],
  ];
  assert.doesNotThrow(() => read(write(shaped.song)));
  for (const [kind, has] of wrong) {
    const data = JSON.parse(write(shaped.song)), what = JSON.stringify(has);
    Object.assign(data.things.find((each: { kind: string }) => each.kind === kind), has);
    assert.throws(
      () => read(JSON.stringify(data)),
      /is missing its|something that isn't there/,
      `${kind} ${what}`,
    );
  }
});

Deno.test("at 120 beats a minute, a second is two beats long", () => {
  assert.equal(speedOf({ tempo: 120 }), 2 * STEPS_PER_BEAT);
});

Deno.test("until there's something in a section, you hear everything and the song isn't at any of them", () => {
  const { song, tune, section } = small(), bare = put(song, { ...get(song, section, "section"), parts: [] });
  assert.ok(song.visits.length);
  assert.equal(visitAt(song, "song", 0)?.section.id, section);
  assert.equal(visitAt(bare, "song", 0), undefined);
  assert.ok(heads(bare, "song", 0).struck.has(tune));
});

Deno.test("nothing in a file can be taken for the core or the whole song", () => {
  const { song, tune } = small(),
    called = (id: string) => read(write(song).replaceAll(`"${tune}"`, `"${id}"`));
  assert.throws(() => called("core"), /Aster uses that word/);
  const notes = ({ cues }: Plan) => cues.length,
    by = (song: Song, id: Id) => notes(plan(song, { thing: id }));
  assert.equal(by(called("song"), thingId("song")), by(song, tune));
  assert.notEqual(by(song, tune), notes(plan(song, "song")));
});

Deno.test("no two things can end up with the same name once their ids are joined", () => {
  const text = write(firstLight()), song = read(text);
  const section = song.things.find((each) => each.kind === "section")!;
  for (const id of [song.things[0]!.id, song.visits[0]!.id, section.parts[0]!.id]) {
    assert.throws(() => read(text.replaceAll(`"${id}"`, `"${id}/1"`)), /without a slash/);
    assert.doesNotThrow(() => read(text.replaceAll(`"${id}"`, `"${id} 1"`)));
  }
});

Deno.test("when more notes begin together than can sound, the loudest of them do", () => {
  const { song, tune, section } = small(), thing = get(song, tune, "phrase");
  const notes = Array.from(
    { length: 100 },
    (_, i) => ({ at: 4, degree: 0, length: 1, force: (i * 37 % 100 + 1) / 100 }),
  );
  const first = { at: 0, degree: 0, length: 1, force: 0.01 };
  const busy = put(song, { ...thing, notes: [first, ...notes] });
  const { cues } = plan(busy, { thing: tune }), together = cues.filter(({ at }) => at === 4);
  assert.equal(together.length, VOICES);
  assert.ok(together.every(({ force }) => force > 0.36), "the quietest make room");
  assert.equal(cues.length, VOICES + 1, "a quiet note by itself is still heard");

  // What a part is turned down to counts as well.
  const whole = get(busy, section, "section"), part = whole.parts[0]!;
  const two = put(busy, {
    ...whole,
    parts: [{ ...part, level: 0.1 }, { ...part, id: partId("loud"), level: 1 }],
  });
  const both = plan(two, { thing: section }), loud = both.cues.filter(({ at }) => at === 4);
  assert.equal(loud.length, VOICES);
  assert.ok(loud.every(({ track }) => both.tracks[track]!.level === 1));
});

Deno.test("a song is never counted as having fewer notes than it turns out to have, whatever you play", () => {
  let seed = 7;
  const any = (below: number) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % 65521 % below;
  const some = <T>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i));
  const { song, tune, chords, section } = small(),
    made = addBeat(song),
    over = follow(made.song, tune, chords);
  const shape = addShape(over.song), base = shape.song;
  const phrase = get(base, tune, "phrase"),
    harmony = get(base, chords, "chords"),
    beat = get(base, made.id, "beat");
  const lane = get(base, over.id, "follow"), whole = get(base, section, "section");
  const rest = base.things.filter((each) => !isMaterial(each) && each.kind !== "section");
  for (let round = 0; round < 150; round++) {
    const materials: Material[] = [
      ...some(2, (i) => {
        const steps = 1 + any(40);
        const notes = some(any(20), () => ({ at: any(steps), degree: 0, length: 1, force: 0.5 }));
        return { ...phrase, id: thingId(`tune${i}`), steps, notes };
      }),
      {
        ...harmony,
        id: thingId("chords1"),
        chords: some(1 + any(4), () => ({ steps: 1 + any(20), root: 0, seventh: any(2) > 0 })),
      },
      {
        ...beat,
        id: thingId("beat1"),
        hits: some(any(20), () => ({ at: any(beat.steps), piece: any(3), force: 0.5 })),
      },
      { ...lane, id: thingId("over1"), phrase: thingId("tune0"), chords: thingId("chords1") },
      get(base, shape.id, "shape"),
    ];
    const stretches = () =>
      some(1 + any(2), (i) => ({ from: i * 2, plays: any(4) ? materials[any(materials.length)]!.id : null }));
    const parts = some(
      1 + any(3),
      (i) => ({ ...whole.parts[0]!, id: partId(`part${i}`), stretches: stretches(), silent: any(4) === 0 }),
    );
    const change = () =>
      any(2) ? { part0: any(2) ? { stretches: stretches() } : { silent: any(2) > 0 } } : {};
    const sections = some(
      1 + any(2),
      (i) => ({ ...whole, id: thingId(`section${i}`), bars: 1 + any(5), parts }),
    );
    const visits = some(
      any(4),
      (i) => ({
        id: visitId(`visit${i}`),
        section: thingId(`section${any(sections.length)}`),
        changes: change(),
      }),
    );
    const next: Song = { ...base, things: [...rest, ...materials, ...sections], visits };
    const alone = [...materials, ...sections].map(({ id }) => ({ thing: id }));
    for (const playing of ["song", ...alone] satisfies Playing[]) {
      const { cues, rides } = plan(next, playing), count = cues.length + rides.length;
      assert.ok(busiest(next) >= count, `${count} to play, and ${busiest(next)} were counted`);
    }
  }
});

Deno.test("a long song still opens when its melodies would take all night to come round together", () => {
  const { song, tune, section } = small(),
    thing = get(song, tune, "phrase"),
    whole = get(song, section, "section");
  const notes = Array.from({ length: 24 }, (_, at) => ({ at: at * 4, degree: 0, length: 1, force: 0.5 }));
  const tunes = Array.from(
    { length: 16 },
    (_, i) => ({ ...thing, id: thingId(`tune${i}0`), steps: 97 + 2 * i, notes }),
  );
  const parts = tunes.map(({ id }, i) => ({
    ...whole.parts[0]!,
    id: partId(`part${i}`),
    stretches: [{ from: 0, plays: id }],
  }));
  const made = addShape(song), shape = get(made.song, made.id, "shape");
  const corners = [{ at: 0, height: 0 }, { at: 0.5, height: 1 }];
  const shapes = parts.map((_, i): Shape => ({ ...shape, id: thingId(`quick${i}`), steps: 1, corners }));
  const things = [...song.things.filter(({ id }) => id !== section), ...tunes, { ...whole, bars: 32, parts }];
  const visits = Array.from({ length: 8 }, (_, i) => ({ id: visitId(`visit${i}`), section, changes: {} }));
  const long: Song = { ...song, things, visits };
  assert.ok(plan(long, "song").cues.length > 10_000);
  assert.deepEqual(read(write(long)), long);
  // A shape is one thing to follow, however often it comes round.
  const moving = shapes.map(({ id }, i) => ({ ...parts[i]!, stretches: [{ from: 0, plays: id }] }));
  const often = Array.from(
    { length: limits.visits },
    (_, i) => ({ id: visitId(`visit${i}`), section, changes: {} }),
  );
  const swept: Song = {
    ...song,
    things: [...song.things.filter(({ id }) => id !== section), ...shapes, {
      ...whole,
      bars: 32,
      parts: moving,
    }],
    visits: often,
  };
  assert.deepEqual(read(write(swept)), swept);
});

Deno.test("a file that asks for more effects than can run isn't opened", () => {
  const { song, section } = small(), whole = get(song, section, "section");
  const made = Array.from({ length: limits.through }).reduce<Song>(
    (next) => addEffect(next, [{ section, part: whole.parts[0]!.id }]).song,
    song,
  );
  const [part] = get(made, section, "section").parts;
  assert.equal(part!.through.length, limits.through);
  const full = Array.from({ length: limits.parts }, (_, i) => ({ ...part!, id: partId(`part${i}`) }));
  const sections = (count: number): Song => ({
    ...made,
    things: [
      ...made.things.map((each) => each.id === section ? { ...whole, parts: full } : each),
      ...Array.from(
        { length: count - 1 },
        (_, i) => ({ ...whole, id: thingId(`section${i}0`), parts: full }),
      ),
    ],
  });
  const each = limits.through * limits.parts, most = Math.floor(limits.running / each);
  assert.deepEqual(read(write(sections(most))), sections(most));
  assert.throws(
    () => read(JSON.stringify({ format: "aster", ...sections(most + 1) })),
    /more in it than Aster can play/,
  );
  // A visit with its own mix has its own.
  const visits = Array.from({ length: most }, (_, i) => ({
    id: visitId(`visit${i}0`),
    section,
    changes: Object.fromEntries(full.map(({ id }) => [id, { level: 0.5 }])),
  }));
  assert.throws(
    () => read(JSON.stringify({ format: "aster", ...sections(1), visits })),
    /more in it than Aster can play/,
  );
});

Deno.test("a small file that asks for more notes than can be played isn't opened, however it asks", () => {
  const { song, tune, chords, section } = small(), into = get(song, section, "section");
  const opens = (change: Partial<Song>) => () =>
    read(JSON.stringify({ format: "aster", ...song, ...change }));
  const many = <T>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i));
  const swap = (to: Thing) => (each: Thing) => each.id === to.id ? to : each;
  const notes = many(limits.notes, () => ({ at: 0, degree: 0, length: 1, force: 0.5 }));
  const busy = { ...get(song, tune, "phrase"), steps: 1, notes }, things = song.things.map(swap(busy));
  const parts = many(limits.parts, (i) => ({ ...into.parts[0]!, id: partId(`part${i}`) }));
  const long = swap({ ...into, bars: limits.bars[1], parts });
  const too = /more in it than Aster can play/;

  // A song that goes on and on, and one section that does before the song has it.
  const visits = many(limits.visits, (i) => ({ ...song.visits[0]!, id: visitId(`visit${i}`) }));
  assert.throws(opens({ things: song.things.map(long), visits }), too);
  assert.throws(opens({ things: things.map(long), visits: [] }), too);
  // With no sections yet, everything in the sky goes round together.
  const sky = things.filter(({ kind }) => kind !== "section");
  const tunes = many(20, (i) => ({ ...busy, id: thingId(`tune${i}`) }));
  assert.throws(opens({ things: [...sky, ...tunes], visits: [] }), too);
  // A melody over chords of another length takes a long time to come round.
  const over = sky.map((each): Thing =>
    each.kind === "chords"
      ? { ...each, chords: [{ steps: 127, root: 0, seventh: false }] }
      : each.kind === "phrase"
      ? { ...each, steps: 128 }
      : each
  );
  const made = follow(song, tune, chords), one = get(made.song, made.id, "follow");
  const follows = many(20, (i) => ({ ...one, id: thingId(`over${i}`) }));
  assert.throws(opens({ things: [...over, ...follows], visits: [] }), too);

  // One melody can have all the notes there's room for.
  opens({ things })();
});

Deno.test("until there is a section, play sounds everything in the sky", () => {
  let song = emptySong();
  const tune = addPhrase(song);
  song = addNote(tune.song, tune.id, { at: 0, degree: 0, length: 2, force: 0.7 }).song;
  const beat = addBeat(song);
  song = setHit(resize(beat.song, beat.id, 12), beat.id, 0, 0, true);
  const all = plan(song, "song");
  assert.equal(all.steps, 48);
  assert.deepEqual(all.cues.map((cue) => [cue.track, cue.at]), [[0, 0], [1, 0], [1, 12], [0, 16], [1, 24], [
    0,
    32,
  ], [1, 36]]);
  assert.deepEqual([...heads(song, "song", 20).all], [[tune.id, 4], [beat.id, 8]]);
});

Deno.test("a full beat takes no more hits, and still lets you change the ones it has", () => {
  const made = addBeat(emptySong()), beat = get(made.song, made.id, "beat");
  const hits = Array.from({ length: limits.notes }, (_, i) => ({ at: i / 64, piece: 0, force: 0.5 }));
  const full = {
    ...made.song,
    things: made.song.things.map((each) => each === beat ? { ...beat, hits } : each),
  };
  assert.throws(() => setHit(full, made.id, 1, 0, true), /can't hold any more/);
  assert.equal(get(setHit(full, made.id, 0, 0, true, 1), made.id, "beat").hits.length, limits.notes);
  assert.equal(get(setHit(full, made.id, 0, 0, false), made.id, "beat").hits.length, limits.notes - 1);
});

Deno.test("each new chord leads somewhere from the last", () => {
  const made = addChords(emptySong());
  let song = made.song;
  for (const after of [0, 1, 2]) song = addChord(song, made.id, after);
  assert.deepEqual(get(song, made.id, "chords").chords.map((chord) => chordNumeral(song, chord)), [
    "I",
    "vi",
    "IV",
    "V",
  ]);
});

Deno.test("a song with fifteen sections opens, saves unchanged and plays every part", () => {
  const text = Deno.readTextFileSync(new URL("fivefold.aster.json", import.meta.url));
  const song = read(text);
  assert.deepEqual(read(write(song)), song);
  assert.equal(song.visits.length, 15);
  const { steps, cues } = plan(song, "song");
  assert.equal(steps, 60 * 16);
  assert.ok(cues.length > 2000);
});

Deno.test("a note can sit half a step outside the key, and keeps that wherever it goes", () => {
  const { song, tune, chords } = small(), plain = strikes(song, tune);
  const sharp = alter(song, tune, [0], 1);
  const [first, ...others] = strikes(sharp, tune);
  assert.equal(first!.pitch, plain[0]!.pitch + 1);
  assert.equal(first!.degree, plain[0]!.degree);
  assert.deepEqual(others, plain.slice(1));
  assert.deepEqual(read(write(sharp)), sharp);
  assert.equal(noteName({ tonic: 2, scale: "major" }, 3, 0, 1), "G♯4");
  assert.equal(noteName({ tonic: 0, scale: "major" }, 1, 0, -1), "D♭4");

  const moved = shift(sharp, tune, [0], { up: 2 }).song;
  assert.equal(get(moved, tune, "phrase").notes[0]!.alter, 1);
  assert.equal(get(changeNote(sharp, tune, 0, { length: 3 }), tune, "phrase").notes[0]!.alter, 1);
  assert.deepEqual(alter(sharp, tune, [0], 0), song, "back in the key it's the note it was");

  const under = follow(song, tune, chords), over = follow(sharp, tune, chords);
  const heard = (made: typeof over) => strikes(made.song, made.id);
  heard(over).forEach((strike, i) => {
    assert.equal(strike.pitch, heard(under)[i]!.pitch + (strike.note === 0 ? 1 : 0));
  });
});

Deno.test("a melody over some chords is named after those chords", () => {
  const chords = addChords(addChords(emptySong()).song), tune = addPhrase(chords.song);
  const made = follow(tune.song, tune.id, chords.id);
  assert.equal(find(made.song, made.id)!.name, "Melody over Chords 2");
});

Deno.test("a part by itself plays as it does in its section, with whatever moves it", () => {
  const song = firstLight(), section = get(song, song.visits[0]!.section, "section"), [part] = section.parts;
  const all = plan(song, { thing: section.id }), one = plan(song, { section: section.id, part: part!.id });
  const { key } = one.tracks[0]!,
    from = (made: typeof all) =>
      made.cues.filter(({ track }) => made.tracks[track]!.key === key).map(({ track: _, ...cue }) => cue);
  assert.equal(one.steps, all.steps);
  assert.deepEqual(new Set(one.tracks.map(({ key }) => key.split("/")[1])), new Set([part!.id]));
  assert.deepEqual(from(one), from(all));
  const silent = changePart(song, section.id, part!.id, { silent: true });
  assert.deepEqual(plan(silent, { section: section.id, part: part!.id }).cues, one.cues);

  const sound = get(song, soundOf(song, find(song, playedBy(part!)[0]!) as Played), "sound");
  const shape = addShape(song, { of: sound.through[0] ?? sound.hears[0]!.of });
  const swept = bringIn(shape.song, section.id, shape.id),
    mover = get(swept, section.id, "section").parts.at(-1)!;
  assert.equal(plan(swept, { section: section.id, part: part!.id }).rides.length, 1);
  // It does even if another part plays the shape after something else, and nothing else of that part is heard.
  const without = removePart(swept, section.id, mover.id), third = section.parts[2]!.id;
  const turns = playFrom(without, { section: section.id, part: third }, 2, shape.id);
  const turned = plan(turns, { section: section.id, part: part!.id });
  assert.equal(turned.rides.length, 1);
  assert.deepEqual(turned.cues, one.cues);

  const shaped = plan(swept, { section: section.id, part: mover.id });
  assert.ok(shaped.cues.length > 0, "a shape is heard on what it moves");
  assert.ok(shaped.cues.length < all.cues.length, "and on nothing else");
  const hushed = changePart(swept, section.id, part!.id, { silent: true });
  assert.deepEqual(plan(hushed, { section: section.id, part: mover.id }).cues, shaped.cues);
});
