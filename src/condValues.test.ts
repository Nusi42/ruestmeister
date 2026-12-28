/**
 * What a condition's number can be (`valueSpec`): the unit, the ends and the
 * quick picks follow the reading and the place, and a typed number is held
 * to the ends (`clampValue`).
 *
 * Run: `npm run test:unit`.
 */
import type { FightPlace } from "./api";
import { clampValue, EFFECT_CAP, valueSpec, valueText } from "./condValues";
import { condReadOut } from "./condReadOut";
import gameSurface from "./gameSurface";
import { translate, type I18nKey, type TParams } from "./i18n";

const t = (k: I18nKey, p?: TParams) => translate("en-US", k, p);
const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`condValues: ${what}`);
};

const self = { s: "self" } as const;
const anyEnemy = { s: "enemy", pick: { p: "atLeast", n: 1 } } as const;
const chimera: FightPlace = { t: "clanBoss", boss: "chimera", difficulty: "Hard", stageId: null };
const hydra: FightPlace = { t: "clanBoss", boss: "hydra", difficulty: "Hard", stageId: null };

{
  const hp = valueSpec({ m: "hpPct" }, self, null);
  ok(hp.unit === "%" && hp.min === 0 && hp.max === 100, "HP % runs 0 to 100 %");
  ok(hp.picks[0] === 0 && hp.picks[hp.picks.length - 1] === 100, "its picks span both ends");
  ok(valueText(t, hp, 40) === "40 %", "the unit follows the number");
  ok(clampValue(hp, 140) === 100 && clampValue(hp, -5) === 0, "a typed number is held to the ends");
}

{
  const one = valueSpec({ m: "debuffCount" }, anyEnemy, null);
  ok(one.max === EFFECT_CAP && EFFECT_CAP === 11, "one champion's debuffs stop at 11");
  ok(one.picks.includes(EFFECT_CAP), "the cap is a pick");
  const side = valueSpec({ m: "buffCount" }, { s: "team" }, null);
  ok(side.max != null && side.max > EFFECT_CAP, "a side adds up past one champion's cap");
}

{
  const turns = valueSpec({ m: "effectTurns", kind: "Poison" }, anyEnemy, null);
  ok(turns.max === null, "an effect's turns are open-ended");
  ok(turns.picks.join() === "0,1,2,3,4,5", "the usual ones run 0 to 5");
}

{
  const kit = gameSurface.battle.skillKit;
  const end = kit.chimeraFormSequence.length * kit.chimeraTurnsPerForm;
  const boss = valueSpec({ m: "turn" }, anyEnemy, chimera);
  ok(boss.max === end && end === 65, "the Chimera's own turns end at 65");
  ok(boss.picks[boss.picks.length - 1] === end, "the last pick is the fight's end");
  const ours = valueSpec({ m: "turn" }, self, chimera);
  ok(ours.max !== end, "our own turns are not the boss's clock");
  const counted = (side: "ally" | "enemy") =>
    valueSpec({ m: "turn" }, { s: "counted" }, chimera, { side, n: 1 }).max;
  ok(counted("enemy") === end, "a counted enemy's are");
  ok(counted("ally") === ours.max, "a counted ally's are not");
}

{
  const all = valueSpec({ m: "battleTurn" }, { s: "battle" }, null);
  ok(all.max === 1500 && all.picks.join() === "0,1,1000,1500", "all units: 0, 1, 1000, 1500");
  const h = valueSpec({ m: "battleTurn" }, { s: "battle" }, hydra);
  ok(h.max === 1000 && h.picks[h.picks.length - 1] === 1000, "the Hydra ends at 1000");
}

{
  const open = valueSpec({ m: "damageDealt" }, { s: "team" }, null);
  ok(open.max === null && open.picks.length === 0 && open.unit === null, "damage is a bare field");
}

{
  // The line said whole (`condReadOut`): one sentence per reading, the
  // compare word and the unit in it; a yes/no reading keeps its own sentence.
  const said = condReadOut(
    t,
    {
      t: "cond",
      id: "c1",
      subject: anyEnemy,
      metric: { m: "hpPct" },
      cmp: "lt",
      value: { v: "lit", n: 40 },
    },
    null,
  );
  ok(said.endsWith("is below 40 %."), `HP % reads as a sentence: ${said}`);
  const turn = condReadOut(
    t,
    {
      t: "cond",
      id: "c2",
      subject: { s: "battle" },
      metric: { m: "battleTurn" },
      cmp: "gte",
      value: { v: "lit", n: 50 },
    },
    null,
  );
  ok(turn === "The battle turn is at least 50.", `a battle-wide reading has no whom: ${turn}`);
}
