/**
 * "Copy number" on every champion menu: which of the account's copies she
 * is. Picking another number swaps the two. No row for an only copy, one in
 * the reserve vault, or with Tell copies apart off.
 */
import type { ReactNode } from "react";
import type { HeroRow } from "./api";
import { MenuRow, SubmenuRow } from "./components";
import { copyName, useCopyMarks } from "./copyMarks";
import { copyNumbersOf, setCopyNumber } from "./copyNumberStore";
import { useT } from "./i18n";
import { MenuIcon } from "./menuIcons";
import { rosterRowOf, type UiChampion } from "./optimizer/model";

export function useCopyNumberRow(): (
  champions: readonly UiChampion[],
  heroOf: (typeId: number) => HeroRow | undefined,
  heroId: number,
  close: () => void,
) => ReactNode[] {
  const t = useT();
  const markOf = useCopyMarks();
  return (champions, heroOf, heroId, close) => {
    const champ = champions.find((c) => c.id === heroId);
    const hers = champ && markOf(champ)?.n;
    const numbers = copyNumbersOf(champions, heroId, markOf);
    if (!hers || numbers.length < 2) return [];
    const name = rosterRowOf(champ, heroOf).name ?? "";
    return [
      <SubmenuRow
        key="copy-number"
        icon={<MenuIcon of="copyNumber" />}
        label={t("champMenu.copyNumber")}
      >
        {(closeSub) =>
          numbers.map((n) => (
            <MenuRow
              key={n}
              icon={null}
              label={copyName(name, n)}
              detail={n === hers ? undefined : t("champMenu.copyNumberSwap")}
              selected={n === hers}
              onClick={() => {
                closeSub();
                close();
                if (n !== hers) void setCopyNumber(heroId, n).catch(console.warn);
              }}
            />
          ))
        }
      </SubmenuRow>,
    ];
  };
}
