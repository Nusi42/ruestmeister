import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { manifestOf, whatIsWrong } from "../release/update-manifest.mjs";

/** A minisign key pair and its `.sig` files, as the Tauri CLI writes them. */
function signer(id = "ABCDEFGH") {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const b64 = (...parts) => Buffer.concat(parts.map((p) => Buffer.from(p))).toString("base64");
  return {
    pub: b64(`untrusted comment: key\n${b64("Ed", id, raw)}\n`),
    sig(data, comment) {
      const mark = sign(null, createHash("blake2b512").update(data).digest(), privateKey);
      const all = sign(null, Buffer.concat([mark, Buffer.from(comment)]), privateKey);
      return b64(
        `untrusted comment: s\n${b64("ED", id, mark)}\ntrusted comment: ${comment}\n${b64(all)}\n`,
      );
    },
  };
}
const FOR = "timestamp:1\tfile:app.exe\tversion:0.7.0";
const DATA = Buffer.from("an installer");

test("ours, for these bytes and this version", () => {
  const me = signer();
  const sig = me.sig(DATA, FOR);
  assert.equal(whatIsWrong(DATA, sig, me.pub, "0.7.0"), null);
  assert.match(whatIsWrong(Buffer.from("another"), sig, me.pub, "0.7.0"), /not for these bytes/);
  assert.match(whatIsWrong(DATA, sig, me.pub, "0.7.1"), /signed for 0\.7\.0, not 0\.7\.1/);
  assert.match(whatIsWrong(DATA, sig, "", "0.7.0"), /no public key/);
  assert.match(whatIsWrong(DATA, me.sig(DATA, "timestamp:1"), me.pub, "0.7.0"), /no version/);
});

test("another key, or a comment changed after signing, is refused", () => {
  const me = signer();
  const sig = me.sig(DATA, FOR);
  assert.match(whatIsWrong(DATA, sig, signer("OTHERKEY").pub, "0.7.0"), /another key/);
  assert.match(whatIsWrong(DATA, sig, signer().pub, "0.7.0"), /not for these bytes/);
  const forged = Buffer.from(
    Buffer.from(sig, "base64").toString().replace("0.7.0", "0.9.0"),
  ).toString("base64");
  assert.match(whatIsWrong(DATA, forged, me.pub, "0.9.0"), /comment was changed/);
});

test("latest.json points at the release's own installer", () => {
  const m = manifestOf({
    version: "0.7.0",
    repo: "someone/app",
    installer: "app_0.7.0_x64-setup.exe",
    signature: "c2ln\n",
    notes: "- new",
    date: "2030-01-01T00:00:00Z",
  });
  assert.deepEqual(m.platforms["windows-x86_64"], {
    signature: "c2ln",
    url: "https://github.com/someone/app/releases/download/v0.7.0/app_0.7.0_x64-setup.exe",
  });
});
