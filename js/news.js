// Alerts that look like news. A new message never shows a name or any text from the chat.
// It shows a bland, believable headline instead.
//
// Each contact gets a stable TOPIC (weather, markets, ...). The topic is how you know who it
// is: "a weather headline = her". You can change a contact's topic in the chat options.
// Headlines are generic on purpose: no real people, outlets, places or live events.
import { CONFIG } from "../config.js";

export const TOPICS = [
  { id: "weather", label: "Weather" },
  { id: "markets", label: "Markets" },
  { id: "sport", label: "Sport" },
  { id: "tech", label: "Tech" },
  { id: "local", label: "Local" },
  { id: "science", label: "Science" },
];

const HEADLINES = {
  weather: [
    "Light showers expected across coastal districts through the weekend",
    "Cooler mornings ahead as northern winds pick up",
    "Forecasters see clear skies and mild afternoons this week",
    "Fog advisory for early commuters on inland highways",
    "Monsoon withdrawal on schedule, weather office says",
    "Humidity eases as an evening breeze settles in",
    "Warm days, cool nights: what the week looks like",
    "Isolated thunderstorms possible after sunset",
    "Winter chill arrives a few days earlier than usual",
    "Dry spell continues in the plains, reservoirs steady",
  ],
  markets: [
    "Benchmarks end the session slightly higher on steady buying",
    "Banking shares lead a calm day on the exchange",
    "Rupee holds its range against the dollar in quiet trade",
    "Gold edges lower as demand cools after the festive season",
    "Small-cap index trims early gains by the close",
    "Analysts expect a flat open ahead of quarterly results",
    "Oil prices drift as traders await inventory data",
    "Auto makers report steady monthly sales",
    "Bond yields little changed ahead of policy review",
    "IT stocks tick up on stable order books",
  ],
  sport: [
    "Home side holds on for a narrow win in a tight finish",
    "Captain confident ahead of the weekend fixture",
    "Young opener impresses in the practice match",
    "League table tightens after midweek results",
    "Coach expects full squad fitness for the next round",
    "Late goal settles a lively derby",
    "Tennis seeds advance in straight sets on day two",
    "Marathon organisers confirm route for the spring race",
    "Hockey side names unchanged lineup for the final",
    "Badminton qualifiers begin with a full draw",
  ],
  tech: [
    "New update brings faster startup to popular phones",
    "Chipmakers report steady demand for the quarter",
    "Researchers demo a battery that charges in minutes",
    "Browser maker rolls out tighter privacy defaults",
    "Startup unveils a lighter, cheaper smart speaker",
    "Open-source group ships a long-awaited release",
    "Cloud outage briefly slows some apps, service restored",
    "Satellite broadband trial expands to more districts",
    "Developers get early access to the new toolkit",
    "Laptop sales steady as refresh cycle continues",
  ],
  local: [
    "City library extends weekend opening hours",
    "Metro line trial run completes without delays",
    "Farmers' market returns to the old square this Sunday",
    "Road resurfacing begins on the ring road tonight",
    "Water supply maintenance planned for two districts",
    "Heritage walk to start from the old gate on Saturday",
    "Schools announce a revised exam timetable",
    "Council approves new bus shelters for the east side",
    "Evening cultural programme draws a full house",
    "Traffic diversion near the station until further notice",
  ],
  science: [
    "Astronomers spot a faint comet visible before dawn",
    "Study links regular sleep to sharper memory",
    "Rare orchid species recorded in the hill forests",
    "Scientists map a new route for monsoon rainfall",
    "Lab team reports progress on a low-cost water filter",
    "Night sky: a clear view of the planets this week",
    "Coral survey shows signs of recovery along the coast",
    "Space agency confirms the next launch window",
    "Wild bird count finds more species than last year",
    "New fossil find sheds light on early river life",
  ],
};

const LEAD = ["", "", "", "Just in: ", "Update: ", "Developing: "];
const lastPick = {};

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export const defaultTopic = (peerId) => TOPICS[hash(peerId) % TOPICS.length].id;

/** Build a news-style alert for a message from `peerId`. `topic` overrides the default. */
export function newsFor(peerId, topic) {
  const id = TOPICS.some((t) => t.id === topic) ? topic : defaultTopic(peerId);
  const list = HEADLINES[id];
  let i;
  do { i = Math.floor(Math.random() * list.length); } while (list.length > 1 && i === lastPick[id]);
  lastPick[id] = i;
  const lead = LEAD[Math.floor(Math.random() * LEAD.length)];
  const label = TOPICS.find((t) => t.id === id).label;
  return {
    topic: id,
    title: `${CONFIG.cover.newsOutlet || "Daybook"} · ${label}`,
    body: lead + list[i],
    headline: lead + list[i],
    label,
  };
}
