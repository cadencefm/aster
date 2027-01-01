// Knowing when something that comes in many small pieces is over, like one turn of a wheel.

/** Over once nothing has come for a while. */
export class Settling {
  readonly #after: number;
  readonly #over: () => void;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(after: number, over: () => void) {
    this.#after = after;
    this.#over = over;
  }

  /** Whether there may be more to come. */
  get going(): boolean {
    return this.#timer !== undefined;
  }

  /** Another piece of it came. */
  more(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.now(), this.#after);
  }

  /** It's over already. */
  now(): void {
    this.stop();
    this.#over();
  }

  /** Forget it, without doing what comes at the end. */
  stop(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
  }
}

/** How long a scroll rests before it's over, in milliseconds. */
export const SCROLL_RESTS = 250;
