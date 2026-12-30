// One skill as the Optimizer's skill picker draws it — the icon, "A1 ·
// name", and under it what kind it is, the game's description, the book
// levels and the damage formula. ONE drawing for both doors: the Damage
// row's picker and the champion row menu's "Skills".

import { useEffect, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Stack from "@mui/material/Stack";
import {
  api,
  NOT_SCOREABLE_FIXED,
  NOT_SCOREABLE_NO_ALT_CAPTURE,
  NOT_SCOREABLE_NO_DAMAGE,
  NOT_SCOREABLE_NONLINEAR,
  NOT_SCOREABLE_SINKS,
  NOT_SCOREABLE_UNRESOLVED,
  NOT_SCOREABLE_ZERO,
  type SkillDamageProfile,
} from "../api";
import { AppDialog, SelectOptionText } from "../components";
import { GameIcon } from "../icons";
import { MenuIcon } from "../menuIcons";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { nodeShots, shotCaption, ShotButton } from "../shotButton";
import { skillDescription, skillName } from "../stats";
import { CONTROLS, DAMAGE_COLOR, TABULAR } from "../theme";
import { useApp } from "../state";
import { kitLoaded, useKits, useSkillTexts } from "../kits";
import { settingsFor } from "./cue";
import { auraClausesOf, skillBookLabel, solverSettings, type AccountData } from "./model";
import { AuraClauseText, AuraGlyph, gameRichText, useHeroAuras } from "../champIdentity";
import { factionLabel } from "../rosterPicker";

/** Picker slot label: the game's own A1..Ax for a cast, P1..Px for a passive
 *  — each kind numbered on its own, so a passive never shifts an A-number
 *  and both read the way a player counts them.
 *
 *  The picker lists BOTH kits of a Mythical, and the alt form's rows carry
 *  no marker saying so: a player knows her own second form by its skills,
 *  and labelling every one of them "alt" was noise.
 *  The row still says that picking it switches forms — the consequence is
 *  worth stating, the identity is not. */
export const skillSlotLabel = (p: SkillDamageProfile) => `${p.active ? "A" : "P"}${p.kitIndex + 1}`;

/** Why a row refuses the pick, in the user's words — or null when it is
 *  pickable. The markers Rust sends are recognised here rather than
 *  translated there (shared/app-consts.json, one spelling for both sides):
 *  a reason that reaches the user must come from the catalog, and the
 *  backend has no catalog. */
export const skillBlockedReason = (p: SkillDamageProfile, t: TranslateFn): string | null => {
  if (!p.active) return t("stats.skillPassive");
  if (p.reason === NOT_SCOREABLE_NO_DAMAGE) return t("stats.skillNoDamage");
  if (p.reason === NOT_SCOREABLE_NO_ALT_CAPTURE) return t("stats.skillNoAltCapture");
  return null;
};

/** Why a pickable-kind row's damage can't be ranked — the markers the
 *  damage probe sends, read the same way as `skillBlockedReason`'s. */
const UNRANKED_TEXT: Record<string, I18nKey> = {
  [NOT_SCOREABLE_UNRESOLVED]: "stats.skillUnresolved",
  [NOT_SCOREABLE_SINKS]: "stats.skillSinks",
  [NOT_SCOREABLE_NONLINEAR]: "stats.skillNonlinear",
  [NOT_SCOREABLE_ZERO]: "stats.skillZero",
  [NOT_SCOREABLE_FIXED]: "stats.skillFixed",
};
export const skillUnrankedReason = (p: SkillDamageProfile, t: TranslateFn): string | null => {
  const key = p.reason == null ? undefined : UNRANKED_TEXT[p.reason];
  return key ? t(key) : null;
};

/** One skill as every list here draws it: its icon, "A1 · name" and the
 *  lines under it — the picker, the scored list and the kit list alike. */
function SkillRow({
  skillId,
  slot,
  name,
  detail,
}: {
  skillId: number;
  slot: string;
  name: string | null | undefined;
  detail: ReactNode;
}) {
  const t = useT();
  return (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      <GameIcon kind="skill" id={skillId} size={CONTROLS.masteryIcon} fallback={slot} />
      <SelectOptionText title={`${slot} · ${name ?? t("stats.skillUnnamed")}`} detail={detail} />
    </Stack>
  );
}

/** Her leader aura as the list's first row, with where and for whom it counts
 *  ("+33% ATK (Arena)") — the words her card shows. Nothing for a champion
 *  without one, or while her sheet is still read. */
function AuraRow({ typeId }: { typeId: number }) {
  const t = useT();
  const clauses = auraClausesOf(useHeroAuras([typeId]).get(typeId));
  if (clauses.length === 0) return null;
  return (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      <AuraGlyph size={CONTROLS.masteryIcon} />
      <SelectOptionText
        title={t("aura.ownLabel")}
        detail={clauses.map((c, i) => (
          <Box key={i} component="span" sx={{ display: "block" }}>
            <AuraClauseText clause={c} factionName={factionLabel} />
          </Box>
        ))}
      />
    </Stack>
  );
}

/** A read-only skill list's dialog: still loading (`rows` null), none, or
 *  the rows — the one frame for a copy's scored list and a type's kit. */
function SkillListDialog({
  typeId,
  heading,
  onClose,
  rows,
  onModel,
}: {
  /** Whose aura heads the list. */
  typeId: number | undefined;
  heading: string;
  onClose: () => void;
  /** Where given, the way over to the champion's 3D model. */
  onModel?: () => void;
  rows: ReactNode[] | null;
}) {
  const t = useT();
  const listRef = useRef<HTMLDivElement>(null);
  const part = t("champTable.skills");
  /** Why there is no list — the dialog's hint and the camera's reason alike. */
  const emptyText =
    rows == null
      ? t("stats.damageSkillLoading")
      : rows.length === 0
        ? t("champTable.skillsNone")
        : null;
  return (
    <AppDialog
      open
      onClose={onClose}
      // The camera (`ShotButton`) at the top right, where every other
      // picture's camera sits: the whole list, whose it is on top.
      title={
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
          <Box sx={{ flex: 1 }}>{heading}</Box>
          <ShotButton
            label={t("skills.shot")}
            dead={emptyText ?? undefined}
            pictures={() =>
              nodeShots(() => listRef.current, CONTROLS.shotW.skills, shotCaption(t, heading, part))
            }
            stem={() => `${heading} ${part}`}
          />
        </Stack>
      }
      size="browse"
      cancel={{ label: t("common.close") }}
      footerControl={
        onModel && (
          <Button startIcon={<MenuIcon of="model" />} onClick={onModel}>
            {t("model.title")}
          </Button>
        )
      }
    >
      {emptyText != null ? (
        <Typography variant="hint">{emptyText}</Typography>
      ) : (
        <Stack ref={listRef} spacing={CONTROLS.gap.toolbar}>
          {typeId != null && <AuraRow typeId={typeId} />}
          {rows}
        </Stack>
      )}
    </AppDialog>
  );
}

/** The picker row's content (the caller supplies the row: a `MenuItem` in
 *  the picker, a plain list entry in the read-only dialog). */
export function SkillOptionBody({
  p,
  refused,
}: {
  p: SkillDamageProfile;
  /** Why the picker refuses this row now, though its skill could be scored. */
  refused?: ReactNode;
}) {
  const t = useT();
  const desc = skillDescription(p.description, p.skillId);
  const blocked = skillBlockedReason(p, t) ?? refused ?? null;
  const unranked = skillUnrankedReason(p, t);
  return (
    <SkillRow
      skillId={p.skillId}
      slot={skillSlotLabel(p)}
      name={skillName(p.name, p.skillId)}
      detail={
        <>
          {/* A row that cannot be picked says WHICH kind
                it is, in its own sentence; "can't be scored"
                is kept for the damaging cast the probe could
                not resolve, where the reason really is the
                probe's. */}
          {(blocked != null || p.linear == null || p.partial) && (
            <Box component="span" sx={{ display: "block" }}>
              {blocked ?? (p.linear == null ? t("stats.skillUnscorable") : t("stats.skillFloor"))}
            </Box>
          )}
          {desc && (
            <Box component="span" sx={{ display: "block" }}>
              {gameRichText(desc)}
            </Box>
          )}
          {/* The game's own level list ("Level 2:
        Damage +5%"), the levels past the one
        scored dimmed; then which level the
        number below reads at (books are a theorycraft
        until she has read them). Both ITALIC:
        upright they ran on from the
        description above as if they were more
        of it. */}
          {p.books.map((b, i) => {
            const label = skillBookLabel(b);
            return label == null ? null : (
              <Box
                key={i}
                component="span"
                sx={{
                  display: "block",
                  fontStyle: "italic",
                  opacity: i + 2 <= p.level ? 1 : CONTROLS.dimmedOpacity,
                }}
              >
                {t("stats.skillBookLine", {
                  level: i + 2,
                  what: label,
                })}
              </Box>
            );
          })}
          {p.maxLevel > 1 && (
            <Box component="span" sx={{ display: "block", fontStyle: "italic" }}>
              {p.booked !== p.level
                ? t("stats.skillLevelScoredNotBooked", {
                    level: p.level,
                    max: p.maxLevel,
                    booked: p.booked,
                  })
                : t("stats.skillLevelScored", {
                    level: p.level,
                    max: p.maxLevel,
                  })}
            </Box>
          )}
          {/* The damage line reads as DATA, not prose:
        own line, damage-accented. A reason line
        (can't be scored) keeps the plain look. */}
          {p.linear == null
            ? // `blocked` already said it on the title
              // line; a raw marker must never reach the
              // user (it is not catalog text).
              blocked == null &&
              unranked && (
                <Box component="span" sx={{ display: "block" }}>
                  {unranked}
                </Box>
              )
            : p.formulas.length > 0 && (
                <Box
                  component="span"
                  sx={{
                    display: "block",
                    color: DAMAGE_COLOR,
                    ...TABULAR,
                  }}
                >
                  {p.formulas.join(" + ")}
                </Box>
              )}
        </>
      }
    />
  );
}

/** The champion row menu's "Skills": her whole kit as the picker lists it,
 *  read on her own stored Optimizer setup (the same fight a run of hers
 *  scores). Read-only — mounted per champion, so no subject reset. */
export function ChampSkillsDialog({
  data,
  heroId,
  heading,
  onClose,
  onModel,
}: {
  data: AccountData;
  heroId: number;
  heading: string;
  onClose: () => void;
  onModel?: () => void;
}) {
  const { config } = useApp();
  const [profiles, setProfiles] = useState<SkillDamageProfile[] | null>(null);
  useEffect(() => {
    let stale = false;
    api
      .optimizerSkillProfile(
        data.accountId,
        heroId,
        solverSettings(settingsFor(heroId, config), undefined, data),
      )
      .then((p) => !stale && setProfiles(p))
      .catch(() => !stale && setProfiles([]));
    return () => {
      stale = true;
    };
  }, [data, heroId, config]);
  return (
    <SkillListDialog
      typeId={data.champions.find((c) => c.id === heroId)?.typeId}
      heading={heading}
      onClose={onClose}
      onModel={onModel}
      rows={profiles?.map((p) => <SkillOptionBody key={`${p.form}-${p.skillId}`} p={p} />) ?? null}
    />
  );
}

/** A champion TYPE's skills — the kit as the game states it (name, cooldown,
 *  text), for a face that names no copy of ours: a picker row, an enemy.
 *  Nothing here is scored; `ChampSkillsDialog` is the copy's own view. */
export function KitSkillsDialog({
  typeId,
  heading,
  onClose,
  onModel,
}: {
  typeId: number;
  heading: string;
  onClose: () => void;
  onModel?: () => void;
}) {
  const t = useT();
  const kitFor = useKits([typeId], true);
  const kit = kitFor(typeId);
  const textOf = useSkillTexts(kit.map((s) => s.type_id));
  // A1.. per form for a cast, P1.. for a passive — the slot label the
  // scored view uses, counted the same way.
  const seen = new Map<string, number>();
  const rows = kit.map((s) => {
    const kind = s.passive ? "P" : "A";
    const k = `${kind}${s.form ?? 1}`;
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    const text = textOf(s.type_id);
    const desc = skillDescription(text?.description, s.type_id);
    return (
      <SkillRow
        key={`${s.form ?? 1}-${s.type_id}`}
        skillId={s.type_id}
        slot={`${kind}${n}`}
        name={skillName(s.name ?? text?.name, s.type_id)}
        detail={
          <>
            {s.cooldown > 0 && (
              <Box component="span" sx={{ display: "block", fontStyle: "italic" }}>
                {t("champTable.skillCooldown", { n: s.cooldown })}
              </Box>
            )}
            {desc && (
              <Box component="span" sx={{ display: "block" }}>
                {gameRichText(desc)}
              </Box>
            )}
          </>
        }
      />
    );
  });
  return (
    <SkillListDialog
      typeId={typeId}
      heading={heading}
      onClose={onClose}
      onModel={onModel}
      rows={kitLoaded(typeId, true) ? rows : null}
    />
  );
}
