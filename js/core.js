/* Pure logic: money, dates, pricing, cash flow, scoring and saved-data upgrades. No page code. */
(function (root, make) { const m = make(); if (typeof module === "object" && module.exports) module.exports = m; else root.Core = m; })(this, function () {
"use strict";
const SCHEMA = 4;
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
  ["freight", "Freight", "landed"], ["liftgate", "Liftgate delivery", "landed"], ["inside", "Inside delivery", "landed"], ["packaging", "Packaging and marking", "landed"], ["handling", "Handling", "landed"],
  ["insurance", "Shipping insurance", "landed"], ["tax", "Taxes you can't avoid", "landed"], ["install", "Installation", "other"], ["training", "Training", "other"],
  ["inspection", "Inspection", "other"], ["warranty", "Warranty reserve", "other"], ["returns", "Return exposure", "other"], ["replacement", "Replacement reserve", "other"], ["compliance", "Compliance costs", "other"], ["admin", "Admin expenses", "other"],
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
const TERMS = { "": "Not known yet", prepay: "Pay before shipping", cod: "Pay on delivery", net15: "Net 15", net30: "Net 30", net45: "Net 45", net60: "Net 60", net90: "Net 90", netx: "Other net days",
  milestone: "Milestone payments", contingent: "After the government pays, in writing", pofin: "Purchase order financing", factoring: "Invoice factoring", otherterm: "Other written terms" };
const NET = { net15: 15, net30: 30, net45: 45, net60: 60, net90: 90 };
const netDays = c => c?.term === "netx" ? number(c.netDays) : NET[c?.term] ?? null;
const PREFS = { strict: true, maxFunding: "0", maxDeposit: "0", maxGuarantee: "0", maxCard: "0", maxBorrow: "0", maxPreAward: "0", maxCancelFee: "0", maxExposure: "0", maxUnfunded: "0", maxCollateral: "0", minNet: "90", buffer: "30", minMargin: "15", minProfit: "250", alertDays: "14, 7, 3, 1", stress: ["gov15", "gov30", "gov60", "gov90", "dispute", "never", "govreject", "cancel", "deliver14", "freight2", "price"] };
const V3_STRESS = "gov15,gov30,deliver14,freight2,price"; // the earlier default test list
const OLD_PREFS = { minNet: "60", buffer: "15", stress: "gov15,deliver14,freight" }; // earlier defaults, tightened on upgrade unless the user changed them

// ---- Evidence: how strongly a fact is supported ----
const EVIDENCE = { "": "Unknown", estimate: "Your estimate", listing: "Public listing", ad: "Supplier advertisement", verbal: "Spoken statement", written: "Written supplier confirmation", quote: "Formal quotation", credit: "Approved credit", agreement: "Signed agreement", solicitation: "Government solicitation", amendment: "Government amendment", award: "Official award", pro: "Professional review", completed: "Completed transaction" };
const STRONG = ["written", "quote", "credit", "agreement", "solicitation", "amendment", "award", "pro", "completed"], SUPPLIER = ["written", "quote", "agreement"];
// key: [label, evidence types that count, tab, value it supports, true when tied to the chosen supplier]
const FACTS = {
  price: ["Supplier price", ["quote", "agreement"], "suppliers", d => d.price?.unit, 1], freight: ["Freight cost", SUPPLIER, "suppliers", d => d.price?.freight, 1], valid: ["How long the price is good for", SUPPLIER, "suppliers", d => chosen(d)?.validUntil, 1],
  stock: ["Stock or production", SUPPLIER, "suppliers", d => d.facts?.product, 1], delivery: ["Delivery date", SUPPLIER, "suppliers", d => d.cash?.delivered, 1], terms: ["Payment terms", ["written", "quote", "agreement", "credit"], "financials", d => [d.cash?.term, d.cash?.netDays, d.cash?.start].join("|"), 1],
  credit: ["Approved credit for your business", ["credit", "agreement"], "financials", d => d.price?.unit + "|" + d.price?.qty + "|" + (d.cash?.creditLimit || ""), 1], deposit: ["Deposit", SUPPLIER, "financials", d => d.cash?.deposit, 1], guarantee: ["Personal guarantee and collateral", ["written", "quote", "agreement", "credit"], "financials", d => (d.cash?.guarantee || "") + "|" + (d.cash?.hasCollateral || ""), 1],
  legit: ["The supplier is a real business", ["written", "quote", "agreement", "pro", "completed"], "suppliers", d => chosen(d)?.name, 1], govpay: ["Government payment terms", ["solicitation", "amendment", "award"], "financials", d => d.cash?.govNet || "30"], source: ["The request is genuine and current", ["solicitation", "amendment"], "requirements", d => d.opp + "|" + d.due],
  docs: ["Every government document has been read", ["solicitation", "amendment"], "documents", d => (d.files || []).map(f => f.name + f.status).join("|")], legal: ["A professional reviewed the contract terms", ["pro"], "compliance", d => d.sol + "|" + d.facts?.kind],
  award: ["The award is real", ["award"], "award", d => d.award?.number], reconfirm: ["Supplier reconfirmed price, stock and terms after the award", SUPPLIER, "suppliers", d => [d.price?.unit, d.award?.qty, d.award?.deliverBy].join("|"), 1] };
const snap = (d, k) => String(FACTS[k][3](d) ?? "");
/** Returns [proven, reason]. A type on its own is never enough: it needs a source and a date, and must still match the deal. */
function proof(d, k) {
  const e = d.ev?.[k] || {}, [, ok, , , sup] = FACTS[k];
  if (!e.type) return [false, "No evidence recorded"];
  if (!ok.includes(e.type)) return [false, `${EVIDENCE[e.type] || "This"} isn't strong enough`];
  if (!String(e.src || "").trim()) return [false, "Add where the evidence is saved"];
  if (!isDay(e.date)) return [false, "Add the date of the evidence"];
  if (e.date > today()) return [false, "The evidence date is in the future"];
  if (isDay(e.expires) && e.expires < today()) return [false, "The evidence has expired"];
  if (sup && (e.sup || "") !== (d.chosen || "")) return [false, "This was for a different supplier"];
  if ((e.snap ?? "") !== snap(d, k)) return [false, "The deal changed after this was recorded"];
  if (String(e.qty || "").trim() && number(e.qty) !== number(d.price?.qty)) return [false, "The quantity doesn't match"];
  return [true, EVIDENCE[e.type]];
}
const proven = (d, k) => proof(d, k)[0];
const reqOk = r => r.status === "Verified match" && !!String(r.proof || "").trim() && STRONG.includes(r.etype);
const ruleOk = c => ["yes", "na"].includes(c?.status) && !!String(c.proof || "").trim();

// ---- Supplier agreement questions: [key, question, answers that protect you, limit it is checked against, what a bad or missing answer means] ----
const AGREE = [
  ["written", "Is the quote in writing?", ["yes"], "", "A spoken price can change at any time."], ["priceDoc", "Does it state the product price?", ["yes"], "", "Your costs are only a guess."], ["shipDoc", "Does it state the shipping cost?", ["yes"], "", "Freight could remove your profit."],
  ["binding", "Does accepting the quote commit you to buy?", ["no"], "maxPreAward", "You could owe for goods even if you lose."], ["po", "Is a separate purchase order needed before you owe anything?", ["yes"], "", "Without this step, an email could be treated as an order."],
  ["conditional", "Does the purchase depend on you winning the award?", ["yes"], "", "You may have to buy even if the government picks someone else."], ["preaward", "Do you owe anything before an award?", ["no"], "maxPreAward", "Money owed before an award is lost if you don't win."],
  ["deposit", "Is a deposit required?", ["no"], "maxDeposit", "A deposit is your own money at risk."], ["refund", "Is every deposit refundable?", ["yes", "na"], "", "A deposit you can't get back is a cost of bidding."], ["fees", "Are there account or setup fees?", ["no"], "maxPreAward", "Fees are owed even without a sale."],
  ["cancelFee", "Is there a cancellation fee?", ["no"], "maxCancelFee", "Canceling after losing the bid would cost you."], ["restock", "Is there a restocking fee?", ["no"], "maxCancelFee", "Returned goods would cost you money."], ["renewal", "Does anything renew automatically?", ["no"], "", "You could owe for a period you didn't choose."],
  ["minimum", "Is there a minimum purchase you must make?", ["no"], "maxPreAward", "You could have to buy more than the government needs."], ["early", "Could the price expire before you'd expect to order?", ["no"], "", "You could win at a price you can no longer buy at."], ["revoke", "Can the supplier change or withdraw the price early?", ["no"], "", "Your government price could become a loss."],
  ["reserved", "Is the stock reserved for you?", ["yes"], "", "The goods could be sold to someone else first."], ["reserveFree", "Is the reservation free?", ["yes", "na"], "maxPreAward", "A paid reservation is lost if you don't win."], ["deliveryDoc", "Is the delivery date in writing?", ["yes"], "", "You carry the deadline alone."], ["direct", "Will they ship straight to the government?", ["yes"], "", "You'd need to receive, store and reship the goods."],
  ["credit", "Is credit approved for your business?", ["yes", "na"], "", "Advertised terms aren't yours until they're approved."], ["pg", "Is a personal guarantee required?", ["no"], "maxGuarantee", "You would owe personally, even with an LLC."], ["returnsDoc", "Are returns and replacements covered in writing?", ["yes"], "", "You'd pay for replacements the government is owed."]];
const agreeOf = d => chosen(d)?.agree || {};
/** Each answer is ok, bad or open. An answer with no written source stays open. */
function agreement(d, prefs = PREFS) {
  const A = agreeOf(d), fixed = d.cash?.term === "contingent";
  return AGREE.map(([k, q, good, lim, why]) => {
    const v = A[k] || {}, backed = STRONG.includes(v.type) && !!String(v.src || "").trim(), amt = cents(v.amt); let state = "open", note = why;
    if (!v.a) note = "Not asked yet. " + why;
    else if (good.includes(v.a)) { state = backed ? "ok" : "open"; note = backed ? "" : "Add where this is in writing."; }
    else if (v.a === "na") note = "Say why in the source box, or answer yes or no.";
    else if (k === "credit" && fixed) state = "ok";
    else if (lim && amt !== null && amt <= (cents(prefs[lim]) ?? 0) && backed) { state = "ok"; note = `${money(amt)} is within your limit.`; }
    else { state = "bad"; note = why + (lim && amt !== null ? ` The amount is ${money(amt)}.` : lim ? " The amount isn't known." : ""); }
    return { k, q, state, note, amt, a: v.a || "" }; });
}
/** What losing the bid could cost: a known total, plus questions that haven't been answered. */
function costIfLost(d) {
  const A = agreeOf(d), keys = ["binding", "preaward", "deposit", "fees", "cancelFee", "restock", "minimum", "reserveFree"], good = Object.fromEntries(AGREE.map(x => [x[0], x[2]])); let total = 0; const unknown = [], items = [];
  for (const k of keys) { const v = A[k] || {}, label = AGREE.find(x => x[0] === k)[1]; if (!v.a) unknown.push(label); else if (!good[k].includes(v.a) && v.a !== "na") { if (k === "deposit" && A.refund?.a === "yes") continue; const c = cents(v.amt); if (c === null) unknown.push(label); else { total += c; items.push([label, c]); } } }
  return { total, unknown, items };
}

// ---- Who pays if something goes wrong: [key, problem, what you owe the government, what to ask the supplier for] ----
const GAPS = [
  ["wrong", "Wrong product", "Deliver exactly what the contract describes.", "replace a wrong item at your cost, including shipping both ways"], ["qty", "Wrong quantity", "Deliver the full quantity.", "ship any missing items at your cost before the delivery date"], ["defect", "Product defects", "Replace or repair goods that don't meet the contract.", "replace or credit defective items, including freight"],
  ["damage", "Freight damage", "You usually carry the risk until the government receives the goods.", "ship with you responsible for loss or damage until delivery is signed for"], ["late", "Late delivery", "Meet the delivery date, or the government may end the contract.", "commit to a delivery date in writing and tell me at once about any delay"], ["reject", "Government rejects the goods", "Correct or replace rejected goods.", "accept the return and refund or replace goods the government rejects for not matching the agreed specification"],
  ["replace", "Replacement needed", "Supply a replacement quickly.", "send replacements within an agreed number of days at your cost"], ["nonperform", "Supplier doesn't perform", "You still owe the government the delivery.", "refund anything paid and cover the agreed price if you can't deliver"], ["warranty", "Warranty claim", "Honor the warranty the contract asks for.", "pass the full manufacturer warranty through to the end customer in writing"],
  ["returnship", "Return shipping", "Remove rejected goods.", "pay return freight when goods don't match the specification"], ["cancel", "Government cancels", "Stop work. You're usually paid only for part of the work and reasonable charges.", "let me cancel without a fee before shipping if the government cancels its order"], ["paylate", "Government pays late", "You can't stop owing your supplier.", "give me written terms that allow for a late government payment"], ["priceup", "Supplier price increase", "Your government price normally stays fixed.", "hold the price in writing until the order is placed"]];
// ---- Payment clauses: does the supplier's right to payment really depend on the government paying? ----
const CLAUSES = [["accept", "Does the supplier accept payment after the government pays?", "yes"], ["written", "Is that written in the agreement?", "yes"], ["condition", "Does it say you owe nothing unless the government pays, not just when?", "yes"], ["never", "Does it say what happens if the government never pays?", "yes"], ["late", "Does it cover late payment?", "yes"], ["partial", "Does it cover partial payment?", "yes"], ["dispute", "Does it cover a disputed invoice?", "yes"], ["reject", "Does it cover rejected goods?", "yes"], ["cancel", "Does it cover the government canceling?", "yes"], ["nonperform", "Does it cover the supplier failing to deliver?", "yes"], ["outside", "Is there a final date you must pay by, no matter what?", "no"], ["charges", "Can interest or other charges be added?", "no"], ["pg", "Is there a personal guarantee?", "no"], ["conflict", "Do the supplier's standard terms say something different?", "no"], ["legal", "Has a lawyer checked the wording?", "yes"]];
const signed = x => x?.type === "agreement" && !!String(x?.src || "").trim();
/** "When we're paid" only sets timing. Only a signed condition removes the debt. */
function contingency(d) {
  const a = chosen(d)?.clause || {}, on = k => a[k] === CLAUSES.find(c => c[0] === k)[2], proof = signed(a), need = ["accept", "written", "condition", "never", "outside", "pg", "conflict"], bad = need.find(k => a[k] && !on(k)), open = need.filter(k => !a[k]);
  const real = proof && need.every(on), why = real ? "" : a.condition === "no" ? "The wording only says when you pay. You'd still owe the bill if the government never pays." : a.outside === "yes" ? "There's a final payment date, so you'd still owe the bill." : bad ? `One answer works against you: ${CLAUSES.find(c => c[0] === bad)[1]}` : !proof ? "There is no signed agreement on record." : `${open.length} key questions about the wording have no answer.`;
  return { real, why, late: real && on("late"), reviewed: a.legal === "yes" && !!String(a.legalSrc || "").trim(), answered: CLAUSES.filter(c => a[c[0]]).length, open: CLAUSES.filter(c => !a[c[0]]).map(c => c[1]), bad: CLAUSES.filter(c => a[c[0]] && a[c[0]] !== c[2]).map(c => c[0]) };
}
/** Only an extension the supplier must give, in writing, counts. */
function extension(d) {
  const e = chosen(d)?.ext || {}, days = number(e.days) || 0, backed = SUPPLIER.includes(e.type) && !!String(e.src || "").trim(), firm = e.kind === "auto" || (e.kind === "conditional" && !!String(e.cond || "").trim() && e.met === "yes");
  return { confirmed: firm && backed && days > 0, days, kind: e.kind || "", why: !e.kind ? "No extension recorded." : e.kind === "discretionary" ? "The supplier can refuse, so it doesn't count." : e.kind === "request" ? "You can only ask, so it doesn't count." : !days ? "The number of days is missing." : !backed ? "It has no written proof." : firm ? "" : "List the conditions, and confirm you can meet them." };
}
/** Financing counts only when it's approved in writing and doesn't make you personally responsible. */
function finance(d) {
  const f = d.fin || {}, problems = []; if (!f.kind) return { approved: false, answered: false, problems: ["No financing is recorded."] };
  if (f.pg !== "no") problems.push(f.pg === "yes" ? "It needs a personal guarantee." : "It isn't known whether it needs a personal guarantee."); if (f.coll !== "no") problems.push(f.coll === "yes" ? "It needs personal collateral." : "It isn't known whether it needs collateral."); if (f.recourse !== "no") problems.push(f.recourse === "yes" ? "You must pay it back if the government doesn't pay." : "It isn't known whether you must pay it back."); if (!["credit", "agreement"].includes(f.type) || !String(f.src || "").trim()) problems.push("There is no written approval. An ad or estimate isn't funding.");
  return { approved: !problems.length, answered: f.pg === "yes" || f.coll === "yes" || f.recourse === "yes", problems };
}
const shield = s => s?.profile?.registered === "yes" && !!String(s.profile.regProof || "").trim() && ["llc", "corp"].includes(s.profile.entity);
/** True when a problem is covered by the chosen supplier, or by another written protection such as insurance. */
const protectedBy = (d, k) => { const g = d.gaps?.[k] || {}; return ((g.who === "supplier" && SUPPLIER.includes(g.type)) || (g.who === "other" && ["written", "agreement", "pro", "solicitation", "award"].includes(g.type))) && !!String(g.src || "").trim() && (g.sup || "") === (d.chosen || ""); };
const COVER = { price: "priceup", price20: "priceup", cancel: "nonperform", govreject: "reject", damage: "damage", noreturn: "returnship", terminated: "cancel", change: "cancel" };
const FIXES = { gov: "Ask for longer terms, or terms that start when the government pays.", deliver14: "Ask for payment terms that start on delivery.", reject: "Learn the invoice rules before you win, and send the invoice the same day.", freight: "Get freight in the written quote.", freight2: "Get freight in the written quote.", multi: "Lock the price and freight, and ask for longer terms.", credit: "Get the payment terms in a signed agreement.", never: "Only terms that make payment depend on the government paying you remove this risk." };
const STRESS = {
  gov15: "Government pays 15 days late", gov30: "Government pays 30 days late", gov60: "Government pays 60 days late", gov90: "Government pays 90 days late", dispute: "Government disputes the payment for 120 days", never: "Government payment never arrives", deliver14: "Delivery is 14 days late",
  reject: "Invoice is rejected, adding 21 days", price: "Supplier raises the price 10%", price20: "Supplier raises the price 20%", freight: "Freight costs $500 more", freight2: "Freight costs double", credit: "Supplier withdraws credit and wants payment on shipping", cancel: "Supplier cancels, and a new one costs 20% more", govreject: "Government rejects the goods and they are replaced", damage: "Goods arrive damaged and are replaced once", noreturn: "Goods are rejected and the supplier refuses a return", terminated: "Government ends the contract after you order", change: "Government changes what it needs", multi: "Price up 10%, freight doubled and payment 60 days late" };

function cash(deal, opt = {}) {
  const p = pricing(deal.price || {}), c = deal.cash || {}, waits = opt.unpaid && (opt.term || c.term) === "contingent" && (opt.assume?.real || (!opt.assume && contingency(deal).real)), unknown = [...p.missing], ev = [];
  const bump = (d, n) => n ? addDays(d, n) : d;
  if (!p.price) unknown.push("your quote price");
  const term = opt.term || c.term || "", days = opt.term ? NET[term] ?? null : netDays(c), slip = opt.deliver || 0;
  if (!term) unknown.push("supplier payment terms");
  let delivered = bump(c.delivered || "", slip);
  let accepted = isDay(c.accepted) ? bump(c.accepted, slip) : isDay(delivered) ? addDays(delivered, number(c.inspect) ?? 7) : "";
  let invoiced = isDay(c.invoiced) ? bump(c.invoiced, slip) : accepted;
  if (opt.reinvoice) invoiced = addDays(invoiced, opt.reinvoice);
  const typed = number(c.govNet) ?? 30, govNet = proven(deal, "govpay") ? typed : Math.max(typed, 30); // a shorter time counts only with proof, so a 15-day goal never does
  const contractDue = addDays(later(accepted, invoiced), govNet);
  // A date typed in by the user wins, then the same delays are added to it.
  const guess = isDay(c.govPaid) ? addDays(c.govPaid, slip + (opt.reinvoice || 0)) : "", base = guess && contractDue ? later(guess, contractDue) : guess || contractDue; // an early guess never helps
  const govPaid = bump(base, opt.gov || 0);
  if (!govPaid) unknown.push("delivery or acceptance date");
  const frt = cents((deal.price || {}).freight) || 0, extra = (opt.extra || 0) + (opt.freightX ? frt : 0), supplierCost = p.product === null ? null : Math.round(p.product * (1 + (opt.costUp || 0) / 100));
  const order = (opt.term && !isDay(c.ordered) ? c.start : c.ordered) || "", start = term === "contingent" ? govPaid : c.start || "";
  const startsOnDelivery = c.startFrom === "delivery";
  const termStart = start && startsOnDelivery ? bump(start, slip) : start;
  const depositSet = c.deposit === undefined || String(c.deposit).trim() === "" ? null : cents(c.deposit);
  const deposit = depositSet || 0;
  let supplierDue = "";
  if (term === "prepay") supplierDue = order;
  else if (term === "cod") supplierDue = delivered;
  else if (days !== null) supplierDue = addDays(termStart, days);
  else if (term === "contingent") supplierDue = addDays(govPaid, number(c.contDays) ?? 3);
  else if (term) supplierDue = c.due || "";
  const clause = chosen(deal)?.clause || {}; if (term === "contingent" && !opt.assume && clause.outside === "yes" && isDay(clause.outsideDate) && supplierDue > clause.outsideDate) supplierDue = clause.outsideDate; // a final date beats "after we're paid"
  const more = opt.unpaid || term === "contingent" ? 0 : opt.assume ? opt.assume.ext || 0 : extension(deal).confirmed ? extension(deal).days : 0; if (more && supplierDue && (opt.gov || opt.reinvoice)) supplierDue = addDays(supplierDue, more);
  if (term && !supplierDue) unknown.push(term === "prepay" ? "order date" : term === "cod" ? "delivery date" : term === "netx" && days === null ? "the number of net days" : days !== null ? "the date the supplier's payment clock starts" : "supplier payment date");
  if (deposit && !isDay(order)) unknown.push("deposit date");
  const known = !unknown.length;
  let need = null, unfunded = null, approved = 0, lowest = "";
  if (known) {
    const rest = p.total - p.product - p.payFee + extra - (waits && !isDay(c.freightDue) ? frt + (opt.freightX ? frt : 0) : 0); // freight billed by the supplier waits too; freight billed separately doesn't
    if (deposit) ev.push([order, -Math.min(deposit, supplierCost), "Deposit to supplier"]);
    if (supplierCost - deposit > 0 && !waits) ev.push([supplierDue, -(supplierCost - deposit), "Pay supplier"]);
    const restDate = isDay(c.freightDue) ? c.freightDue : supplierDue;
    if (rest) ev.push([restDate, -rest, "Freight and other costs"]);
    if (opt.replace) ev.push([addDays(supplierDue, 14), -supplierCost, "Pay for replacements"]);
    if (!opt.unpaid) ev.push([govPaid, p.price - p.payFee, "Government pays you"]);
    ev.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]);
    let run = 0, low = 0;
    for (const e of ev) { run += e[1]; e.push(run); if (run < low) { low = run; lowest = e[0]; } if (e[0] <= govPaid && run < 0 && !lowest) lowest = e[0]; }
    need = low ? -low : 0;
    approved = c.financeOk && finance(deal).approved && !(opt.unpaid && deal.fin.never !== "yes") && !(opt.disputed && deal.fin.dispute !== "yes") ? cents(c.financing) || 0 : 0; unfunded = Math.max(0, need - approved - (cents(c.bizFunds) || 0));
  }
  return { known, unknown: [...new Set(unknown)], events: ev, need, unfunded, lowest, supplierDue, termStart, delivered, accepted, invoiced, contractDue, govPaid,
    buffer: supplierDue && govPaid ? diffDays(govPaid, supplierDue) : null, obligation: supplierCost === null ? null : supplierCost + (isDay(c.freightDue) ? 0 : frt + (opt.freightX ? frt : 0)), approved, bizFunds: cents(c.bizFunds) || 0, deposit, depositKnown: depositSet !== null || term === "prepay" || term === "contingent",
    guarantee: c.guarantee === "none" ? 0 : cents(c.guaranteeAmt) !== null && c.guarantee === "yes" ? cents(c.guaranteeAmt) : null, borrowed: need === null ? null : Math.min(need, approved), documented: proven(deal, "terms"), pricing: p };
}
const STRESS_OPT = d => ({ gov15: { gov: 15 }, gov30: { gov: 30 }, gov60: { gov: 60 }, gov90: { gov: 90 }, dispute: { gov: 120, disputed: true }, never: { unpaid: true }, deliver14: { deliver: 14 }, reject: { reinvoice: 21 }, price: { costUp: 10 }, price20: { costUp: 20 }, freight: { extra: 50000 }, freight2: { freightX: true }, credit: { term: "prepay" }, cancel: { costUp: 20, deliver: 14 }, govreject: { replace: !protectedBy(d, "reject"), deliver: 30, disputed: true }, damage: { replace: !protectedBy(d, "damage"), deliver: 30 }, noreturn: { unpaid: true }, terminated: { unpaid: true }, change: {}, multi: { costUp: 10, freightX: true, gov: 60 } });
const UNSURE = ["dispute", "never", "noreturn", "terminated", "change", "govreject", "damage", "cancel"]; // extra costs that can't be modeled
const stress = deal => Object.entries(STRESS_OPT(deal)).map(([k, o]) => {
  const covered = k === "credit" ? proven(deal, "terms") && deal.ev.terms.type === "agreement" : !!COVER[k] && protectedBy(deal, COVER[k]), r = cash(deal, o), p = r.pricing, known = r.known, out = known ? -r.events.filter(e => e[1] < 0).reduce((a, e) => a + e[1], 0) : null;
  const profit = !known || k === "change" ? null : (r.events.some(e => e[1] > 0) ? p.price - p.payFee : 0) - out;
  return { key: k, label: STRESS[k], known, need: r.unfunded, buffer: o.unpaid ? null : r.buffer, profit, loss: profit === null ? null : Math.max(0, -profit), obligation: r.obligation, covered, unsure: UNSURE.includes(k) && !covered,
    cover: !covered ? "" : k === "credit" ? "Signed payment terms" : GAPS.find(g => g[0] === COVER[k])[1] + ": covered in writing", fix: COVER[k] ? `Ask the supplier: "Can you ${GAPS.find(g => g[0] === COVER[k])[3]}?"` : FIXES[k] || FIXES.gov }; });

function funding(deal, prefs = PREFS) {
  const r = cash(deal), lim = cents(prefs.maxFunding) ?? 0, gl = cents(prefs.maxGuarantee) ?? 0, bl = cents(prefs.maxBorrow) ?? 0, tests = stress(deal), why = [];
  if (r.guarantee !== null && r.guarantee > gl) return { color: "red", label: "Over your limit", why: [`The personal guarantee of ${money(r.guarantee)} is above your ${money(gl)} limit.`], r, tests };
  if (!r.known) return { color: "gray", label: "Not enough information", why: r.unknown.map(u => `Missing: ${u}.`), r, tests };
  const dl = cents(prefs.maxDeposit) ?? 0; if (r.deposit > dl) why.push(`The ${money(r.deposit)} deposit is above your ${money(dl)} limit.`);
  const card = cents(deal.cash?.card) || 0, cl = cents(prefs.maxCard) ?? 0; if (card > cl) why.push(`${money(card)} on a personal card is above your ${money(cl)} limit.`);
  if (r.unfunded > lim) why.push(`You would need ${money(r.unfunded)} of your own money. Your limit is ${money(lim)}.`);
  if (r.borrowed > bl) why.push(`This relies on ${money(r.borrowed)} of borrowed money. Your limit is ${money(bl)}.`);
  if (why.length) return { color: "red", label: "Over your limit", why, r, tests };
  if (!r.documented) why.push("The supplier's payment terms have no current written evidence.");
  if (r.guarantee === null) why.push("You haven't confirmed whether a personal guarantee is required.");
  if (!r.depositKnown) why.push("You haven't confirmed whether a deposit is required.");
  const want = number(prefs.buffer) ?? 0;
  if (r.buffer !== null && r.buffer < want && deal.cash?.term !== "contingent") why.push(`There are ${r.buffer} days between getting paid and paying the supplier. You prefer ${want}.`);
  const nd = netDays(deal.cash); if (nd !== null && nd < (number(prefs.minNet) ?? 0)) why.push(`Net ${nd} is shorter than the Net ${prefs.minNet} you prefer.`);
  if (prefs.strict) { // strict protection: every supplier question and responsibility gap must be settled
    const a = agreement(deal, prefs), bad = a.filter(x => x.state === "bad"), open = a.filter(x => x.state === "open"), gaps = GAPS.filter(g => !protectedBy(deal, g[0])), lost = costIfLost(deal);
    if (lost.total) why.push(`Losing the bid could still cost you ${money(lost.total)}.`);
    if (bad.length) why.push(`${bad.length} supplier ${bad.length === 1 ? "term works" : "terms work"} against you.`);
    if (open.length) why.push(`${open.length} supplier ${open.length === 1 ? "question has" : "questions have"} no written answer.`);
    if (gaps.length) why.push(`${gaps.length} possible ${gaps.length === 1 ? "problem has" : "problems have"} no written protection.`);
  }
  for (const t of tests) if ((prefs.stress || []).includes(t.key) && !t.covered && t.need > lim) why.push(`${t.label}: you would need ${money(t.need)}.`);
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
  const rules = CORE_RULES.map(k => comp[k]?.status || "unknown"), good = CORE_RULES.filter(k => ruleOk(comp[k])).length, done = rules.filter(s => s !== "unknown").length;
  add("eligible", good / rules.length, done / rules.length, `${good} of ${rules.length} key rules are settled with written proof or a reason. ${rules.length - done} are unknown.`);
  const step = q ? QUOTE_STEPS.indexOf(q.step) : -1;
  add("supplier", step < 0 ? 0 : step / (QUOTE_STEPS.length - 1), step < 0 ? 0 : Math.min(1, step / 4), q ? `Chosen supplier stage: ${q.step}.` : "No supplier is chosen for this deal.");
  const reqs = deal.reqs || [], yes = reqs.filter(reqOk).length, set = reqs.filter(r => r.status !== "Unknown").length;
  add("spec", reqs.length ? yes / reqs.length : 0, reqs.length ? set / reqs.length : 0, reqs.length ? `${yes} of ${reqs.length} requirements are proven.` : "No requirements are listed yet.");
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
  if (!ruleOk(comp.sam)) add("sam", "Your SAM.gov registration isn't confirmed active.");
  const bad = (deal.reqs || []).filter(r => r.must !== false && r.status === "Does not match"), open = (deal.reqs || []).filter(r => r.must !== false && r.status !== "Does not match" && !reqOk(r));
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
const blank = () => ({ schema: SCHEMA, deals: [], suppliers: [], prefs: { ...PREFS, stress: [...PREFS.stress] }, roadmap: {}, learn: {}, seen: {}, watch: [], searches: [], imported: [], log: [], sim: [], lenders: [], policyLog: [], profile: { name: "", business: "", state: "", entity: "", registered: "", regProof: "", phone: "", email: "" }, beginner: true, theme: "auto", lastBackup: "", upgraded: "" });
function newDeal(o = {}) {
  return { id: uid(), title: "", sol: "", opp: "", practice: false, stage: "Discovered", due: "", url: "", agency: "", setaside: "", facts: {}, reqs: [], quotes: [], chosen: "", price: {}, cash: {}, comp: {}, tasks: [], comms: [], docs: [], award: {}, ship: {}, ev: {}, gaps: {}, files: [], drafts: {}, close: {}, flow: {}, sent: {}, fin: {}, pay: {}, inv: {}, delay: {}, log: [], notes: "", fp: "", amended: false, canceled: false, created: today(), ...o };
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
  if (raw.schema < 3) { const o = t.prefs || {}; if (!o.minNet || o.minNet === OLD_PREFS.minNet) s.prefs.minNet = PREFS.minNet; if (!o.buffer || o.buffer === OLD_PREFS.buffer) s.prefs.buffer = PREFS.buffer; if (!Array.isArray(o.stress) || o.stress.join() === OLD_PREFS.stress) s.prefs.stress = [...PREFS.stress]; }
  if (raw.schema === 3 && s.prefs.stress.join() === V3_STRESS) s.prefs.stress = [...PREFS.stress];
  s.profile = { ...blank().profile, ...s.profile };
  const ids = new Set();
  const list = (a, fix) => (a || []).filter(x => plain(x) && ID.test(x.id) && !ids.has(x.id) && ids.add(x.id)).map(fix || (x => x));
  s.deals = list(s.deals, d => {
    const n = { ...newDeal(), ...d };
    for (const k of ["reqs", "quotes", "tasks", "comms", "docs", "files", "log"]) n[k] = Array.isArray(n[k]) ? n[k].filter(plain).map(x => ID.test(x.id || "") ? x : { ...x, id: uid() }) : [];
    for (const k of ["facts", "price", "cash", "comp", "award", "ship", "ev", "gaps", "drafts", "close", "flow", "sent", "fin", "pay", "inv", "delay"]) if (!plain(n[k])) n[k] = {};
    if (!STAGES.includes(n.stage) && !SIDE.includes(n.stage)) n.stage = "Discovered";
    if (n.url && !/^https?:\/\//i.test(n.url)) n.url = "";
    return n;
  });
  ids.clear(); s.suppliers = list(s.suppliers); ids.clear(); s.lenders = list(s.lenders); s.policyLog = s.policyLog.filter(plain);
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

return { CLAUSES, contingency, extension, finance, shield, AGREE, agreement, costIfLost, GAPS, netDays, EVIDENCE, STRONG, SUPPLIER, FACTS, snap, proof, proven, reqOk, ruleOk, protectedBy, SCHEMA, COSTS, TERMS, NET, PREFS, STRESS, FACTORS, QUOTE_STEPS, STAGES, SIDE, CLOSED, CORE_RULES, cents, number, money, isDay, addDays, diffDays, today, deadline, daysLeft, pricing, cash, stress, funding, score, blockers, stageNo, chosen, uid, blank, newDeal, load, merge, totals, safeCell, tidy };
});
