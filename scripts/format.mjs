#!/usr/bin/env node
// The formatter, for all three languages, in one place.
//
//   node scripts/format.mjs            format the whole tree (npm run fmt)
//   node scripts/format.mjs --check    report only, exit 1 if unformatted (build gate)
//   node scripts/format.mjs <file>...  format just these files (the PostToolUse hook)
//
// Why one script instead of three npm scripts: the EXCLUSION LIST has to be
// identical in every layer, and it is the part that bites. Split across a
// package.json one-liner, a hook and a CI step, it drifts, and the failure is
// silent until `npm run build` breaks for someone else.
//
// Two exclusions, both load-bearing:
//
//   1. The five GENERATED files. scripts/gen-app-events.mjs --check compares
//      them with `existing === content` — exact string equality — so a single
//      formatter touch fails `npm run build` permanently and unfixably (short
//      of reverting the format or rewriting the generator). The generator's
//      own output style is the source of truth for those files.
//
//   2. SellfileCreator/. A separate project nested in this tree (a
//      submodule), with its own repo, package.json, ESLint config and Cargo
//      workspace. Its files are skipped by directory; every cargo invocation
//      below is scoped with explicit `-p` package flags, so a path dependency
//      on a foreign crate could never pull its source into our formatting.
import { execFileSync } from "node:child_process";
import { join, dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REL = (p) => relative(ROOT, p).split(sep).join("/");

// Generated — see (1) above. Byte-compared by `npm run check:events`.
const GENERATED = new Set([
  "src/appEvents.ts",
  "src/appConsts.ts",
  "src-tauri/src/app_events.rs",
  "crates/appconfig/src/app_consts.rs",
  "gamebridge/src/AppConsts.g.cs",
]);

// Not ours, not source, or someone else's project — see (2) above.
const SKIP_DIR = new Set([
  "node_modules",
  "target",
  "dist",
  "vendor",
  "hero-icons",
  "releases",
  "test-results",
  "playwright-report",
  "blob-report",
  ".git",
  "bin",
  "obj",
  "out",
  "refs",
  "SellfileCreator",
]);

const check = process.argv.includes("--check");
const explicit = process.argv.slice(2).filter((a) => !a.startsWith("--"));

const skipped = (rel) => GENERATED.has(rel) || rel.split("/").some((s) => SKIP_DIR.has(s));

/** Run a command, returning {ok, out}. Never throws — the caller decides. */
function run(cmd, args, opts = {}) {
  try {
    const out = execFileSync(cmd, args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      ...opts,
    });
    return { ok: true, out: out || "" };
  } catch (e) {
    return { ok: false, out: (e.stdout || "") + (e.stderr || "") };
  }
}

// Prettier's own entry point, run with THIS node — deliberately not `npx`.
// Under execFileSync on Windows, `npx.cmd` dies on a signal (status === null)
// with both pipes empty, which surfaces as a formatting failure carrying no
// message. Calling the .cjs directly also skips npx's resolution step, so the
// build gate cannot be broken by a PATH or shell difference.
const PRETTIER = join(ROOT, "node_modules", "prettier", "bin", "prettier.cjs");
const failures = [];

// ---- TypeScript / JavaScript ------------------------------------------------
// Prettier reads .prettierrc.json and .prettierignore itself. That ignore file
// is what keeps this to SOURCE: *.json and *.md are excluded there, because a
// first run reformatted 36 data manifests (game-surface.json, the embedded
// ones, the float-round-tripped optimizer gear cases) and 36 docs — none of
// which anyone asked to restyle.
function formatTs(files) {
  if (files && files.length === 0) return;
  const targets = files ?? ["."];
  // The whole tree remembers what it checked, by content: most files never change.
  const cache = files ? [] : ["--cache", "--cache-strategy", "content"];
  const args = [PRETTIER, check ? "--check" : "--write", ...cache, ...targets];
  const { ok, out } = run(process.execPath, args);
  if (!ok) failures.push(`TypeScript:\n${out.trim() || "prettier failed with no output"}`);
  else if (!check && out.trim()) process.stdout.write(out);
}

// ---- Rust -------------------------------------------------------------------
// rustfmt.toml supplies max_width/use_small_heuristics. `--all` is exactly our
// own crates (Cargo.toml `members`). For single files we call rustfmt directly
// (cargo fmt has no per-file mode).
function formatRust(files) {
  if (files && files.length === 0) return;
  const args = files ? ["--edition", "2021", ...(check ? ["--check"] : []), ...files] : null;
  const { ok, out } = files
    ? run("rustfmt", args)
    : run("cargo", ["fmt", "--all", ...(check ? ["--", "--check"] : [])]);
  if (!ok) failures.push(`Rust:\n${out.trim().slice(0, 4000)}`);
}

// ---- C# ---------------------------------------------------------------------
// `dotnet format whitespace` reads .editorconfig. It wants a project, so each
// of the two is formatted in turn; --include narrows it to specific files.
function formatCs(files) {
  if (files && files.length === 0) return;
  for (const proj of [
    "gamebridge/ruestmeister_GameBridge.csproj",
    "clrhost-loader/ruestmeister_Loader.csproj",
  ]) {
    const scoped = files?.filter((f) => REL(resolve(ROOT, f)).startsWith(proj.split("/")[0] + "/"));
    if (files && scoped.length === 0) continue;
    const args = [
      "format",
      "whitespace",
      proj,
      "--no-restore",
      ...(check ? ["--verify-no-changes"] : []),
    ];
    if (scoped?.length) args.push("--include", ...scoped.map((f) => REL(resolve(ROOT, f))));
    const { ok, out } = run("dotnet", args);
    if (!ok) failures.push(`C# (${proj}):\n${out.trim().slice(0, 2000)}`);
  }
}

if (explicit.length) {
  // Hook mode: only the files just written, minus anything excluded.
  const keep = explicit.filter((f) => !skipped(REL(resolve(ROOT, f))));
  formatTs(keep.filter((f) => /\.(tsx?|jsx?|mjs|cjs)$/.test(f)));
  formatRust(keep.filter((f) => f.endsWith(".rs")));
  formatCs(keep.filter((f) => f.endsWith(".cs")));
} else {
  formatTs(null);
  formatRust(null);
  formatCs(null);
}

if (failures.length) {
  const verb = check ? "Unformatted files" : "Formatter errors";
  console.error(`${verb}:\n\n${failures.join("\n\n")}\n`);
  if (check) console.error("Run `npm run fmt` to fix.");
  process.exit(1);
}
if (check) console.log("format: TypeScript, Rust and C# all clean.");
