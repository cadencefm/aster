// A real Chrome with nothing on screen, from when it starts until it's gone with everything it kept. It's told
// what to do the way its own developer tools tell it, so there's no package to install.
import { type ChildProcess, spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";

const places = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

/** How long Chrome has to start. A machine that has never run it can need more than twenty seconds. */
const STARTING = 60_000;

/** How long Chrome has to quit. It takes a moment, and longer when the computer is busy. */
const QUITTING = 20_000;

/** How much to remember of what Chrome says, in letters. The end of it is what says why it stopped. */
const SAID = 2000;

/** Somebody's computer has a mouse. One that only runs tests may not, and then a page is told there's only touch. */
const mouse =
  "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4";

// deno-lint-ignore no-explicit-any
type Said = any;

/** An answer to what we sent, or news of something that happened. */
interface Message {
  readonly id?: number;
  /** Which page it's from. Without one, it's from Chrome itself. */
  readonly sessionId?: string;
  readonly method?: string;
  readonly params?: Said;
  readonly result?: Said;
  readonly error?: { readonly message: string };
}

/** Something a page is saving, or has. */
interface Save {
  readonly name: string;
  /** Whether all of it is there. */
  readonly whole: boolean;
}

export class Chrome {
  readonly #running: ChildProcess;
  /** The folder for everything it keeps, and for what its pages save. */
  readonly #home: string;
  readonly #to: Writable;
  readonly #gone: Promise<void>;
  /** The last of what it has said. */
  #said = "";
  /** Why it had to be stopped, if it did. */
  #stopped: string | undefined;
  #here = true;
  #sent = 0;
  readonly #waiting = new Map<number, PromiseWithResolvers<Said>>();
  /** Who hears what happens in each page. */
  readonly #pages = new Map<string, (method: string, params: Said) => void>();
  /** The profile its pages are in. Nothing that's in it outlives it, not even what a page is in the middle of. */
  #profile: string | undefined;
  /** What its pages have saved and nobody has asked for yet, by what Chrome calls each. */
  readonly #saves = new Map<string, Save>();

  private constructor(home: string) {
    const own = Deno.env.get("CHROME"),
      program = (own === undefined ? places : [own]).find((each) => {
        try {
          return Deno.statSync(each).isFile;
        } catch {
          return false;
        }
      });
    if (!program) throw new Error("Couldn't find Chrome. Set CHROME to where it is.");
    this.#home = home;
    // The shell outlives us if we're interrupted, so it's what clears up.
    this.#running = spawn("/bin/sh", [
      "-c",
      '"$@"; rm -rf "$0"',
      home,
      program,
      "--headless=new",
      "--mute-audio",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      // Looking for updates to its own parts leaves a folder behind each time.
      "--disable-component-update",
      mouse,
      // When nobody holds the other end of this any more, Chrome quits by itself. So it goes however we do.
      "--remote-debugging-pipe",
      `--user-data-dir=${home}`,
      "about:blank",
    ], { detached: true, stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
    const [, , says, to, from] = this.#running.stdio as unknown as [null, null, Readable, Writable, Readable];
    this.#to = to;
    // If it has gone there's nobody to tell. Whoever is waiting for an answer hears that it has.
    to.on("error", () => {});
    // Chrome stops and waits when nobody reads what it says.
    says.setEncoding("utf8").on("data", (text: string) => this.#said = (this.#said + text).slice(-SAID));
    let message = "";
    from.setEncoding("utf8").on("data", (text: string) => {
      const [end, ...more] = text.split("\0");
      message += end;
      for (const next of more) {
        this.#hear(JSON.parse(message));
        message = next;
      }
    });
    this.#gone = new Promise((gone) => {
      const end = () => {
        this.#here = false;
        for (const each of [says, to, from]) each.destroy();
        for (const { reject } of this.#waiting.values()) reject(this.#over());
        this.#waiting.clear();
        gone();
      };
      this.#running.once("exit", end);
    });
  }

  static async start(): Promise<Chrome> {
    const home = await Deno.makeTempDir({ prefix: "aster-chrome-" });
    let chrome: Chrome | undefined;
    try {
      chrome = new Chrome(home);
      const starting = chrome, late = setTimeout(() => starting.#stop("start", STARTING), STARTING);
      try {
        await chrome.#settle();
      } finally {
        clearTimeout(late);
      }
      return chrome;
    } catch (error) {
      await (chrome?.quit() ?? Deno.remove(home)).catch(console.error);
      throw error;
    }
  }

  /** Get ready for pages. */
  async #settle(): Promise<void> {
    const { browserContextId } = await this.send("Target.createBrowserContext", { disposeOnDetach: true });
    this.#profile = browserContextId;
    // Anywhere else, what a page saves would stay there, and Chrome might wait for somebody to let it.
    await this.send("Browser.setDownloadBehavior", {
      browserContextId,
      behavior: "allowAndName",
      downloadPath: this.#home,
      eventsEnabled: true,
    });
  }

  #hear({ id, sessionId, method, params, result, error }: Message): void {
    if (id !== undefined) {
      const waiting = this.#waiting.get(id);
      this.#waiting.delete(id);
      if (error) waiting?.reject(new Error(error.message));
      else waiting?.resolve(result);
    } else if (sessionId !== undefined) this.#pages.get(sessionId)?.(method!, params);
    else if (method === "Browser.downloadWillBegin") {
      this.#saves.set(params.guid, { name: params.suggestedFilename, whole: false });
    } else if (method === "Browser.downloadProgress" && params.state === "completed") {
      const save = this.#saves.get(params.guid);
      if (save) this.#saves.set(params.guid, { ...save, whole: true });
    }
  }

  /** Have Chrome do something, or one of its pages. */
  async send(method: string, params: object = {}, sessionId?: string): Promise<Said> {
    if (!this.#here) throw this.#over();
    const id = ++this.#sent, waiting = Promise.withResolvers<Said>();
    this.#waiting.set(id, waiting);
    this.#to.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    try {
      return await waiting.promise;
    } catch (error) {
      throw new Error(`${method}: ${(error as Error).message}`);
    }
  }

  /** Open an empty page in a window of its own, and hear what happens in it. It gives what to call the page. */
  async open(heard: (method: string, params: Said) => void): Promise<string> {
    const targetId = await this.#tab(true);
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    this.#pages.set(sessionId, heard);
    return sessionId;
  }

  /** Have an empty tab in front, beside the last page that was in front, for as long as something takes. */
  async beside(meanwhile: () => Promise<void>): Promise<void> {
    const targetId = await this.#tab(false);
    await this.send("Target.activateTarget", { targetId });
    await meanwhile();
    await this.send("Target.closeTarget", { targetId });
  }

  async #tab(newWindow: boolean): Promise<string> {
    const where = { url: "about:blank", newWindow, browserContextId: this.#profile };
    return (await this.send("Target.createTarget", where)).targetId;
  }

  /** What's in the next file that was saved with this name, once all of it is there. Each is only given once. */
  async saved(name: string): Promise<string | undefined> {
    const [id] = [...this.#saves].find(([, save]) => save.name === name && save.whole) ?? [];
    if (id === undefined) return undefined;
    this.#saves.delete(id);
    return await Deno.readTextFile(`${this.#home}/${id}`);
  }

  /** Chrome won't quit while a page is saving something, so its pages go first. */
  async #close(): Promise<void> {
    if (this.#profile) await this.send("Target.disposeBrowserContext", { browserContextId: this.#profile });
    await this.send("Browser.close");
  }

  /**
   * Have Chrome quit, and wait until it has gone with everything it kept. If it's stopped while it plays something,
   * the computer can go on holding the sound open for it. Enough of those, and nothing else gets to play without
   * clicking.
   */
  async quit(): Promise<void> {
    let stuck = false;
    const late = setTimeout(() => {
      stuck = true;
      this.#stop("quit", QUITTING);
    }, QUITTING);
    await this.#close().catch(() => {
      // It had gone already, or it goes before it has answered.
    });
    await this.#gone;
    clearTimeout(late);
    // That stopped the shell as well, so there's nobody else to clear up.
    if (this.#stopped) await Deno.remove(this.#home, { recursive: true });
    if (stuck) throw this.#over();
  }

  #stop(what: string, after: number): void {
    this.#stopped = `It didn't ${what} in ${after / 1000} seconds, so it was stopped.`;
    Deno.kill(-this.#running.pid!, "SIGKILL");
  }

  #over(): Error {
    const last = this.#said.trim();
    return new Error(
      ["Chrome has gone.", this.#stopped, last && `The last it said was:\n${last}`].filter(Boolean).join(" "),
    );
  }
}
