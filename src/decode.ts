// The field guards a stored document's loader reads through — one copy, so
// every loader agrees on what a number is.

/** A finite number, else `d` (0 unless given; pass null for "none"). */
export const num = <D = number>(v: unknown, d: D = 0 as D): number | D =>
  typeof v === "number" && Number.isFinite(v) ? v : d;

/** A finite number rounded to a whole one in 0..`max`, else `d`. */
export const whole = (v: unknown, d: number, max = Infinity): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : d;

/** A string, else `d` ("" unless given). */
export const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);

/** An array, else none. */
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** One of `allowed`, else `d`. */
export const oneOf = <T extends string | number>(v: unknown, allowed: readonly T[], d: T): T =>
  allowed.includes(v as T) ? (v as T) : d;

/** The numbers of an array, else none. */
export const nums = (v: unknown): number[] =>
  arr(v).filter((x): x is number => typeof x === "number");

/** The strings of an array, else none. */
export const strs = (v: unknown): string[] =>
  arr(v).filter((x): x is string => typeof x === "string");

/** An array of finite numbers, copied — null when it is not one, or any
 *  item is not a finite number (a row that is all or nothing). */
export const finiteNums = (v: unknown): number[] | null =>
  Array.isArray(v) && v.every((x) => num(x, null) != null) ? [...(v as number[])] : null;
