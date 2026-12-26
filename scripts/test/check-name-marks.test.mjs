import { test } from "node:test";
import assert from "node:assert/strict";
import { unmarkedNames } from "../check-name-marks.mjs";

const catalog = new Map([
  ["held", "Gear kept by {name} after them"],
  ["heldMany", "Gear kept by later entries"],
  ["loaded", "Loaded {name}"],
  ["count", "{n} pieces"],
  ["said", "Saved {team} with {skill}"],
  ["aria", "Open {name}"],
]);

const run = (src) => unmarkedNames("x.tsx", src, catalog).map((f) => f.split("  ")[1]);

test("a name in a hover that is plain text fails, through a local const too", () => {
  const found = run(`
    function A({ who, loaded }) {
      const label = who ? t(on ? "held" : "heldMany", { name: who }) : t("heldMany");
      return (
        <>
          <IconLabel label={label}><b /></IconLabel>
          <Explainer tip={t("loaded", { name: loaded.name })}><b /></Explainer>
        </>
      );
    }`);
  assert.equal(found.length, 2);
  assert.match(found[0], /^held \| heldMany \{name\} = who — a name shown to the user is markName/);
  assert.match(found[1], /^loaded \{name\} = loaded\.name/);
});

test("a marked name, markup through tNodes, a non-name param and a name off a hover marked pass", () => {
  assert.deepEqual(
    run(`
      function B({ loaded }) {
        const off = t("loaded", { name: markName(loaded.name) });
        return (
          <>
            <Tooltip title={t("loaded", { name: markName(loaded.name) })}><b /></Tooltip>
            <IconLabel label={tNodes(t, "held", {}, { name: <ChampName face={f} /> })}><b /></IconLabel>
            <IconLabel label={t("count", { n: 3 })}><b /></IconLabel>
            <Typography>{off}</Typography>
          </>
        );
      }`),
    [],
  );
});

test("a champion's name needs her face, even marked; the allow comment says why", () => {
  const found = run(`
    function C({ id }) {
      const who = champDisplayName(id);
      return (
        <>
          <IconLabel label={t("held", { name: markName(who) })}><b /></IconLabel>
          <IconLabel
            // name-mark-allow: the hover hangs on her face already
            label={t("held", { name: markName(heroName(id)) })}
          ><b /></IconLabel>
        </>
      );
    }`);
  assert.equal(found.length, 1);
  assert.match(found[0], /comes with her face/);
});

test("a name outside a hover — a toast, a title, a .ts helper — is held to the mark too", () => {
  const found = run(`
    export function line(t, team, onTeam) {
      onTeam(t("said", { team: team.name, skill: markName(sk) }));
      return t("said", { team: markName(team.name), skill: sk.name });
    }`);
  assert.equal(found.length, 2);
  assert.match(found[0], /\{team\} = team\.name/);
  assert.match(found[1], /\{skill\} = sk\.name/);
});

test("words, numbers, aria labels, locals that hold a mark and an allow comment pass", () => {
  assert.deepEqual(
    run(`
      export function ok(t, team, picked) {
        const marked = markName(team.name);
        const slot = t("count", { n: 1 });
        const opts = [{ label: t("count", { n: 2 }) }];
        const pick = opts[0];
        // name-mark-allow: a file name
        const a = t("said", { team: team.file, skill: "A1" });
        return [
          t("said", { team: marked, skill: slot }),
          t("said", { team: pick.label, skill: slot }),
          <button aria-label={t("said", { team: team.name, skill: slot })} />,
          t("aria", { name: team.name }),
          a,
        ];
      }`),
    [],
  );
});
