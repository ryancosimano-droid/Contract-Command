/* Pure logic: money, dates, pricing, cash flow, scoring and saved-data upgrades. No page code. */
(function (root, make) { const m = make(); if (typeof module === "object" && module.exports) module.exports = m; else root.Core = m; })(this, function () {
"use strict";
const SCHEMA = 2;
const DAY = 864e5;

// ---- Money is kept in whole cents. null means "unknown", which is never treated as zero. ----
function cents(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/[$,\s]/g, "");
  if (!/^\d*\.?\d*$/.test(s) || !/\d/.test(s)) return null;
  const [a, b = ""] = s.split(".");
  const n = Number(a || 0) * 100 + Math.round(Number("0." + (b || "0")) * 100);
  return Number.isSafeInteger(n) ? n : null;
}
const number = v => { const s = String(v ?? "").replace(/[,\s%]/g, ""); return /^\d*\.?\d+$|^\d+\.?$/.test(s) ? Number(s) : null; };
const pctOf = (c, p) => Math.round(c * p / 100);
function money(c, exact) {
  if (c === null || c === undefined || !Number.isFinite(c)) return "Unknown";
  const whole = !exact && c % 100 === 0;
  return (c < 0 ? "-$" : "$") + (Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
}

// ---- Dates are plain calendar days (YYYY-MM-DD), so time zones can't shift them. ----
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d || "") && !Number.isNaN(Date.parse(d + "T00:00:00Z"));
const addDays = (d, n) => isDay(d) && Number.isFinite(n) ? new Date(Date.parse(d + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10) : "";
const diffDays = (a, b) => isDay(a) && isDay(b) ? Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY) : null;
const later = (a, b) => !isDay(a) ? "" : !isDay(b) ? "" : a > b ? a : b;
const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const deadline = d => { if (!d) return null; const t = Date.parse(d.length === 10 ? d + "T23:59:00" : d); return Number.isNaN(t) ? null : new Date(t); };
const daysLeft = (d, now = new Date()) => { const t = deadline(d); return t ? Math.floor((t - now) / DAY) : null; };

// ---- Pricing ----
const COSTS = [ // key, label, group: landed cost gets the goods to the buyer; other is everything else
  ["freight", "Freight", "landed"], ["liftgate", "Liftgate delivery", "landed"], ["inside", "Inside delivery", "landed"], ["packaging", "Packaging and marking", "landed"],
  ["insurance", "Shipping insurance", "landed"], ["tax", "Taxes you can't avoid", "landed"], ["install", "Installation", "other"], ["training", "Training", "other"],
  ["inspection", "Inspection", "other"], ["warranty", "Warranty reserve", "other"], ["returns", "Return exposure", "other"], ["admin", "Admin expenses", "other"],
  ["contingency", "Contingency", "other"], ["other", "Other expenses", "other"]];
function pricing(p = {}) {
  const unit = cents(p.unit), qty = number(p.qty), price = cents(p.price), feePct = number(p.financePct) || 0, payPct = number(p.payPct) || 0;
  const missing = [];
  if (unit === null) missing.push("supplier unit price");
  if (!qty) missing.push("quantity");
  if (cents(p.freight) === null) missing.push("freight (enter 0 if it is included)");
  const product = unit !== null && qty ? Math.round(unit * qty) : null;
  let landedExtra = 0, other = 0;
  for (const [k, , g] of COSTS) { const c = cents(p[k]) || 0; if (g === "landed") landedExtra += c; else other += c; }
  const finance = product === null ? 0 : pctOf(product, feePct);
  const payFee = price === null ? 0 : pctOf(price, payPct);
  const landed = product === null ? null : product + landedExtra;
  const fixed = landed === null ? null : landed + other + finance;
  const total = fixed === null ? null : fixed + payFee;
  // Fees charged as a share of the selling price sit in the denominator, not in the fixed costs.
  const priceFor = m => fixed === null || m + payPct >= 100 ? null : Math.ceil(fixed / (1 - (m + payPct) / 100) - 1e-6);
  const ok = total !== null && price;
  const profit = ok ? price - total : null, gross = landed !== null && price ? price - landed : null;
  return { unit, qty, price, product, landed, finance, payFee, fixed, total, missing, complete: !missing.length && !!price,
    breakEven: priceFor(0), priceFor, profit, gross,
    grossMargin: gross === null ? null : gross / price * 100, margin: ok ? profit / price * 100 : null, markup: ok && total ? profit / total * 100 : null,
    perUnit: ok && qty ? Math.round(profit / qty) : null };
}

// ---- Cash timing ----
const TERMS = { "": "Not known yet", prepay: "Pay before shipping", cod: "Pay on delivery", net15: "Net 15", net30: "Net 30", net45: "Net 45", net60: "Net 60", net90: "Net 90",
  milestone: "Milestone payments", contingent: "After the government pays, in writing", pofin: "Purchase order financing", factoring: "Invoice factoring", otherterm: "Other written terms" };
const NET = { net15: 15, net30: 30, net45: 45, net60: 60, net90: 90 };
const PREFS = { maxFunding: "0", maxGuarantee: "0", maxBorrow: "0", minNet: "60", buffer: "15", minMargin: "15", minProfit: "250", stress: ["gov15", "deliver14", "freight"] };
const STRESS = {
  gov15: "Government pays 15 days late", gov30: "Government pays 30 days late", gov60: "Government pays 60 days late", deliver14: "Delivery is 14 days late",
  reject: "Invoice is rejected, adding 21 days", price: "Supplier raises the price 10%", freight: "Freight costs $500 more", damage: "Goods are rejected and replaced once", cancel: "Supplier cancels, and a new one costs 20% more" };

function cash(deal, opt = {}) {
  const p = pricing(deal.price || {}), c = deal.cash || {}, unknown = [...p.missing], ev = [];
  const bump = (d, n) => n ? addDays(d, n) : d;
  if (!p.price) unknown.push("your quote price");
  const term = c.term || "", slip = opt.deliver || 0;
  if (!term) unknown.push("supplier payment terms");
  let delivered = bump(c.delivered || "", slip);
  let accepted = isDay(c.accepted) ? bump(c.accepted, slip) : isDay(delivered) ? addDays(delivered, number(c.inspect) ?? 7) : "";
  let invoiced = isDay(c.invoiced) ? bump(c.invoiced, slip) : accepted;
  if (opt.reinvoice) invoiced = addDays(invoiced, opt.reinvoice);
  const govNet = number(c.govNet) ?? 30;
  const contractDue = addDays(later(accepted, invoiced), govNet);
  // A date typed in by the user wins, then the same delays are added to it.
  const base = isDay(c.govPaid) ? addDays(c.govPaid, slip + (opt.reinvoice || 0)) : contractDue;
  const govPaid = bump(base, opt.gov || 0);
  if (!govPaid) unknown.push("delivery or acceptance date");
  const extra = opt.extra || 0, supplierCost = p.product === null ? null : Math.round(p.product * (1 + (opt.costUp || 0) / 100));
  const order = c.ordered || "", start = term === "contingent" ? govPaid : c.start || "";
  const startsOnDelivery = c.startFrom === "delivery";
  const termStart = start && startsOnDelivery ? bump(start, slip) : start;
  const depositSet = c.deposit === undefined || String(c.deposit).trim() === "" ? null : cents(c.deposit);
  const deposit = depositSet || 0;
  let supplierDue = "";
  if (term === "prepay") supplierDue = order;
  else if (term === "cod") supplierDue = delivered;
  else if (NET[term]) supplierDue = addDays(termStart, NET[term]);
  else if (term === "contingent") supplierDue = addDays(govPaid, number(c.contDays) ?? 0);
  else if (term) supplierDue = c.due || "";
  if (term && !supplierDue) unknown.push(term === "prepay" ? "order date" : term === "cod" ? "delivery date" : NET[term] ? "the date the supplier's payment clock starts" : "supplier payment date");
  if (deposit && !isDay(order)) unknown.push("deposit date");
  const known = !unknown.length;
  let need = null, unfunded = null, lowest = "";
  if (known) {
    const rest = p.total - p.product - p.payFee + extra;
    if (deposit) ev.push([order, -Math.min(deposit, supplierCost), "Deposit to supplier"]);
    if (supplierCost - deposit > 0) ev.push([supplierDue, -(supplierCost - deposit), "Pay supplier"]);
    const restDate = isDay(c.freightDue) ? c.freightDue : supplierDue;
    if (rest) ev.push([restDate, -rest, "Freight and other costs"]);
    if (opt.replace) ev.push([addDays(supplierDue, 14), -supplierCost, "Pay for replacements"]);
    ev.push([govPaid, p.price - p.payFee, "Government pays you"]);
    ev.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]);
    let run = 0, low = 0;
    for (const e of ev) { run += e[1]; e.push(run); if (run < low) { low = run; lowest = e[0]; } if (e[0] <= govPaid && run < 0 && !lowest) lowest = e[0]; }
    need = low ? -low : 0;
    unfunded = Math.max(0, need - (c.financeOk ? cents(c.financing) || 0 : 0));
  }
  return { known, unknown: [...new Set(unknown)], events: ev, need, unfunded, lowest, supplierDue, termStart, delivered, accepted, invoiced, contractDue, govPaid,
    buffer: supplierDue && govPaid ? diffDays(govPaid, supplierDue) : null, obligation: supplierCost, deposit, depositKnown: depositSet !== null || term === "prepay" || term === "contingent",
    guarantee: c.guarantee === "none" ? 0 : cents(c.guaranteeAmt) !== null && c.guarantee === "yes" ? cents(c.guaranteeAmt) : null, borrowed: need === null ? null : need - unfunded, documented: !!c.documented, pricing: p };
}
const STRESS_OPT = d => ({ gov15: { gov: 15 }, gov30: { gov: 30 }, gov60: { gov: 60 }, deliver14: { deliver: 14 }, reject: { reinvoice: 21 }, price: { costUp: 10 }, freight: { extra: 50000 }, damage: { replace: true, deliver: 30 }, cancel: { costUp: 20, deliver: 14 } });
const stress = deal => Object.entries(STRESS_OPT(deal)).map(([k, o]) => { const r = cash(deal, o); return { key: k, label: STRESS[k], known: r.known, need: r.unfunded, buffer: r.buffer }; });

function funding(deal, prefs = PREFS) {
  const r = cash(deal), lim = cents(prefs.maxFunding) ?? 0, gl = cents(prefs.maxGuarantee) ?? 0, bl = cents(prefs.maxBorrow) ?? 0, tests = stress(deal), why = [];
  if (r.guarantee !== null && r.guarantee > gl) return { color: "red", label: "Over your limit", why: [`The personal guarantee of ${money(r.guarantee)} is above your ${money(gl)} limit.`], r, tests };
  if (!r.known) return { color: "gray", label: "Not enough information", why: r.unknown.map(u => `Missing: ${u}.`), r, tests };
  if (r.unfunded > lim) why.push(`You would need ${money(r.unfunded)} of your own money. Your limit is ${money(lim)}.`);
  if (r.borrowed > bl) why.push(`This relies on ${money(r.borrowed)} of borrowed money. Your limit is ${money(bl)}.`);
  if (why.length) return { color: "red", label: "Over your limit", why, r, tests };
  if (!r.documented) why.push("The supplier's payment terms aren't confirmed in writing.");
  if (r.guarantee === null) why.push("You haven't confirmed whether a personal guarantee is required.");
  if (!r.depositKnown) why.push("You haven't confirmed whether a deposit is required.");
  const want = number(prefs.buffer) ?? 0;
  if (r.buffer !== null && r.buffer < want && deal.cash?.term !== "contingent") why.push(`There are ${r.buffer} days between getting paid and paying the supplier. You prefer ${want}.`);
  if (NET[deal.cash?.term] && NET[deal.cash.term] < (number(prefs.minNet) ?? 0)) why.push(`${TERMS[deal.cash.term]} is shorter than the Net ${prefs.minNet} you prefer.`);
  for (const t of tests) if ((prefs.stress || []).includes(t.key) && t.need > lim) why.push(`${t.label}: you would need ${money(t.need)}.`);
  return why.length ? { color: "yellow", label: "Review the risks", why, r, tests } : { color: "green", label: "Within your limits", why: ["Written terms exist, and the tests you chose stay within your limits. You still owe the supplier if something goes wrong."], r, tests };
}

// ---- Score: only documented evidence earns points ----
const FACTORS = [["eligible", "Eligibility and compliance", 20], ["supplier", "Supplier", 15], ["spec", "Product match", 15], ["finance", "Financial feasibility", 20], ["profit", "Profitability", 15], ["delivery", "Delivery", 10], ["admin", "Simplicity", 5]];
const QUOTE_STEPS = ["Discovered", "Product listing found", "Public price found", "Contacted", "Written quote received", "Specifications verified", "Inventory confirmed", "Payment terms approved", "Fulfillment confirmed"];
const CLOSED = ["Closed", "Lost", "Passed", "Expired", "Canceled"];
const STAGES = ["Discovered", "Initial review", "Eligibility review", "Supplier research", "Supplier quote requested", "Supplier quote received", "Product verification", "Financial review", "Compliance review",
  "Government quote preparation", "Owner review", "Submitted", "Awaiting decision", "Award received", "Award verification", "Supplier order placed", "In transit", "Delivered", "Accepted", "Invoiced", "Government payment received", "Supplier payment completed", "Closed"];
const SIDE = ["On hold", "Lost", "Passed", "Expired", "Canceled"];
const stageNo = s => STAGES.indexOf(s);
const chosen = d => (d.quotes || []).find(q => q.id === d.chosen) || null;
const CORE_RULES = ["sam", "business", "setaside", "nmr", "origin", "prohibited", "authorized"];

function score(deal, state, opp) {
  const prefs = { ...PREFS, ...state.prefs }, w = Object.fromEntries(FACTORS.map(([k, , d]) => [k, number(prefs["w_" + k]) ?? d]));
  const f = funding(deal, prefs), p = f.r.pricing, out = [], comp = deal.comp || {}, q = chosen(deal);
  const add = (k, part, known, why) => { const [, label] = FACTORS.find(x => x[0] === k); out.push({ key: k, label, max: w[k], got: Math.round(w[k] * Math.max(0, Math.min(1, part)) * 10) / 10, known: Math.max(0, Math.min(1, known)), why }); };
  const rules = CORE_RULES.map(k => comp[k]?.status || "unknown"), good = rules.filter(s => s === "yes" || s === "na").length, done = rules.filter(s => s !== "unknown").length;
  add("eligible", good / rules.length, done / rules.length, `${good} of ${rules.length} key rules are satisfied or don't apply. ${rules.length - done} are unknown.`);
  const step = q ? QUOTE_STEPS.indexOf(q.step) : -1;
  add("supplier", step < 0 ? 0 : step / (QUOTE_STEPS.length - 1), step < 0 ? 0 : Math.min(1, step / 4), q ? `Chosen supplier stage: ${q.step}.` : "No supplier is chosen for this deal.");
  const reqs = deal.reqs || [], yes = reqs.filter(r => r.status === "Verified match").length, set = reqs.filter(r => r.status !== "Unknown").length;
  add("spec", reqs.length ? yes / reqs.length : 0, reqs.length ? set / reqs.length : 0, reqs.length ? `${yes} of ${reqs.length} requirements are verified.` : "No requirements are listed yet.");
  add("finance", { green: 1, yellow: .5, red: 0, gray: 0 }[f.color], f.color === "gray" ? 0 : f.color === "yellow" ? .7 : 1, `Funding check: ${f.label.toLowerCase()}.`);
  const mm = number(prefs.minMargin) || 15;
  add("profit", p.complete ? p.margin / mm : 0, p.complete ? 1 : 0, p.complete ? `Estimated margin is ${p.margin.toFixed(1)}%. Your target is ${mm}%.` : `Missing: ${[...p.missing, ...(p.price ? [] : ["your quote price"])].join(", ")}.`);
  const facts = deal.facts || {}, late = isDay(facts.deliverBy) && isDay(deal.cash?.delivered) ? deal.cash.delivered > facts.deliverBy : null;
  add("delivery", late === null ? 0 : late ? 0 : facts.where ? 1 : .6, (facts.where ? .4 : 0) + (late === null ? 0 : .6), late === null ? "Add the required and expected delivery dates." : late ? "Expected delivery is after the government's deadline." : facts.where ? "Expected delivery meets the deadline." : "The dates work, but the delivery place is unknown.");
  const hard = [["install", "installation"], ["training", "training"]].filter(([k]) => /^yes/i.test(facts[k] || "")), flags = (opp?.flags || []).filter(x => x !== "date");
  const admin = Math.max(0, 1 - hard.length * .3 - flags.length * .25), seen = ["install", "training", "respond"].filter(k => facts[k]).length;
  add("admin", seen ? admin : 0, seen / 3, seen ? hard.length || flags.length ? `Extra work: ${[...hard.map(x => x[1]), ...flags].join(", ")}.` : "No extra work found so far." : "Add how to respond, and whether installation or training is needed.");
  const max = out.reduce((a, x) => a + x.max, 0) || 1;
  const total = Math.round(out.reduce((a, x) => a + x.got, 0) / max * 100), evidence = Math.round(out.reduce((a, x) => a + x.known * x.max, 0) / max * 100), blocks = blockers(deal, state, f);
  let rec = "Worth researching";
  if (deal.practice) rec = "Practice only";
  else if (blocks.some(b => b.fatal)) rec = "Pass";
  else if (!q) rec = "Find suppliers";
  else if (step < 4) rec = "Awaiting supplier information";
  else if (f.color !== "green") rec = "Financial review required";
  else if (blocks.length || good < rules.length) rec = "Compliance review required";
  else if (evidence >= 85 && total >= 70) rec = "Ready for owner review";
  return { factors: out, total, evidence, rec, blockers: blocks, funding: f };
}

function blockers(deal, state, f = funding(deal, { ...PREFS, ...state.prefs }), now = new Date()) {
  const b = [], comp = deal.comp || {}, add = (key, text, fatal) => b.push({ key, text, fatal: !!fatal }), before = stageNo(deal.stage) < stageNo("Submitted");
  const due = deadline(deal.due);
  if (before && due && due < now) add("expired", "The quote deadline has passed.", true);
  if (deal.canceled) add("canceled", "The request is marked canceled.", true);
  if (comp.setaside?.status === "no") add("setaside", "You don't qualify for the group this request is reserved for.", true);
  if (comp.sam?.status !== "yes" && comp.sam?.status !== "na") add("sam", "Your SAM.gov registration isn't confirmed active.");
  const bad = (deal.reqs || []).filter(r => r.must !== false && r.status === "Does not match"), open = (deal.reqs || []).filter(r => r.must !== false && ["Unknown", "Requires clarification", "Potential match"].includes(r.status));
  if (bad.length) add("mismatch", `The product fails ${bad.length} required ${bad.length === 1 ? "item" : "items"}.`);
  if (open.length) add("open", `${open.length} required ${open.length === 1 ? "item isn't" : "items aren't"} proven yet.`);
  if (!(deal.reqs || []).length) add("noreqs", "The government's requirements haven't been listed.");
  if (isDay(deal.facts?.deliverBy) && isDay(deal.cash?.delivered) && deal.cash.delivered > deal.facts.deliverBy) add("late", "The expected delivery date is after the deadline.");
  const q = chosen(deal);
  if (!q || QUOTE_STEPS.indexOf(q.step) < 4) add("quote", "There is no written supplier quote.");
  else if (isDay(q.validUntil) && q.validUntil < today()) add("quoteold", "The supplier's quote has expired.");
  if (f.color === "red") add("money", f.why[0]);
  if (f.color === "gray") add("moneyunknown", "Your financial exposure can't be worked out yet.");
  if (comp.authorized?.status === "no") add("auth", "Required manufacturer authorization is missing.");
  for (const [k, v] of Object.entries(comp)) if (v?.status === "no" && !["setaside", "sam", "authorized"].includes(k)) add("rule_" + k, "A compliance rule is marked not satisfied.");
  if (deal.amended) add("amended", "The request changed and you haven't reviewed the new version.");
  return b;
}

// ---- Saved data ----
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const str = (v, n = 4000) => v === null || v === undefined || typeof v === "object" ? "" : String(v).slice(0, n);
const ID = /^[\w-]{1,60}$/;
const blank = () => ({ schema: SCHEMA, deals: [], suppliers: [], prefs: { ...PREFS, stress: [...PREFS.stress] }, roadmap: {}, learn: {}, seen: {}, watch: [], searches: [], imported: [], log: [], profile: { name: "", business: "", state: "" }, beginner: true, theme: "auto", lastBackup: "", upgraded: "" });
function newDeal(o = {}) {
  return { id: uid(), title: "", sol: "", opp: "", practice: false, stage: "Discovered", due: "", url: "", agency: "", setaside: "", facts: {}, reqs: [], quotes: [], chosen: "", price: {}, cash: {}, comp: {}, tasks: [], comms: [], docs: [], award: {}, ship: {}, log: [], notes: "", fp: "", amended: false, canceled: false, created: today(), ...o };
}
const V1_STAGE = { Checking: "Initial review", "Supplier confirmed": "Supplier quote received", "Quoted to government": "Submitted", Won: "Award received", Delivered: "Delivered", Paid: "Government payment received", Passed: "Passed" };
const V1_TERM = { upfront: "prepay", later: "otherterm", finance: "pofin" };
const V1_PRACTICE = ["scrubber", "displays", "batteries", "fence"];
function fromV1(old) {
  const s = blank();
  for (const d of old.deals) {
    if (!d || !ID.test(d.id)) continue;
    const n = newDeal({ id: d.id, title: str(d.t, 200), stage: V1_STAGE[d.stage] || "Initial review", due: str(d.due, 40), opp: /^[0-9a-f]{32}$/.test(d.lead || "") ? d.lead : "", notes: str(d.notes), practice: V1_PRACTICE.includes(d.id) });
    if (n.opp) n.url = `https://sam.gov/workspace/contract/opp/${n.opp}/view`;
    n.price = { unit: str(d.cost, 30), qty: str(d.qty, 30), freight: str(d.ship, 30), other: str(d.other, 30), price: str(d.price, 30) };
    n.cash = { term: V1_TERM[d.pay] || "" };
    if (d.supplier || d.cost || d.hold) {
      const q = { id: "q" + d.id, name: str(d.supplier, 200) || "Supplier from your old deal", step: "Discovered", unit: str(d.cost, 30), freight: str(d.ship, 30), validUntil: isDay(d.hold) ? d.hold : "", notes: "Moved from the earlier version. Confirm that you have this in writing." };
      n.quotes.push(q); n.chosen = q.id;
    }
    n.log.push({ id: "l" + d.id, at: today(), text: "Moved from the earlier version" });
    s.deals.push(n);
  }
  const o = old.set || {}, map = { safety: "practice", state: "local", permit: "salestax", name: "structure", bizname: "structure", ein: "ein", sam: "sam", advice: "help", sc: "secondstate" };
  for (const [k, v] of Object.entries(map)) if (o[k] === true) s.roadmap[v] = { status: "done", note: "Ticked in the earlier version" };
  s.profile.name = str(o.name === true ? "" : o.name, 120);
  s.upgraded = today();
  return s;
}
const plain = v => !!v && typeof v === "object" && !Array.isArray(v);
function tidy(v, depth = 0) { // keeps simple data only, and drops keys that could change object behaviour
  if (v === null || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) return v;
  if (typeof v === "string") return v.slice(0, 20000);
  if (depth > 7) return "";
  if (Array.isArray(v)) return v.slice(0, 5000).map(x => tidy(x, depth + 1));
  if (plain(v)) return Object.fromEntries(Object.entries(v).filter(([k]) => !["__proto__", "constructor", "prototype"].includes(k)).slice(0, 5000).map(([k, x]) => [k.slice(0, 80), tidy(x, depth + 1)]));
  return "";
}
function load(raw) {
  if (!plain(raw) || !Array.isArray(raw.deals)) throw new Error("This isn't a Contract Command backup.");
  if (!raw.schema) return fromV1(raw);
  if (raw.schema > SCHEMA) throw new Error("This backup came from a newer version of the site.");
  const t = tidy(raw), s = { ...blank() };
  for (const k of Object.keys(s)) if (k in t && Array.isArray(s[k]) === Array.isArray(t[k]) && plain(s[k]) === plain(t[k])) s[k] = t[k];
  s.schema = SCHEMA;
  s.prefs = { ...PREFS, ...s.prefs }; if (!Array.isArray(s.prefs.stress)) s.prefs.stress = [...PREFS.stress];
  s.profile = { ...blank().profile, ...s.profile };
  const ids = new Set();
  const list = (a, fix) => (a || []).filter(x => plain(x) && ID.test(x.id) && !ids.has(x.id) && ids.add(x.id)).map(fix || (x => x));
  s.deals = list(s.deals, d => {
    const n = { ...newDeal(), ...d };
    for (const k of ["reqs", "quotes", "tasks", "comms", "docs", "log"]) n[k] = Array.isArray(n[k]) ? n[k].filter(plain).map(x => ID.test(x.id || "") ? x : { ...x, id: uid() }) : [];
    for (const k of ["facts", "price", "cash", "comp", "award", "ship"]) if (!plain(n[k])) n[k] = {};
    if (!STAGES.includes(n.stage) && !SIDE.includes(n.stage)) n.stage = "Discovered";
    if (n.url && !/^https?:\/\//i.test(n.url)) n.url = "";
    return n;
  });
  ids.clear(); s.suppliers = list(s.suppliers);
  s.imported = (s.imported || []).filter(plain).filter(x => ID.test(x.id || ""));
  return s;
}
/** Combines a backup with what is already saved. Items with the same id keep the copy already here. */
function merge(cur, add) {
  const out = JSON.parse(JSON.stringify(cur)); let added = 0, kept = 0;
  for (const k of ["deals", "suppliers", "imported"]) { const have = new Set(out[k].map(x => x.id)); for (const x of add[k]) if (have.has(x.id)) kept++; else { out[k].push(x); added++; } }
  for (const k of ["roadmap", "learn", "seen"]) out[k] = { ...add[k], ...out[k] };
  return { state: out, added, kept };
}

// ---- Money totals. Practice deals never count. ----
function totals(deals) {
  const t = { potential: 0, awarded: 0, invoiced: 0, collected: 0, owed: 0, unpaid: 0, realized: 0, realizedCount: 0 };
  for (const d of deals) {
    if (d.practice) continue;
    const p = pricing(d.price), n = stageNo(d.stage), a = d.award || {}, s = d.ship || {};
    if (n >= 0 && n < stageNo("Award received") && p.profit > 0 && p.complete) t.potential += p.profit;
    const won = cents(a.value); if (won) t.awarded += won;
    const inv = cents(s.invoiceAmt) || 0, got = cents(s.paidAmt) || 0, sup = cents(s.supplierOwed) || 0, supPaid = cents(s.supplierPaid) || 0;
    t.invoiced += inv; t.collected += got; t.unpaid += Math.max(0, inv - got); t.owed += Math.max(0, sup - supPaid);
    if (d.stage === "Closed" && got && cents(s.finalCost) !== null) { t.realized += got - cents(s.finalCost); t.realizedCount++; }
  }
  return t;
}
/** Stops a cell being run as a formula when a file is opened in a spreadsheet. */
const safeCell = v => { const s = String(v ?? ""); return /^[=+\-@\t\r]/.test(s) && !/^-?\$?[\d,.]+%?$/.test(s) ? "'" + s : s; };

return { SCHEMA, COSTS, TERMS, NET, PREFS, STRESS, FACTORS, QUOTE_STEPS, STAGES, SIDE, CLOSED, CORE_RULES, cents, number, money, isDay, addDays, diffDays, today, deadline, daysLeft, pricing, cash, stress, funding, score, blockers, stageNo, chosen, uid, blank, newDeal, load, merge, totals, safeCell, tidy };
});
