import assert from "node:assert/strict";
import { kits } from "../web/sound/engine.ts";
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
  rename,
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
  limits,
  type Played,
  playedBy,
  type Song,
  soundOf,
  type Thing,
} from "../web/song/model.ts";
import { stripOf } from "../web/song/mixing.ts";
import { chordName, chordNumeral, chordTones, noteName, pitch } from "../web/song/pitch.ts";
import { cycle, heads, heardIn, plan, strikes } from "../web/song/play.ts";
import { addShape } from "../web/song/shaping.ts";

/** A four-note tune over two chords, in a section heard twice. */
function small(): { song: Song; tune: string; chords: string; section: string } {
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
  assert.deepEqual(plan(loud, section).tracks.length, 1);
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

Deno.test("nothing in a file can be taken for the whole song", () => {
  const { song, tune } = small(), text = write(song);
  for (const id of ["core", "song"]) {
    assert.throws(() => read(text.replaceAll(`"${tune}"`, `"${id}"`)), /Aster uses that word/);
  }
});

Deno.test("a small file that asks for more notes than can be played isn't opened, however it asks", () => {
  const { song, tune, chords, section } = small(), into = get(song, section, "section");
  const opens = (change: Partial<Song>) => () =>
    read(JSON.stringify({ format: "aster", ...song, ...change }));
  const many = <T>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i));
  const swap = (to: Thing) => (each: Thing) => each.id === to.id ? to : each;
  const notes = many(limits.notes, () => ({ at: 0, degree: 0, length: 1, force: 0.5 }));
  const busy = { ...get(song, tune, "phrase"), steps: 1, notes }, things = song.things.map(swap(busy));
  const parts = many(limits.parts, (i) => ({ ...into.parts[0]!, id: `part${i}` }));
  const long = swap({ ...into, bars: limits.bars[1], parts });
  const too = /more notes than Aster can play/;

  // A song that goes on and on, and one section that does before the song has it.
  const visits = many(limits.visits, (i) => ({ ...song.visits[0]!, id: `visit${i}` }));
  assert.throws(opens({ things: song.things.map(long), visits }), too);
  assert.throws(opens({ things: things.map(long), visits: [] }), too);
  // With no sections yet, everything in the sky goes round together.
  const sky = things.filter(({ kind }) => kind !== "section");
  const tunes = many(20, (i) => ({ ...busy, id: `tune${i}` }));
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
  const follows = many(20, (i) => ({ ...one, id: `over${i}` }));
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
  const all = plan(song, section.id), one = plan(song, { section: section.id, part: part!.id });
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
