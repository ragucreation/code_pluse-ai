import re
from io import BytesIO
from pathlib import Path
from typing import Literal
from xml.sax.saxutils import escape
from fastapi import Response, HTTPException
from pydantic import BaseModel, Field


class Entry(BaseModel):
    title: str = Field(max_length=1200)
    text: str = Field(max_length=30000)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")


class Section(BaseModel):
    heading: str = Field(max_length=100)
    rows: list[Entry] = Field(max_length=800)


class KpiItem(BaseModel):
    label: str = Field(max_length=60)
    value: str = Field(max_length=40)
    sub: str = Field(default="", max_length=80)


class LineRow(BaseModel):
    line: str = Field(max_length=20)
    severity: str = Field(max_length=40)
    color: str = Field(default="#475569", pattern=r"^#[0-9a-fA-F]{6}$")
    scanner: str = Field(max_length=40)
    rule: str = Field(max_length=140)
    message: str = Field(max_length=2000)
    original: str = Field(default="—", max_length=60)


class LineTable(BaseModel):
    file: str = Field(max_length=400)
    rows: list[LineRow] = Field(max_length=1000)


class Report(BaseModel):
    title: str = Field(max_length=600)
    subtitle: str = Field(max_length=1200)
    evidenceLabel: str = Field(default="Scanner evidence · Local static tools", max_length=120)
    kpis: list[KpiItem] = Field(default_factory=list, max_length=8)
    lineTables: list[LineTable] = Field(default_factory=list, max_length=600)
    sections: list[Section] = Field(max_length=15)


AI_HEADING = "AI commentary (non-authoritative)"
ERROR_TEXT_RE = re.compile(r"\b[1-9]\d*\s+errors?\b", re.IGNORECASE)


def has_inventory_error(item: Entry) -> bool:
    return bool(ERROR_TEXT_RE.search(item.text)) or item.color.lower() in ("#dc2626", "#b91c1c", "#c12842")


def clean(text):
    return "".join(c for c in text if c >= " " and c not in "\ufffe\uffff" or c == "\n")


def mix_white(hex_color, ratio=0.90):
    hex_color = hex_color.lstrip("#")
    r, g, b = (int(hex_color[i:i+2], 16) for i in (0, 2, 4))
    mr = round(r * (1 - ratio) + 255 * ratio)
    mg = round(g * (1 - ratio) + 255 * ratio)
    mb = round(b * (1 - ratio) + 255 * ratio)
    return f"#{mr:02x}{mg:02x}{mb:02x}"


def _shade_cell(cell, fill_hex):
    from docx.oxml import parse_xml
    from docx.oxml.ns import nsdecls
    tcPr = cell._tc.get_or_add_tcPr()
    tcPr.append(parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex.lstrip("#")}"/>'))


def _cell_border(cell, left=None, bottom="E2E8F0", top=None, right=None, sz="6"):
    from docx.oxml import parse_xml
    from docx.oxml.ns import nsdecls
    parts = []
    for side, col, width in [("top", top, sz), ("left", left, "18" if left else sz), ("bottom", bottom, sz), ("right", right, sz)]:
        if col:
            parts.append(f'<w:{side} w:val="single" w:sz="{width}" w:space="0" w:color="{col.lstrip("#")}"/>')
        else:
            parts.append(f'<w:{side} w:val="none" w:sz="0" w:space="0" w:color="auto"/>')
    tcPr = cell._tc.get_or_add_tcPr()
    tcPr.append(parse_xml(f'<w:tcBorders {nsdecls("w")}>{"".join(parts)}</w:tcBorders>'))


def _cell_pad(cell, top=80, bottom=80, left=120, right=120):
    from docx.oxml import parse_xml
    from docx.oxml.ns import nsdecls
    tcPr = cell._tc.get_or_add_tcPr()
    tcPr.append(parse_xml(
        f'<w:tcMar {nsdecls("w")}>'
        f'<w:top w:w="{top}" w:type="dxa"/><w:bottom w:w="{bottom}" w:type="dxa"/>'
        f'<w:left w:w="{left}" w:type="dxa"/><w:right w:w="{right}" w:type="dxa"/>'
        f'</w:tcMar>'
    ))


def word(doc: Report, stream):
    from docx import Document
    from docx.shared import RGBColor, Pt, Inches
    from docx.enum.table import WD_TABLE_ALIGNMENT
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    out = Document()
    for sec in out.sections:
        sec.top_margin = Inches(0.6)
        sec.bottom_margin = Inches(0.55)
        sec.left_margin = Inches(0.6)
        sec.right_margin = Inches(0.6)
        footer = sec.footer.paragraphs[0]
        fr = footer.add_run("CodePulse  ·  Static Analysis Report  ·  Page ")
        fr.font.name = "Segoe UI"
        fr.font.size = Pt(8.5)
        fr.font.color.rgb = RGBColor.from_string("64748B")
        field = OxmlElement("w:fldSimple")
        field.set(qn("w:instr"), "PAGE")
        footer._p.append(field)

    normal = out.styles["Normal"]
    normal.font.name = "Segoe UI"
    normal.font.size = Pt(9.5)
    normal.font.color.rgb = RGBColor.from_string("1E293B")
    normal.paragraph_format.space_after = Pt(4)

    # Ultra-minimalist Swiss / Apple white masthead (matches Report UI)
    cover = out.add_table(rows=1, cols=1)
    cover.alignment = WD_TABLE_ALIGNMENT.CENTER
    cover.autofit = True
    cc = cover.cell(0, 0)
    _cell_border(cc, left=None, bottom="09090B", top=None, right=None, sz="16")
    _cell_pad(cc, top=40, bottom=160, left=0, right=0)
    p0 = cc.paragraphs[0]
    p0.paragraph_format.space_after = Pt(4)
    er = p0.add_run("CODEPULSE  ·  STATIC ANALYSIS REPORT")
    er.font.name = "Segoe UI"; er.font.size = Pt(8); er.bold = True; er.font.color.rgb = RGBColor.from_string("64748B")
    pt = cc.add_paragraph()
    pt.paragraph_format.space_after = Pt(3)
    tr = pt.add_run(clean(doc.title))
    tr.font.name = "Segoe UI"; tr.font.size = Pt(22); tr.bold = True; tr.font.color.rgb = RGBColor.from_string("09090B")
    ps = cc.add_paragraph()
    ps.paragraph_format.space_after = Pt(0)
    sr = ps.add_run(clean(doc.subtitle) + "   ·   ")
    sr.font.name = "Segoe UI"; sr.font.size = Pt(9); sr.font.color.rgb = RGBColor.from_string("52525B")
    edot = ps.add_run("● ")
    edot.font.name = "Segoe UI"; edot.font.size = Pt(8.5); edot.font.color.rgb = RGBColor.from_string("10B981")
    elbl = ps.add_run(clean(doc.evidenceLabel).upper())
    elbl.font.name = "Segoe UI"; elbl.font.size = Pt(7.5); elbl.bold = True; elbl.font.color.rgb = RGBColor.from_string("334155")

    # Open borderless KPI snapshot strip
    if doc.kpis:
        sp = out.add_paragraph(); sp.paragraph_format.space_after = Pt(2)
        kt = out.add_table(rows=1, cols=len(doc.kpis))
        kt.alignment = WD_TABLE_ALIGNMENT.CENTER
        for idx, k in enumerate(doc.kpis):
            cell = kt.cell(0, idx)
            _cell_border(cell, top=None, bottom="E7E5E4", left="E7E5E4" if idx else None, right=None, sz="6")
            _cell_pad(cell, top=100, bottom=100, left=110 if idx else 0, right=80)
            cp = cell.paragraphs[0]; cp.paragraph_format.space_after = Pt(1)
            lr = cp.add_run(clean(k.label).upper())
            lr.font.size = Pt(7.2); lr.bold = True; lr.font.color.rgb = RGBColor.from_string("64748B")
            vp = cell.add_paragraph(); vp.paragraph_format.space_after = Pt(1)
            vr = vp.add_run(clean(k.value))
            vr.font.size = Pt(15); vr.bold = True; vr.font.color.rgb = RGBColor.from_string("09090B")
            if k.sub:
                subp = cell.add_paragraph(); subp.paragraph_format.space_after = Pt(0)
                subr = subp.add_run(clean(k.sub))
                subr.font.size = Pt(7.5); subr.font.color.rgb = RGBColor.from_string("64748B")

    for s_idx, section in enumerate(doc.sections, start=1):
        heading = clean(section.heading)
        is_ai = heading == AI_HEADING
        hp = out.add_paragraph()
        hp.paragraph_format.space_before = Pt(14)
        hp.paragraph_format.space_after = Pt(6)
        hp.paragraph_format.keep_with_next = True
        nr = hp.add_run(f"{s_idx:02d}   ")
        nr.font.name = "Consolas"; nr.bold = True; nr.font.size = Pt(9); nr.font.color.rgb = RGBColor.from_string("7C3AED" if is_ai else "94A3B8")
        hr = hp.add_run(heading.upper())
        hr.bold = True; hr.font.size = Pt(10.5); hr.font.color.rgb = RGBColor.from_string("4C1D95" if is_ai else "09090B")

        if heading == "Scan summary":
            if section.rows:
                lead = section.rows[0]
                is_partial = "incomplete" in lead.title.lower()
                lt = out.add_table(rows=1, cols=1)
                lc = lt.cell(0, 0)
                _shade_cell(lc, "FFFBEB" if is_partial else "F4FBF8")
                _cell_border(lc, left="D97706" if is_partial else "047857", bottom="E2E8F0", sz="6")
                _cell_pad(lc, top=90, bottom=90, left=140, right=120)
                lp = lc.paragraphs[0]; lp.paragraph_format.space_after = Pt(2)
                r1 = lp.add_run(clean(lead.title)); r1.bold = True; r1.font.size = Pt(11); r1.font.color.rgb = RGBColor.from_string("0F172A")
                lp2 = lc.add_paragraph(); lp2.paragraph_format.space_after = Pt(0)
                r2 = lp2.add_run(clean(lead.text)); r2.font.size = Pt(9.5); r2.font.color.rgb = RGBColor.from_string("1E293B")
            if len(section.rows) > 1:
                sp = out.add_paragraph(); sp.paragraph_format.space_after = Pt(2)
                st = out.add_table(rows=len(section.rows) - 1, cols=2)
                for idx, item in enumerate(section.rows[1:]):
                    c0, c1 = st.cell(idx, 0), st.cell(idx, 1)
                    c0.width, c1.width = Inches(1.85), Inches(5.4)
                    _cell_border(c0, bottom="E2E8F0", sz="6"); _cell_border(c1, bottom="E2E8F0", sz="6")
                    _cell_pad(c0, top=65, bottom=65, left=60, right=80); _cell_pad(c1, top=65, bottom=65, left=60, right=60)
                    err = item.color.lower() in ("#c12842", "#b91c1c", "#dc2626")
                    r0 = c0.paragraphs[0].add_run(clean(item.title).upper())
                    r0.bold = True; r0.font.size = Pt(8); r0.font.color.rgb = RGBColor.from_string("B91C1C" if err else "475569")
                    r1 = c1.paragraphs[0].add_run(clean(item.text))
                    r1.font.size = Pt(9.2); r1.font.color.rgb = RGBColor.from_string("B91C1C" if err else "0F172A")
        elif heading == "Severity" and not (len(section.rows) == 1 and section.rows[0].title == "Unavailable"):
            active = [x for x in section.rows if x.text.strip().isdigit() and int(x.text.strip()) > 0]
            zeros = [x.title for x in section.rows if x.text.strip() == "0"]
            tot = sum(int(x.text.strip()) for x in active) or 1
            if active:
                st = out.add_table(rows=len(active), cols=4)
                for idx, item in enumerate(active):
                    cnt = int(item.text.strip())
                    pct = round(100 * cnt / tot)
                    bar_fill = "█" * max(1, round(pct / 5))
                    bar_rest = "░" * max(0, 20 - len(bar_fill))
                    widths = [Inches(1.2), Inches(3.8), Inches(0.8), Inches(0.75)]
                    vals = [
                        (f"●  {clean(item.title)}", item.color[1:], True, 9, "Segoe UI"),
                        (bar_fill + bar_rest, item.color[1:], False, 8.5, "Consolas"),
                        (str(cnt), item.color[1:], True, 10.5, "Segoe UI"),
                        (f"{pct}%", "64748B", False, 8.5, "Segoe UI"),
                    ]
                    for ci, (txt, col, is_b, sz, fname) in enumerate(vals):
                        cc = st.cell(idx, ci); cc.width = widths[ci]
                        _shade_cell(cc, "F8FAFC")
                        _cell_border(cc, bottom="FFFFFF", sz="12")
                        _cell_pad(cc, top=65, bottom=65, left=80, right=80)
                        rr = cc.paragraphs[0].add_run(txt)
                        rr.bold = is_b; rr.font.size = Pt(sz); rr.font.name = fname; rr.font.color.rgb = RGBColor.from_string(col)
            else:
                zp = out.add_paragraph("Zero findings reported across all severity levels.")
                for r in zp.runs:
                    r.font.size = Pt(9); r.bold = True; r.font.color.rgb = RGBColor.from_string("047857")
            if zeros:
                zp = out.add_paragraph()
                zp.paragraph_format.space_before = Pt(4)
                r0 = zp.add_run("None reported: "); r0.bold = True; r0.font.size = Pt(8); r0.font.color.rgb = RGBColor.from_string("475569")
                r1 = zp.add_run(" · ".join(zeros)); r1.font.size = Pt(8); r1.font.color.rgb = RGBColor.from_string("64748B")
        elif heading == "Recommendations":
            bt = out.add_table(rows=len(section.rows) or 1, cols=1)
            for idx, item in enumerate(section.rows):
                c = bt.cell(idx, 0)
                _shade_cell(c, "FAFBFE")
                _cell_border(c, left=item.color, bottom="E2E8F0", top=None, right=None, sz="6")
                _cell_pad(c, top=80, bottom=80, left=140, right=110)
                p = c.paragraphs[0]; p.paragraph_format.space_after = Pt(2)
                r1 = p.add_run(clean(item.title)); r1.bold = True; r1.font.size = Pt(9.5); r1.font.color.rgb = RGBColor.from_string("0F172A")
                lines = clean(item.text).split("\n")
                for li, ln in enumerate(lines):
                    p2 = c.add_paragraph()
                    p2.paragraph_format.space_after = Pt(1 if li < len(lines) - 1 else 0)
                    p2.paragraph_format.left_indent = Inches(0.14 if ln.startswith("• ") else 0)
                    r2 = p2.add_run(ln)
                    r2.font.name = "Consolas" if ln.startswith("• ") else "Segoe UI"
                    r2.font.size = Pt(7.8 if ln.startswith("• ") else 8.6)
                    r2.font.color.rgb = RGBColor.from_string("334155")
        elif heading == "Scanner coverage":
            ct = out.add_table(rows=len(section.rows) + 1, cols=2)
            for ci, lbl in enumerate(("SCANNER", "COVERAGE & RULES")):
                hc = ct.cell(0, ci)
                _shade_cell(hc, "F8FAFC")
                _cell_border(hc, top="94A3B8", bottom="CBD5E1", sz="8")
                _cell_pad(hc, top=65, bottom=65, left=90, right=90)
                rr = hc.paragraphs[0].add_run(lbl); rr.bold = True; rr.font.size = Pt(8); rr.font.color.rgb = RGBColor.from_string("475569")
            for idx, item in enumerate(section.rows, start=1):
                for ci, txt in enumerate((item.title, item.text)):
                    c = ct.cell(idx, ci)
                    if idx % 2 == 0:
                        _shade_cell(c, "FAFBFC")
                    _cell_border(c, bottom="94A3B8" if idx == len(section.rows) else "E2E8F0", sz="6")
                    _cell_pad(c, top=60, bottom=60, left=90, right=90)
                    rr = c.paragraphs[0].add_run(clean(txt)); rr.font.size = Pt(8.8)
                    if ci == 0:
                        rr.bold = True; rr.font.color.rgb = RGBColor.from_string("0F172A")
        elif heading == "File inventory":
            for item in section.rows:
                is_err = has_inventory_error(item)
                p = out.add_paragraph()
                p.paragraph_format.space_after = Pt(0.8)
                p.paragraph_format.line_spacing = 1.05
                r1 = p.add_run(clean(item.title) + "   ")
                r1.font.name = "Consolas"; r1.font.size = Pt(7.8); r1.bold = True
                r1.font.color.rgb = RGBColor.from_string("DC2626" if is_err else item.color[1:])
                r2 = p.add_run(clean(item.text))
                r2.font.size = Pt(7.4); r2.bold = is_err
                r2.font.color.rgb = RGBColor.from_string("DC2626" if is_err else "64748B")
        elif heading == "Line-by-line findings" and doc.lineTables:
            for lt in doc.lineTables:
                fp = out.add_paragraph()
                fp.paragraph_format.space_before = Pt(8); fp.paragraph_format.space_after = Pt(3); fp.paragraph_format.keep_with_next = True
                from docx.oxml import parse_xml
                from docx.oxml.ns import nsdecls
                fp._p.get_or_add_pPr().append(parse_xml(f'<w:pBdr {nsdecls("w")}><w:bottom w:val="single" w:sz="10" w:space="2" w:color="0F172A"/></w:pBdr>'))
                fr = fp.add_run(f"{clean(lt.file)}   ·   {len(lt.rows)} {'finding' if len(lt.rows) == 1 else 'findings'}")
                fr.font.name = "Consolas"; fr.font.size = Pt(9.2); fr.bold = True; fr.font.color.rgb = RGBColor.from_string("0F172A")
                tb = out.add_table(rows=len(lt.rows), cols=3)
                widths = [Inches(0.62), Inches(5.38), Inches(1.25)]
                for ri, row_data in enumerate(lt.rows):
                    c0, c1, c2 = tb.cell(ri, 0), tb.cell(ri, 1), tb.cell(ri, 2)
                    c0.width, c1.width, c2.width = widths
                    for cc in (c0, c1, c2):
                        _shade_cell(cc, "F8FAFC")
                        _cell_pad(cc, top=55, bottom=55, left=80, right=70)
                    _cell_border(c0, left=row_data.color, bottom="FFFFFF", sz="6")
                    _cell_border(c1, left=None, bottom="FFFFFF", sz="6")
                    _cell_border(c2, left=None, bottom="FFFFFF", sz="6")
                    r_ln = c0.paragraphs[0].add_run(f"L{row_data.line}")
                    r_ln.bold = True; r_ln.font.name = "Consolas"; r_ln.font.size = Pt(8.2); r_ln.font.color.rgb = RGBColor.from_string("0F172A")
                    p_msg = c1.paragraphs[0]; p_msg.paragraph_format.space_after = Pt(1)
                    rm = p_msg.add_run(clean(row_data.message)); rm.font.size = Pt(8.3); rm.font.color.rgb = RGBColor.from_string("0F172A")
                    p_meta = c1.add_paragraph(); p_meta.paragraph_format.space_after = Pt(0)
                    rm2 = p_meta.add_run(f"{row_data.scanner} · {row_data.rule}"); rm2.font.name = "Consolas"; rm2.font.size = Pt(7.2); rm2.font.color.rgb = RGBColor.from_string("64748B")
                    p_sev = c2.paragraphs[0]; p_sev.paragraph_format.space_after = Pt(0)
                    rs = p_sev.add_run(row_data.severity); rs.bold = True; rs.font.size = Pt(8); rs.font.color.rgb = RGBColor.from_string(row_data.color[1:])
                    ro = p_sev.add_run(f"  (orig: {row_data.original})"); ro.font.size = Pt(7); ro.font.color.rgb = RGBColor.from_string("64748B")
        elif is_ai:
            note = out.add_paragraph("Separate from deterministic scanner evidence above. AI replies are guidance only and must be verified against the tool findings.")
            note.paragraph_format.space_after = Pt(4)
            for r in note.runs:
                r.italic = True; r.font.size = Pt(8.5); r.font.color.rgb = RGBColor.from_string("5B21B6")
            at = out.add_table(rows=len(section.rows) or 1, cols=1)
            for idx, item in enumerate(section.rows):
                c = at.cell(idx, 0)
                _shade_cell(c, "F7F6FC")
                _cell_border(c, left="7C3AED", bottom="E5E0F7", top="DDD6FE" if idx == 0 else None, right="DDD6FE", sz="6")
                _cell_pad(c, top=80, bottom=80, left=130, right=120)
                p = c.paragraphs[0]; p.paragraph_format.space_after = Pt(2)
                r1 = p.add_run(clean(item.title)); r1.bold = True; r1.font.size = Pt(9); r1.font.color.rgb = RGBColor.from_string("4C1D95")
                p2 = c.add_paragraph(); p2.paragraph_format.space_after = Pt(0)
                r2 = p2.add_run(clean(item.text)); r2.font.size = Pt(8.5); r2.font.color.rgb = RGBColor.from_string("1E293B")
        else:
            for item in section.rows:
                p = out.add_paragraph()
                p.paragraph_format.keep_with_next = True; p.paragraph_format.space_after = Pt(1)
                rr = p.add_run(clean(item.title)); rr.bold = True; rr.font.size = Pt(9.2); rr.font.color.rgb = RGBColor.from_string(item.color[1:])
                p2 = out.add_paragraph(clean(item.text)); p2.paragraph_format.space_after = Pt(4)
                for r in p2.runs:
                    r.font.size = Pt(8.8); r.font.color.rgb = RGBColor.from_string("334155")

    out.save(stream)


def pdf(doc: Report, stream):
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_RIGHT
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.pagesizes import A4
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    fonts = Path("C:/Windows/Fonts")
    tree_font = "Courier"
    if (fonts / "consola.ttf").exists():
        tree_font = "CPTree"
        pdfmetrics.registerFont(TTFont(tree_font, str(fonts / "consola.ttf")))
    regular, bold = "Helvetica", "Helvetica-Bold"
    if (fonts / "segoeui.ttf").exists() and (fonts / "segoeuib.ttf").exists():
        regular, bold = "CPRegular", "CPBold"
        for face, fname in [(regular, "segoeui.ttf"), (bold, "segoeuib.ttf")]:
            pdfmetrics.registerFont(TTFont(face, str(fonts / fname)))
        pdfmetrics.registerFontFamily(regular, normal=regular, bold=bold)

    usable_width = A4[0] - 80  # 40pt clean margins
    pages = SimpleDocTemplate(
        stream, pagesize=A4, leftMargin=40, rightMargin=40,
        topMargin=52, bottomMargin=46, title="CodePulse Report — " + clean(doc.title),
    )

    def decorate(canvas, document):
        canvas.setFillColor(colors.HexColor("#64748B"))
        canvas.setFont(bold, 7.6)
        canvas.drawString(40, A4[1] - 32, "CODEPULSE  ·  STATIC ANALYSIS REPORT")
        canvas.setFont(regular, 7.8)
        canvas.drawRightString(A4[0] - 40, A4[1] - 32, clean(doc.title)[:56])
        canvas.setStrokeColor(colors.HexColor("#ECEAE6"))
        canvas.setLineWidth(0.5)
        canvas.line(40, A4[1] - 38, A4[0] - 40, A4[1] - 38)
        canvas.line(40, 34, A4[0] - 40, 34)
        canvas.drawString(40, 22, "Generated locally · Raw source & secrets excluded")
        canvas.drawRightString(A4[0] - 40, 22, f"Page {document.page}")

    def para(text, size=9.2, color="#334155", font=None, leading=None, space_before=0, space_after=0, keep_next=False, align=0):
        style = ParagraphStyle(
            "report", fontName=font or regular, fontSize=size,
            leading=leading if leading is not None else size * 1.36,
            textColor=color, spaceBefore=space_before, spaceAfter=space_after,
            keepWithNext=keep_next, alignment=align, splitLongWords=True,
        )
        return Paragraph(escape(clean(text)).replace("\n", "<br/>"), style)

    def section_head(num, heading, is_ai=False):
        num_fg = "#7C3AED" if is_ai else "#94A3B8"
        title_fg = "#4C1D95" if is_ai else "#09090B"
        row_t = Table([[
            para(f"{num:02d}", 8.5, num_fg, tree_font, leading=10),
            para(heading.upper(), 10.0, title_fg, bold, leading=12),
        ]], colWidths=[22, usable_width - 22])
        row_t.setStyle(TableStyle([
            ("LINEABOVE", (0, 0), (-1, 0), 0.5, colors.HexColor("#ECEAE6")) if not is_ai else ("LINEABOVE", (0, 0), (-1, 0), 0, colors.white),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ("TOPPADDING", (0, 0), (-1, -1), 10 if not is_ai else 2),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]))
        return row_t

    story = []

    # Ultra-Minimalist Swiss / Apple White Masthead Cover (NO dark blue box!)
    ev_html = f'<font color="#10B981">●</font>&nbsp;&nbsp;{escape(clean(doc.evidenceLabel).upper())}'
    ev_style = ParagraphStyle("ev", fontName=bold, fontSize=7.2, leading=9.5, textColor="#334155", alignment=TA_RIGHT)
    cover = Table([[
        [
            para("CODEPULSE  ·  STATIC ANALYSIS REPORT", 7.6, "#64748B", bold, leading=9.5),
            para(doc.title, 25, "#09090B", bold, leading=28, space_before=4),
            para(doc.subtitle, 8.9, "#52525B", regular, leading=12, space_before=4),
        ],
        Paragraph(ev_html, ev_style),
    ]], colWidths=[usable_width * 0.68, usable_width * 0.32])
    cover.setStyle(TableStyle([
        ("LINEBELOW", (0, 0), (-1, -1), 1.8, colors.HexColor("#09090B")),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 14),
        ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
    ]))
    story.append(cover)

    # Open Borderless KPI Snapshot Strip
    if doc.kpis:
        kw = usable_width / len(doc.kpis)
        kcells = [[
            [
                para(k.label.upper(), 6.8, "#64748B", bold, leading=8.5),
                para(k.value, 16.5, "#09090B", bold, leading=19.5, space_before=2),
                para(k.sub, 7.0, "#64748B", regular, leading=9),
            ] for k in doc.kpis
        ]]
        kt = Table(kcells, colWidths=[kw] * len(doc.kpis))
        kt.setStyle(TableStyle([
            ("LINEBELOW", (0, 0), (-1, -1), 0.7, colors.HexColor("#E7E5E4")),
            ("LINEAFTER", (0, 0), (-2, -1), 0.5, colors.HexColor("#E7E5E4")),
            ("LEFTPADDING", (0, 0), (0, -1), 0),
            ("LEFTPADDING", (1, 0), (-1, -1), 10),
            ("RIGHTPADDING", (0, 0), (-2, -1), 8),
            ("RIGHTPADDING", (-1, 0), (-1, -1), 0),
            ("TOPPADDING", (0, 0), (-1, -1), 12),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 12),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ]))
        story.append(kt)

    for s_idx, section in enumerate(doc.sections, start=1):
        heading = clean(section.heading)
        is_ai = heading == AI_HEADING
        story.append(Spacer(1, 10))
        story.append(section_head(s_idx, heading, is_ai))
        story.append(Spacer(1, 6))

        if heading == "Scan summary":
            if section.rows:
                lead = section.rows[0]
                is_partial = "incomplete" in lead.title.lower()
                lc = Table([[[
                    para(lead.title, 11.2, "#09090B", bold, leading=14),
                    para(lead.text, 9.3, "#334155", regular, leading=13, space_before=2),
                ]]], colWidths=[usable_width])
                lc.setStyle(TableStyle([
                    ("LINEBEFORE", (0, 0), (0, -1), 2.8, colors.HexColor("#D97706" if is_partial else "#059669")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 11),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 3),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ]))
                story.append(lc)
            if len(section.rows) > 1:
                story.append(Spacer(1, 8))
                srows = []
                for item in section.rows[1:]:
                    is_err = item.color.lower() in ("#c12842", "#b91c1c", "#dc2626")
                    srows.append([
                        para(item.title.upper(), 7.4, "#B91C1C" if is_err else "#64748B", bold, leading=10),
                        para(item.text, 9.0, "#B91C1C" if is_err else "#0F172A", regular, leading=12.2),
                    ])
                st = Table(srows, colWidths=[usable_width * 0.27, usable_width * 0.73])
                st.setStyle(TableStyle([
                    ("LINEABOVE", (0, 0), (-1, 0), 0.5, colors.HexColor("#ECEAE6")),
                    ("LINEBELOW", (0, 0), (-1, -2), 0.4, colors.HexColor("#F1F0EC")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ]))
                story.append(st)
        elif heading == "Severity" and not (len(section.rows) == 1 and section.rows[0].title == "Unavailable"):
            active = [x for x in section.rows if x.text.strip().isdigit() and int(x.text.strip()) > 0]
            zeros = [x.title for x in section.rows if x.text.strip() == "0"]
            tot = sum(int(x.text.strip()) for x in active) or 1
            if active:
                bar_w = usable_width * 0.56
                srows = []
                for item in active:
                    cnt = int(item.text.strip())
                    pct = round(100 * cnt / tot)
                    fill_w = max(6.0, bar_w * (pct / 100.0))
                    rest_w = max(0.0, bar_w - fill_w)
                    meter = Table([[""] + ([""] if rest_w > 0 else [])], colWidths=[fill_w] + ([rest_w] if rest_w > 0 else []), rowHeights=[5])
                    meter_style = [("BACKGROUND", (0, 0), (0, 0), colors.HexColor(item.color)),
                                   ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                                   ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]
                    if rest_w > 0:
                        meter_style.append(("BACKGROUND", (1, 0), (1, 0), colors.HexColor("#F1F0EC")))
                    meter.setStyle(TableStyle(meter_style))
                    srows.append([
                        para(f"●  {item.title}", 9.0, item.color, bold, leading=11.5),
                        meter,
                        para(str(cnt), 10.5, "#09090B", bold, leading=12, align=TA_RIGHT),
                        para(f"{pct}%", 8.2, "#64748B", regular, leading=11, align=TA_RIGHT),
                    ])
                st = Table(srows, colWidths=[usable_width * 0.22, bar_w, usable_width * 0.11, usable_width * 0.11])
                st.setStyle(TableStyle([
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                    ("TOPPADDING", (0, 0), (-1, -1), 4.5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ]))
                story.append(st)
            else:
                story.append(para("Zero findings reported across all severity levels.", 8.8, "#059669", bold))
            if zeros:
                story.append(Spacer(1, 5))
                story.append(para("None reported: " + " · ".join(zeros), 7.8, "#64748B", regular, leading=10))
        elif heading == "Recommendations":
            for item in section.rows:
                raw_lines = clean(item.text).split("\n")
                advice_line = raw_lines[0] if raw_lines else ""
                bullets = [ln for ln in raw_lines[1:] if ln.strip()]
                body = [para(item.title, 9.5, "#09090B", bold, leading=12), para(advice_line, 8.6, "#334155", regular, leading=11.5, space_before=1.5)]
                if bullets:
                    body.append(para("\n".join(bullets), 7.2, "#334155", tree_font, leading=9.6, space_before=3))
                rcard = Table([[body]], colWidths=[usable_width])
                rcard.setStyle(TableStyle([
                    ("LINEBEFORE", (0, 0), (0, -1), 2.2, colors.HexColor(item.color)),
                    ("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor("#F1F0EC")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 10),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ]))
                story.append(rcard)
        elif heading == "Scanner coverage":
            table_rows = [[para("SCANNER", 7.4, "#64748B", bold), para("COVERAGE & SCOPE", 7.4, "#64748B", bold)]]
            for item in section.rows:
                table_rows.append([para(item.title, 8.9, "#09090B", bold, leading=11.5), para(item.text, 8.6, "#334155", regular, leading=11.5)])
            cov = Table(table_rows, colWidths=[usable_width * 0.27, usable_width * 0.73], repeatRows=1)
            cov.setStyle(TableStyle([
                ("LINEABOVE", (0, 0), (-1, 0), 1.1, colors.HexColor("#09090B")),
                ("LINEBELOW", (0, 0), (-1, 0), 0.7, colors.HexColor("#D6D3D1")),
                ("LINEBELOW", (0, -1), (-1, -1), 1.1, colors.HexColor("#09090B")),
                ("LINEBELOW", (0, 1), (-1, -2), 0.35, colors.HexColor("#F1F0EC")),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 5.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5.5),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]))
            story.append(cov)
        elif heading == "File inventory":
            table_rows = []
            for item in section.rows:
                is_err = has_inventory_error(item)
                title_txt = clean(item.title)
                if tree_font == "Courier":
                    title_txt = title_txt.translate(str.maketrans("└├─│", "++-|"))
                table_rows.append([
                    para(title_txt, 7.0, "#DC2626" if is_err else item.color, tree_font, leading=8.6),
                    para(item.text, 6.8, "#DC2626" if is_err else "#64748B", bold if is_err else regular, leading=8.6, align=TA_RIGHT),
                ])
            if table_rows:
                inv = Table(table_rows, colWidths=[usable_width * 0.70, usable_width * 0.30])
                inv.setStyle(TableStyle([
                    ("LINEBELOW", (0, 0), (-1, -2), 0.25, colors.HexColor("#F1F0EC")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                    ("TOPPADDING", (0, 0), (-1, -1), 1.6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 1.6),
                ]))
                story.append(inv)
        elif heading == "Line-by-line findings" and doc.lineTables:
            for lt in doc.lineTables:
                head = Table([[
                    para(lt.file, 8.9, "#09090B", tree_font, leading=11),
                    para(f"{len(lt.rows)} {'finding' if len(lt.rows) == 1 else 'findings'}", 7.6, "#475569", bold, leading=10, align=TA_RIGHT),
                ]], colWidths=[usable_width * 0.80, usable_width * 0.20])
                head.setStyle(TableStyle([
                    ("LINEBELOW", (0, 0), (-1, -1), 1.2, colors.HexColor("#09090B")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]))
                story.append(head)
                for rr in lt.rows:
                    item_t = Table([[
                        para(f"L{rr.line}", 8.0, "#09090B", tree_font, leading=10),
                        [
                            para(rr.message, 8.2, "#0F172A", regular, leading=10.8),
                            para(f"{rr.scanner} · {rr.rule}", 7.0, "#64748B", tree_font, leading=9, space_before=1.2),
                        ],
                        para(f"{rr.severity}\norig: {rr.original}", 7.3, rr.color, bold, leading=9.2, align=TA_RIGHT),
                    ]], colWidths=[usable_width * 0.09, usable_width * 0.74, usable_width * 0.17])
                    item_t.setStyle(TableStyle([
                        ("LINEBEFORE", (0, 0), (0, -1), 2.2, colors.HexColor(rr.color)),
                        ("LINEBELOW", (0, 0), (-1, -1), 0.35, colors.HexColor("#F1F0EC")),
                        ("LEFTPADDING", (0, 0), (-1, -1), 8),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 2),
                        ("TOPPADDING", (0, 0), (-1, -1), 5.5),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 5.5),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ]))
                    story.append(item_t)
                story.append(Spacer(1, 8))
        elif is_ai:
            story.append(para(
                "Separate from deterministic scanner evidence above. AI replies are guidance only and must be verified against the tool findings.",
                8.2, "#5B21B6", regular, leading=11, space_after=5
            ))
            table_rows = [[[para(item.title, 9.0, "#4C1D95", bold, leading=11.5), para(item.text, 8.4, "#1E293B", regular, leading=11.4, space_before=2)]] for item in section.rows]
            ai_box = Table(table_rows, colWidths=[usable_width])
            ai_box.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#FAF9FF")),
                ("LINEBEFORE", (0, 0), (0, -1), 2.6, colors.HexColor("#7C3AED")),
                ("LINEBELOW", (0, 0), (-1, -2), 0.4, colors.HexColor("#EDE9FE")),
                ("LEFTPADDING", (0, 0), (-1, -1), 11),
                ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ]))
            story.append(ai_box)
        else:
            for item in section.rows:
                card = Table([[[para(item.title, 9.0, "#09090B", bold, leading=11.5), para(item.text, 8.5, "#475569", regular, leading=11.5, space_before=1.5)]]], colWidths=[usable_width])
                card.setStyle(TableStyle([
                    ("LINEBEFORE", (0, 0), (0, -1), 2.0, colors.HexColor("#CBD5E1")),
                    ("LINEBELOW", (0, 0), (-1, -1), 0.35, colors.HexColor("#F1F0EC")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 10),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 5.5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5.5),
                ]))
                story.append(card)

    pages.build(story, onFirstPage=decorate, onLaterPages=decorate)


def export_report(format: Literal["pdf", "docx"], report: Report):
    if sum(len(r.title) + len(r.text) for s in report.sections for r in s.rows) > 1500000:
        raise HTTPException(413, "Report is too large for document export.")
    stream = BytesIO()
    (pdf if format == "pdf" else word)(report, stream)
    mime = "application/pdf" if format == "pdf" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return Response(stream.getvalue(), media_type=mime, headers={
        "Content-Disposition": f'attachment; filename="CodePulse-report.{format}"'
    })
