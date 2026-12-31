// The sounds a new song starts from. Each is an ordinary patch: everything that
// shapes it is a stage you can open and change.
import type { Patch, Piece, Stage } from "./model.ts";

export interface Preset {
  readonly name: string;
  readonly pieces: readonly Piece[];
}

const patch = (stages: readonly Stage[], rings = false): Patch => ({ stages, rings });
const single = (name: string, stages: readonly Stage[]): Preset => ({
  name,
  pieces: [{ name, patch: patch(stages) }],
});
const drum = (name: string, stages: readonly Stage[]): Piece => ({ name, patch: patch(stages, true) });

export const presets: readonly Preset[] = [
  single("Glass", [
    { kind: "envelope", rise: 0.002, fall: 1.5, hold: 0.08, tail: 0.5 },
    { kind: "envelope", rise: 0.001, fall: 0.4, hold: 0, tail: 0.3 },
    { kind: "wave", wave: "sine", ratio: 3, cents: 0, level: 1 },
    { kind: "level", hears: [2], by: 1 },
    { kind: "wave", wave: "sine", ratio: 1, cents: 0, level: 0.42, shake: { by: 3, depth: 1.5 } },
    { kind: "wave", wave: "sine", ratio: 2, cents: 5, level: 0.09 },
    {
      kind: "filter",
      pass: "low",
      cutoff: 3600,
      peak: 0.05,
      track: 0.4,
      touch: 1.4,
      hears: [4, 5],
      sweep: { by: 1, octaves: 1.2 },
    },
    { kind: "level", hears: [6], by: 0 },
  ]),
  single("Felt", [
    { kind: "envelope", rise: 0.004, fall: 1.1, hold: 0.12, tail: 0.28 },
    { kind: "envelope", rise: 0.002, fall: 0.3, hold: 0.1, tail: 0.2 },
    { kind: "wave", wave: "triangle", ratio: 1, cents: -2, level: 0.46 },
    { kind: "wave", wave: "sine", ratio: 2, cents: 3, level: 0.14 },
    {
      kind: "filter",
      pass: "low",
      cutoff: 900,
      peak: 0.08,
      track: 0.6,
      touch: 1.8,
      hears: [2, 3],
      sweep: { by: 1, octaves: 1.8 },
    },
    { kind: "level", hears: [4], by: 0 },
  ]),
  single("Halo", [
    { kind: "envelope", rise: 0.35, fall: 1.2, hold: 0.75, tail: 1.6 },
    { kind: "envelope", rise: 0.9, fall: 2, hold: 0.5, tail: 1.6 },
    { kind: "wave", wave: "saw", ratio: 1, cents: -8, level: 0.15 },
    { kind: "wave", wave: "saw", ratio: 1, cents: 7, level: 0.15 },
    { kind: "wave", wave: "triangle", ratio: 0.5, cents: 0, level: 0.13 },
    {
      kind: "filter",
      pass: "low",
      cutoff: 620,
      peak: 0.12,
      track: 0.5,
      touch: 0.8,
      hears: [2, 3, 4],
      sweep: { by: 1, octaves: 1.3 },
    },
    { kind: "level", hears: [5], by: 0 },
  ]),
  single("Reed", [
    { kind: "envelope", rise: 0.03, fall: 0.5, hold: 0.7, tail: 0.16 },
    { kind: "wave", wave: "square", ratio: 1, cents: -4, level: 0.17 },
    { kind: "wave", wave: "saw", ratio: 1, cents: 5, level: 0.13 },
    {
      kind: "filter",
      pass: "low",
      cutoff: 1300,
      peak: 0.22,
      track: 0.6,
      touch: 1.2,
      hears: [1, 2],
      sweep: { by: 0, octaves: 0.8 },
    },
    { kind: "level", hears: [3], by: 0 },
  ]),
  single("Round", [
    { kind: "envelope", rise: 0.004, fall: 0.5, hold: 0.5, tail: 0.09 },
    { kind: "envelope", rise: 0.002, fall: 0.2, hold: 0.1, tail: 0.1 },
    { kind: "wave", wave: "triangle", ratio: 1, cents: 0, level: 0.5 },
    { kind: "wave", wave: "saw", ratio: 1, cents: 3, level: 0.2 },
    {
      kind: "filter",
      pass: "low",
      cutoff: 260,
      peak: 0.18,
      track: 0.4,
      touch: 1,
      hears: [2, 3],
      sweep: { by: 1, octaves: 2.2 },
    },
    { kind: "level", hears: [4], by: 0 },
  ]),
  {
    name: "Kit",
    pieces: [
      drum("Kick", [
        { kind: "envelope", rise: 0.0008, fall: 0.42, hold: 0, tail: 0.1 },
        { kind: "envelope", rise: 0.0002, fall: 0.075, hold: 0, tail: 0.05 },
        { kind: "wave", wave: "sine", ratio: 0.18, cents: 0, level: 0.85, bend: { by: 1, semitones: 28 } },
        { kind: "filter", pass: "low", cutoff: 2400, peak: 0, track: 0, touch: 1.5, hears: [2] },
        { kind: "level", hears: [3], by: 0 },
      ]),
      drum("Snare", [
        { kind: "envelope", rise: 0.0008, fall: 0.2, hold: 0, tail: 0.08 },
        { kind: "envelope", rise: 0.0002, fall: 0.05, hold: 0, tail: 0.05 },
        { kind: "wave", wave: "triangle", ratio: 0.72, cents: 0, level: 0.3, bend: { by: 1, semitones: 7 } },
        { kind: "noise", level: 0.36 },
        { kind: "filter", pass: "high", cutoff: 170, peak: 0, track: 0, touch: 0, hears: [2, 3] },
        { kind: "filter", pass: "low", cutoff: 5200, peak: 0.1, track: 0, touch: 1.5, hears: [4] },
        { kind: "level", hears: [5], by: 0 },
      ]),
      drum("Hat", [
        { kind: "envelope", rise: 0.0005, fall: 0.055, hold: 0, tail: 0.03 },
        { kind: "noise", level: 0.34 },
        { kind: "filter", pass: "high", cutoff: 7200, peak: 0.2, track: 0, touch: 0.6, hears: [1] },
        { kind: "level", hears: [2], by: 0 },
      ]),
    ],
  },
];

export function preset(name: string): Preset {
  const found = presets.find((each) => each.name === name);
  if (!found) throw new Error(`There is no sound called ${name}.`);
  return found;
}

/** The stages you hold when you're at a sound: its last level, that level's envelope and the last filter. */
export function handles(patch: Patch): { envelope: number; filter: number; wave: number } {
  const level = patch.stages.findLast((stage) => stage.kind === "level");
  return {
    envelope: level?.kind === "level" ? level.by : -1,
    filter: patch.stages.findLastIndex((stage) => stage.kind === "filter"),
    wave: patch.stages.findIndex((stage, index) =>
      stage.kind === "wave" &&
      !patch.stages.some((other) =>
        other.kind === "level" && other.by !== level?.by &&
        other.hears.includes(index)
      )
    ),
  };
}
