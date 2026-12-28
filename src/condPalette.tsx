// THE CONDITION PALETTE — where a condition line's reading and whom are
// picked, read left to right: the family, then the reading, then on whom.
// Every reading sits in ONE family whoever it is
// about, so it is found in one place; the whom column then offers only who
// can carry it. The reading and whom lists come from the chips' own tables
// (`metricOptions`, `subjectOptions`): the palette offers exactly what the
// chips can store, nothing new.

import { useMemo, useState, type ReactNode } from "react";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import MenuItem from "@mui/material/MenuItem";
import MenuList from "@mui/material/MenuList";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { SvgIconComponent } from "@mui/icons-material";
import AutoAwesomeRounded from "@mui/icons-material/AutoAwesomeRounded";
import BookmarksRounded from "@mui/icons-material/BookmarksRounded";
import FavoriteRounded from "@mui/icons-material/FavoriteRounded";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import OfflineBoltRounded from "@mui/icons-material/OfflineBoltRounded";
import PetsRounded from "@mui/icons-material/PetsRounded";
import ScheduleRounded from "@mui/icons-material/ScheduleRounded";
import type { Choice } from "./choiceChip";
import {
  metricFromKey,
  MetricGlyph,
  metricKey,
  metricOptions,
  CondTail,
  condReadOutNode,
  SubjectGlyph,
  subjFromKey,
  subjKey,
  subjectOptions,
  withMetric,
  type CondCtx,
  type Lane,
  type MetricKey,
  type SubjKey,
} from "./condChips";
import { PickMenuHeading, PopoutSearch, useConfirm, markName } from "./components";
import { changeCondTemplates, useCondTemplates } from "./condTemplateStore";
import { RenameTemplateDialog } from "./condTemplateUi";
import { deleteTemplate, templateCopy, type CondTemplate } from "./condTemplates";
import { clanBossHasTrials } from "./gameSurface";
import { usePlanT } from "./champTile";
import { useFold, type I18nKey, type TranslateFn } from "./i18n";
import { groupCondText, termLabel, type Cond, type CondTerm, type SubjectRef } from "./plans";
import { useApp } from "./state";
import { CONTROLS, STAT_COLOR_BY_NAME } from "./theme";
import gameSurface from "./gameSurface";

const P = CONTROLS.plans.palette;

/** A picked row is scrolled into its column's view: the line's own whom can
 *  sit far down a long list. */
function showSelected(el: HTMLElement | null) {
  el?.scrollIntoView({ block: "nearest" });
}

type Family = "templates" | "place" | "stats" | "effects" | "skills" | "time" | "life";

/** The families, in the rail's order, each with its name and mark. */
const FAMILIES: {
  key: Family;
  label: I18nKey;
  Icon: SvgIconComponent;
  color: string;
}[] = [
  // The account's own templates come first: a player who keeps them reaches
  // for them before building a line from parts.
  {
    key: "templates",
    label: "cond.family.templates",
    Icon: BookmarksRounded,
    color: "warning.light",
  },
  { key: "place", label: "cond.metric.groupChimera", Icon: PetsRounded, color: "warning.main" },
  // HP and shield are read like any stat, so they share its family:
  // one list for every number a champion carries.
  {
    key: "stats",
    label: "cond.family.stats",
    Icon: FavoriteRounded,
    color: STAT_COLOR_BY_NAME[gameSurface.battle.statRoles.maxHp] ?? "text.secondary",
  },
  {
    key: "effects",
    label: "cond.family.effects",
    Icon: AutoAwesomeRounded,
    color: "text.secondary",
  },
  { key: "skills", label: "cond.family.skills", Icon: OfflineBoltRounded, color: "success.main" },
  { key: "time", label: "cond.family.time", Icon: ScheduleRounded, color: "text.secondary" },
  { key: "life", label: "cond.family.life", Icon: GroupsRounded, color: "text.secondary" },
];

/** Every reading's ONE family. Exhaustive: a reading the chips add later
 *  fails the build here until it is given a home. */
const FAMILY_OF: Record<Exclude<MetricKey, `stat:${string}`>, Exclude<Family, "templates">> = {
  chimeraForm: "place",
  trial: "place",
  trialsDone: "place",
  hpPct: "stats",
  hp: "stats",
  maxHp: "stats",
  ehp: "stats",
  maxHpPct: "stats",
  shield: "stats",
  shieldPct: "stats",
  effect: "effects",
  effectCount: "effects",
  effectTurns: "effects",
  effectTurnsSum: "effects",
  buffCount: "effects",
  debuffCount: "effects",
  acting: "skills",
  skillReady: "skills",
  skillCooldown: "skills",
  skillLocked: "skills",
  casts: "skills",
  estMin: "skills",
  estMax: "skills",
  tmPct: "time",
  turn: "time",
  battleTurn: "time",
  round: "time",
  wallclock: "time",
  dead: "life",
  revivable: "life",
  alliesAlive: "life",
  enemiesAlive: "life",
  damageDealt: "life",
  damageTaken: "life",
  affinity: "life",
  outcome: "life",
};

/** The words a player may type for a family that its rows do not say:
 *  "poison" finds the effect readings, "speed" the stats. */
const FAMILY_WORDS: Record<Family, I18nKey> = {
  templates: "cond.syn.templates",
  place: "cond.syn.place",
  stats: "cond.syn.stats",
  effects: "cond.syn.effects",
  skills: "cond.syn.skills",
  time: "cond.syn.time",
  life: "cond.syn.life",
};

function familyOf(k: MetricKey): Family {
  return k.startsWith("stat:") ? "stats" : FAMILY_OF[k as keyof typeof FAMILY_OF];
}

/** What each whom means, under its name. */
const WHOM_LEAD: Record<SubjKey, I18nKey> = {
  self: "cond.subject.selfLead",
  it: "cond.subject.itLead",
  same: "cond.subject.itLead",
  counted: "cond.subject.countedLead",
  team: "cond.subject.myTeamLead",
  enemies: "cond.subject.theEnemiesLead",
  battle: "cond.subject.theFightLead",
  "ally:atLeast": "cond.subject.atLeastAlliesLead",
  "ally:all": "cond.subject.everyAllyLead",
  "ally:ranked": "cond.subject.rankedAllyLead",
  "ally:champ": "cond.subject.namedAllyLead",
  "enemy:atLeast": "cond.subject.atLeastEnemiesLead",
  "enemy:all": "cond.subject.everyEnemyLead",
  "enemy:ranked": "cond.subject.rankedEnemyLead",
  "enemy:champ": "cond.subject.namedEnemyLead",
};

/** Whom a reading starts on when the line's own whom cannot carry it: the
 *  first of these it allows, else the first it allows at all. */
const WHOM_FIRST: SubjKey[] = [
  "counted",
  "it",
  "self",
  "enemy:atLeast",
  "team",
  "enemies",
  "battle",
];

type Reading = { key: MetricKey; choice: Choice; whoms: SubjKey[] };

/** Readings the palette lists as ONE row: the second is the first's
 *  setting, switched by a chip on the line ("longest" or "added up"). */
const MERGED: Partial<Record<MetricKey, MetricKey>> = {
  effectTurnsSum: "effectTurns",
  estMax: "estMin",
};
const rowOf = (k: MetricKey): MetricKey => MERGED[k] ?? k;

/** Every reading the lane offers, each with the whoms that can carry it.
 *  Takes the few fields it reads rather than the whole context: the board
 *  builds a new `CondCtx` each render, which would defeat the memo. */
function readingsOf(
  t: TranslateFn,
  current: SubjectRef,
  lane: Lane,
  weighs: boolean | undefined,
  counts: boolean,
  skillSlots: number,
): { list: Reading[]; whoms: Choice[] } {
  const whoms = subjectOptions(t, lane, weighs, counts);
  const by = new Map<MetricKey, Reading>();
  for (const w of whoms) {
    const subject = subjFromKey(w.key as SubjKey, current);
    for (const c of metricOptions(t, lane, subject, skillSlots)) {
      const key = c.key as MetricKey;
      if (MERGED[key]) continue;
      const r = by.get(key) ?? { key, choice: c, whoms: [] };
      r.whoms.push(w.key as SubjKey);
      by.set(key, r);
    }
  }
  return { list: [...by.values()], whoms };
}

function textOf(n: ReactNode): string {
  return typeof n === "string" ? n : "";
}

/** A template said whole: its line, or its group's lines joined. Named
 *  lines were written out when it was kept, so no names are needed. */
function templateText(t: TranslateFn, x: CondTemplate): string {
  return x.term.t === "group" ? groupCondText(t, x.term, []) : termLabel(t, x.term, []);
}

export function CondPalette({
  cond,
  ctx,
  onPick,
  onPickTerm,
  verb = "cond.palette.apply",
}: {
  cond: Cond;
  ctx: CondCtx;
  onPick: (c: Cond) => void;
  /** Where a template's copy goes. Given only when a line is ADDED: a
   *  template may be a whole group, which cannot replace one line. */
  onPickTerm?: (t: CondTerm) => void;
  /** The press that commits: "Add" for a new line, "Change" for an edit. */
  verb?: I18nKey;
}) {
  const t = usePlanT();
  const fold = useFold();
  const { lane, weighs, skillSlots } = ctx;
  const counts = ctx.counts != null;
  const { list, whoms } = useMemo(
    () => readingsOf(t, cond.subject, lane, weighs, counts, skillSlots),
    [t, cond.subject, lane, weighs, counts, skillSlots],
  );
  const place = ctx.cast?.place ?? null;
  const startKey = rowOf(metricKey(cond.metric));
  // The place's own family shows where the place is its boss's (or unknown,
  // or the line already reads it).
  const showPlace =
    place == null ||
    (place.t === "clanBoss" && clanBossHasTrials(place.boss)) ||
    familyOf(startKey) === "place";
  const templates = useCondTemplates();
  const { viewAccount } = useApp();
  const confirm = useConfirm();
  const offerTemplates = onPickTerm != null && templates.length > 0;
  const families = FAMILIES.filter((f) =>
    f.key === "templates"
      ? offerTemplates
      : (f.key !== "place" || showPlace) && list.some((r) => familyOf(r.key) === f.key),
  );
  const [famPicked, setFamPicked] = useState<Family>(() => familyOf(startKey));
  const [reading, setReading] = useState<MetricKey>(startKey);
  // The Templates family open when its last template goes (here or by an
  // agent tool): the rail no longer lists it, so the reading's family shows.
  const fam = famPicked === "templates" && !offerTemplates ? familyOf(reading) : famPicked;
  const [whom, setWhom] = useState<SubjKey>(() => subjKey(cond.subject));
  const [q, setQ] = useState("");
  // A picked template stands in for the reading and whom: it brings its own.
  const [tplId, setTplId] = useState<string | null>(null);
  const tpl = offerTemplates ? (templates.find((x) => x.id === tplId) ?? null) : null;
  // The Templates family open with none picked yet: nothing else is offered,
  // so Add cannot write the line picked before it.
  const onTemplates = tpl == null && fam === "templates";
  const [renaming, setRenaming] = useState<CondTemplate | null>(null);

  // Every typed word must be found in the row's name, its note or its
  // family's words, case and accents folded.
  const needles = fold(q).split(/\s+/).filter(Boolean);
  const shown = needles.length
    ? list.filter((r) => {
        const hay = fold(
          `${textOf(r.choice.label)} ${textOf(r.choice.detail)} ${t(FAMILY_WORDS[familyOf(r.key)])}`,
        );
        return needles.every((n) => hay.includes(n));
      })
    : list.filter((r) => familyOf(r.key) === fam);
  const shownTpl = !offerTemplates
    ? []
    : needles.length
      ? templates.filter((x) => {
          const hay = fold(`${x.name} ${templateText(t, x)} ${t(FAMILY_WORDS.templates)}`);
          return needles.every((n) => hay.includes(n));
        })
      : fam === "templates"
        ? templates
        : [];
  const current = list.find((r) => r.key === reading) ?? null;
  const allowed = current?.whoms ?? [];
  // The whom a reading lands on: the one asked for where the reading can
  // carry it, else the first it allows.
  const whomFor = (r: Reading | null, w: SubjKey): SubjKey => {
    const ok = r?.whoms ?? [];
    return ok.includes(w) ? w : (WHOM_FIRST.find((k) => ok.includes(k)) ?? ok[0] ?? w);
  };
  const whomNow = whomFor(current, whom);
  const build = (r: Reading, w: SubjKey): Cond => {
    const wk = whomFor(r, w);
    const subject = wk === subjKey(cond.subject) ? cond.subject : subjFromKey(wk, cond.subject);
    const next = { ...cond, subject };
    return r.key === startKey ? next : withMetric(next, metricFromKey(r.key, cond.metric));
  };
  // The settings set in the footer (when, yes or no, the value) belong to
  // the line as picked: a new reading or whom starts them over.
  const [edited, setEdited] = useState<Cond | null>(null);
  const out = edited ?? (current ? build(current, whom) : null);
  const pickReading = (r: Reading) => {
    setTplId(null);
    setReading(r.key);
    setFamPicked(familyOf(r.key));
    setEdited(null);
  };
  const commit = () => {
    if (tpl) onPickTerm?.(templateCopy(tpl));
    else if (out) onPick(out);
  };
  const pickTemplate = (x: CondTemplate) => {
    setTplId(x.id);
    setFamPicked("templates");
  };
  const dropTemplate = async (x: CondTemplate) => {
    const yes = await confirm({
      title: t("cond.template.deleteTitle", { name: markName(x.name) }),
      detail: t("cond.template.deleteDetail"),
      action: t("common.delete"),
    });
    if (!yes || !viewAccount) return;
    setTplId(null);
    // A delete that could not be read or saved leaves the list as shown:
    // its readers move only on a change that landed.
    await changeCondTemplates(viewAccount, (cur) => deleteTemplate(cur, x.id)).catch(() => {});
  };
  const pickWhom = (w: SubjKey) => {
    setTplId(null);
    setWhom(w);
    setEdited(null);
  };

  const groups = new Map<string, Choice[]>();
  for (const w of whoms) {
    if (!allowed.includes(w.key as SubjKey)) continue;
    const g = typeof w.group === "string" ? w.group : "";
    groups.set(g, [...(groups.get(g) ?? []), w]);
  }

  return (
    <Stack role="group" aria-label={t("cond.palette.aria")} sx={{ width: P.w }}>
      <PopoutSearch
        autoFocus
        placeholder={t("cond.palette.find")}
        value={q}
        onChange={setQ}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          if (shownTpl[0]) pickTemplate(shownTpl[0]);
          else if (shown[0]) pickReading(shown[0]);
          else return;
          setQ("");
        }}
      />
      <Divider />
      <Stack direction="row" sx={{ height: P.h, alignItems: "stretch" }}>
        <MenuList
          aria-label={t("cond.palette.familiesAria")}
          sx={{
            width: P.rail,
            flex: "none",
            overflowY: "auto",
          }}
        >
          {families.map((f) => (
            // menu-icon-allow: a family wears its own mark.
            <MenuItem
              key={f.key}
              selected={needles.length === 0 && f.key === fam}
              onClick={() => {
                setFamPicked(f.key);
                if (f.key !== "templates") setTplId(null);
                setQ("");
              }}
              sx={{ gap: CONTROLS.gap.toolbar }}
            >
              <f.Icon sx={{ fontSize: CONTROLS.plans.condRail.glyph, color: f.color }} />
              {t(f.label)}
            </MenuItem>
          ))}
        </MenuList>
        <Divider orientation="vertical" flexItem />
        <MenuList
          aria-label={t("cond.palette.readingsAria")}
          sx={{ flex: 1, minWidth: 0, overflowY: "auto" }}
        >
          <PickMenuHeading>
            {needles.length > 0
              ? t("cond.palette.hits", { n: shown.length + shownTpl.length })
              : t(FAMILIES.find((f) => f.key === fam)!.label)}
          </PickMenuHeading>
          {shownTpl.map((x) => (
            // menu-icon-allow: a template wears its family's mark.
            <MenuItem
              key={`tpl:${x.id}`}
              selected={x.id === tpl?.id}
              onClick={() => pickTemplate(x)}
              onDoubleClick={() => onPickTerm?.(templateCopy(x))}
              sx={{ gap: CONTROLS.gap.toolbar, alignItems: "flex-start", whiteSpace: "normal" }}
            >
              <BookmarksRounded
                sx={{ fontSize: CONTROLS.plans.condRail.glyph, color: "warning.light" }}
              />
              <Stack sx={{ minWidth: 0 }}>
                <Typography variant="body">{x.name}</Typography>
                <Typography variant="hint" color="text.secondary">
                  {templateText(t, x)}
                </Typography>
              </Stack>
            </MenuItem>
          ))}
          {shown.map((r) => (
            // menu-icon-allow: a reading wears the glyph its chip will.
            <MenuItem
              key={r.key}
              selected={r.key === reading}
              ref={r.key === reading ? showSelected : undefined}
              onClick={() => pickReading(r)}
              onDoubleClick={() => onPick(build(r, whom))}
              sx={{ gap: CONTROLS.gap.toolbar, alignItems: "flex-start", whiteSpace: "normal" }}
            >
              <MetricGlyph k={r.key} />
              <Stack sx={{ minWidth: 0 }}>
                <Typography variant="body">{r.choice.label}</Typography>
                {r.choice.detail != null && (
                  <Typography variant="hint" color="text.secondary">
                    {r.choice.detail}
                  </Typography>
                )}
              </Stack>
            </MenuItem>
          ))}
          {shown.length === 0 && shownTpl.length === 0 && (
            <Typography
              variant="hint"
              color="text.secondary"
              sx={{ display: "block", px: CONTROLS.pad.box }}
            >
              {t("cond.palette.noMatch")}
            </Typography>
          )}
        </MenuList>
        <Divider orientation="vertical" flexItem />
        <MenuList
          aria-label={t("cond.palette.whomAria")}
          sx={{
            width: P.whom,
            flex: "none",
            overflowY: "auto",
          }}
        >
          {(tpl || onTemplates) && (
            <Typography
              variant="hint"
              color="text.secondary"
              sx={{ display: "block", p: CONTROLS.pad.box }}
            >
              {t(tpl ? "cond.template.ownWhom" : "cond.template.pick")}
            </Typography>
          )}
          {!tpl &&
            !onTemplates &&
            [...groups].map(([g, rows]) => [
              <PickMenuHeading key={`h:${g}`}>{g}</PickMenuHeading>,
              ...rows.map((w) => (
                // menu-icon-allow: a whom wears the glyph its chip will.
                <MenuItem
                  key={w.key}
                  selected={w.key === whomNow}
                  ref={w.key === whomNow ? showSelected : undefined}
                  onClick={() => pickWhom(w.key as SubjKey)}
                  onDoubleClick={() => current && onPick(build(current, w.key as SubjKey))}
                  sx={{ gap: CONTROLS.gap.toolbar, alignItems: "flex-start", whiteSpace: "normal" }}
                >
                  <SubjectGlyph k={w.key as SubjKey} />
                  <Stack sx={{ minWidth: 0 }}>
                    <Typography variant="body">{w.label}</Typography>
                    <Typography variant="hint" color="text.secondary">
                      {t(WHOM_LEAD[w.key as SubjKey])}
                    </Typography>
                  </Stack>
                </MenuItem>
              )),
            ])}
        </MenuList>
      </Stack>
      <Divider />
      {/* ONE row read left to right: the line said
          whole, ending at a thin rule; then its settings; then the press. */}
      <Stack
        direction="row"
        sx={{ p: CONTROLS.pad.box, gap: CONTROLS.gap.toolbar, alignItems: "center" }}
      >
        <Typography
          variant="hint"
          color="text.secondary"
          sx={{ flex: 1, minWidth: 0, textAlign: "right" }}
        >
          {tpl ? templateText(t, tpl) : !onTemplates && out && condReadOutNode(t, out, place)}
        </Typography>
        <Divider orientation="vertical" flexItem />
        <Stack
          direction="row"
          role="group"
          aria-label={t("cond.palette.settingsAria")}
          sx={{
            gap: CONTROLS.gap.toolbar,
            alignItems: "center",
            flexWrap: "wrap",
            flex: "none",
            maxWidth: P.settings,
          }}
        >
          {tpl ? (
            <>
              <Button onClick={() => setRenaming(tpl)}>{t("cond.template.rename")}</Button>
              <Button onClick={() => void dropTemplate(tpl)}>{t("cond.template.delete")}</Button>
            </>
          ) : (
            !onTemplates && out && <CondTail cond={out} onChange={setEdited} ctx={ctx} />
          )}
        </Stack>
        <Button
          variant="primary"
          disabled={tpl == null && (onTemplates || out == null)}
          onClick={commit}
        >
          {t(verb)}
        </Button>
      </Stack>
      {renaming && <RenameTemplateDialog template={renaming} onClose={() => setRenaming(null)} />}
    </Stack>
  );
}
