// Run: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import {
  generateIdentity, importPrivate, conversationKey, seal, open, pack, unpack,
  wrapPrivateKey, unwrapPrivateKey, fingerprint, toHexGroups, b64, randomInt,
} from "../js/crypto.js";
import { makeHandle, isHandle, birdWords, birdSprite } from "../js/birds.js";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

async function pair() {
  const [a, b] = await Promise.all([generateIdentity(), generateIdentity()]);
  const ka = await conversationKey(await importPrivate(a.privateJwk), b.publicJwk, A, B);
  const kb = await conversationKey(await importPrivate(b.privateJwk), a.publicJwk, B, A);
  return { a, b, ka, kb };
}

test("both sides derive a working shared key; text round-trips", async () => {
  const { ka, kb } = await pair();
  const msg = pack({ t: "text", b: "नमस्ते 🐦 hello" });
  const sealed = await seal(ka, msg, A, B);
  const { meta } = unpack(await open(kb, sealed, A, B));
  assert.equal(meta.b, "नमस्ते 🐦 hello");
});

test("ciphertext does not contain the plaintext and IVs never repeat", async () => {
  const { ka } = await pair();
  const m = pack({ t: "text", b: "meet at the old banyan tree" });
  const s1 = await seal(ka, m, A, B);
  const s2 = await seal(ka, m, A, B);
  assert.notEqual(s1.iv, s2.iv);
  assert.notEqual(s1.ct, s2.ct);
  assert.ok(!Buffer.from(s1.ct, "base64").toString("latin1").includes("banyan"));
});

test("voice payload keeps binary body intact", async () => {
  const { ka, kb } = await pair();
  const audio = new Uint8Array(5000).map((_, i) => (i * 7) & 255);
  const { meta, body } = unpack(await open(kb, await seal(ka, pack({ t: "voice", mime: "audio/webm", dur: 3 }, audio), A, B), A, B));
  assert.equal(meta.t, "voice");
  assert.deepEqual(Array.from(body), Array.from(audio));
});

test("a flipped bit, a wrong direction and a third party are all rejected", async () => {
  const { ka, kb } = await pair();
  const s = await seal(ka, pack({ t: "text", b: "x" }), A, B);
  const bytes = b64.dec(s.ct); bytes[0] ^= 1;
  await assert.rejects(open(kb, { iv: s.iv, ct: b64.enc(bytes) }, A, B));
  await assert.rejects(open(kb, s, B, A), "reflection attack: same bytes claimed as B->A");
  const c = await generateIdentity();
  const kc = await conversationKey(await importPrivate(c.privateJwk), (await pair()).a.publicJwk, C, A);
  await assert.rejects(open(kc, s, A, B));
});

test("private key backup: right passphrase restores, wrong one fails", async () => {
  const id = await generateIdentity();
  const wrapped = await wrapPrivateKey(id.privateJwk, "correct horse battery staple", 150_000);
  assert.ok(!JSON.stringify(wrapped).includes(id.privateJwk.d));
  const back = await unwrapPrivateKey(wrapped, "correct horse battery staple");
  assert.equal(back.d, id.privateJwk.d);
  await assert.rejects(unwrapPrivateKey(wrapped, "wrong passphrase!!"), /bad-passphrase/);
});

test("non-extractable private key cannot be exported", async () => {
  const id = await generateIdentity();
  const k = await importPrivate(id.privateJwk);
  await assert.rejects(globalThis.crypto.subtle.exportKey("jwk", k));
});

test("safety code is identical on both sides and changes if a key changes", async () => {
  const { a, b } = await pair();
  const f1 = await fingerprint(a.publicJwk, b.publicJwk);
  const f2 = await fingerprint(b.publicJwk, a.publicJwk);
  assert.equal(toHexGroups(f1), toHexGroups(f2));
  const evil = await generateIdentity();
  assert.notEqual(toHexGroups(await fingerprint(a.publicJwk, evil.publicJwk)), toHexGroups(f1));
  assert.equal(birdWords(f1).length, 4);
});

test("handles are valid, bird-themed and varied", () => {
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const h = makeHandle();
    assert.ok(isHandle(h), h);
    seen.add(h);
  }
  assert.ok(seen.size > 280);
  assert.match(birdSprite("saffron-hoopoe-472"), /<svg/);
});

test("randomInt stays in range", () => {
  for (let i = 0; i < 2000; i++) { const n = randomInt(7); assert.ok(n >= 0 && n < 7); }
});
