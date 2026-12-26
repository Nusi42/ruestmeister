// A team remembers what its saved pieces WERE (`TeamGearEntry.pieces`), so a
// sold piece still counts in the saved column.
import {
  decodeTeams,
  defaultTeams,
  newTeam,
  savedPieceIndex,
  teamStatPreview,
  teamsWithNew,
  withPieceSnapshots,
  type UiChampion,
  type UiPiece,
} from "./optimizer/model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`teamPieces: ${what}`);
};

const piece = (id: number, hp: number): UiPiece => ({
  id,
  slot: 1,
  set: 0,
  rank: 6,
  rarity: 5,
  level: 16,
  ascendLevel: 0,
  locked: true,
  requiredFaction: 0,
  mainKey: null,
  lines: [{ stat: 0, flat: true, value: hp, rolls: 0, glyph: 0, myth: 0, kind: "primary" }],
  anomalous: [],
  owner: 7,
  inbox: false,
  reworked: false,
});
const WORN = piece(11, 100);
const SAVED = piece(12, 300);
const champ = {
  id: 7,
  base: [1000, 10],
  totalBonus: [100, 0],
  masteryIds: [],
  equipped: { "1": WORN.id },
} as unknown as UiChampion;

let team = newTeam("t", defaultTeams(), {});
team = { ...team, entries: { "7": { savedAt: 1, gear: { "1": SAVED.id } } } };
const teams = teamsWithNew(defaultTeams(), "a", team);

// Saved while the piece was there: the snapshot is its content, not its moment.
const vault = new Map([WORN, SAVED].map((p) => [p.id, p]));
const stamped = withPieceSnapshots(teams, vault);
const entry = stamped.teams.a!.entries["7"]!;
const snap = entry.pieces?.["12"];
ok(snap?.lines[0]?.value === 300, "the saved piece is recorded");
ok(snap != null && !("owner" in snap) && !("locked" in snap), "without who wears it or its lock");
ok(withPieceSnapshots(stamped, vault) === stamped, "nothing moved: the same object back");

// Sold: the saved column is still the build as saved.
const sold = new Map([[WORN.id, WORN]]);
ok(teamStatPreview(champ, entry, sold)?.saved[0] === 1300, "a sold piece still counts");
ok(savedPieceIndex(entry, sold).get(12)?.owner === null, "drawn as worn by nobody");
ok(savedPieceIndex(entry, vault) === vault, "nothing gone: the vault itself");
ok(
  teamStatPreview(champ, team.entries["7"]!, sold)?.saved[0] === 1100,
  "saved before snapshots: a gone slot keeps her current gear",
);

// A save without the piece in hand keeps what it was.
ok(withPieceSnapshots(stamped, sold) === stamped, "a vault without it never forgets it");
ok(withPieceSnapshots(stamped, new Map()) === stamped, "nor does an empty one");

// A piece no longer saved takes its snapshot with it.
const resaved = {
  ...stamped,
  teams: {
    a: { ...stamped.teams.a!, entries: { "7": { ...entry, gear: { "1": WORN.id } } } },
  },
};
const swapped = withPieceSnapshots(resaved, sold).teams.a!.entries["7"]!;
ok(Object.keys(swapped.pieces ?? {}).join(",") === "11", "only saved pieces are kept");

// Stored and read back; junk and strays are dropped.
const back = decodeTeams(JSON.parse(JSON.stringify(stamped))).teams.a!.entries["7"]!;
ok(back.pieces?.["12"]?.lines[0]?.value === 300, "the snapshot survives the store");
const junk = decodeTeams({
  ...stamped,
  teams: {
    a: { ...stamped.teams.a!, entries: { "7": { ...entry, pieces: { "99": snap, "12": 5 } } } },
  },
}).teams.a!.entries["7"]!;
ok(junk.pieces === undefined, "a stray id and a malformed record read as none");
