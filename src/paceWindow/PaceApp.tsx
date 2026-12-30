// THE PACE GRAPH'S OWN WINDOW: the Turns card's
// graph, made large — the same `PaceGraph`, nothing of its own. The main
// window hands the numbers over (`PACE_DATA_EVENT`); this window asks for
// them once it has loaded (`PACE_READY_EVENT`). Its labels and readout keep
// their size as the window grows, so the room goes to the plot. The camera
// in its head copies a picture of the graph (Shift-click saves it).

import { useEffect, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { PACE_DATA_EVENT, PACE_READY_EVENT } from "../api";
import { PACE_OF_PARAM } from "../appConsts";
import { APP_NAME } from "../components";
import { useT } from "../i18n";
import type { PaceKind, PaceSeries } from "../pace";
import { PaceGraph, type PaceChamp } from "../paceGraph";
import { nodeShots, ShotButton } from "../shotButton";
import { CONTROLS } from "../theme";

/** What the main window hands over: everything the card's graph reads. */
export type PaceData = {
  series: PaceSeries;
  /** The label of the window that sent it. */
  from: string;
  /** The fight on through its pre-played turns, when there are any. */
  played: PaceSeries | null;
  champs: PaceChamp[];
  stageId: number | null;
  kind: PaceKind | null;
  allCap: number;
  /** The fight, as words, for the picture's caption and file name. */
  title: string;
};

/** The room the graph's own controls and the window's head take. */
const CHROME_H = 150;

export default function PaceApp() {
  const t = useT();
  const [data, setData] = useState<PaceData | null>(null);
  const [height, setHeight] = useState(() => window.innerHeight);
  const graphRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    getCurrentWindow()
      .setTitle(t("pace.windowTitle", { app: APP_NAME }))
      .catch(() => {});
  }, [t]);

  useEffect(() => {
    // The window whose battle this is. Another with a battle on its page
    // sends its numbers too.
    let of = new URLSearchParams(window.location.search).get(PACE_OF_PARAM);
    const unOf = listen<string>(PACE_READY_EVENT, (e) => (of = e.payload));
    const un = listen<PaceData>(PACE_DATA_EVENT, (e) => {
      if (of == null || e.payload.from === of) setData(e.payload);
    });
    // Asked once the listener stands, so the answer cannot be missed.
    void un.then(() => emit(PACE_READY_EVENT, of).catch(() => {}));
    return () => {
      void un.then((f) => f());
      void unOf.then((f) => f());
    };
  }, []);

  useEffect(() => {
    const onResize = () => setHeight(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <Stack spacing={CONTROLS.gap.section} sx={{ p: CONTROLS.pad.page, height: "100%" }}>
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
        <Typography variant="caps" sx={{ flex: 1, minWidth: 0 }}>
          {data?.title ?? t("pace.waiting")}
        </Typography>
        <ShotButton
          label={t("pace.shot")}
          dead={data == null ? t("pace.waiting") : undefined}
          pictures={() => nodeShots(() => graphRef.current, CONTROLS.shotW.pace, data?.title)}
          stem={() => data?.title ?? APP_NAME}
        />
      </Stack>
      <Box ref={graphRef} sx={{ flex: 1, minHeight: 0 }}>
        {data && (
          <PaceGraph
            series={data.series}
            played={data.played}
            champs={data.champs}
            stageId={data.stageId}
            kind={data.kind}
            allCap={data.allCap}
            stateKey="paceWindow"
            height={Math.max(160, height - CHROME_H)}
          />
        )}
      </Box>
    </Stack>
  );
}
