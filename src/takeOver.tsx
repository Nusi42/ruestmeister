/**
 * The first start under the new name: what the app kept as rslpLAy can come
 * along (`takeover.rs` copies it and starts the app again).
 *
 * MADE FOR ONE PRESS: "Take it over" has the focus and the box is ticked, so
 * Enter does all of it. There is no way past the question but its two
 * answers — a dismissed one would come back at every start.
 */
import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { api } from "./api";
import { OLD_APP_NAME } from "./appConsts";
import { uiMsgFromError } from "./appMessages";
import { APP_NAME, AppDialog } from "./components";
import { useT } from "./i18n";
import { CONTROLS } from "./theme";
import { isMainWindow } from "./windowRole";

/** How often the bar reads the copy's progress. */
const POLL_MS = 300;

/**
 * Whether the question waits for its answer: null until the backend said.
 * With nothing to ask, the app is up on its data — which is what an earlier
 * take-over waits for before it removes the old app.
 */
export function useTakeOver(ready: boolean): [boolean | null, () => void] {
  const [offered, setOffered] = useState<boolean | null>(() => (isMainWindow() ? null : false));
  useEffect(() => {
    if (!isMainWindow()) return;
    let live = true;
    api
      .takeOverState()
      .then((s) => live && setOffered(s.offered))
      .catch(() => live && setOffered(false));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (ready && offered === false && isMainWindow()) void api.takeOverFinish().catch(console.warn);
  }, [ready, offered]);
  return [offered, () => setOffered(false)];
}

export function TakeOverDialog({ onAnswered }: { onAnswered: () => void }) {
  const t = useT();
  const [removeOld, setRemoveOld] = useState(true);
  const [copying, setCopying] = useState(false);
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const names = { app: APP_NAME, old: OLD_APP_NAME };

  useEffect(() => {
    if (!copying) return;
    const timer = setInterval(() => {
      void api
        .takeOverState()
        .then((s) => s.percent != null && setPercent(s.percent))
        .catch(() => {});
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [copying]);

  const take = async () => {
    setError(null);
    setPercent(0);
    setCopying(true);
    try {
      // On success the app restarts, so the dialog stays as it is.
      await api.takeOverStart(removeOld);
    } catch (e) {
      setError(uiMsgFromError(t, e));
      setCopying(false);
    }
  };
  const fresh = async () => {
    try {
      await api.takeOverDecline();
      onAnswered();
    } catch (e) {
      setError(uiMsgFromError(t, e));
    }
  };

  return (
    <AppDialog
      open
      keepOpen
      cancel={false}
      onClose={onAnswered}
      title={t("takeOver.title", names)}
      secondaryActions={
        <Button disabled={copying} onClick={() => void fresh()}>
          {t("takeOver.fresh")}
        </Button>
      }
      action={{
        label: t(error ? "takeOver.retry" : "takeOver.take"),
        onClick: () => void take(),
        disabled: copying,
        autoFocus: true,
      }}
    >
      <Stack spacing={CONTROLS.gap.wrap}>
        <Typography variant="body">{t("takeOver.body", names)}</Typography>
        {copying ? (
          <>
            <LinearProgress variant="determinate" value={percent} />
            <Typography variant="hint">{t("takeOver.copying", { pct: percent })}</Typography>
            <Typography variant="hint">{t("takeOver.restarts")}</Typography>
          </>
        ) : (
          <FormControlLabel
            control={
              <Checkbox checked={removeOld} onChange={(e) => setRemoveOld(e.target.checked)} />
            }
            label={t("takeOver.removeOld", names)}
          />
        )}
        {error && (
          <Typography variant="body" role="alert" sx={{ color: "error.main" }}>
            {error}
          </Typography>
        )}
      </Stack>
    </AppDialog>
  );
}
