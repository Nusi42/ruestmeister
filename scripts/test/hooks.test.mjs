// The hooks as git and Claude Code run them (docs/git-workflow.md): the
// tracked pre-push and commit-msg hooks in throw-away repositories with
// synthetic private patterns, the command that marks the master, and the
// post-edit loader.
// Run: npm run test:scripts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { AFTER_EDIT, SHELL_TOOLS, checkoutOf, editedFile, relativeTo } from "../post-edit.mjs";
import { EDIT_HOOKS, restoreLf } from "../lib/after-edit.mjs";
import { HOOKS_DIR, LOCAL_ENV, ROLE_KEY } from "../lib/checkout-role.mjs";
import { COMMIT_IDENTITY } from "../lib/identity.mjs";
import { SESSION_KEY } from "../lib/notes.mjs";
import { PATTERNS_ENV } from "../lib/private-patterns.mjs";
import { NETWORK_URL, ROOT, ZERO_SHA, git, initRepo, withTempDir } from "./temp-repo.mjs";

/** @param {string} file */
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

test("each hook runs its script of its own checkout", () => {
  for (const [hook, call] of [
    ["pre-push", 'exec node "$(dirname "$0")/../scripts/pre-push.mjs" "$@"'],
    ["commit-msg", 'node "$(dirname "$0")/../scripts/check-commit-msg.mjs" "$1" || exit 1'],
    ["commit-msg", 'exec node "$(dirname "$0")/../scripts/check-identity.mjs" --commit'],
  ]) {
    const lines = read(path.join(HOOKS_DIR, hook)).split(/\r?\n/);
    assert.equal(lines[0], "#!/bin/sh");
    assert.ok(lines.includes(call), hook);
    // Executable for git on Linux and macOS.
    assert.match(git(ROOT, ["ls-files", "-s", `${HOOKS_DIR}/${hook}`]), /^100755 /, hook);
  }
});

test("the Claude Code post-edit hook is the stable loader, started from the session's folder", () => {
  const settings = JSON.parse(read(".claude/settings.json"));
  const [entry, ...rest] = settings.hooks.PostToolUse;
  assert.equal(rest.length, 0);
  assert.equal(entry.matcher, `Edit|Write|MultiEdit|NotebookEdit|${SHELL_TOOLS.join("|")}`);
  assert.deepEqual(
    entry.hooks.map((/** @type {{ command: string }} */ h) => h.command),
    ['node "$CLAUDE_PROJECT_DIR/scripts/post-edit.mjs"'],
  );
  for (const hook of EDIT_HOOKS) assert.ok(fs.existsSync(path.join(ROOT, "scripts", hook)), hook);
});

test("the checkout's role and a maintainer's local notes are never committed", () => {
  for (const file of [LOCAL_ENV, "CLAUDE.local.md"]) {
    assert.equal(git(ROOT, ["check-ignore", "--no-index", file]).trim(), file);
  }
});

test("npm install sets the checkout up", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.match(pkg.scripts.prepare, /^node scripts\/checkout-role\.mjs setup && /);
});

test("the post-edit hook reads the edited file from the tool call", () => {
  assert.equal(editedFile('{"tool_input":{"file_path":"C:\\\\w\\\\a.ts"}}'), "C:\\w\\a.ts");
  assert.equal(editedFile('{"tool_input":{"notebook_path":"n.ipynb"}}'), "n.ipynb");
  assert.equal(editedFile('{"tool_input":{"command":"ls"}}'), undefined);
  assert.equal(editedFile("null"), undefined);
  assert.equal(editedFile("not json"), undefined);
});

test("a per-edit hook hands a failed check back as feedback, a passed one ends clean", () => {
  const end = (/** @type {string} */ script) =>
    spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { endWithChecks } from ${JSON.stringify(
          pathToFileURL(path.join(ROOT, "scripts", "lib", "edit-hook.mjs")).href,
        )}; endWithChecks([${JSON.stringify(script)}], "failed", (out) => out && "report");`,
      ],
      { encoding: "utf8" },
    );
  const failed = end("no-such-check.mjs");
  assert.equal(failed.status, 2, failed.stderr);
  assert.equal(failed.stderr, "report");
  assert.equal(end("lib/edit-hook.mjs").status, 0);
});

test("the checkout of an edited file is the nearest folder with .git and the after-edit module", () => {
  withTempDir("ruestmeister-post-edit-", (base) => {
    const work = path.join(base, "work");
    fs.mkdirSync(path.join(work, ".git"), { recursive: true });
    fs.mkdirSync(path.join(work, "scripts", "lib"), { recursive: true });
    fs.writeFileSync(path.join(work, AFTER_EDIT), "");
    fs.mkdirSync(path.join(work, "src", "x"), { recursive: true });
    assert.equal(checkoutOf(path.join(work, "src", "x", "a.ts")), work);
    fs.mkdirSync(path.join(base, "other", ".git"), { recursive: true });
    assert.equal(checkoutOf(path.join(base, "other", "a.ts")), undefined);
    assert.equal(relativeTo(work, path.join(work, "src", "x", "a.ts")), "src/x/a.ts");
    assert.equal(relativeTo(work, path.join(base, "other", "a.ts")), undefined);
  });
});

test("the post-edit hook hands the file to the edited checkout's own code", () => {
  // The loader may come from an older checkout (the master): what runs is
  // the after-edit module of the checkout that holds the file.
  withTempDir("ruestmeister-post-edit-", (work) => {
    fs.mkdirSync(path.join(work, ".git"));
    fs.mkdirSync(path.join(work, "scripts", "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(work, AFTER_EDIT),
      // The hook's own source: the `${rel}` is ITS template, not ours.
      // eslint-disable-next-line no-template-curly-in-string -- see above
      "export const afterEdit = async (root, file, rel) => `this checkout's code: ${rel}`;\n",
    );
    fs.mkdirSync(path.join(work, "docs"));
    const file = path.join(work, "docs", "a.md");
    fs.writeFileSync(file, "x\n");
    const run = spawnSync(process.execPath, [path.join(ROOT, "scripts", "post-edit.mjs")], {
      input: JSON.stringify({ tool_input: { file_path: file } }),
      encoding: "utf8",
    });
    assert.equal(run.status, 2, run.stderr);
    assert.equal(run.stderr.trim(), "this checkout's code: docs/a.md");
  });
});

test("after a shell command, a changed file stored as LF gets its LF back", () => {
  withTempDir("ruestmeister-post-edit-", (work) => {
    initRepo(work);
    fs.writeFileSync(
      path.join(work, ".gitattributes"),
      "* text=auto eol=lf\n*.ps1 text eol=crlf\n",
    );
    const write = (/** @type {string} */ rel, /** @type {string} */ text) => {
      fs.mkdirSync(path.dirname(path.join(work, rel)), { recursive: true });
      fs.writeFileSync(path.join(work, rel), text);
    };
    write("kept.ts", "a\nb\n");
    git(work, ["add", "."]);
    git(work, ["commit", "-q", "-m", "chore: base"]);
    write("kept.ts", "a\r\nb\r\nc\r\n");
    write("new/added.ts", "x\r\n");
    write("run.ps1", "x\r\n");
    write("blob.bin", "\0\r\n");
    assert.deepEqual(restoreLf(work).sort(), ["kept.ts", "new/added.ts"]);
    assert.equal(fs.readFileSync(path.join(work, "kept.ts"), "utf8"), "a\nb\nc\n");
    assert.equal(fs.readFileSync(path.join(work, "new/added.ts"), "utf8"), "x\n");
    assert.equal(fs.readFileSync(path.join(work, "run.ps1"), "utf8"), "x\r\n");
    assert.equal(fs.readFileSync(path.join(work, "blob.bin"), "utf8"), "\0\r\n");
  });
});

test("the post-edit hook strips Claude Code's front-matter keys from a note", () => {
  withTempDir("ruestmeister-post-edit-", (work) => {
    fs.mkdirSync(path.join(work, ".git"));
    fs.cpSync(path.join(ROOT, "scripts"), path.join(work, "scripts"), {
      recursive: true,
      filter: (src) => !src.includes(`${path.sep}test`),
    });
    const file = path.join(work, "MEMORY.md");
    fs.writeFileSync(
      file,
      `---\nname: x\n${SESSION_KEY}: abc\nmetadata:\n  modified: 1\n  node_type: memory\n---\n# Memory\n`,
    );
    const run = spawnSync(process.execPath, [path.join(ROOT, "scripts", "post-edit.mjs")], {
      input: JSON.stringify({ tool_input: { file_path: file } }),
      encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(fs.readFileSync(file, "utf8"), "---\nname: x\nmetadata:\n---\n# Memory\n");
  });
});

/**
 * Runs scripts/checkout-role.mjs with `args`, the checkout role unset.
 *
 * @param {string[]} args
 */
function checkoutRoleCli(args) {
  return spawnSync(process.execPath, [path.join(ROOT, "scripts", "checkout-role.mjs"), ...args], {
    encoding: "utf8",
    env: withoutRole(process.env),
  });
}

test("guard-master marks the master and sets it up; setup sets a work folder up; both once", () => {
  withTempDir("ruestmeister-guard-", (base) => {
    const master = initRepo(path.join(base, "master"));
    const work = path.join(base, "work");
    git(base, ["clone", "-q", master, work]);
    git(work, ["remote", "set-url", "--push", "origin", "no-push-pull-from-the-master"]);
    fs.writeFileSync(path.join(master, LOCAL_ENV), `OTHER=1\n${ROLE_KEY}=plain\n`);
    const run = checkoutRoleCli(["guard-master", master]);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(
      fs.readFileSync(path.join(master, LOCAL_ENV), "utf8"),
      `OTHER=1\n${ROLE_KEY}=master\n`,
    );
    assert.match(run.stdout, /receive\.denyCurrentBranch = updateInstead/);
    assert.match(run.stdout, /is set up as master/);
    const config = (/** @type {string} */ dir, /** @type {string} */ key) =>
      git(dir, ["config", "--local", "--get", key]).trim();
    assert.equal(config(master, "core.hooksPath"), HOOKS_DIR);
    assert.equal(config(master, "receive.denyCurrentBranch"), "updateInstead");
    assert.equal(config(master, "user.email"), COMMIT_IDENTITY.email);
    assert.equal(checkoutRoleCli(["role", master]).stdout.trim(), "master");

    const setup = checkoutRoleCli(["setup", work]);
    assert.equal(setup.status, 0, setup.stderr);
    assert.match(
      setup.stdout,
      /remote\.origin\.pushurl removed \(was no-push-pull-from-the-master\)/,
    );
    assert.equal(config(work, "user.name"), COMMIT_IDENTITY.name);
    assert.equal(git(work, ["remote", "get-url", "--push", "origin"]).trim(), master);
    assert.throws(() => config(work, "receive.denyCurrentBranch"));

    // A second run changes nothing and says so by naming no setting.
    for (const dir of [master, work]) {
      const again = checkoutRoleCli(["setup", dir]);
      assert.equal(again.stdout.trim().split(/\r?\n/).length, 1, again.stdout);
    }
  });
});

/** git arguments that turn the hooks off for one command. */
const OFF = ["-c", "core.hooksPath=no-hooks"];

/**
 * `env` without a checkout role, so the repositories' own settings decide.
 *
 * @param {NodeJS.ProcessEnv} env
 */
function withoutRole(env) {
  const copy = { ...env };
  delete copy[ROLE_KEY];
  return copy;
}

/**
 * Gives the checkout at `dir` the public identity.
 *
 * @param {string} dir
 */
function setPublicIdentity(dir) {
  git(dir, ["config", "user.name", COMMIT_IDENTITY.name]);
  git(dir, ["config", "user.email", COMMIT_IDENTITY.email]);
}

/**
 * A master (taking pushes into its checked-out main), a work folder cloned
 * from it and a sibling work folder (the work folder's remote `SIBLING`),
 * all using this checkout's hooks and the public identity, and an
 * environment with a synthetic private pattern.
 *
 * @param {string} base
 */
function hookedRepos(base) {
  const patterns = path.join(base, "patterns.txt");
  fs.writeFileSync(patterns, "# synthetic\n\\bjoanne\\b\n");
  const hooks = path.join(ROOT, HOOKS_DIR);
  const master = initRepo(path.join(base, "master"));
  setPublicIdentity(master);
  git(master, OFF.concat(["commit", "-q", "--amend", "--no-edit", "--reset-author"]));
  fs.writeFileSync(path.join(master, LOCAL_ENV), `${ROLE_KEY}=master\n`);
  git(master, ["config", "core.hooksPath", hooks]);
  git(master, ["config", "receive.denyCurrentBranch", "updateInstead"]);
  const work = path.join(base, "work");
  git(base, ["clone", "-q", master, work]);
  setPublicIdentity(work);
  git(work, ["config", "core.hooksPath", hooks]);
  const sibling = path.join(base, "sibling");
  git(base, ["clone", "-q", master, sibling]);
  git(work, ["remote", "add", "SIBLING", sibling]);
  const env = { ...withoutRole(process.env), [PATTERNS_ENV]: patterns };
  /** git with the hooks on, its result unchecked. */
  const hooked = (/** @type {string} */ dir, /** @type {string[]} */ args) =>
    spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
  /** Commits a file, the hooks off. */
  const commit = (/** @type {string} */ dir, /** @type {string} */ text) => {
    fs.writeFileSync(path.join(dir, "p.txt"), text);
    git(dir, ["add", "p.txt"]);
    git(dir, ["-c", "core.hooksPath=no-hooks", "commit", "-q", "-m", "feat: p"]);
    return git(dir, ["rev-parse", "HEAD"]).trim();
  };
  /** Runs the pre-push hook as git would, with these ref lines on stdin. */
  const prePush = (
    /** @type {string} */ dir,
    /** @type {string} */ url,
    /** @type {string} */ lines,
  ) => {
    const stdin = path.join(base, "push-lines.txt");
    fs.writeFileSync(stdin, lines);
    return hooked(dir, ["hook", "run", `--to-stdin=${stdin}`, "pre-push", "--", "github", url]);
  };
  return { master, work, sibling, hooked, commit, prePush };
}

test("pre-push: a work folder's push to a sibling runs the guard on the pushed commits", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { work, sibling, hooked, commit } = hookedRepos(base);
    commit(work, "to joanne\n");
    const push = hooked(work, ["push", "SIBLING", "HEAD:refs/heads/WIN1"]);
    assert.notEqual(push.status, 0);
    assert.match(push.stderr, /added line: private pattern \S*patterns\.txt:2/);
    assert.match(push.stderr, /pre-push: private-push failed/);
    assert.equal(git(sibling, ["branch", "--list", "WIN1"]), "");
  });
});

test("pre-push: without a pattern file the guard fails in the maintainer's checkouts, not in a plain clone", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { master, work, sibling, commit } = hookedRepos(base);
    const missing = { ...withoutRole(process.env), [PATTERNS_ENV]: path.join(base, "none.txt") };
    commit(work, "w\n");
    const push = spawnSync("git", ["push", "SIBLING", "HEAD:refs/heads/WIN1"], {
      cwd: work,
      env: missing,
      encoding: "utf8",
    });
    assert.notEqual(push.status, 0);
    assert.match(
      push.stderr,
      /private: no pattern file .*The master and its work folders need one/,
    );
    assert.equal(git(sibling, ["branch", "--list", "WIN1"]), "");
    // The master's publish is held to it as well.
    const head = git(master, ["rev-parse", "HEAD"]).trim();
    const stdin = path.join(base, "main-line.txt");
    fs.writeFileSync(stdin, `refs/heads/main ${head} refs/heads/main ${ZERO_SHA}\n`);
    const publish = spawnSync(
      "git",
      ["hook", "run", `--to-stdin=${stdin}`, "pre-push", "--", "github", NETWORK_URL],
      { cwd: master, env: missing, encoding: "utf8" },
    );
    assert.equal(publish.status, 1);
    assert.match(publish.stderr, /private: no pattern file/);

    const plain = initRepo(path.join(base, "plain"));
    git(plain, ["config", "core.hooksPath", path.join(ROOT, HOOKS_DIR)]);
    const sha = git(plain, ["rev-parse", "HEAD"]).trim();
    fs.writeFileSync(stdin, `refs/heads/main ${sha} refs/heads/main ${ZERO_SHA}\n`);
    const run = spawnSync(
      "git",
      ["hook", "run", `--to-stdin=${stdin}`, "pre-push", "--", "origin", NETWORK_URL],
      { cwd: plain, env: missing, encoding: "utf8" },
    );
    assert.match(run.stdout + run.stderr, /a plain clone, nothing to check/);
    assert.doesNotMatch(run.stderr, /private-push failed/);
  });
});

test("pre-push: a merge commit never reaches a sibling, so never the master", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { work, sibling, hooked } = hookedRepos(base);
    const off = ["-c", "core.hooksPath=no-hooks"];
    git(work, ["switch", "-q", "-c", "side"]);
    fs.writeFileSync(path.join(work, "s.txt"), "side\n");
    git(work, ["add", "s.txt"]);
    git(work, [...off, "commit", "-q", "-m", "feat: side"]);
    git(work, ["switch", "-q", "main"]);
    fs.writeFileSync(path.join(work, "m.txt"), "main\n");
    git(work, ["add", "m.txt"]);
    git(work, [...off, "commit", "-q", "-m", "feat: main"]);
    git(work, [...off, "merge", "-q", "--no-ff", "-m", "Merge the side", "side"]);
    const push = hooked(work, ["push", "SIBLING", "HEAD:refs/heads/WIN1"]);
    assert.notEqual(push.status, 0);
    assert.match(push.stderr, /^merge commit [0-9a-f]+ Merge the side$/m);
    assert.match(push.stderr, /pre-push: linear failed/);
    assert.equal(git(sibling, ["branch", "--list", "WIN1"]), "");
  });
});

test("pre-push: a work folder never pushes to a network remote", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { master, work, prePush } = hookedRepos(base);
    const head = git(work, ["rev-parse", "HEAD"]).trim();
    const run = prePush(work, NETWORK_URL, `refs/heads/main ${head} refs/heads/main ${ZERO_SHA}\n`);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /a work folder pushes only to the master's main or a sibling/);
    assert.ok(run.stderr.includes(`push github main`));
    assert.ok(run.stderr.includes(path.basename(master)));
  });
});

test("pre-push: the master pushes any branch to a local path", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { master, sibling, hooked } = hookedRepos(base);
    const push = hooked(master, ["push", sibling, "main:refs/heads/from-master"]);
    assert.equal(push.status, 0, push.stderr);
    assert.doesNotMatch(push.stdout + push.stderr, /check-full|check:full/);
    assert.notEqual(git(sibling, ["branch", "--list", "from-master"]), "");
  });
});

test("pre-push: a work folder pushes main into the master by fast-forward, nothing else", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { master, work, hooked, commit } = hookedRepos(base);
    const sha = commit(work, "w\n");
    const push = hooked(work, ["push", "origin", "main"]);
    assert.equal(push.status, 0, push.stderr);
    assert.doesNotMatch(push.stdout + push.stderr, /check-full|check:full/);
    assert.equal(git(master, ["rev-parse", "main"]).trim(), sha);
    // updateInstead moved the master's files with its main.
    assert.equal(fs.readFileSync(path.join(master, "p.txt"), "utf8"), "w\n");

    const other = hooked(work, ["push", "origin", "main:refs/heads/WIN1"]);
    assert.notEqual(other.status, 0);
    assert.match(other.stderr, /the master takes only main/);
    assert.equal(git(master, ["branch", "--list", "WIN1"]), "");

    // The master moved on; the work folder's rewrite is no fast-forward.
    commit(master, "m\n");
    git(work, ["reset", "-q", "--hard", "HEAD~1"]);
    commit(work, "x\n");
    const forced = hooked(work, ["push", "--force", "origin", "main"]);
    assert.notEqual(forced.status, 0);
    assert.match(forced.stderr, /moves only by fast-forward/);
    assert.equal(fs.readFileSync(path.join(master, "p.txt"), "utf8"), "m\n");
  });
});

test("pre-push: the master publishes only main, the guard checks what it pushes, no test runs", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { master, commit, prePush } = hookedRepos(base);
    const head = git(master, ["rev-parse", "HEAD"]).trim();
    const other = prePush(master, NETWORK_URL, `refs/heads/x ${head} refs/heads/x ${ZERO_SHA}\n`);
    assert.equal(other.status, 1);
    assert.match(other.stderr, /the master publishes only main and release tags/);

    const clean = prePush(
      master,
      NETWORK_URL,
      `refs/heads/main ${head} refs/heads/main ${ZERO_SHA}\n`,
    );
    // git hands a hook's output to stderr.
    const said = clean.stdout + clean.stderr;
    assert.match(said, /private: clean \(pushed commits\)/);
    assert.match(said, /linear: no merge commits to push/);
    assert.match(said, /private: clean \(tracked files\)/);
    assert.equal(clean.status, 0, said);
    assert.doesNotMatch(said, /check-full|check:full/);

    const sha = commit(master, "to Joanne\n");
    const main = prePush(
      master,
      NETWORK_URL,
      `refs/heads/main ${sha} refs/heads/main ${ZERO_SHA}\n`,
    );
    assert.equal(main.status, 1);
    assert.match(main.stderr, /added line: private pattern \S*patterns\.txt:2/);
    assert.ok(!main.stderr.toLowerCase().includes("joanne"), "a finding never shows the value");
    assert.match(main.stderr, /pre-push: private-push failed/);
  });
});

test("commit-msg: the master and a work folder commit only under the public identity", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { master, work, hooked } = hookedRepos(base);
    for (const dir of [master, work]) {
      fs.writeFileSync(path.join(dir, "c.txt"), "c\n");
      git(dir, ["add", "c.txt"]);
      const own = hooked(dir, ["commit", "-q", "-m", "feat: c"]);
      assert.equal(own.status, 0, own.stderr);

      fs.writeFileSync(path.join(dir, "c.txt"), "d\n");
      git(dir, ["add", "c.txt"]);
      const author = hooked(dir, [
        "commit",
        "-q",
        "--author",
        "Sam <sam@example.net>",
        "-m",
        "feat: d",
      ]);
      assert.notEqual(author.status, 0);
      assert.match(author.stderr, /this commit: the author is not the public identity/);
      assert.ok(!author.stderr.includes("sam@example.net"), "a finding never shows the value");

      const committer = hooked(dir, [
        "-c",
        "user.email=sam@example.net",
        "commit",
        "-q",
        "-m",
        "feat: d",
      ]);
      assert.notEqual(committer.status, 0);
      assert.match(committer.stderr, /this commit: the committer is not the public identity/);
      assert.equal(git(dir, ["log", "-1", "--format=%s"]).trim(), "feat: c");
    }
  });
});

test("commit-msg: a plain clone commits under its own name", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const plain = initRepo(path.join(base, "plain"));
    git(plain, ["config", "core.hooksPath", path.join(ROOT, HOOKS_DIR)]);
    fs.writeFileSync(path.join(plain, "c.txt"), "c\n");
    git(plain, ["add", "c.txt"]);
    const run = spawnSync("git", ["commit", "-q", "-m", "feat: c"], {
      cwd: plain,
      env: withoutRole(process.env),
      encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
  });
});

test("pre-push: a commit under another identity never reaches a sibling or the public remote", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { master, work, sibling, hooked, prePush } = hookedRepos(base);
    fs.writeFileSync(path.join(work, "o.txt"), "o\n");
    git(work, ["add", "o.txt"]);
    git(work, [...OFF, "commit", "-q", "--author", "Sam <sam@example.net>", "-m", "feat: o"]);
    const push = hooked(work, ["push", "SIBLING", "HEAD:refs/heads/WIN1"]);
    assert.notEqual(push.status, 0);
    assert.match(push.stderr, /^[0-9a-f]+: the author is not the public identity$/m);
    assert.match(push.stderr, /pre-push: identity failed/);
    assert.equal(git(sibling, ["branch", "--list", "WIN1"]), "");

    fs.writeFileSync(path.join(master, "o.txt"), "o\n");
    git(master, ["add", "o.txt"]);
    git(master, [...OFF, "-c", "user.name=Sam", "commit", "-q", "-m", "feat: o"]);
    const sha = git(master, ["rev-parse", "HEAD"]).trim();
    const publish = prePush(
      master,
      NETWORK_URL,
      `refs/heads/main ${sha} refs/heads/main ${ZERO_SHA}\n`,
    );
    assert.equal(publish.status, 1);
    assert.match(publish.stderr, /: the committer is not the public identity$/m);
    assert.match(publish.stderr, /pre-push: identity failed/);
  });
});

test("pre-push: what the master publishes is checked even when a work folder's branch holds it", () => {
  // The master tracks its work folders; a main fast-forwarded to a fetched
  // branch adds nothing to the public remote's own branches.
  withTempDir("ruestmeister-hooks-", (base) => {
    const { master, work, commit, prePush } = hookedRepos(base);
    const start = git(master, ["rev-parse", "HEAD"]).trim();
    git(master, ["remote", "add", "github", NETWORK_URL]);
    git(master, ["update-ref", "refs/remotes/github/main", start]);
    const sha = commit(work, "to joanne\n");
    git(master, ["remote", "add", "WIN1", work]);
    git(master, ["fetch", "-q", "WIN1"]);
    git(master, ["merge", "-q", "--ff-only", "WIN1/main"]);
    const run = prePush(master, NETWORK_URL, `refs/heads/main ${sha} refs/heads/main ${start}\n`);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /added line: private pattern \S*patterns\.txt:2/);
  });
});

test("commit-msg: a message that breaks the rule is refused in every checkout", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { work, hooked } = hookedRepos(base);
    const plain = initRepo(path.join(base, "plain"));
    git(plain, ["config", "core.hooksPath", path.join(ROOT, HOOKS_DIR)]);
    for (const dir of [work, plain]) {
      fs.writeFileSync(path.join(dir, "m.txt"), "m\n");
      git(dir, ["add", "m.txt"]);
      const bad = hooked(dir, ["commit", "-q", "-m", "Fixed the thing"]);
      assert.notEqual(bad.status, 0);
      assert.match(bad.stderr, /commit message: the subject must read/);
      const good = hooked(dir, ["commit", "-q", "-m", "fix(ui): keep the thing"]);
      assert.equal(good.status, 0, good.stderr);
    }
  });
});

test("pre-push: a message that breaks the rule never reaches a sibling, so never the master", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { work, sibling, hooked } = hookedRepos(base);
    fs.writeFileSync(path.join(work, "m.txt"), "m\n");
    git(work, ["add", "m.txt"]);
    git(work, [...OFF, "commit", "-q", "-m", "Fixed the thing"]);
    const push = hooked(work, ["push", "SIBLING", "HEAD:refs/heads/WIN1"]);
    assert.notEqual(push.status, 0);
    assert.match(push.stderr, /^commit message: [0-9a-f]+: the subject must read/m);
    assert.match(push.stderr, /pre-push: messages failed/);
    assert.equal(git(sibling, ["branch", "--list", "WIN1"]), "");
  });
});

test("pre-push: a merge made before the rule may travel again, as a rewritten history does", () => {
  withTempDir("ruestmeister-hooks-", (base) => {
    const { master, prePush } = hookedRepos(base);
    const start = git(master, ["rev-parse", "HEAD"]).trim();
    const merge = (/** @type {string} */ date) => {
      const env = { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
      const run = (/** @type {string[]} */ args) =>
        spawnSync("git", [...OFF, ...args], { cwd: master, env, encoding: "utf8" });
      run(["switch", "-q", "-C", "side", start]);
      // A file of its own per merge, so the second one does not conflict.
      const file = `s-${date.slice(0, 10)}.txt`;
      fs.writeFileSync(path.join(master, file), "side\n");
      run(["add", file]);
      run(["commit", "-q", "-m", "feat: side"]);
      run(["switch", "-q", "main"]);
      assert.equal(run(["merge", "-q", "--no-ff", "-m", "Merge the side", "side"]).status, 0);
      return git(master, ["rev-parse", "HEAD"]).trim();
    };
    const old = merge("2026-10-01T12:00:00Z");
    const ok = prePush(master, NETWORK_URL, `refs/heads/main ${old} refs/heads/main ${ZERO_SHA}\n`);
    assert.match(ok.stdout + ok.stderr, /linear: no merge commits to push/);
    assert.equal(ok.status, 0, ok.stderr);

    const fresh = merge("2026-11-01T12:00:00Z");
    const refused = prePush(
      master,
      NETWORK_URL,
      `refs/heads/main ${fresh} refs/heads/main ${ZERO_SHA}\n`,
    );
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /^merge commit [0-9a-f]+ Merge the side$/m);
    assert.equal(refused.stderr.match(/^merge commit /gm)?.length, 1);
  });
});
