/**
 * Who gets which copy number, and that it stays hers.
 *
 * Run: `npm run test:unit`.
 */
import { copiesToTell } from "./copyMarks";
import { decodeCopyNumbers, numbered, withCopyNumber } from "./copyNumberStore";
import { NO_USAGE } from "./usage";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`copyNumberStore: ${what}`);
};

type Data = Parameters<typeof numbered>[1];
type Champ = Data["champions"][number];
const KAEL = 1510;
/** Made-up ids; `grade` is all that tells their strength. */
const champ = (id: number, grade: number, more: Partial<Champ> = {}) =>
  ({
    id,
    typeId: KAEL,
    grade,
    level: 1,
    ascension: 0,
    empower: 0,
    inReserve: false,
    ...more,
  }) as Champ;
const data = (champions: Champ[], team: number[] = [], used: [number, number][] = []) =>
  ({
    accountId: "a",
    champions,
    teams: { teams: { t: { order: team } } },
    usage: {
      ...NO_USAGE,
      champions: new Map(used.map(([id, lastMs]) => [id, { lastMs }])),
    },
  }) as unknown as Data;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const three = [champ(1, 4), champ(2, 6), champ(3, 5)];
ok(same(numbered({}, data(three)), { 1: 3, 2: 1, 3: 2 }), "the strongest is I");
ok(same(numbered({}, data(three, [], [[1, 9]])), { 1: 1, 2: 2, 3: 3 }), "one used goes first");
ok(
  same(numbered({}, data(three, [3], [[1, 9]])), { 1: 2, 2: 3, 3: 1 }),
  "a team's member before one used",
);

const first = numbered({}, data(three));
const grown = [champ(1, 6, { level: 60, typeId: KAEL + 6 }), champ(2, 6), champ(3, 5)];
ok(numbered(first, data(grown, [1])) === first, "leveled and ascended: the same numbers");
ok(
  same(numbered(first, data([three[0]!, three[2]!, champ(4, 6)])), { 1: 3, 3: 2, 4: 1 }),
  "a new copy takes the number of one who is gone",
);
const stored = [champ(1, 4, { inReserve: true }), three[1]!, three[2]!];
ok(numbered(first, data(stored)) === first, "she keeps her number in the reserve vault");
ok(copiesToTell(stored).get(KAEL)?.length === 2, "and is told apart from nobody there");
ok(copiesToTell([three[0]!, champ(9, 6, { typeId: 4750 })]).size === 0, "only copies are numbered");
ok(numbered(first, data([])) === first, "an account read empty forgets nobody");
ok(same(numbered({ 1: 1, 2: 1 }, data(three.slice(0, 2))), { 1: 1, 2: 2 }), "never one twice");

ok(same(withCopyNumber(first, three, 1, 1), { 1: 1, 2: 3, 3: 2 }), "the two swap");
ok(withCopyNumber(first, three, 1, 3) === first, "her own number: nothing changes");

ok(
  same(decodeCopyNumbers({ numbers: { 1: 2, 2: 0, 3: "x", 4: 1.5, 5: 1e18 } }), {
    numbers: { 1: 2 },
  }),
  "only whole numbers from 1 are read",
);
ok(same(decodeCopyNumbers(null), { numbers: {} }), "nothing stored");
