// The sounds a new song starts from. Each is made from the same waves, filters
// and envelopes you can open and change, so there's nothing in one you can't reach.
import type { Envelope, Filter, Noise, Sound, Thing, Wave } from "./model.ts";
import type { ByName } from "./things.ts";

/** Things to copy into a song. */
export interface Preset {
  readonly name: string;
  readonly things: readonly ByName<Thing>[];
}

type Settings<T> = ByName<Omit<T, "kind" | "id" | "name">>;
const wave = (name: string, settings: Settings<Wave>): ByName<Wave> => ({
  kind: "wave",
  id: name,
  name,
  ...settings,
});
const noise = (name: string): ByName<Noise> => ({ kind: "noise", id: name, name });
const envelope = (
  name: string,
  rise: number,
  fall: number,
  hold: number,
  tail: number,
): ByName<Envelope> => ({ kind: "envelope", id: name, name, rise, fall, hold, tail });
const filter = (name: string, settings: Settings<Filter>): ByName<Filter> => ({
  kind: "filter",
  id: name,
  name,
  ...settings,
});
const sound = (
  name: string,
  layers: Record<string, number>,
  through: string[],
  rings = false,
): ByName<Sound> => ({
  kind: "sound",
  id: name,
  name,
  hears: Object.entries(layers).map(([of, level]) => ({ of, level })),
  through,
  loudness: `${name} loudness`,
  rings,
});

export const glass: Preset = {
  name: "Glass",
  things: [
    sound("Glass", { "Glass body": 0.42, "Glass air": 0.09 }, ["Glass filter"]),
    envelope("Glass loudness", 0.002, 1.5, 0.08, 0.5),
    envelope("Glass strike", 0.001, 0.4, 0, 0.3),
    wave("Glass bell", { shape: "sine", ratio: 3, cents: 0 }),
    wave("Glass body", {
      shape: "sine",
      ratio: 1,
      cents: 0,
      shake: { by: "Glass bell", depth: 1.5, fades: "Glass strike" },
    }),
    wave("Glass air", { shape: "sine", ratio: 2, cents: 5 }),
    filter("Glass filter", {
      pass: "low",
      cutoff: 3600,
      peak: 0.05,
      track: 0.4,
      touch: 1.4,
      sweep: { by: "Glass strike", octaves: 1.2 },
    }),
  ],
};

const felt: Preset = {
  name: "Felt",
  things: [
    sound("Felt", { "Felt triangle": 0.46, "Felt sine": 0.14 }, ["Felt filter"]),
    envelope("Felt loudness", 0.004, 1.1, 0.12, 0.28),
    envelope("Felt hammer", 0.002, 0.3, 0.1, 0.2),
    wave("Felt triangle", { shape: "triangle", ratio: 1, cents: -2 }),
    wave("Felt sine", { shape: "sine", ratio: 2, cents: 3 }),
    filter("Felt filter", {
      pass: "low",
      cutoff: 900,
      peak: 0.08,
      track: 0.6,
      touch: 1.8,
      sweep: { by: "Felt hammer", octaves: 1.8 },
    }),
  ],
};

export const halo: Preset = {
  name: "Halo",
  things: [
    sound("Halo", { "Halo left": 0.15, "Halo right": 0.15, "Halo under": 0.13 }, ["Halo filter"]),
    envelope("Halo loudness", 0.35, 1.2, 0.75, 1.6),
    envelope("Halo opening", 0.9, 2, 0.5, 1.6),
    wave("Halo left", { shape: "saw", ratio: 1, cents: -8 }),
    wave("Halo right", { shape: "saw", ratio: 1, cents: 7 }),
    wave("Halo under", { shape: "triangle", ratio: 0.5, cents: 0 }),
    filter("Halo filter", {
      pass: "low",
      cutoff: 620,
      peak: 0.12,
      track: 0.5,
      touch: 0.8,
      sweep: { by: "Halo opening", octaves: 1.3 },
    }),
  ],
};

const reed: Preset = {
  name: "Reed",
  things: [
    sound("Reed", { "Reed square": 0.17, "Reed saw": 0.13 }, ["Reed filter"]),
    envelope("Reed loudness", 0.03, 0.5, 0.7, 0.16),
    wave("Reed square", { shape: "square", ratio: 1, cents: -4 }),
    wave("Reed saw", { shape: "saw", ratio: 1, cents: 5 }),
    filter("Reed filter", {
      pass: "low",
      cutoff: 1300,
      peak: 0.22,
      track: 0.6,
      touch: 1.2,
      sweep: { by: "Reed loudness", octaves: 0.8 },
    }),
  ],
};

export const round: Preset = {
  name: "Round",
  things: [
    sound("Round", { "Round triangle": 0.5, "Round saw": 0.2 }, ["Round filter"]),
    envelope("Round loudness", 0.004, 0.5, 0.5, 0.09),
    envelope("Round pluck", 0.002, 0.2, 0.1, 0.1),
    wave("Round triangle", { shape: "triangle", ratio: 1, cents: 0 }),
    wave("Round saw", { shape: "saw", ratio: 1, cents: 3 }),
    filter("Round filter", {
      pass: "low",
      cutoff: 260,
      peak: 0.18,
      track: 0.4,
      touch: 1,
      sweep: { by: "Round pluck", octaves: 2.2 },
    }),
  ],
};

export const kit: Preset = {
  name: "Kit",
  things: [
    { kind: "kit", id: "Kit", name: "Kit", sounds: ["Kick", "Snare", "Hat"] },

    sound("Kick", { "Kick sine": 0.85 }, ["Kick filter"], true),
    envelope("Kick loudness", 0.0008, 0.42, 0, 0.1),
    envelope("Kick drop", 0.0002, 0.075, 0, 0.05),
    wave("Kick sine", { shape: "sine", ratio: 0.18, cents: 0, bend: { by: "Kick drop", semitones: 28 } }),
    filter("Kick filter", { pass: "low", cutoff: 2400, peak: 0, track: 0, touch: 1.5 }),

    sound("Snare", { "Snare drum": 0.3, "Snare wires": 0.36 }, ["Snare floor", "Snare filter"], true),
    envelope("Snare loudness", 0.0008, 0.2, 0, 0.08),
    envelope("Snare drop", 0.0002, 0.05, 0, 0.05),
    wave("Snare drum", {
      shape: "triangle",
      ratio: 0.72,
      cents: 0,
      bend: { by: "Snare drop", semitones: 7 },
    }),
    noise("Snare wires"),
    filter("Snare floor", { pass: "high", cutoff: 170, peak: 0, track: 0, touch: 0 }),
    filter("Snare filter", { pass: "low", cutoff: 5200, peak: 0.1, track: 0, touch: 1.5 }),

    sound("Hat", { "Hat noise": 0.34 }, ["Hat filter"], true),
    envelope("Hat loudness", 0.0005, 0.055, 0, 0.03),
    noise("Hat noise"),
    filter("Hat filter", { pass: "high", cutoff: 7200, peak: 0.2, track: 0, touch: 0.6 }),
  ],
};

/** Every sound a melody or chords can start from. */
export const presets: readonly Preset[] = [glass, felt, halo, reed, round];
