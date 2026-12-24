#!/usr/bin/env python3
"""Extract the leading text of a PDF and print a small JSON summary.

Usage: pdf_extract.py <pdf-path> [max-chars]

Requires PyMuPDF (imported as ``pymupdf``). Output is a JSON object with
``pages``, ``chars`` and ``text`` keys; text is cut at max-chars.
"""
from __future__ import annotations

import json
import sys

DEFAULT_MAX_CHARS = 8000


def load_document(path: str):
    import pymupdf

    return pymupdf.open(path)


def normalize(raw: str) -> str:
    """Drop blank lines and trailing whitespace on the remaining ones."""
    kept = []
    for line in raw.splitlines():
        if line.strip():
            kept.append(line.rstrip())
    return "\n".join(kept)


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print("usage: pdf_extract.py <pdf-path> [max-chars]", file=sys.stderr)
        return 2

    limit = int(argv[2]) if len(argv) > 2 else DEFAULT_MAX_CHARS
    document = load_document(argv[1])
    try:
        page_texts = [page.get_text("text") for page in document]
        page_count = document.page_count
    finally:
        document.close()

    body = normalize("\n".join(page_texts))
    payload = {
        "pages": page_count,
        "chars": len(body),
        "text": body[:limit],
    }
    print(json.dumps(payload, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
