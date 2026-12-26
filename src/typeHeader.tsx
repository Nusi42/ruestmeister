// THE SHARED HEADER of every champion card that has no copy behind it — an
// average over battles, a champion type — and the identity card, which is
// that header alone. Apart from the resolver
// (`faceCard.tsx`) so the average card (`spreadCard.tsx`) can draw it too.
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { AffinityMark, RoleMark } from "./champIdentity";
import { baseTypeId } from "./heroKind";
import { useT } from "./i18n";
import { stageEnemyRow } from "./optimizer/model";
import { useAccount } from "./optimizer/useAccount";
import { ChampFace } from "./champFaceParts";
import { ChampAvatar, factionLabel } from "./rosterPicker";
import { CONTROLS } from "./theme";

/** THE SHARED HEADER of every card that has no copy behind it — an average,
 *  a type: portrait (rarity frame), affinity, role, name, faction. No level
 *  and no stars: those belong to a copy. */
export function TypeHeader({ typeId, name }: { typeId: number; name?: string | null }) {
  const t = useT();
  const { heroOf } = useAccount({ fetch: false });
  const hero = heroOf(typeId) ?? heroOf(baseTypeId(typeId));
  const shown = name || hero?.name || t("champion.gone");
  return (
    <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
      {/* Inside a plate: the face opens nothing (`noCard: inPlate`). */}
      <ChampFace champ={{ typeId }} name={shown} source={{ k: "kind", typeId }} menu={false}>
        <ChampAvatar
          // A type as a roster row: no level, no stars (a copy's).
          champ={{
            ...stageEnemyRow({ heroTypeId: typeId, level: 0, grade: 0 }, hero),
            name: shown,
          }}
          size={CONTROLS.avatar.table}
        />
      </ChampFace>
      <Stack sx={{ minWidth: 0 }}>
        <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
          {hero?.affinity && <AffinityMark affinity={hero.affinity} />}
          <RoleMark role={hero?.role ?? null} label />
          <Typography variant="label" sx={{ fontWeight: 600 }}>
            {shown}
          </Typography>
        </Stack>
        {hero?.faction && <Typography variant="hint">{factionLabel(hero.faction)}</Typography>}
      </Stack>
    </Stack>
  );
}

/** The identity card: the shared header alone (what
 *  we know about any champion, met or not, and nothing written about what
 *  we do not). */
export function IdentityCard({ typeId, name }: { typeId: number; name?: string | null }) {
  return <TypeHeader typeId={typeId} name={name} />;
}
