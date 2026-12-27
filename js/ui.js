/* App shell: saved data, helpers, navigation, search, alerts and dialogs. Pages live in views.js. */
const C = Core, KEY = "contract-command-v2", OLD = "contract-command-center";
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const web = u => /^https?:\/\//i.test(u || "") ? esc(u) : "";
const link = (u, t) => web(u) ? `<a href="${web(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>` : esc(t);
const say = (d, o = { month: "short", day: "numeric", year: "numeric" }) => C.isDay(d) ? new Date(d + "T12:00:00").toLocaleDateString("en-US", o) : "Unknown";
const plural = (n, w, p = w + "s") => `${n} ${n === 1 ? w : p}`;
const pct = n => n === null || n === undefined || !Number.isFinite(n) ? "Unknown" : n.toFixed(1) + "%";
/** Shows a deadline in the office's own time, as written in the notice. */
function official(due) {
  const m = /^(\d{4}-\d\d-\d\d)(?:T(\d\d):(\d\d)(?::\d\d)?(Z|[+-]\d\d:\d\d)?)?/.exec(due || ""); if (!m) return "Not listed";
  if (!m[2]) return say(m[1]);
  const h = +m[2], z = { "-10:00": "Hawaii", "-08:00": "Pacific", "-07:00": "Mountain", "-06:00": "Central", "-05:00": "Eastern" }[m[4]] || (m[4] ? "UTC" + (m[4] === "Z" ? "" : m[4]) : "");
  const winter = +m[1].slice(5, 7) < 3 || +m[1].slice(5, 7) > 10;
  return `${say(m[1])}, ${h % 12 || 12}:${m[3]} ${h < 12 ? "AM" : "PM"} ${winter || !m[4] ? z : "UTC" + m[4]}`;
}
const local = due => { const t = C.deadline(due); return t && due.length > 10 ? t.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : ""; };
function left(due) { const n = C.daysLeft(due); return n === null ? ["Not listed", "gray"] : n < 0 ? ["Passed", "red"] : n === 0 ? ["Less than a day", "red"] : [plural(n, "day") + " left", n < 7 ? "amber" : "gray"]; }

// ---- Saved data ----
let S, notice = "", damaged = false;
function practice() { return Research.PRACTICE.map(d => C.newDeal({ ...JSON.parse(JSON.stringify(d)), url: `https://sam.gov/workspace/contract/opp/${d.opp}/view`, practice: true, stage: "Practice", log: [{ id: "l1", at: C.today(), text: "Practice deal added" }] })).map(d => ({ ...d, stage: "Initial review" })); }
function enrich(s) { // adds the researched facts to practice deals from the earlier version, keeping the user's own numbers
  for (const p of Research.PRACTICE) { const d = s.deals.find(x => x.id === p.id); if (!d) continue;
    d.facts = { ...p.facts }; d.reqs = JSON.parse(JSON.stringify(p.reqs)); d.quotes.push(...JSON.parse(JSON.stringify(p.quotes))); d.sol = p.sol; d.agency = p.agency; d.setaside = p.setaside; d.opp = p.opp; d.url = `https://sam.gov/workspace/contract/opp/${p.opp}/view`;
    if (d.due !== p.due) { d.due = p.due; d.log.push({ id: C.uid(), at: C.today(), text: "Deadline corrected from the official notice" }); }
    d.notes = [d.notes, p.notes].filter(Boolean).join("\n\n"); }
  return s;
}
function open() {
  let raw = null; try { raw = localStorage.getItem(KEY); } catch { notice = "This browser is blocking saved data, so changes will be lost when you close the page."; }
  if (raw) try { return C.load(JSON.parse(raw)); } catch (e) { damaged = true; try { localStorage.setItem(KEY + "-damaged", raw); } catch {} notice = "Your saved data couldn't be read. A copy was kept, and you can restore a backup in Settings."; }
  let old = null; try { old = JSON.parse(localStorage.getItem(OLD)); } catch {}
  if (old && Array.isArray(old.deals)) return enrich(C.load({ deals: old.deals, set: old.set }));
  return { ...C.blank(), deals: practice() };
}
let mine = "";
function save() { try { mine = JSON.stringify(S); localStorage.setItem(KEY, mine); $("#saved") && ($("#saved").textContent = "Saved in this browser"); } catch { toast("Your changes couldn't be saved. Browser storage may be full."); } }
const deal = id => S.deals.find(d => d.id === id), supplier = id => S.suppliers.find(d => d.id === id);
const log = (d, text) => d.log.unshift({ id: C.uid(), at: C.today(), text });
/** Paths look like deals/ID/price/unit. List items are found by id. */
function at(path) { const k = path.split("/"), last = k.pop(); let o = S; for (const p of k) { const n = Array.isArray(o) ? o.find(v => v.id === p) : o[p] ?? (o[p] = {}); if (!n) return [null, last]; o = n; } return [o, last]; }
const get = path => { const [o, k] = at(path); return o ? Array.isArray(o) ? o.find(v => v.id === k) : o[k] : undefined; };
const set = (path, v) => { const [o, k] = at(path); if (o && !["__proto__", "constructor", "prototype"].includes(k)) o[k] = v; };

// ---- Small building blocks ----
const I = { home: "M3 11l9-8 9 8v10h-6v-6H9v6H3z", start: "M5 3v18M5 4h13l-3 4 3 4H5", find: "M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5", deals: "M3 7h18v13H3zM9 7V4h6v3M3 12h18", sup: "M2 6h12v10H2zM14 10h4l4 3v3h-8zM6 19a2 2 0 100-4 2 2 0 000 4zM18 19a2 2 0 100-4 2 2 0 000 4z", money: "M4 4h16v16H4zM8 16v-4M12 16V8M16 16v-6", docs: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6", comp: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM9 12l2 2 4-4", learn: "M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3zM12 7v14", set: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4", bell: "M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4", help: "M12 3a9 9 0 100 18 9 9 0 000-18zM9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1-1.5 2M12 17v.1", menu: "M4 6h16M4 12h16M4 18h16", back: "M15 5l-7 7 7 7", x: "M6 6l12 12M18 6L6 18", plus: "M12 5v14M5 12h14" };
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`;
const tag = (t, c = "gray") => `<span class="tag ${c}">${esc(t)}</span>`;
const btn = (act, label, { id = "", cls = "", x = "", dis } = {}) => `<button type="button" class="btn ${cls}" data-act="${act}" data-id="${esc(id)}" data-x="${esc(x)}"${dis ? " disabled" : ""}>${label}</button>`;
const go = (to, label, cls = "") => `<a class="${cls}" href="#/${to}">${label}</a>`;
const what = name => `<button type="button" class="what" data-act="term" data-id="${esc(name)}" aria-label="Explain ${esc(name)}">?</button>`;
let F = { "find/type": "open" }; // page filters, kept only while the page is open
function field(path, label, o = {}) {
  const id = "f-" + path.replace(/[^\w]/g, "-"), v = o.local ? F[path] ?? "" : get(path) ?? "", a = `id="${id}" ${o.local ? "data-f" : "data-b"}="${esc(path)}"`, t = o.type || "text", num = t === "money" || t === "num";
  const bad = num && String(v).trim() && (t === "money" ? C.cents(v) : C.number(v)) === null, desc = bad ? "Enter a number of zero or more." : o.hint || "";
  const box = o.opts ? `<select ${a}>${o.opts.map(x => { const [k, n] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(k)}"${String(v) === String(k) ? " selected" : ""}>${esc(n)}</option>`; }).join("")}</select>`
    : t === "area" ? `<textarea ${a} rows="${o.rows || 3}" placeholder="${esc(o.ph || "")}">${esc(v)}</textarea>`
    : t === "check" ? "" : `<input ${a} type="${num ? "text" : t}"${num ? ' inputmode="decimal"' : ""} value="${esc(v)}" placeholder="${esc(o.ph || "")}" autocomplete="off"${bad ? ' aria-invalid="true"' : ""}${desc ? ` aria-describedby="${id}-d"` : ""}>`;
  if (t === "check") return `<label class="check"><input type="checkbox" ${a}${v === true ? " checked" : ""}><span>${esc(label)}</span></label>`;
  return `<div class="field ${o.cls || ""}"><div class="lab"><label for="${id}">${esc(label)}</label>${o.term ? what(o.term) : ""}</div>${t === "money" ? `<div class="pre"><span>$</span>${box}</div>` : o.suf ? `<div class="pre suf">${box}<span>${esc(o.suf)}</span></div>` : box}${desc ? `<p class="hint${bad ? " err" : ""}" id="${id}-d">${esc(desc)}</p>` : ""}</div>`;
}
const table = (head, rows, cls = "") => `<div class="scroll" tabindex="0"><table class="${cls}"><thead><tr>${head.map(h => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const empty = (title, text, action = "") => `<div class="empty"><h3>${title}</h3><p>${text}</p>${action}</div>`;
const list = (rows, cls = "") => `<dl class="facts ${cls}">${rows.filter(Boolean).map(([k, v, t]) => `<div><dt>${k}${t ? what(t) : ""}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
const COLOR = { green: "green", yellow: "amber", red: "red", gray: "gray" };
const fundTag = d => { const f = C.funding(d, S.prefs); return tag(f.label, COLOR[f.color]); };
const guideHidden = p => S.learn["hide_" + p] ?? innerWidth < 900;
function guide(page) {
  const g = Learn.GUIDES[page]; if (!S.beginner || !g) return "";
  const h = guideHidden(page);
  return `<details class="guide" data-guide="${page}"${h ? "" : " open"}><summary>${icon("help")}Page guide</summary><dl>${g.map((t, i) => `<div><dt>${Learn.GUIDE_HEADS[i]}</dt><dd>${esc(t)}</dd></div>`).join("")}</dl></details>`;
}
const head = (title, sub, actions = "", crumbs = "") => `${crumbs ? `<nav class="crumbs" aria-label="Breadcrumb">${crumbs}</nav>` : ""}<header class="top"><div><h1 tabindex="-1">${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ""}</div><div class="acts">${actions}</div></header>`;

let toastT;
function toast(text, undo) { const t = $("#toast"); t.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button">Undo</button>' : ""}`; t.hidden = false; if (undo) $("button", t).onclick = () => { undo(); t.hidden = true; }; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, undo ? 9000 : 4500); }
/** Runs a change that can be undone. */
function undoable(text, fn) { const before = JSON.stringify(S); fn(); save(); render(); toast(text, () => { S = C.load(JSON.parse(before)); save(); render(); }); }
function dialog(html, onclose) { const d = $("#dialog"); d.innerHTML = `<button type="button" class="close" data-act="close" aria-label="Close">${icon("x")}</button>${html}`; d.onclose = () => { d.innerHTML = ""; onclose && onclose(d.returnValue); d.returnValue = ""; }; if (!d.open) d.showModal(); d.scrollTop = 0; const h = $("h2", d); h && (h.tabIndex = -1, h.focus()); }
function ask(title, text, yes, fn, danger = true) { dialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button type="button" class="btn ${danger ? "danger" : "primary"}" id="yes">${esc(yes)}</button>${btn("close", "Cancel")}</div>`); $("#yes").onclick = () => { $("#dialog").close(); fn(); }; }
const download = (name, blob) => { Docs.save(blob, name); toast(`Downloaded ${name}`); };
async function copy(text) { try { await navigator.clipboard.writeText(text); } catch { const t = document.createElement("textarea"); t.value = text; ($("#dialog").open ? $("#dialog") : document.body).append(t); t.select(); document.execCommand("copy"); t.remove(); } toast("Copied"); }

// ---- Live request data ----
const norm = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
let FEEDMAP = new Map();
const feed = () => window.FEED || { meta: {}, items: [] };
const allRequests = () => [...S.imported.map(x => ({ flags: [], ...x, mine: true })), ...feed().items];
function sync() { // compares saved requests with the latest data, and flags anything that changed
  FEEDMAP = new Map(feed().items.map(i => [norm(i.sol), i])); let changed = 0;
  for (const d of S.deals) { const i = d.sol && FEEDMAP.get(norm(d.sol)); if (!i) continue;
    if (!d.fp) { d.fp = i.fp; if (d.opp && d.opp !== i.id) flagChange(d, i); continue; }
    if (d.fp !== i.fp) { flagChange(d, i); changed++; }
    if (i.cancel && !d.canceled) { d.canceled = true; log(d, "The government marked this request canceled"); } }
  if (!Object.keys(S.seen).length) for (const i of feed().items) S.seen[i.id] = i.fp;
  return changed;
}
function flagChange(d, i) { d.fp = i.fp; d.amended = true; d.approved = false; d.newDue = i.due !== d.due ? i.due : ""; d.newId = i.id; log(d, "The official notice changed. Earlier reviews need checking again"); }
const isNew = i => !i.mine && !S.seen[i.id];
const SA = { "": "Open to all, or not listed", SBA: "Small business", SBP: "Part small business", SDVOSBC: "Service-disabled veteran-owned", SDVOSBS: "Service-disabled veteran-owned", WOSB: "Women-owned", EDWOSB: "Women-owned, disadvantaged", HZC: "HUBZone", HZS: "HUBZone", "8A": "8(a)", "8AN": "8(a)", ISBEE: "Indian-owned", IEE: "Indian-owned", VSA: "Veteran-owned" };
const FLAG = { service: "Includes service work", restricted: "Restricted documents or approved sources", install: "Installation", medical: "Medical", brand: "Named brand", construction: "Construction", hazmat: "Hazardous material", overseas: "Overseas", date: "Date needs checking" };
const TYPE = { open: ["Open request", "green"], presol: ["Coming soon", "gray"], sources: ["Market research", "gray"] };
/** A rough guide to how manageable a request looks for a new reseller. It isn't an eligibility decision. */
function ease(i) {
  const why = [], n = C.daysLeft(i.due);
  if (i.type !== "open") return ["Not open for quotes", "gray", ["The government is researching or planning. It can't be quoted on yet."]];
  if (/sole.?source|intent to (award|sole)/i.test(i.t + " " + (i.sum || ""))) return ["Not open for quotes", "gray", ["The government plans to buy from one named seller."]];
  if (n !== null && n < 0) return ["Closed", "red", ["The deadline has passed."]];
  if (!["", "SBA", "SBP"].includes(i.sa || "")) return ["Special eligibility", "red", [`Reserved for: ${SA[i.sa] || i.sa}.`]];
  for (const f of i.flags || []) why.push(FLAG[f] + "."); if (n !== null && n < 10) why.push(`Only ${plural(n, "day")} left.`);
  return why.length > 1 ? ["Harder", "amber", why] : why.length ? ["Some hurdles", "amber", why] : ["Simpler", "green", ["No common hurdles were spotted in the summary. Read the full documents."]];
}

// ---- What needs doing ----
function nextStep(d) { // one clear action for a deal: [text, tab]
  const n = C.stageNo(d.stage), q = C.chosen(d), f = C.funding(d, S.prefs), a = d.award || {}, s = d.ship || {};
  if (C.CLOSED.includes(d.stage)) return ["Nothing to do", "overview"];
  if (d.stage === "On hold") return ["Decide whether to restart this deal", "overview"];
  if (d.amended) return ["Review the changed government notice", "overview"];
  if (n < C.stageNo("Submitted")) {
    if (d.canceled || (C.deadline(d.due) && C.deadline(d.due) < new Date())) return ["Mark this deal as passed or expired", "overview"];
    if (!d.due || !d.facts.product) return ["Add the product and deadline from the official documents", "overview"];
    if (!d.reqs.length) return ["List what the government requires", "requirements"];
    if (d.comp.setaside?.status !== "yes" && d.comp.setaside?.status !== "na") return ["Confirm you may quote on this request", "compliance"];
    if (!d.quotes.length) return ["Find a supplier", "suppliers"];
    if (!q) return ["Contact suppliers, then choose one", "suppliers"];
    if (C.QUOTE_STEPS.indexOf(q.step) < 4) return [`Get a written quote from ${q.name || "the supplier"}`, "suppliers"];
    if (d.reqs.some(r => r.status !== "Verified match")) return ["Prove each requirement with supplier evidence", "requirements"];
    if (f.color === "gray") return ["Fill in the missing costs and dates", "financials"];
    if (f.color !== "green") return ["Review the funding risk", "financials"];
    if (C.CORE_RULES.some(k => !["yes", "na"].includes(d.comp[k]?.status))) return ["Finish the compliance review", "compliance"];
    return ["Prepare the quote and do a final check", "documents"];
  }
  if (["Submitted", "Awaiting decision"].includes(d.stage)) return ["Check for a decision, and keep the supplier's quote valid", "messages"];
  if (n < C.stageNo("Supplier order placed")) return [AWARD.every(([k]) => a[k]) ? "Place the supplier order yourself" : "Check that the award is real", "award"];
  if (n < C.stageNo("Delivered")) return ["Track the delivery", "award"];
  if (n < C.stageNo("Invoiced")) return [d.stage === "Accepted" ? "Send a proper invoice" : "Get written acceptance", "award"];
  if (!C.cents(s.paidAmt)) return ["Track the government's payment", "award"];
  if ((C.cents(s.supplierOwed) || 0) > (C.cents(s.supplierPaid) || 0)) return ["Pay the supplier", "award"];
  return ["Record the final costs and close the deal", "award"];
}
const AWARD = [["official", "The contract document names your business and the right contract number"], ["called", "You called or emailed the office using contact details from the official notice"], ["terms", "Quantity, price, address and delivery date match your quote"], ["supplier", "Your supplier has reconfirmed price, stock and terms in writing"], ["money", "You have checked the funding risk again with today's dates"]];
const active = () => S.deals.filter(d => !d.practice && !C.CLOSED.includes(d.stage));
function alerts() { // [urgency, text, link]
  const out = [], t = C.today(), soon = (day, n) => C.isDay(day) && C.diffDays(t, day) <= n;
  for (const d of active()) { const L = `deals/${d.id}`, n = C.daysLeft(d.due), pre = C.stageNo(d.stage) < C.stageNo("Submitted") && d.stage !== "On hold";
    if (d.canceled) out.push([0, `${d.title}: the government canceled this request`, L]);
    if (d.amended) out.push([0, `${d.title}: the official notice changed`, L]);
    if (pre && n !== null && n < 0) out.push([1, `${d.title}: the deadline passed`, L]); else if (pre && n !== null && n <= 7) out.push([0, `${d.title}: quote due ${n === 0 ? "within a day" : "in " + plural(n, "day")}`, L]);
    const q = C.chosen(d); if (q && soon(q.validUntil, 7)) out.push([1, `${d.title}: supplier price ${q.validUntil < t ? "expired" : "expires " + say(q.validUntil)}`, L + "/suppliers"]);
    for (const m of d.comms) if (!m.done && soon(m.follow, 0)) out.push([1, `${d.title}: follow up with ${m.who || "your contact"}`, L + "/messages"]);
    for (const k of d.tasks) if (!k.done && soon(k.due, 3)) out.push([1, `${d.title}: ${k.text}`, L + "/tasks"]);
    const s = d.ship || {}; if ((C.cents(s.supplierOwed) || 0) > (C.cents(s.supplierPaid) || 0) && soon(s.supplierDue, 14)) out.push([0, `${d.title}: supplier payment due ${say(s.supplierDue)}`, L + "/award"]);
    if (d.award?.deliverBy && !s.deliveredOn && soon(d.award.deliverBy, 10)) out.push([0, `${d.title}: delivery due ${say(d.award.deliverBy)}`, L + "/award"]);
    if (C.cents(s.invoiceAmt) && !C.cents(s.paidAmt) && C.isDay(s.payDue) && s.payDue < t) out.push([0, `${d.title}: government payment is late`, L + "/award"]); }
  for (const s of S.suppliers) if (soon(s.followUp, 0)) out.push([1, `Follow up with ${s.name}`, `suppliers/${s.id}`]);
  if (active().length && (!S.lastBackup || C.diffDays(S.lastBackup, t) >= 7)) out.push([2, S.lastBackup ? "Your last backup is over a week old" : "You haven't made a backup yet", "settings"]);
  if (feedAge() > 3) out.push([2, "The request list is more than 3 days old. Check SAM.gov directly", "find"]);
  return out.sort((a, b) => a[0] - b[0]);
}
const feedAge = () => feed().meta.fileDate ? Math.floor((Date.now() - Date.parse(feed().meta.fileDate)) / 864e5) : 999;
const setupDone = () => { const r = Start.ROADMAP.filter(x => !x.state || x.state === S.profile.state), live = r.filter(x => S.roadmap[x.id]?.status !== "na"); return [live.filter(x => S.roadmap[x.id]?.status === "done").length, live.length, live.find(x => !["done", "working"].includes(S.roadmap[x.id]?.status)) || null, live]; };

// ---- Shell and routing ----
const NAV = [["Overview", [["dashboard", "Dashboard", "home"], ["start", "Getting started", "start"]]], ["Business", [["find", "Find contracts", "find"], ["deals", "My deals", "deals"], ["suppliers", "Suppliers", "sup"], ["financials", "Financials", "money"], ["documents", "Documents", "docs"]]], ["Resources", [["compliance", "Compliance", "comp"], ["learn", "Learning center", "learn"], ["settings", "Settings", "set"]]]];
const parts = () => (location.hash.replace(/^#\/?/, "") || "dashboard").split("/").map(p => { try { return decodeURIComponent(p); } catch { return p; } });
let last = "", timer;
function render() {
  clearTimeout(timer);
  const [page, ...rest] = parts(), here = location.hash, moved = here !== last, act = document.activeElement, id = act?.id, sel = act && "selectionStart" in act && act.type !== "date" ? [act.selectionStart, act.selectionEnd] : null, y = scrollY;
  const scrolls = moved ? [] : $$("#view .scroll").map(e => e.scrollLeft), opened = moved ? [] : $$("#view details[id][open]").map(e => e.id);
  const v = Views[page]; let html;
  try { html = v ? v(...rest) : empty("Page not found", "That page doesn't exist.", go("dashboard", "Go to the dashboard", "btn")); }
  catch (e) { console.error(e); html = empty("This page couldn't be shown", "Your saved data is safe. Download a backup in Settings, then reload.", go("settings", "Open Settings", "btn")); }
  const inPractice = page === "deals" && rest[0] && deal(rest[0])?.practice;
  $("#view").innerHTML = `${notice ? `<div class="banner red">${esc(notice)}</div>` : ""}${inPractice ? '<div class="banner practice"><b>Practice only.</b> This deal is for learning and never counts in your business numbers.</div>' : ""}${html}`;
  $$("#nav a").forEach(a => { const on = a.dataset.p === page; a.classList.toggle("on", on); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
  const n = alerts().length; $("#bell").innerHTML = icon("bell") + (n ? `<b>${n}</b>` : ""); $("#bell").setAttribute("aria-label", n ? `Alerts, ${n} waiting` : "Alerts, none waiting");
  $("#today").textContent = new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  $("#fresh").textContent = feed().meta.fileDate ? "Requests from " + new Date(feed().meta.fileDate).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "No request data";
  $("#mode").hidden = !inPractice; $("#backbtn").hidden = page === "dashboard";
  document.documentElement.dataset.theme = S.theme; document.title = `${$("#view h1")?.textContent || "Contract Command"} | Contract Command`;
  if (moved) { scrollTo(0, 0); if (last) $("#view h1")?.focus({ preventScroll: true }); document.body.classList.remove("nav-open"); }
  else { opened.forEach(o => { const e = document.getElementById(o); if (e) e.open = true; }); $$("#view .scroll").forEach((e, i) => e.scrollLeft = scrolls[i] || 0); scrollTo(0, y); const e = id && document.getElementById(id); if (e && e !== act) { e.focus({ preventScroll: true }); if (sel && e.setSelectionRange) try { e.setSelectionRange(...sel); } catch {} } }
  last = here;
}
let down = false, waiting = false; // never redraw in the middle of a click
const later = ms => { clearTimeout(timer); timer = setTimeout(() => down ? waiting = true : render(), ms); };
addEventListener("pointerdown", () => down = true, true);
for (const e of ["pointerup", "pointercancel"]) addEventListener(e, () => { down = false; if (waiting) { waiting = false; later(60); } }, true);

function onField(e) {
  const el = e.target, path = el.dataset.b ?? el.dataset.f; if (path === undefined) return;
  const v = el.type === "checkbox" ? el.checked : el.value;
  if (el.dataset.f !== undefined) F[path] = v; else { set(path, v); Actions.changed?.(path, v, e.type); save(); }
  if (e.type === "input") { if (el.tagName !== "TEXTAREA" && !["date", "checkbox"].includes(el.type) && el.tagName !== "SELECT") later(450); }
  else if (el.type !== "date") later(30);
}
addEventListener("input", onField); addEventListener("change", onField);
addEventListener("focusout", e => { if ((e.target.type === "date" && e.target.dataset.b) || e.target.dataset.due) later(80); });
addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) { if (!e.target.closest("#pop")) $("#pop").hidden = true; return; }
  const fn = Actions[b.dataset.act]; if (fn) { if (b.dataset.act !== "alerts") $("#pop").hidden = true; fn(b.dataset.id, b.dataset.x, b); }
});
addEventListener("toggle", e => { const g = e.target.dataset?.guide; if (g && e.target.isConnected && guideHidden(g) === e.target.open) { S.learn["hide_" + g] = !e.target.open; save(); } }, true);
addEventListener("hashchange", render);
addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); Actions.search(); } if (e.key === "Escape") { $("#pop").hidden = true; document.body.classList.remove("nav-open"); } });
addEventListener("storage", e => { if (e.key === KEY && e.newValue && e.newValue !== mine) { try { S = C.load(JSON.parse(e.newValue)); render(); toast("Updated from another tab"); } catch {} } });

const Actions = {
  close: () => $("#dialog").close(), menu: () => { if (innerWidth > 900) { document.body.classList.toggle("slim"); } else document.body.classList.toggle("nav-open"); },
  back: () => history.length > 1 ? history.back() : location.hash = "#/dashboard",
  term(name) { const t = Learn.T.find(x => x.n === name); if (!t) return; dialog(`<h2>${esc(t.n)}</h2>${termBody(t)}`); },
  alerts() { const p = $("#pop"); if (!p.hidden) { p.hidden = true; return; } const a = alerts(); p.innerHTML = `<h2>Alerts</h2>${a.length ? `<ul>${a.map(([u, t, l]) => `<li><a href="#/${esc(l)}"><i class="dot ${["red", "amber", "gray"][u]}"></i>${esc(t)}</a></li>`).join("")}</ul>` : "<p>Nothing needs attention.</p>"}`; p.hidden = false; $$("a", p).forEach(x => x.onclick = () => p.hidden = true); },
  help() { const p = parts()[0], g = Learn.GUIDES[p] || Learn.GUIDES.dashboard; dialog(`<h2>Help with this page</h2><dl class="stack">${g.map((t, i) => `<div><dt>${Learn.GUIDE_HEADS[i]}</dt><dd>${esc(t)}</dd></div>`).join("")}</dl><p>${go("learn/words", "Look up a word")} or press Ctrl+K to search everything.</p>`); $$("#dialog a").forEach(a => a.onclick = () => $("#dialog").close()); },
  search() {
    dialog(`<h2>Search</h2><input id="q" type="text" placeholder="Deals, requests, suppliers, words" aria-label="Search everything" autocomplete="off"><div id="hits" aria-live="polite"></div>`);
    const run = () => { const q = $("#q").value.trim().toLowerCase(), hit = s => String(s || "").toLowerCase().includes(q), out = [];
      if (q.length < 2) { $("#hits").innerHTML = '<p class="mute">Type at least 2 letters.</p>'; return; }
      for (const [, l] of NAV) for (const [p, n] of l) if (hit(n)) out.push(["Page", n, p]);
      for (const d of S.deals) if (hit(d.title) || hit(d.sol) || hit(d.notes)) out.push([d.practice ? "Practice" : "Deal", d.title, `deals/${d.id}`]);
      for (const s of S.suppliers) if (hit(s.name) || hit(s.product)) out.push(["Supplier", s.name, `suppliers/${s.id}`]);
      for (const t of Learn.T) if (hit(t.n)) out.push(["Word", t.n, "learn/words/" + encodeURIComponent(t.n)]);
      for (const r of Start.ROADMAP) if (hit(r.title)) out.push(["Setup", r.title, "start/" + r.id]);
      for (const i of allRequests()) if (hit(i.t) || hit(i.sol)) out.push(["Request", i.t, "find/request/" + i.id]);
      $("#hits").innerHTML = out.length ? `<ul class="hits">${out.slice(0, 30).map(([k, t, l]) => `<li><a href="#/${esc(l)}"><span>${k}</span>${esc(t)}</a></li>`).join("")}</ul>${out.length > 30 ? `<p class="mute">Showing 30 of ${out.length}.</p>` : ""}` : "<p>No matches.</p>";
      $$("#hits a").forEach(a => a.onclick = () => $("#dialog").close()); };
    $("#q").oninput = run; $("#q").focus(); run();
  },
};
const termBody = t => `<p class="lead">${esc(t.m)}</p><dl class="stack"><div><dt>Why it matters</dt><dd>${esc(t.w)}</dd></div><div><dt>Made-up example</dt><dd>${esc(t.e)}</dd></div><div><dt>Common mistake</dt><dd>${esc(t.x)}</dd></div></dl>${t.s ? `<p>Official source: ${link(t.s[1], t.s[0])}</p>` : ""}`;
