// Plays a song once into an audio file, as fast as the computer can. It's the engine you listen to, given the
// same things in the same order, so what's in the file is what you heard.
import type { Kits } from "../song/patch.ts";
import type { Plan } from "../song/plan.ts";
import { BLOCK } from "./block.ts";
import { Engine } from "./engine.ts";
import { Wav } from "./wav.ts";

/** The same on every computer, so the same song always makes the same file. */
export const RATE = 48000;

/** What to record, and how far to turn it down so it fits. At 1 it's as you heard it. */
export interface ToRecord {
  readonly kits: Kits;
  readonly plan: Plan;
  readonly level: number;
}

/**
 * How it's going. That's how far through the song it is, from 0 to 1, then null while the last of it rings out.
 * At the end it's the file, and how loud the song gets before it's turned down. A file can hold up to 1.
 */
export type Recorded = { readonly through: number | null } | { readonly file: Blob; readonly peak: number };

export function* record({ kits, plan, level }: ToRecord): Generator<Recorded, void, void> {
  const engine = new Engine(RATE), wav = new Wav(RATE);
  const long = Math.round(plan.steps / plan.speed * RATE);
  wav.expect(long);
  engine.send(
    { do: "tune", kits },
    { do: "follow", plan, ending: "ring" },
    { do: "loop", loop: false },
    { do: "play", from: 0 },
  );
  const left = new Float32Array(RATE), right = new Float32Array(RATE);
  let peak = 0;
  const going = () => plan.steps > 0 && (engine.playing || engine.ringing);
  while (going()) {
    let count = 0;
    for (; count < RATE && going(); count += BLOCK) {
      engine.render(left.subarray(count, count + BLOCK), right.subarray(count, count + BLOCK));
    }
    const loudest = engine.meters();
    peak = Math.max(peak, loudest.left, loudest.right);
    wav.add(left.subarray(0, count), right.subarray(0, count), level);
    yield { through: engine.playing ? engine.position / plan.steps : null };
  }
  yield { file: wav.file(long), peak };
}
