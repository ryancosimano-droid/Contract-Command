// Run with: node --test tests/
const test = require("node:test"), eq = require("node:assert/strict"), C = require("../js/core.js"), { good, prove } = require("./fixture.js");
const OLDER = { ...C.PREFS, strict: false, minNet: "60", buffer: "15", stress: ["gov15"] }; // looser limits chosen by hand, used to test the calculations
const base = () => prove(C.newDeal({ price: { unit: "8000", qty: "1", freight: "0", price: "10500" }, cash: { term: "net60", start: "2027-01-02", accepted: "2027-01-10", invoiced: "2027-01-10", govNet: "30", deposit: "0", guarantee: "none", ordered: "2027-01-02" } }), ["terms"], "agreement");
test("required scenario", () => {
  const d = base(), r = C.cash(d), p = r.pricing;
  eq.equal(p.gross, 250000); eq.equal(p.grossMargin.toFixed(2), "23.81"); eq.equal(p.markup.toFixed(2), "31.25");
  eq.equal(r.supplierDue, "2027-03-03"); eq.equal(r.govPaid, "2027-02-09"); eq.equal(r.need, 0); eq.equal(r.buffer, 22); eq.equal(r.obligation, 800000);
  const s = Object.fromEntries(C.stress(d).map(x => [x.key, x])); eq.equal(s.gov30.need, 800000); eq.equal(s.gov15.need, 0); eq.equal(s.gov60.need, 800000);
  eq.equal(C.funding(d, OLDER).color, "green"); eq.notEqual(C.funding(d).color, "green", "strict protection must not call this safe");
});
test("unknown information is never green", () => {
  for (const cut of [d => delete d.cash.term, d => delete d.cash.start, d => { delete d.cash.accepted; delete d.cash.invoiced; }, d => delete d.price.unit, d => delete d.price.freight, d => delete d.price.price]) {
    const d = base(); cut(d); const f = C.funding(d); eq.equal(f.color, "gray"); eq.equal(f.r.need, null); eq.ok(f.why.length);
  }
  let d = base(); delete d.cash.guarantee; eq.equal(C.funding(d).color, "yellow");
  d = base(); delete d.cash.deposit; eq.equal(C.funding(d).color, "yellow");
  d = base(); d.ev = {}; d.cash.documented = true; eq.equal(C.funding(d, OLDER).color, "yellow");
  d = base(); d.cash.guarantee = "yes"; eq.equal(C.funding(d).color, "yellow");
});
test("limits: prepay, deposits, guarantees and borrowing", () => {
  let d = base(); d.cash.term = "prepay"; eq.equal(C.cash(d).need, 800000); eq.equal(C.funding(d).color, "red");
  d = base(); d.cash.deposit = "2000"; eq.equal(C.cash(d).need, 200000); eq.equal(C.funding(d).color, "red");
  d = base(); d.cash.guarantee = "yes"; d.cash.guaranteeAmt = "8000"; eq.equal(C.funding(d).color, "red");
  d = base(); d.cash.term = "prepay"; d.cash.financing = "8000"; eq.equal(C.cash(d).unfunded, 800000, "unapproved financing doesn't count");
  d.cash.financeOk = true; eq.equal(C.cash(d).unfunded, 800000, "a ticked box isn't an approval"); d.fin = { kind: "po", pg: "no", coll: "no", recourse: "no", type: "credit", src: "Letter" }; eq.equal(C.cash(d).unfunded, 0); eq.equal(C.funding(d).color, "red", "borrowing is above the $0 limit");
  eq.equal(C.funding(d, { ...C.PREFS, maxBorrow: "9000" }).color, "yellow");
  d = base(); d.cash.term = "cod"; d.cash.delivered = "2027-01-08"; eq.equal(C.cash(d).supplierDue, "2027-01-08"); eq.equal(C.cash(d).need, 800000);
  d = base(); d.cash.term = "contingent"; d.cash.contDays = "10"; eq.equal(C.cash(d, { gov: 60 }).need, 0);
  d = base(); d.cash.term = "net30"; eq.equal(C.cash(d).supplierDue, "2027-02-01"); eq.equal(C.cash(d).need, 800000);
});
test("government payment counts from the later of acceptance and invoice", () => {
  const d = base(); d.cash.invoiced = "2027-01-20"; eq.equal(C.cash(d).govPaid, "2027-02-19");
  eq.equal(C.cash(d, { reinvoice: 21 }).govPaid, "2027-03-12");
});
test("pricing maths", () => {
  let p = C.pricing({ unit: "19.99", qty: "3", freight: "0.10", price: "100" }); eq.equal(p.product, 5997); eq.equal(p.total, 6007); eq.equal(p.profit, 3993);
  p = C.pricing({ unit: "8500", qty: "1", freight: "0", price: "" }); eq.equal(p.priceFor(15), 1000000); eq.equal(p.breakEven, 850000); eq.equal(p.profit, null);
  p = C.pricing({ unit: "970", qty: "1", freight: "0", payPct: "3", price: "1000" }); eq.equal(p.breakEven, 100000); eq.equal(p.profit, 0);
  p = C.pricing({ unit: "1000", qty: "1", freight: "0", financePct: "3", price: "2000" }); eq.equal(p.finance, 3000); eq.equal(p.profit, 97000);
  p = C.pricing({ qty: "2", price: "50" }); eq.equal(p.total, null); eq.equal(p.margin, null);
  eq.equal(C.cents("abc"), null); eq.equal(C.cents(""), null); eq.equal(C.cents("0"), 0); eq.equal(C.cents("$1,234.56"), 123456); eq.equal(C.cents("-5"), null); eq.equal(C.cents("1.005"), 101);
  eq.equal(C.money(null), "Unknown");
});
test("score needs evidence, and blockers override it", () => {
  const s = C.blank(), d = C.newDeal({ title: "x" }); let r = C.score(d, s); eq.equal(r.total, 0); eq.equal(r.evidence, 0); eq.equal(r.rec, "Find suppliers");
  const g = { ...good().d, facts: { where: "Ohio", deliverBy: "2099-02-01", install: "No", training: "No", respond: "Email" }, due: "2099-01-01" };
  r = C.score(g, s); eq.equal(r.total, 100); eq.equal(r.rec, "Ready for owner review"); eq.equal(r.blockers.length, 0);
  for (const [k, v] of [["due", "2020-01-01"], ["canceled", true]]) { const b = { ...g, [k]: v }; eq.equal(C.score(b, s).rec, "Pass"); }
  eq.equal(C.score({ ...g, comp: { ...g.comp, setaside: { status: "no" } } }, s).rec, "Pass");
  eq.equal(C.score({ ...g, amended: true }, s).rec, "Compliance review required");
  eq.equal(C.score({ ...g, practice: true }, s).rec, "Practice only");
  eq.ok(C.score({ ...g, reqs: [{ id: "a", status: "Does not match" }] }, s).blockers.some(b => b.key === "mismatch"));
});
test("old backups upgrade without losing anything", () => {
  const old = { deals: [{ id: "scrubber", t: 'Ride-on "40"', stage: "Checking", qty: "1", cost: "9000", ship: "600", other: "5", price: "12000", supplier: "Acme", hold: "2027-03-01", pay: "upfront", notes: "hello", due: "2027-01-07T17:00:00-08:00", lead: "1".repeat(32) }, { id: "mine1", t: "Mine", stage: "Won", pay: "later" }], set: { sam: true, name: "Pat" } };
  const s = C.load(old), d = s.deals[0]; eq.equal(s.schema, 4); eq.equal(d.practice, true); eq.equal(s.deals[1].practice, false); eq.equal(s.deals[1].stage, "Award received");
  eq.equal(C.pricing(d.price).profit, 1200000 - 960500); eq.equal(d.cash.term, "prepay"); eq.equal(d.quotes[0].name, "Acme"); eq.equal(d.quotes[0].validUntil, "2027-03-01"); eq.equal(d.notes, "hello");
  eq.equal(s.roadmap.sam.status, "done"); eq.equal(s.profile.name, "Pat"); eq.deepEqual(C.load(JSON.parse(JSON.stringify(s))), s);
});
test("bad backups are refused or cleaned", () => {
  for (const bad of [null, [], { a: 1 }, { deals: "x" }, { schema: 99, deals: [] }]) eq.throws(() => C.load(bad));
  const s = C.load(JSON.parse('{"schema":2,"deals":[{"id":"ok","url":"javascript:alert(1)","stage":"Nope","reqs":"x","__proto__":{"bad":1}},{"id":"<img>"},{"id":"ok"}],"prefs":{"stress":5}}'));
  eq.equal(s.deals.length, 1); eq.equal(s.deals[0].url, ""); eq.equal(s.deals[0].stage, "Discovered"); eq.deepEqual(s.deals[0].reqs, []); eq.equal(s.deals[0].bad, undefined); eq.deepEqual(s.prefs.stress, C.PREFS.stress);
  const m = C.merge(s, C.load({ schema: 2, deals: [{ id: "ok", title: "other" }, { id: "new" }] })); eq.equal(m.added, 1); eq.equal(m.kept, 1); eq.equal(m.state.deals[0].title, "");
});
test("practice deals never count as money", () => {
  const d = { ...base(), award: { value: "500" }, ship: { invoiceAmt: "500", paidAmt: "200", supplierOwed: "300" } };
  eq.deepEqual(C.totals([{ ...d, practice: true }]), C.totals([])); const t = C.totals([d]); eq.equal(t.awarded, 50000); eq.equal(t.unpaid, 30000); eq.equal(t.owed, 30000); eq.equal(t.potential, 250000); eq.equal(t.realized, 0);
});
test("spreadsheet cells can't run formulas", () => { eq.equal(C.safeCell("=1+1"), "'=1+1"); eq.equal(C.safeCell("-$5"), "-$5"); eq.equal(C.safeCell("@x"), "'@x"); });
