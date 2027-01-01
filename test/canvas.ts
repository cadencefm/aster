// A canvas with nothing on it. It writes down what it's asked for, and refuses what a real one refuses.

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
    const before: number[] = [];
    let light = 1;
    return this.asked.flatMap((each) => {
      if (each.startsWith("save ")) before.push(light);
      else if (each.startsWith("restore ")) light = before.pop() ?? 1;
      else if (each.startsWith("globalAlpha = ")) light = Number(each.slice(14));
      const [, text, x, y] = /^fillText (.*),([^,]+),([^,]+)$/.exec(each) ?? [];
      return text ? [{ text, x: Number(x), y: Number(y), wide: text.length * 7, light }] : [];
    });
  }
  /** Whether some words are on it. */
  says(text: string): boolean {
    return this.asked.some((each) => each.startsWith(`fillText ${text},`));
  }
}
