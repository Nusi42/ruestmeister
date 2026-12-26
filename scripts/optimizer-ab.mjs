#!/usr/bin/env node
// Deterministic A/B of two optimizer builds over frozen cases — the
// measurement for a busy machine, where wall clock AND cpu time measure the
// neighbours (docs/reference/optimizer-performance.md, "Measuring on a busy machine").
//
//   node scripts/optimizer-ab.mjs <base bench_case.exe> <new bench_case.exe> <case.json>... [--checks=N] [--seed=S]
//
// Each case runs single-threaded with a fixed bound-check budget
// (`checks=`, default 200M) and the seed/wave stage OFF
// (RUESTMEISTER_SEED_BUDGET=0, or `--seed=S` seconds), so a run is a pure
// function of the binary and the case. Per case and binary it prints the
// coverage reached at that budget, the leaves, the best score, and the
// per-check cost proxies `bench_case stats=on` counts (direction evals and
// profile point scans) — a change that buys coverage by making each check
// dearer shows up there, not in a stopwatch.
//
// Produce the base binary from the committed solver in a throwaway
// worktree, so the working copy is never overwritten:
//   git worktree add ../ab-base HEAD
//   cargo build --manifest-path ../ab-base/Cargo.toml -p optimizer --release --example bench_case
//   (base = ../ab-base/target/release/examples/bench_case.exe; then git worktree remove ../ab-base)

import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const [base, next, ...cases] = args.filter((a) => !a.startsWith("--"));
if (!base || !next || cases.length === 0) {
  console.error(
    "usage: optimizer-ab.mjs <base.exe> <new.exe> <case.json>... [--checks=N] [--seed=S]",
  );
  process.exit(2);
}
const checks = opt("checks", "200000000");
const env = { ...process.env, RUESTMEISTER_SEED_BUDGET: opt("seed", "0") };

const eng = (s) => {
  const m = /^([\d.]+)([kMG]?)$/.exec(s);
  return m ? Number(m[1]) * { "": 1, k: 1e3, M: 1e6, G: 1e9 }[m[2]] : 0;
};

function run(exe, file) {
  const r = spawnSync(exe, [file, "threads=1", `checks=${checks}`, "cap=100000", "stats=on"], {
    env,
    encoding: "utf8",
    maxBuffer: 64 << 20,
  });
  const out = r.stdout ?? "";
  const line = out.split("\n").find((l) => l.includes("run 1:"));
  if (line == null) {
    const why = (r.stderr ?? "").trim().split("\n").slice(-3).join("\n");
    console.error(`${exe} ${file}: no run reported\n${why}`);
    process.exit(1);
  }
  const covered = /CAPPED at ([\d.]+)% covered/.exec(line)?.[1];
  const res = {
    covered: covered == null ? 100 : Number(covered),
    checked: Number(/(\d+) checked/.exec(line)?.[1] ?? 0),
    leaves: Number(/(\d+) evaluated/.exec(line)?.[1] ?? 0),
    best: Number(/top scores: (-?[\d.]+)/.exec(out)?.[1] ?? NaN),
    direvals: 0,
    profpts: 0,
  };
  // The per-depth table: the last two columns are direvals and profpts.
  for (const l of out.split("\n")) {
    const cols = l.trim().split(/\s+/);
    if (cols.length === 10 && /^\d$/.test(cols[0])) {
      res.direvals += eng(cols[8]);
      res.profpts += eng(cols[9]);
    }
  }
  return res;
}

const fmt = (v) =>
  v >= 1e9 ? `${(v / 1e9).toFixed(2)}G` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : `${v}`;
console.log(
  `checks=${checks} · RUESTMEISTER_SEED_BUDGET=${env.RUESTMEISTER_SEED_BUDGET} · threads=1`,
);
console.log("case | covered base→new (×) | leaves | best base / new | direvals | profpts");
for (const file of cases) {
  const a = run(base, file);
  const b = run(next, file);
  const name = file.replace(/^.*[\\/]/, "").replace(/\.json$/, "");
  const gain = a.covered > 0 ? (b.covered / a.covered).toFixed(2) : "-";
  const same = Math.abs(a.best - b.best) < 1e-6 ? "same" : `${a.best} / ${b.best}`;
  console.log(
    `${name} | ${a.covered}%→${b.covered}% (${gain}×) | ${a.leaves}→${b.leaves} | ${same} | ` +
      `${fmt(a.direvals)}→${fmt(b.direvals)} | ${fmt(a.profpts)}→${fmt(b.profpts)}`,
  );
}
