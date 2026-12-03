// Device key store. The unwrapped private key lives here as a NON-extractable CryptoKey,
// so a stolen script (XSS) can use it in-page but cannot export it.

const DB = "roost-keys";
const STORE = "identity";

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const keystore = {
  save: (userId, record) => run("readwrite", (s) => s.put(record, userId)),
  load: (userId) => run("readonly", (s) => s.get(userId)),
  remove: (userId) => run("readwrite", (s) => s.delete(userId)),
  clear: () => run("readwrite", (s) => s.clear()),
};

// Pinned contact keys (trust on first use). Not secret, so localStorage is fine.
const PIN_KEY = "bd.pins";
const readPins = () => {
  try { return JSON.parse(localStorage.getItem(PIN_KEY) || "{}"); } catch { return {}; }
};

export const pins = {
  get: (me, peer) => readPins()[`${me}:${peer}`] || null,
  set: (me, peer, fp) => {
    const all = readPins();
    all[`${me}:${peer}`] = fp;
    localStorage.setItem(PIN_KEY, JSON.stringify(all));
  },
};
