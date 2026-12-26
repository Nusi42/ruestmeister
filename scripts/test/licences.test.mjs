import assert from "node:assert/strict";
import { test } from "node:test";
import { fine } from "../check-licences.mjs";

test("a choice needs one licence that is fine, a sum needs all", () => {
  for (const ok of ["MIT", "GPL-3.0 OR MIT", "MIT/Apache-2.0", "(MIT OR X) AND Unicode-3.0"])
    assert.ok(fine(ok), ok);
  for (const no of ["GPL-3.0-only", "AGPL-3.0-or-later", "MIT AND GPL-3.0", "(X OR Y) AND MIT", ""])
    assert.ok(!fine(no), no);
  assert.ok(!fine(undefined), "none named");
});
