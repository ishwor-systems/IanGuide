"""Build the offline PDFs from the same records used by retrieval."""

from io import BytesIO
import json
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.pdfgen.canvas import Canvas
from pypdf import PdfReader, PdfWriter, Transformation
from pypdf.generic import RectangleObject


ROOT = Path(__file__).resolve().parents[1]
FIELDS = {
    "note": "Reference",
    "cause": "Possible cause",
    "remedy": "Remedy",
    "next_action": "Next action",
    "safety_warnings": "Safety warning",
}
GRAY = colors.HexColor("#555555")
BODY = ParagraphStyle("Body", fontName="Helvetica", fontSize=11, leading=16)
FIGURES = {
    "printer": {
        2: (0, 22, (.19, .59, .83, .90), "Filament path at the extruder. Prusa i3 MK3 handbook, PDF page 22."),
        3: (0, 24, (.10, .34, .88, .68), "First-layer calibration pattern. Prusa i3 MK3 handbook, PDF page 24."),
    },
    "gpu": {
        2: (0, 10, (.20, .12, .84, .47), "Reference card and fan position. NVIDIA GTX 970 user guide, PDF page 10."),
        3: (0, 9, (.18, .35, .73, .53), "Expansion-slot area used during card removal. NVIDIA GTX 970 user guide, PDF page 9."),
    },
    "blower": {
        2: (0, 2, (.06, .06, .90, .48), "WG518 housing and attachments. Worx owner’s manual, PDF page 2."),
        3: (1, 5, (.04, .32, .50, .58), "Blower tube assembly, Figure A. BLACK+DECKER BV3100 manual, PDF page 5."),
    },
    "chair": {
        2: (0, 30, (.53, .42, .89, .86), "Examples of dowel joints. Colorado State University Extension, PDF page 30."),
        3: (0, 32, (.35, .76, .65, .93), "Examples of clamping a wood repair. Colorado State University Extension, PDF page 32."),
    },
}


def write_paragraph(pdf, content, y, x=60, width=492):
    paragraph = Paragraph(content, BODY)
    _, height = paragraph.wrap(width, y)
    if y - height < 70:
        raise ValueError("Manual page exceeds its available space")
    paragraph.drawOn(pdf, x, y - height)
    return y - height - 14


def prepare_figure(filename, number, bounds):
    figure = PdfReader(ROOT / "manual-sources" / filename).pages[number - 1]
    box = figure.cropbox
    x0, y0, x1, y1 = bounds
    left = float(box.left + box.width * x0)
    right = float(box.left + box.width * x1)
    bottom = float(box.top - box.height * y1)
    top = float(box.top - box.height * y0)
    figure.cropbox = RectangleObject((left, bottom, right, top))
    figure.pop("/Annots", None)
    scale = min(204 / (right - left), 205 / (top - bottom))
    x = 348 + (204 - (right - left) * scale) / 2
    transform = Transformation().scale(scale).translate(x - left * scale, 622 - top * scale)
    return figure, transform, (top - bottom) * scale


def build(manual):
    path = ROOT / "manuals" / manual["pdf"]
    source_groups = [(doc["title"], doc["file"], doc["pages"]) for doc in manual["source_documents"]]
    page_count = len(manual["sections"]) + sum(len(pages) for _, _, pages in source_groups)
    figures = FIGURES[manual["id"]]
    prepared = {
        number: prepare_figure(source_groups[source_index][1], original_page, bounds)
        for number, (source_index, original_page, bounds, _) in figures.items()
    }
    content = BytesIO()
    pdf = Canvas(content, pagesize=(612, 792))
    for number, section in enumerate(manual["sections"], 1):
        if section["page"] != number:
            raise ValueError(f"Invalid PDF page number in {manual['id']}")
        pdf.setFillColor(colors.black)
        pdf.setFont("Helvetica-Bold", 22)
        pdf.drawString(60, 716, manual["manual_title"])
        pdf.setFont("Helvetica", 11)
        pdf.drawString(60, 692, "Illustrated troubleshooting and original source excerpts")
        pdf.setStrokeColor(GRAY)
        pdf.line(60, 674, 552, 674)
        y = write_paragraph(pdf, "<b>" + escape(section["section"]) + "</b>", 650)
        figure = figures.get(number)
        width = 260 if figure else 492
        for field, label in FIELDS.items():
            if field in section:
                y = write_paragraph(pdf, f"<b>{label}</b><br/>{escape(section[field])}", y, width=width)
        if figure:
            write_paragraph(pdf, escape(figure[3]), 613 - prepared[number][2], 348, 204)
        if number == 1:
            y = write_paragraph(pdf, "<b>Fault finder</b>", y)
            for item in manual["sections"]:
                if "cause" in item:
                    y = write_paragraph(pdf, escape(item["section"]) + f" &nbsp; | &nbsp; {item['page']}", y)
            y = write_paragraph(pdf, "<b>Original source excerpts</b>", y)
            first = len(manual["sections"]) + 1
            for title, _, pages in source_groups:
                last = first + len(pages) - 1
                location = str(first) if first == last else f"{first}-{last}"
                y = write_paragraph(pdf, escape(title) + f" &nbsp; | &nbsp; {location}", y)
                first = last + 1
            write_paragraph(pdf, "Original pages retain their printed numbering. Apply model-specific instructions only to the named model.", y)
        for reference in section.get("references", []):
            title = escape(reference["title"])
            url = escape(reference["url"], {'"': "&quot;"})
            y = write_paragraph(pdf, f'<link href="{url}" color="#222222"><u>{title}</u></link>', y, width=width)
        pdf.setFont("Helvetica", 10)
        pdf.drawString(60, 46, "IanGuide | Troubleshooting notes")
        pdf.drawRightString(552, 46, f"Page {number} of {page_count}")
        pdf.showPage()
    pdf.save()
    content.seek(0)
    writer = PdfWriter()
    writer.append(content, import_outline=False)
    for number, (figure, transform, _) in prepared.items():
        writer.pages[number - 1].merge_transformed_page(figure, transform)
    writer.add_metadata({"/Title": manual["manual_title"], "/Author": "IanGuide"})
    for section in manual["sections"]:
        writer.add_outline_item(section["section"], section["page"] - 1)
    for title, filename, pages in source_groups:
        source = PdfReader(ROOT / "manual-sources" / filename)
        start = len(writer.pages)
        writer.append(source, pages=[page - 1 for page in pages], import_outline=False)
        group = writer.add_outline_item(title + " (original excerpts)", start)
        for index, original_number in enumerate(pages, start):
            writer.add_outline_item(f"Original PDF page {original_number}", index, parent=group)
    with path.open("wb") as output:
        writer.write(output)


if __name__ == "__main__":
    for item in json.loads((ROOT / "manuals.json").read_text(encoding="utf-8")):
        build(item)
