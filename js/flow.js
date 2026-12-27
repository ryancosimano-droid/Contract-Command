/* Deal workflow, next actions, risk and decision reviews. Pure logic with fixed rules. Nothing here is AI. */
(function (root, make) { const node = typeof module === "object" && module.exports, m = make(node ? require("./core.js") : root.Core, node ? require("./safety.js") : root.Safety); if (node) module.exports = m; else root.Flow = m; })(this, function (C, Safety) {
"use strict";
const has = v => String(v ?? "").trim() !== "", at = (d, s) => C.stageNo(d.stage) >= C.stageNo(s), lost = d => ["Lost", "Passed", "Expired", "Canceled"].includes(d.stage);
const say = d => C.isDay(d) ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "an unknown date";
const n = (x, w, p = w + "s") => `${x} ${x === 1 ? w : p}`;

// ---- Business days and follow-ups ----
const weekend = d => [0, 6].includes(new Date(d + "T00:00:00Z").getUTCDay());
function addBiz(d, k) { let x = d; while (k > 0) { x = C.addDays(x, 1); if (!weekend(x)) k--; } return x; }
const back = (d, k) => { let x = d; while (k > 0) { x = C.addDays(x, -1); if (!weekend(x)) k--; } return x; };
/** Recommended personal deadlines, worked back from the government's. */
function dates(d, now = C.today()) {
  const due = (d.due || "").slice(0, 10); if (!C.isDay(due)) return [];
  const clamp = x => x < now ? now : x;
  return [["Contact three suppliers", 12], ["Send your questions to the buyer", 9], ["Have written supplier quotes", 6], ["Finish the money and risk checks", 4], ["Finish the government quote", 2], ["Send it, with a day to spare", 1]].map(([t, k]) => [t, clamp(back(due, k)), back(due, k) < now]);
}
/** Next contact for one supplier: two business days, then three, then a closing note. Stops when they ask. */
function cadence(d, q, now = C.today()) {
  if (!q) return { step: "none" };
  if (q.noContact || ["Unqualified"].includes(q.rel)) return { step: "stop", text: "They declined or asked for no more contact. Don't write again." };
  const mine = (d.comms || []).filter(m => m.sup === q.id), last = mine.filter(m => m.dir === "in").map(m => m.date).sort().pop() || "", sent = mine.filter(m => m.dir !== "in" && C.isDay(m.date) && m.date >= last).map(m => m.date).sort();
  if (!sent.length) return last ? { step: "reply", text: "They replied. Read it and decide your next move." } : { step: "first", when: now, text: "Send the first message." };
  if (sent.length > 3) return { step: "stop", text: "You have written enough. Move on to another supplier." };
  const lastDay = sent[sent.length - 1], due = (d.due || "").slice(0, 10); let when = addBiz(lastDay, sent.length === 1 ? 2 : 3); const cap = C.isDay(due) ? back(due, 4) : "";
  if (cap && when > cap && cap > lastDay) when = cap;
  return { step: ["", "second", "third", "close"][sent.length], when, text: ["", "Send a first follow-up.", "Send a second follow-up.", "Send a short closing note, then stop."][sent.length] };
}

// ---- Who carries the loss ----
const bizReal = s => s?.profile?.registered === "yes" && has(s.profile.regProof), shield = C.shield;
/** Splits every stress test into money you could owe personally and money the business could owe. */
function exposure(d, s) {
  const r = C.cash(d), personal = !shield(s) || r.guarantee === null || r.guarantee > 0, tests = C.stress(d).map(t => { const gap = !t.known ? null : t.covered ? 0 : t.need; return { ...t, personal: gap === null ? null : personal ? gap : Math.min(gap, r.guarantee || 0), business: gap === null ? null : personal ? 0 : gap }; });
  const top = k => tests.some(t => t[k] === null) ? null : Math.max(0, ...tests.map(t => t[k]));
  return { tests, personal: top("personal"), business: top("business"), who: personal ? shield(s) ? "A personal guarantee makes you liable, or hasn't been ruled out." : "Without a proven LLC or corporation, business debts can be your personal debts." : "The business would owe this. An LLC lowers your personal risk but doesn't remove it, for example if you sign personally.", upfront: r.unfunded, biz: r.bizFunds, credit: r.known && C.netDays(d.cash) !== null ? r.obligation : 0, debt: r.approved, guarantee: r.guarantee, owed: r.obligation, unsure: tests.filter(t => t.unsure).map(t => t.label), r };
}
/** Dates that don't fit together. */
function conflicts(d, now = C.today()) {
  const q = C.chosen(d) || {}, f = d.facts || {}, r = C.cash(d), out = [], add = (bad, t) => out.push([bad ? "red" : "amber", t]), D = C.isDay;
  if (D(q.validUntil)) { if (q.validUntil < now) add(1, `The supplier's price expired on ${say(q.validUntil)}.`); if (D(f.awardBy) && q.validUntil < f.awardBy) add(1, `The supplier's price ends ${say(q.validUntil)}, before the expected award on ${say(f.awardBy)}.`); if (D(f.holdUntil) && q.validUntil < f.holdUntil) add(1, `The government can use your quote until ${say(f.holdUntil)}, but the supplier's price ends ${say(q.validUntil)}.`); if (D(d.cash?.ordered) && d.cash.ordered > q.validUntil) add(1, "You plan to order after the supplier's price ends."); }
  else if (q.id) add(0, "The supplier's price has no end date.");
  if (D(q.cancelBy)) { if (D(f.awardBy) && q.cancelBy < f.awardBy) add(1, `Free cancellation ends ${say(q.cancelBy)}, before the expected award on ${say(f.awardBy)}.`); if (D(f.holdUntil) && q.cancelBy < f.holdUntil) add(1, `Free cancellation ends ${say(q.cancelBy)}, but the government can still award until ${say(f.holdUntil)}.`); if (q.cancelBy < now) add(1, "The free cancellation date has passed."); }
  if (q.id && !D(f.awardBy)) add(0, "The expected award date isn't known. Awards often take longer than 30 days, so don't rely on a 30-day window.");
  if (q.id && !D(f.holdUntil)) add(0, "It isn't known how long your government quote must stay valid.");
  if (D(f.deliverBy) && D(d.cash?.delivered) && d.cash.delivered > f.deliverBy) add(1, `Delivery is expected ${say(d.cash.delivered)}, after the ${say(f.deliverBy)} deadline.`);
  if (D(f.deliverBy) && D(d.cash?.ordered) && C.number(q.lead) && C.addDays(d.cash.ordered, C.number(q.lead)) > f.deliverBy) add(1, "The supplier's lead time runs past the delivery deadline.");
  if (r.buffer !== null && r.buffer < 0) add(1, `You owe the supplier ${n(-r.buffer, "day")} before the government is expected to pay.`);
  return out;
}

/** Highest supplier price each that still leaves the profit you want. */
function maxPrice(d, prefs) {
  const p = d.price || {}, sell = C.cents(p.price) ?? C.cents(d.facts?.target), qty = C.number(p.qty) || C.number(d.facts?.qty), fr = C.cents(p.freight), missing = []; if (!sell) missing.push("a rough government price"); if (!qty) missing.push("quantity"); if (fr === null) missing.push("freight");
  if (missing.length) return { unit: null, missing, parts: [] };
  const P = { ...C.PREFS, ...prefs }, want = Math.max(Math.ceil(sell * (C.number(P.minMargin) || 0) / 100), C.cents(P.minProfit) || 0), fee = Math.round(sell * (C.number(p.payPct) || 0) / 100), other = C.COSTS.filter(c => c[0] !== "freight").reduce((a, c) => a + (C.cents(p[c[0]]) || 0), 0), room = sell - want - fee - fr - other, fin = C.number(p.financePct) || 0, unit = Math.floor(room / (1 + fin / 100) / qty);
  return { unit: Math.max(0, unit), missing, parts: [["Government price", sell], ["Profit you want", -want], ["Freight", -fr], ["Other costs", -(other + fee)], ...(fin ? [["Financing", -(room - Math.round(room / (1 + fin / 100)))]] : [])] };
}

// ---- Government documents ----
const FILES = ["Solicitation", "Amendments", "Pricing schedule", "Technical specifications", "Supplier requirements", "Delivery instructions", "Payment instructions", "Evaluation criteria", "Required forms", "Contract clauses"], FILE_STATUS = ["Not found yet", "Not opened", "Partly read", "Read in full", "Can't be read", "Doesn't apply"];
const files = () => FILES.map(k => ({ id: C.uid(), kind: k, name: "", status: "Not found yet", note: "" }));
function coverage(d) {
  const f = d.files || [], ok = f.filter(x => (x.status === "Read in full" && has(x.name)) || (x.status === "Doesn't apply" && has(x.note)));
  return { total: f.length, done: ok.length, pct: f.length ? Math.round(ok.length / f.length * 100) : 0, unread: f.filter(x => x.status === "Can't be read").map(x => x.name || x.kind), missing: f.filter(x => !ok.includes(x) && x.status !== "Can't be read").map(x => x.kind) };
}
const KINDS = { "": "Not known", rfq: "Request for quotation (RFQ)", rfp: "Request for proposal (RFP)", ifb: "Invitation for bids (IFB)" };
const BIND = {
  "": "Find out which kind of request this is. The rules on when you're bound are different.",
  rfq: "Your quote isn't an offer, so the government can't accept it to make a contract. Its order is the offer. You're bound when you accept in writing, or by shipping or doing a substantial part of the work. Read this request for different wording.",
  rfp: "Your proposal is an offer. If the government accepts it, you're bound to perform. You can't simply walk away after winning.",
  ifb: "Your bid is an offer. After bids are opened, it generally can't be withdrawn freely, and an award binds you to perform." };
const BIND_SRC = [["FAR 13.004, legal effect of quotations", "https://www.acquisition.gov/far/13.004"], ["FAR 2.101, meaning of offer", "https://www.acquisition.gov/far/2.101"], ["Proposed FAR changes, September 18, 2026", "https://www.federalregister.gov/documents/2026/09/18/2026-19162/federal-acquisition-regulation-revolutionary-far-overhaul-parts-8-12-13-15-38-44-and-51"]];

// ---- Final award compared with what you sent ----
const SENT = { price: ["Total price", d => d.price?.price, "value", 1], qty: ["Quantity", d => d.price?.qty || d.facts?.qty, "qty", 2], product: ["Product", d => C.chosen(d)?.product || d.facts?.product, "product"], deliverBy: ["Delivery date", d => d.facts?.deliverBy, "deliverBy"], where: ["Delivery place", d => d.facts?.where, "where"], terms: ["Government payment terms", d => (d.cash?.govNet || "30") + " days", "payTerms"] };
const snapshot = d => Object.fromEntries(Object.entries(SENT).map(([k, x]) => [k, String(x[1](d) ?? "")]));
function compare(d) {
  const norm = (v, t) => t === 1 ? C.cents(v) : t === 2 ? C.number(v) : String(v || "").trim().toLowerCase();
  return Object.entries(SENT).map(([k, [label, , a, t]]) => { const sent = d.sent?.[k] || "", got = d.award?.[a] || ""; return { k, label, sent, got, t, field: a, state: !has(got) || !has(sent) ? "open" : norm(sent, t) === norm(got, t) ? "same" : "changed" }; });
}

// ---- Decision reviews ----
const REC = ["DO NOT PURSUE", "NEGOTIATE BETTER TERMS", "RESEARCH REQUIRED", "PROFESSIONAL REVIEW REQUIRED", "READY FOR OWNER REVIEW"];
/** Check states: ok, stop (can't go on), terms (a known term is unacceptable), open (not proven), pro (needs a professional). */
function checks(d, s) {
  const P = { ...C.PREFS, ...s.prefs }, f = C.funding(d, P), r = f.r, p = r.pricing, q = C.chosen(d), cv = coverage(d), x = exposure(d, s), ag = C.agreement(d, P), get = k => ag.find(a => a.k === k), cf = conflicts(d), out = [], comp = d.comp || {};
  const add = (k, label, state, why, tab) => out.push({ k, label, state, why, tab }), ev = (k, label, tab) => { const [ok, w] = C.proof(d, k); add(k, label, ok ? "ok" : "open", w, tab || C.FACTS[k][2]); };
  const past = C.stageNo(d.stage) < C.stageNo("Submitted") && C.deadline(d.due) && C.deadline(d.due) < new Date();
  d.canceled ? add("source", "The request is genuine and open", "stop", "The government canceled it.", "overview") : past ? add("source", "The request is genuine and open", "stop", "The deadline has passed.", "overview") : ev("source", "The request is genuine and open", "requirements");
  const rules = C.CORE_RULES, settled = rules.filter(k => C.ruleOk(comp[k])).length, no = rules.filter(k => comp[k]?.status === "no"), pro = Object.entries(comp).filter(([, v]) => v?.status === "pro").length;
  add("eligible", "Your business is eligible", comp.setaside?.status === "no" ? "stop" : no.length ? "stop" : pro ? "pro" : settled < rules.length ? "open" : "ok", comp.setaside?.status === "no" ? "You don't qualify for this set-aside." : no.length ? `${n(no.length, "key rule isn't", "key rules aren't")} met.` : pro ? `${n(pro, "rule")} marked for a professional.` : `${settled} of ${rules.length} key rules are proven.`, "compliance");
  add("documents", "Every document has been read", cv.total && cv.done === cv.total ? "ok" : "open", cv.unread.length ? `Can't be read: ${cv.unread.join(", ")}.` : `${cv.done} of ${cv.total || FILES.length} document types are covered.`, "documents");
  const am = (d.files || []).find(z => z.kind === "Amendments"); add("amend", "Amendments are current", d.amended ? "open" : am && ((am.status === "Read in full" && has(am.name)) || (am.status === "Doesn't apply" && has(am.note))) ? "ok" : "open", d.amended ? "The notice changed and hasn't been reviewed." : am && am.status !== "Not found yet" ? am.status + "." : "Check the notice for amendments.", "documents");
  add("sam", "Required registrations are active", comp.sam?.status === "no" ? "stop" : C.ruleOk(comp.sam) ? "ok" : "open", C.ruleOk(comp.sam) ? "Proof is recorded." : "SAM.gov registration isn't proven. It must be active when you quote and at award.", "compliance");
  const must = (d.reqs || []).filter(z => z.must !== false), bad = must.filter(z => z.status === "Does not match").length, good = must.filter(C.reqOk).length;
  add("spec", "The product meets every requirement", bad ? "stop" : must.length && good === must.length ? "ok" : "open", bad ? `The product fails ${n(bad, "requirement")}.` : `${good} of ${must.length} requirements are proven.`, "requirements");
  ev("legit", "The supplier is real"); ev("price", "The price is in writing");
  const bv = cf.filter(z => /supplier's price|order after/.test(z[1])); add("valid", "The price lasts long enough", bv.some(z => z[0] === "red") ? "terms" : C.proven(d, "valid") && !bv.length ? "ok" : "open", bv[0]?.[1] || C.proof(d, "valid")[1], "suppliers");
  const cond = ["binding", "conditional", "preaward", "cancelFee", "minimum", "deposit"].map(get), cb = cond.filter(z => z.state === "bad"), co = cond.filter(z => z.state === "open"), cancel = cf.find(z => /cancellation/i.test(z[1]));
  add("conditional", "You owe nothing if you lose", cb.length || cancel?.[0] === "red" ? "terms" : co.length ? "open" : "ok", cb[0]?.note || (cancel?.[0] === "red" ? cancel[1] : co.length ? `${n(co.length, "question has", "questions have")} no written answer.` : "The written terms protect you."), "risk/agreement");
  const upfront = ["prepay", "cod"].includes(d.cash?.term), contingent = d.cash?.term === "contingent"; add("credit", "Supplier credit is approved", upfront ? "terms" : contingent && C.proven(d, "terms") ? "ok" : C.proven(d, "credit") ? "ok" : "open", upfront ? "The supplier wants payment before the government pays." : contingent ? C.proof(d, "terms")[1] : C.proof(d, "credit")[1], "financials");
  const lim = C.cents(d.cash?.creditLimit), room = lim === null ? null : lim - otherCredit(d, s); add("room", "There is enough credit available", contingent ? "ok" : room === null || r.obligation === null ? "open" : room >= r.obligation ? "ok" : "terms", contingent ? "Payment follows the government's payment." : room === null ? "Add the credit limit the supplier approved." : room >= (r.obligation || 0) ? `${C.money(room)} is available.` : `Only ${C.money(Math.max(0, room))} is left after your other deals.`, "financials");
  const dl = cf.filter(z => /Delivery is expected|lead time/.test(z[1])); add("delivery", "Delivery is achievable", dl.length ? "terms" : C.proven(d, "delivery") && C.isDay(d.facts?.deliverBy) ? "ok" : "open", dl[0]?.[1] || (C.isDay(d.facts?.deliverBy) ? C.proof(d, "delivery")[1] : "The government's delivery date is missing."), "financials");
  const thin = p.complete && (p.margin < C.number(P.minMargin) || p.profit < C.cents(P.minProfit)); add("costs", "Costs are complete and profit is enough", p.complete && p.profit <= 0 ? "terms" : thin ? "terms" : p.complete && C.proven(d, "freight") ? "ok" : "open", !p.complete ? `Missing: ${[...p.missing, ...(p.price ? [] : ["your quote price"])].join(", ")}.` : thin ? `Profit is ${C.money(p.profit)} at ${p.margin.toFixed(1)}%. Your minimum is ${P.minMargin}% and ${C.money(C.cents(P.minProfit))}.` : C.proven(d, "freight") ? `Estimated profit is ${C.money(p.profit)}.` : "Freight: " + C.proof(d, "freight")[1].toLowerCase() + ".", "financials");
  ev("govpay", "Government payment terms are known");
  const kind = d.facts?.kind || ""; add("binding", "You know when you'd be bound", !kind ? "open" : kind !== "rfq" && !C.proven(d, "legal") ? "pro" : "ok", BIND[kind], "requirements");
  const nogap = C.GAPS.filter(g => !C.protectedBy(d, g[0])).length, st = f.tests.filter(t => (P.stress || []).includes(t.key) && !t.covered && (t.need === null || t.need > (C.cents(P.maxFunding) || 0)));
  add("stress", "The money still works when things go wrong", f.color === "gray" ? "open" : f.color === "red" || st.length ? "terms" : P.strict && nogap ? "open" : "ok", f.color === "gray" ? "Costs, terms or dates are missing." : f.color === "red" ? f.why[0] : st.length ? `${st[0].label}: you'd need ${C.money(st[0].need)}.` : P.strict && nogap ? `${n(nogap, "problem has", "problems have")} no written protection.` : "The tests you chose stay within your limits.", "risk");
  const ml = C.cents(P.maxExposure) || 0, g = r.guarantee; add("personal", "Your personal exposure is within your limit", g !== null && g > (C.cents(P.maxGuarantee) || 0) ? "terms" : x.personal === null || g === null ? "open" : P.strict && x.personal > ml ? "terms" : "ok", g !== null && g > (C.cents(P.maxGuarantee) || 0) ? `A ${C.money(g)} personal guarantee is above your limit.` : g === null ? "It isn't known whether a personal guarantee is required." : x.personal === null ? "It can't be worked out yet." : x.personal > ml ? `You could owe ${C.money(x.personal)} yourself. ${x.who}` : "No personal exposure was found in the tests. " + x.who, "risk");
  const sf = Safety.decide(d, s); add("safety", "Your financial safety policy", sf.ok ? "ok" : sf.k === "pro" ? "pro" : sf.fails.length ? "terms" : "open", sf.why, "risk/payments");
  add("forms", "Your quote package is complete", d.approved ? "ok" : "open", d.approved ? "You finished the final check." : "Finish the final check on the Documents tab.", "documents");
  return out;
}
/** Credit already used by other live deals with the same saved supplier. */
const otherCredit = (d, s) => { const b = C.chosen(d)?.book; return !b ? 0 : (s.deals || []).filter(o => o.id !== d.id && !o.practice === !d.practice && !C.CLOSED.includes(o.stage) && C.chosen(o)?.book === b && at(o, "Submitted")).reduce((a, o) => a + (C.cash(o).obligation || 0), 0); };
function decide(list) { const has1 = k => list.filter(c => c.state === k); const stop = has1("stop"), terms = has1("terms"), open = has1("open"), pro = has1("pro"); const [rec, why] = stop.length ? [REC[0], stop] : terms.length ? [REC[1], terms] : open.length ? [REC[2], open] : pro.length ? [REC[3], pro] : [REC[4], []]; return { rec, why, color: ["red", "amber", "gray", "amber", "green"][REC.indexOf(rec)] }; }
const submitReview = (d, s) => { const list = checks(d, s); return { list, ...decide(list), ok: list.filter(c => c.state === "ok").length }; };
function orderReview(d, s) {
  const base = checks(d, s).filter(c => !["documents", "forms", "source", "conditional"].includes(c.k)), cmp = compare(d), ch = cmp.filter(c => c.state === "changed"), op = cmp.filter(c => c.state === "open"), a = d.award || {}, out = [];
  const [aw, w] = C.proof(d, "award"); out.push({ k: "award", label: "The award is real", state: aw && a.official && a.called ? "ok" : "open", why: !aw ? w : a.official && a.called ? "Proof is recorded." : "Confirm the contract document, and call the office using the official notice.", tab: "award" });
  out.push({ k: "same", label: "The award matches your quote", state: ch.length ? "terms" : op.length ? "open" : "ok", why: ch.length ? `Changed: ${ch.map(c => c.label.toLowerCase()).join(", ")}. Resolve this in writing first.` : op.length ? `Not compared yet: ${op.map(c => c.label.toLowerCase()).join(", ")}.` : "Every item matches.", tab: "award" });
  const [rc, rw] = C.proof(d, "reconfirm"), fresh = rc && C.isDay(a.date) && d.ev.reconfirm.date >= a.date; out.push({ k: "reconfirm", label: "The supplier reconfirmed after the award", state: fresh ? "ok" : "open", why: rc && !fresh ? "The confirmation is older than the award." : rw, tab: "suppliers" });
  const list = [...out, ...base], r = decide(list), bound = at(d, "Award received") && !lost(d) && (a.accepted === true || at(d, "Supplier order placed") || ["rfp", "ifb"].includes(d.facts?.kind));
  const map = { "DO NOT PURSUE": "DON'T ORDER YET", "NEGOTIATE BETTER TERMS": "FIX THE TERMS FIRST", "RESEARCH REQUIRED": "PROOF IS MISSING", "PROFESSIONAL REVIEW REQUIRED": "PROFESSIONAL REVIEW REQUIRED", "READY FOR OWNER REVIEW": "READY FOR OWNER REVIEW" };
  return { list, ...r, rec: map[r.rec], bound, ok: list.filter(c => c.state === "ok").length, urgent: bound && r.why.length ? ["Don't ignore the contract. A warning here doesn't cancel what you owe.", "Call your backup supplier today and ask for a written quote.", "Tell the contracting officer in writing before a deadline is missed. Say what is wrong and when you'll know more.", "Ask for any change or extension in writing. Only the contracting officer can approve one.", "Call your APEX Accelerator or a lawyer today."] : [] };
}

return { safety: Safety, has, say, n, at, lost, addBiz, back, dates, cadence, bizReal, shield, exposure, conflicts, maxPrice, FILES, FILE_STATUS, files, coverage, KINDS, BIND, BIND_SRC, SENT, snapshot, compare, REC, checks, submitReview, orderReview, otherCredit };
});
