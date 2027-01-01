// A pinch on a trackpad. Wherever on the page it is, it's for the sky. If the browser made the page bigger
// instead, nothing in the sky could make it smaller again.
import type { Hands } from "../sky/hands.ts";
import { helping } from "./help.ts";

/** How Safari says it. `scale` is how far apart the fingers are, next to where they began. */
interface Pinch extends Event {
  readonly scale: number;
  readonly clientX: number;
  readonly clientY: number;
}
const isPinch = (event: Event): event is Pinch =>
  "scale" in event && "clientX" in event && "clientY" in event;

/** Listen for pinches for as long as the page is open. */
export function pinches(sky: HTMLCanvasElement, hands: Hands): void {
  // Other browsers say it's a wheel, turned with Ctrl held. The sky hears about its own.
  addEventListener("wheel", (event) => {
    if (!event.ctrlKey || event.target === sky) return;
    if (helping()) event.preventDefault();
    else hands.wheel(event);
  }, { passive: false });
  // Fingers on a screen make these too, wherever they are. The sky follows its own one by one, and on the keys
  // two fingers are two notes.
  let fingers = 0;
  for (const each of ["touchstart", "touchend", "touchcancel"] as const) {
    addEventListener(each, ({ touches }) => fingers = touches.length, { capture: true, passive: true });
  }
  let scale = 1;
  const pinch = (event: Event) => {
    event.preventDefault();
    if (fingers || !isPinch(event) || helping()) return;
    if (event.type === "gesturechange") hands.pinch(event.scale / scale, event);
    scale = event.scale;
  };
  addEventListener("gesturestart", pinch, { passive: false });
  addEventListener("gesturechange", pinch, { passive: false });
}
