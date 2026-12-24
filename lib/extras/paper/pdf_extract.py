# PDF text extractor for the paper extras module (clean-room implementation).
#
# Invocation: python pdf_extract.py <pdf-path> [max-chars]
# Prints one JSON object to stdout: {"pages": int, "chars": int, "text": str}
#
# Text is the concatenation of every page's plain text, with blank lines
# removed and trailing spaces trimmed, cut to at most max-chars characters.
# PyMuPDF is imported lazily so that --help-style import checks stay cheap and
# a missing dependency surfaces as a normal ImportError at extraction time.
import json
import sys

FALLBACK_LIMIT = 8000
WHOLE_DOCUMENT = "text"


def open_pdf(document_path):
    from pymupdf import open as open_document

    return open_document(document_path)


def tidy(raw_text):
    rows = []
    for raw_line in raw_text.splitlines():
        if not raw_line.strip():
            continue
        rows.append(raw_line.rstrip())
    return "\n".join(rows)


def collect_pages(handle):
    per_page = []
    for sheet in handle:
        per_page.append(sheet.get_text(WHOLE_DOCUMENT))
    return per_page


def run(document_path, character_limit):
    handle = open_pdf(document_path)
    try:
        total_pages = handle.page_count
        extracted = tidy("\n".join(collect_pages(handle)))
    finally:
        handle.close()

    summary = {
        "pages": total_pages,
        "chars": len(extracted),
        "text": extracted[:character_limit],
    }
    return json.dumps(summary, ensure_ascii=False)


def resolve_limit(arguments):
    if len(arguments) > 2:
        return int(arguments[2])
    return FALLBACK_LIMIT


def main():
    arguments = sys.argv
    if len(arguments) < 2:
        print("pdf_extract.py: missing pdf path", file=sys.stderr)
        return 1
    sys.stdout.write(run(arguments[1], resolve_limit(arguments)) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
