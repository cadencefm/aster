// Puts the desk together: the song, the sound, the sky and the page round them.
import { Book } from "./book.ts";
import type { Desk, Option } from "./desk.ts";
import { compass, sample, takeAway, type Way } from "./sky/compass.ts";
import { choose, isWritten, nothing, source } from "./sky/chosen.ts";
import { controls, type Slider } from "./sky/controls.ts";
import { night, Painter } from "./sky/draw.ts";
import { Hands } from "./sky/hands.ts";
import { Layout } from "./sky/layout.ts";
import { blank, kindName, type Look } from "./sky/look.ts";
import { between, type Point } from "./sky/ring.ts";
import { SCORE } from "./sky/seats.ts";
import { emptySong, type Made, rename } from "./song/edit.ts";
import { firstLight } from "./song/example.ts";
import { read, write } from "./song/file.ts";
import {
  find,
  get,
  type Id,
  isMaterial,
  limits,
  type Song,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
} from "./song/model.ts";
import { scales, tonicName } from "./song/pitch.ts";
import { heads, heardIn, spotAt, strikes } from "./song/play.ts";
import { Player } from "./sound/player.ts";

const by = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => by<HTMLButtonElement>(id);

function entry(label: string, value = label): HTMLOptionElement {
  return Object.assign(document.createElement("option"), { textContent: label, value });
}

class App implements Desk {
  readonly look: Look = blank();
  readonly layout = new Layout();
  readonly player = new Player(() => this.refresh(), (message) => this.say(message));
  readonly book = new Book((song) => this.#changed(song), (message) => this.say(message));
  readonly #hands = new Hands(by<HTMLCanvasElement>("sky"), this);
  readonly #painter = new Painter(by<HTMLCanvasElement>("sky"));
  /** The rings you came through, so you can go back the way you came. */
  #trail: { id: Id; visit: number | null }[] = [];
  #options: readonly Option[] = [];
  #choosing: Way = "down";
  #before = performance.now();
  #awake = false;
  #stale = true;
  #sliders: Slider[] = [];
  #levels = [0, 0];
  /** How many notes or hits the ring you're at had. If that changes, what you chose may have moved. */
  #count = 0;
  #hush: ReturnType<typeof setTimeout> | undefined;

  start(): void {
    this.#page();
    this.#keys();
    addEventListener("resize", () => this.#resize());
    this.#resize();
    this.book.restore();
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
    this.#choose([]);
    if (id === null) this.#trail = [];
    if (look.near !== id) look.piece = 0;
    look.near = id;
    look.item = inside.item ?? null;
    look.chosen = nothing;
    look.visit = inside.visit ?? null;
    look.spot = id === null && !this.book.song.things.length ? { x: 0, y: 0 } : null;
    look.hover = null;
    if (id === SCORE) look.item ??= spotAt(this.book.song, this.player.position)?.index ?? 0;
    if (!this.player.playing) this.player.aim("song");
    this.refresh();
  }

  back(): void {
    if (this.#options.length) return this.#choose([]);
    if (this.look.item !== null && this.look.near !== SCORE) {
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
    this.book[way]();
  }

  #letGo(): void {
    this.look.chosen = nothing;
    this.refresh();
  }

  #chooseAll(): void {
    const { look, layout } = this, { song } = this.book;
    const thing = look.near ? find(song, look.near) : undefined;
    if (isWritten(thing) && layout.within(thing.id)) look.chosen = choose(song, thing, strikes(song, thing));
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

  hear(material: Id, pitches: readonly number[], force = 0.75, piece = 0): void {
    const thing = find(this.book.song, material);
    if (!thing || !isMaterial(thing)) return;
    const player = thing.kind === "follow" ? get(this.book.song, thing.phrase, "phrase") : thing;
    this.player.touch({
      sound: player.sound,
      piece,
      pitches,
      force,
      seconds: pitches.length > 1 ? 0.9 : 0.32,
    });
  }

  choose(title: string, options: readonly Option[]): void {
    this.#choose(options, title);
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
    this.#awake = true;
    this.#before = performance.now();
    requestAnimationFrame((now) => this.#frame(now));
  }

  // ---- Following the song -------------------------------------------------

  #there(id: Id): boolean {
    return id === SCORE ? this.book.song.visits.length > 0 : find(this.book.song, id) !== undefined;
  }

  #changed(song: Song): void {
    const { look } = this;
    if (look.near && !this.#there(look.near)) this.go(null);
    const near = look.near ? find(song, look.near) : undefined;
    const written = isWritten(near) ? source(song, near) : undefined;
    const count = written?.kind === "beat" ? written.hits.length : written?.notes.length ?? 0;
    if (count !== this.#count) look.chosen = nothing;
    this.#count = count;
    if (look.visit !== null && song.visits[look.visit]?.section !== look.near) look.visit = null;
    if (!song.things.length && !look.spot) look.spot = { x: 0, y: 0 };
    if (this.player.what !== "song" && !this.#there(this.player.what)) {
      this.player.pause();
      this.player.what = "song";
    }
    this.player.load(song);
    this.refresh();
  }

  /** Play the song, or everything in the sky until there is one. */
  #toggle(): void {
    if (this.player.playing) return this.player.pause();
    const { song } = this.book, { near, visit } = this.look;
    if (!song.things.some(isMaterial)) return this.say("Make something to play first.");
    const at = this.player.what === "song" ? this.player.position : 0;
    // From a section on one of its visits, play starts there.
    this.player.play("song", near && visit !== null && at === 0 ? this.#visitStart(visit) : at);
  }

  #visitStart(visit: number): number {
    const { song } = this.book;
    return song.visits.slice(0, visit).reduce(
      (sum, each) => sum + get(song, each.section, "section").bars * STEPS_PER_BAR,
      0,
    );
  }

  #alone(): void {
    const { near } = this.look;
    if (!near) return;
    const thing = find(this.book.song, near), what = near === SCORE ? "song" : near;
    if (this.player.playing && this.player.what === what) return this.player.pause();
    if (thing?.kind === "sound") return sample(this, thing);
    this.player.play(what, 0);
  }

  // ---- The page -----------------------------------------------------------

  #page(): void {
    button("play").onclick = () => this.#toggle();
    button("loop").onclick = () => this.player.setLoop(!this.player.loop);
    button("undo").onclick = () => this.#travel("undo");
    button("redo").onclick = () => this.#travel("redo");
    button("alone").onclick = () => this.#alone();
    button("take").onclick = () => takeAway(this);
    button("back").onclick = () => this.back();
    button("fit").onclick = () => this.#fit();
    button("example").onclick = () => this.#load(firstLight());
    button("meter").onclick = () => {
      this.player.over = false;
      this.refresh();
    };
    button("menu").onclick = () => this.#menu();
    by("compass").addEventListener("click", (event) => {
      const way = (event.target as Element).closest("button")?.dataset["way"] as Way | undefined;
      if (way) this.#point(way);
    });
    const scale = by<HTMLSelectElement>("scale"), tonic = by<HTMLSelectElement>("tonic");
    scale.append(...scales.map((name) => entry(name)));
    scale.onchange = () => this.keep((song) => ({ ...song, scale: scale.value as Song["scale"] }));
    tonic.onchange = () => this.keep((song) => ({ ...song, tonic: Number(tonic.value) }));
    const tempo = by<HTMLInputElement>("tempo");
    tempo.onchange = () => {
      const [low, high] = limits.tempo;
      const value = Math.min(high, Math.max(low, Number(tempo.value) || this.book.song.tempo));
      this.keep((song) => ({ ...song, tempo: value }));
    };
    const name = by<HTMLInputElement>("name");
    name.onchange = () => {
      const { near } = this.look;
      if (near === SCORE) this.keep((song) => ({ ...song, name: name.value.trim() || song.name }));
      else if (near) this.keep((song) => rename(song, near, name.value));
    };
    const file = by<HTMLInputElement>("file");
    file.onchange = async () => {
      const chosen = file.files?.[0];
      file.value = "";
      if (!chosen) return;
      try {
        this.#load(read(await chosen.text()));
      } catch (error) {
        this.say(error instanceof Error ? error.message : String(error));
      }
    };
    const sliders = by("sliders");
    const slide = (event: Event) => {
      const input = event.target as HTMLInputElement;
      const slider = this.#sliders[Number(input.dataset["index"])];
      if (slider) this.book.attempt(slider.set(this.book.kept, Number(input.value)));
    };
    sliders.addEventListener("input", slide);
    sliders.addEventListener("change", () => this.book.keep());
  }

  /** Replace the song. Undo brings the last one back, so nothing needs confirming. */
  #load(song: Song): void {
    if (this.player.playing) this.player.pause();
    this.player.what = "song";
    this.player.seek(0);
    this.keep(() => song);
    this.layout.reset();
    this.go(null);
  }

  #menu(): void {
    if (this.#options.length) return this.#choose([]);
    this.#choose(
      [
        { label: "New song", act: () => this.#load(emptySong()) },
        { label: "Open First light", act: () => this.#load(firstLight()) },
        { label: "Open a file…", act: () => by("file").click() },
        { label: "Save to a file", act: () => this.#save() },
      ],
      this.book.song.name,
      { x: 24, y: 58 },
    );
  }

  #save(): void {
    const { song } = this.book;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([write(song)], { type: "application/json" }));
    link.download = `${song.name.replaceAll(/[/\\:]/g, "-")}.aster.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  #choose(options: readonly Option[], title = "", at?: Point): void {
    this.#options = options;
    const list = by("choices");
    list.hidden = !options.length;
    list.replaceChildren();
    if (!options.length) return;
    const heading = document.createElement("p");
    heading.textContent = title;
    list.append(
      heading,
      ...options.map((option, i) => {
        const item = document.createElement("button");
        item.type = "button";
        item.role = "menuitem";
        const key = document.createElement("kbd");
        key.textContent = String(i + 1);
        if (i < 9) item.append(key);
        item.append(option.label);
        item.onclick = () => this.#pick(i);
        return item;
      }),
    );
    const place = at ?? this.#beside(this.#choosing);
    const box = list.getBoundingClientRect();
    list.style.left = `${
      Math.max(12, Math.min(innerWidth - box.width - 12, place.x - (at ? 0 : box.width / 2)))
    }px`;
    list.style.top = `${
      Math.max(70, Math.min(innerHeight - box.height - 12, place.y - (at ? 0 : box.height / 2)))
    }px`;
  }

  #pick(index: number): void {
    const option = this.#options[index];
    if (!option) return;
    this.#choose([]);
    option.act();
    this.refresh();
  }

  #point(way: Way): void {
    this.#choosing = way;
    if (this.look.near === null && !this.look.spot) this.look.spot = this.layout.toSky(this.layout.centre);
    else compass(this)[way]?.act();
    this.refresh();
  }

  #keys(): void {
    const ways: Record<string, Way> = { KeyW: "up", KeyA: "left", KeyS: "down", KeyD: "right" };
    addEventListener("keydown", (event) => {
      const typing = event.target instanceof HTMLInputElement && event.target.type !== "range" ||
        event.target instanceof HTMLSelectElement;
      if (typing) {
        if (event.key === "Enter" || event.key === "Escape") (event.target as HTMLElement).blur();
        return;
      }
      if (event.metaKey || event.ctrlKey) {
        if (event.code !== "KeyZ" && event.code !== "KeyA") return;
        event.preventDefault();
        this.#hands.cancel();
        if (event.code === "KeyA") return this.#chooseAll();
        this.#travel(event.shiftKey ? "redo" : "undo");
        return;
      }
      if (event.altKey) return;
      const way = ways[event.code];
      const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
      if (event.key === "Escape") {
        if (this.#hands.busy) this.#hands.cancel();
        else if (this.#options.length) this.#choose([]);
        else this.#out();
      } else if (event.repeat || this.#hands.busy) return;
      else if (event.code === "Space") this.#toggle();
      else if (this.#options.length && digit) this.#pick(Number(digit) - 1);
      else if (way) this.#point(way);
      else if (event.code === "KeyQ") this.back();
      else if (event.code === "KeyX") takeAway(this);
      else if (event.code === "KeyF") this.#alone();
      else if (event.code === "KeyE") this.#fit();
      else return;
      event.preventDefault();
      this.refresh();
    });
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

  #frame(now: number): void {
    const seconds = Math.min(0.05, (now - this.#before) / 1000);
    this.#before = now;
    const { song } = this.book, { look, player, layout } = this;
    const stale = this.#stale;
    this.#stale = false;
    const arrived = layout.advance(song, look.carried, seconds);
    if (layout.near !== look.near) this.#arrive(layout.near);
    const { position } = player;
    this.#painter.draw({
      song,
      look,
      layout,
      moment: {
        playing: player.playing,
        what: player.what,
        position,
        heads: player.playing ? heads(song, player.what, position) : new Map(),
        peaks: player.peaks,
      },
    });
    if (stale) this.#words(song);
    this.#compass();
    this.#transport(song, position);
    const fading = this.#meter(seconds);
    if (player.playing || !arrived || fading || this.#stale) {
      requestAnimationFrame((next) => this.#frame(next));
    } else this.#awake = false;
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
    const ready = !this.#hands.busy && (look.near === null || layout.arrived);
    const points = ready ? compass(this) : {};
    for (const each of by("compass").querySelectorAll("button")) {
      const way = each.dataset["way"] as Way, point = points[way];
      each.hidden = !point;
      if (!point) continue;
      const label = each.querySelector("span")!;
      if (label.textContent !== point.label) label.textContent = point.label;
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
    document.body.classList.toggle("playing", player.playing);
    let text: string, local = position;
    if (player.what === "song") {
      const spot = spotAt(song, position);
      local -= spot?.start ?? 0;
      text = spot ? `${spot.section.name} ` : song.things.length ? "Everything " : "";
    } else text = `${find(song, player.what)?.name ?? ""} `;
    const bar = Math.floor(local / STEPS_PER_BAR) + 1;
    const beat = Math.floor(local % STEPS_PER_BAR / STEPS_PER_BEAT) + 1;
    text += `${bar}.${beat}`;
    const place = by("place");
    if (place.textContent !== text) place.textContent = text;
  }

  #meter(seconds: number): boolean {
    const meter = by("meter"), fall = Math.exp(-seconds * 7);
    const now = [this.player.left, this.player.right];
    this.player.left = this.player.right = 0;
    let moving = false;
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
    button("play").setAttribute("aria-label", player.playing ? "Pause" : "Play");
    this.#value("tempo", String(Math.round(song.tempo)));
    const tonic = by<HTMLSelectElement>("tonic");
    const names = Array.from({ length: 12 }, (_, i) => tonicName({ tonic: i, scale: song.scale }));
    if (tonic.dataset["names"] !== names.join()) {
      tonic.dataset["names"] = names.join();
      tonic.replaceChildren(...names.map((name, i) => entry(name, String(i))));
    }
    this.#value("tonic", String(song.tonic));
    this.#value("scale", song.scale);

    const thing = look.near && look.near !== SCORE ? find(song, look.near) : undefined;
    const holding = by("holding");
    holding.hidden = !look.near;
    by("hint").textContent = look.near || !song.things.length
      ? ""
      : this.layout.moved
      ? "Scroll to look around, pinch to come closer, Shift and scroll to spread things out. E puts it all back."
      : "Press a ring to go to it, or pinch towards it. Drag one onto another to join them. Press the sky to add something.";
    this.#chips(song);
    this.#slides(song);
    if (!look.near) return;
    button("fit").hidden = !this.layout.moved;
    const kind = thing ? kindName(thing) : "Song";
    by("kind").textContent = (thing?.name ?? song.name).startsWith(kind) ? "" : kind;
    this.#value("name", thing?.name ?? song.name);
    by("reach").textContent = this.#reach(song);
    const alone = player.playing && player.what === (look.near === SCORE ? "song" : look.near);
    button("alone").querySelector("span")!.textContent = alone
      ? "Stop"
      : !thing
      ? "Hear it all"
      : thing.kind === "sound"
      ? "Hear a note"
      : "Hear just this";
    const inside = look.item !== null && (thing?.kind === "section" || thing?.kind === "chords" || !thing);
    button("take").hidden = thing?.kind === "sound" || (!thing && look.item === null);
    button("take").querySelector("span")!.textContent = inside
      ? thing?.kind === "section" ? "Remove part" : thing ? "Remove chord" : "Remove visit"
      : look.chosen.notes.length
      ? this.#counted(look.chosen.notes.length, thing?.kind === "beat" ? "hit" : "note")
      : "Remove";
  }

  #counted(count: number, what: string): string {
    return count === 1 ? `Remove ${what}` : `Remove ${count} ${what}s`;
  }

  #value(id: string, value: string): void {
    const field = by<HTMLInputElement | HTMLSelectElement>(id);
    if (document.activeElement !== field && field.value !== value) field.value = value;
  }

  /** Say how far a change made here would be heard. */
  #reach(song: Song): string {
    const { look } = this;
    const thing = look.near && look.near !== SCORE ? find(song, look.near) : undefined;
    if (!thing) {
      return `${song.visits.length} ${song.visits.length === 1 ? "visit" : "visits"}. Drag one to move it.`;
    }
    if (thing.kind === "section") {
      const part = look.item === null ? undefined : thing.parts[look.item];
      const times = song.visits.filter((visit) => visit.section === thing.id).length;
      const how = look.visit === null
        ? times === 0
          ? "Not in the song yet"
          : times === 1
          ? "Heard once"
          : `Heard ${times} times, all alike from here`
        : `Only ${this.#ordinal(song, look.visit)} time`;
      return part ? `${find(song, part.plays)!.name}. ${how}` : how;
    }
    const places = heardIn(song, thing.id).map((section) => {
      const times = song.visits.filter((visit) => visit.section === section.id).length;
      return times === 1 ? section.name : `${section.name} ×${times}`;
    });
    if (!places.length) return "Not in a section yet";
    return `Changes here reach ${new Intl.ListFormat("en").format(places)}`;
  }

  #ordinal(song: Song, visit: number): string {
    const nth =
      song.visits.slice(0, visit + 1).filter((each) => each.section === song.visits[visit]!.section).length;
    return ["the first", "the second", "the third"][nth - 1] ?? `the ${nth}th`;
  }

  #chips(song: Song): void {
    const { look } = this;
    const thing = look.near ? find(song, look.near) : undefined;
    let chips: { label: string; on: boolean; act: () => void }[] = [];
    if (thing?.kind === "section") {
      const visits = song.visits.flatMap((visit, index) => visit.section === thing.id ? [index] : []);
      if (visits.length > 1) {
        const scope = (visit: number | null) => () => {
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
    } else if (thing?.kind === "sound" && thing.pieces.length > 1) {
      chips = thing.pieces.map((piece, index) => ({
        label: piece.name,
        on: look.piece === index,
        act: () => {
          look.piece = index;
          const beat = song.things.find((each) => each.kind === "beat" && each.sound === thing.id);
          if (beat) this.hear(beat.id, [60], 0.8, index);
          this.refresh();
        },
      }));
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
      each.setAttribute("aria-pressed", String(chip.on));
      each.onclick = chip.act;
      return each;
    }));
  }

  #slides(song: Song): void {
    this.#sliders = controls(song, this.look);
    const row = by("sliders");
    const key = this.#sliders.map((slider) => slider.name).join();
    if (row.dataset["key"] !== key) {
      row.dataset["key"] = key;
      row.replaceChildren(...this.#sliders.map((slider, index) => {
        const label = document.createElement("label"), top = document.createElement("span");
        const value = document.createElement("output"), input = document.createElement("input");
        const [low, high, step] = slider.range;
        input.type = "range";
        Object.assign(input, { min: String(low), max: String(high), step: String(step) });
        input.dataset["index"] = String(index);
        top.append(slider.name, value);
        label.append(top, input);
        return label;
      }));
    }
    row.querySelectorAll("label").forEach((label, i) => {
      const slider = this.#sliders[i]!, input = label.querySelector("input")!;
      if (Number(input.value) !== slider.value) input.value = String(slider.value);
      label.querySelector("output")!.textContent = slider.show(slider.value);
    });
  }
}

new App().start();
