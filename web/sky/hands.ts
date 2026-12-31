// Pointer gestures. Each one tries its change as you move, keeps it when you
// let go and puts everything back if it's interrupted.
import type { Desk } from "../desk.ts";
import {
  addNote,
  changeChord,
  changeNote,
  changeStage,
  move,
  moveChange,
  moveVisit,
  removeNote,
  resize,
  setHit,
} from "../song/edit.ts";
import {
  type Chords,
  find,
  type Follow,
  get,
  type Id,
  type Phrase,
  type Section,
  type Song,
  type Sound,
  STEPS_PER_BAR,
} from "../song/model.ts";
import { chordTones, pitch } from "../song/pitch.ts";
import { chordAt, chordSteps, cycle, spots, type Strike, strikes } from "../song/play.ts";
import { handles } from "../song/sounds.ts";
import { sample } from "./compass.ts";
import { join } from "./join.ts";
import { SCORE } from "./seats.ts";
import {
  apart,
  bandAt,
  BAR_TURN,
  between,
  brightAt,
  brightOut,
  degreeAt,
  HUB,
  lifeOf,
  loudAt,
  loudOut,
  on,
  outOf,
  pieceAt,
  type Point,
  type Ring,
  secondsFor,
  spanOf,
  STEP_TURN,
  where,
} from "./ring.ts";

interface Grip {
  readonly middle: Point;
  readonly apart: number;
  readonly angle: number;
  twist: number;
}

interface Gesture {
  move(at: Point): void;
  end(at: Point): void;
  /** Tidy up what's on screen. The song has already gone back. */
  cancel?(): void;
}

/** Far enough that you meant to drag. */
const SLOP = 5;
const REMOVE_INSIDE = HUB - 0.04, REMOVE_OUTSIDE = 1.16;

/** Turns travelled since the start, counting past the top. */
function winding(ring: Ring, from: Point): (at: Point) => number {
  let last = where(ring, from).turn, total = 0;
  return (at) => {
    const { turn } = where(ring, at);
    let step = turn - last;
    if (step > 0.5) step -= 1;
    if (step < -0.5) step += 1;
    last = turn;
    return total += step;
  };
}

export class Hands {
  readonly #desk: Desk;
  readonly #canvas: HTMLCanvasElement;
  #gesture: Gesture | null = null;
  #pointer = -1;
  /** Fingers on the glass. Two of them move the view and leave the song alone. */
  readonly #fingers = new Map<number, Point>();
  #grip: Grip | null = null;
  /** The length you last drew. The next note starts with it. */
  #length = 2;
  /** What the wheel is doing until it rests, so one scroll never changes its mind. */
  #scroll: "view" | "loudness" | "there" | null = null;
  /** What you're pinching towards, and how far you've pinched. It lasts until the pointer moves or the fingers lift. */
  #aim: { readonly onto: Id | null; by: number } | null = null;
  #settling: ReturnType<typeof setTimeout> | undefined;

  constructor(canvas: HTMLCanvasElement, desk: Desk) {
    this.#desk = desk;
    this.#canvas = canvas;
    canvas.addEventListener("pointerdown", (event) => this.#down(event));
    canvas.addEventListener("pointermove", (event) => {
      if (!this.#grip) this.#aim = null;
      if (this.#fingers.has(event.pointerId)) this.#fingers.set(event.pointerId, this.#at(event));
      if (this.#grip) return this.#regrip();
      if (event.pointerId === this.#pointer) this.#gesture?.move(this.#at(event));
      else if (!this.#gesture) this.#hover(this.#at(event));
      desk.refresh();
    });
    canvas.addEventListener("pointerup", (event) => {
      this.#lift(event);
      if (event.pointerId !== this.#pointer) return;
      const gesture = this.#gesture;
      this.#gesture = null;
      this.#pointer = -1;
      gesture?.end(this.#at(event));
      this.#release();
      this.#hover(this.#at(event));
    });
    canvas.addEventListener("pointercancel", (event) => {
      this.#lift(event);
      this.cancel();
    });
    canvas.addEventListener("pointerleave", () => {
      if (!this.#gesture) this.#desk.look.hover = null;
      desk.refresh();
    });
    canvas.addEventListener("dblclick", (event) => this.#double(this.#at(event)));
    canvas.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      this.#erase(this.#at(event));
    });
    canvas.addEventListener("wheel", (event) => this.#wheel(event), { passive: false });
  }

  get busy(): boolean {
    return this.#gesture !== null;
  }

  cancel(): void {
    const gesture = this.#gesture;
    if (!gesture) return;
    this.#gesture = null;
    this.#pointer = -1;
    this.#desk.book.drop();
    gesture.cancel?.();
    this.#release();
  }

  #release() {
    const { look } = this.#desk;
    look.note =
      look.span =
      look.carried =
      look.join =
        null;
    this.#desk.refresh();
  }

  #at(event: MouseEvent): Point {
    const box = this.#canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  // ---- Finding things ---------------------------------------------------

  #under(at: Point): Id | null {
    const { layout, look, book } = this.#desk;
    const near = look.near && layout.ring(look.near);
    if (near && apart(near, at) <= near.r * 1.07) return look.near;
    const score = layout.ring(SCORE);
    if (score && apart(score, at) <= score.r + 8) return SCORE;
    let best: Id | null = null, nearest = Infinity;
    for (const thing of book.song.things) {
      const ring = layout.ring(thing.id);
      if (!ring || thing.id === look.carried?.id) continue;
      const far = apart(ring, at) - Math.max(ring.r, 16), faint = this.#faint(thing.id);
      if (far >= (faint ? 0 : 7)) continue;
      // Something faint is only there to press where nothing else is.
      const rank = far + (faint ? 1e6 : 0);
      if (rank < nearest) [best, nearest] = [thing.id, rank];
    }
    return best;
  }
  #faint(id: Id): boolean {
    return (this.#desk.layout.ring(id)?.light ?? 0) < 0.4;
  }

  #hover(at: Point) {
    const { look, book, layout } = this.#desk;
    const found = this.#under(at);
    look.hover = found === look.near ? null : found;
    let cursor = found ? "pointer" : "default";
    if (found && layout.within(found) && found !== SCORE) {
      const thing = find(book.song, found)!, ring = layout.ring(found)!;
      const spot = where(ring, at);
      cursor = "default";
      if (this.#onHandle(ring, at) && thing.kind !== "follow" && thing.kind !== "sound") cursor = "ew-resize";
      else if (spot.out > HUB && spot.out < 1) {
        if (thing.kind === "phrase" || thing.kind === "follow") {
          const note = this.#noteAt(ring, thing, at);
          cursor = note ? (note.end ? "ew-resize" : "grab") : "crosshair";
        } else if (thing.kind === "section") {
          const part = bandAt(thing.parts.length, spot.out);
          look.hover = part === undefined ? null : thing.parts[part]!.plays;
          if (part !== undefined) cursor = "pointer";
        } else if (thing.kind === "chords") cursor = "ns-resize";
        else cursor = "pointer";
      }
    }
    this.#canvas.style.cursor = cursor;
  }

  #onHandle(ring: Ring, at: Point): boolean {
    return apart(on(ring, 0, 1), at) < 16;
  }

  #noteAt(ring: Ring, thing: Phrase | Follow, at: Point): { strike: Strike; end: boolean } | null {
    const { song } = this.#desk.book;
    const steps = cycle(song, thing), span = spanOf(song, thing);
    const spot = where(ring, at);
    let best: { strike: Strike; end: boolean } | null = null, nearest = 15;
    for (const strike of strikes(song, thing)) {
      const out = outOf(span, strike.degree);
      const head = apart(on(ring, strike.at / steps, out), at);
      if (head < nearest) [best, nearest] = [{ strike, end: false }, head];
      const tail = apart(on(ring, (strike.at + strike.length) / steps, out), at) + 3;
      if (tail < Math.min(12, nearest)) [best, nearest] = [{ strike, end: true }, tail];
      const along = ((spot.turn - strike.at / steps + 1) % 1) * steps;
      const off = Math.abs(spot.out - out) * ring.r + 6;
      if (along < strike.length && off < nearest) [best, nearest] = [{ strike, end: false }, off];
    }
    return best;
  }

  // ---- Two fingers ------------------------------------------------------

  #gripped(): Grip {
    const [a, b] = [...this.#fingers.values()] as [Point, Point];
    return {
      middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      apart: Math.max(20, apart(a, b)),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      twist: this.#grip?.twist ?? 0,
    };
  }

  /** Drag to look around, pinch to come closer and twist to spread things apart. */
  #regrip() {
    const before = this.#grip!, { layout } = this.#desk;
    if (this.#fingers.size !== 2) return;
    const now = this.#gripped();
    const turned = Math.atan2(Math.sin(now.angle - before.angle), Math.cos(now.angle - before.angle));
    now.twist += turned;
    layout.pan({ x: now.middle.x - before.middle.x, y: now.middle.y - before.middle.y });
    // Hands always turn a little while they pinch, so wait for a turn that's meant.
    if (Math.abs(now.twist) > 0.2) layout.spread(Math.exp(turned * 1.4), now.middle);
    this.#grip = this.#closer(now.apart / before.apart, now.middle) ? null : now;
    this.#desk.refresh();
  }

  /** Come closer. Something beside the ring you're at isn't in its own place, so go there instead. */
  #closer(by: number, at: Point): boolean {
    const { layout } = this.#desk;
    // The ring you started on comes to the middle, so it slides out from under a hand that stays still.
    const aim = this.#aim ??= { onto: this.#under(at), by: 1 };
    if (aim.onto === null || !layout.away(aim.onto) || by <= 1 && aim.by <= 1) {
      layout.zoom(by, at, aim.onto);
      return false;
    }
    aim.by *= by;
    if (aim.by < 1.15) return false;
    this.#aim = null;
    this.#desk.go(aim.onto);
    return true;
  }

  #lift(event: PointerEvent) {
    this.#fingers.delete(event.pointerId);
    if (!this.#fingers.size) this.#grip = null;
  }

  // ---- Starting a gesture -----------------------------------------------

  #down(event: PointerEvent) {
    if (event.pointerType === "touch") {
      this.#fingers.set(event.pointerId, this.#at(event));
      if (this.#fingers.size === 2) {
        this.cancel();
        this.#grip = this.#gripped();
        this.#aim = null;
      }
      if (this.#fingers.size > 1) return;
    }
    if (event.button !== 0 || this.#gesture) return;
    const at = this.#at(event);
    const { look, layout } = this.#desk;
    this.#pointer = event.pointerId;
    this.#canvas.setPointerCapture(event.pointerId);
    const found = this.#under(at);
    this.#gesture = found === null
      ? this.#sky(at)
      : found === look.near
      ? this.#inside(layout.ring(found)!, found, at)
      : this.#carry(found, at);
    this.#desk.refresh();
  }

  #sky(from: Point): Gesture {
    const { layout, look } = this.#desk;
    let last = from, dragged = false;
    return {
      move: (at) => {
        dragged ||= apart(from, at) > SLOP;
        if (dragged) layout.pan({ x: at.x - last.x, y: at.y - last.y });
        last = at;
      },
      end: (at) => {
        if (dragged) return;
        if (look.near !== null) this.#desk.go(null);
        else {
          look.spot = look.spot && this.#desk.book.song.things.length ? null : layout.toSky(at);
          this.#desk.refresh();
        }
      },
    };
  }

  #carry(id: Id, from: Point): Gesture {
    const { layout, look, book } = this.#desk;
    const ring = layout.ring(id)!;
    const grip = { x: ring.x - from.x, y: ring.y - from.y };
    let dragged = false;
    let plan: ReturnType<typeof join> = null;
    return {
      move: (at) => {
        dragged ||= apart(from, at) > SLOP;
        if (!dragged || id === SCORE) return;
        look.carried = { id, at: { x: at.x + grip.x, y: at.y + grip.y } };
        const onto = this.#under(at);
        plan = onto && !this.#faint(onto) ? join(book.song, id, onto) : null;
        look.join = plan && onto ? { onto, verb: plan.verb } : null;
      },
      end: (at) => {
        if (!dragged || id === SCORE) this.#desk.go(id);
        else if (plan) {
          const { run } = plan;
          let to: Id = id;
          this.#desk.keep((song) => {
            const made = run(song);
            to = made.to;
            return made.song;
          });
          this.#desk.go(to);
        } else if (!layout.away(id)) {
          this.#desk.keep((song) => move(song, id, layout.toSky({ x: at.x + grip.x, y: at.y + grip.y })));
        }
      },
    };
  }

  #inside(ring: Ring, id: Id, at: Point): Gesture | null {
    if (!this.#desk.layout.within(id)) return { move: () => {}, end: () => this.#desk.go(id) };
    if (id === SCORE) return this.#score(ring, at);
    const { song } = this.#desk.book;
    const thing = find(song, id)!;
    if (thing.kind !== "follow" && thing.kind !== "sound" && this.#onHandle(ring, at)) {
      return this.#resize(ring, id, at);
    }
    const { out } = where(ring, at);
    if (out < HUB) {
      return {
        move: () => {},
        end: () => {
          if (this.#desk.look.item !== null) this.#desk.look.item = null;
          else if (thing.kind === "sound") sample(this.#desk, thing);
          this.#desk.refresh();
        },
      };
    }
    switch (thing.kind) {
      case "phrase":
      case "follow":
        return this.#tune(ring, thing, at);
      case "chords":
        return this.#chords(ring, thing, at);
      case "beat":
        return this.#beat(ring, id, at);
      case "section":
        return this.#section(thing, out);
      case "sound":
        return this.#sound(ring, thing, at);
    }
  }

  // ---- Inside each ring -------------------------------------------------

  #resize(ring: Ring, id: Id, from: Point): Gesture {
    const { book } = this.#desk;
    const kept = book.song, thing = find(kept, id)!;
    const bars = thing.kind === "section";
    const start = bars ? thing.bars : cycle(kept, thing);
    const turned = winding(ring, from);
    return {
      move: (at) =>
        book.attempt(resize(kept, id, start + Math.round(turned(at) / (bars ? BAR_TURN : STEP_TURN)))),
      end: () => book.keep(),
    };
  }

  #hearNote(id: Id, degree: number, force: number) {
    const { song } = this.#desk.book;
    const thing = find(song, id)!;
    const phrase = thing.kind === "follow" ? get(song, thing.phrase, "phrase") : thing as Phrase;
    this.#desk.hear(id, [pitch(song, degree, phrase.octave)], force);
  }

  #tune(ring: Ring, thing: Phrase | Follow, from: Point): Gesture {
    const { book, look } = this.#desk;
    const span = spanOf(book.song, thing);
    look.span = { id: thing.id, span };
    const found = this.#noteAt(ring, thing, from);
    if (found?.end) return this.#stretch(ring, thing, found.strike, from);
    if (found) return this.#moveNote(ring, thing, found.strike, from, book.song);
    return this.#drawNote(ring, thing, from);
  }

  /** The phrase a tune's notes are written in, even when you're holding it through chords. */
  #written(thing: Phrase | Follow): Id {
    return thing.kind === "follow" ? thing.phrase : thing.id;
  }

  #drawNote(ring: Ring, thing: Phrase | Follow, from: Point): Gesture {
    const { book, look } = this.#desk;
    const kept = book.song;
    const steps = cycle(kept, thing), span = look.span!.span;
    const phrase = get(kept, this.#written(thing), "phrase");
    const spot = where(ring, from);
    const at = Math.round(spot.turn * steps) % steps;
    const heard = degreeAt(span, spot.out);
    // Write the degree that will sound where you pressed.
    let shift = 0;
    if (thing.kind === "follow" && thing.how === "move") {
      const chords = get(kept, thing.chords, "chords");
      shift = chords.chords[chordAt(chords, at % chordSteps(chords)).index]!.root;
    }
    const note = { at: at % phrase.steps, degree: heard - shift, length: this.#length, force: 0.7 };
    let made: ReturnType<typeof addNote>;
    try {
      made = addNote(kept, phrase.id, note);
    } catch (error) {
      this.#desk.say(error instanceof Error ? error.message : String(error));
      return { move: () => {}, end: () => {} };
    }
    book.attempt(made.song);
    look.note = { index: made.index, leaving: false };
    this.#hearNote(thing.id, heard, note.force);
    const turned = winding(ring, from);
    let way: "along" | "across" | null = null;
    let across: Gesture | null = null;
    return {
      move: (to) => {
        const travelled = turned(to);
        if (!way) {
          const aside = Math.abs(where(ring, to).out - spot.out) * ring.r;
          const round = Math.abs(travelled) * 2 * Math.PI * spot.out * ring.r;
          if (Math.max(aside, round) < 8) return;
          way = round > aside && travelled > 0 ? "along" : "across";
        }
        if (way === "along") {
          this.#length = Math.max(1, Math.round(travelled * steps));
          book.attempt(changeNote(made.song, phrase.id, made.index, { length: this.#length }));
          return;
        }
        const strike = strikes(made.song, find(made.song, thing.id) as Phrase | Follow).find((each) =>
          each.note === made.index && each.at === at
        );
        if (strike) (across ??= this.#moveNote(ring, thing, strike, from, made.song)).move(to);
      },
      end: (to) => across ? across.end(to) : book.keep(),
    };
  }

  #moveNote(ring: Ring, thing: Phrase | Follow, strike: Strike, from: Point, kept: Song): Gesture {
    const { book, look } = this.#desk;
    const id = this.#written(thing), phrase = get(kept, id, "phrase"), note = phrase.notes[strike.note]!;
    const steps = cycle(kept, thing), span = look.span!.span;
    const grip = where(ring, from).out - outOf(span, strike.degree);
    const turned = winding(ring, from);
    let heard = strike.degree, leaving = false;
    look.note = { index: strike.note, leaving };
    if (kept === book.kept) this.#hearNote(thing.id, heard, note.force);
    return {
      move: (at) => {
        const { out } = where(ring, at);
        leaving = out < REMOVE_INSIDE || out > REMOVE_OUTSIDE;
        look.note = { index: strike.note, leaving };
        const later = Math.round(turned(at) * steps);
        const degree = degreeAt(span, out - grip);
        const next = changeNote(kept, id, strike.note, {
          at: ((note.at + later) % phrase.steps + phrase.steps) % phrase.steps,
          degree: note.degree + degree - strike.degree,
        });
        book.attempt(next);
        if (degree !== heard && !leaving) this.#hearNote(thing.id, heard = degree, note.force);
      },
      end: () => book.keep(leaving ? removeNote(kept, id, strike.note) : book.song),
    };
  }

  #stretch(ring: Ring, thing: Phrase | Follow, strike: Strike, from: Point): Gesture {
    const { book, look } = this.#desk;
    const kept = book.song, steps = cycle(kept, thing);
    const turned = winding(ring, from);
    look.note = { index: strike.note, leaving: false };
    return {
      move: (at) => {
        const length = Math.max(1, Math.round(strike.length + turned(at) * steps));
        this.#length = length;
        book.attempt(changeNote(kept, this.#written(thing), strike.note, { length }));
      },
      end: () => book.keep(),
    };
  }

  #chords(ring: Ring, thing: Chords, from: Point): Gesture {
    const { book, look } = this.#desk;
    const kept = book.song, steps = chordSteps(thing);
    let edge = 0;
    for (let i = 0; i < thing.chords.length - 1; i++) {
      edge += thing.chords[i]!.steps;
      if (apart(on(ring, edge / steps, 1), from) > 14) continue;
      const turned = winding(ring, from);
      return {
        move: (at) => book.attempt(moveChange(kept, thing.id, i, turned(at) * steps)),
        end: () => book.keep(),
      };
    }
    const spot = where(ring, from);
    const { index } = chordAt(thing, spot.turn * steps);
    const chord = thing.chords[index]!;
    let root = chord.root;
    const already = look.item === index;
    let moved = false;
    look.item = index;
    const hear = () =>
      this.#desk.hear(
        thing.id,
        chordTones({ ...chord, root }).map((tone) => pitch(kept, tone, thing.octave)),
        0.7,
      );
    hear();
    return {
      move: (at) => {
        const next = between(chord.root + Math.round((where(ring, at).out - spot.out) * ring.r / 17), -3, 3);
        if (next === root) return;
        moved = true;
        root = next;
        book.attempt(changeChord(kept, thing.id, index, { root }));
        hear();
      },
      end: () => {
        if (already && !moved) look.item = null;
        book.keep();
      },
      cancel: () => look.item = null,
    };
  }

  #beat(ring: Ring, id: Id, from: Point): Gesture {
    const { book } = this.#desk;
    const thing = get(book.song, id, "beat");
    const count = get(book.song, thing.sound, "sound").pieces.length;
    const cell = (at: Point) => {
      const { turn, out } = where(ring, at);
      return { step: Math.round(turn * thing.steps) % thing.steps, piece: pieceAt(count, out) };
    };
    const first = cell(from);
    const adding = !thing.hits.some((hit) => hit.piece === first.piece && hit.at === first.step);
    const paint = (step: number) => {
      book.attempt(setHit(book.song, id, first.piece, step, adding));
      if (adding) this.#desk.hear(id, [60], 0.8, first.piece);
    };
    let last = first.step;
    paint(last);
    return {
      // Stay on the drum you started with, however your hand drifts.
      move: (at) => {
        const { step } = cell(at);
        if (step !== last) paint(last = step);
      },
      end: () => book.keep(),
    };
  }

  #section(thing: Section, out: number): Gesture {
    const { look } = this.#desk;
    return {
      move: () => {},
      end: () => {
        const part = bandAt(thing.parts.length, out);
        look.item = part === undefined || part === look.item ? null : part;
        this.#desk.refresh();
      },
    };
  }

  #score(ring: Ring, from: Point): Gesture | null {
    const { book, look, player } = this.#desk;
    const kept = book.song, all = spots(kept);
    const total = all.reduce((sum, spot) => sum + spot.section.bars, 0);
    const spot = where(ring, from);
    if (spot.out < HUB) return { move: () => {}, end: () => {} };
    const find = (turn: number) =>
      all.findLast((each) => each.start / STEPS_PER_BAR / total <= turn)?.index ?? 0;
    const start = find(spot.turn);
    let now = start, dragged = false;
    look.item = start;
    return {
      move: (at) => {
        dragged ||= apart(from, at) > SLOP * 2;
        const to = find(where(ring, at).turn);
        if (!dragged || to === now) return;
        now = to;
        look.item = to;
        book.attempt(moveVisit(kept, start, to));
      },
      end: () => {
        if (!dragged) {
          if (player.what === "song" || !player.playing) {
            player.aim("song");
            player.seek(all[start]!.start);
          }
        }
        book.keep();
      },
      cancel: () => look.item = start,
    };
  }

  #sound(ring: Ring, thing: Sound, from: Point): Gesture {
    const { book, look } = this.#desk;
    const kept = book.song, { piece } = look;
    const patch = thing.pieces[piece]!.patch, at = handles(patch);
    const envelope = patch.stages[at.envelope], filter = patch.stages[at.filter];
    const none: Gesture = { move: () => {}, end: () => sample(this.#desk, thing) };
    if (envelope?.kind !== "envelope") return none;
    const life = lifeOf(envelope);
    const marks = [
      { name: "rise", at: on(ring, life.top, loudOut(1)) },
      { name: "fall", at: on(ring, life.held, loudOut(envelope.hold)) },
      { name: "tail", at: on(ring, life.end, loudOut(0)) },
      ...(filter?.kind === "filter" ? [{ name: "bright", at: on(ring, 0, brightOut(filter.cutoff)) }] : []),
    ].map((mark) => ({ ...mark, far: apart(mark.at, from) })).sort((a, b) => a.far - b.far);
    const mark = marks[0]!;
    if (mark.far > 26) return none;
    const turned = winding(
      ring,
      on(ring, mark.name === "rise" ? life.top : mark.name === "fall" ? life.held : life.end, 1),
    );
    const shape = (change: Parameters<typeof changeStage<"envelope">>[5]) =>
      book.attempt(changeStage(kept, thing.id, piece, at.envelope, "envelope", change));
    return {
      move: (to) => {
        const { out } = where(ring, to), by = turned(to);
        if (mark.name === "rise") shape({ rise: secondsFor(life.top + by, "rise") });
        else if (mark.name === "fall") {
          const hold = loudAt(out);
          shape({ fall: secondsFor(life.held - life.top + by, "fall"), hold: hold < 0.02 ? 0 : hold });
        } else if (mark.name === "tail") shape({ tail: secondsFor(life.end - life.off + by, "tail") });
        else book.attempt(changeStage(kept, thing.id, piece, at.filter, "filter", { cutoff: brightAt(out) }));
      },
      end: () => {
        book.keep();
        if (!this.#desk.player.playing) sample(this.#desk, thing);
      },
    };
  }

  // ---- Other presses ----------------------------------------------------

  #double(at: Point) {
    const { look, layout, book } = this.#desk;
    if (look.near === null || !layout.within(look.near) || this.#under(at) !== look.near) return;
    const spot = where(layout.ring(look.near)!, at);
    if (spot.out < HUB) return;
    if (look.near === SCORE) {
      if (look.item !== null) this.#desk.go(book.song.visits[look.item]!.section, { visit: look.item });
      return;
    }
    const thing = find(book.song, look.near)!;
    if (thing.kind !== "section") return;
    const part = bandAt(thing.parts.length, spot.out);
    if (part !== undefined) this.#desk.go(thing.parts[part]!.plays);
  }

  #erase(at: Point) {
    const { look, layout, book } = this.#desk;
    if (this.#gesture) return this.cancel();
    if (!look.near || look.near === SCORE || !layout.within(look.near) || this.#under(at) !== look.near) {
      return;
    }
    const thing = find(book.song, look.near)!, ring = layout.ring(look.near)!;
    if (thing.kind === "phrase" || thing.kind === "follow") {
      const note = this.#noteAt(ring, thing, at);
      if (note) this.#desk.keep((song) => removeNote(song, this.#written(thing), note.strike.note));
    }
  }

  #wheel(event: WheelEvent) {
    event.preventDefault();
    if (this.#gesture) return;
    const { look, layout, book } = this.#desk;
    const at = this.#at(event), closer = event.ctrlKey || event.metaKey, wider = event.shiftKey;
    const thing = look.near !== null && look.near !== SCORE && layout.within(look.near)
      ? find(book.song, look.near)
      : undefined;
    const note =
      !closer && !wider && this.#scroll !== "view" && (thing?.kind === "phrase" || thing?.kind === "follow")
        ? this.#noteAt(layout.ring(thing.id)!, thing, at)
        : null;
    this.#scroll ??= note ? "loudness" : "view";
    clearTimeout(this.#settling);
    this.#settling = setTimeout(() => {
      // One scroll is many small events. Keep them as one change once it settles.
      if (this.#scroll === "loudness") book.keep();
      this.#scroll = null;
    }, 250);
    if (this.#scroll === "view") {
      if (closer) {
        // What's left of a pinch that has taken you somewhere shouldn't take you any further.
        if (this.#closer(Math.exp(-event.deltaY * 0.012), at)) this.#scroll = "there";
      } else if (wider) {
        // Holding Shift turns a mouse's wheel sideways, so take whichever way it moved.
        layout.spread(Math.exp(-(event.deltaY || event.deltaX) * 0.004), at);
      } else layout.pan({ x: -event.deltaX, y: -event.deltaY });
    } else if (note && thing && (thing.kind === "phrase" || thing.kind === "follow")) {
      const id = this.#written(thing);
      const { force } = get(book.song, id, "phrase").notes[note.strike.note]!;
      book.attempt(changeNote(book.song, id, note.strike.note, { force: force - event.deltaY * 0.002 }));
    }
    this.#desk.refresh();
  }
}
