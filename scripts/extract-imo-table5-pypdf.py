"""Independent IMO Table 5 extract (RD-FIX3-06).

Reads an official IMO Meteor Shower Calendar PDF with pypdf (a third-party
PDF library, not this repo's own parser) and writes the Table 5 rows for the
13 showers in data/stars/meteor-showers.json, exactly as pypdf returns them.
Short extract only, per https://www.imo.net/about/using-imo-data/.

Usage (in a scratch venv with pypdf==5.1.0 installed):
  python -I scripts/extract-imo-table5-pypdf.py <cal2026.pdf> 2026 <url> <capturedAtIso> > out.txt
"""

import hashlib
import sys

import pypdf

CODES = [
    "010 QUA", "006 LYR", "031 ETA", "005 SDA", "001 CAP", "007 PER", "009 DRA",
    "008 ORI", "002 STA", "017 NTA", "013 LEO", "004 GEM", "015 URS",
]


def main() -> None:
    pdf_path, year, url, captured_at = sys.argv[1:5]
    with open(pdf_path, "rb") as fh:
        data = fh.read()
    reader = pypdf.PdfReader(pdf_path)
    page_index = None
    lines = []
    for index, page in enumerate(reader.pages):
        text = page.extract_text() or ""
        if "Table 5. Working List of Visual Meteor Showers" in text:
            page_index = index
            lines = text.splitlines()
            break
    if page_index is None:
        sys.exit("Table 5 not found")
    rows = []
    for code in CODES:
        match = [line for line in lines if f"({code})" in line]
        if len(match) != 1:
            sys.exit(f"{code}: expected one row, found {len(match)}")
        rows.append(match[0])
    out = [
        f"# Independent extract of IMO {year} Meteor Shower Calendar, Table 5 (13 catalog rows only)",
        "# Source: International Meteor Organization (IMO) - www.imo.net",
        f"# URL: {url}",
        f"# Captured: {captured_at}",
        f"# PDF bytes: {len(data)}",
        f"# PDF sha256: {hashlib.sha256(data).hexdigest()}",
        f"# Tool: pypdf {pypdf.__version__} PdfReader.pages[{page_index}].extract_text(), rows copied unchanged",
        f"# PDF page: {page_index + 1}",
        "",
        *rows,
    ]
    sys.stdout.write("\n".join(out) + "\n")


if __name__ == "__main__":
    main()
