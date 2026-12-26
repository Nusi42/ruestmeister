/**
 * THE "BETTER SKILL CASTS" SETTINGS OF ONE BATTLE PLAN — the body of the
 * Teams page's "Better skill casts" card, the one place they are set
 * (`TeamBattle.search`, `docs/battle-runs.md`). A switch turns the search
 * on; how far back it looks shows while it is on; "Advanced" holds the
 * nearest turn back, "Not before turn", "Stop once the goal is met"
 * (`AheadSearch.firstMet`), and each fielded champion's skills,
 * each one the search may try or not (`AheadSearch.skipSkills`).
 */
import { useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Stack from "@mui/material/Stack";
import { usePlanFaceSource } from "./champTile";
import { ChampFace } from "./champFaceParts";
import {
  DisclosureTitle,
  FieldRow,
  FRAMED,
  hoverMarks,
  IconLabel,
  intOr,
  ItemDetail,
  NumberField,
  SettingSwitch,
  useEditLock,
} from "./components";
import { kitSkillName, SkillTile } from "./condChips";
import { gameRichText } from "./champIdentity";
import { useT } from "./i18n";
import { GameIcon } from "./icons";
import { useKits, useSkillTexts } from "./kits";
import { skillDescription } from "./stats";
import {
  DEFAULT_AHEAD_SEARCH,
  notBeforeOf,
  sameChamp,
  searchFromOf,
  type AheadSearch,
  type FieldSlot,
} from "./plans";
import { CONTROLS } from "./theme";

export function AheadSearchFields({
  value,
  onChange,
  slots,
}: {
  value: AheadSearch;
  onChange: (next: AheadSearch) => void;
  /** The team's fielded champions: the skills' rows, keyed by their slot. */
  slots: readonly FieldSlot[];
}) {
  const t = useT();
  const lock = useEditLock();
  const on = value.turns > 0;
  // Switched off, the search stores 0 turns: the number set before is kept
  // here, so switching on again brings it back.
  const [last, setLast] = useState(on ? value.turns : DEFAULT_AHEAD_SEARCH.turns);
  const [open, setOpen] = useState(true);
  const kits = useKits(slots.map((s) => s.type_id));
  const textOf = useSkillTexts(slots.flatMap((s) => kits(s.type_id).map((k) => k.type_id)));
  const sourceOf = usePlanFaceSource();
  const setTurns = (turns: number) =>
    onChange({ ...value, turns, from: searchFromOf(value.from, turns) });
  const flip = (slot: number, skillId: number) => {
    const key = String(slot);
    const off = new Set(value.skipSkills?.[key] ?? []);
    if (!off.delete(skillId)) off.add(skillId);
    const skipSkills = { ...value.skipSkills };
    delete skipSkills[key];
    if (off.size) skipSkills[key] = [...off];
    const { skipSkills: _old, ...rest } = value;
    onChange(Object.keys(skipSkills).length ? { ...rest, skipSkills } : rest);
  };
  return (
    <Stack spacing={CONTROLS.gap.wrap} onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()}>
      <SettingSwitch
        label={t("aheadSearch.switch")}
        hover={hoverMarks(t("aheadSearch.hint", { giveUpEarly: t("rules.lane.duringTitle") }))}
        on={on}
        disabled={lock != null}
        onChange={(next) => {
          if (next) return setTurns(last);
          setLast(value.turns);
          setTurns(0);
        }}
      />
      {on && (
        <>
          <FieldRow label={t("aheadSearch.howFar")} tip={t("aheadSearch.howFarHint")}>
            <NumberField
              value={value.turns}
              min={1}
              commitOnBlur
              unit={t("aheadSearch.howFarUnit")}
              onChange={(raw) => setTurns(Math.max(1, intOr(raw, value.turns)))}
            />
          </FieldRow>
          <DisclosureTitle
            label={t("aheadSearch.advanced")}
            open={open}
            onToggle={() => setOpen((v) => !v)}
          />
          {open && (
            <>
              <FieldRow label={t("aheadSearch.from")} tip={t("aheadSearch.fromHint")}>
                <NumberField
                  value={value.from}
                  min={1}
                  commitOnBlur
                  unit={t("aheadSearch.turnsUnit")}
                  onChange={(raw) =>
                    onChange({ ...value, from: searchFromOf(intOr(raw, value.from), value.turns) })
                  }
                />
              </FieldRow>
              <FieldRow label={t("aheadSearch.notBefore")} tip={t("aheadSearch.notBeforeHint")}>
                <NumberField
                  value={value.notBefore}
                  min={0}
                  commitOnBlur
                  onChange={(raw) => onChange({ ...value, notBefore: notBeforeOf(intOr(raw, 0)) })}
                />
              </FieldRow>
              <SettingSwitch
                label={t("aheadSearch.firstMet")}
                hover={t("aheadSearch.firstMetHint")}
                on={value.firstMet === true}
                disabled={lock != null}
                onChange={(next) => {
                  const { firstMet: _old, ...rest } = value;
                  onChange(next ? { ...rest, firstMet: true } : rest);
                }}
              />
              {slots.map((s, slot) => {
                const kit = kits(s.type_id);
                const off = value.skipSkills?.[String(slot)] ?? [];
                const nth = slots
                  .slice(0, slot)
                  .filter((o) => sameChamp(o.type_id, s.type_id)).length;
                const size = CONTROLS.plans.skillTile.row;
                return (
                  <FieldRow
                    key={slot}
                    label={s.name}
                    tip={t("aheadSearch.skillsHint")}
                    icon={
                      <ChampFace
                        champ={{ typeId: s.type_id }}
                        name={s.name}
                        source={sourceOf({ ...s, nth: nth + 1 }, "ally")}
                      >
                        <Box sx={{ lineHeight: 0 }}>
                          <GameIcon
                            kind="hero"
                            id={s.type_id}
                            size={size}
                            round
                            fallback={s.name.slice(0, 1)}
                          />
                        </Box>
                      </ChampFace>
                    }
                  >
                    <Stack
                      direction="row"
                      role="group"
                      aria-label={s.name}
                      sx={{ flexWrap: "wrap", gap: CONTROLS.gap.wrap }}
                    >
                      {kit.map((k, i) => {
                        const tried = !off.includes(k.type_id);
                        const name = kitSkillName(kit, i);
                        const desc = skillDescription(textOf(k.type_id)?.description, k.type_id);
                        return (
                          <IconLabel
                            key={`${k.type_id}-${i}`}
                            label={name}
                            detail={
                              <ItemDetail
                                facts={t(
                                  tried ? "aheadSearch.skillOnHint" : "aheadSearch.skillOffHint",
                                )}
                                text={desc && gameRichText(desc)}
                              />
                            }
                          >
                            <ButtonBase
                              aria-label={name}
                              aria-pressed={tried}
                              disabled={lock != null}
                              onClick={() => flip(slot, k.type_id)}
                              sx={{
                                ...FRAMED,
                                borderColor: tried ? "primary.main" : "divider",
                                opacity: tried ? 1 : CONTROLS.tileDisabledOpacity,
                                filter: tried ? undefined : "grayscale(1)",
                              }}
                            >
                              <SkillTile skills={kit} index={i} size={size} />
                            </ButtonBase>
                          </IconLabel>
                        );
                      })}
                    </Stack>
                  </FieldRow>
                );
              })}
            </>
          )}
        </>
      )}
    </Stack>
  );
}
