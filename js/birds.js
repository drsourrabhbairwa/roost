// Bird-themed handles, pixel bird avatars, and bird-word safety codes.
import { randomInt } from "./crypto.js";

const ADJECTIVES = [
  "crimson", "indigo", "saffron", "amber", "jade", "silver", "golden", "misty", "quiet", "swift",
  "lunar", "solar", "velvet", "copper", "cobalt", "ivory", "ember", "coral", "teal", "violet",
  "olive", "rusty", "dusky", "gentle", "wild", "hidden", "northern", "eastern", "desert", "monsoon",
  "frosty", "sunny", "stormy", "mellow", "nimble", "lucky", "clever", "calm", "bold", "silent",
  "wandering", "dawn", "twilight", "midnight", "pebble", "maple", "cedar", "scarlet", "azure", "lilac",
  "sable", "russet", "hazel", "mango", "lotus", "banyan", "marigold", "jasmine", "tamarind", "pearl",
];

export const BIRDS = [
  "kingfisher", "hoopoe", "hornbill", "sunbird", "bulbul", "koel", "myna", "parakeet", "munia", "oriole",
  "shrike", "egret", "heron", "ibis", "kite", "falcon", "osprey", "harrier", "lapwing", "plover",
  "sandpiper", "avocet", "stork", "spoonbill", "flamingo", "pelican", "cormorant", "darter", "bittern", "coot",
  "moorhen", "jacana", "barbet", "woodpecker", "drongo", "treepie", "magpie", "jay", "raven", "lark",
  "pipit", "wagtail", "swallow", "martin", "swift", "cuckoo", "nightjar", "owlet", "eagle", "vulture",
  "buzzard", "hawk", "sparrow", "finch", "weaver", "robin", "thrush", "warbler", "babbler", "flycatcher",
  "whistler", "peacock", "partridge", "quail", "francolin", "pigeon", "dove", "roller", "wren", "nuthatch",
  "tern", "gull", "skimmer", "crane", "starling", "redstart", "bunting", "siskin", "linnet", "goldfinch",
  "canary", "swan", "goose", "teal", "pintail", "pochard", "grebe", "snipe", "curlew", "godwit",
  "avadavat", "tailorbird", "cockatoo", "macaw", "toucan", "puffin", "albatross", "petrel", "kestrel", "merlin",
];

const pick = (list) => list[randomInt(list.length)];

/** e.g. "saffron-hoopoe-472" */
export function makeHandle() {
  return `${pick(ADJECTIVES)}-${pick(BIRDS)}-${100 + randomInt(900)}`;
}

export const isHandle = (s) => /^[a-z0-9]+(-[a-z0-9]+){1,4}$/.test(s) && s.length <= 40;
export const normalizeHandle = (s) => String(s || "").trim().toLowerCase().replace(/^@/, "").replace(/\s+/g, "-");

/** Safety code as four memorable bird names, e.g. "Heron · Wren · Finch · Crane". */
export function birdWords(bytes, count = 4) {
  return Array.from({ length: count }, (_, i) => {
    const w = BIRDS[((bytes[i * 2] << 8) | bytes[i * 2 + 1]) % BIRDS.length];
    return w[0].toUpperCase() + w.slice(1);
  });
}

// ---------- pixel bird avatar ----------

const PALETTES = [
  ["#e0533d", "#a7301f"], ["#2f6fd1", "#1d4590"], ["#e3a21a", "#a56f08"], ["#2c9a6b", "#17674a"],
  ["#8a4fd0", "#5d2f98"], ["#d6478f", "#9a2565"], ["#1f9aa8", "#12676f"], ["#6b7a2b", "#464f17"],
];

// o outline  b body  w wing  l belly  e eye-white  p pupil  k beak
const SPRITE = [
  "......oooo......",
  ".....obbbbo.....",
  "....obbbbbbo....",
  "....obbbebpbokk.",
  "....obbbbbbbokk.",
  "...obbbbbbbo....",
  "..obwwbbllbo....",
  ".obwwwbllllbo...",
  "obwwwwbllllbo...",
  "obwwwbbllllbo...",
  ".obbbbbllllbo...",
  "..oobbbbbboo....",
  "....ok..ok......",
  "...okk.okk......",
];

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Deterministic pixel-art bird for a handle. Returns an SVG string. */
export function birdSprite(seed, size = 40) {
  const [body, wing] = PALETTES[hashStr(seed) % PALETTES.length];
  const colors = { o: "#1b2412", b: body, w: wing, l: "#f6efd6", e: "#ffffff", p: "#1b2412", k: "#f2a31b" };
  let rects = "";
  SPRITE.forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (c !== ".") rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${colors[c]}"/>`;
    });
  });
  const w = SPRITE[0].length, h = SPRITE.length;
  return `<svg class="bird" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${size}" height="${Math.round((size * h) / w)}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}
