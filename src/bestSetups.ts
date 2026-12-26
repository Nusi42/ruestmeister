// BEST MOVE SETUPS (a "preset" on screen, as
// `docs/wording.md` names a panel's settings saved under a name): how long Best move may try skill
// casts on one turn and how it searches aiming for the most damage, saved
// under a name and picked app-wide — in Settings › Best move or from the
// brain button's menu on the Battle page. Two ship with the app and cannot
// be edited; the user's own are copies of one, kept in the config
// (`appconfig::BestSetup`). The one in use is `battle_model.setup`; "" or an
// id no longer there is the shipped default.

import type { AppConfig, BestSetup } from "./api";
import type { I18nKey, TranslateFn } from "./i18n";

type Model = AppConfig["battle_model"];

/** A shipped setup: its name is words, from the catalog. */
type Shipped = BestSetup & { nameKey: I18nKey };

/** The setups the app ships, the default first.
 *  Their values are the user's. */
export const SHIPPED_SETUPS: readonly Shipped[] = [
  {
    id: "shipped:quick",
    name: "",
    nameKey: "bestSetup.quick",
    // The user's.
    budget_ms: 5_000,
    damage: {
      min_depth: 1,
      max_depth: 2,
      leaf: "ai",
      leaf_n: 6,
      score: "pace",
      follow: 1,
      follow_from_end: true,
      cut: false,
      slack: 1,
    },
  },
  {
    id: "shipped:deep",
    name: "",
    nameKey: "bestSetup.deep",
    // The user's.
    budget_ms: 15_000,
    damage: {
      min_depth: 3,
      max_depth: 7,
      leaf: "none",
      leaf_n: 2,
      score: "pace",
      follow: 2,
      follow_from_end: true,
      cut: false,
      slack: 1,
    },
  },
];

export const isShipped = (s: BestSetup): s is Shipped => s.id.startsWith("shipped:");

/** Every setup, the shipped ones first. */
export const allSetups = (m: Model): BestSetup[] => [...SHIPPED_SETUPS, ...m.setups];

/** The setup Best move plays by. */
export const setupInUse = (m: Model): BestSetup =>
  allSetups(m).find((s) => s.id === m.setup) ?? SHIPPED_SETUPS[0]!;

/** A setup's name as the user reads it. */
export const setupName = (t: TranslateFn, s: BestSetup): string =>
  isShipped(s) ? t(s.nameKey) : s.name;

/** A new setup of the user's: a copy of `from` under `name`. */
export const copySetup = (from: BestSetup, name: string): BestSetup => ({
  id: `own:${Date.now().toString(36)}`,
  name,
  budget_ms: from.budget_ms,
  damage: { ...from.damage },
});
