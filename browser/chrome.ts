// Uses a page the way a person would, in a real Chrome with nothing on screen. It talks to
// Chrome the way its own developer tools do, so there's no package to install.

const places = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

interface Answer {
  readonly id?: number;
  readonly sessionId?: string;
  readonly method?: string;
  // deno-lint-ignore no-explicit-any
  readonly params?: any;
  // deno-lint-ignore no-explicit-any
  readonly result?: any;
  readonly error?: { readonly message: string };
}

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
  readonly wrong: string[] = [];
  readonly #socket: WebSocket;
  readonly #waiting = new Map<number, PromiseWithResolvers<Answer>>();
  #session: string | undefined;
  /** How many dots the screen has for each one the page asks for, across and down. */
  #density = 1;
  /** Every page talks to Chrome on the same line, so they count together. */
  static #sent = 0;

  constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.addEventListener("message", ({ data }) => this.#hear(JSON.parse(data)));
    socket.addEventListener("close", () => {
      for (const { reject } of this.#waiting.values()) reject(new Error("Chrome closed."));
    });
  }

  #hear(answer: Answer) {
    if (answer.id !== undefined) {
      this.#waiting.get(answer.id)?.resolve(answer);
      this.#waiting.delete(answer.id);
      return;
    }
    if (answer.sessionId !== this.#session) return;
    const { method, params } = answer;
    if (method === "Runtime.exceptionThrown") {
      const { text, exception } = params.exceptionDetails;
      this.wrong.push(exception?.description ?? text);
    } else if (method === "Log.entryAdded" && params.entry.level === "error") {
      this.wrong.push(`${params.entry.text} ${params.entry.url ?? ""}`);
    } else if (method === "Runtime.consoleAPICalled" && params.type === "error") {
      this.wrong.push(
        params.args.map((each: { value?: unknown; description?: string }) => each.value ?? each.description)
          .join(" "),
      );
    }
  }

  // deno-lint-ignore no-explicit-any
  async send(method: string, params: object = {}): Promise<any> {
    if (this.#socket.readyState !== WebSocket.OPEN) throw new Error("Chrome closed.");
    const id = ++Page.#sent, waiting = Promise.withResolvers<Answer>();
    this.#waiting.set(id, waiting);
    this.#socket.send(JSON.stringify({ id, method, params, sessionId: this.#session }));
    const { result, error } = await waiting.promise;
    if (error) throw new Error(`${method}: ${error.message}`);
    return result;
  }

  /** Open a page in a window of its own. */
  async start(url: string, { width, height, density = 1 }: Window) {
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank", newWindow: true });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    this.#session = sessionId;
    this.#density = density;
    for (const each of ["Runtime", "Log", "Page"]) await this.send(`${each}.enable`);
    await this.size(width, height);
    await this.go(url);
  }

  /** Open another page beside this one, the way you'd have two windows open. */
  async beside(url: string, window: Window = { width: 800, height: 600 }): Promise<Page> {
    const page = new Page(this.#socket);
    await page.start(url, window);
    return page;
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
    for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
      if (await this.ask(expression)) return;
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
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank" });
    await this.send("Target.activateTarget", { targetId });
    await this.until("!document.hasFocus()", "another tab to be in front");
    await meanwhile();
    await this.send("Target.closeTarget", { targetId });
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
  const chrome = Deno.env.get("CHROME") ?? places.find((each) => {
    try {
      return Deno.statSync(each).isFile;
    } catch {
      return false;
    }
  });
  if (!chrome) throw new Error("Couldn't find Chrome. Set CHROME to where it is.");
  const home = await Deno.makeTempDir({ prefix: "aster-chrome-" });
  try {
    await run(chrome, home, async (socket) => {
      const page = new Page(socket);
      await page.start(url, window);
      await use(page);
    });
  } finally {
    await Deno.remove(home, { recursive: true }).catch(() => {});
  }
}

/** How long Chrome has to start. A machine that has never run it can need more than twenty seconds. */
const STARTING = 60_000;

/** Somebody's computer has a mouse. One that only runs tests may not, and then a page is told there's only touch. */
const mouse =
  "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4";

/** Start Chrome, talk to it, and see that it's gone afterwards however that went. */
async function run(chrome: string, home: string, use: (socket: WebSocket) => Promise<void>): Promise<void> {
  const running = new Deno.Command(chrome, {
    args: [
      "--headless=new",
      "--mute-audio",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      mouse,
      "--remote-debugging-port=0",
      `--user-data-dir=${home}`,
      "about:blank",
    ],
    stdin: "null",
    stdout: "null",
    stderr: "piped",
  }).spawn();
  const stop = () => {
    try {
      running.kill();
    } catch {
      // It had already gone.
    }
  };
  const said = running.stderr.pipeThrough(new TextDecoderStream()).getReader();
  const late = setTimeout(() => {
    stop();
    said.cancel();
  }, STARTING);
  try {
    let text = "", address: string | undefined;
    while (!(address = text.match(/DevTools listening on (ws:\S+)/)?.[1])) {
      const { value, done } = await said.read();
      if (done) throw new Error(`Chrome didn't start. ${text}`);
      text += value;
    }
    const socket = new WebSocket(address), ready = Promise.withResolvers<void>();
    socket.onopen = () => ready.resolve();
    socket.onerror = () => ready.reject(new Error("Couldn't talk to Chrome."));
    await ready.promise;
    clearTimeout(late);
    await use(socket);
    const closed = new Promise((done) => socket.addEventListener("close", done));
    socket.close();
    await closed;
  } finally {
    clearTimeout(late);
    await said.cancel();
    stop();
    await running.status;
  }
}
