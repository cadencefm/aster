// A canvas with nothing on it. It writes down what it's asked for, and refuses what a real one refuses.
import type { Point, Ring } from "../web/sky/ring.ts";

export class Sheet {
  /** Everything asked of it, in order. */
  asked: string[] = [];
  /** Go wrong once this much has been asked. */
  patience = Infinity;

  #ask(what: string): void {
    if (this.asked.length >= this.patience) throw new Error("This sheet is spoilt.");
    this.asked.push(what);
  }

  get element(): HTMLCanvasElement {
    const set: Record<string, unknown> = { canvas: { width: 0, height: 0 } };
    const gradient = (...all: number[]) => {
      if (!all.every(Number.isFinite)) throw new TypeError(`a gradient from ${all}`);
      return { addColorStop: (...stop: unknown[]) => this.#ask(`stop ${stop}`) };
    };
    const does: Record<string, (...all: number[]) => unknown> = {
      measureText: (text) => ({ width: String(text).length * 7 }),
      createLinearGradient: gradient,
      createRadialGradient: (...all) => {
        if (all[2]! < 0 || all[5]! < 0) throw new RangeError(`a gradient as wide as ${all[2]} and ${all[5]}`);
        return gradient(...all);
      },
      arc: (_x, _y, r) => {
        if (r! < 0) throw new RangeError(`a circle as wide as ${r}`);
      },
    };
    const context = new Proxy(set, {
      get: (_, name: string) =>
        name in set ? set[name] : (...all: number[]) => {
          this.#ask(`${name} ${all}`);
          return does[name]?.(...all);
        },
      set: (_, name: string, value) => {
        this.#ask(`${name} = ${value}`);
        return true;
      },
    });
    return { getContext: () => context } as unknown as HTMLCanvasElement;
  }

  /** The words on it, where the middle of each is, and how faint. They're 7 wide for each letter. */
  get words(): { text: string; x: number; y: number; wide: number; light: number }[] {
    const before: { light: number; left: number; top: number }[] = [];
    let now = { light: 1, left: 0, top: 0 };
    return this.asked.flatMap((each) => {
      const [what, rest] = each.split(/ (?:= )?(.*)/);
      if (what === "save") before.push(now);
      else if (what === "restore") now = before.pop() ?? now;
      else if (what === "globalAlpha") now = { ...now, light: Number(rest) };
      else if (what === "translate") {
        const [right, down] = rest!.split(",").map(Number);
        now = { ...now, left: now.left + right!, top: now.top + down! };
      }
      const [, text, x, y] = /^fillText (.*),([^,]+),([^,]+)$/.exec(each) ?? [];
      return text
        ? [{ text, x: now.left + Number(x), y: now.top + Number(y), wide: text.length * 7, light: now.light }]
        : [];
    });
  }
  /** Every point a line on it goes through. */
  get lines(): Point[] {
    return this.asked.flatMap((each) => {
      const [, x, y] = /^lineTo ([^,]+),([^,]+)$/.exec(each) ?? [];
      return y ? [{ x: Number(x), y: Number(y) }] : [];
    });
  }
  /** Each line drawn on it in a colour, however faint, as the points it goes through. */
  strokes(hex: string): Point[][] {
    let paths: Point[][] = [], colour = "";
    return this.asked.flatMap((each) => {
      const [what, rest] = each.split(/ (?:= )?(.*)/), [x, y] = (rest ?? "").split(",").map(Number);
      if (what === "beginPath") paths = [];
      else if (what === "moveTo") paths.push([{ x: x!, y: y! }]);
      else if (what === "lineTo") paths.at(-1)?.push({ x: x!, y: y! });
      else if (what === "strokeStyle") colour = rest!;
      return what === "stroke" && colour.startsWith(hex) ? paths : [];
    });
  }
  /** The circles on it, big and small. */
  get circles(): Ring[] {
    return this.asked.flatMap((each) => {
      const [, x, y, r] = /^arc ([^,]+),([^,]+),([^,]+),0,/.exec(each) ?? [];
      return r ? [{ x: Number(x), y: Number(y), r: Number(r) }] : [];
    });
  }
  /** Whether some words are on it. */
  says(text: string): boolean {
    return this.asked.some((each) => each.startsWith(`fillText ${text},`));
  }
}
