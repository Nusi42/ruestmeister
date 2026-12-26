#!/usr/bin/env node
// Everything the app links or bundles may be shipped with it: each third-party
// crate and npm package offers a licence that asks for its notice and no more
// (`npm run gen:notices` writes them). A new dependency under any other is
// found here, before it is built upon. Packages that only build or test the
// app ship nothing and are not asked.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runAsScript } from "./lib/run-as-script.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FINE = new Set([
  "0BSD",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSL-1.0",
  "CC0-1.0",
  "ISC",
  "MIT",
  "MIT-0",
  // File by file: a changed file of theirs would be published, the app not.
  "MPL-2.0",
  "Unicode-3.0",
  "Unlicense",
  "Zlib",
]);

/** Whether an SPDX expression leaves a way that is all `FINE`. `/` is the old
 *  crates.io spelling of OR. */
export function fine(expression) {
  const words = (expression ?? "")
    .replaceAll("/", " OR ")
    .replace(/[()]/g, " $& ")
    .split(/\s+/)
    .filter(Boolean);
  let i = 0;
  const one = () => {
    if (words[i] === "(") {
      i += 1;
      const inner = any();
      i += 1;
      return inner;
    }
    const known = FINE.has(words[i]);
    i += 1;
    return known;
  };
  const all = () => {
    let ok = one();
    while (words[i] === "AND") {
      i += 1;
      ok = one() && ok;
    }
    return ok;
  };
  const any = () => {
    let ok = all();
    while (words[i] === "OR") {
      i += 1;
      ok = all() || ok;
    }
    return ok;
  };
  return words.length > 0 && any() && i === words.length;
}

function crates() {
  const args = ["metadata", "--format-version", "1", "--locked"];
  const out = execFileSync("cargo", [...args, "--filter-platform", "x86_64-pc-windows-msvc"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  // A crate without a source is this repository's or a submodule's.
  return JSON.parse(out)
    .packages.filter((p) => p.source)
    .map((p) => ({ name: `${p.name} ${p.version} (crate)`, license: p.license }));
}

function packages() {
  const lock = JSON.parse(readFileSync(`${ROOT}/package-lock.json`, "utf8"));
  return Object.entries(lock.packages)
    .filter(([at, p]) => at && !p.dev && !p.link)
    .map(([at, p]) => ({
      name: `${at.replace(/.*node_modules\//, "")} ${p.version} (npm)`,
      license: p.license,
    }));
}

if (runAsScript(import.meta.url)) {
  const all = [...crates(), ...packages()];
  const bad = all.filter((p) => !fine(p.license));
  for (const p of bad) console.error(`  ${p.name}: ${p.license ?? "names no licence"}`);
  if (bad.length) {
    console.error(`check:licences: ${bad.length} dependencies the app may not simply ship`);
    process.exit(1);
  }
  console.log(`check:licences: ok, ${all.length} dependencies ship with their notice alone`);
}
