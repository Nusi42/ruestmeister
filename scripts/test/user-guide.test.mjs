// The user guide's builder (scripts/lib/user-guide.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";

import { fillGuide, manualMarkdown, wrap } from "../lib/user-guide.mjs";

test("a tab, its sections and their paragraphs become headings and a list", () => {
  const say = (line, bold) => line.replace("{x}", bold ? "**Play**" : "Play");
  const md = manualMarkdown(
    [
      {
        label: "Run",
        groups: [{ lines: ["{x} starts."] }, { heading: "Then {x}", lines: ["a", "b"] }],
      },
    ],
    say,
  );
  assert.equal(md, "### Run\n\n- **Play** starts.\n\n#### Then Play\n\n- a\n- b");
});

test("no wrapped line starts with what would open a block", () => {
  for (let pad = 60; pad < 80; pad++)
    for (const sign of ["-", "+", "12.", "|", "#"]) {
      const lines = wrap(`${"x".repeat(pad)} ${sign} more words follow here`, "- ", "  ").split(
        "\n",
      );
      for (const line of lines.slice(1)) assert.notEqual(line.trim().split(" ")[0], sign);
    }
});

test("every manual stands in the guide once, and the source's note does not", () => {
  const source = "<!-- source: edit here -->\n\n# App\n\n<!-- manual: farm -->\n";
  assert.equal(fillGuide(source, { farm: "F" }), "# App\n\nF\n");
  assert.throws(() => fillGuide(source, {}), /no manual "farm"/);
  assert.throws(() => fillGuide(source, { farm: "F", gear: "G" }), /gear/);
  assert.throws(() => fillGuide(`${source}<!-- manual: farm -->\n`, { farm: "F" }), /twice/);
});

test("a translation keeps the English skeleton", async () => {
  const { skeleton, skeletonDiff } = await import("../lib/user-guide.mjs");
  const en = skeleton("# A\n\n## B\n\n<!-- manual: farm -->\n\n```\n# not a heading\n```\n");
  assert.deepEqual(en, ["#", "##", "manual:farm"]);
  assert.equal(skeletonDiff(en, skeleton("# X\n\n## Y\n\n<!-- manual: farm -->\n")), null);
  assert.match(skeletonDiff(en, skeleton("# X\n\n<!-- manual: farm -->\n")), /item 2/);
});
