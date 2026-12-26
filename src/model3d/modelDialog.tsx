// A champion as a 3D model, standing where the game shows them: turn, move,
// zoom, and the second body of one who has two (`docs/champion-models.md`).
// One viewer, in a window of its own and beside the Index's list.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import AnimationRounded from "@mui/icons-material/AnimationRounded";
import LandscapeRounded from "@mui/icons-material/LandscapeRounded";
import CasinoRounded from "@mui/icons-material/CasinoRounded";
import RestartAltRounded from "@mui/icons-material/RestartAltRounded";
import { api, type RosterChamp } from "../api";
import { uiMsgFromError } from "../appMessages";
import { ChampFace } from "../champFaceParts";
import { AppDialog, Card, FlagTile, IconLabel, ROUNDED, ValueRow } from "../components";
import { useT } from "../i18n";
import { prefersStill } from "../motion";
import { ShotButton } from "../shotButton";
import { CONTROLS } from "../theme";
import { useKeyedResult, useSessionState } from "../uiSession";
import { ChampAvatar } from "../rosterPicker";
import { newMix, type Mix } from "./mix";
import { readPack, type Pack } from "../../plaCast/viewer/pack.ts";
import { boundView, FRONT, Stage, type View } from "../../plaCast/viewer/stage.ts";

/** Radians for a drag over one pixel, and for one arrow key. */
const TURN = { drag: 0.01, tilt: 0.005, key: 0.15 };
/** Zoom for one wheel step of one, and for one press of plus or minus. */
const ZOOM = { wheel: 0.0012, key: 1.15 };
const MOVE_KEY = 0.05;
/** A gap between frames longer than this was a hidden window, not motion. */
const LONGEST_FRAME = 0.1;

/** What a read came back with. */
type Read = { pack: Pack } | { why: string };

/** Reads a pack for `key`; null until it is there, or while `key` is null. */
function usePack(key: string | null, read: () => Promise<ArrayBuffer>): Read | null {
  const t = useT();
  const [held, hold] = useKeyedResult<Read>();
  useEffect(() => {
    if (key == null) return;
    let alive = true;
    void read()
      .then((bytes) => ({ pack: readPack(bytes) }))
      .catch((e: unknown) => ({ why: uiMsgFromError(t, e) }))
      .then((got) => alive && hold(key, got));
    return () => {
      alive = false;
    };
    // `key` says everything `read` reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hold, t]);
  return key == null ? null : held(key);
}

type Form = "0" | "1";

/** What is shown of a champion: which form, of how many, and the mix in place
 *  of their own background and idles. */
type Picked = { typeId: number; form: Form; forms: number; mix: Mix | null };
const fresh = (typeId: number): Picked => ({ typeId, form: "0", forms: 1, mix: null });

/** The row over the picture; the Index's manual shows it too. */
export function ModelControls({
  scenery,
  onScenery,
  noScene,
  moving,
  onMoving,
  onMix,
  onReset,
  form,
  onForm,
}: {
  scenery: boolean;
  onScenery: (on: boolean) => void;
  /** Why the scene is not there, where it is not. */
  noScene: string | null;
  moving: boolean;
  onMoving: (on: boolean) => void;
  onMix: () => void;
  onReset: () => void;
  /** Null for a champion with one form. */
  form: Form | null;
  onForm: (form: Form) => void;
}) {
  const t = useT();
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
      <FlagTile
        label={t("model.background")}
        detail={noScene ?? t("model.backgroundTip")}
        on={scenery}
        onClick={() => onScenery(!scenery)}
      >
        <LandscapeRounded fontSize="small" />
      </FlagTile>
      <FlagTile
        label={t("model.motion")}
        detail={t("model.motionTip")}
        on={moving}
        onClick={() => onMoving(!moving)}
      >
        <AnimationRounded fontSize="small" />
      </FlagTile>
      <IconLabel label={t("model.mix")} detail={t("model.mixTip")}>
        <Button aria-label={t("model.mix")} onClick={onMix}>
          <CasinoRounded fontSize="small" />
        </Button>
      </IconLabel>
      <IconLabel label={t("model.reset")} detail={t("model.resetTip")}>
        <Button aria-label={t("model.reset")} onClick={onReset}>
          <RestartAltRounded fontSize="small" />
        </Button>
      </IconLabel>
      {/* Keeps its room: whether there is a second form is known only once
          the model is read. */}
      <Box sx={{ visibility: form ? "visible" : "hidden" }}>
        <ValueRow
          label={t("model.form")}
          value={form ?? "0"}
          onChange={onForm}
          options={[
            { value: "0", label: t("model.form1") },
            { value: "1", label: t("model.form2") },
          ]}
        />
      </Box>
    </Stack>
  );
}

/** The viewer's parts, for its host to lay out. Another champion takes the
 *  same canvas: their own form and view start from the front. */
function useModelView(champ: RosterChamp, heading: string) {
  const t = useT();
  const { typeId } = champ;
  const [picked, setPicked] = useState<Picked>(() => fresh(typeId));
  if (picked.typeId !== typeId) setPicked(fresh(typeId));
  const { form, forms, mix } = picked;
  const [scenery, setScenery] = useSessionState("model3d:background", () => true);
  const [moving, setMoving] = useSessionState("model3d:motion", () => !prefersStill());
  const [stage, setStage] = useState<Stage | null>(null);
  const [noGraphics, setNoGraphics] = useState(false);

  const model = usePack(`${typeId}:${form}`, () => api.championModel(typeId, Number(form)));
  const scene = usePack(scenery ? `${typeId}` : null, () => api.championScene(typeId));
  const pack = model && "pack" in model ? model.pack : null;
  const own = scene && "pack" in scene ? scene.pack : null;
  const around = scenery ? (mix?.scene?.pack ?? own) : null;
  // Both at once: the champion never stands in the dark first.
  const ready = pack != null && (!scenery || mix?.scene != null || scene != null);

  // A form keeps the switch while the other one is read.
  if (pack && pack.forms !== forms) setPicked({ ...picked, forms: pack.forms });

  const attach = useCallback((canvas: HTMLCanvasElement) => {
    let made: Stage;
    try {
      made = new Stage(canvas);
    } catch {
      setNoGraphics(true);
      return;
    }
    setStage(made);
    // React's own wheel listener may not keep the dialog from scrolling.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      look(made, { zoom: made.view.zoom * Math.exp(-e.deltaY * ZOOM.wheel) });
    };
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", wheel);
      made.dispose();
      setStage(null);
    };
  }, []);

  useEffect(() => {
    stage?.setScene(ready ? around : null);
  }, [stage, ready, around]);
  useEffect(() => {
    stage?.setModel(ready ? pack : null);
  }, [stage, ready, pack]);
  useEffect(() => {
    if (ready) stage?.play(mix?.move ?? null);
  }, [stage, ready, pack, mix]);

  // Counts what a mix still being read must give way to: a newer one, a reset,
  // another form or champion.
  const askedRef = useRef(0);
  // Shown once its place is read: until then the picture stays as it is.
  const shuffle = async () => {
    if (!pack) return;
    const mine = ++askedRef.current;
    const next = await newMix(typeId, pack, mix);
    if (mine !== askedRef.current) return;
    setPicked((p) => ({ ...p, mix: next }));
    setMoving(true);
    setScenery(true);
  };

  useEffect(() => {
    askedRef.current += 1;
    if (stage) stage.view = FRONT;
  }, [stage, typeId]);

  useEffect(() => {
    if (!stage) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function draw(now) {
      if (moving) stage.run(Math.min((now - last) / 1000, LONGEST_FRAME));
      last = now;
      stage.draw();
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [stage, moving]);

  const drag = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!stage || !e.buttons) return;
    const v = stage.view;
    if (e.shiftKey || e.buttons === MIDDLE) {
      const scale = stage.dragScale / e.currentTarget.clientHeight;
      look(stage, { x: v.x + e.movementX * scale, y: v.y - e.movementY * scale });
    } else {
      look(stage, {
        turn: v.turn + e.movementX * TURN.drag,
        tilt: v.tilt + e.movementY * TURN.tilt,
      });
    }
  };

  const key = (e: KeyboardEvent) => {
    if (!stage) return;
    const v = stage.view;
    const side = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
    const up = Number(e.key === "ArrowUp") - Number(e.key === "ArrowDown");
    if (side || up) {
      look(
        stage,
        e.shiftKey
          ? { x: v.x + side * MOVE_KEY, y: v.y + up * MOVE_KEY }
          : { turn: v.turn + side * TURN.key, tilt: v.tilt - up * TURN.key },
      );
    } else if (e.key === "+" || e.key === "=") look(stage, { zoom: v.zoom * ZOOM.key });
    else if (e.key === "-") look(stage, { zoom: v.zoom / ZOOM.key });
    else if (e.key === "Home") stage.view = FRONT;
    else return;
    e.preventDefault();
  };

  const why = noGraphics ? t("model.noGraphics") : model && "why" in model ? model.why : null;
  const noScene = !mix?.scene && scene && "why" in scene ? t("model.noBackground") : null;
  const dead = why ?? (ready ? undefined : t("model.loading"));
  const controls = (
    <ModelControls
      scenery={scenery}
      onScenery={setScenery}
      noScene={noScene}
      moving={moving}
      onMoving={setMoving}
      onMix={() => void shuffle()}
      onReset={() => {
        askedRef.current += 1;
        if (stage) stage.view = FRONT;
        setPicked({ ...picked, mix: null });
      }}
      form={forms > 1 ? form : null}
      onForm={(to) => {
        askedRef.current += 1;
        setPicked({ ...picked, form: to, mix: null });
      }}
    />
  );
  const picture = (
    <Box sx={{ position: "relative", flex: 1, minHeight: 0 }}>
      <Box
        component="canvas"
        ref={attach}
        tabIndex={0}
        role="img"
        aria-label={t("model.canvas", { name: heading })}
        data-ready={ready || undefined}
        onPointerDown={(e: PointerEvent<HTMLCanvasElement>) =>
          e.currentTarget.setPointerCapture(e.pointerId)
        }
        onPointerMove={drag}
        onKeyDown={key}
        sx={{
          ...ROUNDED,
          position: "absolute",
          inset: 0,
          width: CONTROLS.fill,
          height: CONTROLS.fill,
          display: "block",
          cursor: "grab",
          touchAction: "none",
          "&:active": { cursor: "grabbing" },
        }}
      />
      {!ready && (
        <Stack
          spacing={CONTROLS.gap.section}
          sx={{
            position: "absolute",
            inset: 0,
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          <ChampFace
            champ={champ}
            name={heading}
            source={{ k: "noCard", why: "silent" }}
            menu={false}
          >
            <ChampAvatar champ={champ} size={CONTROLS.avatar.model} />
          </ChampFace>
          <Typography variant="hint" role="status">
            {why ?? t("model.loading")}
          </Typography>
        </Stack>
      )}
    </Box>
  );
  const shot = (
    <ShotButton
      label={t("model.shot")}
      dead={dead}
      pictures={async () => (stage ? [await stage.picture()] : [])}
      stem={() => `${heading} ${t("model.title")}`}
    />
  );
  return { controls, picture, shot };
}

export function ModelDialog({
  champ,
  heading,
  onClose,
}: {
  champ: RosterChamp;
  heading: string;
  onClose: () => void;
}) {
  const t = useT();
  const { controls, picture, shot } = useModelView(champ, heading);
  return (
    <AppDialog
      open
      onClose={onClose}
      title={
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
          <Box sx={{ flex: 1 }}>{heading}</Box>
          {shot}
        </Stack>
      }
      size="browse"
      tall
      bodySx={{ display: "flex", flexDirection: "column", gap: CONTROLS.gap.toolbar }}
      footerHint={t("model.mouseHint")}
      cancel={{ label: t("common.close") }}
    >
      {controls}
      {picture}
    </AppDialog>
  );
}

/** Walking a list by key passes many champions; only the one it rests on is
 *  read (ms). */
const REST_MS = 150;

/** The champion picked in the list beside it; null until one is. */
export function ModelPanel({
  champ,
  nameOf,
}: {
  champ: RosterChamp | null;
  nameOf: (champ: RosterChamp) => string;
}) {
  const t = useT();
  const [rested, setRested] = useState(champ);
  useEffect(() => {
    const id = window.setTimeout(() => setRested(champ), REST_MS);
    return () => window.clearTimeout(id);
  }, [champ]);
  return rested ? (
    <PanelOf champ={rested} heading={nameOf(rested)} />
  ) : (
    <Card fill title={t("model.title")}>
      <Typography variant="hint">{t("model.pickOne")}</Typography>
    </Card>
  );
}

function PanelOf({ champ, heading }: { champ: RosterChamp; heading: string }) {
  const t = useT();
  const { controls, picture, shot } = useModelView(champ, heading);
  return (
    <Card fill title={heading} badge={shot}>
      {controls}
      {picture}
      <Typography variant="hint">{t("model.mouseHint")}</Typography>
    </Card>
  );
}

/** The pointer's `buttons` with only the middle one down. */
const MIDDLE = 4;

function look(stage: Stage, to: Partial<View>): void {
  stage.view = boundView({ ...stage.view, ...to });
}
