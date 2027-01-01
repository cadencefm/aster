// Puts the desk together: the song, the sound, the sky and the page round them.
import { Book } from "./book.ts";
import type { Desk } from "./desk.ts";
import { Shelf } from "./shelf.ts";
import { compass, strum, takeAway } from "./sky/compass.ts";
import { choose, isWritten, leading, nothing, source } from "./sky/chosen.ts";
import { controls } from "./sky/controls.ts";
import { Dials } from "./sky/dials.ts";
import { night, Painter } from "./sky/draw.ts";
import { opposite, type Way } from "./sky/fan.ts";
import { Hands } from "./sky/hands.ts";
import { Layout } from "./sky/layout.ts";
import { Loudness } from "./sky/loudness.ts";
import { blank, colour, kindName, type Look, nowhere, type Offer } from "./sky/look.ts";
import { between, type Point } from "./sky/ring.ts";
import { CORE } from "./sky/seats.ts";
import { sample, sounding, voiceOf } from "./sky/workshop.ts";
import { goingThrough } from "./song/effects.ts";
import { alter, emptySong, heardAs, type Made, NEW } from "./song/edit.ts";
import { firstLight } from "./song/example.ts";
import { read, write } from "./song/file.ts";
import { unused } from "./song/things.ts";
import {
  find,
  get,
  type Id,
  isEffect,
  isMaking,
  isMaterial,
  isVoicing,
  type Phrase,
  sectionOn,
  type Song,
  soundsOf,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  stretchAt,
  type Strip,
  users,
} from "./song/model.ts";
import { isPart } from "./song/making.ts";
import { canRemove, heardOn, sendersTo, stripAround, stripOf } from "./song/mixing.ts";
import { scales, tonicName } from "./song/pitch.ts";
import { lifts } from "./song/shape.ts";
import { triggers } from "./song/triggers.ts";
import {
  alike,
  byItself,
  effects,
  firstThrough,
  heads,
  heardIn,
  type Playing,
  soonest,
  spotAt,
  strikes,
  usual,
} from "./song/play.ts";
import { Player } from "./sound/player.ts";
import { Fields } from "./fields.ts";
import { button, by } from "./page.ts";

/** How many frames in a row can fail before you're told. */
const TRIES = 20;

/** What a key does with ⌘ or Ctrl. It goes by the letter, which isn't in the same place on every keyboard. */
function shortcut({ key, code, ctrlKey, metaKey, shiftKey, altKey }: KeyboardEvent) {
  // Ctrl and Alt together is how Windows says AltGr, which types another letter.
  if (altKey) return null;
  // Greek and Russian keyboards, among others, type letters of their own and have ours where a US one does.
  const ours = key.charCodeAt(0) < 128, letter = (ours ? key : code.replace("Key", "")).toLowerCase();
  if (letter === "a") return "all";
  if (letter === "z") return shiftKey ? "redo" : "undo";
  return letter === "y" && ctrlKey && !metaKey && !shiftKey ? "redo" : null;
}

/** What a key does by itself. It goes by where the key is, so your left hand can stay in one place. */
const ways: Readonly<Record<string, Way>> = { KeyW: "up", KeyA: "left", KeyS: "down", KeyD: "right" };
type Does = "play" | "back" | "fit" | "take" | "alone" | "name";
const keys: Readonly<Record<string, Does>> = {
  Space: "play",
  KeyQ: "back",
  KeyE: "fit",
  KeyX: "take",
  KeyF: "alone",
  KeyR: "name",
};

/**
 * Whether a key is for the field you're in, and not for the sky. A list you pressed has done its job once
 * you've chosen, so letters go to the sky. If you came to it with Tab, they still go through its choices.
 */
function takes(field: HTMLInputElement | HTMLSelectElement, event: KeyboardEvent, pressed: boolean): boolean {
  const held = event.metaKey || event.ctrlKey, types = event.key.length === 1;
  if (event.altKey) return true;
  if (field instanceof HTMLSelectElement) return held ? !shortcut(event) : !types || !pressed;
  // None of the sky's keys can be part of a number, so they come after it. Except that one of them opens a
  // name, which would get the rest of the number if you'd only slipped.
  return field.type !== "number" || held || keys[event.code] === "name" ||
    !(event.code in ways || event.code in keys);
}

function entry(label: string, value = label): HTMLOptionElement {
  return Object.assign(document.createElement("option"), { textContent: label, value });
}

class App implements Desk {
  readonly look: Look = blank();
  readonly layout = new Layout();
  readonly player = new Player(() => this.refresh(), (message) => this.say(message));
  readonly #shelf = Shelf.ofBrowser();
  readonly book = new Book(
    this.#shelf,
    (song) => this.#changed(song),
    (message) => this.say(message),
  );
  readonly #fields = new Fields(() => this.book.song, (change) => this.keep(change));
  readonly #hands = new Hands(by<HTMLCanvasElement>("sky"), this);
  readonly #dials = new Dials(by("dials"), {
    free: () => !this.#hands.busy,
    turn: (control, value) => this.book.attempt(control.set(this.book.kept, value)),
    keep: () => this.book.keep(),
    drop: () => this.book.drop(),
  });
  readonly #painter = new Painter(by<HTMLCanvasElement>("sky"));
  /** Whether there was nothing in the sky. */
  #bare = true;
  /** Where the song you're looking at is kept. */
  #place = this.book.place;
  /** The rings you came through, so you can go back the way you came. */
  #trail: { id: Id; visit: number | null }[] = [];
  /** The key that opened the choices, while it's still down. */
  #opener: string | null = null;
  /** Whether what's playing is only a choice you're trying. */
  #trying = false;
  #before = performance.now();
  #awake = false;
  #stale = true;
  /** Whether you could hear the music in the last picture. */
  #going = false;
  /** How many frames in a row have failed. */
  #failed = 0;
  #levels = [0, 0];
  readonly #loudness = new Loudness();
  /** How many notes or hits the ring you're at had. If that changes, what you chose may have moved. */
  #count = 0;
  #hush: ReturnType<typeof setTimeout> | undefined;
  /** Set while choices are still turning past. */
  #spinning: ReturnType<typeof setTimeout> | undefined;

  start(): void {
    this.#page();
    this.#keys();
    addEventListener("resize", () => this.#resize());
    // If the browser stopped the music, it goes on when you come back or touch anything. A button does what it
    // says once you let go and it's clicked. If the music went on before that, Play would stop it again.
    const carryOn = ({ type, target }: Event) => {
      const early = type !== "click" && target instanceof Element && target.closest("button");
      if (!early && !document.hidden) this.player.carryOn();
    };
    for (const each of ["visibilitychange", "pageshow", "pointerup", "click", "keydown"]) {
      addEventListener(each, carryOn, true);
    }
    addEventListener("storage", () => {
      this.book.follow();
      this.#relist();
    });
    this.#resize();
    this.book.restore();
    if (!this.#shelf.lasts) {
      this.say("This browser won't keep songs. Save yours to a file before you close the page.");
    }
    if (!this.book.song.things.length) this.look.spot = { x: 0, y: 0 };
    this.refresh();
  }

  // ---- What the compass and the hands ask for -----------------------------

  go(id: Id | null, inside: { item?: number; visit?: number | null } = {}): void {
    const { look } = this;
    if (look.near && look.near !== id && id !== null) {
      this.#trail.push({ id: look.near, visit: look.visit });
      if (this.#trail.length > 24) this.#trail.shift();
    }
    this.layout.go(id);
    this.#arrive(id, inside);
  }

  /** You're somewhere else now, whether you pressed a ring or moved the view there yourself. */
  #arrive(id: Id | null, inside: { item?: number; visit?: number | null } = {}): void {
    const { look } = this;
    this.#fields.leave();
    this.close();
    if (id === null) this.#trail = [];
    look.near = id;
    look.item = inside.item ?? null;
    look.bar = 0;
    look.chosen = nothing;
    look.visit = inside.visit ?? null;
    look.spot = id === null && !this.book.song.things.length ? { x: 0, y: 0 } : null;
    look.hover = null;
    this.#count = this.#written(this.book.song, this.look.near) ?? 0;
    if (id === CORE) look.item ??= spotAt(this.book.song, this.player.place)?.index ?? 0;
    if (!this.player.playing) this.player.home();
    this.refresh();
  }

  get came(): Id | null {
    return this.#trail.at(-1)?.id ?? null;
  }

  back(): void {
    if (this.look.offer) return this.close();
    if (this.look.item !== null && this.look.near !== CORE) {
      this.look.item = null;
      return this.refresh();
    }
    if (this.look.chosen.notes.length) return this.#letGo();
    const from = this.#trail.pop();
    if (!from || !this.#there(from.id)) return this.#out();
    this.layout.go(from.id);
    this.#arrive(from.id, { visit: from.visit });
  }

  /** Chosen notes stay chosen, but the stretch of rim you chose may not be where they are any more. */
  #travel(way: "undo" | "redo"): void {
    this.look.chosen = { ...this.look.chosen, slice: null };
    // What was said was about the song as it is now.
    this.say("");
    this.book[way]();
  }

  #letGo(): void {
    this.look.chosen = nothing;
    this.refresh();
  }

  #chooseAll(): void {
    const { look, layout } = this, { song } = this.book;
    const thing = look.near ? find(song, look.near) : undefined;
    if (isWritten(thing) && layout.within(thing.id)) {
      look.chosen = choose(song, thing, strikes(song, thing.id));
    }
    this.refresh();
  }

  /** From a ring to the sky, then from part of the sky to all of it. */
  #out(): void {
    if (this.look.chosen.notes.length) return this.#letGo();
    if (this.look.near) return this.go(null);
    if (this.look.spot && this.book.song.things.length) this.look.spot = null;
    else this.layout.fit();
    this.refresh();
  }

  keep(change: (song: Song) => Song): void {
    this.close();
    try {
      this.book.keep(change(this.book.song));
    } catch (error) {
      this.say(error instanceof Error ? error.message : String(error));
    }
  }

  make(change: (song: Song) => Made): void {
    let made: Id | null = null;
    this.keep((song) => {
      const result = change(song);
      made = result.id;
      return result.song;
    });
    if (made) this.go(made);
  }

  hear(id: Id, pitches: readonly number[], force = 0.75, piece = 0): void {
    const sound = voiceOf(this.book.song, id);
    if (!sound) return;
    // It goes through what it would in the song.
    const { song } = this.book, thing = find(song, id);
    const way = thing && isMaterial(thing)
      ? usual(song, heardAs(song, id).id)
      : firstThrough(song, id)?.through ?? [];
    this.player.touch({
      sound,
      piece,
      pitches,
      force,
      seconds: pitches.length > 1 ? 0.9 : 0.32,
      through: effects(song, way),
      out: (stripOf(song, sound, piece) ?? stripAround(song, sound))?.id ?? "",
    });
  }

  // ---- Choices ------------------------------------------------------------

  /** Open what a key offers. Says whether there was anything to choose between. */
  #open(way: Way): boolean {
    const option = compass(this)[way];
    if (!option || !("choices" in option)) return false;
    try {
      const choices = option.choices();
      this.look.offer = { way, asks: option.asks, choices, from: this.book.kept, aim: null };
      this.look.hover = null;
      this.layout.open(way, choices.length, Math.max(0, choices.findIndex((each) => each.likely)));
    } catch (error) {
      this.say(error instanceof Error ? error.message : String(error));
    }
    this.refresh();
    return true;
  }

  consider(index: number | null): void {
    const { look, player } = this, { offer } = look;
    if (!offer || offer.aim === index) return;
    this.#hushed();
    look.offer = { ...offer, aim: index };
    const choice = index === null ? undefined : offer.choices[index];
    player.swap(() => choice ? this.book.attempt(choice.song) : this.book.drop());
    if (!choice) return;
    // What's playing already lets you hear it. Otherwise play it by itself.
    if (sounding(this, choice.shows)) return;
    if (isVoicing(find(choice.song, choice.shows)!)) return sample(this, choice.shows);
    if (player.playing || this.#empty(choice.song, choice.shows)) return;
    if (choice.item !== undefined) return strum(this, choice.shows, choice.item);
    this.#trying = true;
    // What's new is on the strip you're at, so that's what to listen to.
    const what = find(choice.song, look.near ?? "")?.kind === "strip" ? look.near! : choice.shows;
    player.alone(what, this.#from(choice.song, what));
  }

  turn(by: number, gliding = false): void {
    if (!this.look.offer) return;
    this.layout.turn(by, gliding);
    this.consider(null);
    clearTimeout(this.#spinning);
    this.#spinning = setTimeout(() => this.#rest(), 120);
    this.refresh();
  }

  /** Try the choice you've turned to. */
  #rest(): void {
    clearTimeout(this.#spinning);
    this.#spinning = undefined;
    const { facing } = this.layout;
    this.layout.face(facing);
    this.consider(facing);
    this.refresh();
  }

  decide(): void {
    if (this.#spinning !== undefined && this.look.offer?.aim === null) this.#rest();
    const { offer } = this.look, choice = offer?.choices[offer.aim ?? -1];
    if (!choice) return;
    this.#putAway();
    this.book.keep(choice.song);
    if (choice.goes) this.go(choice.goes);
    else if (choice.item !== undefined) this.look.item = choice.item;
    this.refresh();
  }

  close(): void {
    if (!this.look.offer) return;
    this.#putAway();
    this.book.drop();
    this.refresh();
  }

  #putAway(): void {
    clearTimeout(this.#spinning);
    this.#spinning = undefined;
    this.#hushed();
    this.look.offer = null;
    this.layout.fold();
  }

  /** Stop what you were trying and put the player back where it was. */
  #hushed(): void {
    if (!this.#trying) return;
    this.#trying = false;
    this.player.back();
  }

  /** With choices open, keys move the way they point: along them, out to keep one, or back in to leave. */
  #steer(way: Way): void {
    const { offer } = this.look;
    if (!offer) return;
    const { aim, choices } = offer, likely = choices.findIndex((each) => each.likely);
    if (way === opposite[offer.way]) return this.close();
    const { layout } = this, count = choices.length, on = way === "right" || way === "down" ? 1 : -1;
    if (way === offer.way && this.#spinning !== undefined) this.decide();
    else if (aim === null && layout.turns) this.consider(layout.facing);
    else if (aim === null) this.consider(likely < 0 ? Math.floor((count - 1) / 2) : likely);
    else if (way === offer.way) this.decide();
    else if (layout.turns) {
      this.consider((aim + on + count) % count);
      layout.face((aim + on + count) % count);
    } else this.consider(Math.max(0, Math.min(count - 1, aim + on)));
  }

  say(message: string): void {
    const line = by("message");
    line.textContent = message;
    clearTimeout(this.#hush);
    this.#hush = setTimeout(() => line.textContent = "", 5200);
  }

  refresh(): void {
    this.#stale = true;
    if (this.#awake) return;
    this.#before = performance.now();
    this.#soon();
  }

  /** Draw the next frame when the browser is ready, and go on for as long as anything moves. */
  #soon(): void {
    this.#awake = true;
    requestAnimationFrame((now) => {
      try {
        if (this.#frame(now)) this.#soon();
        else this.#awake = false;
        this.#failed = 0;
      } catch (error) {
        this.#again(error);
      }
    });
  }

  /** One bad frame doesn't take the rest with it. If they keep failing, say so, and try less often. */
  #again(error: unknown): void {
    this.#stale = true;
    if (++this.#failed === 1) reportError(error);
    if (this.#failed === TRIES) {
      this.say("The picture is stuck, but your song is still here. Try undo, or save it to a file.");
    }
    if (this.#failed < TRIES) this.#soon();
    else setTimeout(() => this.#soon(), 250);
  }

  // ---- Following the song -------------------------------------------------

  #there(id: Id): boolean {
    return id === CORE ? this.book.song.visits.length > 0 : find(this.book.song, id) !== undefined;
  }

  /** How many notes or hits are written in a ring, if it's somewhere you write. */
  #written(song: Song, id: Id | null): number | undefined {
    const thing = id === null ? undefined : find(song, id);
    if (!isWritten(thing)) return undefined;
    const written = source(song, thing);
    return written.kind === "beat" ? written.hits.length : written.notes.length;
  }

  /** Is there nothing to hear in a ring, because nothing has been put there yet? */
  #empty(song: Song, id: Id): boolean {
    const thing = find(song, id);
    return thing?.kind === "section" ? !thing.parts.length : this.#written(song, id) === 0;
  }

  #changed(song: Song): void {
    const { look, book } = this, { offer } = look;
    if (book.place !== this.#place) this.#elsewhere();
    // Choices are made from one song. If that changes some other way, they no longer apply.
    const tried = offer?.choices[offer.aim ?? -1]?.song;
    if (offer && (book.kept !== offer.from || song !== offer.from && song !== tried)) this.#putAway();
    if (look.near && !this.#there(look.near)) this.go(null);
    const near = look.near ? find(song, look.near) : undefined;
    // Notes are chosen by their place in the list, so adding or taking one away lets go of them.
    const count = this.#written(this.book.song, this.look.near) ?? 0;
    if (count !== this.#count) look.chosen = nothing;
    this.#count = count;
    const inside = near?.kind === "chords"
      ? near.chords.length
      : near?.kind === "section"
      ? near.parts.length
      : look.near === CORE
      ? song.visits.length
      : 0;
    if (look.item !== null && look.item >= inside) look.item = null;
    if (near?.kind === "section") look.bar = Math.min(look.bar, near.bars - 1);
    if (look.visit !== null && song.visits[look.visit]?.section !== look.near) look.visit = null;
    // An empty sky offers you a start. Once there's something in it again, that's out of the way.
    const bare = !song.things.length;
    if (bare) look.spot ??= { x: 0, y: 0 };
    else if (this.#bare && !look.offer) look.spot = null;
    this.#bare = bare;
    this.player.load(song);
    this.#relist();
    this.refresh();
  }

  /** It's a different song now, so look at all of it from its start. */
  #elsewhere(): void {
    this.#place = this.book.place;
    this.player.leave();
    this.#loudness.forget();
    this.#putAway();
    this.layout.reset();
    this.go(null);
  }

  /** Play the song, or everything in the sky until there is one. */
  #toggle(): void {
    // While you're trying choices, Play puts them in the song so you hear them where they'll be.
    this.#hushed();
    if (this.player.stilled) return this.player.resume();
    if (this.player.playing) return this.player.pause();
    const { song } = this.book, { near, visit } = this.look;
    if (!song.things.some(isMaterial)) return this.say("Make something to play first.");
    const at = this.player.place;
    // From a section on one of its visits, play starts there.
    this.player.play(near && visit !== null && at === 0 ? this.#visitStart(visit) : at);
  }

  /**
   * Where to start playing something. One strip, or all of them again, carries on from where
   * the song is. A part starts from the bar you pressed.
   */
  #from(song: Song, what: Playing): number {
    if (typeof what === "object") return soonest(song, what, this.look.bar * STEPS_PER_BAR);
    return byItself(song, what).song ? soonest(song, what, this.player.place) : 0;
  }

  #visitStart(visit: number): number {
    const { song } = this.book;
    return song.visits.slice(0, visit).reduce(
      (sum, each) => sum + get(song, each.section, "section").bars * STEPS_PER_BAR,
      0,
    );
  }

  /** What the other keys are about too: the part you chose, or the ring you're at. */
  #here(): Playing | null {
    const { near, item } = this.look;
    if (near === null) return null;
    if (near === CORE) return "song";
    const thing = find(this.book.song, near), part = thing?.kind === "section" && thing.parts[item ?? -1];
    return part ? { section: near, part: part.id } : near;
  }

  /** Whether you're hearing what's here and nothing else. */
  #hearing(): boolean {
    const here = this.#here();
    return here !== null && this.player.playing && alike(this.player.what, here);
  }

  #alone(): void {
    const { near } = this.look, here = this.#here(), { player, book: { song } } = this;
    if (here === null) return;
    if (this.#hearing()) return player.stilled ? player.resume() : player.back();
    const thing = find(song, near!);
    if (thing && isVoicing(thing)) return sample(this, thing.id);
    if (here === "song") player.play(this.#from(song, here));
    else player.alone(here, this.#from(song, here));
  }

  // ---- The page -----------------------------------------------------------

  #page(): void {
    // Pressing a button doesn't leave you on it, so it stays unlit when you go on with the keys.
    addEventListener("mousedown", (event) => {
      if (!(event.target instanceof Element && event.target.closest("button"))) return;
      event.preventDefault();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    button("play").onclick = () => this.#toggle();
    button("loop").onclick = () => this.player.setLoop(!this.player.loop);
    button("undo").onclick = () => this.#travel("undo");
    button("redo").onclick = () => this.#travel("redo");
    button("alone").onclick = () => this.#alone();
    button("take").onclick = () => takeAway(this);
    button("back").onclick = () => this.back();
    button("fit").onclick = () => this.#fit();
    button("example").onclick = () => this.book.begin(firstLight());
    button("meter").onclick = () => {
      this.player.over = false;
      this.refresh();
    };
    button("new").onclick = () => {
      const names = new Set(this.book.songs.map(({ name }) => name ?? ""));
      this.book.begin(emptySong(unused(names, NEW)));
    };
    button("first").onclick = () => this.book.begin(firstLight());
    button("open").onclick = () => by("file").click();
    button("save").onclick = () => this.#save();
    button("discard").onclick = () => {
      const { name } = this.book.song;
      this.close();
      this.book.remove();
      this.#elsewhere();
      this.say(`${name} is gone. Undo brings it back until you close this page.`);
    };
    by("files").addEventListener("beforetoggle", (event) => {
      if (event.newState !== "open") return;
      by("songs").replaceChildren();
      this.#songs();
    });
    const wayOf = (event: Event) =>
      (event.target as Element).closest("button")?.dataset["way"] as Way | undefined;
    by("compass").addEventListener("pointerdown", (event) => {
      const way = wayOf(event);
      // The same press can go on to a choice, so you can open, listen and keep in one movement.
      if (way && event.button === 0 && this.#open(way) && this.look.offer) this.#hands.choose(event, true);
    });
    by("compass").addEventListener("click", (event) => {
      const way = wayOf(event);
      if (way && !this.look.offer) this.#point(way);
    });
    by("scale").append(...scales.map((name) => entry(name)));
    const file = by<HTMLInputElement>("file");
    file.onchange = async () => {
      const chosen = file.files?.[0];
      file.value = "";
      if (!chosen) return;
      try {
        this.book.begin(read(await chosen.text()));
      } catch (error) {
        this.say(error instanceof Error ? error.message : String(error));
      }
    };
  }

  /** Songs can change while you're looking at the list of them. */
  #relist(): void {
    if (by("files").matches(":popover-open")) this.#songs();
  }

  /**
   * List every song in this browser in the menu, with the one you changed last first. While you're looking,
   * they keep their places, so the one you're about to press is still there when you do.
   */
  #songs(): void {
    const { songs } = this.book, list = by("songs"), today = new Date().toDateString();
    // One there was no room for isn't in the list, and you can still be done with it.
    button("discard").hidden = !this.book.song.things.length &&
      !songs.some(({ place }) => place === this.book.place);
    list.hidden = !songs.length;
    const listed = new Map(
      Array.from(list.children, (each) => [(each as HTMLElement).dataset["place"]!, each]),
    );
    for (const { place, name, when } of songs.toReversed()) {
      let each = listed.get(place);
      if (!each) list.prepend(each = this.#listing(place));
      listed.delete(place);
      const changed = new Date(when);
      const time = changed.toDateString() === today
        ? changed.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : changed.toLocaleDateString([], { day: "numeric", month: "short" });
      each.querySelector("span")!.textContent = name ?? "A song Aster can't read";
      each.querySelector("small")!.textContent = when ? time : "";
      each.ariaCurrent = place === this.book.place ? "true" : null;
    }
    for (const gone of listed.values()) gone.remove();
  }

  /** A song in the menu, to go to when you press it. */
  #listing(place: string): HTMLButtonElement {
    const each = document.createElement("button");
    each.type = "button";
    each.dataset["place"] = place;
    each.append(document.createElement("span"), document.createElement("small"));
    each.onclick = () => {
      by("files").hidePopover();
      try {
        this.book.open(place);
      } catch (error) {
        this.say(error instanceof Error ? error.message : String(error));
      }
    };
    return each;
  }

  #save(): void {
    const { song } = this.book;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([write(song)], { type: "application/json" }));
    link.download = `${song.name.replaceAll(/[/\\:]/g, "-")}.aster.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  #point(way: Way): void {
    if (this.look.offer) return this.#steer(way);
    if (this.look.near === null && !this.look.spot) this.look.spot = this.layout.toSky(this.layout.centre);
    else if (!this.#open(way)) {
      const option = compass(this)[way];
      if (option && "act" in option) option.act();
    }
    this.refresh();
  }

  #keys(): void {
    /** The list you're in, if you pressed it. */
    let pressed: HTMLSelectElement | null = null;
    /** The key that brought you to a name. Until you let go of it, it isn't a letter you're typing. */
    let brought = "";
    addEventListener("pointerdown", ({ target }) => {
      if (target instanceof HTMLSelectElement) pressed = target;
    }, true);
    addEventListener("focusout", ({ target }) => {
      // Looking at another window isn't leaving it. You come back to the same place.
      if (target === pressed && document.hasFocus()) pressed = null;
    });
    addEventListener("keydown", (event) => {
      const { target } = event;
      // These keys choose a character, in Japanese and other languages that need more than one for each. Safari
      // says so with the number.
      if (event.isComposing || event.keyCode === 229) return;
      if (
        target instanceof HTMLInputElement && target.type !== "range" || target instanceof HTMLSelectElement
      ) {
        if (event.code !== brought || !event.repeat) brought = "";
        else return event.preventDefault();
        if (event.key === "Escape" && target instanceof HTMLInputElement) this.#fields.putBack(target);
        if (event.key === "Enter" || event.key === "Escape") {
          target.blur();
          return by("files").hidePopover();
        }
        if (takes(target, event, target === pressed)) return;
        target.blur();
      }
      if (event.metaKey || event.ctrlKey) {
        const wants = shortcut(event);
        if (!wants) return;
        event.preventDefault();
        this.#hands.cancel();
        this.#dials.cancel();
        if (this.look.offer) return this.close();
        if (wants === "all") return this.#chooseAll();
        this.#travel(wants);
        return;
      }
      if (event.altKey || by("files").matches(":popover-open")) return;
      const way = ways[event.code], does = keys[event.code];
      if (event.key === "Escape") {
        if (this.#hands.busy) this.#hands.cancel();
        else if (this.#dials.busy) this.#dials.cancel();
        else if (this.look.offer) this.close();
        else this.#out();
      } else if (this.#hands.busy || event.repeat && !this.#turning(way)) return;
      else if (does === "play") this.#toggle();
      else if (this.#dials.busy) return;
      else if (way) {
        const before = this.look.offer;
        this.#point(way);
        if (!before && this.look.offer) this.#opener = event.code;
      } else if (does === "back") this.back();
      else if (does === "fit") this.#fit();
      // These two are about the ring you have, and you're choosing one you don't have yet.
      else if (this.look.offer) return;
      else if (does === "take") takeAway(this);
      else if (does === "alone") this.#alone();
      else if (does === "name") {
        brought = event.code;
        this.#name();
      } else return;
      event.preventDefault();
      this.refresh();
    });
    // Hold a key, choose with either hand and let go to keep it. A tap leaves the choices open.
    addEventListener("keyup", (event) => {
      if (event.code !== this.#opener) return;
      this.#opener = null;
      if (this.look.offer && !this.#hands.busy) this.decide();
    });
    // The key could come up in another window, where nothing here would know.
    addEventListener("blur", () => this.#opener = null);
  }

  /** Type a new name for the ring you're at, or for the song when you aren't at one. */
  #name(): void {
    // You may have only just got here, and the next key you press is the first letter.
    this.#words(this.book.song);
    if (this.look.near) return this.#fields.over("name");
    by("files").showPopover();
    this.#fields.over("song-name");
  }

  #fit(): void {
    this.layout.fit();
    this.refresh();
  }

  // ---- Every frame --------------------------------------------------------

  #resize(): void {
    const density = Math.min(devicePixelRatio || 1, 2);
    const top = document.querySelector("header")!.offsetHeight;
    this.layout.resize({ width: innerWidth, height: innerHeight, top, bottom: 112 });
    this.#painter.resize(innerWidth, innerHeight, density);
    night(by<HTMLCanvasElement>("night"), innerWidth, innerHeight, density);
    this.refresh();
  }

  /** Draw everything as it is now, and say whether there's more to come. */
  #frame(now: number): boolean {
    // A slow computer can say a frame began before we asked for it, and nothing should move backwards.
    const seconds = between((now - this.#before) / 1000, 0, 0.05);
    this.#before = now;
    const { song } = this.book, { look, player, layout } = this;
    const going = player.playing && !player.stilled, stale = this.#stale || going !== this.#going;
    this.#stale = false;
    this.#going = going;
    // Trying a choice leaves everything where it is.
    const arrived = layout.advance(look.offer?.from ?? song, look.carried, seconds, look.visit);
    if (layout.near !== look.near) this.#arrive(layout.near);
    const { position } = player;
    this.#loudness.hear(player.loud, player.pressed, seconds);
    if (going && player.what === "song" && player.steps) {
      this.#loudness.mark(position / player.steps % 1, player.steps, Math.max(player.left, player.right));
    }
    const sounding = going ? heads(song, player.what, position) : { all: nowhere, struck: nowhere };
    if (stale) this.#words(song);
    this.#compass();
    this.#transport(song, position);
    const fading = this.#meter(seconds);
    // The picture comes last, so if it goes wrong the buttons still say what's true.
    this.#painter.draw({
      song,
      look,
      layout,
      moment: {
        playing: going,
        whole: byItself(song, player.what).song,
        position,
        parts: typeof player.what === "object"
          ? new Set(
            byItself(song, player.what).section?.parts.filter(({ silent }) => !silent).map(({ id }) => id),
          )
          : null,
        heads: sounding.all,
        struck: sounding.struck,
        triggers: going
          ? triggers(song, player.what, { position, steps: player.steps, loop: player.loop })
          : [],
        lifts: lifts(song, sounding.all),
        loud: this.#loudness.strips,
        presses: this.#loudness.presses,
        heard: this.#loudness.heard,
      },
    });
    return going || !arrived || fading || this.#stale;
  }

  /** Where a compass point sits, level with the ring it belongs to. */
  #beside(way: Way): Point {
    const { look, layout } = this;
    const ring = look.near ? layout.ring(look.near) : undefined;
    const at = ring ?? (look.spot ? layout.toScreen(look.spot) : layout.centre);
    const far = ring ? ring.r + 52 : 74;
    return {
      x: at.x + (way === "left" ? -far : way === "right" ? far : 0),
      y: at.y + (way === "up" ? -far : way === "down" ? far : 0),
    };
  }

  #compass(): void {
    const { look, layout } = this;
    const ready = !this.#hands.busy && !look.offer && (look.near === null || layout.arrived);
    const points = ready ? compass(this) : {};
    for (const each of by("compass").querySelectorAll("button")) {
      const way = each.dataset["way"] as Way, point = points[way];
      each.hidden = !point;
      if (!point) continue;
      const label = each.querySelector("span")!;
      if (label.textContent !== point.label) label.textContent = point.label;
      each.toggleAttribute("data-opens", "choices" in point);
      const at = this.#beside(way), width = each.offsetWidth, half = each.offsetHeight / 2;
      const left = at.x - (way === "left" ? width : way === "right" ? 0 : width / 2);
      const x = between(left, 10, innerWidth - width - 10);
      const y = between(at.y - half, 70, innerHeight - 2 * half - 10);
      // Close in, a label whose place is out of the window would only cover the notes.
      if (layout.moved && Math.hypot(x - left, y - at.y + half) > 40) {
        each.hidden = true;
        continue;
      }
      each.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }

  #transport(song: Song, position: number): void {
    const { player } = this;
    document.body.classList.toggle("playing", this.#going);
    let text: string, local = position;
    if (byItself(song, player.what).song) {
      const spot = spotAt(song, position);
      local -= spot?.start ?? 0;
      text = spot ? `${spot.section.name} ` : song.things.length ? "Everything " : "";
    } else {
      const { what } = player;
      text = `${find(song, typeof what === "object" ? what.section : what)?.name ?? ""} `;
    }
    const bar = Math.floor(local / STEPS_PER_BAR) + 1;
    const beat = Math.floor(local % STEPS_PER_BAR / STEPS_PER_BEAT) + 1;
    text += `${bar}.${beat}`;
    const place = by("place");
    if (place.textContent !== text) place.textContent = text;
  }

  #meter(seconds: number): boolean {
    const meter = by("meter"), fall = Math.exp(-seconds * 7);
    const now = [this.player.left, this.player.right];
    let moving = this.#loudness.moving;
    this.player.left = this.player.right = 0;
    meter.querySelectorAll("i").forEach((bar, i) => {
      const level = this.#levels[i] = Math.max(now[i]!, this.#levels[i]! * fall);
      const loud = level > 0.001 ? Math.max(0, 1 + 20 * Math.log10(level) / 54) : 0;
      if (loud > 0.01) moving = true;
      bar.style.setProperty("--level", `${Math.min(100, loud * 100).toFixed(1)}%`);
    });
    meter.classList.toggle("over", this.player.over);
    meter.title = this.player.over ? "Too loud: the peaks are being cut off. Press to clear." : "";
    return moving;
  }

  // ---- Words --------------------------------------------------------------

  #words(song: Song): void {
    const { look, player } = this;
    by("title").textContent = song.name;
    document.title = `${song.name} · Aster`;
    by("welcome").hidden = song.things.length > 0;
    button("undo").disabled = !this.book.canUndo;
    button("redo").disabled = !this.book.canRedo;
    button("loop").setAttribute("aria-pressed", String(player.loop));
    button("play").setAttribute("aria-label", this.#going ? "Pause" : "Play");
    const tonic = by<HTMLSelectElement>("tonic");
    const names = Array.from({ length: 12 }, (_, i) => tonicName({ tonic: i, scale: song.scale }));
    if (tonic.dataset["names"] !== names.join()) {
      tonic.dataset["names"] = names.join();
      tonic.replaceChildren(...names.map((name, i) => entry(name, String(i))));
    }
    this.#fields.show(song, look.near);

    const thing = look.near && look.near !== CORE ? find(song, look.near) : undefined;
    const holding = by("holding");
    holding.hidden = !look.near;
    by("hint").textContent = look.near || !song.things.length
      ? ""
      : this.layout.moved
      ? "Scroll to look around, pinch to come closer, Shift and scroll to spread things out. E puts it all back."
      : "Press a ring to go to it, or pinch towards it. Drag one onto another to join them. Press the sky to add something.";
    this.#chips(song);
    this.#dials.show(controls(song, look), (of) => {
      const changes = of ? find(song, of) : thing;
      return changes ? colour(song, changes) : "var(--warm)";
    });
    if (!look.near) return;
    button("fit").hidden = !this.layout.moved;
    const kind = thing ? kindName(thing) : "Core";
    by("kind").textContent = (thing?.name ?? song.name).startsWith(kind) ? "" : kind;
    by("reach").textContent = look.offer ? this.#asked(look.offer) : this.#reach(song);
    button("alone").querySelector("span")!.textContent = this.#hearing() && this.#going
      ? player.aside ? "Hear the rest" : "Stop"
      : !thing
      ? "Hear it all"
      : isVoicing(thing)
      ? "Hear a note"
      : "Hear just this";
    const inside = look.item !== null && (thing?.kind === "section" || thing?.kind === "chords" || !thing);
    button("take").hidden = thing?.kind === "kit" || thing?.kind === "strip" && !canRemove(song, thing) ||
      thing?.kind === "sound" && !isPart(song, thing) ||
      (!thing && look.item === null);
    button("alone").disabled = button("take").disabled = look.offer !== null;
    button("take").querySelector("span")!.textContent = inside
      ? thing?.kind === "section" ? "Remove part" : thing ? "Remove chord" : "Remove visit"
      : look.chosen.notes.length
      ? this.#counted(look.chosen.notes.length, thing?.kind === "beat" ? "hit" : "note")
      : "Remove";
  }

  #counted(count: number, what: string): string {
    return count === 1 ? `Remove ${what}` : `Remove ${count} ${what}s`;
  }

  /** Does this key turn through choices, so that holding it goes on turning? */
  #turning(way: Way | undefined): boolean {
    const { offer } = this.look;
    return offer !== null && this.layout.turns && way !== undefined && way !== offer.way &&
      way !== opposite[offer.way];
  }

  /** What you're choosing, or how to keep the one you're trying. */
  #asked({ way, asks, choices, aim }: Offer): string {
    const trying = choices[aim ?? -1], [key] = Object.entries(ways).find(([, each]) => each === way)!;
    return trying
      ? `${trying.label}. Press it or ${key.slice(-1)} to keep it.`
      : this.layout.turns
      ? `${asks} Scroll or drag through all ${choices.length}.`
      : asks;
  }

  /** Say how far a change made here would be heard. */
  #reach(song: Song): string {
    const { look } = this;
    const thing = look.near && look.near !== CORE ? find(song, look.near) : undefined;
    if (!thing) {
      return `${song.visits.length} ${song.visits.length === 1 ? "visit" : "visits"}. Drag one to move it.`;
    }
    if (thing.kind === "section") {
      const visit = look.visit === null ? undefined : song.visits[look.visit];
      const part = look.item === null ? undefined : sectionOn(thing, visit).parts[look.item];
      const heard = song.visits.filter((visit) => visit.section === thing.id), times = heard.length;
      const own = heard.filter(({ changes }) => part ? changes[part.id] : Object.keys(changes).length).length;
      const how = look.visit === null
        ? times === 0
          ? "Not in the song yet"
          : times === 1
          ? "Heard once"
          : `Heard ${times} times, ${own ? `${own} of them its own way` : "always like this"}`
        : `Only ${this.#ordinal(song, look.visit)} time`;
      if (!part) return how;
      const plays = part.stretches[stretchAt(part, look.bar)]!.plays;
      return `${plays === null ? "A rest" : find(song, plays)!.name}. ${how}`;
    }
    const places = heardIn(song, thing.id).map((section) => {
      const times = song.visits.filter((visit) => visit.section === section.id).length;
      return times === 1 ? section.name : `${section.name} ×${times}`;
    });
    if (thing.kind === "strip") return this.#mixed(song, thing);
    if (isEffect(thing)) return this.#passing(song, thing.id);
    const list = new Intl.ListFormat("en"),
      sounds = isMaking(thing) ? soundsOf(song, thing.id) : isPart(song, thing) ? users(song, thing.id) : [];
    const shared = sounds.length > 1
      ? `Shared by ${list.format(sounds.map((id) => find(song, id)!.name))}. `
      : "";
    if (!places.length) return `${shared}Not in a section yet`;
    // Past a few, how many says more than which.
    const reached = places.length > 5 ? `${places.length} sections` : list.format(places);
    return `${shared}Changes here reach ${reached}`;
  }

  /** A few names, or how many there are. */
  #few(song: Song, ids: readonly Id[], what: string, most = 4): string {
    if (ids.length > most) return `${ids.length} ${what}`;
    return new Intl.ListFormat("en").format(ids.map((each) => find(song, each)!.name));
  }

  /** What goes through an effect, and where. */
  #passing(song: Song, id: Id): string {
    const all = goingThrough(song, id), using = users(song, id);
    if (!using.length) return "Nothing goes through it yet";
    if (!all.length) return `On ${this.#few(song, using, "strips", 2)}`;
    return `${this.#few(song, all, "parts")} ${all.length === 1 ? "goes" : "go"} through it in ${
      this.#few(song, using, "sections")
    }`;
  }

  /** What comes out on a strip. */
  #mixed(song: Song, { id, hears }: Strip): string {
    if (hears.length) {
      const all = heardOn(song, id);
      return `${this.#few(song, all, "parts", 2)} ${all.length === 1 ? "comes" : "come"} out here`;
    }
    return `Sent some of ${this.#few(song, sendersTo(song, id).map((each) => each.id), "strips", 2)}`;
  }

  #ordinal(song: Song, visit: number): string {
    const nth =
      song.visits.slice(0, visit + 1).filter((each) => each.section === song.visits[visit]!.section).length;
    return ["the first", "the second", "the third"][nth - 1] ?? `the ${nth}th`;
  }

  #chips(song: Song): void {
    const { look } = this;
    const thing = look.near ? find(song, look.near) : undefined;
    let chips: { label: string; says?: string; on: boolean; act: () => void }[] = [];
    if ((thing?.kind === "phrase" || thing?.kind === "follow") && look.chosen.notes.length) {
      const { id, notes } = source(song, thing) as Phrase, picked = look.chosen.notes;
      const half = (by: 1 | 0 | -1, label: string, says: string) => ({
        label,
        says,
        on: picked.every((index) => (notes[index]?.alter ?? 0) === by),
        act: () => {
          this.keep((song) => alter(song, id, picked, by));
          const lead = leading(this.book.song, thing, look.chosen);
          if (lead && !this.player.playing) this.hear(thing.id, [lead.pitch], lead.force);
        },
      });
      chips = [
        half(-1, "♭", "Half a step lower"),
        half(0, "♮", "In the key"),
        half(1, "♯", "Half a step higher"),
      ];
    }
    if (thing?.kind === "section") {
      const visits = song.visits.flatMap((visit, index) => visit.section === thing.id ? [index] : []);
      if (visits.length > 1) {
        const scope = (visit: number | null) => () => {
          this.close();
          look.visit = visit;
          this.refresh();
        };
        chips = [
          { label: "Every time", on: look.visit === null, act: scope(null) },
          ...visits.map((index, nth) => ({
            label: ["1st", "2nd", "3rd"][nth] ?? `${nth + 1}th`,
            on: look.visit === index,
            act: scope(index),
          })),
        ];
      }
    }
    const row = by("chips");
    const key = chips.map((chip) => `${chip.label}${chip.on}`).join();
    if (row.dataset["key"] === key && key) {
      row.querySelectorAll("button").forEach((each, i) => each.onclick = chips[i]!.act);
      return;
    }
    row.dataset["key"] = key;
    row.replaceChildren(...chips.map((chip) => {
      const each = document.createElement("button");
      each.type = "button";
      each.textContent = chip.label;
      if (chip.says) each.title = each.ariaLabel = chip.says;
      each.setAttribute("aria-pressed", String(chip.on));
      each.onclick = chip.act;
      return each;
    }));
  }
}

new App().start();
