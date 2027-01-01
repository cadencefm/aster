// When to draw. Nothing is drawn until something changes, and then it goes on for as
// long as anything moves.

/** How many frames in a row can fail before you're told. */
const TRIES = 20;
/** The longest anything moves on at once, in seconds, however late a frame is. */
const LONGEST = 0.05;

export class Frames {
  readonly #draw: (seconds: number, stale: boolean) => boolean;
  readonly #stuck: () => void;
  #before = performance.now();
  #awake = false;
  #stale = true;
  /** How many have failed in a row. */
  #failed = 0;

  /**
   * `draw` hears how long it has been, and whether anything has changed since the last one or it's only time
   * that has passed. It says whether there's more to come. `stuck` hears when it keeps failing.
   */
  constructor(draw: (seconds: number, stale: boolean) => boolean, stuck: () => void) {
    this.#draw = draw;
    this.#stuck = stuck;
  }

  /** Something has changed. */
  refresh(): void {
    this.#stale = true;
    if (this.#awake) return;
    this.#before = performance.now();
    this.#soon();
  }

  #soon(): void {
    this.#awake = true;
    requestAnimationFrame((now) => {
      try {
        if (this.#next(now)) this.#soon();
        else this.#awake = false;
        this.#failed = 0;
      } catch (error) {
        this.#again(error);
      }
    });
  }

  #next(now: number): boolean {
    // A slow computer can say a frame began before we asked for it, and nothing should move backwards.
    const seconds = Math.min(LONGEST, Math.max(0, (now - this.#before) / 1000)), stale = this.#stale;
    this.#before = now;
    this.#stale = false;
    const more = this.#draw(seconds, stale);
    return more || this.#stale;
  }

  /** One bad frame doesn't take the rest with it. If they keep failing, say so, and try less often. */
  #again(error: unknown): void {
    this.#stale = true;
    if (++this.#failed === 1) reportError(error);
    if (this.#failed === TRIES) this.#stuck();
    if (this.#failed < TRIES) this.#soon();
    else setTimeout(() => this.#soon(), 250);
  }
}
