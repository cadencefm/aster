// A record's names, as its type has them. TypeScript gives plain strings, because there could be more in an
// object than its type says. Ours have nothing else in them: we write them ourselves, and check files first.

export const keysOf = <T extends object>(record: T) => Object.keys(record) as (keyof T & string)[];

export const entriesOf = <K extends string, V>(record: Readonly<Record<K, V>>) =>
  Object.entries(record) as [K, V][];

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;
