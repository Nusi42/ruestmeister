import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { GAME_REFS, syncRefs } from "../refs-sync.mjs";

test("the game's libraries are copied, refreshed, and named where they are absent", () => {
  const base = mkdtempSync(join(tmpdir(), "ruestmeister-refs-"));
  try {
    const [interop, refs] = [join(base, "interop"), join(base, "refs")];
    assert.deepEqual(syncRefs(interop, refs, true), { changed: [], absent: GAME_REFS });
    mkdirSync(interop);
    for (const name of GAME_REFS) writeFileSync(join(interop, name), "1");
    assert.deepEqual(syncRefs(interop, refs, true), { changed: GAME_REFS, absent: [] });
    writeFileSync(join(interop, GAME_REFS[0]), "2");
    assert.deepEqual(syncRefs(interop, refs, true).changed, [], "--missing leaves what is there");
    assert.deepEqual(syncRefs(interop, refs, false).changed, [GAME_REFS[0]]);
    assert.equal(readFileSync(join(refs, GAME_REFS[0]), "utf8"), "2");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("the list is what the plugin's project compiles against", () => {
  const project = resolve(import.meta.dirname, "../../gamebridge/ruestmeister_GameBridge.csproj");
  const named = [...readFileSync(project, "utf8").matchAll(/refs\\([^<]+\.dll)/g)].map((m) => m[1]);
  const game = named.filter((n) => /^(Il2Cpp(?!Interop)|UnityEngine)/.test(n));
  assert.deepEqual([...GAME_REFS].sort(), game.sort());
});
