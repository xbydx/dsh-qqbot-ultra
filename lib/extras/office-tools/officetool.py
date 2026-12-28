#!/usr/bin/env python3
"""办公文件工具箱：生成 docx/xlsx/pptx/md/csv/html/txt；PDF 合并/拆分/提取/压缩/OCR；图片压缩与格式转换。"""
import sys, os, json, csv, html

def read_spec(path):
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)

def create_docx(spec, out):
    try:
        from docx import Document
    except Exception as e:
        raise RuntimeError('生成 Word 需要 python-docx（pip install python-docx）: ' + str(e))
    doc = Document()
    title = spec.get('title') or ''
    if title:
        doc.add_heading(str(title), level=0)
    content = spec.get('content')
    if isinstance(content, str) and content.strip():
        for para in content.split('\n'):
            if para.strip():
                doc.add_paragraph(para.strip())
    for sec in spec.get('sections') or []:
        if sec.get('heading'):
            doc.add_heading(str(sec['heading']), level=1)
        body = sec.get('text') or sec.get('content') or ''
        for para in str(body).split('\n'):
            if para.strip():
                doc.add_paragraph(para.strip())
        items = sec.get('bullets') or sec.get('items') or []
        for it in items:
            doc.add_paragraph(str(it), style='List Bullet')
    for table in spec.get('tables') or []:
        rows = table.get('rows') or table
        if rows and isinstance(rows, list):
            cols = max(len(r) for r in rows)
            t = doc.add_table(rows=len(rows), cols=cols)
            t.style = 'Table Grid'
            for i, row in enumerate(rows):
                for j in range(cols):
                    t.cell(i, j).text = str(row[j]) if j < len(row) else ''
    doc.save(out)

def create_xlsx(spec, out):
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font
    except Exception as e:
        raise RuntimeError('生成 Excel 需要 openpyxl（pip install openpyxl）: ' + str(e))
    wb = Workbook()
    ws = wb.active
    ws.title = str(spec.get('sheet_name') or 'Sheet1')[:31]
    if spec.get('title'):
        ws.append([str(spec['title'])])
        ws.cell(row=1, column=1).font = Font(bold=True, size=13)
    rows = spec.get('rows') or []
    for r in rows:
        ws.append([str(c) if c is not None else '' for c in (r if isinstance(r, list) else [r])])
    for col in ws.columns:
        width = max((len(str(c.value or '')) for c in col), default=8)
        ws.column_dimensions[col[0].column_letter].width = min(48, max(10, width + 2))
    wb.save(out)

def create_pptx(spec, out):
    try:
        from pptx import Presentation
        from pptx.util import Pt
    except Exception as e:
        raise RuntimeError('生成 PPT 需要 python-pptx（pip install python-pptx）: ' + str(e))
    prs = Presentation()
    title = spec.get('title') or '演示文稿'
    slide = prs.slides.add_slide(prs.slide_layouts[0])
    slide.shapes.title.text = str(title)
    if slide.placeholders and len(slide.placeholders) > 1:
        slide.placeholders[1].text = str(spec.get('subtitle') or '')
    for item in spec.get('slides') or []:
        s = prs.slides.add_slide(prs.slide_layouts[1])
        s.shapes.title.text = str(item.get('title') or '')
        tf = s.placeholders[1].text_frame
        tf.clear()
        bullets = item.get('bullets') or item.get('content') or []
        if isinstance(bullets, str):
            bullets = [x.strip() for x in bullets.split('\n') if x.strip()]
        for idx, b in enumerate(bullets):
            p = tf.paragraphs[0] if idx == 0 else tf.add_paragraph()
            p.text = str(b)
            p.font.size = Pt(20)
    prs.save(out)

def create_text(spec, out, fmt):
    title = spec.get('title') or ''
    parts = []
    if fmt == 'md':
        if title: parts.append('# ' + str(title))
        if spec.get('content'): parts.append(str(spec['content']))
        for sec in spec.get('sections') or []:
            if sec.get('heading'): parts.append('## ' + str(sec['heading']))
            if sec.get('text'): parts.append(str(sec['text']))
            for b in sec.get('bullets') or []:
                parts.append('- ' + str(b))
        text = '\n\n'.join(parts)
    elif fmt == 'html':
        body = []
        if title: body.append('<h1>' + html.escape(str(title)) + '</h1>')
        if spec.get('content'):
            body.append('<pre>' + html.escape(str(spec['content'])) + '</pre>')
        for sec in spec.get('sections') or []:
            if sec.get('heading'): body.append('<h2>' + html.escape(str(sec['heading'])) + '</h2>')
            if sec.get('text'): body.append('<p>' + html.escape(str(sec['text'])).replace('\n', '<br>') + '</p>')
            if sec.get('bullets'):
                body.append('<ul>' + ''.join('<li>' + html.escape(str(b)) + '</li>' for b in sec['bullets']) + '</ul>')
        text = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + html.escape(str(title or '文档')) + '</title></head><body>' + '\n'.join(body) + '</body></html>'
    else:
        if title: parts.append(str(title))
        if spec.get('content'): parts.append(str(spec['content']))
        for sec in spec.get('sections') or []:
            if sec.get('heading'): parts.append(str(sec['heading']))
            if sec.get('text'): parts.append(str(sec['text']))
            for b in sec.get('bullets') or []:
                parts.append('• ' + str(b))
        text = '\n\n'.join(parts)
    with open(out, 'w', encoding='utf-8') as f:
        f.write(text)

def create_csv(spec, out):
    rows = spec.get('rows') or []
    with open(out, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        for r in rows:
            w.writerow(r if isinstance(r, list) else [r])

def parse_pages(spec, total):
    if not spec:
        return list(range(total))
    out = []
    for part in str(spec).split(','):
        part = part.strip()
        if not part: continue
        if '-' in part:
            a, b = part.split('-', 1)
            a, b = int(a), int(b)
            out.extend(range(max(0, a - 1), min(total, b)))
        else:
            i = int(part) - 1
            if 0 <= i < total: out.append(i)
    return sorted(set(out))

def pdf_op(argv):
    try:
        from pypdf import PdfReader, PdfWriter
    except Exception as e:
        raise RuntimeError('PDF 操作需要 pypdf（pip install pypdf）: ' + str(e))
    op = argv[0]
    if op == 'merge':
        out, inputs = argv[1], argv[2:]
        if not inputs: raise RuntimeError('merge 需要至少一个输入 PDF')
        w = PdfWriter()
        for p in inputs:
            r = PdfReader(p)
            for page in r.pages: w.add_page(page)
        with open(out, 'wb') as f: w.write(f)
        print(json.dumps({'ok': True, 'pages': len(w.pages), 'path': out}, ensure_ascii=False))
    elif op == 'split':
        src, outdir = argv[1], argv[2]
        pages_spec = argv[3] if len(argv) > 3 else ''
        os.makedirs(outdir, exist_ok=True)
        r = PdfReader(src)
        idxs = parse_pages(pages_spec, len(r.pages)) if pages_spec else list(range(len(r.pages)))
        files = []
        for i in idxs:
            w = PdfWriter(); w.add_page(r.pages[i])
            base = os.path.splitext(os.path.basename(src))[0]
            p = os.path.join(outdir, f'{base}-p{i + 1}.pdf')
            with open(p, 'wb') as f: w.write(f)
            files.append(p)
        print(json.dumps({'ok': True, 'files': files}, ensure_ascii=False))
    elif op == 'extract':
        src, out = argv[1], argv[2]
        pages_spec = argv[3] if len(argv) > 3 else ''
        r = PdfReader(src)
        idxs = parse_pages(pages_spec, len(r.pages)) if pages_spec else list(range(len(r.pages)))
        parts = []
        for i in idxs:
            parts.append(f'--- page {i + 1} ---\n' + (r.pages[i].extract_text() or ''))
        text = '\n\n'.join(parts).strip()
        with open(out, 'w', encoding='utf-8') as f: f.write(text)
        print(json.dumps({'ok': True, 'path': out, 'chars': len(text)}, ensure_ascii=False))
    elif op == 'compress':
        src, out = argv[1], argv[2]
        r = PdfReader(src); w = PdfWriter()
        for page in r.pages:
            try: page.compress_content_streams()
            except Exception: pass
            w.add_page(page)
        w.compress_identical_objects(remove_identicals=True, remove_orphans=True)
        with open(out, 'wb') as f: w.write(f)
        print(json.dumps({'ok': True, 'path': out, 'before': os.path.getsize(src), 'after': os.path.getsize(out)}, ensure_ascii=False))
    elif op == 'ocr':
        src, out = argv[1], argv[2]
        lang = argv[3] if len(argv) > 3 else 'chi_sim+eng'
        try:
            import fitz, pytesseract
            from PIL import Image
            import io
        except Exception as e:
            raise RuntimeError('PDF OCR 需要安装 pymupdf 和 pytesseract（以及系统 tesseract 命令）: ' + str(e))
        doc = fitz.open(src)
        parts = []
        for i, page in enumerate(doc):
            pix = page.get_pixmap(dpi=180)
            img = Image.open(io.BytesIO(pix.tobytes('png')))
            parts.append(f'--- page {i + 1} ---\n' + pytesseract.image_to_string(img, lang=lang))
        text = '\n\n'.join(parts)
        with open(out, 'w', encoding='utf-8') as f: f.write(text)
        print(json.dumps({'ok': True, 'path': out, 'chars': len(text)}, ensure_ascii=False))
    else:
        raise RuntimeError('未知 PDF 操作: ' + str(op))

def image_op(argv):
    try:
        from PIL import Image
    except Exception as e:
        raise RuntimeError('图片处理需要 Pillow（pip install pillow）: ' + str(e))
    op, src, out = argv[0], argv[1], argv[2]
    max_side = int(argv[3]) if len(argv) > 3 and argv[3] else 0
    quality = int(argv[4]) if len(argv) > 4 and argv[4] else 82
    img = Image.open(src)
    if max_side > 0:
        img.thumbnail((max_side, max_side), Image.LANCZOS)
    ext = os.path.splitext(out)[1].lower()
    if ext in ('.jpg', '.jpeg') and img.mode in ('RGBA', 'P', 'LA'):
        img = img.convert('RGB')
    if ext == '.gif':
        img.save(out, 'GIF')
    elif ext in ('.jpg', '.jpeg'):
        img.save(out, 'JPEG', quality=quality, optimize=True)
    elif ext == '.webp':
        img.save(out, 'WEBP', quality=quality, method=4)
    else:
        img.save(out, 'PNG', optimize=True)
    print(json.dumps({'ok': True, 'path': out, 'before': os.path.getsize(src), 'after': os.path.getsize(out), 'width': img.width, 'height': img.height}, ensure_ascii=False))

def main():
    if len(sys.argv) < 2:
        print('usage: officetool.py <create|pdf|image> ...', file=sys.stderr); sys.exit(2)
    cmd = sys.argv[1]
    try:
        if cmd == 'create':
            spec = read_spec(sys.argv[2]); out = sys.argv[3]
            fmt = (spec.get('format') or os.path.splitext(out)[1].lstrip('.')).lower()
            if fmt == 'docx': create_docx(spec, out)
            elif fmt in ('xlsx', 'xls'): create_xlsx(spec, out)
            elif fmt in ('pptx', 'ppt'): create_pptx(spec, out)
            elif fmt == 'csv': create_csv(spec, out)
            elif fmt == 'md': create_text(spec, out, 'md')
            elif fmt in ('html', 'htm'): create_text(spec, out, 'html')
            else: create_text(spec, out, 'txt')
            print(json.dumps({'ok': True, 'path': out, 'bytes': os.path.getsize(out)}, ensure_ascii=False))
        elif cmd == 'pdf':
            pdf_op(sys.argv[2:])
        elif cmd == 'image':
            image_op(sys.argv[2:])
        else:
            raise RuntimeError('未知命令: ' + cmd)
    except Exception as e:
        print(str(e), file=sys.stderr); sys.exit(1)
if __name__ == '__main__':
    main()
