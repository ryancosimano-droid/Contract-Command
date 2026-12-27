#!/usr/bin/env python3
"""Build data/opportunities.js from the official SAM.gov public data file.

No API key or login is used. Source: the "Contract Opportunities" bulk extract that SAM.gov
publishes for public use. Usage: update_opportunities.py [local.csv]
"""
import csv, datetime as dt, email.utils, hashlib, html, json, re, sys, tempfile, urllib.request
from pathlib import Path

URL = "https://falextracts.s3.amazonaws.com/Contract%20Opportunities/datagov/ContractOpportunitiesFullCSV.csv"
OUT = Path(__file__).resolve().parent.parent / "data" / "opportunities.js"
MAX_OPEN, MAX_EARLY = 350, 80
KEEP = {  # product group (first two characters of the PSC) -> category
    "23": "Vehicles and trailers", "24": "Vehicles and trailers", "25": "Vehicle parts and kits", "32": "Tools and shop",
    "34": "Tools and shop", "35": "Cleaning and service equipment", "36": "Industry machinery", "37": "Farm and grounds",
    "38": "Construction equipment", "39": "Warehouse and lifting", "40": "Rope, cable and fittings", "41": "Heating and cooling",
    "42": "Safety and rescue", "43": "Pumps and compressors", "45": "Plumbing and heating", "46": "Water treatment",
    "47": "Pipe, hose and fittings", "48": "Pipe, hose and fittings", "49": "Tools and shop", "51": "Tools and shop",
    "52": "Tools and shop", "53": "Hardware and abrasives", "54": "Buildings and shelters", "55": "Lumber and building materials",
    "56": "Fencing and building materials", "59": "Electrical and electronic", "61": "Power and batteries", "62": "Lighting",
    "63": "Alarms and security", "65": "Medical", "66": "Test and lab equipment", "67": "Photo and video", "69": "Training items",
    "70": "Computers", "71": "Furniture", "72": "Household and commercial furnishings", "73": "Food service equipment",
    "74": "Office machines", "75": "Office supplies", "78": "Recreation and fitness", "79": "Cleaning supplies and equipment",
    "80": "Paint and sealants", "81": "Containers and packaging", "83": "Textiles and flags", "84": "Clothing and gear",
    "85": "Toiletries", "87": "Farm supplies", "93": "Raw materials", "94": "Raw materials", "95": "Metal stock", "99": "Miscellaneous",
}
TYPES = {"Solicitation": "open", "Combined Synopsis/Solicitation": "open", "Presolicitation": "presol", "Sources Sought": "sources"}
SKIP_TITLE = re.compile(r"^\d\d--|\bNSN\b|white ?paper|broad agency|research announcement|commercial solutions opening", re.I)
FLAGS = [  # wording that means extra work or extra rules
    ("install", r"\binstall(ation|ed|ing)?\b"), ("service", r"\b(maintenance|repair|calibration|rental|lease|service contract|labor)\b"),
    ("brand", r"brand[- ]name (only|mandatory)|no substitut|sole source|brand name justification"),
    ("medical", r"\b(medical|surgical|patient|implant|pharma|clinical)\b"),
    ("hazmat", r"\b(hazardous material|hazmat|explosive|ammunition|flammable|radioactive|liquid nitrogen|oxygen)\b"),
    ("construction", r"\b(construction|demolition|renovat\w+|roofing)\b"),
    ("restricted", r"\b(ITAR|export[- ]control\w*|controlled technical|JCP|DD ?2345|CMMC|classified)\b"),
    ("overseas", r"\b(embassy|consulate|OCONUS)\b"),
]

def due(raw):
    try:
        d = dt.datetime.fromisoformat(raw)
        return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)
    except ValueError:
        return None

def text(raw):
    t = html.unescape(re.sub(r"<[^>]+>", " ", html.unescape(raw or "")))
    t = re.sub(r"[\x80-\x9f]", lambda m: m[0].encode("latin-1").decode("cp1252", "ignore"), t)  # repairs Windows punctuation
    t = re.sub(r"\S+@\S+", "[email in official notice]", t)
    t = re.sub(r"\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b", "[phone in official notice]", t)
    return re.sub(r"\s+", " ", t).strip()

def nice(name):
    small = {"Of", "The", "And", "For"}
    if "," in name:  # "INTERIOR, DEPARTMENT OF THE" -> "Department of the Interior"
        a, b = name.split(",", 1)
        name = f"{b.strip()} {a.strip()}"
    w = [x.lower() if x in small and i else x for i, x in enumerate(name.title().split())]
    return " ".join(w).replace("Dept ", "Department ").replace("Us ", "US ")

def main():
    now = dt.datetime.now(dt.timezone.utc)
    if len(sys.argv) > 1:
        path, stamp = Path(sys.argv[1]), None
    else:
        tmp = tempfile.NamedTemporaryFile(suffix=".csv", delete=False)
        with urllib.request.urlopen(URL, timeout=120) as r:
            stamp = r.headers.get("Last-Modified")
            while chunk := r.read(1 << 20):
                tmp.write(chunk)
        tmp.close()
        path = Path(tmp.name)
    csv.field_size_limit(10**9)
    newest, versions, total = {}, {}, 0
    with open(path, encoding="latin-1", newline="") as fh:
        for r in csv.DictReader(fh):
            total += 1
            sol = r["Sol#"].strip() or r["NoticeId"]
            versions[sol] = versions.get(sol, 0) + 1
            # Every notice counts here, so an award or cancellation replaces an older request.
            if sol not in newest or r["PostedDate"] > newest[sol]["PostedDate"]:
                newest[sol] = r
    if total < 10000:
        sys.exit(f"Only {total} rows were read, so the old list was kept.")
    items = []
    for sol, r in newest.items():
        kind, psc, d = TYPES.get(r["Type"]), r["ClassificationCode"].strip(), due(r["ResponseDeadLine"])
        title = re.sub(r"^\d{4}--\s*", "", text(r["Title"]))
        if not kind or r["Active"] != "Yes" or not d or d <= now or psc[:2] not in KEEP or SKIP_TITLE.search(title):
            continue
        if "LOGISTICS AGENCY" in r["Sub-Tier"].upper() or (r["PopCountry"].strip() not in ("", "USA")):
            continue  # Military parts by stock number, and deliveries outside the US
        if psc[:2] in ("53", "59", "25") and "DEPT OF DEFENSE" in r["Department/Ind.Agency"]:
            continue  # Drawing-controlled military parts
        if sol.upper().startswith(("N00104", "N00383", "N0010", "SPR", "SPE", "FD20", "FA8", "W58R")):
            continue  # Weapon-system spare parts offices
        desc = text(r["Description"])
        blob = f"{title} {desc}"
        days = (d - now).days
        flags = [k for k, p in FLAGS if re.search(p, blob, re.I)]
        if days > 150:
            flags.append("date")  # Often a typing mistake or a standing notice
        agency = nice(r["Sub-Tier"].strip() or r["Department/Ind.Agency"])
        if agency == "Departmental Offices":
            agency = nice(r["Department/Ind.Agency"])
        items.append({
            "id": r["NoticeId"], "sol": sol, "t": title[:140], "type": kind, "ag": agency, "off": nice(r["Office"])[:60],
            "posted": r["PostedDate"][:10], "due": r["ResponseDeadLine"], "naics": r["NaicsCode"], "psc": psc, "cat": KEEP[psc[:2]],
            "sa": r["SetASideCode"].strip() if r["SetASideCode"].strip() != "NONE" else "", "st": r["PopState"].strip(), "city": r["PopCity"].strip()[:40],
            "sum": desc[:420], "ver": versions[sol], "cancel": bool(re.search(r"\bcancel(l?ed|lation)?\b", blob[:700], re.I)),
            "flags": flags, "fp": hashlib.sha256(f"{r['NoticeId']}{r['ResponseDeadLine']}{desc}".encode()).hexdigest()[:12],
        })
    items.sort(key=lambda x: due(x["due"]))
    items = [x for x in items if x["type"] == "open"][:MAX_OPEN] + [x for x in items if x["type"] != "open"][:MAX_EARLY]
    if len(items) < 20:
        sys.exit(f"Only {len(items)} requests matched, so the old list was kept.")
    src = email.utils.parsedate_to_datetime(stamp).isoformat() if stamp else dt.datetime.fromtimestamp(path.stat().st_mtime, dt.timezone.utc).isoformat()
    meta = {"source": "SAM.gov Contract Opportunities public data file", "fileDate": src, "checked": now.isoformat(timespec="seconds"), "rows": total}
    safe = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c").replace("\u2028", " ").replace("\u2029", " ")
    OUT.write_text("window.FEED={meta:" + safe(meta) + ",items:[\n" + ",\n".join(map(safe, items)) + "\n]};\n", encoding="utf-8")
    print(f"{len(items)} requests from {total} notices, file dated {src}")

if __name__ == "__main__":
    main()
