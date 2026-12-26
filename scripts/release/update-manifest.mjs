#!/usr/bin/env node
// What an installed app reads to find a newer version (docs/releasing.md,
// "Updates"): the signature of the installer and `latest.json`.
//
//   node scripts/release/update-manifest.mjs key
//       the signing key is on this machine and is the one the app trusts
//   node scripts/release/update-manifest.mjs verify <installer> <version> [<owner/repo>]
//       <installer>.sig is ours, for these bytes and this version, and the
//       app looks for updates in that repository
//   node scripts/release/update-manifest.mjs write <installer> <version> <owner/repo> <notes file> <out>
//       verifies, then writes latest.json
//
// A signature is minisign's: Ed25519 over the BLAKE2b hash of the file, and a
// second one over the first and the trusted comment, where `tauri build` puts
// the version. The app checks the same two before it installs anything.
import { createHash, createPublicKey, verify as edVerify } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runAsScript } from "../lib/run-as-script.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
/** The signing key, outside every repository; `.pub` beside it. */
export const KEY_FILE = join(homedir(), ".config", "ruestmeister", "updater.key");
/** DER head of a raw Ed25519 public key (SubjectPublicKeyInfo). */
const ED25519_DER = Buffer.from("302a300506032b6570032100", "hex");

const text = (b64) => Buffer.from(b64.trim(), "base64").toString("utf8");
const line = (s, i) => Buffer.from(s.split(/\r?\n/)[i] ?? "", "base64");

const updaterConf = () =>
  JSON.parse(readFileSync(join(ROOT, "src-tauri", "tauri.conf.json"), "utf8")).plugins?.updater ??
  {};
/** The public key the app is built with ("" until one is made). */
export const trustedKey = () => updaterConf().pubkey?.trim() ?? "";

/** Null where `signature` (a `.sig` file's text) is `pubkey`'s for `data` and
 *  `version`, else what is wrong with it. */
export function whatIsWrong(data, signature, pubkey, version) {
  if (!pubkey) return "the app has no public key (tauri.conf.json, plugins.updater.pubkey)";
  const key = line(text(pubkey), 1);
  const lines = text(signature);
  const sig = line(lines, 1);
  if (key.length !== 42 || sig.length !== 74) return "not a minisign key and signature";
  if (!key.subarray(2, 10).equals(sig.subarray(2, 10))) return "signed with another key";
  const publicKey = createPublicKey({
    key: Buffer.concat([ED25519_DER, key.subarray(10)]),
    format: "der",
    type: "spki",
  });
  const hash = createHash("blake2b512").update(data).digest();
  const mark = sig.subarray(10);
  if (!edVerify(null, hash, publicKey, mark)) return "the signature is not for these bytes";
  const comment = (lines.split(/\r?\n/)[2] ?? "").replace(/^trusted comment: /, "");
  if (!edVerify(null, Buffer.concat([mark, Buffer.from(comment)]), publicKey, line(lines, 3)))
    return "the signed comment was changed";
  const signedFor = comment.split("\t").find((f) => f.startsWith("version:"));
  if (signedFor !== `version:${version}`)
    return `signed for ${signedFor?.slice("version:".length) ?? "no version"}, not ${version}`;
  return null;
}

/** `latest.json`, as tauri-plugin-updater reads it. */
export const manifestOf = ({ version, repo, installer, signature, notes, date }) => ({
  version,
  notes,
  pub_date: date,
  platforms: {
    "windows-x86_64": {
      signature: signature.trim(),
      url: `https://github.com/${repo}/releases/download/v${version}/${installer}`,
    },
  },
});

function verified(installer, version) {
  const sigFile = `${installer}.sig`;
  if (!existsSync(sigFile)) throw new Error(`${basename(sigFile)} is missing`);
  const signature = readFileSync(sigFile, "utf8");
  const wrong = whatIsWrong(readFileSync(installer), signature, trustedKey(), version);
  if (wrong) throw new Error(`${basename(sigFile)}: ${wrong}`);
  return signature;
}

function main([what, ...args]) {
  if (what === "key") {
    const pubkey = trustedKey();
    if (!pubkey) throw new Error("no updater key yet: see docs/releasing.md, “Updates”");
    for (const f of [KEY_FILE, `${KEY_FILE}.pub`])
      if (!existsSync(f)) throw new Error(`the updater key is not on this machine: ${f}`);
    if (readFileSync(`${KEY_FILE}.pub`, "utf8").trim() !== pubkey)
      throw new Error("the updater key here is not the one installed apps trust");
    console.log("updater key: here, and the one the app trusts");
  } else if (what === "verify" && (args.length === 2 || args.length === 3)) {
    verified(args[0], args[1]);
    const from = args[2] && `https://github.com/${args[2]}/releases/latest/download/latest.json`;
    if (from && !updaterConf().endpoints?.includes(from))
      throw new Error(`the app does not look for updates in ${args[2]} (tauri.conf.json)`);
    console.log(`${basename(args[0])}.sig: ours, for ${args[1]}`);
  } else if (what === "write" && args.length === 5) {
    const [installer, version, repo, notesFile, out] = args;
    const manifest = manifestOf({
      version,
      repo,
      installer: basename(installer),
      signature: verified(installer, version),
      notes: readFileSync(notesFile, "utf8"),
      date: new Date().toISOString(),
    });
    writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`wrote ${basename(out)} for ${version}`);
  } else throw new Error("usage: update-manifest.mjs key | verify … | write … (see its head)");
}

if (runAsScript(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`update-manifest: ${e.message}`);
    process.exit(1);
  }
}
