/**
 * "Start the farm?": the short question before a run, one labelled line per
 * fact, the same facts as the Farm's card (`farmOutlook`). The page behind it
 * lists everyone the run may use up (`UsedUpRows`); this counts them. The
 * plan is frozen as the dialog opens, and the run uses nobody outside it.
 * The committing button is red while anything is used up: the game cannot
 * undo that.
 */
import {
  useEffect,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { AppDialog, useConfirm } from "../components";
import { placeLabel } from "../fightPlace";
import { useT } from "../i18n";
import { grouped } from "../arenaStats";
import { CONTROLS, NO_VALUE } from "../theme";
import { energyOf } from "./energy";
import type { HeroId } from "./model";
import { confirmedSet, foodPlaces } from "./roster";
import { Gives, PaysFor, Sources, Totals } from "./iconCount";
import {
  chickensUsed,
  farmOutlook,
  farmTake,
  readStock,
  usedUpIds,
  type Stock,
  type TakeInput,
} from "./take";
import { BrewsOnly, ROWS, StopLines } from "./UsedUp";
import { BREATHE_ANIMATION, BREATHE_KEYFRAMES, REDUCED_MOTION } from "../motion";

/** One fact of the run: its label, then its value, one line each. */
function Row(props: { label: string; testId?: string; warn?: boolean; children: ReactNode }) {
  return (
    <>
      <Typography variant="label">{props.label}</Typography>
      <Typography
        variant="body"
        component="div"
        data-testid={props.testId}
        color={props.warn ? "warning" : undefined}
      >
        {props.children}
      </Typography>
    </>
  );
}

/** A second line in a row's value. */
const Line = (props: { children: ReactNode }) => <div>{props.children}</div>;

export function ConfirmDialog(
  props: TakeInput & {
    onClose: () => void;
    onConfirm: (confirmed: ReadonlySet<HeroId>) => void;
    /** A manual's picture: the frame it is drawn in, and what it holds. */
    example?: {
      Frame: ComponentType<ComponentProps<typeof AppDialog>>;
      stock: Stock;
    };
  },
) {
  const t = useT();
  const confirm = useConfirm();
  const DialogFrame = props.example?.Frame ?? AppDialog;
  const [now] = useState(() => Date.now());
  const [take] = useState(() => farmTake(props, now));
  const { list } = take;
  // Read once, as it opens.
  const [read, setRead] = useState<Stock | null>(null);
  const stock = props.example?.stock ?? read;
  const reads = !props.example;
  const { refill, gear } = props.run;
  useEffect(() => {
    if (!reads) return;
    let alive = true;
    void readStock(refill).then((held) => alive && setRead(held));
    return () => {
      alive = false;
    };
  }, [reads, refill]);
  const outlook = farmOutlook(
    props,
    take,
    stock ?? { energy: null, gems: null, items: [], atMs: now },
  );
  const { use, unbounded, uncapped } = outlook;
  const champions = usedUpIds(list).length;
  const chickens = chickensUsed(list);
  const usesUp = champions + chickens > 0;
  // New champions can be food only where a place is free for food.
  const newFood = props.run.newFood && foodPlaces(props.farm, props.data, props.leveling) > 0;

  const endless = unbounded && !take.brewsOnly;
  const go = async () => {
    // It may empty the account: one click too many must not start it.
    if (
      endless &&
      !(await confirm({
        title: t("farm.confirmEndlessTitle"),
        detail: t("farm.confirmEndless"),
        action: t("farm.confirmActionPlain"),
        typeWord: t("confirm.yesWord"),
      }))
    )
      return;
    props.onConfirm(confirmedSet(list ? [list] : []));
  };

  return (
    <DialogFrame
      open
      onClose={props.onClose}
      size="form"
      title={t("farm.confirmTitle")}
      lead={
        take.brewsOnly
          ? undefined
          : props.run.energy != null
            ? t("farm.confirmLead", { energy: grouped(props.run.energy) })
            : // The body's warning says it instead.
              unbounded || uncapped
              ? undefined
              : t("farm.confirmLeadNoLimit")
      }
      action={{
        label: t(usesUp ? "farm.confirmAction" : "farm.confirmActionPlain"),
        destructive: usesUp || endless,
        onClick: () => void go(),
      }}
    >
      <Stack spacing={CONTROLS.gap.section}>
        {endless && (
          <Typography
            variant="body"
            color="error"
            data-testid="farm-confirm-unbounded"
            // Two lines, fading in and out: it is the
            // one fact here that empties the account.
            sx={{
              whiteSpace: "pre-line",
              ...BREATHE_KEYFRAMES,
              animation: BREATHE_ANIMATION,
              [REDUCED_MOTION]: { animation: "none" },
            }}
          >
            {t("farm.confirmUnbounded")}
          </Typography>
        )}
        <Typography variant="heading">{placeLabel(t, props.farm.place)}</Typography>
        {take.brewsOnly ? <BrewsOnly take={take} /> : <StopLines stops={take.stops} />}
        <Box sx={{ ...ROWS, alignItems: "baseline" }}>
          {!take.brewsOnly && (
            <>
              <Row label={t("farm.confirmUsesUp")} testId="farm-confirm-count">
                {!list
                  ? t("farm.confirmUncounted")
                  : usesUp
                    ? t("farm.confirmCount", {
                        champions: grouped(champions),
                        chickens: grouped(chickens),
                      })
                    : NO_VALUE}
                {newFood && <Line>{t("farm.confirmNewFood")}</Line>}
              </Row>
              <Row
                label={t(outlook.byHeld ? "farm.confirmUpTo" : "farm.confirmNeeds")}
                testId="farm-confirm-energy"
              >
                {outlook.battles == null && outlook.energy == null ? (
                  NO_VALUE
                ) : (
                  <Totals
                    battles={outlook.battles}
                    energy={outlook.energy}
                    about
                    testId="farm-confirm-totals"
                  />
                )}
              </Row>
              {use && (energyOf(use) > 0 || outlook.paysFor != null) && (
                <Row label={t("farm.takesFrom")}>
                  {energyOf(use) > 0 && <Sources use={use} testId="farm-confirm-sources" />}
                  <PaysFor battles={outlook.paysFor} testId="farm-confirm-short" />
                </Row>
              )}
              {outlook.wins > 0 && outlook.gives.length > 0 && (
                <Row label={t("farm.billBrings")} testId="farm-confirm-brings">
                  <Gives gives={outlook.gives} />
                </Row>
              )}
              {(gear.upgrade.on || gear.sell.on) && (
                <Row label={t("farm.confirmGearLabel")}>
                  {gear.upgrade.on && (
                    <Line>
                      {t(
                        gear.upgrade.bySellfile ? "farm.confirmUpgrade" : "farm.confirmUpgradeAll",
                        {
                          level: gear.upgrade.to,
                        },
                      )}
                    </Line>
                  )}
                  {gear.sell.on && <Line>{t("farm.confirmSell")}</Line>}
                </Row>
              )}
            </>
          )}
          {props.run.shutdownOn.length > 0 && (
            <Row label={t("farm.confirmPcLabel")} testId="farm-confirm-shutdown">
              {t("farm.confirmShutdown")}
            </Row>
          )}
        </Box>
        {uncapped && !take.brewsOnly && (
          <Typography variant="body" color="warning" data-testid="farm-confirm-uncapped">
            {t("farm.confirmUncapped")}
          </Typography>
        )}
        {(take.brewsOnly ? take.brews.length > 0 : usesUp || gear.sell.on) && (
          <Typography variant="body" color="warning">
            {t("farm.confirmNoUndo")}
          </Typography>
        )}
      </Stack>
    </DialogFrame>
  );
}
