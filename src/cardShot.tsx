// A picture of the cards, onto the clipboard.
//
// It renders its OWN stage rather than shooting the cards on screen. Shooting
// the live node made the picture whatever width the window happened to be,
// with the moves rail eating into it ("not limited to
// currently available window width") — so the cards are drawn again, side by
// side, on the detached stage the video export already owns. Same cards, same
// theme, same translator; one renderer, one look.
//
// It goes to the CLIPBOARD (`ShotButton`) through the Tauri plugin, not the webview's own
// `navigator.clipboard.write`: in WebView2 an image write fails on the host
// window's focus state, and it fails SILENTLY — the press would look like it
// worked and paste nothing.

import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { createStageRenderer, pngBytes, STAGE_W } from "./videoStage";
import { CONTROLS, FONTS } from "./theme";
import { ChampRow } from "./champCard";
import { gearOfUnit } from "./battleBuild";
import { ChampCard } from "./optimizer/gearDetail";
import { useT } from "./i18n";
import type { StateContext } from "./states";
import type { BattleSnapshot, BattleUnit, HeroRow } from "./api";
import type { AccountData, UiChampion } from "./optimizer/model";
import type { RosterDamageMap } from "./optimizer/rosterDamage";

/** The stage's breathing room around the cards, and between them. */
export const SHOT_PAD = 24;

/** What a picture is OF: the champions on screen, or the fight's two teams. */
export type ShotSubject =
  | {
      kind: "cards";
      champs: readonly UiChampion[];
      data: AccountData;
      heroOf: (typeId: number) => HeroRow | undefined;
      rosterDamage?: RosterDamageMap | null;
      /** The SECOND stat column, per champion — what the place adds to HER.
       *
       *  A function, not one object: `plus` is a share of each champion's OWN
       *  base sheet, so a single shared addend array would give the whole
       *  squad the first champion's numbers (the live cards say the same, and
       *  the picture must not learn it twice). Absent = one column, which is
       *  what a place with no bonuses draws anyway. */
      hereOf?: (champ: UiChampion) => React.ComponentProps<typeof ChampCard>["here"];
      heading: string;
    }
  | {
      kind: "teams";
      snapshot: BattleSnapshot;
      /** Already filtered (spent summons dropped) and in board order. */
      teams: { isPlayer: boolean; index: number; units: BattleUnit[] }[];
      skillText?: React.ComponentProps<typeof ChampRow>["skillText"];
      /** Who leads each side — the board's own test (`leaderTest`). */
      leads: (u: BattleUnit, ally: boolean) => boolean;
    };

/** How wide the stage must be to hold the subject without wrapping — the
 *  whole point of drawing it off-screen. */
function shotWidth(subject: ShotSubject): number {
  const card = CONTROLS.champCard;
  // A board card has no width of its own — it fills the column it is given.
  // The VIDEO's geometry is the one already proven to draw these cards well:
  // two teams sharing STAGE_W, so a column is half of it.
  if (subject.kind === "teams")
    return SHOT_PAD * 2 + Math.max(1, subject.teams.length) * (STAGE_W / 2);
  const columns = Math.max(1, subject.champs.length);
  return SHOT_PAD * 2 + columns * card.cellW + (columns - 1) * card.gap;
}

/** The stage's own root. `className="vstage"` is load-bearing: `collectCss`
 *  rewrites the document's `:root`/`body` rules onto it, so without it the
 *  picture loses its background and its typeface. */
function ShotStage({ subject, width }: { subject: ShotSubject; width: number }) {
  const t = useT();
  return (
    <Box
      className="vstage"
      data-mui-color-scheme="dark"
      sx={{
        width,
        bgcolor: "background.default",
        color: "text.primary",
        p: `${SHOT_PAD}px`,
        boxSizing: "border-box",
        fontFamily: FONTS.ui,
      }}
    >
      {subject.kind === "cards" ? (
        <>
          <Typography variant="caps" sx={{ display: "block", mb: CONTROLS.gap.wrap }}>
            {subject.heading}
          </Typography>
          {/* NOWRAP is the fix: on screen these wrap to the window, here they
              stand in one row however many there are. */}
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ flexWrap: "nowrap" }}>
            {subject.champs.map((c) => (
              <ChampCard
                key={c.id}
                champ={c}
                data={subject.data}
                heroOf={subject.heroOf}
                rosterDamage={subject.rosterDamage}
                here={subject.hereOf?.(c)}
              />
            ))}
          </Stack>
        </>
      ) : (
        <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "flex-start" }}>
          {subject.teams.map((team) => {
            const ctx: StateContext = { snapshot: subject.snapshot, plan: null, t };
            return (
              <Box key={team.index} sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                  variant="tint"
                  sx={{
                    color: team.isPlayer ? "primary.main" : "error.main",
                    fontWeight: 600,
                    display: "block",
                    mb: CONTROLS.gap.wrap,
                  }}
                >
                  {team.isPlayer ? t("battle.yourTeam") : t("battle.opponent")}
                </Typography>
                {team.units.map((u) => (
                  <ChampRow
                    key={u.slot}
                    unit={u}
                    selected={false}
                    pinned={false}
                    next={false}
                    ctx={ctx}
                    // Never animated: rasterization catches a keyframe at its
                    // from-state, which is how a card ends up half-drawn.
                    showIncoming={false}
                    skillText={subject.skillText}
                    gear={gearOfUnit(ctx.snapshot?.setup?.builds, u, team.isPlayer)}
                    leads={subject.leads(u, team.isPlayer)}
                  />
                ))}
              </Box>
            );
          })}
        </Stack>
      )}
    </Box>
  );
}

/** The picture as PNG bytes; the camera (`ShotButton`) copies or saves it. */
export async function shotBytes(subject: ShotSubject): Promise<Uint8Array> {
  const width = shotWidth(subject);
  const stage = createStageRenderer();
  try {
    return await pngBytes(await stage.shoot(<ShotStage subject={subject} width={width} />, width));
  } finally {
    stage.dispose();
  }
}
