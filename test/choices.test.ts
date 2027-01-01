import assert from "node:assert/strict";
import type { Choice } from "../web/desk/option.ts";
import { type Compass, rings } from "../web/sky/choices.ts";
import { compass } from "../web/sky/compass.ts";
import { fan, MANY, past, type Way } from "../web/sky/fan.ts";
import { Layout } from "../web/sky/layout.ts";
import type { Ring } from "../web/sky/ring.ts";
import { addEffect, characters, wherePlayed } from "../web/song/effects.ts";
import {
  addBeat,
  addChord,
  addChords,
  addPhrase,
  addSection,
  andThen,
  andThenEmpty,
  bringIn,
  emptySong,
  removePart,
} from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { read, write } from "../web/song/file.ts";
import { find, get, type Id, isMaterial, limits, playedBy, sections, type Song } from "../web/song/model.ts";
import { TestDesk } from "./desk.ts";

const ways: readonly Way[] = ["up", "right", "down", "left"];
const apart = (a: Ring, b: Ring) => Math.hypot(a.x - b.x, a.y - b.y);

Deno.test("a key with nothing to choose from says so", () => {
  assert.throws(() => rings([]), /nothing to choose from/);
});

/** What the four keys offer when you're at a ring, or at something inside it. */
function at(song: Song, near: Id, item: number | null = null): Compass {
  return compass(new TestDesk(song, { near, item }));
}

function choicesOn(points: Compass, way: Way): readonly Choice[] {
  const option = points[way];
  assert.ok(option && "choices" in option, `nothing to choose between ${way}`);
  return option.choices();
}

/** Every set of choices you could open anywhere in a song, or at some of what's in it. */
function* everyChoice(song: Song, among = song.things): Generator<readonly [string, readonly Choice[]]> {
  for (const thing of among) {
    const items = thing.kind === "chords"
      ? thing.chords.length
      : thing.kind === "section"
      ? thing.parts.length
      : 0;
    for (const item of [null, ...Array(items).keys()]) {
      const points = at(song, thing.id, item);
      for (const way of ways) {
        const option = points[way];
        if (option && "choices" in option) yield [`${thing.name}: ${option.label}`, option.choices()];
      }
    }
  }
}

const windows = [[1440, 900], [1124, 979], [900, 560], [375, 812]] as const;

Deno.test("a key that has nothing to choose from isn't there", () => {
  const tune = addPhrase(emptySong()), made = addSection(tune.song);
  const song = bringIn(made.song, made.id, tune.id), where = wherePlayed(song, tune.id);
  for (const like of [characters.drive[0]!, characters.compressor[0]!]) {
    const one = addEffect(song, where, like);
    assert.equal(at(one.song, one.id).right, undefined);
    const beat = addBeat(one.song), two = bringIn(beat.song, made.id, beat.id);
    assert.ok(choicesOn(at(two, one.id), "right").length > 0);
  }
});

Deno.test("choices stay in the window and clear of each other, wherever the ring is", () => {
  for (const [width, height] of windows) {
    const stage = { width, height, top: 64, bottom: 112, under: 112, side: 0, lined: false };
    const middle = { x: width / 2, y: (64 + height - 112) / 2 };
    const around = [
      { ...middle, r: Math.min(width, height) * 0.27 },
      { ...middle, r: width * 2 },
      { x: 0, y: height, r: 140 },
    ];
    for (const ring of around) {
      for (const way of ways) {
        for (const count of [1, 2, 3, 5, 7, 13, 24]) {
          const seats = fan(way, count, ring, stage), what = `${count} ${way} in ${width}×${height}`;
          assert.equal(seats.length, count);
          seats.forEach((seat, i) => {
            assert.ok(seat.r >= 12, `${what}: too small to press`);
            assert.ok(seat.x - seat.r >= 0 && seat.x + seat.r <= width, `${what}: off the side`);
            assert.ok(
              seat.y - seat.r >= 64 && seat.y + seat.r <= height - 112,
              `${what}: off the top or bottom`,
            );
            for (const other of seats.slice(i + 1)) {
              assert.ok(apart(seat, other) >= seat.r + other.r, `${what}: two of them touch`);
            }
          });
        }
      }
    }
  }
});

Deno.test("choices read left to right or top to bottom, whichever side they open on", () => {
  const stage = { width: 1124, height: 979, top: 64, bottom: 112, under: 112, side: 0, lined: false },
    ring = { x: 562, y: 465, r: 253 };
  for (const way of ways) {
    const along = fan(way, 5, ring, stage).map((seat) => way === "up" || way === "down" ? seat.x : seat.y);
    assert.deepEqual(along, along.toSorted((a, b) => a - b), way);
  }
});

Deno.test("opening choices moves nothing else, and you can press each one while it's still coming out", () => {
  const layout = new Layout({ matches: false }),
    song = firstLight(),
    { id } = song.things.find((each) => each.kind === "chords")!;
  layout.resize({ width: 1124, height: 979, top: 64, bottom: 112, under: 112, side: 0, lined: false });
  const settle = () => {
    for (let i = 0; i < 2000 && !layout.advance(song, null, 1 / 120); i++);
  };
  layout.go(id);
  settle();
  const before = song.things.map((each) => ({ ...layout.ring(each.id)! }));
  layout.open("right", 7);
  layout.advance(song, null, 1 / 120);
  const seats = fan("right", 7, layout.ring(id)!, {
    width: 1124,
    height: 979,
    top: 64,
    bottom: 112,
    under: 112,
    side: 0,
    lined: false,
  });
  assert.deepEqual(seats.map((seat) => layout.choiceAt(seat)), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(layout.choiceAt(layout.ring(id)!), null);
  settle();
  layout.choices.forEach((choice, i) => assert.ok(apart(choice, seats[i]!) < 1));
  song.things.forEach((each, i) =>
    assert.ok(apart(layout.ring(each.id)!, before[i]!) < 1, `${each.name} moved`)
  );
  layout.fold();
  assert.equal(layout.choices.length, 0);
  assert.equal(layout.choiceAt(seats[3]!), null);
});

Deno.test("every choice is a whole song you could keep, and points at a ring that's in it", async () => {
  const fivefold = read(await Deno.readTextFile(new URL("./fivefold.aster.json", import.meta.url)));
  const tune = fivefold.things.find((each) => each.name === "Five-step Cell")!.id;
  const driven = addEffect(fivefold, wherePlayed(fivefold, tune)).song;
  const withDrive = ["Drive more", "Split it off"];
  for (const [song, also] of [[firstLight(), []], [driven, withDrive]] as const) {
    const asked = new Set<string>();
    for (const [what, choices] of everyChoice(song)) {
      asked.add(what.split(": ")[1]!);
      assert.ok(choices.length, what);
      const different = new Set(choices.map((each) => write(each.song))).size;
      assert.equal(different, choices.length, `${what}: two are the same`);
      for (const choice of choices) {
        assert.deepEqual(read(write(choice.song)), choice.song, `${what}: ${choice.label}`);
        assert.notDeepEqual(choice.song, song, `${what}: ${choice.label} changes nothing`);
        const shown = find(choice.song, choice.shows);
        assert.ok(shown, `${what}: ${choice.label} shows nothing`);
        if (choice.item !== undefined) assert.ok(shown.kind === "chords" && shown.chords[choice.item]);
        if (choice.goes) assert.ok(find(choice.song, choice.goes), `${what}: ${choice.label} goes nowhere`);
      }
    }
    for (
      const label of [
        "Another chord",
        "Another sound",
        "Add to it",
        "Another wave",
        "Another kind",
        "Move something",
        "Use it in",
        "Put it through",
        "Change its sound",
        ...also,
      ]
    ) {
      assert.ok(asked.has(label), label);
    }
  }
});

Deno.test("the keys start on the chord you'd have been given without choosing", () => {
  const { song, id } = addChords(emptySong()), last = get(song, id, "chords").chords.length - 1;
  for (const [way, item, after] of [["left", null, last], ["right", 0, 0]] as const) {
    const likely = choicesOn(at(song, id, item), way).filter((each) => each.likely);
    assert.equal(likely.length, 1);
    assert.deepEqual(likely[0]!.song, addChord(song, id, after));
    assert.equal(likely[0]!.item, after + 1);
  }
});

Deno.test("a section that has no room isn't offered, and says why when it's all there is", () => {
  let made = addSection(emptySong());
  const full = made.id;
  let song = made.song;
  for (let i = 0; i < limits.parts; i++) {
    const beat = addBeat(song);
    song = bringIn(beat.song, full, beat.id);
  }
  made = addSection(song);
  const open = made.id;
  const tune = addPhrase(made.song);
  const into = choicesOn(at(tune.song, tune.id), "down");
  assert.deepEqual(into.map((each) => each.goes === open || !find(tune.song, each.goes!)), [true, true]);
  assert.throws(() => choicesOn(at(addPhrase(tune.song).song, full), "left"), /part/);
});

Deno.test("bringing in all of them leaves only new things to add", () => {
  let song = addSection(emptySong()).song;
  const { id } = song.things[0]!;
  for (const add of [addPhrase, addBeat, addChords]) song = add(song).song;
  const all = choicesOn(at(song, id), "left").find(({ label }) => label === "All of them")!;
  const inside = get(all.song, id, "section").parts.flatMap(playedBy);
  assert.deepEqual(new Set(inside), new Set(song.things.filter(isMaterial).map((each) => each.id)));
  for (const { goes } of choicesOn(at(all.song, id), "left")) assert(goes && !find(all.song, goes));
});

Deno.test("a new part goes in the section, and takes you to it", () => {
  const { song, id } = addSection(emptySong());
  const kinds = choicesOn(at(song, id), "left").map((each) => {
    assert.deepEqual(get(each.song, id, "section").parts.flatMap(playedBy), [each.goes]);
    return find(each.song, each.goes!)!.kind;
  });
  assert.deepEqual(kinds, ["phrase", "phrase", "chords", "beat"]);
});

Deno.test("a new melody or bass follows the chords its section is built on", () => {
  const made = addSection(emptySong()), other = addChords(made.song), chords = addChords(other.song);
  const song = bringIn(chords.song, made.id, chords.id);
  const follows = (song: Song) =>
    choicesOn(at(song, made.id), "left").flatMap((each) => {
      const thing = find(each.song, each.goes);
      return thing?.kind === "follow" ? [[each.song, thing.chords] as const] : [];
    });
  const tunes = follows(song);
  assert.deepEqual(tunes.map(([, on]) => on), [chords.id, chords.id]);
  // It's still built on them when only something that follows them plays.
  const [sung] = tunes[0]!, { parts } = get(sung, made.id, "section");
  const alone = removePart(sung, made.id, parts.find((part) => playedBy(part).includes(chords.id))!.id);
  assert.deepEqual(follows(alone).map(([, on]) => on), [chords.id, chords.id]);
});

Deno.test("what comes after a section the song never goes to comes last", () => {
  const song = firstLight(), { id } = sections(song)[0]!;
  const gone = { ...song, visits: song.visits.filter(({ section }) => section !== id) };
  for (const made of [andThen(gone, id), andThenEmpty(gone, id)]) {
    assert.deepEqual(made.song.visits.slice(0, -1), gone.visits);
    assert.equal(made.song.visits.at(-1)!.section, made.id);
  }
});

Deno.test("a part can have a copy of its own, and the original stays as it was everywhere else", () => {
  const beat = addBeat(emptySong()), first = addSection(beat.song);
  const { song, id } = andThen(bringIn(first.song, first.id, beat.id), first.id);
  const own = choicesOn(at(song, id, 0), "up")[0]!;
  assert.deepEqual(get(own.song, id, "section").parts.flatMap(playedBy), [own.goes]);
  assert.deepEqual(get(own.song, first.id, "section"), get(song, first.id, "section"));
  const { hits, sound } = get(own.song, own.goes!, "beat"), { sound: same } = get(song, beat.id, "beat");
  assert.deepEqual([hits, sound], [[], same]);
});

Deno.test("the song can move on to the same parts or to an empty section, right after this one", () => {
  const beat = addBeat(emptySong()), first = addSection(beat.song), last = addSection(first.song);
  const song = bringIn(last.song, first.id, beat.id);
  const [same, empty] = choicesOn(at(song, first.id), "right");
  assert.deepEqual(empty!.song, andThenEmpty(song, first.id).song);
  for (const [choice, plays] of [[same!, [beat.id]], [empty!, []]] as const) {
    assert.deepEqual(choice.song.visits.map(({ section }) => section), [first.id, choice.goes, last.id]);
    assert.deepEqual(get(choice.song, choice.goes!, "section").parts.flatMap(playedBy), plays);
  }
});

/** Forty sections in a row, each playing a beat of its own. */
function long(): { song: Song; sections: readonly Id[]; beats: readonly Id[] } {
  let song = emptySong();
  const all: { section: Id; beat: Id }[] = [];
  for (let i = 0; i < 40; i++) {
    const beat = addBeat(song), section = addSection(beat.song);
    song = bringIn(section.song, section.id, beat.id);
    all.push({ section: section.id, beat: beat.id });
  }
  return { song, sections: all.map(({ section }) => section), beats: all.map(({ beat }) => beat) };
}

Deno.test("a section in a long song offers everything, starting with what's played nearest to it", () => {
  const { song, sections, beats } = long(), made = addPhrase(song);
  const all = choicesOn(at(made.song, sections[20]!), "left");
  assert.equal(all.length, beats.length - 1 + 1 + 4);
  assert.deepEqual(all.filter(({ likely }) => likely), [all[0]]);
  // What isn't played anywhere yet comes first, and the new ones are next to it because a wheel goes round.
  const [unplayed, ...there] = all.filter(({ goes }) => !goes).map(({ shows }) => shows);
  assert.equal(unplayed, made.id);
  assert.ok(all.slice(-4).every(({ goes }) => goes && !find(made.song, goes)));
  const far = there.map((id) => Math.abs(beats.indexOf(id) - 20));
  assert.deepEqual(far, far.toSorted((a, b) => a - b));
});

Deno.test("what fits is offered in the order you made it, however near it plays", () => {
  let { song, id } = addSection(emptySong());
  const beats: Id[] = [];
  for (let i = 0; i < 6; i++) {
    const beat = addBeat(song), section = addSection(beat.song);
    beats.push(beat.id);
    song = i % 2 ? bringIn(section.song, section.id, beat.id) : beat.song;
  }
  const offered = choicesOn(at(song, id), "left").slice(0, beats.length).map(({ shows }) => shows);
  assert.deepEqual(offered, beats);
});

Deno.test("a wheel shows a few choices at a time, biggest in the middle, and they stay clear of each other", () => {
  for (const [width, height] of windows) {
    const stage = { width, height, top: 64, bottom: 112, under: 112, side: 0, lined: false };
    const middle = { x: width / 2, y: (64 + height - 112) / 2 };
    for (const ring of [{ ...middle, r: Math.min(width, height) * 0.27 }, { x: 0, y: height, r: 140 }]) {
      for (const way of ways) {
        for (const turned of [0, 0.5, 7.3, 199.9]) {
          const seats = fan(way, 200, ring, stage, turned),
            what = `${way} at ${turned} in ${width}×${height}`;
          const seen = seats.filter(({ light }) => light > 0);
          assert.ok(seen.length > 8 && seen.length <= MANY, `${what}: ${seen.length}`);
          const largest = seats.reduce((a, b) => b.r > a.r ? b : a);
          assert.ok(Math.abs(past(seats.indexOf(largest), turned, 200)) <= 0.5, `${what}: not in the middle`);
          seen.forEach((seat, i) => {
            assert.ok(seat.x - seat.r >= 0 && seat.x + seat.r <= width, `${what}: off the side`);
            assert.ok(
              seat.y - seat.r >= 64 && seat.y + seat.r <= height - 112,
              `${what}: off the top or bottom`,
            );
            for (const other of seen.slice(i + 1)) {
              assert.ok(apart(seat, other) >= seat.r + other.r, `${what}: two of them touch`);
            }
          });
        }
      }
    }
  }
});

Deno.test("a wheel goes round, and comes to rest on one choice", () => {
  const layout = new Layout({ matches: false }), { song, id } = addBeat(emptySong());
  layout.resize({ width: 1124, height: 979, top: 64, bottom: 112, under: 112, side: 0, lined: false });
  const settle = () => {
    for (let i = 0; i < 400; i++) layout.advance(song, null, 1 / 60);
  };
  layout.go(id);
  settle();
  layout.open("left", 60);
  assert.ok(layout.turns);
  layout.turn(-1.2);
  assert.equal(layout.facing, 59);
  layout.face(layout.facing);
  settle();
  const middle = layout.choices[59]!;
  assert.equal(middle.light, 1);
  assert.equal(layout.choiceAt(middle), 59);
  // Straight on past the end is nearer than all the way back.
  layout.face(2);
  layout.advance(song, null, 1 / 60);
  assert.ok(layout.choices[30]!.light === 0);
  settle();
  assert.equal(layout.facing, 2);
  layout.open("left", 24);
  assert.ok(!layout.turns);
});
