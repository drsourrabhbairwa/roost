// The cover screen: a plausible CRM dashboard shown instead of the chat.
// Reveal the chat again with: Esc twice, or triple-tap the logo in the corner.
import { CONFIG } from "../../config.js";
import { h } from "./dom.js";
import { brandMark } from "./signin.js";

const NAV = ["Dashboard", "Contacts", "Companies", "Deals", "Tasks", "Reports"];
const STAGES = [["Qualified", 42, "$412k"], ["Proposal", 31, "$368k"], ["Negotiation", 18, "$294k"], ["Closed won", 9, "$166k"]];
const DEALS = [
  ["Northfield Logistics", "Annual plan", "$48,000", "Fri"],
  ["Harbor & Pine", "Onboarding", "$12,500", "Mon"],
  ["Lumen Retail Group", "Expansion", "$76,200", "Tue"],
  ["Copperleaf Studio", "Renewal", "$9,800", "Wed"],
  ["Orchard Health", "Annual plan", "$33,400", "Thu"],
];

export function mountCover(root, { onReveal }) {
  document.body.dataset.view = "cover";
  root.replaceChildren();

  const logo = h("button", { type: "button", class: "cv-logo", "aria-label": `${CONFIG.cover.brand} home`, html: `${brandMark(28)}<span>${CONFIG.cover.brand}</span>` });
  let taps = 0, tapTimer = 0;
  logo.addEventListener("click", () => {
    taps++; clearTimeout(tapTimer); tapTimer = setTimeout(() => (taps = 0), 650);
    if (taps >= 3) { taps = 0; onReveal(); }
  });

  const side = h("nav", { class: "cv-side", "aria-label": "Main" }, logo,
    h("ul", {}, NAV.map((n, i) => h("li", {}, h("a", { href: "#", class: i === 0 ? "on" : "", onclick: (e) => e.preventDefault() }, n)))));

  const kpi = (label, value, delta, up = true) => h("div", { class: "kpi" }, h("span", { class: "kpi-l" }, label), h("b", {}, value), h("span", { class: `kpi-d ${up ? "up" : "down"}` }, delta));
  const max = Math.max(...STAGES.map((s) => s[1]));

  const main = h("main", { class: "cv-main" },
    h("header", { class: "cv-top" }, h("h1", {}, "Dashboard"), h("div", { class: "cv-search", "aria-hidden": "true" }, "Search contacts, companies, deals"), h("span", { class: "cv-avatar", "aria-hidden": "true" }, "AM")),
    h("section", { class: "kpis" }, kpi("Open pipeline", "$1.24M", "+12.4% vs Oct"), kpi("Won this month", "$184k", "+8.1% vs Oct"), kpi("Avg. sales cycle", "21 days", "−2 days vs Oct"), kpi("Win rate", "32%", "−1.5 pts vs Oct", false)),
    h("section", { class: "cv-grid" },
      h("div", { class: "panel" }, h("h2", {}, "Pipeline by stage"),
        h("ul", { class: "stages" }, STAGES.map(([n, c, v]) => h("li", {}, h("span", { class: "st-n" }, n), h("span", { class: "st-bar" }, h("i", { style: `width:${(c / max) * 100}%` })), h("span", { class: "st-c" }, `${c} deals`), h("span", { class: "st-v" }, v))))),
      h("div", { class: "panel" }, h("h2", {}, "Closing this week"),
        h("table", {}, h("thead", {}, h("tr", {}, ["Company", "Deal", "Value", "Close"].map((t) => h("th", {}, t)))),
          h("tbody", {}, DEALS.map((r) => h("tr", {}, r.map((c, i) => h("td", { class: i === 2 ? "num" : "" }, c)))))))));

  root.append(h("div", { class: "cv" }, side, main));
  return { destroy() { root.replaceChildren(); } };
}
