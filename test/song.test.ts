import assert from "node:assert/strict";
import {
  addBeat,
  addChord,
  addChords,
  addNote,
  addPhrase,
  addSection,
  another,
  beside,
  bringIn,
  changeChord,
  changeNote,
  changePart,
  emptySong,
  follow,
  remove,
  resize,
  setHit,
  setHow,
  visit,
} from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { read, write } from "../web/song/file.ts";
import { get, type Song, soundOf } from "../web/song/model.ts";
import { chordName, chordNumeral, chordTones, noteName, pitch } from "../web/song/pitch.ts";
import { cycle, heads, heardIn, plan, strikes } from "../web/song/play.ts";

const here = { x: 0, y: 0 };

/** A four-note tune over two chords, in a section heard twice. */
function small(): { song: Song; tune: string; chords: string; section: string } {
  let made = addPhrase(emptySong(), here);
  const tune = made.id;
  let song = made.song;
  for (const [at, degree] of [[0, 0], [4, 2], [8, 4], [12, 1]] as const) {
    song = addNote(song, tune, { at, degree, length: 2, force: 0.7 }).song;
  }
  made = addChords(song, here);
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
  made = addSection(song, here);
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
  assert.deepEqual(strikes(made.song, heard).map((each) => each.degree), [0, 2, 4, 1, 3, 5, 7, 4]);
  assert.equal(
    get(made.song, section, "section").parts[0]!.plays,
    made.id,
    "the section plays what it hears",
  );

  const lower = changeChord(made.song, chords, 1, { root: -2 });
  assert.deepEqual(strikes(lower, heard).slice(4).map((each) => each.degree), [-2, 0, 2, -1]);
  assert.notDeepEqual(plan(lower, "song").cues, plan(made.song, "song").cues);
});

Deno.test("bending keeps notes that fit and moves the others by the least", () => {
  const { song, tune, chords } = small();
  const made = follow(song, tune, chords);
  const bent = setHow(made.song, made.id, "bend");
  // Over D, only the E is outside. Over G, only the D fits.
  const degrees = strikes(bent, get(bent, made.id, "follow")).map((each) => each.degree);
  assert.deepEqual(degrees, [0, 2, 4, 0, 0, 3, 3, 0]);
});

Deno.test("changing the written tune changes every copy of that note", () => {
  const { song, tune, chords } = small();
  const made = follow(song, tune, chords);
  const next = changeNote(made.song, tune, 0, { degree: 2 });
  const degrees = strikes(next, get(next, made.id, "follow")).map((each) => each.degree);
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

Deno.test("anything you make can be heard", () => {
  for (const add of [addPhrase, addChords, addBeat]) {
    const made = add(emptySong(), here);
    const thing = made.song.things.at(-1)!;
    assert.ok(thing.kind === "phrase" || thing.kind === "chords" || thing.kind === "beat");
    assert.equal(get(made.song, soundOf(made.song, thing), "sound").id, thing.sound);
  }
});

Deno.test("removing chords leaves the tune playing on its own", () => {
  const { song, tune, chords, section } = small();
  const made = follow(song, tune, chords);
  const alone = remove(made.song, chords);
  assert.equal(get(alone, section, "section").parts[0]!.plays, tune);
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
  const copy = another(song, tune, here);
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
  const at = heads(made.song, "song", 64 + 20);
  assert.equal(at.get(section), 20);
  assert.equal(at.get(tune), 4);
  assert.equal(at.get(chords), 20);
  assert.deepEqual(heardIn(made.song, chords).map((each) => each.id), [section]);
});

Deno.test("the example survives being saved and opened", () => {
  const song = firstLight();
  assert.deepEqual(read(write(song)), song);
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
  assert.throws(damage((song) => song.things[1].sound = "gone"), /Chords is missing its sound/);
  assert.throws(damage((song) => song.things[0].pieces[0].patch.stages[5].hears = [6]), /hears 1 should be/);
  assert.throws(damage((song) => song.things[1].id = song.things[0].id), /two things share an id/);
});

Deno.test("until there is a section, play sounds everything in the sky", () => {
  let song = emptySong();
  const tune = addPhrase(song, { x: 0, y: 0 });
  song = addNote(tune.song, tune.id, { at: 0, degree: 0, length: 2, force: 0.7 }).song;
  const beat = addBeat(song, { x: 0, y: 0 });
  song = setHit(resize(beat.song, beat.id, 12), beat.id, 0, 0, true);
  const all = plan(song, "song");
  assert.equal(all.steps, 48);
  assert.deepEqual(all.cues.map((cue) => [cue.track, cue.at]), [[0, 0], [1, 0], [1, 12], [0, 16], [1, 24], [
    0,
    32,
  ], [1, 36]]);
  assert.deepEqual([...heads(song, "song", 20)], [[tune.id, 4], [beat.id, 8]]);
});

Deno.test("each new chord leads somewhere from the last", () => {
  const made = addChords(emptySong(), here);
  let song = made.song;
  for (const after of [0, 1, 2]) song = addChord(song, made.id, after);
  assert.deepEqual(get(song, made.id, "chords").chords.map((chord) => chordNumeral(song, chord)), [
    "I",
    "vi",
    "IV",
    "V",
  ]);
});

Deno.test("new things never land on top of each other", () => {
  const chords = addChords(emptySong(), here);
  let song = chords.song;
  for (const [way, role] of [["left", "tune"], ["right", "bass"], ["down", "tune"]] as const) {
    const made = addPhrase(song, beside(song, here, way, 300), role);
    song = follow(made.song, made.id, chords.id).song;
  }
  for (const a of song.things) {
    for (const b of song.things) {
      if (a !== b) assert.ok(Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y) > 80, `${a.name} is on ${b.name}`);
    }
  }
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
