/** A number beside its picture, the name on hover: the Farm's card and its
 *  start dialog count with these. */
import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import SportsMmaRounded from "@mui/icons-material/SportsMmaRounded";
import { IconLabel } from "../components";
import { grouped } from "../arenaStats";
import gameSurface from "../gameSurface";
import { useT } from "../i18n";
import { ItemIcon } from "../icons";
import type { EnergyItem } from "../api";
import { CONTROLS, TABULAR, PALETTE_VAR } from "../theme";
import { localNumbers } from "../i18n/locale";
import { gameNameOf } from "../resourceIcons";
import type { EnergyUse } from "./energy";
import { GEM_ICON, GEMS_PER_REFILL } from "./potions";
import type { FarmOutlook } from "./take";

/** A number beside its picture, whose name shows on hover. */
export function IconCount(props: { name: string; icon: ReactNode; value: ReactNode }) {
  return (
    <IconLabel label={props.name}>
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
        <Box
          component="span"
          role="img"
          aria-label={props.name}
          sx={{ display: "inline-flex", fontSize: CONTROLS.itemIcon }}
        >
          {props.icon}
        </Box>
        <Typography variant="body" component="span" sx={TABULAR}>
          {props.value}
        </Typography>
      </Stack>
    </IconLabel>
  );
}

export function EnergyCount(props: { energy: number; about?: boolean }) {
  const t = useT();
  const count = grouped(Math.ceil(Math.max(0, props.energy)));
  return (
    <IconCount
      name={t("farm.billEnergy")}
      icon={<ItemIcon item={gameSurface.leveling.energyMember} size={CONTROLS.itemIcon} />}
      value={props.about ? t("farm.about", { count }) : count}
    />
  );
}

/** The energy a count gives, held in a chip clipped to its sides: a
 *  bracket as tall as the icon it holds. */
export function Bought(props: { energy: number }) {
  return (
    <Stack direction="row" component="span" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
      {/* "gives": the count before the chip turns into this energy. */}
      <Typography variant="hint" component="span" aria-hidden>
        ⇒
      </Typography>
      <Box
        component="span"
        sx={(theme) => ({
          display: "inline-flex",
          px: CONTROLS.gap.wrap,
          borderInline: `${CONTROLS.hairline * 2}px solid ${theme.vars?.palette.text.secondary ?? PALETTE_VAR.textSecondary}`,
          borderRadius: CONTROLS.itemIcon / 2,
        })}
      >
        <EnergyCount energy={props.energy} />
      </Box>
    </Stack>
  );
}

/** Inbox flasks or energy packs, counted, with the energy they give. The game
 *  shows a pack as its energy icon. */
export function InboxCount(props: { items: readonly EnergyItem[]; flask: boolean }) {
  const t = useT();
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
      <IconCount
        name={t(props.flask ? "farm.flasks" : "farm.packs")}
        icon={
          <ItemIcon
            item={props.flask ? gameSurface.energy.flaskItem : gameSurface.leveling.energyMember}
            size={CONTROLS.itemIcon}
          />
        }
        value={grouped(props.items.length)}
      />
      <Bought energy={props.items.reduce((n, x) => n + x.energy, 0)} />
    </Stack>
  );
}

/** The gems the refills cost, with the energy they buy. */
export function GemCount(props: { refills: number; energy: number }) {
  const t = useT();
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
      <IconCount
        name={t("farm.confirmGemsLabel")}
        icon={<ItemIcon item={GEM_ICON} size={CONTROLS.itemIcon} />}
        value={grouped(props.refills * GEMS_PER_REFILL)}
      />
      <Bought energy={props.energy} />
    </Stack>
  );
}

const FEW = localNumbers({ maximumSignificantDigits: 2 });
/** An average: whole, but a small one keeps what it is made of (0.96 shards). */
export const average = (n: number) => (n < 10 ? FEW.format(n) : grouped(n));

/** The run's totals in one line; `about`: they are averages. */
export function Totals(props: {
  battles: number | null;
  energy: number | null;
  about?: boolean;
  testId?: string;
  children?: ReactNode;
}) {
  const t = useT();
  const count = props.battles == null ? "" : grouped(props.battles);
  return (
    <Stack
      direction="row"
      sx={{ gap: CONTROLS.gap.section, flexWrap: "wrap" }}
      data-testid={props.testId ?? "farm-totals"}
    >
      {props.battles != null && (
        <IconCount
          name={t("farm.billBattles")}
          icon={<SportsMmaRounded color="action" fontSize="inherit" />}
          value={props.about ? t("farm.about", { count }) : count}
        />
      )}
      {props.energy != null && <EnergyCount energy={props.energy} about={props.about} />}
      {props.children}
    </Stack>
  );
}

/** Where a run's energy comes from: each source that gives something, joined
 *  by "+". Whole energy, as the game shows it: it holds fractions. */
export function Sources(props: { use: EnergyUse; testId: string }) {
  const t = useT();
  const { held, flasks, packs, refills, fromGems } = props.use;
  const parts = [
    held > 0 && <EnergyCount key="held" energy={held} />,
    flasks.length > 0 && <InboxCount key="flasks" items={flasks} flask />,
    packs.length > 0 && <InboxCount key="packs" items={packs} flask={false} />,
    refills === Infinity ? (
      <Typography key="gems" variant="body" component="span">
        {t("farm.confirmGemsNoLimit")}
      </Typography>
    ) : (
      refills > 0 && <GemCount key="gems" refills={refills} energy={fromGems} />
    ),
  ].filter(Boolean);
  return (
    <Stack
      direction="row"
      data-testid={props.testId}
      sx={{ gap: CONTROLS.gap.section, flexWrap: "wrap", alignItems: "center" }}
    >
      {parts.flatMap((part, i) =>
        i === 0
          ? [part]
          : [
              <Typography key={`plus${i}`} variant="body" component="span">
                +
              </Typography>,
              part,
            ],
      )}
    </Stack>
  );
}

/** The run ends early: what it may take does not pay for every battle. */
export function PaysFor(props: { battles: number | null; testId: string }) {
  const t = useT();
  return props.battles == null ? null : (
    <Typography variant="hint" color="warning" data-testid={props.testId}>
      {t("farm.paysFor", { count: grouped(props.battles) })}
    </Typography>
  );
}

/** What the run's wins bring on average, besides gear. */
export function Gives(props: { gives: FarmOutlook["gives"] }) {
  const t = useT();
  return (
    <Stack direction="row" sx={{ gap: CONTROLS.gap.section, flexWrap: "wrap" }}>
      {props.gives.map((g) => (
        <IconCount
          key={g.id}
          name={gameNameOf(g.id)}
          icon={<ItemIcon item={g.id} size={CONTROLS.itemIcon} />}
          value={t("farm.about", { count: average(g.count) })}
        />
      ))}
    </Stack>
  );
}
