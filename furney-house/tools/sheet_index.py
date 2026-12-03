"""Sheet index of the plan set and the landscape set -> data/sheets.json (used by the Workspace 'Documents' tab).

  FURNEY_PDF=/path/Final_9250_KW_FURNEY_ISSUE_01.14.pdf \
  FURNEY_LANDSCAPE_PDF=/path/Furney_Residence_landscape_plan.pdf python3 tools/sheet_index.py

MSA set: sheet titles 1-10 come from the DRAWING INDEX on sheet 1; sheets 11-12 carry their titles as
vector outlines (no text layer), so those two titles were read from the rendered sheet and are hard-coded below.
Revision history comes from the 'ISSUES / REVISIONS' block of the title block.
Strata set: sheet number + the two title-block lines (e.g. 'CONCEPTUAL' + 'SITE PLAN') and the review stamp.
"""
import json, os, re
import pymupdf as fitz

HERE = os.path.dirname(os.path.abspath(__file__))
A = os.environ.get("FURNEY_PDF")
L = os.environ.get("FURNEY_LANDSCAPE_PDF")
out = {"sets": []}

if A:
    d = fitz.open(A)
    p1 = d[0]
    idx = next(b[4] for b in p1.get_text("blocks") if b[4].startswith("1\nCOVER SHEET"))
    toks = [t.strip() for t in idx.split("\n") if t.strip()]
    titles, i = {}, 0
    while i < len(toks):
        if toks[i].isdigit():
            n = int(toks[i]); i += 1; parts = []
            while i < len(toks) and not toks[i].isdigit():
                parts.append(toks[i]); i += 1
            titles[n] = " ".join(parts).replace("& DETAILS", "& DETAILS")
        else:
            i += 1
    # sheet 10's title wraps onto a block of its own ("DETAILS")
    for b in p1.get_text("blocks"):
        if b[0] > 2900 and b[1] < 400 and b[4].strip() == "DETAILS" and not titles.get(10, "").endswith("DETAILS"):
            titles[10] += " DETAILS"
    titles[10] = re.sub(r"&\s*$", "& DETAILS", titles[10])
    titles.setdefault(11, "TWO STORY RESIDENCE DETAIL SHEET")      # read from the rendered sheet (outlined text)
    titles.setdefault(12, "2021 IECC ENERGY CODE REQUIREMENTS")    # read from the rendered sheet (outlined text)
    rev = next(b[4] for b in p1.get_text("blocks") if b[4].startswith("LA\n9/15/25"))
    r = [t.strip() for t in rev.split("\n") if t.strip()]
    revisions = [{"by": r[k], "date": r[k + 1], "what": r[k + 2]} for k in range(0, len(r) - 2, 3)]
    sheets = []
    for n in range(1, d.page_count + 1):
        sheets.append({"id": f"A{n}", "no": str(n), "title": titles.get(n, ""), "source": "drawing index, sheet 1" if n <= 10 else "title read from the sheet (no text layer)"})
    out["sets"].append({"id": "msa", "name": "MSA Architecture + Interiors · construction set", "job": "2GL-5-9250", "issue": "01-14-26 ISSUE",
                        "file": os.path.basename(A), "pages": d.page_count, "revisions": revisions, "sheets": sheets,
                        "note": "Cover note 22: civil, geotechnical, structural, mechanical, electrical and plumbing design by others."})

if L:
    d = fitz.open(L)
    sheets = []
    for i, pg in enumerate(d):
        t = [l.strip() for l in pg.get_text("text").split("\n")]
        no = title = status = None
        for j, l in enumerate(t):
            if re.fullmatch(r"L\d\.\d", l) and t[j + 1] not in ("2", "3", "965") and not t[j + 1].isdigit():
                no, title = l, t[j + 1]
            if l == "FOR REVIEW ONLY":
                status = t[j + 1]
        if title == "PAGE":
            title = ""
        sheets.append({"id": no, "no": no, "title": " ".join(x for x in (status, title) if x).strip(), "source": "title block"})
    out["sets"].append({"id": "strata", "name": "Strata Landscape · landscape set", "job": "Furney Residence", "issue": "2026-07-31",
                        "file": os.path.basename(L), "pages": d.page_count, "revisions": [], "sheets": sheets,
                        "note": "Every sheet is stamped FOR REVIEW ONLY · NOT FOR REGULATORY APPROVAL, PERMITTING OR CONSTRUCTION."})

dst = os.path.join(HERE, "..", "data", "sheets.json")
with open(dst, "w") as f:
    json.dump(out, f, indent=1)
print(json.dumps(out, indent=1))
