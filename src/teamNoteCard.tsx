/**
 * A TEAM'S NOTE on the Teams page's Team tab: the
 * user's own words about the team, read without pointing at anything.
 *
 * It costs one button's height while there is no note — a slim "Add a note"
 * under the team's cards, so nothing beside them is pushed to a new row —
 * and grows into a card once there is one, or while it is written. It
 * stands LAST on the tab, so growing moves no control. Edited in place:
 * Enter is a new line, Ctrl+Enter saves, Esc cancels, saving an empty note
 * removes it. A note is a label like the name, so a locked team keeps it
 * live; an unnamed team cannot take one, because the app clears unnamed
 * teams away with whatever they hold (`sweepUnnamedTeams`).
 */
import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import EditRounded from "@mui/icons-material/EditRounded";
import { Card, Explainer, IconLabel, NoteText } from "./components";
import { MenuIcon } from "./menuIcons";
import { CONTROLS } from "./theme";
import { useT } from "./i18n";

export function TeamNoteCard(props: {
  note: string | undefined;
  /** An unnamed team: the note waits until it has a name. */
  unnamed: boolean;
  editing: boolean;
  onEditing: (open: boolean) => void;
  /** The note as written — the page trims it, and a blank one removes it. */
  onSave: (text: string) => void;
}) {
  const t = useT();
  const nameFirst = props.unnamed ? t("teams.noteNameFirst") : undefined;
  if (props.editing) return <NoteEditor {...props} />;
  if (props.note == null)
    return (
      <Box>
        <Explainer wrap tip={nameFirst}>
          <Button
            startIcon={<MenuIcon of="editNote" />}
            disabled={props.unnamed}
            onClick={() => props.onEditing(true)}
          >
            {t("teams.noteAdd")}
          </Button>
        </Explainer>
      </Box>
    );
  return (
    <Card
      title={t("teams.noteLabel")}
      badge={
        <IconLabel label={t("teams.noteEdit")} detail={nameFirst}>
          <IconButton
            aria-label={t("teams.noteEdit")}
            disabled={props.unnamed}
            onClick={() => props.onEditing(true)}
          >
            <EditRounded fontSize="small" />
          </IconButton>
        </IconLabel>
      }
    >
      <Typography variant="body" component="div" data-testid="team-note">
        <NoteText text={props.note} />
      </Typography>
    </Card>
  );
}

function NoteEditor(props: {
  note: string | undefined;
  onEditing: (open: boolean) => void;
  onSave: (text: string) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(props.note ?? "");
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  // Focused once the menu that may have opened it has handed the focus back
  // to its ⋯ (the plan line note's rule), the caret after the last word.
  useEffect(() => {
    const id = setTimeout(() => {
      const el = fieldRef.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    }, 0);
    return () => clearTimeout(id);
  }, []);
  return (
    <Card title={t("teams.noteLabel")}>
      <TextField
        fullWidth
        inputRef={fieldRef}
        multiline
        minRows={3}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        slotProps={{ htmlInput: { "aria-label": t("teams.noteLabel") } }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            props.onSave(draft);
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            props.onEditing(false);
          }
        }}
      />
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
        <Typography variant="hint" sx={{ flex: 1 }}>
          {t("teams.noteKeys")}
        </Typography>
        <Button onClick={() => props.onEditing(false)}>{t("common.cancel")}</Button>
        <Button variant="primary" onClick={() => props.onSave(draft)}>
          {t("common.save")}
        </Button>
      </Stack>
    </Card>
  );
}
