// WHERE the SellfileCreator checkout is, and where its game art is. The sync
// scripts copy out of both and they must agree, because this repo has several
// clones side by side and SFC does too — a script that guessed a different
// default from its neighbour failed on exactly the clones where the other one
// worked.
//
// Checkout order: an explicit argument, then the in-repo checkout/link, then
// the sibling clones (`../SellfileCreator*`), newest name last-resort first.
//
// The ART is not in the checkout: SFC keeps its game artwork in a private
// asset pack outside the repository (`ico/champs`, `ico/sets`, `ico/sets/slots`
// …, the layout its old in-repo folders had). Where that pack is, SFC itself
// decides — `scripts/tooling/print-game-assets-dir.mjs` — so this asks it
// rather than re-implementing the lookup.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The checkout to read, or null when none of the candidates exists.
 *  `explicit` is the script's own CLI argument (argv[2]), when given. */
export function sfcCheckout(explicit) {
  if (explicit) return resolve(explicit);
  const inRepo = join(root, "SellfileCreator");
  if (existsSync(join(inRepo, "package.json"))) return inRepo;
  const parent = resolve(root, "..");
  const siblings = existsSync(parent)
    ? readdirSync(parent, { withFileTypes: true })
        .filter(
          (d) =>
            (d.isDirectory() || d.isSymbolicLink()) &&
            d.name.startsWith("SellfileCreator") &&
            existsSync(join(parent, d.name, "package.json")),
        )
        .map((d) => join(parent, d.name))
        .sort()
    : [];
  // `.master` is the canonical one when it is there; otherwise any clone will
  // do — the code is the same in all of them.
  return siblings.find((p) => p.endsWith(".master")) ?? siblings[0] ?? null;
}

/** SFC's asset pack root (it holds `ico/`), or null when none is configured.
 *  `explicit` is the script's own CLI argument (argv[2]), when given. */
export function sfcAssetPack(explicit) {
  if (explicit) return resolve(explicit);
  const sfc = sfcCheckout();
  const printer = sfc && join(sfc, "scripts", "tooling", "print-game-assets-dir.mjs");
  if (!printer || !existsSync(printer)) return null;
  const dir = execFileSync(process.execPath, [printer], { cwd: sfc, encoding: "utf8" }).trim();
  return dir || null;
}
