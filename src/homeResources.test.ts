// The Home resource board's layout: the game's own order (every tier family
// Rare < Epic < Legendary < Mythical), and a big group split into titled rows
// — a row the SSOT names, a family of same-named tiers, and one untitled row
// of the rest, which leads.

import gameSurface from "./gameSurface";
import { GROUP_LABELS, ROW_LABELS, groupedResources, resourceRows } from "./pages/HomePage";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`homeResources: ${what}`);
};

const groupDef = (id: string) => {
  const g = (
    gameSurface.resourceGroups as {
      id: string;
      prefixes?: string[];
      rowOf?: Record<string, string>;
    }[]
  ).find((x) => x.id === id);
  if (!g) throw new Error(`homeResources: no SSOT group ${id}`);
  return g;
};

// Forge materials held in scrambled order come back rarity-first.
{
  const held = {
    Forge_NetherSpiderEggsLeg: 1,
    Forge_NetherSpiderEggsRare: 1,
    Forge_NetherSpiderEggsEpic: 1,
  };
  const forge = groupedResources(held).find((g) => g.id === "forge");
  ok(
    forge?.names.join() ===
      "Forge_NetherSpiderEggsRare,Forge_NetherSpiderEggsEpic,Forge_NetherSpiderEggsLeg",
    "a family runs Rare, Epic, Legendary",
  );
}

// Fifteen potions: one titled row per affinity, lowest grade first.
{
  const g = groupDef("potions");
  const names = ["Magic", "Force", "Spirit", "Void", "Arcane"].flatMap((a) =>
    ["Low", "Mid", "High"].map((grade) => `Orb_${a}${grade}`),
  );
  const rows = resourceRows(names, g.prefixes ?? [], g.rowOf);
  ok(rows.length === 5, "a row per affinity");
  ok(
    rows.every((r) => r.title && "row" in r.title),
    "every affinity row is titled",
  );
  ok(rows[0].names.join() === "Orb_MagicLow,Orb_MagicMid,Orb_MagicHigh", "each row in grade order");
}

// Forge: the one-offs lead untitled, each family follows under its game name.
{
  const names = [
    "Forge_Magisteel",
    "Forge_Corehammer",
    ...["Soulstone", "Bloodstone", "NetherSpiderEggs", "ScarabClaws"].flatMap((m) =>
      ["Rare", "Epic", "Leg"].map((tier) => `Forge_${m}${tier}`),
    ),
  ];
  const rows = resourceRows(names, ["Forge_"]);
  ok(rows[0].title === null && rows[0].names.length === 2, "the one-offs lead, untitled");
  ok(
    rows.slice(1).every((r) => r.title && "family" in r.title && r.names.length === 3),
    "then a row per family",
  );
}

// Dungeons: a mode's row keeps its own tiers (both Redraw Tokens stay in the
// Grim Forest row); tiers outside a mode row (the Crypt Keys) get their family.
{
  const g = groupDef("dungeons");
  const names = [
    "FractionWarKey_OgrynTribes",
    "FractionWarKey_DarkElves",
    "CursedCity_QuestPoint_Hard",
    "FoggyForest_Energy",
    "FoggyForest_Normal_Coin",
    "FoggyForest_Normal_Gold",
    "FoggyForest_Normal_MainBossKey",
    "FoggyForest_Normal_RollRefresh",
    "FoggyForest_Hard_Coin",
    "FoggyForest_Hard_RollRefresh",
    "ChampionJourney_Key",
    "ChampionJourney_RerunKey",
    "FoggyForest_Normal_TreasureHuntPart",
  ];
  const rows = resourceRows(names, g.prefixes ?? [], g.rowOf);
  ok(
    rows.every((r) => r.title !== null),
    "every dungeon row is titled",
  );
  const forest = rows.find(
    (r) => r.title && "row" in r.title && r.title.row === g.rowOf?.FoggyForest,
  );
  ok(forest?.names.includes("FoggyForest_Hard_RollRefresh") === true, "a mode row keeps its tiers");
  ok(
    rows.some((r) => r.title && "family" in r.title && r.names.length === 2),
    "the faction keys are a family row",
  );
}

// A small group stays one untitled row.
ok(resourceRows(["Energy", "Silver"], []).length === 1, "a small group is not split");

// Every SSOT group and row is named in the catalog: an id the tables miss
// would read as "Other" beside the real Other group, or as a blank title.
for (const g of gameSurface.resourceGroups as { id: string; rowOf?: Record<string, string> }[]) {
  ok(g.id in GROUP_LABELS, `group ${g.id} has a label`);
  for (const row of Object.values(g.rowOf ?? {})) ok(row in ROW_LABELS, `row ${row} has a label`);
}
