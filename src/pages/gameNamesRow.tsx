// Settings › Game connection: which language the game's names are shown in,
// and the press that reads them again. The names follow the GAME client's
// language, never the app's (docs/ssot.md, "Game names").
import { useState } from "react";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { api, uiMsg, uiMsgFromError } from "../api";
import { FieldRow, TipContent, whenStamp } from "../components";
import { useGameNamesStatus } from "../gameNames";
import { loadGameNames } from "../gameNamesLoad";
import { useI18n } from "../i18n";

/** A client culture (`de-DE`) named in the app's language ("German (Germany)"). */
function languageName(code: string, appLang: string): string {
  try {
    return new Intl.DisplayNames([appLang], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function GameNamesRow() {
  const { t, lang } = useI18n();
  const status = useGameNamesStatus();
  const [failed, setFailed] = useState<string | null>(null);
  const reading = status.reading;
  const read = () => {
    setFailed(null);
    api
      .gameNamesRead()
      .then(() => loadGameNames())
      .catch((e: unknown) => setFailed(uiMsgFromError(t, e)));
  };
  const line = reading
    ? t("settings.gameNamesReading", { done: reading.done, total: reading.total })
    : status.lang
      ? t("settings.gameNamesShown", {
          language: languageName(status.lang, lang),
          when: whenStamp(t, status.readAtMs ?? 0),
        })
      : t("settings.gameNamesNone");
  const error = failed ?? (status.error ? uiMsg(t, status.error) : null);
  return (
    <FieldRow
      label={t("settings.gameNames")}
      tip={<TipContent lead={t("settings.gameNamesTip")} />}
    >
      <Stack spacing={0.5} sx={{ alignItems: "flex-start" }}>
        <Typography variant="hint" data-testid="game-names-status">
          {line}
        </Typography>
        {/* Laid out in every state so the press never moves the button. */}
        <Typography
          variant="hint"
          color="error"
          sx={{ visibility: error && !reading ? "visible" : "hidden" }}
        >
          {error ?? " "}
        </Typography>
        <Button onClick={read} disabled={reading != null}>
          {t("settings.gameNamesRead")}
        </Button>
      </Stack>
    </FieldRow>
  );
}
