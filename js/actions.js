/* What each button does. */
const slug = s => (String(s || "deal").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50)) || "deal";
const to = h => { const n = "#/" + h; if (location.hash === n) render(); else location.hash = n; };
const remove = (label, arr, id) => undoable(label, () => { const i = arr.findIndex(x => x.id === id); if (i >= 0) arr.splice(i, 1); });
const PRICE_OF = d => { const q = C.chosen(d); if (!q) return; if (C.cents(q.unit) !== null) d.price.unit = q.unit; if (C.cents(q.freight) !== null) d.price.freight = q.freight; if (q.term) d.cash.term = q.term; if (C.cents(q.deposit) !== null) d.cash.deposit = q.deposit; if (q.guarantee) d.cash.guarantee = q.guarantee === "No" ? "none" : "yes"; d.cash.documented = C.QUOTE_STEPS.indexOf(q.step) >= 7; };
function track(i) {
  const old = tracked(i); if (old) return to("deals/" + old.id);
  const f = FEEDMAP.get(norm(i.sol)) || i, d = C.newDeal({ title: f.t || f.title, sol: f.sol, opp: f.mine ? "" : f.id, due: f.due, agency: [f.ag || f.agency, f.off].filter(Boolean).join(", "), setaside: SA[f.sa || ""] || f.sa || "", url: f.mine ? (web(f.url) ? f.url : "") : `https://sam.gov/workspace/contract/opp/${f.id}/view`, fp: f.fp || "", stage: "Initial review" });
  if (f.sum) d.notes = "Notice summary: " + f.sum; log(d, "Started tracking this request"); S.deals.unshift(d); save(); to("deals/" + d.id); toast("Added to My deals. Next, copy the details from the official notice.");
}
async function reload() { // loads the newest published request file, even when opened from disk
  toast("Checking for newer requests"); const before = feed().meta.fileDate;
  await new Promise(r => { const s = document.createElement("script"); s.src = "data/opportunities.js?t=" + Date.now(); s.onload = s.onerror = e => { s.remove(); r(e.type); }; document.head.append(s); }).then(t => {
    if (t === "error") return toast("The update couldn't be loaded. Check your connection and try again."); const n = sync(); save(); render();
    toast(n ? `${plural(n, "tracked deal")} changed. Check your alerts.` : feed().meta.fileDate === before ? "You already have the newest list" : "The list was updated"); });
}
const FIELDS = { t: ["title", "opportunity title", "name"], sol: ["sol#", "solicitation number", "solicitation", "solicitationnumber", "bid number", "number"], ag: ["department/ind.agency", "agency", "department", "buyer", "organization"], due: ["responsedeadline", "response deadline", "deadline", "due", "due date", "close date"], url: ["link", "url", "uilink"], naics: ["naicscode", "naics"], psc: ["classificationcode", "psc"], sa: ["setasidecode", "set-aside code"], st: ["popstate", "state", "delivery state"], posted: ["posteddate", "posted"], sum: ["description", "summary"], level: ["level"] };
function importRequests(name, text) {
  let rows; if (/\.json$/i.test(name)) { const j = JSON.parse(text); rows = Array.isArray(j) ? j : j.opportunitiesData || j.items || []; } else { const [h, ...r] = Docs.parseCsv(text); if (!h || !r.length) throw new Error("The file has no rows."); rows = r.map(v => Object.fromEntries(h.map((k, i) => [k, v[i]]))); }
  let added = 0, skipped = 0; const have = new Set(allRequests().map(i => norm(i.sol)).filter(Boolean)), titles = new Set(S.imported.map(i => i.t + i.due));
  for (const r of rows.slice(0, 2000)) { if (!r || typeof r !== "object") continue; const low = Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toLowerCase().trim(), v])), o = { id: "i" + C.uid(), type: "open", posted: C.today() };
    for (const [k, names] of Object.entries(FIELDS)) for (const n of [k, ...names]) if (low[n] !== undefined && low[n] !== null && typeof low[n] !== "object" && String(low[n]).trim()) { o[k] = String(low[n]).trim().slice(0, k === "sum" ? 1000 : 300); break; }
    if (!o.t) { skipped++; continue; } if (o.url && !web(o.url)) delete o.url; for (const k of ["due", "posted"]) if (o[k] && Number.isNaN(Date.parse(o[k]))) o[k] = ""; else if (o[k] && !/^\d{4}-\d\d-\d\d/.test(o[k])) o[k] = new Date(o[k]).toISOString().slice(0, 10); if (o.posted) o.posted = o.posted.slice(0, 10);
    const key = norm(o.sol); if (key ? have.has(key) : titles.has(o.t + o.due)) { skipped++; continue; } have.add(key); titles.add(o.t + o.due); S.imported.unshift(o); added++; }
  if (!added && !skipped) throw new Error("No requests were found in the file."); save(); to("find"); render(); toast(`Added ${plural(added, "request")}. Skipped ${skipped} duplicates or rows with no title.`);
}
const backupText = () => { S.lastBackup = C.today(); save(); return JSON.stringify(S, null, 1); };
function restoreDialog(next) {
  dialog(`<h2>Restore this backup?</h2><p>It has ${plural(next.deals.length, "deal")} and ${plural(next.suppliers.length, "supplier")}. You have ${plural(S.deals.length, "deal")} here now.</p><p><b>Combine</b> adds what's missing and keeps your current version of anything in both. <b>Replace</b> swaps everything. We'll download a copy of your current data first.</p><div class="row"><button type="button" class="btn primary" id="mix">Combine</button><button type="button" class="btn danger" id="swap">Replace</button>${btn("close", "Cancel")}</div>`);
  const run = f => () => { Docs.save(new Blob([JSON.stringify(S)], { type: "application/json" }), `before-restore-${C.today()}.json`); $("#dialog").close(); undoable("Backup restored", () => { S = f(); sync(); }); };
  $("#mix").onclick = run(() => C.merge(S, next).state); $("#swap").onclick = run(() => next);
}
async function restoreFile(file) {
  let j; try { j = JSON.parse(await file.text()); } catch { return toast("This file isn't a readable backup."); }
  const go2 = o => { try { const s = C.load(o); restoreDialog(o.schema ? s : enrich(s)); } catch (e) { toast(e.message); } };
  if (!j?.locked) return go2(j);
  dialog(`<h2>Enter the backup password</h2><div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="off"></div><p class="hint err" id="pwerr" role="alert"></p><button type="button" class="btn primary" id="un">Open backup</button>`);
  $("#un").onclick = async () => { try { go2(JSON.parse(await Docs.unlock(j, $("#pw").value))); } catch { $("#pwerr").textContent = "That password didn't work, or the file is damaged."; } };
}
function setStage(d, to, why) { const old = d.stage; undoable(`Moved to ${to}`, () => { d.stage = to; log(d, `Stage changed from ${old} to ${to}${why ? `. Recorded with open issues: ${why}` : ""}`); }); }
function tryStage(d, next) {
  const n = C.stageNo(next), cur = C.stageNo(d.stage), stop = [];
  if (n > cur && n >= C.stageNo("Government quote preparation") && cur < C.stageNo("Submitted")) stop.push(...C.blockers(d, S).map(b => b.text));
  if (n >= C.stageNo("Supplier order placed") && cur < C.stageNo("Supplier order placed")) stop.push(...AWARD.filter(([k]) => !d.award[k]).map(x => "Not confirmed: " + x[1][0].toLowerCase() + x[1].slice(1) + "."));
  if (n >= C.stageNo("Invoiced") && cur < C.stageNo("Invoiced") && !d.ship.acceptedOn) stop.push("No acceptance date is recorded.");
  if (next === "Closed" && C.cents(d.ship.finalCost) === null) stop.push("The final total cost isn't recorded, so real profit can't be worked out.");
  if (!stop.length) return setStage(d, next);
  dialog(`<h2>Not ready for "${esc(next)}"</h2><p>Fix these first:</p><ul class="blocks">${stop.map(s => `<li>${esc(s)}</li>`).join("")}</ul><p>If this step has already happened in real life, you can record it. The open issues will be saved in the activity log.</p><div class="row">${btn("close", "Go back", { cls: "primary" })}<button type="button" class="btn danger" id="force">It already happened</button></div>`, () => { if (d.stage !== next) render(); });
  $("#force").onclick = () => { $("#dialog").onclose = null; $("#dialog").close(); setStage(d, next, stop.join(" ")); };
}
const out = (kind, id, ext) => { const doc = build(kind, deal(id)); download(`${slug(DOCS[kind][0])}${id ? "-" + slug(deal(id).title) : ""}.${ext}`, ext === "docx" ? Docs.docx(doc) : ext === "xlsx" ? Docs.xlsx(doc) : Docs.csv(Docs.flat(doc))); };
const printDoc = doc => { $("#print").innerHTML = Docs.html(doc); print(); };
const push = (id, key, item) => { const d = deal(id); d[key].push({ id: C.uid(), ...item }); save(); render(); };

Object.assign(Actions, {
  changed(path, v, type) { const m = /^deals\/([^/]+)\/(?!award\/final|notes|comms|tasks|ship)(\w+)/.exec(path); if (m && type === "change") { const d = deal(m[1]); if (d?.approved) { d.approved = false; log(d, "The deal changed, so the final check must be done again"); } } if (/^deals\/[^/]+\/facts\/qty$/.test(path)) { const d = deal(path.split("/")[1]); if (type === "change" && !d.price.qty && C.number(v)) d.price.qty = v; } if (path === "profile/name" || path === "theme") {} },
  track: id => { const i = allRequests().find(x => x.id === id), p = Research.PICKS.find(x => x.id === id); if (i || p) track(i || { ...p, t: p.title, ag: p.agency }); },
  watch: id => { S.watch = S.watch.includes(id) ? S.watch.filter(x => x !== id) : [...S.watch, id]; save(); render(); },
  refresh: reload, more: () => { F.show = +(F.show || 30) + 30; render(); },
  clearF: () => { FKEYS.forEach(k => delete F["find/" + k]); render(); },
  saveSearch() { dialog(`<h2>Save this search</h2><div class="field"><label for="sn">Name</label><input id="sn" autocomplete="off"></div><button type="button" class="btn primary" id="sv">Save</button>`); $("#sn").focus(); $("#sv").onclick = () => { const name = $("#sn").value.trim(); if (!name) return $("#sn").focus(); S.searches.push({ id: C.uid(), name: name.slice(0, 60), f: Object.fromEntries(FKEYS.filter(k => F["find/" + k]).map(k => [k, F["find/" + k]])) }); save(); $("#dialog").close(); render(); toast("Search saved"); }; },
  runSearch: id => { const s = S.searches.find(x => x.id === id); FKEYS.forEach(k => F["find/" + k] = s.f[k] || ""); render(); }, delSearch: id => remove("Saved search deleted", S.searches, id),
  seen: () => { for (const i of feed().items) S.seen[i.id] = i.fp; const ids = new Set(feed().items.map(i => i.id)); for (const k of Object.keys(S.seen)) if (!ids.has(k)) delete S.seen[k]; save(); render(); toast("Marked as reviewed"); },
  csvReq: (_, a) => download("requests.csv", Docs.csv([["Title", "Solicitation number", "Type", "Agency", "Office", "Deadline", "Set-aside", "State", "NAICS", "PSC", "Link"], ...filtered(a).map(i => [i.t, i.sol, TYPE[i.type]?.[0], i.ag, i.off, i.due, SA[i.sa || ""] || i.sa, i.st, i.naics, i.psc, i.mine ? i.url : `https://sam.gov/workspace/contract/opp/${i.id}/view`])])),
  addReq() {
    const x = (id, n, t = "text", o = "") => `<div class="field"><label for="${id}">${n}</label><input id="${id}" type="${t}" ${o} autocomplete="off"></div>`;
    dialog(`<h2>Add a request</h2><p>Use this for state, county or school bids, or anything not in the list.</p><div class="grid">${x("aT", "What they want")}${x("aS", "Request number")}${x("aA", "Buyer")}<div class="field"><label for="aL">Level</label><select id="aL"><option>Federal</option><option>State</option><option>Local</option></select></div>${x("aD", "Quote due", "datetime-local")}${x("aU", "Link", "url")}</div><p class="hint err" id="aE" role="alert"></p><button type="button" class="btn primary" id="aV">Add request</button>`); $("#aT").focus();
    $("#aV").onclick = () => { const v = k => $("#" + k).value.trim(), err = !v("aT") ? "Add what they want to buy." : v("aU") && !web(v("aU")) ? "The link should start with https://" : v("aS") && allRequests().some(i => norm(i.sol) === norm(v("aS"))) ? "This request number is already in your list." : ""; if (err) return $("#aE").textContent = err;
      const i = { id: "i" + C.uid(), t: v("aT"), sol: v("aS"), ag: v("aA"), level: v("aL"), due: v("aD") ? v("aD") + ":00" : "", url: v("aU"), type: "open", posted: C.today() }; S.imported.unshift(i); save(); $("#dialog").close(); to("find/request/" + i.id); };
  },
  delReq: id => { to("find"); remove("Request deleted", S.imported, id); },
  newDeal() { const d = C.newDeal({ title: "New deal" }); log(d, "Deal created"); S.deals.unshift(d); save(); to("deals/" + d.id); }, showPractice: () => { F["deals/show"] = "practice"; render(); },
  reviewed: id => undoable("Marked as reviewed. Check your prices and requirements again.", () => { const d = deal(id); if (d.newDue) d.due = d.newDue; if (d.newId) { d.opp = d.newId; d.url = `https://sam.gov/workspace/contract/opp/${d.newId}/view`; } d.reqs.forEach(r => { if (r.status === "Verified match") r.status = "Requires clarification"; }); d.amended = false; d.newDue = d.newId = ""; log(d, "New version of the notice reviewed. Verified requirements need confirming again"); }),
  dealMenu(id) { const d = deal(id); dialog(`<h2>${esc(d.title)}</h2><div class="col">${btn("copyDeal", "Make a copy", { id })}${btn("holdDeal", d.stage === "On hold" ? "Take off hold" : "Put on hold", { id })}${btn("passDeal", "Pass on this deal", { id })}${btn("delDeal", "Delete this deal", { id, cls: "danger" })}</div>`); },
  copyDeal: id => { const d = JSON.parse(JSON.stringify(deal(id))); d.id = C.uid(); d.title += " (copy)"; d.log = []; log(d, "Copied from another deal"); S.deals.unshift(d); save(); $("#dialog").close(); to("deals/" + d.id); },
  holdDeal: id => { $("#dialog").close(); const d = deal(id); if (d.stage === "On hold") setStage(d, C.STAGES.includes(d.held) ? d.held : "Initial review"); else { d.held = d.stage; setStage(d, "On hold"); } },
  passDeal: id => { $("#dialog").close(); setStage(deal(id), "Passed"); },
  delDeal: id => ask("Delete this deal?", "Its suppliers, notes and records will be removed from this browser. You can undo this for a few seconds.", "Delete deal", () => { to("deals"); remove("Deal deleted", S.deals, id); }),
  addReqLine: id => push(id, "reqs", { text: "", src: "", status: "Unknown", must: true }), delReqLine: (id, x) => remove("Requirement deleted", deal(id).reqs, x),
  addQuote: id => push(id, "quotes", { name: "", step: "Discovered" }), delQuote: (id, x) => remove("Supplier removed", deal(id).quotes, x),
  choose: (id, x) => { const d = deal(id); undoable("Supplier chosen. Their written price and terms were copied to Financials.", () => { d.chosen = x; PRICE_OF(d); d.approved = false; log(d, `Chose ${C.chosen(d).name || "a supplier"}`); }); },
  useQuote: id => undoable("Price updated", () => PRICE_OF(deal(id))),
  toBook: (id, x) => { const q = deal(id).quotes.find(v => v.id === x); if (supplier(q.book)) return toast("Already in your suppliers"); const s = { ...q, id: C.uid() }; delete s.book; q.book = s.id; S.suppliers.push(s); save(); toast("Saved to your suppliers"); },
  fromBook: id => { dialog(`<h2>Add from my suppliers</h2><div class="col">${S.suppliers.map(s => btn("bookPick", esc(s.name || "Unnamed"), { id, x: s.id })).join("")}</div>`); },
  bookPick: (id, x) => { const s = supplier(x); $("#dialog").close(); push(id, "quotes", { ...s, id: C.uid(), book: s.id, unit: "", freight: "", validUntil: "", step: C.QUOTE_STEPS.indexOf(s.step) > 3 ? "Contacted" : s.step || "Discovered", term: "", deposit: "", guarantee: "" }); toast("Added. Get a new quote for this deal."); },
  addSup: () => { const s = { id: C.uid(), name: "", step: "Discovered" }; S.suppliers.push(s); save(); to("suppliers/" + s.id); }, delSup: id => ask("Delete this supplier?", "Deals that already use it keep their own copy.", "Delete supplier", () => { to("suppliers"); remove("Supplier deleted", S.suppliers, id); }),
  copyMsg: () => copy($("#msg").value), saveMsg: id => download(`message-${slug(deal(id).title)}.txt`, new Blob([$("#msg").value], { type: "text/plain" })),
  logMsg: (id, name) => { const d = deal(id); d.comms.unshift({ id: C.uid(), date: C.today(), who: C.chosen(d)?.name || "", how: "Email", text: `Sent: ${name}`, follow: C.addDays(C.today(), 3) }); log(d, `Recorded a message: ${name}`); save(); render(); toast("Recorded, with a follow-up in 3 days"); },
  addComm: id => push(id, "comms", { date: C.today(), how: "Email" }), delComm: (id, x) => remove("Entry deleted", deal(id).comms, x), addTask: id => push(id, "tasks", { text: "", due: "" }), delTask: (id, x) => remove("Task deleted", deal(id).tasks, x),
  advice(id) { const d = deal(id), open = Start.RULES.filter(r => !["yes", "na"].includes(d.comp[r.k]?.status)); const by = {}; for (const r of open) (by[r.who] ||= []).push(r); const text = `Questions about ${d.title}${d.sol ? ` (${d.sol})` : ""}\n\n` + Object.entries(by).map(([w, rs]) => `${w}\n${rs.map(r => `- ${r.name}: Does this apply here? ${r.check}`).join("\n")}`).join("\n\n"); dialog(`<h2>Questions for an adviser</h2><p>Bring these to a free APEX meeting, or send them to the person named.</p><div class="field"><label class="sr" for="msg2">Questions</label><textarea id="msg2" rows="14">${esc(text)}</textarea></div><button type="button" class="btn primary" id="cq">Copy</button>`); $("#cq").onclick = () => copy($("#msg2").value); },
  docx: (id, k) => out(k, id, "docx"), xlsx: (id, k) => out(k, id, "xlsx"), csv: (id, k) => out(k, id, "csv"), print: (id, k) => printDoc(build(k, deal(id))),
  cap() { const doc = build("capability"); dialog(`<h2>Capability statement</h2><p>A one-page outline. Fill in the brackets in Word.</p><article class="paper">${Docs.html(doc)}</article><div class="row"><button type="button" class="btn primary" id="cw">Download Word</button></div>`); $("#cw").onclick = () => out("capability", "", "docx"); },
  approve(id) { const d = deal(id), miss = FINAL.filter((_, i) => !d.award["final" + i]).length, b = C.blockers(d, S); if (miss || b.length) return dialog(`<h2>The final check isn't complete</h2>${miss ? `<p>${plural(miss, "box", "boxes")} left to tick.</p>` : ""}${b.length ? `<ul class="blocks">${b.map(x => `<li>${esc(x.text)}</li>`).join("")}</ul>` : ""}${btn("close", "Go back")}`); d.approved = true; log(d, "Final check completed"); save(); render(); toast("Final check complete. You can now submit the quote yourself."); },
  report(_, k) { const ds = S.deals.filter(d => !d.practice), m = v => C.money(C.cents(v), true), rows = k === "payments" ? [["Deal", "Invoiced", "Government due", "Collected", "Collected on", "Supplier total", "Supplier due", "Paid to supplier"], ...ds.map(d => { const s = d.ship; return [d.title, m(s.invoiceAmt), say(s.payDue), m(s.paidAmt), say(s.paidDate), m(s.supplierOwed), say(s.supplierDue), m(s.supplierPaid)]; })] : [["Deal", "Stage", "Quote price", "Full cost", "Estimated profit", "Margin", "Final cost", "Collected", "Real profit"], ...ds.map(d => { const p = C.pricing(d.price), t = C.totals([d]); return [d.title, d.stage, C.money(p.price, true), C.money(p.total, true), C.money(p.profit, true), pct(p.margin), m(d.ship.finalCost), m(d.ship.paidAmt), t.realizedCount ? C.money(t.realized, true) : "Not closed"]; })]; if (!ds.length) return toast("There are no real deals to report yet"); download(`${k}-report.xlsx`, Docs.xlsx({ title: k === "payments" ? "Payment report" : "Profit report", sub: "Practice deals are not included. " + say(C.today()), blocks: [{ table: rows }] })); },
  answer: (k, x) => { S.learn[k] = +x; save(); render(); },
  restorePractice: () => ask("Reset practice deals?", "Your changes to the four practice deals will be replaced. Real deals aren't touched.", "Reset", () => undoable("Practice deals reset", () => { const ids = Research.PRACTICE.map(p => p.id); S.deals = [...S.deals.filter(d => !ids.includes(d.id)), ...practice()]; sync(); }), false),
  backup: () => { download(`contract-command-backup-${C.today()}.json`, new Blob([backupText()], { type: "application/json" })); render(); },
  backupLock() { if (!window.crypto?.subtle) return toast("This browser can't encrypt files here. Use the website address."); dialog(`<h2>Password-protected backup</h2><p>If you forget the password, the backup can't be opened by anyone.</p><div class="field"><label for="p1">Password</label><input id="p1" type="password" autocomplete="new-password"></div><div class="field"><label for="p2">Type it again</label><input id="p2" type="password" autocomplete="new-password"></div><p class="hint err" id="pe" role="alert"></p><button type="button" class="btn primary" id="pg">Download</button>`); $("#p1").focus(); $("#pg").onclick = async () => { const a = $("#p1").value; if (a.length < 10) return $("#pe").textContent = "Use at least 10 characters."; if (a !== $("#p2").value) return $("#pe").textContent = "The passwords don't match."; const t = await Docs.lock(backupText(), a); $("#dialog").close(); download(`contract-command-locked-${C.today()}.json`, new Blob([t], { type: "application/json" })); render(); }; },
  oldBackup: () => { const t = localStorage.getItem(OLD); if (!t) return toast("No earlier-version data was found"); download("command-center-backup.json", new Blob([t], { type: "application/json" })); }, seenUpgrade: () => { S.learn.upgradeSeen = true; save(); render(); },
  wipe: () => ask("Delete everything?", "This erases all your data in this browser, including the copy from the earlier version. Download a backup first. This can't be undone after you leave the page.", "Delete everything", () => { const old = localStorage.getItem(OLD); undoable("Everything was deleted", () => { S = { ...C.blank(), deals: practice() }; sync(); }); localStorage.removeItem(KEY + "-damaged"); if (old) localStorage.removeItem(OLD); }),
});
addEventListener("change", e => {
  const t = e.target; if (t.dataset.stage) return tryStage(deal(t.dataset.stage), t.value);
  if (t.dataset.due) { const d = deal(t.dataset.due), v = $("#due-t").value; d.due = v ? v + ":00" + $("#due-z").value : ""; d.approved = false; save(); if (t.tagName === "SELECT") later(30); return; }
  if (t.dataset.stress) { const k = t.dataset.stress; S.prefs.stress = t.checked ? [...new Set([...S.prefs.stress, k])] : S.prefs.stress.filter(x => x !== k); return save(); }
  if (t.id === "restore" && t.files[0]) { restoreFile(t.files[0]); t.value = ""; }
  if (t.id === "importReq" && t.files[0]) { const f = t.files[0]; t.value = ""; if (f.size > 1.5e7) return toast("That file is too large. Try a smaller export."); f.text().then(x => importRequests(f.name, x)).catch(err => toast("The file couldn't be imported. " + (err instanceof SyntaxError ? "It isn't valid JSON." : err.message))); }
});

// ---- Start ----
S = open();
document.querySelector("#nav").innerHTML = NAV.map(([g, l]) => `<h2>${g}</h2>${l.map(([p, n, i]) => `<a href="#/${p}" data-p="${p}" title="${n}">${icon(i)}<span>${n}</span></a>`).join("")}`).join("");
for (const [id, i] of [["menubtn", "menu"], ["backbtn", "back"], ["helpbtn", "help"], ["searchbtn", "find"]]) $("#" + id).insertAdjacentHTML("afterbegin", icon(i));
sync(); if (!damaged) save(); render();
$("#skip").addEventListener("click", e => { e.preventDefault(); $("#view").focus(); });
