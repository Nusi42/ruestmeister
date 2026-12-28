// THE COPY NUMBERS AS STORED (`COPY_NUMBERS_FAMILY`): the one loader, the one
// writer, and who gets which number. What a surface shows is `copyMarks.ts`.
//
// A number stays with its copy: leveling or using her changes nothing. She
// keeps it in the reserve vault too, where she shows none. It is free again
// once she is gone from the account.
import { COPY_NUMBERS_FAMILY } from "./appConsts";
import { copiesToTell, showCopyMarks, type CopyNumbers } from "./copyMarks";
import { baseTypeId } from "./heroKind";
import type { AccountData, UiChampion } from "./optimizer/model";
import { sharedFamily } from "./storage";

export type CopyNumberDoc = { numbers: CopyNumbers };
type Account = Pick<AccountData, "accountId" | "champions" | "teams" | "usage">;

/** No account holds this many copies. An imported file can claim any number,
 *  and writing a huge one as a numeral would never end. */
const MAX_COPY_NUMBER = 9999;

/** THE loader: an entry that is no whole number from 1 to the most there can
 *  be is dropped. */
export function decodeCopyNumbers(raw: unknown): CopyNumberDoc {
  const stored = (raw as { numbers?: unknown } | null)?.numbers;
  const numbers: Record<string, number> = {};
  if (stored && typeof stored === "object")
    for (const [id, n] of Object.entries(stored))
      if (Number.isInteger(n) && n >= 1 && n <= MAX_COPY_NUMBER) numbers[id] = n as number;
  return { numbers };
}

const store = sharedFamily(COPY_NUMBERS_FAMILY, decodeCopyNumbers);

/** Who is numbered first: a saved team's member, then the one used last,
 *  then the strongest. */
function firstOrder(data: Account): (a: UiChampion, b: UiChampion) => number {
  const inTeam = new Set(Object.values(data.teams.teams).flatMap((t) => t.order));
  const used = (c: UiChampion) => data.usage.champions.get(c.id)?.lastMs ?? 0;
  return (a, b) =>
    Number(inTeam.has(b.id)) - Number(inTeam.has(a.id)) ||
    used(b) - used(a) ||
    b.grade - a.grade ||
    b.level - a.level ||
    b.ascension - a.ascension ||
    b.empower - a.empower ||
    a.id - b.id;
}

/** `stored` with a number for every copy that needs one — the lowest free of
 *  her kind — and without the ones of champions gone from the account. The
 *  same object when nothing changes, so nothing is saved. */
export function numbered(stored: CopyNumbers, data: Account): CopyNumbers {
  // An account read without champions says nothing about who is gone.
  if (data.champions.length === 0) return stored;
  const next: Record<string, number> = {};
  const taken = new Map<number, Set<number>>();
  for (const c of data.champions) {
    const n = stored[String(c.id)];
    if (!n) continue;
    const base = baseTypeId(c.typeId);
    const kind = taken.get(base) ?? new Set<number>();
    taken.set(base, kind);
    // Two of a kind never share one (a store put together from two).
    if (kind.has(n)) continue;
    kind.add(n);
    next[String(c.id)] = n;
  }
  const order = firstOrder(data);
  for (const [base, copies] of copiesToTell(data.champions)) {
    const kind = taken.get(base) ?? new Set<number>();
    for (const c of copies.filter((x) => !next[String(x.id)]).sort(order)) {
      let n = 1;
      while (kind.has(n)) n++;
      kind.add(n);
      next[String(c.id)] = n;
    }
  }
  const ids = Object.keys(next);
  return ids.length === Object.keys(stored).length && ids.every((id) => next[id] === stored[id])
    ? stored
    : next;
}

/** Champion `heroId` gets number `n`; the copy that had it takes hers. */
export function withCopyNumber(
  stored: CopyNumbers,
  champions: readonly UiChampion[],
  heroId: number,
  n: number,
): CopyNumbers {
  const her = champions.find((c) => c.id === heroId);
  const was = stored[String(heroId)];
  if (!her || !was || was === n) return stored;
  const base = baseTypeId(her.typeId);
  const other = champions.find(
    (c) => c.id !== heroId && baseTypeId(c.typeId) === base && stored[String(c.id)] === n,
  );
  return { ...stored, [heroId]: n, ...(other && { [other.id]: was }) };
}

let on = true;
let account: Account | null = null;

async function change(f: (stored: CopyNumbers, data: Account) => CopyNumbers): Promise<void> {
  const data = account;
  if (!data || !on) return;
  const doc = await store.change(data.accountId, (d) => {
    const numbers = numbered(f(d.numbers, data), data);
    return numbers === d.numbers ? d : { numbers };
  });
  // Another account, a newer read or the switch may have come in between.
  if (on && account === data) showCopyMarks(data.champions, doc.numbers);
}

const settle = () => void change((stored) => stored).catch(console.warn);

/** The account every surface shows now (`useAccount`). */
export function publishCopies(data: Account | null): void {
  const same = data?.accountId === account?.accountId && data?.champions === account?.champions;
  if (data?.accountId !== account?.accountId) showCopyMarks([], {});
  if (same && account) {
    // Teams or tags moved: they only matter to the next Reset.
    account = data && Object.assign(account, data);
    return;
  }
  account = data && { ...data };
  settle();
}

/** Settings › Champion lists: the switch. Off keeps the stored numbers. */
export function setCopyMarksOn(value: boolean): void {
  if (value === on) return;
  on = value;
  if (on) settle();
  else showCopyMarks([], {});
}

/** Settings › Champion lists: Reset — every number is given out again. False
 *  when nothing was: switched off, or no account. */
export async function resetCopyNumbers(): Promise<boolean> {
  if (!on || !account) return false;
  await change(() => ({}));
  return true;
}

/** Her menu's Copy number: she takes `n`, its holder takes hers. */
export const setCopyNumber = (heroId: number, n: number): Promise<void> =>
  change((stored, data) => withCopyNumber(stored, data.champions, heroId, n));

/** The numbers her menu offers: one per copy of her kind, hers included, by
 *  number. Empty where she has none. */
export function copyNumbersOf(
  champions: readonly UiChampion[],
  heroId: number,
  markOf: (c: UiChampion) => { n: number } | null,
): number[] {
  const her = champions.find((c) => c.id === heroId);
  if (!her || !markOf(her)) return [];
  const base = baseTypeId(her.typeId);
  return champions
    .flatMap((c) => (baseTypeId(c.typeId) === base ? (markOf(c)?.n ?? []) : []))
    .sort((a, b) => a - b);
}
