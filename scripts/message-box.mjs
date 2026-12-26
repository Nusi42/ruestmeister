#!/usr/bin/env node
// The game's modal message box — read it, then answer it deliberately.
//
//   node scripts/message-box.mjs                 report the open box (default)
//   node scripts/message-box.mjs --press confirm press the Ok/Yes button
//   node scripts/message-box.mjs --press cancel  press the Cancel/No button
//   node scripts/message-box.mjs --press "Ok"    press that exact label
//   node scripts/message-box.mjs --dismiss       press the X (see the warning)
//   node scripts/message-box.mjs --wait 5        poll up to 5s for a box first
//   node scripts/message-box.mjs --members       dump the box's + buttons' own
//                                                members (a READ-ONLY probe)
//
// WHY THIS EXISTS. A modal is invisible to `/views`-shaped thinking until you
// look for it, and while one is up the screen underneath stops taking input
// while every bridge call still answers `ok`. That combination is what turns a
// picker loop into a spin: the first pick raises a box, every later pick is
// swallowed, and the loop reports "could not fill the squad".
//
// DISMISSING IS AN ANSWER, NOT AN ESCAPE. On a confirmation box the cross means
// "no" — measured live on the Saved-Team warning, the cross DISCARDS the edit
// that raised it and leaves the game ready to raise it again. So this tool
// prints the box's own words and makes you name the button; `--dismiss` is for
// a box that only informs.
//
// It never presses a `forbidden` label (Support/Report/FAQ/…) and never touches
// the separate redirect-button list, whichever route was asked for.
//
// Every path and label comes from shared/game-surface.json (SSOT).

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg as rawArg, bridgeGet as get } from "./bridge-port.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { runAsScript } from "./lib/run-as-script.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const UI = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8")).ui;
const MB = UI.messageBox;

const inspect = (path) => get("/context-inspect", { dialog: MB.objectName, path });
const call = (path, method) => get("/context-call", { dialog: MB.objectName, path, method });

/** A leaf read that tolerates a closed box and an empty string alike. */
async function leaf(path) {
  const d = await inspect(path);
  if (d.error) return null;
  return d.string ?? (typeof d.bool === "boolean" ? d.bool : null);
}

/** A BoolProperty: dump the property, read its value FIELD. C# bools are one
 *  byte, so the walker's i32 carries neighbouring struct bytes above it. */
async function flag(path) {
  const d = await inspect(path);
  const n = d.fields?.find((f) => f.name === MB.propertyValueField)?.i32;
  return typeof n === "number" ? (n & 0xff) !== 0 : null;
}

/** Everything the box says about itself, or null when none is open. */
export async function readBox() {
  const root = await inspect("");
  if (root.error) return null;

  const buttons = [];
  for (let i = 0; i < 8; i++) {
    const text = await inspect(`${MB.buttonsPath}/#${i}/${MB.buttonTextPath}`);
    if (text.error) break;
    buttons.push({ index: i, label: text.string ?? "" });
  }
  const redirects = [];
  for (let i = 0; i < 8; i++) {
    const text = await inspect(`${MB.redirectButtonsPath}/#${i}/${MB.buttonTextPath}`);
    if (text.error) break;
    redirects.push(text.string ?? "");
  }

  return {
    title: await leaf(MB.titlePath),
    message: await leaf(MB.messagePath),
    additional: await leaf(MB.additionalMessagePath),
    crossEnabled: await flag(MB.crossEnabledPath),
    outOfFrameEnabled: await flag(MB.outOfFrameEnabledPath),
    serverError: await flag(MB.serverErrorPath),
    buttons,
    redirects,
  };
}

const forbidden = (label) =>
  MB.labels.forbidden.some((f) => f.toLowerCase() === label.trim().toLowerCase());

/** Resolves a `--press` argument to one of the box's buttons.
 *
 *  A ROLE (`confirm`/`cancel`/`continue`) matches through the SSOT's localized
 *  label lists; anything else is taken as the literal label, which is how a
 *  box this repo has never seen is answered without editing the SSOT first. */
function chooseButton(box, want) {
  const wanted = MB.labels[want] ?? [want];
  const hit = box.buttons.find((b) =>
    wanted.some((w) => w.toLowerCase() === b.label.trim().toLowerCase()),
  );
  if (!hit) {
    const offered = box.buttons.map((b) => JSON.stringify(b.label)).join(", ") || "none";
    throw new Error(
      `no button matching ${JSON.stringify(want)} — this box offers ${offered}. ` +
        `Name the label you mean, or add it to ui.messageBox.labels in the SSOT.`,
    );
  }
  return hit;
}

/** Presses a button by role or literal label. Returns the label pressed. */
export async function press(want) {
  const box = await readBox();
  if (!box) throw new Error("no message box is open");
  const button = chooseButton(box, want);
  if (forbidden(button.label))
    throw new Error(`refusing to press ${JSON.stringify(button.label)} — a forbidden button`);
  const r = await call(`${MB.buttonsPath}/#${button.index}`, MB.buttonClickMethod);
  if (r.error) throw new Error(r.error);
  return button.label;
}

/** Presses the X. Answers a confirmation with "no" — read the tool header. */
export async function dismiss() {
  const box = await readBox();
  if (!box) return false;
  if (box.crossEnabled === false)
    throw new Error("this box has no cross — it can only be answered by a button");
  const r = await call("", MB.dismissMethod);
  if (r.error) throw new Error(r.error);
  return true;
}

/** Waits up to `seconds` for a box to appear; null if none does. */
export async function waitForBox(seconds) {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    const box = await readBox();
    if (box) return box;
    if (Date.now() >= deadline) return null;
    await sleep(250);
  }
}

/** Decomposes an int into DialogResult flag names (`ui.messageBox.dialogResult`
 *  — the enum the game BUILDS a box from, see its SSOT note), or null when it
 *  is not a clean combination of them. A plain `8` is Ok; `10` is Cancel|Ok,
 *  which is exactly what a two-button confirmation box would carry.
 *
 *  A bare `1` (None) is never a hit: it is exactly what the context's own
 *  `ResultAction` reads as (CloseMessageBox = 1), so flagging it would tag
 *  that field on every box the probe ever sees. */
function asDialogResult(n) {
  if (!Number.isInteger(n) || n <= 1) return null;
  const names = [];
  let rest = n;
  for (const bit of Object.keys(MB.dialogResult)
    .map(Number)
    .sort((a, b) => b - a)) {
    if (rest & bit) {
      names.unshift(MB.dialogResult[bit]);
      rest &= ~bit;
    }
  }
  return rest === 0 && names.length ? names.join("|") : null;
}

/** READ-ONLY probe: dump the box's own members and each button's, looking for
 *  a retained DialogResult. Presses nothing.
 *
 *  Why it exists: every role match in this repo is a LOCALIZED word list
 *  (ui.messageBox.labels), so a client in an unlisted language cannot be
 *  answered, and the `forbidden` guard fails OPEN. An id would fix both. The
 *  RE note says the id is gone by the time a button exists — this is the cheap
 *  way to confirm that on a live box rather than trusting one capture. */
async function dumpMembers(box) {
  const show = async (label, path) => {
    const d = await inspect(path);
    if (d.error) {
      console.log(`\n${label}  (${d.error})`);
      return;
    }
    console.log(`\n${label}`);
    for (const m of d.methods ?? []) console.log(`  method  ${m.name ?? m}`);
    for (const f of d.fields ?? []) {
      const hit = asDialogResult(f.i32);
      console.log(
        `  field   ${f.name}  type=${f.type}  i32=${f.i32}` +
          (hit ? `   <-- looks like DialogResult.${hit}` : ""),
      );
    }
  };

  await show("MessageBox (the context itself)", "");
  for (const { index, label } of box.buttons)
    await show(`button #${index}  ${JSON.stringify(label)}`, `${MB.buttonsPath}/#${index}`);
  console.log(
    "\nAnything marked <-- above is a CANDIDATE, not a conclusion: a field can " +
      "hold 8 by coincidence.\nConfirm a candidate by reading it on two boxes " +
      "that offer different buttons before wiring it into the SSOT.",
  );
}

function report(box) {
  console.log(`title      ${JSON.stringify(box.title ?? "")}`);
  console.log(`message    ${JSON.stringify(box.message ?? "")}`);
  if (box.additional) console.log(`additional ${JSON.stringify(box.additional)}`);
  const yesNo = (v) => (v === null ? "unknown" : v ? "yes" : "no");
  console.log(
    `cross ${yesNo(box.crossEnabled)}   out-of-frame ${yesNo(box.outOfFrameEnabled)}` +
      `   server error ${yesNo(box.serverError)}`,
  );
  for (const b of box.buttons)
    console.log(
      `button #${b.index}  ${JSON.stringify(b.label)}${forbidden(b.label) ? "  ← FORBIDDEN" : ""}`,
    );
  if (box.redirects.length)
    console.log(
      `redirects  ${box.redirects.map((r) => JSON.stringify(r)).join(", ")}  (never pressed)`,
    );
}

if (runAsScript(import.meta.url)) {
  // Flag absent -> null; flag present without a value -> "".
  const arg = (name) => (process.argv.includes(`--${name}`) ? rawArg(name, "") : null);
  const wait = arg("wait");
  const box = wait ? await waitForBox(Number(wait)) : await readBox();
  if (!box) {
    console.log("no message box open");
    process.exit(0);
  }
  report(box);

  if (process.argv.includes("--members")) {
    await dumpMembers(box);
    process.exit(0);
  }

  const want = arg("press");
  if (want !== null) console.log(`\npressed ${JSON.stringify(await press(want))}`);
  else if (process.argv.includes("--dismiss")) {
    await dismiss();
    console.log("\ndismissed (the cross — a confirmation box reads that as 'no')");
  }
}
