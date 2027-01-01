// The page: what its buttons and keys do, and when everything on it is drawn.
import { Desk } from "./desk/desk.ts";
import { Shelf } from "./desk/shelf.ts";
import { Bar } from "./page/bar.ts";
import { Frames } from "./page/frames.ts";
import { Doing } from "./page/doing.ts";
import { help } from "./page/help.ts";
import { Keyboard, listen } from "./page/keys.ts";
import { Keybed } from "./page/keybed.ts";
import { Midi } from "./page/midi.ts";
import { Panel } from "./page/panel.ts";
import { pinches } from "./page/pinches.ts";
import { Points } from "./page/points.ts";
import { controls } from "./sky/controls.ts";
import { Dials } from "./sky/dials.ts";
import { night, Painter } from "./sky/draw.ts";
import { Hands } from "./sky/hands.ts";
import { Layout } from "./sky/layout.ts";
import { Loudness } from "./sky/loudness.ts";
import { type Moment, nowhere } from "./sky/look.ts";
import type { Song } from "./song/model.ts";
import { triggers } from "./song/triggers.ts";
import { byItself, heads, isOnePart, visitAt } from "./song/playing.ts";
import { Player } from "./sound/player.ts";
import { Fields } from "./page/fields.ts";
import { Recordings } from "./page/recordings.ts";
import { Songs } from "./page/songs.ts";
import { by } from "./page/elements.ts";

/** What stays on the screen until you've dealt with it. Where it's in front of the sky, the sky makes room. */
const staying = ["unkept", "loud"];

class App {
  readonly #sky = by("sky", HTMLCanvasElement);
  readonly #layout = new Layout(matchMedia("(prefers-reduced-motion: reduce)"));
  readonly #player = new Player(() => this.#refresh(), (why) => this.#say(why));
  readonly #shelf = Shelf.ofBrowser();
  readonly #desk = new Desk(this.#shelf, this.#layout, this.#player, {
    leaving: () => this.#fields.leave(),
    changed: (another) => {
      if (another) this.#loudness.forget();
      this.#songs.refresh();
    },
    say: (message) => this.#say(message),
    refresh: () => this.#refresh(),
  });
  readonly #hands = new Hands(this.#sky, this.#desk);
  readonly #fields = new Fields(() => this.#desk.book.song, (change) => this.#desk.keep(change));
  readonly #dials = new Dials(by("dials"), {
    free: () => !this.#hands.busy,
    controls: () => controls(this.#desk.book.song, this.#desk.look),
    begin: (left) => this.#desk.book.draft(left),
  });
  readonly #loudness = new Loudness();
  readonly #songs = new Songs(this.#desk.book, (message) => this.#say(message));
  readonly #bar = new Bar(this.#desk, this.#player, this.#loudness);
  readonly #points = new Points(this.#desk, this.#hands);
  readonly #keyboard = new Keyboard(() => this.#refresh());
  readonly #panel = new Panel(this.#desk, this.#fields, this.#dials, this.#keyboard);
  readonly #keybed = new Keybed(
    this.#desk,
    new Midi(this.#desk.piano, this.#shelf, () => this.#refresh()),
  );
  readonly #painter = new Painter(this.#sky);
  readonly #frames = new Frames(
    (seconds, stale) => this.#frame(seconds, stale),
    () => this.#say("The picture is stuck, but your song is still here. Try undo, or save it to a file."),
  );
  #hush: ReturnType<typeof setTimeout> | undefined;

  /** What each button does, and the key for it. */
  readonly #doing = new Doing(this.#desk, {
    play: () => this.#desk.listening.toggle(),
    alone: () => this.#desk.listening.alone()?.act(),
    take: () => this.#desk.take(),
    back: () => this.#desk.back(),
    fit: () => this.#desk.fit(),
    name: () => this.#name(),
    piano: () => this.#keybed.toggle(),
    undo: () => this.#desk.undo(),
    redo: () => this.#desk.redo(),
    all: () => this.#desk.chooseAll(),
  });

  start(): void {
    const { book } = this.#desk;
    this.#buttons();
    listen({
      doing: this.#doing,
      desk: this.#desk,
      fields: this.#fields,
      hands: this.#hands,
      dials: this.#dials,
      keyboard: this.#keyboard,
    });
    pinches(this.#sky, this.#hands);
    help();
    new Recordings(book, (message) => this.#say(message));
    addEventListener("resize", () => this.#resize());
    // If the browser stopped the music, it goes on when you come back or touch anything. A button does what it
    // says once you let go and it's clicked. If the music went on before that, Play would stop it again.
    const resume = ({ type, target }: Event) => {
      const early = type !== "click" && target instanceof Element && target.closest("button");
      if (!early && !document.hidden) this.#player.tryResume();
    };
    for (const each of ["visibilitychange", "pageshow", "pointerup", "click", "keydown"]) {
      addEventListener(each, resume, true);
    }
    addEventListener("storage", () => {
      book.follow();
      this.#songs.refresh();
    });
    addEventListener("visibilitychange", () => {
      if (document.hidden) this.#desk.leave();
    });
    this.#resize();
    const sizes = new ResizeObserver(() => this.#stage());
    for (const each of ["room", "whole", ...staying]) sizes.observe(by(each));
    book.restore();
  }

  #buttons(): void {
    // Pressing a button doesn't leave you on it, so it stays unlit when you go on with the keys.
    addEventListener("mousedown", (event) => {
      if (!(event.target instanceof Element && event.target.closest("button"))) return;
      event.preventDefault();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
  }

  /** Type a new name for the ring you're at, or for the song when you aren't at one. */
  #name(): void {
    // You may have only just got here, and the next key you press is the first letter.
    this.#panel.show();
    if (this.#desk.look.near) return this.#fields.over("name");
    by("files").showPopover();
    this.#fields.over("song-name");
  }

  #say(message: string): void {
    const line = by("message");
    line.textContent = message;
    clearTimeout(this.#hush);
    // A long one takes longer to read.
    this.#hush = setTimeout(() => line.textContent = "", Math.max(5200, 80 * message.length));
  }

  #refresh(): void {
    this.#frames.refresh();
  }

  // ---- Every frame --------------------------------------------------------

  #resize(): void {
    const density = Math.min(devicePixelRatio || 1, 2);
    this.#painter.resize(innerWidth, innerHeight, density);
    night(by("night", HTMLCanvasElement), innerWidth, innerHeight, density);
    this.#stage();
  }

  /** Give the sky the room the page leaves for it. */
  #stage(): void {
    const room = by("room").getBoundingClientRect();
    // One in a corner leaves the middle clear.
    const over = staying.map((each) => by(each).getBoundingClientRect())
      .filter(({ left, right }) => left < innerWidth / 2 && right > innerWidth / 2);
    const under = Math.max(0, ...over.map(({ bottom }) => bottom + 8));
    this.#layout.resize({
      width: innerWidth,
      height: innerHeight,
      top: Math.max(room.top, under),
      bottom: innerHeight - room.bottom,
      under: innerHeight - by("whole").getBoundingClientRect().bottom,
      side: room.left,
      lined: this.#points.lined,
    });
    this.#refresh();
  }

  /** Draw everything as it is now, and say whether there's more to come. */
  #frame(seconds: number, stale: boolean): boolean {
    const { look, book: { song } } = this.#desk, layout = this.#layout, player = this.#player;
    // Trying a choice leaves everything where it is.
    const still = layout.advance(look.offer?.draft.from ?? song, look.carried, seconds, look.visit);
    this.#sky.ariaBusy = String(!still);
    this.#desk.follow();
    const moment = this.#moment(song, seconds);
    if (stale) {
      this.#bar.show(song);
      this.#panel.show();
      this.#keybed.show();
      this.#doing.show();
    }
    this.#points.show();
    this.#bar.follow(song);
    // The picture comes last, so if it goes wrong the buttons still say what's true.
    this.#painter.draw({ song, look, layout, moment });
    return player.going || player.ringing || !still || this.#loudness.moving;
  }

  /** What the music is doing as this frame is drawn. */
  #moment(song: Song, seconds: number): Moment {
    const player = this.#player, loudness = this.#loudness;
    const { going, what, position, steps, loop, played } = player;
    const heard = player.take(), turn = player.whole && steps ? position / steps % 1 : null;
    loudness.hear(heard, seconds, song);
    if (going && what === "song" && turn !== null) loudness.mark(turn, steps, heard.main);
    const written = going ? heads(song, what, position) : { all: nowhere, struck: nowhere };
    const parts = isOnePart(what)
      ? byItself(song, what).section?.parts.filter(({ silent }) => !silent)
      : null;
    return {
      playing: going,
      turn,
      spot: visitAt(song, what, position),
      parts: parts ? new Set(parts.map(({ id }) => id)) : null,
      heads: written.all,
      struck: written.struck,
      sounding: player.sounding,
      begins: (near) => going ? triggers(song, what, { position, steps, loop, played }, near) : [],
      lifts: player.lifts,
      loud: loudness.strips,
      presses: loudness.presses,
      main: Math.max(loudness.main.left, loudness.main.right),
      round: loudness.round,
    };
  }
}

new App().start();
