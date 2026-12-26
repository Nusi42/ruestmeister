import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { runAsScript } from "../lib/run-as-script.mjs";

const SCRIPTS = resolve(import.meta.dirname, "..");

test("a script started through a junction still runs", () => {
  const base = mkdtempSync(join(tmpdir(), "ruestmeister-junction-"));
  const link = join(base, "scripts");
  symlinkSync(SCRIPTS, link, "junction");
  try {
    const script = join(link, "release", "update-manifest.mjs");
    assert.ok(
      runAsScript(pathToFileURL(join(SCRIPTS, "release", "update-manifest.mjs")).href, script),
    );
    // Without a command it must refuse; doing nothing would exit 0.
    const run = spawnSync(process.execPath, [script], { encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /usage/);
  } finally {
    unlinkSync(link); // The link alone, never what it points to.
    rmSync(base, { recursive: true, force: true });
  }
});

test("an imported module does not run", () => {
  assert.equal(runAsScript(import.meta.url, join(SCRIPTS, "refs-sync.mjs")), false);
});

test("no script compares the two paths itself", () => {
  const own = /import\.meta\.url\)?\s*===|===\s*(norm\()?(fileURLToPath\()?import\.meta\.url/;
  const found = readdirSync(SCRIPTS, { recursive: true })
    .filter((f) => f.endsWith(".mjs") && !f.endsWith("run-as-script.test.mjs"))
    .filter((f) => own.test(readFileSync(join(SCRIPTS, f), "utf8")));
  assert.deepEqual(found, []);
});
