// How a sound runs. In the song, a sound points at the waves, filters and
// envelopes it's made from. Here they're put in the order they have to run in.
import { find, get, type Id, type Song, type WaveShape } from "./model.ts";

/** One stage of a patch. A stage can only listen to stages listed before it. */
export type Stage =
  | {
    readonly kind: "wave";
    /** Which wave it is, so a shape can move it. */
    readonly of: Id;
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
    /** Which filter it is, so a shape can move it. */
    readonly of: Id;
    readonly pass: "low" | "high" | "band";
    readonly cutoff: number;
    readonly peak: number;
    readonly track: number;
    readonly touch: number;
    readonly hears: readonly number[];
    readonly sweep?: { readonly by: number; readonly octaves: number };
  }
  | {
    readonly kind: "level";
    readonly hears: readonly number[];
    readonly by: number;
    readonly level: number;
  };

export interface Patch {
  /** The sound it plays. */
  readonly of: Id;
  readonly stages: readonly Stage[];
  /** A ringing sound runs its course. Otherwise it is released when the note ends. */
  readonly rings: boolean;
}

/** The most stages a voice has room for. */
export const STAGES = 32;

/** Everything a note runs for a sound or a wave, or null when a voice has no room for it all. */
export function stagesOf(song: Pick<Song, "things">, id: Id): readonly Stage[] | null {
  const stages: Stage[] = [];
  // A small file can ask for billions, so nothing goes on once it's full.
  let full = false;
  const add = (stage: Stage) => {
    full ||= stages.length === STAGES;
    return full ? 0 : stages.push(stage) - 1;
  };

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
    if (full) return 0;
    const { kind, shape, ratio, cents, bend, shake } = get(song, id, "wave");
    const bent = bend && { by: envelope(bend.by), semitones: bend.semitones };
    let shaken: { by: number; depth: number } | undefined;
    if (shake) {
      const by = wave(shake.by, 1);
      const faded = shake.fades === undefined
        ? by
        : add({ kind: "level", hears: [by], by: envelope(shake.fades), level: 1 });
      shaken = { by: faded, depth: shake.depth };
    }
    return add({
      kind,
      of: id,
      shape,
      ratio,
      cents,
      level,
      ...(bent ? { bend: bent } : {}),
      ...(shaken ? { shake: shaken } : {}),
    });
  };

  // A sound heard twice as loud as before is another stage, and heard the same it runs once.
  const heard = new Map<string, number>();
  const sound = (id: Id, level: number): number => {
    if (full) return 0;
    const key = `${id} ${level}`, already = heard.get(key);
    if (already !== undefined) return already;
    const thing = get(song, id, "sound"), loudness = envelope(thing.loudness);
    let hears = thing.hears.map(({ of, level }) => {
      const { kind } = find(song, of)!;
      return kind === "noise" ? add({ kind, level }) : kind === "sound" ? sound(of, level) : wave(of, level);
    });
    for (const each of thing.through) {
      const { kind, pass, cutoff, peak, track, touch, sweep } = get(song, each, "filter");
      const swept = sweep && { by: envelope(sweep.by), octaves: sweep.octaves };
      hears = [
        add({
          kind,
          of: each,
          pass,
          cutoff,
          peak,
          track,
          touch,
          hears,
          ...(swept ? { sweep: swept } : {}),
        }),
      ];
    }
    const at = add({ kind: "level", hears, by: loudness, level });
    heard.set(key, at);
    return at;
  };
  if (find(song, id)?.kind === "wave") wave(id, 1);
  else sound(id, 1);
  return full ? null : stages;
}

export function patchOf(song: Pick<Song, "things">, id: Id): Patch {
  const { name, rings } = get(song, id, "sound"), stages = stagesOf(song, id);
  if (!stages) throw new Error(`${name} has more than ${STAGES} stages.`);
  return { of: id, stages, rings };
}

/** What each sound and kit runs. A sound has one patch, and a kit one for each drum. */
export type Kits = Readonly<Record<string, readonly Patch[]>>;

export function kits(song: Pick<Song, "things">): Kits {
  return Object.fromEntries(
    song.things.flatMap((thing) =>
      thing.kind === "sound"
        ? [[thing.id, [patchOf(song, thing.id)]]]
        : thing.kind === "kit"
        ? [[thing.id, thing.sounds.map((id) => patchOf(song, id))]]
        : []
    ),
  );
}
