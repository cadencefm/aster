// A record's names, as its type has them. TypeScript gives plain strings, because there could be more in an
// object than its type says. Ours have nothing else in them: we write them ourselves, and check files first.

export const keysOf = <T extends object>(record: T) => Object.keys(record) as (keyof T & string)[];

export const entriesOf = <K extends string, V>(record: Readonly<Partial<Record<K, V>>>) =>
  Object.entries(record) as [K, V][];

/** The same names, each with something made from what it had. */
export const mapped = <K extends string, V, W>(
  record: Readonly<Record<K, V>>,
  to: (value: V, name: K) => W,
) =>
  Object.fromEntries(entriesOf<K, V>(record).map(([name, value]) => [name, to(value, name)])) as Record<K, W>;

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;
