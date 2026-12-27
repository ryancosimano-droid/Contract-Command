// A made-up deal with every proof in place. Dates are relative to today, so tests keep working.
const C = require("../js/core.js"), Flow = require("../js/flow.js");
const day = n => C.addDays(C.today(), n), put = (o, p, v) => { const k = p.split("."), l = k.pop(); let t = o; for (const x of k) t = t[x] ||= {}; t[l] = v; return o; };
function prove(d, keys, type, date = C.today()) { for (const k of keys) d.ev[k] = { type, src: "Test folder", date, sup: d.chosen, snap: C.snap(d, k) }; return d; }
function good(opt = {}) {
  const S = C.blank(); S.profile = { ...S.profile, name: "Test Owner", business: "Test Supply LLC", entity: "llc", registered: "yes", regProof: "State certificate" };
  const agree = {}; for (const [k, , ok] of C.AGREE) agree[k] = { a: ok[0], type: "agreement", src: "Agreement 1" };
  const d = C.newDeal({ id: "good", title: "Test pumps", sol: "T-100", due: day(20) + "T17:00:00-05:00", agency: "Test agency", url: "https://sam.gov/", facts: { product: "Pump", qty: "1", where: "Ohio", deliverBy: day(75), awardBy: day(40), holdUntil: day(60), kind: "rfq", eval: "Lowest price", install: "No", training: "No", respond: "Email" },
    price: { unit: "8000", qty: "1", freight: "100", price: "12000" }, cash: { term: "contingent", contDays: "10", deposit: "0", guarantee: "none", ordered: day(45), delivered: day(65), accepted: day(68), invoiced: day(68), govNet: "30", creditLimit: "20000" },
    quotes: [{ id: "q1", name: "Acme", product: "Pump", url: "https://example.com", step: "Fulfillment confirmed", rel: "Approved supplier", unit: "8000", freight: "100", validUntil: day(120), lead: "10", cancelBy: day(120), authorized: "Yes", term: "contingent", agree }], chosen: "q1",
    reqs: [{ id: "r1", text: "Flow of 40 gallons per minute", must: true, status: "Verified match", etype: "written", proof: "Data sheet", evidence: "Data sheet", source: "Data sheet" }], comp: Object.fromEntries(C.CORE_RULES.map(k => [k, { status: "yes", proof: "Official page", notes: "Official page", source: "Official page" }])),
    gaps: Object.fromEntries(C.GAPS.map(([k]) => [k, { who: "supplier", type: "agreement", src: "Agreement 1", sup: "q1" }])), files: Flow.files().map(f => ({ ...f, status: "Read in full", name: "file.pdf" })), approved: C.today() });
  prove(d, ["price", "valid", "freight", "terms", "stock", "delivery", "credit", "deposit", "guarantee", "legit"], "agreement"); prove(d, ["source", "govpay", "docs"], "solicitation"); prove(d, ["legal"], "pro"); d.flow.prepared = C.today(); for (const [p, v] of Object.entries(opt)) put(d, p, v); S.deals = [d]; return { S, d };
}
function won(d) { d.sent = { on: day(-10), proof: "Email", result: "Won", ...Flow.snapshot(d) }; d.stage = "Award received"; d.award = { official: true, called: true, terms: true, supplier: true, money: true, number: "PO-1", date: C.today(), value: "12000", qty: "1", product: "Pump", deliverBy: d.facts.deliverBy, where: "Ohio", payTerms: "30 days" }; prove(d, ["award"], "award"); prove(d, ["reconfirm"], "written"); return d; }
module.exports = { good, won, prove, day, put };
