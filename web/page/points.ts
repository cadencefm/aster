// The four labels for what you can do next, one for each key. They sit round the ring you're at, or in a
// row of their own where the window is too small for that, and come and go with what there is to do.
import type { Desk } from "../desk/desk.ts";
import { compass } from "../sky/compass.ts";
import { type Way, ways } from "../sky/fan.ts";
import type { Hands } from "../sky/hands.ts";
import { between, type Point } from "../sky/ring.ts";
import { by, label } from "./elements.ts";

/** How far a label sits from the edge of a ring, and from an empty spot. */
const CLEAR = 52, AWAY = 74;
/** The least room between a label and the sides of the window, and the bars along the top and the bottom. */
const EDGE = 10, BAR = 6;
/** A label moved further than this to stay in view isn't beside its ring any more. */
const MOVED = 40;

export class Points {
  readonly #desk: Desk;
  readonly #hands: Hands;
  readonly #row = by("compass");
  readonly #labels: readonly (readonly [Way, HTMLButtonElement])[];

  constructor(desk: Desk, hands: Hands) {
    const { choosing } = desk;
    this.#desk = desk;
    this.#hands = hands;
    this.#labels = Array.from(this.#row.querySelectorAll("button"), (each) => {
      const way = ways.find((way) => way === each.dataset["way"])!;
      const offers = () => compass(desk)[way]?.label;
      let offered: string | undefined;
      // The same press can go on to a choice, so you can open, listen and keep in one movement.
      each.onpointerdown = (event) => {
        offered = offers();
        if (!hands.onlyFinger(event) || event.button !== 0) return;
        if (choosing.offer(way) && choosing.open) hands.choose(event, true);
      };
      each.onpointermove = (event) => hands.follow(event);
      each.onpointerup = each.onpointercancel = (event) => hands.lift(event);
      each.onclick = ({ detail }) => {
        // If it's for something else by now, that isn't what you pressed. With a key there's nothing in between,
        // and no detail.
        if (!choosing.open && (!detail || offered === offers())) choosing.press(way);
      };
      return [way, each] as const;
    });
  }

  /** Whether the window is so small that the labels for a ring have a row of their own. */
  get lined(): boolean {
    return getComputedStyle(this.#row).display === "flex";
  }

  show(): void {
    const { look, layout } = this.#desk, lined = layout.lined && look.near !== null;
    this.#row.toggleAttribute("data-lined", lined);
    const ready = !this.#hands.busy && !look.offer && (look.near === null || layout.arrived);
    const points = ready ? compass(this.#desk) : {};
    for (const [way, each] of this.#labels) {
      const point = points[way];
      each.hidden = !point;
      if (!point) continue;
      label(each, point.label);
      each.toggleAttribute("data-opens", "choices" in point);
      if (lined) each.style.transform = "";
      else this.#put(each, way);
    }
  }

  #put(each: HTMLButtonElement, way: Way): void {
    const { room: { top, bottom }, moved } = this.#desk.layout;
    const at = this.#beside(way), width = each.offsetWidth, half = each.offsetHeight / 2;
    const left = at.x - (way === "left" ? width : way === "right" ? 0 : width / 2);
    const x = between(left, EDGE, innerWidth - width - EDGE);
    const y = between(at.y - half, top + BAR, bottom - 2 * half - BAR);
    // Close in, a label whose place is out of view would only cover the notes.
    if (moved && Math.hypot(x - left, y - at.y + half) > MOVED) each.hidden = true;
    else each.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  /** Where a label goes, level with the ring it belongs to. */
  #beside(way: Way): Point {
    const { look, layout } = this.#desk, ring = look.near ? layout.ring(look.near) : undefined;
    const at = ring ?? (look.spot ? layout.toScreen(look.spot) : layout.centre);
    const far = ring ? ring.r + CLEAR : AWAY;
    return {
      x: at.x + (way === "left" ? -far : way === "right" ? far : 0),
      y: at.y + (way === "up" ? -far : way === "down" ? far : 0),
    };
  }
}
