// One cycle of each wave, built from sines up to the highest harmonic that
// fits. Each table covers a third of an octave, so a high note never folds back
// and a low one keeps its brightness.
import type { WaveShape } from "../song/model.ts";

export const TABLE = 2048;
const PER_OCTAVE = 3;
const LOWEST = 16;

const strength: Record<Exclude<WaveShape, "sine">, (harmonic: number) => number> = {
  saw: (n) => (n % 2 ? 1 : -1) * 2 / (Math.PI * n),
  square: (n) => n % 2 ? 4 / (Math.PI * n) : 0,
  triangle: (n) => n % 2 ? (n % 4 === 1 ? 1 : -1) * 8 / (Math.PI * n) ** 2 : 0,
};

export class Tables {
  readonly #rate: number;
  readonly #sine = new Float32Array(TABLE + 1);
  readonly #sets = new Map<WaveShape, Float32Array[]>();

  constructor(rate: number) {
    this.#rate = rate;
    const count = Math.ceil(Math.log2(rate / 2 / LOWEST) * PER_OCTAVE);
    const cycle = Float64Array.from({ length: TABLE }, (_, i) => Math.sin(2 * Math.PI * i / TABLE));
    for (let i = 0; i <= TABLE; i++) this.#sine[i] = cycle[i % TABLE]!;
    for (const wave of ["saw", "square", "triangle"] as const) {
      const set: Float32Array[] = [];
      const sum = new Float64Array(TABLE);
      let harmonic = 0;
      // The highest table holds the fewest harmonics. Each lower one adds more.
      for (let index = count; index >= 0; index--) {
        const top = Math.min(
          TABLE / 2 - 1,
          Math.floor(rate / 2 / (LOWEST * 2 ** ((index + 1) / PER_OCTAVE))),
        );
        while (harmonic < Math.max(1, top)) {
          const amount = strength[wave](++harmonic);
          if (amount) { for (let i = 0; i < TABLE; i++) sum[i]! += amount * cycle[i * harmonic % TABLE]!; }
        }
        const table = new Float32Array(TABLE + 1);
        for (let i = 0; i <= TABLE; i++) table[i] = sum[i % TABLE]!;
        set[index] = table;
      }
      this.#sets.set(wave, set);
    }
  }

  pick(wave: WaveShape, hz: number): Float32Array {
    if (wave === "sine") return this.#sine;
    const set = this.#sets.get(wave)!;
    const index = Math.floor(Math.log2(Math.max(LOWEST, Math.min(hz, this.#rate / 2)) / LOWEST) * PER_OCTAVE);
    return set[Math.min(index, set.length - 1)]!;
  }
}
