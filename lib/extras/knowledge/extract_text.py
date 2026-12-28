#!/usr/bin/env python3
"""从本地文件提取纯文本：txt/md/csv/html/json 直接读；docx/pptx/xlsx 用 stdlib zip+XML 解析；PDF 依次尝试 pymupdf/pypdf。"""
import sys, os, re, zipfile, html, json

def strip_xml(xml):
    xml = re.sub(r'<w:tab[^>]*/>', '\t', xml)
    xml = re.sub(r'<w:br[^>]*/>', '\n', xml)
    xml = re.sub(r'</w:p>|</a:p>|</text:p>', '\n', xml)
    xml = re.sub(r'<[^>]+>', '', xml)
    return html.unescape(xml)

def read_zip_xml(path, patterns):
    out = []
    with zipfile.ZipFile(path) as z:
        names = sorted([n for n in z.namelist() if any(re.match(p, n) for p in patterns)])
        for n in names:
            try:
                out.append(strip_xml(z.read(n).decode('utf-8', 'ignore')))
            except Exception:
                pass
    return '\n'.join(out)

def extract(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == '.pdf':
        try:
            import fitz
            doc = fitz.open(path)
            return '\n'.join(page.get_text() for page in doc)
        except Exception:
            pass
        try:
            from pypdf import PdfReader
            return '\n'.join((p.extract_text() or '') for p in PdfReader(path).pages)
        except Exception:
            pass
        try:
            import PyPDF2
            r = PyPDF2.PdfReader(path)
            return '\n'.join((p.extract_text() or '') for p in r.pages)
        except Exception as e:
            raise RuntimeError('PDF 解析需要安装 pymupdf 或 pypdf（例如 pip install pymupdf）: ' + str(e))
    if ext == '.docx':
        return read_zip_xml(path, [r'word/document\.xml$'])
    if ext == '.pptx':
        return read_zip_xml(path, [r'ppt/slides/slide\d+\.xml$', r'ppt/notesSlides/notesSlide\d+\.xml$'])
    if ext == '.xlsx':
        # sharedStrings + 各 sheet 的数值/文本节点
        with zipfile.ZipFile(path) as z:
            shared = []
            if 'xl/sharedStrings.xml' in z.namelist():
                sx = z.read('xl/sharedStrings.xml').decode('utf-8', 'ignore')
                for si in re.findall(r'<si[^>]*>([\s\S]*?)</si>', sx):
                    shared.append(html.unescape(re.sub(r'<[^>]+>', '', si)))
            lines = []
            for n in sorted([n for n in z.namelist() if re.match(r'xl/worksheets/sheet\d+\.xml$', n)]):
                x = z.read(n).decode('utf-8', 'ignore')
                for row in re.findall(r'<row[^>]*>([\s\S]*?)</row>', x):
                    cells = []
                    for c in re.findall(r'<c[^>]*?(?:\s+t="([^"]*)")?[^>]*>([\s\S]*?)</c>', row):
                        typ, body = c
                        v = re.search(r'<v>([\s\S]*?)</v>', body)
                        t = re.search(r'<is>([\s\S]*?)</is>', body)
                        text = ''
                        if typ == 's' and v:
                            idx = int(v.group(1))
                            text = shared[idx] if idx < len(shared) else ''
                        elif t:
                            text = html.unescape(re.sub(r'<[^>]+>', '', t.group(1)))
                        elif v:
                            text = html.unescape(re.sub(r'<[^>]+>', '', v.group(1)))
                        cells.append(text.strip())
                    if any(cells):
                        lines.append('\t'.join(cells))
            return '\n'.join(lines)
    with open(path, 'rb') as f:
        data = f.read()
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        text = data.decode('gbk', 'ignore')
    if ext in ('.html', '.htm', '.xml'):
        text = re.sub(r'<(script|style)[^>]*>[\s\S]*?</\1>', ' ', text, flags=re.I)
        text = re.sub(r'<[^>]+>', ' ', text)
        text = html.unescape(text)
    return text

def main():
    if len(sys.argv) < 2:
        print('usage: extract_text.py <file> [max_chars]', file=sys.stderr)
        sys.exit(2)
    path = sys.argv[1]
    max_chars = int(sys.argv[2]) if len(sys.argv) > 2 else 0
    if not os.path.isfile(path):
        print('File not found: ' + path, file=sys.stderr)
        sys.exit(1)
    try:
        text = extract(path)
    except Exception as e:
        print(str(e), file=sys.stderr)
        sys.exit(1)
    text = re.sub(r'\r\n?', '\n', text)
    text = re.sub(r'[ \t]+\n', '\n', text)
    text = re.sub(r'\n{3,}', '\n\n', text).strip()
    if max_chars > 0:
        text = text[:max_chars]
    print(text)
if __name__ == '__main__':
    main()
