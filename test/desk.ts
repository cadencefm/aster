// The desk without a page. It remembers what you heard by hand and what it told you.
import assert from "node:assert/strict";
import { Desk } from "../web/desk/desk.ts";
import { Pocket, Shelf } from "../web/desk/shelf.ts";
import { Layout } from "../web/sky/layout.ts";
import type { Look } from "../web/sky/look.ts";
import type { ByHand, Press, Way } from "../web/song/byhand.ts";
import type { Song } from "../web/song/model.ts";
import { Player } from "../web/sound/player.ts";

export class TestDesk extends Desk {
  readonly heard: readonly ByHand[];
  /** The keys that are down, and what each of them plays. */
  readonly held: ReadonlyMap<string, Press>;
  /** Each time what you hold was sent another way, and which way each key went. */
  readonly steered: readonly ReadonlyMap<string, Way>[];
  /** The keys that came up, or that play something else now. */
  readonly ended: readonly string[];
  readonly said: readonly string[];
  readonly shelf: Shelf;
  declare readonly player: Player;

  /** A desk with a song on it, somewhere in the sky. Give it another's shelf to come back to what was kept there. */
  constructor(song: Song, at: Partial<Look> = {}, shelf = new Shelf(new Pocket(), new Pocket())) {
    const heard: ByHand[] = [], said: string[] = [], held = new Map<string, Press>();
    const steered: ReadonlyMap<string, Way>[] = [], ended: string[] = [];
    const player = new class extends Player {
      override byHand(notes: ByHand): void {
        heard.push(notes);
      }
      override press(key: string, notes: Press): void {
        held.set(key, notes);
      }
      override release(key: string): void {
        held.delete(key);
        ended.push(key);
      }
      override steer(ways: ReadonlyMap<string, Way>): void {
        steered.push(ways);
      }
    }(() => {}, assert.fail);
    super(shelf, new Layout({ matches: true }), player, {
      leaving() {},
      changed() {},
      say: (message) => said.push(message),
      refresh() {},
    });
    this.heard = heard;
    this.held = held;
    this.steered = steered;
    this.ended = ended;
    this.said = said;
    this.shelf = shelf;
    this.book.change(() => song);
    if (at.near) this.go(at.near);
    Object.assign(this.look, at);
  }
  /** Let everything get where it's going, in a window of an ordinary size. */
  settle(): void {
    const { look, layout, book } = this;
    layout.resize({ width: 1280, height: 800, top: 64, bottom: 112, under: 112, side: 0, lined: false });
    while (!layout.advance(look.offer?.draft.from ?? book.song, look.carried, 0.05, look.visit));
  }
}
