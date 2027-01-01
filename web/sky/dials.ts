// Little dials you grab and turn, for what a hand on the ring can't show. They sit like
// moons in the bottom corners of the sky, clear of the ring you're at and what's round it.
import type { Draft } from "../desk/book.ts";
import type { Id } from "../song/model.ts";
import type { Control } from "./controls.ts";
import { SCROLL_RESTS, Settling } from "./settling.ts";

/** How far round a dial goes, and where it begins, in degrees clockwise from the right. The gap is at the bottom. */
const ROUND = 270, BEGINS = 135;
/** As many as this stay together in one corner. More are shared between both. */
const TOGETHER = 3;
/** How far apart moons are, and how far the first is from the sides of its corner. */
const APART = 104, INSET = { x: 60, y: 74 };
/** Grab a dial further out than this and you turn it. Nearer the middle, you slide it. */
const RIM = 16;
/** How far you slide to go all the way, and how far you scroll. A click of a wheel is about 100. */
const SLIDE = 220, SCROLL = 2400, CLICK = 100;
/** How much further your hand goes for the same change while you hold Shift. */
const FINER = 5;

export interface Moon {
  readonly side: "left" | "right";
  /** How far its middle is from that side and from the bottom. */
  readonly x: number;
  readonly y: number;
}

/** Where each dial goes: the first in the corner, two beside it, and more on orbits further out. */
export function moons(count: number): Moon[] {
  const left = count > TOGETHER ? Math.ceil(count / 2) : count;
  return [...corner(left, "left"), ...corner(count - left, "right")];
}

function corner(count: number, side: Moon["side"]): Moon[] {
  const all: Moon[] = [];
  const add = (orbit: number, turn: number) => {
    const angle = turn * Math.PI / 2, far = orbit * APART;
    all.push({ side, x: INSET.x + far * Math.cos(angle), y: INSET.y + far * Math.sin(angle) });
  };
  if (count > 0) add(0, 0);
  for (let i = 1; i < Math.min(count, 3); i++) add(1, i - 1);
  // Further out there's room for more, a little above the bar that runs along the bottom.
  for (let orbit = 2; all.length < count; orbit++) {
    const room = Math.floor(orbit * 1.5) + 1, here = Math.min(room, count - all.length);
    for (let i = 0; i < here; i++) {
      add(orbit, here === room ? 0.16 + 0.84 * i / (room - 1) : 0.16 + 0.84 * (i + 0.5) / here);
    }
  }
  return all;
}

/** How far round a value is, in degrees from where the dial begins. */
export function turned(value: number, [low, high]: Control["range"]): number {
  return ROUND * Math.min(1, Math.max(0, (value - low) / (high - low)));
}

/** As far as it goes. A value from a file can be past what a dial shows, and turning it starts from there. */
const ends = ({ range: [low, high], value }: Control) =>
  [Math.min(low, value), Math.max(high, value)] as const;

/** A number, and what it counts, so the number can be the bigger of the two. */
export function said(text: string): [number: string, unit: string] {
  const parts = /^([+−]?[\d.:]+%?)(?: (.+))?$/.exec(text);
  return parts ? [parts[1]!, parts[2] ?? ""] : ["", text];
}

/** What turning a dial does. */
interface Turning {
  /** Whether a hand is free to turn one. */
  free(): boolean;
  /** Every dial there is for the ring you're at, as the song is now. */
  controls(): readonly Control[];
  /** Begin trying what it does. `left` says what becomes of that if something else begins first. */
  begin(left: "keep" | "drop"): Draft;
}

/** A dial you've begun to turn, as it was before. */
interface Turn {
  readonly index: number;
  readonly control: Control;
  readonly draft: Draft;
}

interface Grip extends Turn {
  /** The pointer that's holding it, or null while it's being scrolled. */
  readonly pointer: number | null;
  /** Whether you have it by the rim. */
  readonly rim: boolean;
  /** Where your hand has brought it, between the steps it stops at. */
  value: number;
  /** What it was last set to. */
  set: number;
  x: number;
  y: number;
}

const FACE = `<svg viewBox="-32 -32 64 64" aria-hidden="true">
  <circle class="disc" r="30"/>
  <circle class="track" r="25" pathLength="360" stroke-dasharray="${ROUND} ${
  360 - ROUND
}" transform="rotate(${BEGINS})"/>
  <circle class="amount" r="25" pathLength="360"/>
  <circle class="dot" cx="25" r="4.5"/>
</svg>`;

export class Dials {
  readonly #row: HTMLElement;
  readonly #turning: Turning;
  #controls: readonly Control[] = [];
  /** What's on the page for each of them. */
  #dials: readonly HTMLElement[] = [];
  #grip: Grip | null = null;
  /** The last one you scrolled, so slow clicks still add up to a step. */
  #scrolled: Grip | null = null;
  /** One scroll is many small events, and only one change. */
  readonly #scrolling = new Settling(SCROLL_RESTS, () => this.#let());
  /** The one the arrow keys are turning. */
  #keyed: Turn | null = null;

  constructor(row: HTMLElement, turning: Turning) {
    this.#row = row;
    this.#turning = turning;
    row.addEventListener("pointerdown", (event) => this.#grab(event));
    row.addEventListener("pointermove", (event) => this.#move(event));
    row.addEventListener("pointerup", (event) => {
      if (event.pointerId === this.#grip?.pointer) this.#let();
    });
    row.addEventListener("pointercancel", (event) => {
      if (event.pointerId === this.#grip?.pointer) this.cancel();
    });
    row.addEventListener("wheel", (event) => this.#scroll(event), { passive: false });
    // The arrow keys move whichever one you turned last.
    row.addEventListener("input", (event) => this.#key(event.target));
    row.addEventListener("change", () => this.#keyed?.draft.keep());
  }

  get busy(): boolean {
    return this.#grip !== null;
  }

  /** Put it back where it was when you took hold of it. */
  cancel(): void {
    if (!this.#grip) return;
    const { draft } = this.#grip;
    this.#release();
    draft.drop();
  }

  /** Show what there is, each in the colour of what it changes. */
  show(hue: (of: Id | undefined) => string): void {
    const controls = this.#controls = this.#turning.controls();
    const key = controls.map(({ name }) => name).join();
    if (this.#row.dataset["key"] !== key) {
      this.#row.dataset["key"] = key;
      const places = moons(controls.length);
      this.#dials = controls.map((control, i) => dial(control, places[i]!));
      this.#row.replaceChildren(...this.#dials);
    }
    controls.forEach((control, i) => {
      const label = this.#dials[i]!, { range, value } = control;
      const input = label.querySelector("input")!, text = control.show(value), [number, unit] = said(text);
      const at = turned(value, range), from = turned(control.from ?? range[0], range);
      const [least, most] = ends(control);
      label.style.setProperty("--hue", hue(control.of));
      Object.assign(input, { min: String(least), max: String(most), step: String(range[2]) });
      input.value = String(value);
      input.setAttribute("aria-valuetext", text);
      const amount = label.querySelector(".amount")!;
      amount.setAttribute("stroke-dasharray", `${Math.abs(at - from)} 360`);
      amount.setAttribute("transform", `rotate(${BEGINS + Math.min(at, from)})`);
      label.querySelector(".dot")!.setAttribute("transform", `rotate(${BEGINS + at})`);
      label.querySelector("b")!.textContent = number;
      label.querySelector("small")!.textContent = unit;
    });
  }

  #index(inside: EventTarget | null): number {
    return inside instanceof Node ? this.#dials.findIndex((each) => each.contains(inside)) : -1;
  }

  #middle(index: number): { x: number; y: number } {
    const box = this.#dials[index]!.querySelector("svg")!.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }

  /** Begin turning one. If what you saw was only a choice you were trying, that's over, and the dial may be too. */
  #begin(index: number, left: "keep" | "drop"): Turn | null {
    const draft = this.#turning.begin(left), control = this.#turning.controls()[index];
    if (control && control.name === this.#controls[index]?.name) return { index, control, draft };
    draft.drop();
    return null;
  }

  #key(input: EventTarget | null): void {
    if (!(input instanceof HTMLInputElement)) return;
    const index = this.#index(input);
    if (!this.#controls[index]) return;
    if (this.#grip?.pointer === null) this.#let();
    const turning = this.#keyed?.draft.open && this.#keyed.index === index;
    if (!turning && !this.#grip && this.#turning.free()) {
      const seen = this.#turning.controls()[index]?.value;
      this.#keyed = this.#begin(index, "keep");
      // The key moved on from what you saw. If that was only a choice, there's nothing here to move on from.
      if (this.#keyed?.control.value !== seen) this.#keyed?.draft.drop();
    }
    // A hand that's turning one has it to itself.
    if (this.#grip || !this.#keyed?.draft.open) input.value = String(this.#turning.controls()[index]?.value);
    else this.#keyed.draft.show(this.#keyed.control.set(this.#keyed.draft.from, input.valueAsNumber));
  }

  #grab(event: PointerEvent): void {
    const index = this.#index(event.target);
    if (!this.#controls[index] || event.button !== 0 || !this.#turning.free()) return;
    event.preventDefault();
    if (this.#grip?.pointer === null) this.#let();
    const turn = this.#grip ? null : this.#begin(index, "drop");
    if (!turn) return;
    const { clientX: x, clientY: y } = event, middle = this.#middle(index), { value } = turn.control;
    const rim = Math.hypot(x - middle.x, y - middle.y) > RIM;
    this.#grip = { ...turn, pointer: event.pointerId, rim, value, set: value, x, y };
    this.#row.setPointerCapture(event.pointerId);
    this.#dials[index]!.classList.add("held");
    this.#dials[index]!.querySelector("input")!.focus({ preventScroll: true });
  }

  #move(event: PointerEvent): void {
    const grip = this.#grip;
    if (!grip || grip.pointer !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    let by = (x - grip.x + grip.y - y) / SLIDE;
    if (grip.rim) {
      const middle = this.#middle(grip.index);
      const angle = (x: number, y: number) => Math.atan2(y - middle.y, x - middle.x) * 180 / Math.PI;
      by = ((angle(x, y) - angle(grip.x, grip.y) + 540) % 360 - 180) / ROUND;
    }
    grip.x = x;
    grip.y = y;
    this.#by(grip, event.shiftKey ? by / FINER : by);
  }

  #scroll(event: WheelEvent): void {
    const index = this.#index(event.target);
    // With Ctrl it's a pinch, and those are for the sky.
    if (!this.#controls[index] || event.ctrlKey) return;
    event.preventDefault();
    if (this.#grip && this.#grip.pointer !== null || !this.#turning.free()) return;
    if (this.#grip && (this.#grip.index !== index || !this.#grip.draft.open)) this.#let();
    const grip = this.#grip ??= this.#scrollFrom(index);
    if (!grip) return;
    this.#scrolled = grip;
    this.#scrolling.more();
    // Holding Shift turns a mouse's wheel sideways, so take whichever way it moved.
    const [low, high, step] = grip.control.range, moved = -(event.deltaY || event.deltaX);
    const by = moved * Math.max(1 / SCROLL, step / (high - low) / CLICK);
    this.#by(grip, event.shiftKey ? by / FINER : by);
  }

  #scrollFrom(index: number): Grip | null {
    const turn = this.#begin(index, "keep"), last = this.#scrolled;
    if (!turn) return null;
    const { value: set } = turn.control, value = last?.index === index && last.set === set ? last.value : set;
    return { ...turn, pointer: null, rim: false, value, set, x: 0, y: 0 };
  }

  /** Move by a share of the whole way round. */
  #by(grip: Grip, share: number): void {
    // Another tab changed the song before you'd moved it, so this isn't the dial you took hold of.
    if (!grip.draft.open) return this.#release();
    const { control, draft } = grip, [low, high, step] = control.range;
    const [least, most] = ends(control);
    grip.value = Math.min(most, Math.max(least, grip.value + share * (high - low)));
    // Whole steps from the low end, without the dust that adding small numbers leaves.
    const value = Math.min(most, Number((low + Math.round((grip.value - low) / step) * step).toFixed(6)));
    if (value === grip.set) return;
    grip.set = value;
    draft.show(control.set(draft.from, value));
  }

  #let(): void {
    const { draft } = this.#grip!;
    this.#release();
    draft.keep();
  }

  #release(): void {
    this.#scrolling.stop();
    const { pointer, index } = this.#grip!;
    this.#grip = null;
    this.#row.children[index]?.classList.remove("held");
    if (pointer !== null && this.#row.hasPointerCapture(pointer)) this.#row.releasePointerCapture(pointer);
  }
}

function dial({ name }: Control, { side, x, y }: Moon): HTMLElement {
  const label = document.createElement("label"), says = document.createElement("output");
  const input = document.createElement("input"), called = document.createElement("span");
  label.className = `dial ${side}`;
  label.style.setProperty("--x", `${Math.round(x)}px`);
  label.style.setProperty("--y", `${Math.round(y)}px`);
  label.innerHTML = FACE;
  // A dial is a slider to a keyboard or a screen reader.
  input.type = "range";
  says.append(document.createElement("b"), document.createElement("small"));
  called.textContent = name;
  label.append(input, says, called);
  return label;
}
