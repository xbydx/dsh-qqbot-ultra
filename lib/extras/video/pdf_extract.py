#!/usr/bin/env python3
"""Extract readable text from a PDF for scripting use.

Usage: pdf_extract.py <file.pdf> [max-chars=8000] [--chars N]
Stdout: {"pages": N, "chars": M, "text": "..."} while stderr carries the
error string on failure (exit 1).

Backends are tried in order: PyMuPDF (fitz), pypdf, PyPDF2, pdfminer.six.
"""

import json
import sys


def read_with_fitz(path, limit):
    import fitz
    with fitz.open(path) as document:
        pieces = [page.get_text() for page in document]
        return len(document), pieces


def read_with_pypdf(path, limit):
    try:
        from pypdf import PdfReader
    except ImportError:
        from PyPDF2 import PdfReader
    reader = PdfReader(path)
    text = []
    for page in reader.pages:
        try:
            text.append(page.extract_text() or "")
        except Exception:
            text.append("")
    return len(reader.pages), text


def read_with_pdfminer(path, limit):
    from pdfminer.high_level import extract_text
    with open(path, "rb") as handle:
        body = extract_text(handle)
    return body.count("\f") + 1, [body]


def extract(path, limit):
    problems = []
    for reader in (read_with_fitz, read_with_pypdf, read_with_pdfminer):
        try:
            pages, pieces = reader(path, limit)
            joined = "\n".join(piece.rstrip("\n") for piece in pieces)
            return {"pages": pages, "chars": len(joined), "text": joined[:limit]}
        except ImportError as missing:
            problems.append(str(missing))
            continue
        except Exception as failure:
            raise SystemExit("pdf_extract: " + str(failure))
    raise SystemExit("pdf_extract: no usable PDF backend (" + "; ".join(problems) + ")")


def main(argv):
    if not argv:
        sys.stderr.write("usage: pdf_extract.py <pdf> [max-chars]\n")
        return 2
    path = argv[0]
    limit = 8000
    rest = argv[1:]
    index = 0
    while index < len(rest):
        token = rest[index]
        if token == "--chars" and index + 1 < len(rest):
            limit = int(rest[index + 1])
            index += 2
            continue
        try:
            limit = int(token)
        except ValueError:
            pass
        index += 1
    limit = max(100, min(limit, 500000))
    try:
        report = extract(path, limit)
    except SystemExit as problem:
        sys.stderr.write(str(problem) + "\n")
        return 1
    print(json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
