/**
 * `preciseStat`: the decimals a Results cell's hover adds — SPD always,
 * C.RATE only from 99.0% to under 100%, nothing for any other stat. And
 * `fmtStatValue`, the rounded cell itself.
 *
 * Run: `npm run test:unit`.
 */
import {
  ATK_AXIS,
  CRIT_DMG_AXIS,
  CRIT_RATE_AXIS,
  SPD_AXIS,
  TWO_DECIMALS,
  fmtStatAmount,
  fmtStatValue,
  preciseStat,
} from "./model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`preciseStat: ${what}`);
};
const two = (v: number) => TWO_DECIMALS.format(v);

ok(preciseStat(SPD_AXIS, 251.437) === two(251.44), "SPD always reads two decimals");
ok(preciseStat(SPD_AXIS, 251) === two(251), "a whole SPD still reads two decimals");
ok(preciseStat(CRIT_RATE_AXIS, 0.9987) === `${two(99.87)}%`, "C.RATE just under 100%");
ok(preciseStat(CRIT_RATE_AXIS, 0.99) === `${two(99)}%`, "C.RATE at exactly 99.0%");
ok(preciseStat(CRIT_RATE_AXIS, 1) == null, "C.RATE at 100% needs no decimals");
ok(preciseStat(CRIT_RATE_AXIS, 0.99996) === `${two(99.99)}%`, "under 100% never reads 100.00%");
ok(preciseStat(CRIT_RATE_AXIS, 0.989) == null, "C.RATE under 99.0% needs no decimals");
ok(preciseStat(CRIT_DMG_AXIS, 0.995) == null, "C.DMG never gets decimals");
ok(preciseStat(ATK_AXIS, 1234.56) == null, "points stats keep the cell's rounding");

// A total is rounded as the game's champion page rounds it.
ok(fmtStatValue(CRIT_RATE_AXIS, 0.9975) === "99%", "C.RATE rounds down");
ok(fmtStatValue(CRIT_RATE_AXIS, 0.8999) === "89%", "C.RATE just under a whole rounds down");
ok(fmtStatValue(CRIT_RATE_AXIS, 0.8599999975) === "86%", "fixed-point dirt is no missing percent");
ok(fmtStatValue(CRIT_DMG_AXIS, 2.1875) === "219%", "C.DMG rounds to nearest");
ok(fmtStatValue(CRIT_DMG_AXIS, 3.125) === "312%", "an exact half rounds down");
ok(fmtStatValue(SPD_AXIS, 158.96) === "159", "SPD rounds to nearest");
ok(fmtStatValue(SPD_AXIS, 186.5) === "186", "an exact SPD half rounds down");
ok(fmtStatValue(ATK_AXIS, 0.2) === "0", "no minus zero");
ok(fmtStatAmount(CRIT_RATE_AXIS, -0.0025) === "-0.2%", "a difference keeps its decimals");
