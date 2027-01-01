// Windows to try things in, and the room the page leaves for the sky in each. A test of the page holds
// style.css to these, so a quick test sees the same window you would.
import type { Stage } from "../web/sky/layout.ts";

const upright = { top: 96, bottom: 238, under: 84, side: 0, lined: true };
const sideways = { top: 54, bottom: 14, under: 14, side: 210, lined: true };
const roomy = { top: 64, bottom: 112, under: 112, side: 0, lined: false };

/** A phone held either way, with the browser's own bars showing, and a computer zoomed in until it's as small. */
export const phones = {
  upright: { width: 390, height: 664, ...upright },
  tall: { width: 390, height: 844, ...upright },
  small: { width: 375, height: 548, ...upright },
  smallest: { width: 320, height: 568, ...upright },
  sideways: { width: 750, height: 340, ...sideways },
  zoomed: { width: 640, height: 400, ...sideways },
  doubled: { width: 960, height: 470, ...sideways },
} satisfies Record<string, Stage>;

export const computers = {
  small: { width: 1024, height: 700, ...roomy },
  short: { width: 1440, height: 500, ...roomy },
  laptop: { width: 1366, height: 650, ...roomy },
  usual: { width: 1280, height: 720, ...roomy },
  large: { width: 1440, height: 900, ...roomy },
  huge: { width: 1920, height: 1080, ...roomy },
} satisfies Record<string, Stage>;
