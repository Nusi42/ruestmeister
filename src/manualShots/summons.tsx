/**
 * The Shard Tracker's cards as its manual shows them (`pageManual.tsx`): the
 * real card and the real altar, fed made-up counts with nothing wired. The
 * shards and their rarities come from the SSOT, so no game string is typed
 * here. The first card has a rarity without Mercy, one that waits for it and
 * one that is in it, so every Mercy glyph is there to pin.
 */
import Box from "@mui/material/Box";
import type { DropRule, GameEvent, Summon, SummonsDoc } from "../api";
import type { Held } from "../accountBoard";
import gameSurface from "../gameSurface";
import type { ManualShot } from "../pageManual";
import { artOf, colorOf, ringOf, ShardCard, SummonEventsCard } from "../pages/SummonsPage";
import { useT } from "../i18n";
import { ALTAR_PX, ShardAltar } from "../summons/summonArt";
import { CONTROLS } from "../theme";
import { noop } from "./example";

const ORDER = gameSurface.staticData.heroType.rarityOrder;
const [RARE, EPIC, LEGENDARY, MYTHICAL] = [ORDER[2]!, ORDER[3]!, ORDER[4]!, ORDER[5]!];
const KINDS = gameSurface.summons.shardKinds;
const WIDTH = CONTROLS.shardTracker.cardMinW;

/** Champions for the strip, a whole x10: kinds the game ships portraits for,
 *  on no account. */
const FACES = [3560, 4420, 4630, 3560, 4420, 4630, 3560, 4420, 4630, 3560];

/** One kind's document: its rules, counts and last summons. */
function docOf(
  kind: string,
  rules: DropRule[],
  counts: Record<string, number>,
  more: { gameCounts?: boolean; event?: DropRule[] } = {},
): SummonsDoc {
  const history = FACES.map((typeId, i): Summon => ({
    atMs: 0,
    kind,
    heroId: i + 1,
    typeId,
    rarity: EPIC,
    unsure: false,
    took: 3 + (i % 4),
  }));
  // Older than the strip shows: the last Legendary, for its Last cell.
  history.push({
    atMs: 0,
    kind,
    heroId: FACES.length + 1,
    typeId: 4630,
    rarity: LEGENDARY,
    unsure: false,
    took: 143,
  });
  return {
    counts: { [kind]: counts },
    setMs: {},
    history,
    seen: { [kind]: 240 },
    hits: { [kind]: { [RARE]: 198, [EPIC]: 39, [LEGENDARY]: 3 } },
    rules: [{ kind, rules, gameCounts: more.gameCounts ?? false, price: 1 }],
    rulesMs: 0,
    events: more.event ? [{ kind, name: "", fromMs: 0, toMs: 86_400_000, rules: more.event }] : [],
  };
}

const cardShot = (kind: string, doc: SummonsDoc, held: Held): ManualShot => ({
  width: WIDTH,
  Shot: () => (
    <ShardCard
      kind={kind}
      doc={doc}
      nowMs={0}
      mountMs={0}
      nameOf={() => null}
      onSet={noop}
      held={held}
    />
  ),
});

/** The shard with every case: Epic without Mercy, Legendary waiting for it,
 *  Mythical in it. Enough held that Mercy makes one Mythical certain. */
export const CARD_SHOT = cardShot(
  KINDS.mythical,
  docOf(
    KINDS.mythical,
    [
      { rarity: RARE, chance: 0.825 },
      { rarity: EPIC, chance: 0.16 },
      { rarity: LEGENDARY, chance: 0.01, step: 0.01, from: 75 },
      { rarity: MYTHICAL, chance: 0.005, step: 0.1, from: 200 },
    ],
    { [EPIC]: 3, [LEGENDARY]: 12, [MYTHICAL]: 201 },
  ),
  30,
);

/** A shard while a summon event doubles its Legendary chance. */
export const EVENT_SHOT = cardShot(
  KINDS.ancient,
  docOf(
    KINDS.ancient,
    [
      { rarity: RARE, chance: 0.915 },
      { rarity: EPIC, chance: 0.08, step: 0.02, from: 20 },
      { rarity: LEGENDARY, chance: 0.005, step: 0.05, from: 200 },
    ],
    { [EPIC]: 4, [LEGENDARY]: 60 },
    { event: [{ rarity: LEGENDARY, chance: 0.01 }] },
  ),
  30,
);

/** Cursed Remnants: the kind whose count the game keeps. */
const REMNANT = gameSurface.summons.remnant.kind;
export const REMNANT_SHOT = cardShot(
  REMNANT,
  docOf(
    REMNANT,
    [
      { rarity: EPIC, chance: 0.975 },
      { rarity: MYTHICAL, chance: 0.025, step: 0.01, from: 24 },
    ],
    { [MYTHICAL]: 9 },
    { gameCounts: true },
  ),
  5,
);

/** The rings tab's shard: one ring, so its parts stand apart. Mercy starts at
 *  12 of the 58 summons to a certain one. */
const RING_KIND = KINDS.legendary;
const RING_RULE = { rarity: LEGENDARY, chance: 0.06, step: 0.02, from: 12 };

/** The altar alone: its ring is what the tab explains. */
function Rings({ count }: { count: number }) {
  const color = colorOf(RING_KIND);
  const art = artOf(RING_KIND);
  return (
    <Box sx={{ display: "flex", justifyContent: "center" }}>
      <ShardAltar
        kind={`manual-${RING_KIND}-${count}`}
        icon={art.icon}
        art={art.art}
        name={art.name}
        color={color}
        rings={[ringOf(RING_RULE, count)]}
        event={false}
        burstKey={null}
        burstColor={color}
      />
    </Box>
  );
}

/** The count still before Mercy. */
export const RINGS_SHOT: ManualShot = { width: ALTAR_PX, Shot: () => <Rings count={6} /> };
/** The same ring once Mercy adds. */
export const RINGS_MERCY_SHOT: ManualShot = { width: ALTAR_PX, Shot: () => <Rings count={30} /> };

/** A made-up Champion Chase: points for each champion summoned, its next
 *  milestone paying a champion. */
function EventsCard() {
  const t = useT();
  const E = gameSurface.leveling.events;
  const event: GameEvent = {
    id: 1,
    title: t("manual.summons.example.event"),
    state: E.runningState,
    startsAt: null,
    endsAt: null,
    points: 1_240,
    milestones: [
      { id: 1, points: 500, rewards: [] },
      { id: 2, points: 2_000, rewards: [{ kind: "hero", id: FACES[2]!, count: 1 }] },
    ],
    rules: [{ action: E.heroSummonAction, points: 10, conditions: {} }],
    farmable: false,
  };
  return <SummonEventsCard events={[event]} nowMs={0} heroOf={() => undefined} />;
}
export const EVENTS_SHOT: ManualShot = { width: WIDTH * 2, Shot: EventsCard };
