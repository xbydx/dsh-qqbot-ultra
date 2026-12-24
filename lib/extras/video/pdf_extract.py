#!/usr/bin/env python3
"""Extract plain text from a PDF and print it as JSON.

Usage: pdf_extract.py <file.pdf> [max-chars]

Prints {"pages": <count>, "chars": <full text length>, "text": <truncated>}.
"""
import json
import sys


def load_reader():
    """PyMuPDF ships under the `pymupdf` name on recent releases; try both names."""
    try:
        import pymupdf
        return pymupdf
    except ImportError:
        pass
    try:
        import fitz
        return fitz
    except ImportError:
        print(json.dumps({'error': 'PDF reader library not installed (pymupdf)', 'pages': 0, 'chars': 0, 'text': ''}))
        sys.exit(1)


def collect_text(document):
    """Join non-empty, right-trimmed lines from every page in reading order."""
    pages = []
    for page in document:
        pages.append(page.get_text('text'))
    lines = []
    for line in '\n'.join(pages).splitlines():
        stripped = line.rstrip()
        if stripped.strip():
            lines.append(stripped)
    return '\n'.join(lines)


def main():
    if len(sys.argv) < 2:
        print(json.dumps({'error': 'pdf path required', 'pages': 0, 'chars': 0, 'text': ''}))
        sys.exit(2)
    pdf_path = sys.argv[1]
    limit = int(sys.argv[2]) if len(sys.argv) > 2 else 8000

    reader = load_reader()
    document = reader.open(pdf_path)
    try:
        text = collect_text(document)
        page_count = document.page_count
    finally:
        close = getattr(document, 'close', None)
        if close is not None:
            close()

    print(json.dumps({
        'pages': page_count,
        'chars': len(text),
        'text': text[:limit],
    }, ensure_ascii=False))


if __name__ == '__main__':
    main()
