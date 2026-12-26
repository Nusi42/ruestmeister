/**
 * The champion menu's Food / Keep marks (`docs/farm-spec.md`, "The page"): the app's
 * own two tags (`Tags.marks`). The first mark made creates its tag; after
 * that the tag is the user's to rename, recolour or hide, never to delete.
 */
import type { ReactNode } from "react";
import { MenuRow, SubmenuRow } from "../components";
import { useT } from "../i18n";
import { addTag, isMarkTag, withTag, type MarkTags, type Tags } from "../optimizer/model";
import { useAccount } from "../optimizer/useAccount";
import type { HeroId } from "./model";
import { MenuIcon } from "../menuIcons";

export type FoodMark = "food" | "keep" | "rules";

/** Each mark's glyph: Food and Keep as the relic marks wear them. */
const MARK_GLYPH: Record<FoodMark, ReactNode> = {
  food: <MenuIcon of="markFood" />,
  keep: <MenuIcon of="markKeep" />,
  rules: <MenuIcon of="markRules" />,
};

/** Every champion of `ids` wears this mark (an empty list wears none). */
function allWear(tags: Tags, ids: readonly HeroId[], mark: FoodMark) {
  const { food: f, keep: k } = tags.marks;
  const has = (id: HeroId, tag: number | null) =>
    tag != null && (tags.champions[String(id)] ?? []).includes(tag);
  return (
    ids.length > 0 &&
    ids.every((id) =>
      mark === "food" ? has(id, f) : mark === "keep" ? has(id, k) : !has(id, f) && !has(id, k),
    )
  );
}

/** The menu rows that mark champions Food, Keep, or neither. */
export function useFoodMarks(): (ids: readonly HeroId[], close: () => void) => ReactNode[] {
  const t = useT();
  const { data, saveTags } = useAccount({ fetch: false });

  const mark = (ids: readonly HeroId[], mark: FoodMark) => {
    if (!data) return;
    let tags = data.tags;
    // The mark's tag, made on first use.
    const own = (which: keyof MarkTags, name: string): number => {
      const have = tags.marks[which];
      if (have != null) return have;
      // A tag of that name already there becomes the mark: two tags of
      // one name would read as one.
      let id = tags.list.find((x) => x.label === name && !isMarkTag(tags, x.id))?.id;
      if (id == null) {
        tags = addTag(tags, name);
        id = tags.list[tags.list.length - 1]!.id;
      }
      tags = { ...tags, marks: { ...tags.marks, [which]: id } };
      return id;
    };
    const f = mark === "food" ? own("food", t("farm.foodTagName")) : tags.marks.food;
    const k = mark === "keep" ? own("keep", t("farm.keepTagName")) : tags.marks.keep;
    if (f != null) tags = withTag(tags, "champions", ids, f, mark === "food");
    if (k != null) tags = withTag(tags, "champions", ids, k, mark === "keep");
    saveTags(tags);
  };

  return (ids, close) => {
    if (!data) return [];
    const row = (closeSub: () => void, m: FoodMark, label: string, detail?: string) => (
      <MenuRow
        key={m}
        dense={detail == null}
        icon={MARK_GLYPH[m]}
        label={label}
        detail={detail}
        selected={allWear(data.tags, ids, m)}
        onClick={() => {
          closeSub();
          close();
          mark(ids, m);
        }}
      />
    );
    return [
      <SubmenuRow key="food-mark" icon={<MenuIcon of="foodMark" />} label={t("farm.markMenu")}>
        {(closeSub) => [
          row(
            closeSub,
            "food",
            t("farm.markFood"),
            t("farm.markFoodDetail", {
              team: t("farm.never.inTeam"),
              guardian: t("farm.never.guardian"),
              gear: t("farm.never.gear"),
            }),
          ),
          row(closeSub, "keep", t("farm.markKeep"), t("farm.markKeepDetail")),
          row(closeSub, "rules", t("farm.markRules")),
        ]}
      </SubmenuRow>,
    ];
  };
}
