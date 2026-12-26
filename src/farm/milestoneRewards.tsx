import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { GameEvent, HeroRow } from "../api";
import { grouped } from "../arenaStats";
import { ChampFace } from "../champFaceParts";
import { IconLabel } from "../components";
import { GameIcon } from "../icons";
import { rewardArt } from "../resourceIcons";
import { CONTROLS, TABULAR } from "../theme";

/** A milestone's rewards: the game's picture of each with its count, the
 *  game's name on hover. One line, the same height with or without art. A
 *  champion shows as her round portrait. */
export function MilestoneRewards(props: {
  rewards: GameEvent["milestones"][number]["rewards"];
  heroOf?: (typeId: number) => HeroRow | undefined;
  /** A short tile or a menu line: smaller pictures. */
  small?: boolean;
}) {
  const size = props.small ? CONTROLS.rewardIconSmall : CONTROLS.rewardIcon;
  return (
    <Stack direction="row" sx={{ gap: CONTROLS.gap.wrap, minHeight: size, alignItems: "center" }}>
      {props.rewards.map((r, i) => {
        const count = (
          <Typography variant="body" sx={TABULAR}>
            {grouped(r.count)}
          </Typography>
        );
        if (r.kind === "hero") {
          // A champion: her portrait opens her card, like every face.
          const name = props.heroOf?.(r.id)?.name ?? null;
          return (
            <ChampFace
              key={i}
              champ={{ typeId: r.id }}
              name={name ?? ""}
              source={{ k: "kind", typeId: r.id, name }}
              menu={false}
            >
              <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
                <GameIcon kind="hero" id={r.id} size={size} round fallback={name?.[0] ?? "◆"} />
                {count}
              </Stack>
            </ChampFace>
          );
        }
        const art = rewardArt({ kind: r.kind, id: r.id });
        return (
          <IconLabel key={i} label={art.name ?? grouped(r.count)}>
            <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
              <GameIcon kind={art.kind} id={art.icon} size={size} fallback={art.name?.[0] ?? "◆"} />
              {count}
            </Stack>
          </IconLabel>
        );
      })}
    </Stack>
  );
}
