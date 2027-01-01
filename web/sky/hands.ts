// Pointer gestures. Each one tries its change as you move, keeps it when you
// let go and puts everything back if it's interrupted.
import type { Draft } from "../desk/book.ts";
import type { Desk } from "../desk/desk.ts";
import type { Choice } from "../desk/option.ts";
import {
  addNote,
  changeChord,
  changeNote,
  moveChange,
  moveStretch,
  moveVisit,
  removeStretch,
  resize,
  setHit,
  shift,
  takeOut,
} from "../song/edit.ts";
import {
  type Beat,
  type Chords,
  CORE,
  find,
  type Follow,
  get,
  type Id,
  isMaterial,
  type Phrase,
  type Section,
  sectionOn,
  type Shape,
  type Song,
  STEPS_PER_BEAT,
  stretchAt,
  type Strip,
  type Thing,
  type Wave,
  type Where,
} from "../song/model.ts";
import { type Bead, onSound, slide, takeOff } from "../song/effects.ts";
import { sendTo } from "../song/mixing.ts";
import { drawTo, moveCorner, removeCorner, settle } from "../song/shape.ts";
import { chordAt, chordSteps, cycle, type Strike, strikes } from "../song/strikes.ts";
import { chordOn, noteOn, sampleOf } from "../song/byhand.ts";
import { firmer, heldBack } from "../song/curves.ts";
import { changeMove, changeSettings, type Turn } from "../song/settings.ts";
import { lengthOf, spotAt, spots } from "../song/visits.ts";
import { whyOf } from "../why.ts";
import {
  choose,
  chosenAfter,
  DIAL_TURN,
  handled,
  headOf,
  inSlice,
  isWritten,
  knobOf,
  nothing,
  rowOf,
  source,
  type Written,
} from "./chosen.ts";
import { offLine, placeAt } from "./beads.ts";
import { join } from "./join.ts";
import { type Look, spanAt } from "./look.ts";
import type { Hung } from "./layout.ts";
import {
  apart,
  BAR_TURN,
  BEAT_TURN,
  between,
  brightAt,
  brightOut,
  ceilingAt,
  ceilingOut,
  degreeAt,
  edgeAt,
  flatTurn,
  heldAt,
  heldOut,
  HUB,
  lifeOf,
  loudAt,
  loudFor,
  loudOut,
  loudTurn,
  on,
  openest,
  pieceAt,
  type Point,
  pushFor,
  RIM,
  type Ring,
  secondsFor,
  type Slot,
  slotAt,
  type Span,
  STEP_TURN,
  TAU,
  THROUGH_OUT,
  TIMES_TURN,
  timesFrom,
  where,
} from "./ring.ts";
import { SCROLL_RESTS, Settling } from "./settling.ts";
import { cornerOf } from "./shaped.ts";
import {
  againAt,
  againOut,
  ECHO_TURN,
  faderAt,
  faderOut,
  roomFor,
  roomTurn,
  sendTurn,
  sideFor,
  sideTurn,
} from "./strips.ts";
import { brightTurn } from "./voicing.ts";

interface Grip {
  readonly middle: Point;
  readonly apart: number;
  readonly angle: number;
  twist: number;
}

interface Gesture {
  move(at: Point): void;
  end(at: Point): void;
  /** Put away what it opened. The song, and what you'd chosen, have already gone back. */
  cancel?(): void;
}

/** What one hand is doing in the sky. */
interface Press {
  readonly pointer: number;
  readonly gesture: Gesture;
  /** The change it's trying. Once the song has changed some other way, the press is over. */
  readonly draft: Draft;
  /** Whether you're among choices. The change is theirs, and it outlasts the press. */
  readonly choosing: boolean;
  /** What was chosen before it. */
  readonly before: Pick<Look, "chosen" | "item" | "bar">;
}

/** Far enough that you meant to drag. */
const SLOP = 5;
/** The closest one event brings you: a quarter. A mouse's wheel says more in one click than a trackpad in a whole pinch. */
const CLICK = Math.log(1.25);
/** How far off its line you pull a bead to take it off. */
const OFF = 30;
const REMOVE_INSIDE = HUB - 0.04, REMOVE_OUTSIDE = 1.16;

/** The corner of a shape under a point, the closest first. */
function cornerAt(ring: Ring, shape: Shape, at: Point): number | null {
  const far = shape.corners.map((_, i) => apart(cornerOf(ring, shape, i), at));
  const nearest = far.reduce((best, each, i) => each < far[best]! ? i : best, 0);
  return far[nearest]! < 13 ? nearest : null;
}

/** Something to hold inside a ring. It's set by how far round and how far out you take it. */
interface Knob {
  readonly turn: number;
  readonly out: number;
  readonly set: (by: number, out: number) => Song;
}

/**
 * What a knob is set to once it has gone from one place to another, when twice as much is always as far along.
 * Some settings are past what a ring can show. They move on from where they really are, and not from its end.
 */
function moved(value: number, at: (place: number) => number, from: number, to: number): number {
  const was = at(from), now = at(to);
  return now === was ? value : was ? value * now / was : now;
}

/** Whether a ring's rim can be turned, to make a round longer or a wave faster. */
function turnable(thing: Thing): boolean {
  return thing.kind === "phrase" || thing.kind === "chords" || thing.kind === "beat" ||
    thing.kind === "shape" || thing.kind === "section" || thing.kind === "wave";
}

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

/** What a part plays in a bar. */
const playsAt = ({ parts }: Section, { part, bar }: Slot): Id | null =>
  parts[part]!.stretches[stretchAt(parts[part]!, bar)]!.plays;

export class Hands {
  readonly #desk: Desk;
  readonly #canvas: HTMLCanvasElement;
  #press: Press | null = null;
  /** Fingers on the glass. Two of them move the view and leave the song alone. */
  readonly #fingers = new Map<number, Point>();
  #grip: Grip | null = null;
  /** The length you last drew. The next note starts with it. */
  #length = 2;
  /** What the wheel is doing until it rests, so one scroll never changes its mind. */
  #scroll:
    | { readonly does: "view" | "nothing" }
    | { readonly does: "loudness"; readonly draft: Draft }
    | null = null;
  /** What you're pinching towards, and how far you've pinched. It lasts until the pointer moves or the fingers lift. */
  #aim: { readonly onto: Where | null; by: number } | null = null;
  readonly #scrolling = new Settling(SCROLL_RESTS, () => {
    const scroll = this.#scroll;
    this.#scroll = null;
    // One scroll is many small events, and only one change.
    if (scroll?.does === "loudness") scroll.draft.keep();
  });
  /** The choice your pointer is on, so a hand that rests there leaves the keys alone. */
  #pointed: { readonly of: readonly Choice[]; readonly at: number | null } | null = null;

  constructor(canvas: HTMLCanvasElement, desk: Desk) {
    this.#desk = desk;
    this.#canvas = canvas;
    canvas.addEventListener("pointerdown", (event) => this.#down(event));
    canvas.addEventListener("pointermove", (event) => {
      if (!this.#grip) this.#aim = null;
      this.follow(event);
      if (this.#grip) return this.#regrip();
      const press = this.#pressed();
      if (!press) this.#hover(this.#at(event));
      else if (event.pointerId === press.pointer) press.gesture.move(this.#at(event));
      desk.refresh();
    });
    canvas.addEventListener("pointerup", (event) => {
      this.lift(event);
      const press = this.#pressed();
      if (event.pointerId !== press?.pointer) return;
      this.#press = null;
      press.gesture.end(this.#at(event));
      this.#release(press);
      // A finger that has lifted isn't pointing at anything.
      if (event.pointerType !== "touch") this.#hover(this.#at(event));
    });
    canvas.addEventListener("pointercancel", (event) => {
      this.lift(event);
      this.cancel();
    });
    canvas.addEventListener("pointerleave", () => {
      if (this.#press) return;
      desk.look.hover = desk.look.rim = null;
      if (desk.look.offer) this.#consider(null);
      desk.refresh();
    });
    canvas.addEventListener("dblclick", (event) => this.#double(this.#at(event)));
    canvas.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      // Some browsers say this of a finger that holds still, which is still in the middle of its own press.
      if (event.pointerType !== "touch") this.#erase(this.#at(event));
    });
    canvas.addEventListener("wheel", (event) => this.wheel(event), { passive: false });
  }

  get busy(): boolean {
    return this.#pressed() !== null;
  }

  /** What you're in the middle of. It was about the song as it was, so if that has changed there's nothing to finish. */
  #pressed(): Press | null {
    const press = this.#press;
    if (!press || press.draft.open) return press;
    this.#press = null;
    this.#release(press);
    return null;
  }

  cancel(): void {
    const press = this.#pressed();
    if (!press) return;
    this.#press = null;
    this.#release(press);
    Object.assign(this.#desk.look, press.before);
    press.gesture.cancel?.();
    this.#desk.refresh();
  }

  #chosen(): Press["before"] {
    const { chosen, item, bar } = this.#desk.look;
    return { chosen, item, bar };
  }

  #release({ draft, choosing }: Press) {
    const { look } = this.#desk;
    // A press that kept nothing leaves nothing behind.
    if (!choosing) draft.drop();
    look.held =
      look.sweep =
      look.span =
      look.carried =
      look.pulled =
      look.join =
        null;
    this.#desk.refresh();
  }

  #at(event: Pick<MouseEvent, "clientX" | "clientY">): Point {
    const box = this.#canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  // ---- Finding things ---------------------------------------------------

  #under(at: Point): Where | null {
    const { layout, look, book } = this.#desk;
    const near = look.near && layout.ring(look.near);
    if (near && apart(near, at) <= near.r * 1.07) return look.near;
    const core = layout.ring(CORE);
    if (core && apart(core, at) <= core.r + 8) return CORE;
    const hung = this.#beadAt(at);
    if (hung) return hung.bead.effect;
    let best: Where | null = null, nearest = Infinity;
    for (const thing of book.song.things) {
      const ring = layout.ring(thing.id);
      if (!ring || ring.out < 0.5 || thing.id === look.carried?.id) continue;
      const far = apart(ring, at) - Math.max(ring.r, 16), faint = this.#faint(thing.id);
      if (far >= (faint ? 0 : 7)) continue;
      // Something faint is only there to press where nothing else is.
      const rank = far + (faint ? 1e6 : 0);
      if (rank < nearest) [best, nearest] = [thing.id, rank];
    }
    return best;
  }
  /** The bead on a line under a point. One too small to aim at isn't there to press. */
  #beadAt(at: Point): Hung | null {
    const { layout } = this.#desk;
    let best: Hung | null = null, nearest = Infinity;
    for (const each of layout.beads) {
      if (each.r < 2.6 || each.light < 0.4 || layout.holding(each.bead.effect) > 0) continue;
      const far = apart(each, at);
      if (far < Math.min(nearest, Math.max(each.r, 6) + 4)) [best, nearest] = [each, far];
    }
    return best;
  }
  #faint(id: Where): boolean {
    return (this.#desk.layout.ring(id)?.light ?? 0) < 0.4;
  }

  // ---- Choosing ---------------------------------------------------------

  #consider(at: Point | null) {
    const { look, layout } = this.#desk, of = look.offer?.choices;
    if (!of) return;
    const on = at && layout.choiceAt(at), before = this.#pointed?.of === of ? this.#pointed.at : null;
    this.#pointed = { of, at: on };
    if (on !== before) this.#desk.choosing.consider(on);
  }

  /** Slide across the choices to try them, and let go on one to keep it. */
  choose(event: PointerEvent, opened = false): void {
    const { offer } = this.#desk.look, from = this.#at(event);
    if (!offer) return;
    this.#canvas.setPointerCapture(event.pointerId);
    const before = this.#chosen();
    const gesture = !opened && this.#desk.layout.turns ? this.#spin(from) : this.#aimed(from, opened);
    this.#press = { pointer: event.pointerId, draft: offer.draft, choosing: true, gesture, before };
    this.#desk.refresh();
  }

  /** Try each choice you pass over. Letting go on one keeps it. */
  #aimed(from: Point, opened: boolean): Gesture {
    // Letting go anywhere else puts them away, unless that press opened them or began on one.
    const stays = opened || this.#desk.layout.choiceAt(from) !== null;
    // A tap that opens them leaves them open, even when one comes out right under it.
    let meant = !opened;
    if (meant) this.#consider(from);
    return {
      move: (at) => {
        meant ||= apart(from, at) > SLOP;
        if (meant) this.#consider(at);
      },
      end: (at) => {
        if (meant) this.#consider(at);
        if (meant && this.#desk.layout.choiceAt(at) !== null) this.#desk.choosing.decide();
        else if (!stays) this.#desk.close();
      },
      cancel: () => opened ? this.#desk.close() : this.#desk.choosing.consider(null),
    };
  }

  /** Drag choices past, or flick them. A press without a drag keeps the one it's on. */
  #spin(from: Point): Gesture {
    const desk = this.#desk, { way } = desk.look.offer!, { notch } = desk.layout;
    const across = (at: Point) => -(way === "left" || way === "right" ? at.y : at.x) / notch;
    // The last tenth of a second says how fast it was going when you let go.
    const recent = [{ at: across(from), when: performance.now() }];
    let dragged = false;
    this.#consider(from);
    return {
      move: (at) => {
        dragged ||= apart(from, at) > SLOP;
        if (!dragged) return;
        const now = { at: across(at), when: performance.now() };
        this.#past(now.at - recent.at(-1)!.at);
        recent.push(now);
        while (recent.length > 2 && now.when - recent[1]!.when > 100) recent.shift();
      },
      end: (at) => {
        if (dragged) {
          const [first, last] = [recent[0]!, recent.at(-1)!], took = performance.now() - first.when;
          if (performance.now() - last.when < 60) {
            this.#past((last.at - first.at) / Math.max(took, 16) * 180, true);
          }
        } else if (desk.layout.choiceAt(at) !== null) this.#desk.choosing.decide();
        else desk.close();
      },
      cancel: () => this.#desk.choosing.consider(null),
    };
  }

  /** Whatever comes under a hand that's turning choices past isn't what it's pointing at. */
  #past(by: number, gliding = false) {
    this.#pointed = null;
    this.#desk.choosing.turn(by, gliding);
  }

  #hover(at: Point) {
    const { look, book, layout } = this.#desk;
    if (look.offer) {
      look.hover = look.rim = null;
      this.#consider(at);
      this.#canvas.style.cursor = layout.choiceAt(at) === null ? "default" : "pointer";
      return;
    }
    const found = this.#under(at);
    look.hover = found === look.near ? null : found;
    look.rim = null;
    let cursor = found ? found !== look.near && this.#beadAt(at) ? "grab" : "pointer" : "default";
    if (found && layout.within(found) && found !== CORE) {
      const thing = get(book.song, found), ring = layout.ring(found)!;
      const spot = where(ring, at);
      cursor = "default";
      if (this.#onHandle(ring, at) && turnable(thing)) cursor = "ew-resize";
      else if (thing.kind === "shape" && cornerAt(ring, thing, at) !== null) cursor = "grab";
      else if (isWritten(thing) && spot.out > HUB) {
        const knob = this.#knobAt(ring, thing, at), note = this.#noteAt(ring, thing, at);
        if (knob || note) cursor = !knob && note?.end ? "ew-resize" : "grab";
        else if (spot.out > RIM) [cursor, look.rim] = ["col-resize", spot.turn];
        else cursor = "crosshair";
      } else if (spot.out > HUB && spot.out < 1) {
        if (thing.kind === "section") {
          const heard = this.#heard(thing), slot = slotAt(ring, heard, at);
          look.hover = slot && playsAt(heard, slot);
          if (slot) cursor = edgeAt(ring, heard, slot.part, at) === null ? "pointer" : "ew-resize";
        } else if (thing.kind === "chords") cursor = "ns-resize";
        else cursor = "pointer";
      }
    }
    this.#canvas.style.cursor = cursor;
  }

  #onHandle(ring: Ring, at: Point): boolean {
    return apart(on(ring, 0, 1), at) < 16;
  }

  /**
   * The note or hit under a point. A note that shows its handles also has an end to hold. The last half
   * step of a note is `spare`, because a press there means the step after it. Nothing is when you aren't writing.
   */
  #noteAt(ring: Ring, thing: Written, at: Point, spare = 0.5): { strike: Strike; end: boolean } | null {
    const { book: { song }, look } = this.#desk;
    const steps = cycle(song, thing), span = spanAt(look, song, thing);
    const spot = where(ring, at), ends = handled(ring, song, thing, span, look.chosen);
    let best: { strike: Strike; end: boolean } | null = null, nearest = 15;
    for (const strike of strikes(song, thing.id)) {
      const out = rowOf(song, thing, span, strike);
      const head = apart(on(ring, strike.at / steps, out), at);
      // Leave room to press the empty step beside it.
      const reach = Math.PI * out * ring.r / steps;
      if (head < Math.min(nearest, Math.max(6, reach))) [best, nearest] = [{ strike, end: false }, head];
      if (thing.kind === "beat") continue;
      if (ends.includes(strike)) {
        const tail = apart(on(ring, (strike.at + strike.length) / steps, out), at) + 3;
        if (tail < Math.min(12, nearest)) [best, nearest] = [{ strike, end: true }, tail];
      }
      const along = ((spot.turn - strike.at / steps + 1) % 1) * steps;
      const off = Math.abs(spot.out - out) * ring.r + 6;
      const over = Math.floor(along + spare) % steps < strike.length;
      if (over && off < nearest) [best, nearest] = [{ strike, end: false }, off];
    }
    return best;
  }

  /** The chosen note whose loudness is under your hand. */
  #knobAt(ring: Ring, thing: Written, at: Point): Strike | null {
    const { look, book: { song } } = this.#desk;
    const span = spanAt(look, song, thing);
    let best: Strike | null = null, nearest = 11;
    for (const strike of handled(ring, song, thing, span, look.chosen)) {
      const knob = apart(knobOf(ring, headOf(ring, song, thing, span, strike), strike.force), at);
      if (knob < nearest) [best, nearest] = [strike, knob];
    }
    return best;
  }

  // ---- Two fingers ------------------------------------------------------

  #gripped(): Grip | null {
    const [a, b, other] = this.#fingers.values();
    return !a || !b || other ? null : {
      middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      apart: Math.max(20, apart(a, b)),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      twist: this.#grip?.twist ?? 0,
    };
  }

  /** Drag to look around, pinch to come closer and twist to spread things apart. */
  #regrip() {
    const before = this.#grip, now = this.#gripped(), { layout } = this.#desk;
    if (!before || !now) return;
    const turned = Math.atan2(Math.sin(now.angle - before.angle), Math.cos(now.angle - before.angle));
    now.twist += turned;
    layout.pan({ x: now.middle.x - before.middle.x, y: now.middle.y - before.middle.y });
    // Hands always turn a little while they pinch, so wait for a turn that's meant.
    if (Math.abs(now.twist) > 0.2) layout.spread(Math.exp(turned * 1.4), now.middle);
    this.#grip = this.#closer(now.apart / before.apart, now.middle) ? null : now;
    this.#desk.refresh();
  }

  /** Come closer. Something beside the ring you're at isn't in its own slot, so go there instead. */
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

  /** Say when a finger moves. */
  follow(event: PointerEvent): void {
    if (this.#fingers.has(event.pointerId)) this.#fingers.set(event.pointerId, this.#at(event));
  }

  lift(event: PointerEvent): void {
    this.#fingers.delete(event.pointerId);
    if (!this.#fingers.size) this.#grip = null;
  }

  // ---- Starting a gesture -----------------------------------------------

  /**
   * Whether this is the only finger down, on the sky or on a label that's part of it. A second one means you're
   * moving the view, whatever the first was doing. Say when it moves and when it lifts.
   */
  onlyFinger(event: PointerEvent): boolean {
    if (event.pointerType !== "touch") return true;
    this.#fingers.set(event.pointerId, this.#at(event));
    if (this.#fingers.size === 2) {
      this.cancel();
      // From here on they're both for the sky, whatever they came down on.
      for (const finger of this.#fingers.keys()) this.#canvas.setPointerCapture(finger);
      this.#grip = this.#gripped();
      this.#aim = null;
    }
    return this.#fingers.size === 1;
  }

  #down(event: PointerEvent) {
    if (!this.onlyFinger(event) || event.button !== 0 || this.#press) return;
    if (this.#desk.look.offer) return this.choose(event);
    const { look, layout, book } = this.#desk, before = this.#chosen();
    const draft = book.draft(), at = this.#at(event);
    this.#canvas.setPointerCapture(event.pointerId);
    const found = this.#under(at), hung = found === null || found === look.near ? null : this.#beadAt(at);
    const gesture = found === null
      ? this.#sky(at)
      : hung
      ? this.#pull(hung, at)
      : found === look.near
      ? this.#inside(draft, layout.ring(found)!, found, at, event.shiftKey)
      : this.#carry(found, at);
    this.#press = { pointer: event.pointerId, draft, choosing: false, gesture, before };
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

  #carry(id: Where, from: Point): Gesture {
    const { layout, look, book } = this.#desk;
    const ring = layout.ring(id)!;
    const grip = { x: ring.x - from.x, y: ring.y - from.y };
    let dragged = false;
    let plan: ReturnType<typeof join> = null;
    return {
      move: (at) => {
        dragged ||= apart(from, at) > SLOP;
        if (!dragged || id === CORE) return;
        look.carried = { id, at: { x: at.x + grip.x, y: at.y + grip.y } };
        const onto = this.#under(at);
        const section = onto && layout.within(onto) ? find(book.song, onto) : undefined;
        const slot = section?.kind === "section" ? slotAt(layout.ring(onto!)!, section, at) : null;
        plan = onto && !this.#faint(onto) ? join(book.song, id, onto, slot, look.visit) : null;
        look.join = plan && onto ? { onto, verb: plan.verb, ...(slot ? { slot } : {}) } : null;
      },
      end: () => {
        if (!dragged || id === CORE) this.#desk.go(id);
        else if (plan) {
          const { run } = plan;
          let to: Where = id;
          const kept = this.#desk.keep((song) => {
            const made = run(song);
            to = made.to;
            return made.song;
          });
          if (kept) this.#desk.go(to);
        }
      },
    };
  }

  /** Taking an effect off one line. Anything else that goes through it still does. */
  #pullOff(bead: Bead): { verb: string; run: (song: Song) => Song; says: string } {
    const { effect, from, to, all } = bead;
    const [name, what, where] = [effect, from, to].map((id) => get(this.#desk.book.song, id).name);
    const off = onSound(bead) ? where : `${what} in ${where}`;
    return {
      verb: `Take it off ${off}`,
      run: (song) => takeOff(song, effect, all),
      says: `Took ${name} off ${off}. Undo brings it back.`,
    };
  }

  /** Slide an effect along its line, pull it off, or drop it on something else that should go through it too. */
  #pull(hung: Hung, from: Point): Gesture {
    const { layout, look, book } = this.#desk, { bead } = hung, { effect, all } = bead, kept = book.song;
    let dragged = false, run: ((song: Song) => Song) | null = null, says: string | null = null;
    const plan = (at: Point): { verb: string; run: (song: Song) => Song; says?: string } | null => {
      const onto = this.#under(at);
      const target = onto && onto !== effect && !this.#faint(onto) ? find(kept, onto) : undefined;
      const slot = target?.kind === "section" && layout.within(target.id)
        ? slotAt(layout.ring(target.id)!, target, at)
        : null;
      const joined = target && join(kept, effect, target.id, slot, look.visit);
      if (joined) return { verb: joined.verb, run: (song) => joined.run(song).song };
      const source = layout.ring(bead.from)!, user = layout.ring(bead.to)!;
      const straight = Math.max(layout.holding(bead.from), layout.holding(bead.to)) === 1;
      const line = straight ? offLine(bead, source, user, at) : { along: 0, off: apart(hung, at) };
      if (line.off > OFF) return this.#pullOff(bead);
      const to = straight ? placeAt(line.along, bead.of) : bead.place;
      if (to === bead.place) return null;
      return {
        verb: to < bead.place ? "Comes earlier" : "Comes later",
        run: (song) => slide(song, effect, all, to),
      };
    };
    return {
      move: (at) => {
        dragged ||= apart(from, at) > SLOP;
        if (!dragged) return;
        const next = plan(at);
        run = next?.run ?? null;
        says = next?.says ?? null;
        look.pulled = { bead, at, verb: next?.verb ?? null };
      },
      end: () => {
        if (!dragged) return this.#desk.go(effect);
        if (run && this.#desk.keep(run) && says) this.#desk.say(says);
      },
    };
  }

  #inside(draft: Draft, ring: Ring, id: Where, at: Point, adding: boolean): Gesture {
    if (!this.#desk.layout.within(id)) return { move: () => {}, end: () => this.#desk.go(id) };
    if (id === CORE) return this.#core(draft, ring, at);
    const { from: song } = draft, thing = get(song, id);
    if (turnable(thing) && this.#onHandle(ring, at)) {
      return thing.kind === "wave" ? this.#speed(draft, ring, thing, at) : this.#resize(draft, ring, id, at);
    }
    const { out } = where(ring, at);
    if (out < HUB) {
      return {
        move: () => {},
        end: () => {
          const { look } = this.#desk;
          if (look.item !== null) look.item = null;
          else if (look.chosen.notes.length) look.chosen = nothing;
          else if (!isMaterial(thing) && thing.kind !== "section") this.#sample(thing.id);
          this.#desk.refresh();
        },
      };
    }
    switch (thing.kind) {
      case "phrase":
      case "follow":
      case "beat":
        return this.#write(draft, ring, thing, at, adding);
      case "chords":
        return this.#chords(draft, ring, thing, at);
      case "shape":
        return this.#shape(draft, ring, thing, at);
      case "section":
        return this.#section(draft, ring, thing, at);
      case "sound": {
        const filter = thing.through.at(-1);
        return this.#knobs(draft, ring, thing.id, at, [
          ...this.#life(thing.loudness),
          ...(filter ? this.#brightness(filter, 0) : []),
        ]);
      }
      case "envelope":
        return this.#knobs(draft, ring, thing.id, at, this.#life(thing.id));
      case "filter":
        return this.#knobs(draft, ring, thing.id, at, this.#brightness(thing.id));
      case "drive": {
        const flat = flatTurn(thing.push), from = ceilingOut(thing.level);
        return this.#knobs(draft, ring, thing.id, at, [{
          turn: flat,
          out: from,
          set: (by, out) =>
            changeSettings(song, thing.id, "drive", {
              push: pushFor(flat + by),
              level: moved(thing.level, ceilingAt, from, out),
            }),
        }]);
      }
      case "compressor": {
        const start = loudTurn(thing.over), most = heldOut(heldBack(0, thing));
        const change = (to: Turn<"compressor">) => changeSettings(song, thing.id, "compressor", to);
        return this.#knobs(draft, ring, thing.id, at, [
          { turn: start, out: THROUGH_OUT, set: (by) => change({ over: loudFor(start + by) }) },
          {
            turn: loudTurn(0),
            out: most,
            set: (_, out) => change({ ratio: firmer(thing, heldAt(out) - heldAt(most)) }),
          },
        ]);
      }
      case "kit":
        return {
          move: () => {},
          end: () => this.#sample(thing.sounds[pieceAt(thing.sounds.length, out)]!),
        };
      case "strip":
        return this.#knobs(draft, ring, thing.id, at, this.#strip(thing));
      case "room": {
        const turn = roomTurn(thing.seconds);
        return this.#knobs(draft, ring, thing.id, at, [{
          turn,
          out: faderOut(0),
          set: (by) => changeSettings(song, thing.id, "room", { seconds: roomFor(turn + by) }),
        }]);
      }
      case "echo": {
        const turn = thing.steps / ECHO_TURN;
        return this.#knobs(draft, ring, thing.id, at, [{
          turn,
          out: againOut(thing.again),
          set: (by, out) => {
            const { steps } = thing, more = Math.round(by * ECHO_TURN);
            const to = between(Math.round(steps + more), Math.min(1, steps), Math.max(ECHO_TURN - 1, steps));
            return changeSettings(song, thing.id, "echo", { steps: more ? to : steps, again: againAt(out) });
          },
        }]);
      }
      case "wave":
      case "noise":
        return { move: () => {}, end: () => this.#sample(thing.id) };
    }
  }

  // ---- Inside each ring -------------------------------------------------

  #resize(draft: Draft, ring: Ring, id: Id, from: Point): Gesture {
    const { from: kept } = draft, thing = get(kept, id);
    const start = thing.kind === "section" ? thing.bars : cycle(kept, thing);
    // A shape is long and slow, so it changes a beat at a time.
    const [turn, by] = thing.kind === "section"
      ? [BAR_TURN, 1]
      : thing.kind === "shape"
      ? [BEAT_TURN, STEPS_PER_BEAT]
      : [STEP_TURN, 1];
    const turned = winding(ring, from);
    return {
      move: (at) => draft.show(resize(kept, id, start + by * Math.round(turned(at) / turn))),
      end: () => draft.keep(),
    };
  }

  /**
   * Go round to draw. It replaces what was there and settles into a few corners.
   * Pull a corner in or out and you're holding it instead, to put it where you like.
   */
  #shape(draft: Draft, ring: Ring, shape: Shape, from: Point): Gesture {
    const { id, steps } = shape, { from: kept } = draft;
    const here = (at: Point) => {
      const { turn, out } = where(ring, at);
      return { at: turn * steps, height: loudAt(out) };
    };
    const start = here(from), turned = winding(ring, from);
    let last = start;
    const drawing: Gesture = {
      move: (at) => {
        const to = here(at);
        draft.show(drawTo(draft.song, id, last, to));
        last = to;
      },
      end: () => {
        draft.show(settle(draft.song, id));
        draft.keep();
      },
    };
    const corner = cornerAt(ring, shape, from);
    if (corner === null) {
      drawing.move(from);
      return drawing;
    }
    const held = shape.corners[corner]!;
    const holding: Gesture = {
      move: (at) => {
        const height = held.height + here(at).height - start.height;
        draft.show(moveCorner(kept, id, corner, { at: held.at + turned(at) * steps, height }));
      },
      end: () => draft.keep(),
    };
    let doing: Gesture | null = null;
    return {
      move: (at) => {
        const round = turned(at);
        if (!doing) {
          const { out } = where(ring, from), aside = Math.abs(where(ring, at).out - out) * ring.r;
          const along = Math.abs(round) * TAU * out * ring.r;
          if (Math.max(aside, along) < SLOP) return;
          doing = along > aside ? drawing : holding;
        }
        doing.move(at);
      },
      end: (at) => doing?.end(at),
    };
  }

  #sample(id: Id) {
    this.#desk.hear(sampleOf(this.#desk.book.song, id));
  }

  #hearNote({ id }: Written, row: number, force: number, alter = 0) {
    this.#desk.hear(noteOn(this.#desk.book.song, id, row, force, alter));
  }

  /** The degree or the drum at this distance from the middle. */
  #rowAt(thing: Written, span: Span, out: number): number {
    const { song } = this.#desk.book;
    return thing.kind === "beat"
      ? pieceAt(get(song, thing.sound, "kit").sounds.length, out)
      : degreeAt(span, out);
  }

  #write(draft: Draft, ring: Ring, thing: Written, from: Point, adding: boolean): Gesture {
    const { book: { song }, look } = this.#desk;
    look.span = { id: thing.id, span: spanAt(look, song, thing) };
    look.rim = null;
    const knob = adding ? null : this.#knobAt(ring, thing, from);
    if (knob) return this.#turn(draft, ring, thing, knob, from);
    const found = this.#noteAt(ring, thing, from);
    if (found && adding) return this.#include(thing, found.strike);
    if (found?.end && thing.kind !== "beat") return this.#stretch(draft, ring, thing, found.strike, from);
    if (found) return this.#moveNotes(draft, ring, thing, found.strike, from, song);
    if (where(ring, from).out > RIM) return this.#slice(ring, thing, from);
    if (adding) return this.#sweep(ring, thing, from);
    return thing.kind === "beat"
      ? this.#paint(draft, ring, thing, from)
      : this.#drawNote(draft, ring, thing, from);
  }

  // ---- Choosing notes and hits ------------------------------------------

  /** Everything chosen, if this is part of it. Otherwise only this one. */
  #together(strike: Strike): readonly number[] {
    const { notes } = this.#desk.look.chosen;
    return notes.includes(strike.note) ? notes : [strike.note];
  }

  /** Add one to what's chosen, or let it go. */
  #include(thing: Written, strike: Strike): Gesture {
    const { look, book: { song } } = this.#desk;
    return {
      move: () => {},
      end: () => {
        const others = look.chosen.notes.filter((note) => note !== strike.note);
        const all = strikes(song, thing.id).filter((each) => others.includes(each.note));
        look.chosen = choose(song, thing, others.length < look.chosen.notes.length ? all : [strike, ...all]);
      },
    };
  }

  /** Drag along the rim to choose a stretch of time, whatever's in it. Take hold of an end to change it. */
  #slice(ring: Ring, thing: Written, from: Point): Gesture {
    const { look, book: { song } } = this.#desk;
    const before = look.chosen, steps = cycle(song, thing), all = strikes(song, thing.id);
    const { turn } = where(ring, from), turned = winding(ring, from), { slice } = before;
    const holds = (step: number) => {
      const off = Math.abs(turn - (step / steps) % 1);
      return Math.min(off, 1 - off) * TAU * ring.r < 12;
    };
    const ends = slice ? [slice.from + slice.long, slice.from] as const : null;
    const held = ends?.findIndex(holds) ?? -1, pressed = turn * steps;
    const [start, grip] = held < 0 ? [Math.round(pressed), pressed] : [ends![1 - held]!, ends![held]!];
    if (held < 0) look.chosen = nothing;
    return {
      move: (at) => {
        const end = Math.round(grip + turned(at) * steps);
        const long = Math.min(steps, Math.abs(end - start));
        const first = ((Math.min(start, end) % steps) + steps) % steps;
        look.chosen = long
          ? choose(song, thing, inSlice(all, steps, first, long), { from: first, long })
          : nothing;
      },
      end: () => {
        if (!look.chosen.notes.length) look.chosen = nothing;
      },
    };
  }

  /** Sweep across part of the ring to add what's in it. */
  #sweep(ring: Ring, thing: Written, from: Point): Gesture {
    const { look, book: { song } } = this.#desk;
    const before = look.chosen, steps = cycle(song, thing), all = strikes(song, thing.id);
    const spot = where(ring, from), turned = winding(ring, from), span = spanAt(look, song, thing);
    const already = all.filter((strike) => before.notes.includes(strike.note));
    return {
      move: (at) => {
        const by = between(turned(at), -1, 1), { out } = where(ring, at);
        const start = by < 0 ? spot.turn + by : spot.turn;
        const inner = Math.max(HUB, Math.min(out, spot.out)), outer = Math.min(1, Math.max(out, spot.out));
        look.sweep = { from: start, to: start + Math.abs(by), inner, outer };
        const inside = all.filter((strike) => {
          const row = rowOf(song, thing, span, strike);
          const after = (((strike.at / steps - start) % 1) + 1) % 1;
          return after <= Math.abs(by) && row >= inner && row <= outer;
        });
        look.chosen = choose(song, thing, [...inside, ...already]);
      },
      end: () => {},
    };
  }

  // ---- Changing notes and hits ------------------------------------------

  #drawNote(draft: Draft, ring: Ring, thing: Phrase | Follow, from: Point): Gesture {
    const { look } = this.#desk, { from: kept } = draft;
    const steps = cycle(kept, thing), span = spanAt(look, kept, thing);
    const phrase = get(kept, thing.kind === "follow" ? thing.phrase : thing.id, "phrase");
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
      this.#desk.say(whyOf(error));
      return { move: () => {}, end: () => {} };
    }
    draft.show(made.song);
    look.held = { notes: [made.index], doing: "moving" };
    this.#hearNote(thing, heard, note.force);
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
          draft.show(changeNote(made.song, phrase.id, made.index, { length: this.#length }));
          return;
        }
        const strike = strikes(made.song, thing.id).find((each) =>
          each.note === made.index && each.at === at
        );
        if (strike) (across ??= this.#moveNotes(draft, ring, thing, strike, from, made.song)).move(to);
      },
      end: (to) => {
        if (across) across.end(to);
        else draft.keep();
      },
    };
  }

  #moveNotes(
    draft: Draft,
    ring: Ring,
    thing: Written,
    strike: Strike,
    from: Point,
    kept = draft.from,
  ): Gesture {
    const { look } = this.#desk;
    const { id } = source(kept, thing), notes = this.#together(strike), before = look.chosen;
    const group = notes === before.notes, steps = cycle(kept, thing), span = spanAt(look, kept, thing);
    const start = thing.kind === "beat" ? strike.piece : strike.degree;
    const middle = rowOf(kept, thing, span, { ...strike, alter: 0 }), grip = where(ring, from).out - middle;
    // One past the edge is drawn closer than it is, so go by how many rings your hand has crossed.
    const edge = this.#rowAt(thing, span, middle);
    const turned = winding(ring, from), fresh = kept !== draft.from;
    let heard = start, leaving = false, moved = false;
    look.held = { notes, doing: "moving" };
    if (!fresh) this.#hearNote(thing, heard, strike.force, strike.alter);
    return {
      move: (at) => {
        moved ||= apart(from, at) > SLOP;
        if (!moved) return;
        const { out } = where(ring, at), later = Math.round(turned(at) * steps);
        leaving = out < REMOVE_INSIDE || out > REMOVE_OUTSIDE;
        const row = start + this.#rowAt(thing, span, out - grip) - edge;
        const next = shift(kept, id, notes, { steps: later, up: row - start });
        draft.show(next.song);
        look.held = { notes: next.notes, doing: leaving ? "leaving" : "moving" };
        if (group) look.chosen = chosenAfter(kept, thing, before, next, later);
        if (row !== heard && !leaving) this.#hearNote(thing, heard = row, strike.force, strike.alter);
      },
      end: () => {
        if (moved || fresh) {
          if (leaving) draft.show(takeOut(kept, id, notes));
          draft.keep();
          return;
        }
        const alone = before.notes.length === 1 && before.notes[0] === strike.note;
        look.chosen = alone ? nothing : choose(kept, thing, [strike]);
      },
    };
  }

  #stretch(draft: Draft, ring: Ring, thing: Phrase | Follow, strike: Strike, from: Point): Gesture {
    const { look } = this.#desk, { from: kept } = draft;
    const steps = cycle(kept, thing), notes = this.#together(strike);
    const { id } = source(kept, thing), turned = winding(ring, from);
    let dragged = false;
    look.held = { notes, doing: "moving" };
    return {
      move: (at) => {
        dragged ||= apart(from, at) > SLOP;
        if (!dragged) return;
        const longer = Math.round(turned(at) * steps);
        this.#length = Math.max(1, Math.round(strike.length + longer));
        draft.show(shift(kept, id, notes, { longer }).song);
      },
      end: () => {
        if (dragged) return void draft.keep();
        // The next note begins where this one ends, so a press there writes it.
        const next = on(ring, (strike.at + strike.length) / steps, where(ring, from).out);
        this.#drawNote(draft, ring, thing, next).end(next);
      },
    };
  }

  /** Turn the ring round a note to make it louder or softer. */
  #turn(draft: Draft, ring: Ring, thing: Written, strike: Strike, from: Point): Gesture {
    const { look } = this.#desk, { from: kept } = draft;
    const notes = this.#together(strike), { id } = source(kept, thing);
    const turned = winding({ ...headOf(ring, kept, thing, spanAt(look, kept, thing), strike), r: 1 }, from);
    let louder = 0;
    look.held = { notes, doing: "loudness" };
    return {
      move: (at) => {
        louder = turned(at) / DIAL_TURN;
        draft.show(shift(kept, id, notes, { louder }).song);
      },
      end: () => {
        draft.keep();
        const row = thing.kind === "beat" ? strike.piece : strike.degree;
        const force = between(strike.force + louder, 0.05, 1);
        this.#desk.preview(noteOn(this.#desk.book.song, thing.id, row, force, strike.alter));
      },
    };
  }

  /** Press an empty step to add a hit, and keep going round to add more on the same drum. */
  #paint(draft: Draft, ring: Ring, thing: Beat, from: Point): Gesture {
    const piece = this.#rowAt(thing, spanAt(this.#desk.look, draft.from, thing), where(ring, from).out);
    const stepAt = (at: Point) => Math.round(where(ring, at).turn * thing.steps) % thing.steps;
    let last = -1;
    const paint = (step: number) => {
      if (step === last) return;
      last = step;
      const { hits } = get(draft.song, thing.id, "beat");
      if (hits.some((hit) => hit.piece === piece && hit.at === step)) return;
      draft.show(setHit(draft.song, thing.id, piece, step, true));
      this.#hearNote(thing, piece, 0.8);
    };
    paint(stepAt(from));
    return { move: (at) => paint(stepAt(at)), end: () => draft.keep() };
  }

  #chords(draft: Draft, ring: Ring, thing: Chords, from: Point): Gesture {
    const { look } = this.#desk, { from: kept } = draft, steps = chordSteps(thing);
    let edge = 0;
    for (let i = 0; i < thing.chords.length - 1; i++) {
      edge += thing.chords[i]!.steps;
      if (apart(on(ring, edge / steps, 1), from) > 14) continue;
      const turned = winding(ring, from);
      return {
        move: (at) => draft.show(moveChange(kept, thing.id, i, turned(at) * steps)),
        end: () => draft.keep(),
      };
    }
    const spot = where(ring, from);
    const { index } = chordAt(thing, spot.turn * steps);
    const chord = thing.chords[index]!;
    let root = chord.root;
    const already = look.item === index;
    let moved = false;
    look.item = index;
    const hear = () => this.#desk.hear(chordOn(draft.song, thing.id, index));
    hear();
    return {
      move: (at) => {
        const next = between(chord.root + Math.round((where(ring, at).out - spot.out) * ring.r / 17), -3, 3);
        if (next === root) return;
        moved = true;
        root = next;
        draft.show(changeChord(kept, thing.id, index, { root }));
        hear();
      },
      end: () => {
        if (already && !moved) look.item = null;
        draft.keep();
      },
    };
  }

  /** A section as it plays the time you're looking at. */
  #heard(section: Section): Section {
    const { look, book } = this.#desk;
    return sectionOn(section, look.visit === null ? undefined : book.song.visits[look.visit]);
  }

  /** Press a bar in a part to choose it, or drag where a stretch begins. */
  #section(draft: Draft, ring: Ring, written: Section, from: Point): Gesture {
    const { look } = this.#desk, { from: kept } = draft, thing = this.#heard(written);
    const slot = slotAt(ring, thing, from), edge = slot && edgeAt(ring, thing, slot.part, from);
    if (!slot || edge === null) {
      return {
        move: () => {},
        end: () => {
          const again = slot?.part === look.item && slot?.bar === look.bar;
          look.item = slot && !again ? slot.part : null;
          look.bar = slot?.bar ?? 0;
          this.#desk.refresh();
        },
      };
    }
    const { id, stretches } = thing.parts[slot.part]!, start = stretches[edge]!.from;
    const turned = winding(ring, from),
      part = { section: thing.id, part: id, visit: look.visit ?? undefined };
    const hold = (bar: number) => {
      look.item = slot.part;
      look.bar = Math.min(bar, thing.bars - 1);
    };
    hold(start);
    return {
      move: (at) => {
        const bar = between(start + Math.round(turned(at) * thing.bars), 0, thing.bars);
        draft.show(moveStretch(kept, part, edge, bar));
        hold(bar);
      },
      end: () => draft.keep(),
    };
  }

  #core(draft: Draft, ring: Ring, from: Point): Gesture {
    const { look, player } = this.#desk, { from: kept } = draft, all = spots(kept);
    const steps = lengthOf(kept);
    const spot = where(ring, from);
    if (spot.out < HUB) return { move: () => {}, end: () => {} };
    const find = (turn: number) => spotAt(kept, turn * steps)?.index ?? 0;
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
        draft.show(moveVisit(kept, start, to));
      },
      end: () => {
        if (!dragged) player.seek(all[start]!.start);
        draft.keep();
      },
    };
  }

  /** Hold the nearest of a ring's knobs. Anywhere else plays a note. */
  #knobs(draft: Draft, ring: Ring, id: Id, from: Point, knobs: readonly Knob[]): Gesture {
    const far = (knob: Knob) => apart(on(ring, knob.turn, knob.out), from);
    const held = knobs.reduce((best, each) => far(each) < far(best) ? each : best, knobs[0]!);
    if (far(held) > 26) return { move: () => {}, end: () => this.#sample(id) };
    // It moves as far as your hand does, from wherever you took hold of it.
    const turned = winding(ring, from), { out } = where(ring, from);
    return {
      move: (to) => draft.show(held.set(turned(to), held.out + (where(ring, to).out - out))),
      end: () => {
        draft.keep();
        this.#desk.preview(sampleOf(this.#desk.book.song, id));
      },
    };
  }

  /** Its level and its side are one knob, and each send is another. */
  #strip({ id, level, side, sends }: Strip): Knob[] {
    const { song } = this.#desk.book, from = faderOut(level);
    return [
      {
        turn: sideTurn(side),
        out: from,
        set: (by, out) => {
          const to = sideFor(sideTurn(side) + by);
          return changeSettings(song, id, "strip", {
            level: moved(level, faderAt, from, out),
            side: Math.abs(to) < 0.04 ? 0 : to,
          });
        },
      },
      ...sends.map(({ to, level }, i): Knob => ({
        turn: sendTurn(i, sends.length),
        out: faderOut(level),
        set: (_, out) => sendTo(song, id, to, moved(level, faderAt, faderOut(level), out)),
      })),
    ];
  }

  /** How long a note takes to rise, fall and let go. */
  #life(id: Id): Knob[] {
    const song = this.#desk.book.song, envelope = get(song, id, "envelope"), life = lifeOf(envelope);
    const shape = (change: Turn<"envelope">) => changeSettings(song, id, "envelope", change);
    const held = loudOut(envelope.hold);
    const lasts = (stage: "rise" | "fall" | "tail", turn: number, by: number) => ({
      [stage]: moved(envelope[stage], (at) => secondsFor(at, stage), turn, turn + by),
    });
    return [
      {
        turn: life.top,
        out: loudOut(1),
        set: (by) => shape(lasts("rise", life.top, by)),
      },
      {
        turn: life.held,
        out: held,
        set: (by, out) => {
          const hold = moved(envelope.hold, loudAt, held, out), off = hold < 0.02 && hold !== envelope.hold;
          return shape({ ...lasts("fall", life.held - life.top, by), hold: off ? 0 : hold });
        },
      },
      {
        turn: life.end,
        out: loudOut(0),
        set: (by) => shape(lasts("tail", life.end - life.off, by)),
      },
    ];
  }

  /** How bright a filter leaves things, and how far its envelope opens it. */
  #brightness(id: Id, turn?: number): Knob[] {
    const song = this.#desk.book.song, filter = get(song, id, "filter"), { cutoff, sweep } = filter;
    const bright: Knob = {
      turn: turn ?? brightTurn(filter),
      out: brightOut(cutoff),
      set: (_, out) =>
        changeSettings(song, id, "filter", { cutoff: moved(cutoff, brightAt, brightOut(cutoff), out) }),
    };
    if (!sweep || turn !== undefined) return [bright];
    const opened = brightOut(cutoff * 2 ** sweep.octaves);
    return [bright, {
      turn: openest(song, filter),
      out: opened,
      set: (_, out) =>
        changeMove(song, id, "sweep", sweep.octaves + Math.log2(brightAt(out) / brightAt(opened))),
    }];
  }

  /** Turn a wave's rim to make it go round more times for each note. */
  #speed(draft: Draft, ring: Ring, thing: Wave, from: Point): Gesture {
    const { from: kept } = draft, turned = winding(ring, from);
    return {
      move: (at) =>
        draft.show(changeSettings(kept, thing.id, "wave", {
          ratio: timesFrom(thing.ratio, Math.round(turned(at) / TIMES_TURN)),
        })),
      end: () => {
        draft.keep();
        this.#desk.preview(sampleOf(this.#desk.book.song, thing.id));
      },
    };
  }

  // ---- Other presses ----------------------------------------------------

  #double(at: Point) {
    const { look, layout, book } = this.#desk;
    if (look.near === null || !layout.within(look.near) || this.#under(at) !== look.near) return;
    const spot = where(layout.ring(look.near)!, at);
    if (spot.out < HUB) return;
    if (look.near === CORE) {
      if (look.item !== null) this.#desk.go(book.song.visits[look.item]!.section, { visit: look.item });
      return;
    }
    const thing = get(book.song, look.near);
    if (thing.kind !== "section") return;
    const heard = this.#heard(thing), slot = slotAt(layout.ring(look.near)!, heard, at);
    const plays = slot && playsAt(heard, slot);
    if (plays) this.#desk.go(plays);
  }

  #erase(at: Point) {
    const { look, layout, book } = this.#desk;
    if (this.#press) return this.cancel();
    if (look.offer) return this.#desk.close();
    const under = this.#under(at), hung = under === null || under === look.near ? null : this.#beadAt(at);
    if (hung) {
      const { run, says } = this.#pullOff(hung.bead);
      if (this.#desk.keep(run)) this.#desk.say(says);
      return;
    }
    if (!look.near || look.near === CORE || !layout.within(look.near) || this.#under(at) !== look.near) {
      return;
    }
    const thing = get(book.song, look.near), ring = layout.ring(look.near)!;
    if (thing.kind === "section") {
      const heard = this.#heard(thing),
        slot = slotAt(ring, heard, at),
        part = slot && heard.parts[slot.part]!;
      if (part) {
        const from = { section: thing.id, part: part.id, visit: look.visit ?? undefined };
        this.#desk.keep((song) => removeStretch(song, from, stretchAt(part, slot.bar)));
      }
      return;
    }
    if (thing.kind === "shape") {
      const corner = cornerAt(ring, thing, at);
      if (corner !== null) this.#desk.keep((song) => removeCorner(song, thing.id, corner));
      return;
    }
    if (!isWritten(thing)) return;
    const note = this.#noteAt(ring, thing, at, 0);
    if (note) this.#desk.keep((song) => takeOut(song, source(song, thing).id, [note.strike.note]));
  }

  /** Pinch on a trackpad, to come this much closer. Fingers on the glass are followed one by one instead. */
  pinch(by: number, event: Pick<MouseEvent, "clientX" | "clientY">): void {
    if (this.#press || this.#fingers.size) return;
    const scroll = this.#scrolled() ?? (this.#scroll = { does: "view" });
    this.#scrolling.more();
    // What's left of a pinch that has taken you somewhere shouldn't take you any further.
    if (scroll.does === "view" && this.#closer(by, this.#at(event))) this.#scroll = { does: "nothing" };
    this.#desk.refresh();
  }

  /** What the wheel is in the middle of. If something else has happened since, what comes now is another change. */
  #scrolled() {
    if (this.#scroll?.does === "loudness" && !this.#scroll.draft.open) this.#scroll = null;
    return this.#scroll;
  }

  wheel(event: WheelEvent): void {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      return this.pinch(Math.exp(between(-event.deltaY * 0.012, -CLICK, CLICK)), event);
    }
    if (this.#press) return;
    const { look, layout, book } = this.#desk, at = this.#at(event), wider = event.shiftKey;
    if (look.offer && layout.turns) {
      const { deltaX, deltaY } = event;
      return this.#past((Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY) / layout.notch);
    }
    const thing = look.near !== null && look.near !== CORE && !look.offer && layout.within(look.near)
      ? find(book.song, look.near)
      : undefined;
    const before = this.#scrolled();
    const note = !wider && before?.does !== "view" && isWritten(thing)
      ? this.#noteAt(layout.ring(thing.id)!, thing, at, 0)
      : null;
    const scroll = before ??
      (this.#scroll = note ? { does: "loudness", draft: book.draft("keep") } : { does: "view" });
    this.#scrolling.more();
    if (scroll.does === "view") {
      if (wider) {
        // Holding Shift turns a mouse's wheel sideways, so take whichever way it moved.
        layout.spread(Math.exp(-(event.deltaY || event.deltaX) * 0.004), at);
      } else layout.pan({ x: -event.deltaX, y: -event.deltaY });
    } else if (scroll.does === "loudness" && note && isWritten(thing)) {
      const { song } = scroll.draft, { id } = source(song, thing);
      scroll.draft.show(shift(song, id, this.#together(note.strike), { louder: -event.deltaY * 0.002 }).song);
    }
    this.#desk.refresh();
  }
}
