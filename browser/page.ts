// Uses a page the way a person would.
import { Chrome } from "./chrome.ts";

const letters: Record<string, string> = { " ": "Space", Escape: "Escape", Enter: "Enter", Tab: "Tab" };
/** Where a key is on a US keyboard. */
const placeOf = (key: string) => letters[key] ?? `${/\d/.test(key) ? "Digit" : "Key"}${key.toUpperCase()}`;
const held = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
type Held = keyof typeof held;

interface Window {
  readonly width: number;
  readonly height: number;
  readonly density?: number;
}

export class Page {
  /** Errors, and files that didn't arrive. */
  readonly wrong: readonly string[];
  readonly #chrome: Chrome;
  readonly #session: string;
  /** How many dots the screen has for each one the page asks for, across and down. */
  readonly #density: number;

  private constructor(chrome: Chrome, session: string, density: number, wrong: string[]) {
    this.#chrome = chrome;
    this.#session = session;
    this.#density = density;
    this.wrong = wrong;
  }

  static async open(chrome: Chrome, url: string, { width, height, density = 1 }: Window): Promise<Page> {
    const wrong: string[] = [];
    const session = await chrome.open((method, params) => {
      if (method === "Runtime.exceptionThrown") {
        const { text, exception } = params.exceptionDetails;
        wrong.push(exception?.description ?? text);
      } else if (method === "Log.entryAdded" && params.entry.level === "error") {
        wrong.push(`${params.entry.text} ${params.entry.url ?? ""}`);
      } else if (method === "Runtime.consoleAPICalled" && params.type === "error") {
        wrong.push(
          params.args.map((each: { value?: unknown; description?: string }) => each.value ?? each.description)
            .join(" "),
        );
      }
    });
    const page = new Page(chrome, session, density, wrong);
    for (const each of ["Runtime", "Log", "Page"]) await page.send(`${each}.enable`);
    await page.size(width, height);
    await page.go(url);
    return page;
  }

  // deno-lint-ignore no-explicit-any
  send(method: string, params?: object): Promise<any> {
    return this.#chrome.send(method, params, this.#session);
  }

  /** Open another page beside this one, the way you'd have two windows open. */
  beside(url: string, window: Window = { width: 800, height: 600 }): Promise<Page> {
    return Page.open(this.#chrome, url, window);
  }

  async go(url: string) {
    await this.send("Page.navigate", { url });
    await this.until(
      "document.readyState === 'complete' && location.href !== 'about:blank'",
      "the page to load",
    );
  }

  async reload() {
    await this.ask("window.before = true");
    await this.send("Page.reload");
    await this.until("!window.before && document.readyState === 'complete'", "the page to load again");
  }

  async size(width: number, height: number) {
    const mobile = width < 768;
    const how = { width, height, deviceScaleFactor: this.#density, mobile };
    await this.send("Emulation.setDeviceMetricsOverride", how);
    await this.send("Emulation.setTouchEmulationEnabled", { enabled: mobile });
  }

  /** What some JavaScript comes to in the page. */
  // deno-lint-ignore no-explicit-any
  async ask(expression: string): Promise<any> {
    const { result, exceptionDetails } = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  async until(expression: string, what: string, seconds = 10) {
    await this.#wait(async () => await this.ask(expression) || undefined, what, seconds);
  }

  /** What's in the next file it saves with this name, once all of it is there. */
  saved(name: string): Promise<string> {
    return this.#wait(() => this.#chrome.saved(name), name, 10);
  }

  /** Look again and again until there's something to see. */
  async #wait<T>(look: () => Promise<T | undefined>, what: string, seconds: number): Promise<T> {
    for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
      const seen = await look();
      if (seen !== undefined) return seen;
      if (this.wrong.length) throw new Error(`While waiting for ${what}: ${this.wrong.join("\n")}`);
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error(`Waited ${seconds} seconds for ${what}.`);
  }

  /** Press a key. On a keyboard that isn't a US one, `code` is where it is and `key` is what's printed on it. */
  async key(key: string, { code = placeOf(key), holding = [] as Held[] } = {}) {
    const modifiers = holding.reduce((all, each) => all | held[each], 0);
    // What a key types, which for Enter is a new line. Without that it presses nothing.
    const typed = key === "Enter" ? "\r" : key.length === 1 ? key : "";
    const text = typed && !holding.length ? { text: typed } : {};
    // Chrome closes what's open over the page and scrolls by itself, and knows the keys for it by number.
    const windowsVirtualKeyCode = { Escape: 27, PageDown: 34 }[key];
    const number = windowsVirtualKeyCode ? { windowsVirtualKeyCode } : {};
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, modifiers, ...text, ...number });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers });
  }

  /** Press the mouse, and let go after this many milliseconds. A person takes about a hundred. */
  async press(x: number, y: number, held = 0) {
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      if (held && type === "mouseReleased") await new Promise((done) => setTimeout(done, held));
      await this.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
  }

  /** Move the mouse somewhere, with its button down or up. */
  async mouse(type: "mousePressed" | "mouseMoved" | "mouseReleased", x: number, y: number) {
    await this.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 });
  }

  /** Ask for less movement, as some people do, so everything is there as soon as you go to it. */
  async calm() {
    const features = [{ name: "prefers-reduced-motion", value: "reduce" }];
    await this.send("Emulation.setEmulatedMedia", { features });
  }

  /** Turn the wheel somewhere, with Ctrl held if you like, which is how a pinch on a trackpad arrives. */
  async wheel(x: number, y: number, deltaY: number, { ctrl = false } = {}) {
    const modifiers = ctrl ? 2 : 0;
    await this.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY, modifiers });
  }

  #down = 0;
  /** Where your fingers are on the glass. More than before puts the new ones down, and none lifts them all. */
  async fingers(...at: readonly { x: number; y: number }[]) {
    const type = !at.length ? "touchEnd" : at.length > this.#down ? "touchStart" : "touchMove";
    this.#down = at.length;
    await this.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at.map((each, id) => ({ ...each, id })),
    });
  }

  async tap(x: number, y: number) {
    await this.fingers({ x, y });
    await this.fingers();
  }

  /** Move a finger across the page. */
  async swipe(from: { x: number; y: number }, to: { x: number; y: number }) {
    const steps = 8;
    await this.fingers(from);
    for (let i = 1; i <= steps; i++) {
      const x = from.x + (to.x - from.x) * i / steps, y = from.y + (to.y - from.y) * i / steps;
      await this.fingers({ x, y });
    }
    await this.fingers();
  }

  /** Look at another tab, then come back. */
  async leave(meanwhile = async () => {}) {
    await this.#chrome.beside(async () => {
      await this.until("!document.hasFocus()", "another tab to be in front");
      await meanwhile();
    });
    await this.send("Page.bringToFront");
    await this.until("document.hasFocus()", "this tab to be in front again");
  }

  /** The middle of something on the page that you can see. */
  async middle(selector: string): Promise<{ x: number; y: number }> {
    const middle = await this.ask(`(() => {
      const found = document.querySelector(${JSON.stringify(selector)});
      if (!found?.checkVisibility()) return null;
      const { x, y, width, height } = found.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    })()`);
    if (!middle) throw new Error(`${selector} isn't there to press`);
    return middle;
  }
}

/** Open a page in a Chrome of its own, which goes when you're done with it. */
export async function browse(
  url: string,
  use: (page: Page) => Promise<void>,
  window: Window = { width: 1280, height: 800 },
): Promise<void> {
  const chrome = await Chrome.start();
  try {
    await use(await Page.open(chrome, url, window));
  } catch (error) {
    // This is what to put right first, so a Chrome that then won't quit is only mentioned.
    await chrome.quit().catch(console.error);
    throw error;
  }
  await chrome.quit();
}
