/* Turns a simple document ({title, sub, blocks}) into Word, Excel, CSV or a print page. Blocks: {h} {p} {list} {table} */
window.Docs = (() => {
const x = s => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const enc = new TextEncoder();
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
function zip(files) { // uncompressed ZIP, which Word and Excel both accept
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text), h = new DataView(new ArrayBuffer(30)), c = crc(d);
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x800, 2], [12, 0x21, 2], [14, c, 4], [18, d.length, 4], [22, d.length, 4], [26, n.length, 2]].forEach(([o, v, s]) => s === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
    const e = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x800, 2], [14, 0x21, 2], [16, c, 4], [20, d.length, 4], [24, d.length, 4], [28, n.length, 2], [42, at, 4]].forEach(([o, v, s]) => s === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true));
    parts.push(new Uint8Array(h.buffer), n, d); dir.push(new Uint8Array(e.buffer), n); at += 30 + n.length + d.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...dir, new Uint8Array(end.buffer)]);
}
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', REL = "http://schemas.openxmlformats.org/package/2006/relationships", ODR = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const types = list => `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${list.map(([p, t]) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`).join("")}</Types>`;
const rels = list => `${HEAD}<Relationships xmlns="${REL}">${list.map(([id, t, to]) => `<Relationship Id="${id}" Type="${ODR}/${t}" Target="${to}"/>`).join("")}</Relationships>`;

function docx(d) {
  const run = (t, b) => String(t ?? "").split("\n").map((l, i) => `<w:r>${b ? "<w:rPr><w:b/></w:rPr>" : ""}${i ? "<w:br/>" : ""}<w:t xml:space="preserve">${x(l)}</w:t></w:r>`).join("");
  const p = (t, style, b) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${run(t, b)}</w:p>`;
  const table = rows => { const n = Math.max(...rows.map(r => r.length)), w = Math.floor(9360 / n), edge = ["top", "left", "bottom", "right", "insideH", "insideV"].map(e => `<w:${e} w:val="single" w:sz="4" w:space="0" w:color="C5CCD6"/>`).join("");
    return `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>${edge}</w:tblBorders><w:tblCellMar><w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(n)}</w:tblGrid>${rows.map((r, i) => `<w:tr>${i ? "" : "<w:trPr><w:tblHeader/></w:trPr>"}${Array.from({ length: n }, (_, j) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${i ? "" : '<w:shd w:val="clear" w:color="auto" w:fill="EEF2F7"/>'}</w:tcPr>${p(r[j], "", !i)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>${p("")}`; };
  const body = p(d.title, "Title") + (d.sub ? p(d.sub) : "") + d.blocks.map(b => b.h ? p(b.h, "Heading1") : b.p !== undefined ? p(b.p) : b.list ? b.list.map(t => p("•  " + t)).join("") : table(b.table)).join("");
  const style = (id, name, sz, before) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="100"/>${id === "Heading1" ? '<w:outlineLvl w:val="0"/>' : ""}</w:pPr><w:rPr><w:b/><w:color w:val="12233D"/><w:sz w:val="${sz}"/></w:rPr></w:style>`;
  return zip([["[Content_Types].xml", types([["/word/document.xml", "wordprocessingml.document.main"], ["/word/styles.xml", "wordprocessingml.styles"]])], ["_rels/.rels", rels([["rId1", "officeDocument", "word/document.xml"]])], ["word/_rels/document.xml.rels", rels([["rId1", "styles", "styles.xml"]])],
    ["word/styles.xml", `${HEAD}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style("Title", "Title", 36, 0)}${style("Heading1", "heading 1", 26, 240)}</w:styles>`],
    ["word/document.xml", `${HEAD}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`]]);
}
const flat = d => [[d.title], ...(d.sub ? [[d.sub]] : []), ...d.blocks.flatMap(b => b.h ? [[], [b.h]] : b.p !== undefined ? [[b.p]] : b.list ? b.list.map(t => [t]) : b.table)];
function xlsx(d) {
  const bold = new Set(), rows = [[d.title]]; bold.add(0); if (d.sub) rows.push([d.sub]);
  for (const b of d.blocks) { if (b.h) { rows.push([]); bold.add(rows.length); rows.push([b.h]); } else if (b.p !== undefined) rows.push([b.p]); else if (b.list) b.list.forEach(t => rows.push([t])); else { bold.add(rows.length); rows.push(...b.table); } }
  const col = n => n > 25 ? String.fromCharCode(64 + Math.floor(n / 26)) + String.fromCharCode(65 + n % 26) : String.fromCharCode(65 + n);
  const cell = (v, r, c) => { const s = String(v ?? ""), num = /^-?\$?\d[\d,]*(\.\d+)?$/.test(s) && !/^0\d/.test(s) && s.replace(/\D/g, "").length < 12 ? s.replace(/[$,]/g, "") : null, ref = col(c) + (r + 1), b = bold.has(r);
    return s === "" ? "" : num !== null ? `<c r="${ref}" s="${s.includes("$") ? b ? 3 : 2 : b ? 1 : 0}"><v>${num}</v></c>` : `<c r="${ref}" t="inlineStr" s="${b ? 1 : 4}"><is><t xml:space="preserve">${x(s)}</t></is></c>`; };
  const n = Math.max(1, ...rows.map(r => r.length));
  return zip([["[Content_Types].xml", types([["/xl/workbook.xml", "spreadsheetml.sheet.main"], ["/xl/worksheets/sheet1.xml", "spreadsheetml.worksheet"], ["/xl/styles.xml", "spreadsheetml.styles"]])], ["_rels/.rels", rels([["rId1", "officeDocument", "xl/workbook.xml"]])], ["xl/_rels/workbook.xml.rels", rels([["rId1", "worksheet", "worksheets/sheet1.xml"], ["rId2", "styles", "styles.xml"]])],
    ["xl/workbook.xml", `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${ODR}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/styles.xml", `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf fontId="0" xfId="0"/><xf fontId="1" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="164" fontId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" applyNumberFormat="1" applyFont="1"/><xf fontId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ["xl/worksheets/sheet1.xml", `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${Array.from({ length: n }, (_, i) => `<col min="${i + 1}" max="${i + 1}" width="${i ? 24 : 36}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join("")}</row>`).join("")}</sheetData></worksheet>`]]);
}
const csvText = rows => rows.map(r => r.map(v => { const s = Core.safeCell(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n");
const csv = rows => new Blob(["\ufeff" + csvText(rows)], { type: "text/csv" });
const html = d => `<h1>${x(d.title)}</h1>${d.sub ? `<p class="mute">${x(d.sub)}</p>` : ""}${d.blocks.map(b => b.h ? `<h2>${x(b.h)}</h2>` : b.p !== undefined ? `<p>${x(b.p).replace(/\n/g, "<br>")}</p>` : b.list ? `<ul>${b.list.map(t => `<li>${x(t)}</li>`).join("")}</ul>` : `<div class="scroll"><table><thead><tr>${b.table[0].map(c => `<th>${x(c)}</th>`).join("")}</tr></thead><tbody>${b.table.slice(1).map(r => `<tr>${r.map(c => `<td>${x(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`).join("")}`;
function parseCsv(text) {
  const rows = [[""]]; let q = false; text = text.replace(/^\ufeff/, "");
  for (let i = 0; i < text.length; i++) { const c = text[i], r = rows[rows.length - 1];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { r[r.length - 1] += '"'; i++; } else q = false; } else r[r.length - 1] += c; }
    else if (c === '"') q = true; else if (c === ",") r.push(""); else if (c === "\n") rows.push([""]); else if (c !== "\r") r[r.length - 1] += c; }
  return rows.filter(r => r.some(v => v.trim()));
}
function save(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
// Password-protected backups: AES-256-GCM with a key from PBKDF2-SHA256.
const b64 = b => { let s = ""; for (const v of new Uint8Array(b)) s += String.fromCharCode(v); return btoa(s); }, un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const key = async (pw, salt, n) => crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: n, hash: "SHA-256" }, await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveKey"]), { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
async function lock(text, pw) { const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), n = 600000; return JSON.stringify({ locked: 1, n, salt: b64(salt), iv: b64(iv), data: b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(pw, salt, n), enc.encode(text))) }); }
async function unlock(o, pw) { const n = Math.min(Math.max(Number(o.n) || 0, 100000), 5000000); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: un(o.iv) }, await key(pw, un(o.salt), n), un(o.data))); }
return { docx, xlsx, csv, csvText, flat, html, parseCsv, save, lock, unlock, x };
})();
