#!/usr/bin/env node
// Skill-icon naming discovery — READ-ONLY. The game client renders champion
// skill icons, so the sprites exist under SOME naming convention (e.g. "s1_<heroId>").
// This searches the live client's assets for candidate patterns around a known
// champion and validates hits via /icon-by-name. Once the convention is
// confirmed: add it to shared/game-surface.json (icons section) and the icon
// command resolves skill art via /icon-by-name — no C# plugin change needed.
//
//   node scripts/find-skill-icons.mjs [--hero 2006] [--port N]
//
// Run while the game is up (any screen).

import { bridgeFetch, bridgePort } from "./bridge-port.mjs";

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};
const PORT = bridgePort();
const BASE = `http://localhost:${PORT}`;
const get = (u) => bridgeFetch(BASE + u).then((r) => r.json());

async function main() {
  try {
    await get("/status");
  } catch {
    console.error(`bridge unreachable on :${PORT} — start the game first`);
    process.exitCode = 1;
    return;
  }

  let hero = Number(arg("hero", "0"));
  if (!hero) {
    const roster = await get("/champions").catch(() => null);
    hero = roster?.champions?.find((c) => (c.level ?? 0) >= 50)?.typeId ?? 0;
  }
  if (!hero) {
    console.error("no hero id — pass --hero <typeId>");
    process.exitCode = 1;
    return;
  }
  const base = Math.floor(hero / 10);
  console.log(`hero ${hero} (base ${base}) — searching sprite names…`);

  // Broad pattern sweeps first: if the convention is s1_*, one query shows it.
  const queries = [
    "s1_",
    `_${hero}`,
    `_${base}`,
    `${base * 100 + 1}`, // skill type id of A1
    "skillicon",
    "skill_",
  ];
  const seen = new Set();
  for (const q of queries) {
    try {
      const r = await get(`/assets?type=Sprite&q=${encodeURIComponent(q)}&limit=30`);
      const names = (r.assets ?? []).map((a) => (typeof a === "string" ? a : a.name));
      console.log(`q='${q}': ${names.length ? names.join(", ").slice(0, 500) : "(none)"}`);
      names.forEach((n) => seen.add(n));
    } catch (e) {
      console.log(`q='${q}': error ${String(e).slice(0, 80)}`);
    }
  }

  // Directed candidates for A1..A5, validated via /icon-by-name.
  const candidates = [];
  for (let n = 1; n <= 5; n++) {
    candidates.push(
      `s${n}_${hero}`,
      `s${n}_${base}`,
      `s${n}_${base * 10}`,
      `skill_${base * 100 + n}`,
      `${base * 100 + n}`,
    );
  }
  console.log("\n--- /icon-by-name validation ---");
  for (const name of candidates) {
    try {
      const r = await get(`/icon-by-name?name=${encodeURIComponent(name)}`);
      if (r.png) console.log(`HIT: '${name}' → PNG (${r.png.length} b64 chars)`);
    } catch {
      /* miss */
    }
  }
  console.log(
    "\nIf a pattern hit: add it to shared/game-surface.json (icons section) and " +
      "wire the skill-kind fallback in the icon command via /icon-by-name.",
  );
}

main();
