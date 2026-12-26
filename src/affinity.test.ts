/**
 * Affinity is a fact of two champion types: ahead, behind or even, for any
 * ascension variant, unknown where either is — and a battle plan reads it
 * without a damage estimate.
 *
 * Run: `npm run test:unit`.
 */
import { affinityEdge, affinityOf, setAffinities } from "./affinity";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(what);
};

const [MAGIC, FORCE, SPIRIT, VOID, ODD] = [100, 110, 120, 130, 140];
ok(affinityEdge(MAGIC, SPIRIT) === null, "nothing loaded: unknown, never even");
setAffinities({
  [MAGIC]: "Magic",
  [FORCE]: "Force",
  [SPIRIT]: "Spirit",
  [VOID]: "Void",
  [ODD]: "Magic",
  [ODD + 3]: "Void",
});

ok(affinityEdge(MAGIC, SPIRIT) === 1, "Magic is ahead of Spirit");
ok(affinityEdge(SPIRIT, FORCE) === 1, "Spirit is ahead of Force");
ok(affinityEdge(FORCE, MAGIC) === 1, "Force is ahead of Magic");
ok(affinityEdge(SPIRIT, MAGIC) === -1, "and each is behind the other way round");
ok(affinityEdge(MAGIC, MAGIC) === 0, "the same is even");
ok(affinityEdge(VOID, MAGIC) === 0 && affinityEdge(MAGIC, VOID) === 0, "Void is even with all");
ok(affinityEdge(MAGIC + 6, SPIRIT + 2) === 1, "an ascension variant reads its base's");
ok(affinityOf(ODD + 3) === "Void", "a variant with one of its own keeps it");
ok(affinityEdge(MAGIC, 999_990) === null, "an unknown champion is unknown");
