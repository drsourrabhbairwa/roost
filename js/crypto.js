// Roost cryptography. Pure WebCrypto, zero dependencies, runs in browsers and Node 20+.
//
// Model
//   - Every user has one ECDH P-256 identity key pair, created in the browser.
//   - The PUBLIC key is uploaded. The PRIVATE key is uploaded only after being
//     encrypted with a key derived from the user's passphrase (PBKDF2-SHA256, 600k rounds).
//   - For a pair of users, both sides compute the same shared secret with ECDH,
//     stretch it with HKDF into an AES-256-GCM key, and encrypt every message with a
//     fresh random 96-bit IV. The sender/recipient ids are bound in as AAD, so the
//     server cannot replay a message in the other direction or to someone else.
//
// Not provided (be honest about it): forward secrecy / ratcheting, deniability, metadata
// protection. See docs/SECURITY.md.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const PBKDF2_ITERATIONS = 600_000;
const CURVE = { name: "ECDH", namedCurve: "P-256" };

// ---------- encoding helpers ----------

export const b64 = {
  enc(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  },
  dec(str) {
    const s = atob(str);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  },
};

/** Uniform random integer in [0, n) using rejection sampling (no modulo bias). */
export function randomInt(n) {
  if (!Number.isInteger(n) || n <= 0 || n > 0xffffffff) throw new RangeError("bad range");
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

// ---------- identity keys ----------

const cleanPublic = (jwk) => ({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y });

export async function generateIdentity() {
  const pair = await subtle.generateKey(CURVE, true, ["deriveBits"]);
  const [pub, priv] = await Promise.all([
    subtle.exportKey("jwk", pair.publicKey),
    subtle.exportKey("jwk", pair.privateKey),
  ]);
  return { publicJwk: cleanPublic(pub), privateJwk: priv };
}

/** Import a private key. Default is NON-extractable: script cannot read it back out. */
export function importPrivate(jwk, extractable = false) {
  return subtle.importKey("jwk", jwk, CURVE, extractable, ["deriveBits"]);
}

export function importPublic(jwk) {
  const j = cleanPublic(jwk);
  if (j.kty !== "EC" || j.crv !== "P-256" || !j.x || !j.y) throw new Error("bad-public-key");
  return subtle.importKey("jwk", j, CURVE, true, []);
}

// ---------- passphrase wrapping (for restoring the key on a new device) ----------

async function passphraseKey(passphrase, salt, iterations) {
  const base = await subtle.importKey("raw", enc.encode(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function wrapPrivateKey(privateJwk, passphrase, iterations = PBKDF2_ITERATIONS) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await passphraseKey(passphrase, salt, iterations);
  const ct = await subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode("roost1|wrapped-key") },
    key,
    enc.encode(JSON.stringify(privateJwk)),
  );
  return { v: 1, kdf: "PBKDF2-SHA256", iter: iterations, salt: b64.enc(salt), iv: b64.enc(iv), ct: b64.enc(ct) };
}

export async function unwrapPrivateKey(wrapped, passphrase) {
  if (!wrapped || wrapped.v !== 1 || wrapped.kdf !== "PBKDF2-SHA256") throw new Error("unsupported-wrapped-key");
  if (!Number.isInteger(wrapped.iter) || wrapped.iter < 100_000 || wrapped.iter > 5_000_000) throw new Error("unsupported-wrapped-key");
  try {
    const key = await passphraseKey(passphrase, b64.dec(wrapped.salt), wrapped.iter);
    const pt = await subtle.decrypt(
      { name: "AES-GCM", iv: b64.dec(wrapped.iv), additionalData: enc.encode("roost1|wrapped-key") },
      key,
      b64.dec(wrapped.ct),
    );
    return JSON.parse(dec.decode(pt));
  } catch {
    throw new Error("bad-passphrase");
  }
}

// ---------- per-conversation key ----------

export async function conversationKey(myPrivateKey, theirPublicJwk, myId, theirId) {
  const theirPub = await importPublic(theirPublicJwk);
  const secret = await subtle.deriveBits({ name: "ECDH", public: theirPub }, myPrivateKey, 256);
  const hkdf = await subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: enc.encode([myId, theirId].sort().join("|")),
      info: enc.encode("roost/v1/conversation"),
    },
    hkdf,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

const aad = (sender, recipient) => enc.encode(`roost1|${sender}>${recipient}`);

export async function seal(key, plaintext, senderId, recipientId) {
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(senderId, recipientId) }, key, plaintext);
  return { iv: b64.enc(iv), ct: b64.enc(ct) };
}

export async function open(key, { iv, ct }, senderId, recipientId) {
  const pt = await subtle.decrypt(
    { name: "AES-GCM", iv: b64.dec(iv), additionalData: aad(senderId, recipientId) },
    key,
    b64.dec(ct),
  );
  return new Uint8Array(pt);
}

// ---------- message payload: [u32 metaLength][meta JSON][binary body] ----------

export function pack(meta, body = new Uint8Array(0)) {
  const m = enc.encode(JSON.stringify(meta));
  const out = new Uint8Array(4 + m.length + body.length);
  new DataView(out.buffer).setUint32(0, m.length);
  out.set(m, 4);
  out.set(body, 4 + m.length);
  return out;
}

export function unpack(bytes) {
  if (bytes.length < 4) throw new Error("bad-payload");
  const n = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  if (n > bytes.length - 4) throw new Error("bad-payload");
  return { meta: JSON.parse(dec.decode(bytes.subarray(4, 4 + n))), body: bytes.subarray(4 + n) };
}

// ---------- safety code (compare out-of-band to detect a swapped key) ----------

export async function fingerprint(pubA, pubB) {
  const canon = (j) => `${j.x}.${j.y}`;
  const joined = [canon(pubA), canon(pubB)].sort().join("\n");
  return new Uint8Array(await subtle.digest("SHA-256", enc.encode(joined)));
}

export const toHexGroups = (bytes, groups = 5) =>
  Array.from(bytes.subarray(0, groups * 2), (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .replace(/(.{4})/g, "$1 ")
    .trim();
