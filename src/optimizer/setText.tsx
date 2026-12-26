// A gear set's text, as every place that explains a set shows it: the Sets
// tab's tiles and piece-count menu, and the Gear page's set headers.

import Box from "@mui/material/Box";
import { gameRichText } from "../champIdentity";
import { useT } from "../i18n";
import { EFFECT_CATEGORY_COLOR } from "../theme";
import { setDescription, setShortDescription, type SetInfo } from "./model";

/** A set description: the game's own text through `gameRichText`,
 *  its buff, debuff and stat words coloured by the game's vocabulary (the
 *  text carries no colour tokens of its own); SFC prose with newlines
 *  preserved, `{buff:X}` / `{debuff:X}` tokens rendered as the effect name
 *  in the buff/debuff colors. */
export function SetDescText({ text, game }: { text: string; game: boolean }) {
  if (game) return <Box component="span">{gameRichText(text)}</Box>;
  const parts = text.split(/(\{(?:buff|debuff):[^}]+\})/g);
  return (
    <Box component="span" sx={{ whiteSpace: "pre-line" }}>
      {parts.map((p, i) => {
        const m = /^\{(buff|debuff):([^}]+)\}$/.exec(p);
        if (!m)
          return (
            <Box key={i} component="span">
              {p}
            </Box>
          );
        return (
          <Box key={i} component="span" sx={{ color: EFFECT_CATEGORY_COLOR[m[1]] }}>
            {m[2]}
          </Box>
        );
      })}
    </Box>
  );
}

/** The complete set description (`setDescription`: the game's text, else
 *  SFC's; per-piece lines for scaling sets), falling back to the corpus
 *  one-liner. A game tier line names its own count; a curated one gets
 *  ours. */
export function SetDescNode({ info }: { info: SetInfo }) {
  const t = useT();
  const desc = setDescription(info.setKindId);
  const short = setShortDescription(info, t);
  if (!desc) return short ? <>{short}</> : null;
  if (desc.byPieces) {
    return (
      <Box component="span">
        {Object.entries(desc.byPieces).map(([n, t]) => (
          <Box key={n} component="span" sx={{ display: "block" }}>
            {!desc.game && `${n}: `}
            <SetDescText text={t} game={desc.game} />
          </Box>
        ))}
      </Box>
    );
  }
  return <SetDescText text={desc.text} game={desc.game} />;
}
