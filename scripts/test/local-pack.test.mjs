import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { localPackDir, localPackDirs, localPackPlugin, PACK_ENV } from "../lib/local-pack.mjs";

function withTemp(run) {
  const base = mkdtempSync(join(tmpdir(), "ruestmeister-pack-"));
  try {
    return run(base);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test("the variable, then the user's file, then the checkout's own folder", () =>
  withTemp((base) => {
    const [a, b, own] = ["a", "b", "own"].map((d) => join(base, d));
    for (const d of [a, b, own]) mkdirSync(d);
    const file = join(base, "dir.txt");
    assert.equal(localPackDir({}, file, own), own);
    writeFileSync(file, `# mine\r\n${b}\r\n`);
    assert.equal(localPackDir({}, file, own), resolve(b));
    assert.equal(localPackDir({ [PACK_ENV]: a }, file, own), resolve(a));
    assert.equal(localPackDir({ [PACK_ENV]: "" }, file, own), null, "empty: build without one");
    assert.equal(localPackDir({}, join(base, "none"), join(base, "none")), null);
  }));

test("several folders: pictures from the first", () =>
  withTemp((base) => {
    const [art, mine] = ["art-pack", "mine"].map((d) => join(base, d));
    mkdirSync(art);
    mkdirSync(mine);
    const file = join(base, "dirs.txt");
    writeFileSync(file, `${art}\n# more\n${mine}\n`);
    assert.deepEqual(localPackDirs({}, file, base), [resolve(art), resolve(mine)]);
    const env = { [PACK_ENV]: `${mine};${art}` };
    assert.deepEqual(localPackDirs(env, file, base), [resolve(mine), resolve(art)]);
    assert.equal(localPackDir(env, file, base), resolve(mine));
  }));

test("a named pack that is not there is an error, never a build without pictures", () =>
  withTemp((base) => {
    assert.throws(() => localPackDir({ [PACK_ENV]: join(base, "gone") }), /not there/);
  }));

test("the module hands out what the pack holds, and nothing without one", () =>
  withTemp((base) => {
    const had = process.env[PACK_ENV];
    try {
      mkdirSync(join(base, "art", "sets"), { recursive: true });
      writeFileSync(join(base, "art", "sets", "5.webp"), "");
      writeFileSync(join(base, "art", "sets", "notes.txt"), "");
      const source = (dir) => {
        process.env[PACK_ENV] = dir;
        const plugin = localPackPlugin();
        return plugin.load(plugin.resolveId("virtual:local-pack"));
      };
      const full = source(base);
      assert.match(full, /^import i0 from ".*\/art\/sets\/5\.webp\?url";/);
      assert.match(full, /"sets":\{"5":i0\}/);
      assert.match(source("placeholder"), /art-names\.json/);
      assert.match(source(""), /"sets":\{\}[\s\S]*slotGlyphs = null/);
    } finally {
      if (had === undefined) delete process.env[PACK_ENV];
      else process.env[PACK_ENV] = had;
    }
  }));
