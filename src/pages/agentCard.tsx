/**
 * Settings › Agent access: the one card that turns the MCP endpoint on,
 * hands out its token and the per-client setup, and grants the three
 * further permissions (`docs/agent-access.md` §4).
 *
 * The token and the per-client snippets are greyed until the endpoint is on
 * — there is nothing to copy before it exists. The three PERMISSION switches
 * stay live either way: they gate the chat window too, which drives the app
 * in-process and needs no open port.
 */
import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { AGENT_CLIENTS, agentUrl } from "../agentSetup";
import { api, type AgentStatus, type AppConfig, DEFAULT_AGENT_PORT, uiMsg } from "../api";
import {
  APP_NAME,
  BusyButton,
  Card,
  FieldRow,
  IconLabel,
  MaybeIconLabel,
  NumberField,
  StatusBadge,
  TipContent,
  Toolbar,
  TRUNCATES,
  useConfirm,
  useDidIt,
} from "../components";
import { useT } from "../i18n";
import { CONTROLS, NO_VALUE } from "../theme";

/** How often the card re-asks whether the endpoint is up. A bind happens
 *  moments after a save, and the line should follow it without a reload. */
const STATUS_POLL_MS = 2000;

export function AgentCard({
  draft,
  set,
}: {
  draft: AppConfig;
  set: (patch: Partial<AppConfig>) => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const [status, setStatus] = useState<AgentStatus | null>(null);
  /** WHICH button said "Copied" — one slot, so only the last press is marked. */
  const { mark: copied, show: showCopied } = useDidIt<string>();
  const [clientName, setClientName] = useState(AGENT_CLIENTS[0]!.name);
  const client = AGENT_CLIENTS.find((c) => c.name === clientName) ?? AGENT_CLIENTS[0]!;
  const on = draft.agent.enabled;

  useEffect(() => {
    let live = true;
    const read = () =>
      api
        .agentStatus()
        .then((s) => {
          if (live) setStatus(s);
        })
        .catch(() => {});
    void read();
    const timer = setInterval(() => void read(), STATUS_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  const copy = (what: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => showCopied(what));
  };

  const setAgent = (patch: Partial<AppConfig["agent"]>) =>
    set({ agent: { ...draft.agent, ...patch } });

  /** Switching on needs a token first — made by the backend, saved with the
   *  same write, so the endpoint never binds with nothing to check. */
  const toggle = async (enabled: boolean) => {
    if (enabled && !draft.agent.token) {
      const token = await api.agentToken();
      setAgent({ enabled, token });
    } else {
      setAgent({ enabled });
    }
  };

  // It asks first: every client set up with the old
  // password stops working until it is given the new one.
  const regenerate = async () => {
    const ok = await confirm({
      title: t("settings.agentRegenerateTitle"),
      detail: t("settings.agentRegenerateDetail"),
      action: t("settings.agentRegenerate"),
    });
    if (!ok) return;
    const token = await api.agentToken(true);
    setAgent({ token });
  };

  const url = agentUrl(draft.ports.agent);
  const needsOn = on ? undefined : t("settings.agentNeedsOn");

  return (
    <Card title={t("settings.agent")} tip={t("settings.agentTip")}>
      <Stack spacing={CONTROLS.gap.toolbar}>
        <FieldRow
          label={t("settings.agentEnable", { app: APP_NAME })}
          tip={
            <TipContent lead={t("settings.agentEnableLead")} note={t("settings.agentEnableNote")} />
          }
        >
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <Switch
              checked={on}
              onChange={(e) => void toggle(e.target.checked)}
              slotProps={{ input: { "aria-label": t("settings.agentEnable", { app: APP_NAME }) } }}
            />
            {status?.error ? (
              <StatusBadge label={uiMsg(t, status.error)} color="error" />
            ) : (
              <StatusBadge
                label={
                  status?.listening && on
                    ? t("settings.agentListening", { url })
                    : t("settings.agentOff")
                }
                color={status?.listening && on ? "success" : "default"}
              />
            )}
          </Stack>
        </FieldRow>
        <FieldRow label={t("settings.agentPort")} tip={t("settings.agentPortTip")}>
          <NumberField
            value={draft.ports.agent}
            commitOnBlur
            onChange={(raw) =>
              set({ ports: { ...draft.ports, agent: Number(raw) || DEFAULT_AGENT_PORT } })
            }
          />
        </FieldRow>
        <FieldRow label={t("settings.agentToken")} tip={t("settings.agentTokenTip")}>
          <Toolbar>
            {/* `wordBreak`: 32 hex characters have no break in them, and a
                narrow card must be allowed to fold the token rather than
                grow past its own edge. */}
            <Typography variant="mono" sx={{ wordBreak: "break-all", ...TRUNCATES }}>
              {on ? draft.agent.token : NO_VALUE}
            </Typography>
            <MaybeIconLabel label={needsOn}>
              {/* "Copied" takes the word's place, never more room. */}
              <BusyButton
                busy={copied === "token"}
                disabled={!on}
                label={t("common.copy")}
                busyLabel={t("settings.agentCopied")}
                onClick={() => copy("token", draft.agent.token)}
              />
            </MaybeIconLabel>
            <MaybeIconLabel label={needsOn}>
              <Button color="error" disabled={!on} onClick={() => void regenerate()}>
                {t("settings.agentRegenerate")}
              </Button>
            </MaybeIconLabel>
          </Toolbar>
        </FieldRow>
        <FieldRow label={t("settings.agentSetup")} tip={t("settings.agentSetupTip")}>
          {/* "which client?" is one pick and
              one press, so the row never wraps. */}
          <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
            <Select
              value={client.name}
              disabled={!on}
              onChange={(e) => setClientName(String(e.target.value))}
            >
              {AGENT_CLIENTS.map((c) => (
                <MenuItem key={c.name} value={c.name}>
                  {c.name}
                </MenuItem>
              ))}
            </Select>
            <IconLabel
              label={on ? client.name : needsOn}
              detail={on ? t("settings.agentSetupWhere", { where: client.where }) : undefined}
            >
              <BusyButton
                busy={copied === client.name}
                disabled={!on}
                label={t("common.copy")}
                busyLabel={t("settings.agentCopied")}
                onClick={() => copy(client.name, client.snippet(url, draft.agent.token))}
              />
            </IconLabel>
          </Stack>
        </FieldRow>
        <FieldRow
          label={t("settings.agentWrite")}
          tip={
            <TipContent lead={t("settings.agentWriteLead")} note={t("settings.agentWriteNote")} />
          }
        >
          <Switch
            checked={draft.agent.allow_write}
            onChange={(e) => setAgent({ allow_write: e.target.checked })}
            slotProps={{ input: { "aria-label": t("settings.agentWrite") } }}
          />
        </FieldRow>
        <FieldRow
          label={t("settings.agentGame")}
          tip={<TipContent lead={t("settings.agentGameLead")} note={t("settings.agentGameNote")} />}
        >
          <Switch
            checked={draft.agent.allow_game}
            onChange={(e) => setAgent({ allow_game: e.target.checked })}
            slotProps={{ input: { "aria-label": t("settings.agentGame") } }}
          />
        </FieldRow>
        <FieldRow
          label={t("settings.agentInspect")}
          tip={<TipContent lead={t("settings.agentInspectLead")} />}
        >
          <Switch
            checked={draft.agent.allow_bridge_inspect}
            onChange={(e) => setAgent({ allow_bridge_inspect: e.target.checked })}
            slotProps={{ input: { "aria-label": t("settings.agentInspect") } }}
          />
        </FieldRow>
        <FieldRow
          label={t("settings.agentChat")}
          tip={<TipContent lead={t("settings.agentChatLead")} note={t("settings.agentChatNote")} />}
        >
          <Toolbar>
            <Switch
              checked={draft.agent.ai_chat}
              onChange={(e) => setAgent({ ai_chat: e.target.checked })}
              slotProps={{ input: { "aria-label": t("settings.agentChat") } }}
            />
          </Toolbar>
        </FieldRow>
      </Stack>
    </Card>
  );
}
