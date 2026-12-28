/**
 * Who a farm uses up, row by row: the brews before the first battle, each
 * rank-up with its food and chickens, the XP food and the food only leveled.
 * Nothing outside this list is ever used.
 */
import { Fragment, useMemo } from "react";
import Box from "@mui/material/Box";
import ArrowBackRounded from "@mui/icons-material/ArrowBackRounded";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { HeroRow, RosterChamp } from "../api";
import { IconLabel } from "../components";
import { useT } from "../i18n";
import { ItemIcon } from "../icons";
import { champDisplayShortName, champIndex, type AccountData } from "../optimizer/model";
import { FaceStrip, rosterShortName, type ArtFace } from "../rosterPicker";
import { grouped } from "../arenaStats";
import { OWN_FACE } from "../faceCard";
import { CONTROLS } from "../theme";
import { chickenItem } from "./gained";
import { IconCount } from "./iconCount";
import { ItemTimes } from "./ItemTimes";
import { facesAt } from "./lineWho";
import type { HeroId } from "./model";
import { SILVER_KEY } from "./potions";
import { brewItem } from "./roster";
import { chickensUsed, usedUpIds, type FarmTake } from "./take";

/** A list that scrolls inside its own box once it is long. */
export const LONG_LIST = {
  maxHeight: CONTROLS.slots.historyMenuMaxH,
  overflowY: "auto",
} as const;

/** Columns that line up across rows: who, then what happens to them. */
export const ROWS = {
  display: "grid",
  gridTemplateColumns: "max-content minmax(0, 1fr)",
  alignItems: "center",
  columnGap: CONTROLS.gap.section,
  rowGap: CONTROLS.gap.wrap,
} as const;

/** A rank-up row: who, at the rank they get, the glyph for "uses up", then the
 *  champions and chickens it uses up. */
export const RANK_UPS = { ...ROWS, gridTemplateColumns: "max-content max-content minmax(0, 1fr)" };

/** Every face, wrapping onto more lines: the list never scrolls sideways,
 *  and the list stays exact (no "+N"). */
export function WrapFaces(props: {
  faces: (RosterChamp | ArtFace | null)[];
  /** Words above one face's card, by its place in `faces`. */
  infoOf?: (index: number) => string;
}) {
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: CONTROLS.gap.wrap, minWidth: 0 }}>
      {props.faces.map((f, i) => (
        <FaceStrip
          affinity
          key={i}
          sourceOf={OWN_FACE}
          infoOf={props.infoOf && (() => props.infoOf!(i))}
          champs={[f]}
          count={1}
        />
      ))}
    </Box>
  );
}

/** Faces of the list: the rank on each, no champion card. A name only where
 *  none stands beside the face. */
export function RankFaces(props: {
  faces: (RosterChamp | null)[];
  named?: boolean;
  /** A face of one the account still has opens her card (the log). */
  cardOf?: (champ: RosterChamp) => boolean;
  /** Each face's level under it: food as it was when used. */
  levels?: boolean;
}) {
  const t = useT();
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: CONTROLS.gap.wrap, minWidth: 0 }}>
      {props.faces.map((f, i) => {
        const strip = (
          <FaceStrip
            affinity
            stars
            // Without `named` or levels a name stands beside the face.
            named={!props.named && !props.levels}
            key={i}
            sourceOf={(c) =>
              f && props.cardOf?.(f)
                ? OWN_FACE(c)
                : { k: "noCard", why: props.named ? "hostPlate" : "silent" }
            }
            champs={[f]}
            count={1}
          />
        );
        const face =
          props.levels && f ? (
            <Stack key={i} sx={{ alignItems: "center" }} data-testid="farm-food-then">
              {strip}
              <Typography variant="hint">{t("card.level", { n: f.level })}</Typography>
            </Stack>
          ) : (
            strip
          );
        // A champion who is gone says so itself.
        return props.named && f ? (
          <IconLabel key={i} label={rosterShortName(f)}>
            <Box>{face}</Box>
          </IconLabel>
        ) : (
          face
        );
      })}
    </Box>
  );
}

/** Where the farm's event stops end it, one line each. */
export function StopLines(props: { stops: FarmTake["stops"] }) {
  const t = useT();
  return (
    <>
      {props.stops.map((p, i) =>
        p.event && p.milestone && p.reach.kind !== "unknown" ? (
          <Fragment key={i}>
            <Typography
              variant="body"
              color={p.reach.kind === "battles" ? undefined : "warning.main"}
              data-testid="farm-confirm-milestone"
            >
              {p.milestone.n == null
                ? p.reach.kind === "battles"
                  ? t("farm.confirmTarget", {
                      event: p.event.title,
                      points: grouped(p.milestone.points),
                      count: grouped(p.reach.battles),
                    })
                  : t("farm.confirmTargetNone", {
                      event: p.event.title,
                      points: grouped(p.milestone.points),
                    })
                : p.reach.kind === "battles"
                  ? t("farm.confirmMilestone", {
                      event: p.event.title,
                      n: p.milestone.n,
                      count: grouped(p.reach.battles),
                    })
                  : t("farm.confirmMilestoneNone", { event: p.event.title, n: p.milestone.n })}
            </Typography>
            {p.reach.kind === "battles" && p.reach.afterEnd && (
              <Typography variant="hint">{t("farm.stopAfterEnd")}</Typography>
            )}
          </Fragment>
        ) : p.event && p.milestone && p.score?.afterFirst ? (
          <Typography key={i} variant="body" data-testid="farm-confirm-milestone">
            {t("farm.confirmAfterFirst", { event: p.event.title })}
          </Typography>
        ) : null,
      )}
    </>
  );
}

/** A farm of 0 battles: the brews it uses, all champions together, and the
 *  silver they take; or that there is none. */
export function BrewsOnly(props: { take: FarmTake }) {
  const t = useT();
  const { brews } = props.take;
  const counts = new Map<string, number>();
  for (const r of brews) {
    const item = brewItem(r.affinity);
    counts.set(item, (counts.get(item) ?? 0) + r.brews);
  }
  return (
    <Stack spacing={CONTROLS.gap.wrap} data-testid="farm-brews-only">
      <Typography variant="body" color={brews.length ? undefined : "warning"}>
        {t(brews.length ? "farm.brewsOnly" : "farm.brewsOnlyNone")}
      </Typography>
      {brews.length > 0 && (
        <Stack direction="row" sx={{ gap: CONTROLS.gap.section, flexWrap: "wrap" }}>
          {[...counts].map(([item, count]) => (
            <ItemTimes key={item} item={item} count={count} />
          ))}
          <IconCount
            name={t("farm.billSilver")}
            icon={<ItemIcon item={SILVER_KEY ?? ""} size={CONTROLS.itemIcon} />}
            value={grouped(brews.reduce((n, r) => n + r.silver, 0))}
          />
        </Stack>
      )}
    </Stack>
  );
}

export function UsedUpRows(props: {
  take: FarmTake;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
}) {
  const t = useT();
  const { data, heroOf } = props;
  const { list, stops, brews } = props.take;
  const champById = useMemo(() => champIndex(data.champions), [data.champions]);
  const name = (id: HeroId) =>
    id === -1 ? t("farm.confirmMissing") : champDisplayShortName(champById.get(id), heroOf, t);
  /** The champions, at the rank they have by then where one is given. */
  const faces = (ids: readonly HeroId[], grade?: number) => facesAt(ids, champById, heroOf, grade);
  /** A row's champion at that rank. One not there yet has no face to wear
   *  the stars, so words say the rank. */
  const who = (id: HeroId, grade: number) => (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
      <RankFaces faces={faces([id], grade)} />
      <Typography variant="body">{name(id)}</Typography>
      {id === -1 && <Typography variant="body">{t("farm.confirmRankUpMid", { grade })}</Typography>}
    </Stack>
  );

  return (
    <Stack spacing={CONTROLS.gap.wrap} data-testid="farm-confirm-farm">
      <StopLines stops={stops} />
      {brews.length > 0 && (
        <>
          {!props.take.brewsOnly && (
            <Typography variant="body">{t("farm.confirmBrews")}</Typography>
          )}
          <Box sx={ROWS}>
            {brews.map((r) => (
              <Box
                key={`${r.heroId}-${r.affinity ?? ""}`}
                sx={{ display: "contents" }}
                data-testid="farm-confirm-brew"
              >
                {who(r.heroId, r.grade)}
                <ItemTimes item={brewItem(r.affinity)} count={r.brews} />
              </Box>
            ))}
          </Box>
        </>
      )}
      {!list ? (
        <Typography variant="hint">{t("farm.confirmUncounted")}</Typography>
      ) : usedUpIds(list).length + chickensUsed(list) === 0 ? (
        list.leveled.length > 0 && (
          <Stack spacing={CONTROLS.gap.wrap}>
            <Typography variant="body">{t("farm.confirmLeveled")}</Typography>
            <RankFaces named faces={faces(list.leveled)} />
          </Stack>
        )
      ) : (
        <>
          {list.rankUps.length > 0 && (
            <Box sx={RANK_UPS} data-testid="farm-confirm-rankups">
              {list.rankUps.map((r, i) => (
                <Box key={i} sx={{ display: "contents" }}>
                  {who(r.heroId, r.toGrade)}
                  <IconLabel label={t("farm.confirmUsesUp")}>
                    <ArrowBackRounded fontSize="small" color="action" />
                  </IconLabel>
                  <Stack
                    direction="row"
                    sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, minWidth: 0 }}
                  >
                    {/* Food made on the way is eaten at the rank below. */}
                    <RankFaces named faces={faces(r.materials, r.toGrade - 1)} />
                    {r.chickens !== 0 && (
                      <ItemTimes item={chickenItem(r.toGrade - 1)} count={r.chickens} />
                    )}
                  </Stack>
                </Box>
              ))}
            </Box>
          )}
          {list.feeds.length > 0 && (
            <>
              <Typography variant="body">{t("farm.confirmFed")}</Typography>
              <Box sx={RANK_UPS} data-testid="farm-confirm-feeds">
                {list.feeds.map((r, i) => (
                  <Box key={i} sx={{ display: "contents" }}>
                    {who(r.heroId, r.grade)}
                    <IconLabel label={t("farm.confirmUsesUp")}>
                      <ArrowBackRounded fontSize="small" color="action" />
                    </IconLabel>
                    <RankFaces named faces={faces(r.food)} />
                  </Box>
                ))}
              </Box>
            </>
          )}
        </>
      )}
    </Stack>
  );
}
