// How a sound runs. In the song, a sound points at the waves, filters and
// envelopes it's made from. Here they're put in the order they have to run in.
import { get, type Id, type Song, type WaveShape } from "./model.ts";

/** One stage of a patch. A stage can only listen to stages listed before it. */
export type Stage =
  | {
    readonly kind: "wave";
    readonly shape: WaveShape;
    readonly ratio: number;
    readonly cents: number;
    readonly level: number;
    readonly bend?: { readonly by: number; readonly semitones: number };
    readonly shake?: { readonly by: number; readonly depth: number };
  }
  | { readonly kind: "noise"; readonly level: number }
  | {
    readonly kind: "envelope";
    readonly rise: number;
    readonly fall: number;
    readonly hold: number;
    readonly tail: number;
  }
  | {
    readonly kind: "filter";
    readonly pass: "low" | "high" | "band";
    readonly cutoff: number;
    readonly peak: number;
    readonly track: number;
    readonly touch: number;
    readonly hears: readonly number[];
    readonly sweep?: { readonly by: number; readonly octaves: number };
  }
  | { readonly kind: "level"; readonly hears: readonly number[]; readonly by: number };

export interface Patch {
  readonly stages: readonly Stage[];
  /** A ringing sound runs its course. Otherwise it is released when the note ends. */
  readonly rings: boolean;
}

/** The most stages a voice has room for. */
export const STAGES = 16;

export function patchOf(song: Pick<Song, "things">, id: Id): Patch {
  const sound = get(song, id, "sound");
  const stages: Stage[] = [];
  const add = (stage: Stage) => stages.push(stage) - 1;

  // However many things an envelope moves in this sound, a note runs it once.
  const running = new Map<Id, number>();
  const envelope = (id: Id): number => {
    const already = running.get(id);
    if (already !== undefined) return already;
    const { kind, rise, fall, hold, tail } = get(song, id, "envelope");
    const at = add({ kind, rise, fall, hold, tail });
    running.set(id, at);
    return at;
  };
  const wave = (id: Id, level: number): number => {
    const { kind, shape, ratio, cents, bend, shake } = get(song, id, "wave");
    const bent = bend && { by: envelope(bend.by), semitones: bend.semitones };
    let shaken: { by: number; depth: number } | undefined;
    if (shake) {
      const by = wave(shake.by, 1);
      const faded = shake.fades === undefined
        ? by
        : add({ kind: "level", hears: [by], by: envelope(shake.fades) });
      shaken = { by: faded, depth: shake.depth };
    }
    return add({
      kind,
      shape,
      ratio,
      cents,
      level,
      ...(bent ? { bend: bent } : {}),
      ...(shaken ? { shake: shaken } : {}),
    });
  };

  const loudness = envelope(sound.loudness);
  let hears = sound.hears.map(({ of, level }) =>
    song.things.find((thing) => thing.id === of)?.kind === "noise"
      ? add({ kind: "noise", level })
      : wave(of, level)
  );
  for (const each of sound.through) {
    const { kind, pass, cutoff, peak, track, touch, sweep } = get(song, each, "filter");
    const swept = sweep && { by: envelope(sweep.by), octaves: sweep.octaves };
    hears = [add({ kind, pass, cutoff, peak, track, touch, hears, ...(swept ? { sweep: swept } : {}) })];
  }
  add({ kind: "level", hears, by: loudness });
  return { stages, rings: sound.rings };
}
