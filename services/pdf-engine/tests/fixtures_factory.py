"""Programmatic generator for representative PDF test fixtures.

Produces realistic test PDFs covering all 3 editing engines and edge cases:
1. native_invoice_pdf()       - Styled text, multiple paragraphs, colored text, embedded image
2. acroform_pdf()             - Interactive AcroForm (text, checkbox, dropdown, signature field)
3. flat_non_interactive_form_pdf() - Visual-only form (underline blanks, boxes, checkboxes, date, signature box, photo placeholder)
4. scanned_document_pdf()     - Image-only rasterized scan on warm paper background (zero text layer)
5. xfa_mock_pdf()             - PDF containing an /AcroForm /XFA dictionary for honest diagnostic reporting
6. encrypted_pdf()            - Password-protected PDF
"""
from __future__ import annotations

import io
import pikepdf
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas


def make_sample_png(width: int = 120, height: int = 60, bg: tuple[int, int, int] = (30, 64, 175)) -> bytes:
    img = Image.new("RGB", (width, height), color=bg)
    draw = ImageDraw.Draw(img)
    draw.rectangle([6, 6, width - 7, height - 7], outline=(255, 255, 255), width=2)
    draw.line([(10, height // 2), (width - 10, height // 2)], fill=(147, 197, 253), width=3)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def native_invoice_pdf() -> bytes:
    """Multi-page native PDF with styled colored text, paragraph block, confidential secret, and logo image."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    w, h = letter  # 612 x 792

    # Page 1
    logo = ImageReader(io.BytesIO(make_sample_png(120, 48, (15, 23, 42))))
    c.drawImage(logo, 50, h - 90, width=100, height=40)

    c.setFont("Helvetica-Bold", 20)
    c.setFillColor(colors.HexColor("#1E3A8A"))
    c.drawString(170, h - 68, "ACME GLOBAL INVOICE")

    c.setFont("Helvetica", 11)
    c.setFillColor(colors.HexColor("#111827"))
    c.drawString(50, h - 130, "Invoice Number: INV-2026-0042")
    c.drawString(50, h - 150, "Client Name: Jane Doe Enterprises")
    c.drawString(50, h - 170, "Confidential Tax ID: SSN-999-88-7777")

    c.setFont("Helvetica-Bold", 13)
    c.setFillColor(colors.HexColor("#0F766E"))
    c.drawString(50, h - 220, "Project Summary")

    c.setFont("Helvetica", 11)
    c.setFillColor(colors.HexColor("#1F2937"))
    c.drawString(50, h - 245, "This agreement covers annual enterprise document automation.")
    c.drawString(50, h - 263, "Payment is due within thirty calendar days of receipt.")
    c.drawString(50, h - 281, "Total Amount Due: $4,850.00 USD")

    c.showPage()

    # Page 2
    c.setFont("Helvetica-Bold", 16)
    c.setFillColor(colors.HexColor("#111827"))
    c.drawString(50, h - 72, "Terms and Conditions")
    c.setFont("Helvetica", 11)
    c.drawString(50, h - 104, "All services are governed by the master subscription agreement.")
    c.showPage()
    c.save()
    return buf.getvalue()


def acroform_pdf() -> bytes:
    """Interactive AcroForm PDF with text fields, checkbox, and choice dropdown."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    w, h = letter
    form = c.acroForm

    c.setFont("Helvetica-Bold", 16)
    c.drawString(50, h - 60, "Employee Onboarding Form (Interactive)")

    c.setFont("Helvetica", 11)
    c.drawString(50, h - 110, "Full Name:")
    form.textfield(
        name="full_name",
        tooltip="Full Name",
        x=150,
        y=h - 120,
        width=260,
        height=22,
        borderStyle="solid",
        fillColor=colors.HexColor("#F8FAFC"),
        textColor=colors.black,
        forceBorder=True,
    )

    c.drawString(50, h - 155, "Work Email:")
    form.textfield(
        name="work_email",
        tooltip="Work Email",
        x=150,
        y=h - 165,
        width=260,
        height=22,
        borderStyle="solid",
        fillColor=colors.HexColor("#F8FAFC"),
        textColor=colors.black,
        forceBorder=True,
    )

    c.drawString(50, h - 200, "Start Date:")
    form.textfield(
        name="start_date",
        tooltip="Start Date",
        x=150,
        y=h - 210,
        width=140,
        height=22,
        borderStyle="solid",
        fillColor=colors.HexColor("#F8FAFC"),
        textColor=colors.black,
        forceBorder=True,
    )

    c.drawString(50, h - 245, "Agree to Policy:")
    form.checkbox(
        name="agree_policy",
        tooltip="Agree to Policy",
        x=150,
        y=h - 250,
        size=16,
        checked=False,
        buttonStyle="check",
        borderColor=colors.black,
        fillColor=colors.white,
    )

    c.drawString(50, h - 290, "Department:")
    form.choice(
        name="department",
        tooltip="Department",
        value="Engineering",
        options=["Engineering", "Legal", "Finance", "Operations"],
        x=150,
        y=h - 300,
        width=180,
        height=22,
        borderStyle="solid",
        fillColor=colors.HexColor("#F8FAFC"),
    )

    c.showPage()
    c.save()
    return buf.getvalue()


def flat_non_interactive_form_pdf() -> bytes:
    """Non-interactive visual PDF form with lines, boxed fields, checkboxes, date, signature box, and photo box."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    w, h = letter

    c.setFont("Helvetica-Bold", 16)
    c.drawString(50, h - 55, "VISITOR ACCESS APPLICATION (FLAT FORM)")

    # Photo placeholder (top-right tall rectangle)
    c.setStrokeColor(colors.HexColor("#334155"))
    c.setLineWidth(1.2)
    c.rect(440, h - 195, 110, 125, stroke=1, fill=0)
    c.setFont("Helvetica", 9)
    c.drawCentredString(495, h - 135, "Attach Photo")

    # Underline fill-in lines
    c.setFont("Helvetica", 11)
    c.drawString(50, h - 110, "Applicant Name:")
    c.line(150, h - 113, 410, h - 113)

    c.drawString(50, h - 150, "Email Address:")
    c.line(150, h - 153, 410, h - 153)

    c.drawString(50, h - 190, "Date of Birth:")
    c.line(150, h - 193, 300, h - 193)

    # Boxed input field
    c.drawString(50, h - 245, "Company Name")
    c.rect(50, h - 280, 320, 26, stroke=1, fill=0)

    # Checkboxes (small squares)
    c.drawString(50, h - 320, "Access Level:")
    c.rect(50, h - 348, 12, 12, stroke=1, fill=0)
    c.drawString(68, h - 346, "Standard Visitor")
    c.rect(190, h - 348, 12, 12, stroke=1, fill=0)
    c.drawString(208, h - 346, "Escorted Lab Access")

    # Signature box
    c.drawString(50, h - 415, "Applicant Signature")
    c.rect(50, h - 470, 280, 48, stroke=1, fill=0)

    c.drawString(360, h - 415, "Date Signed")
    c.rect(360, h - 470, 160, 48, stroke=1, fill=0)

    c.showPage()
    c.save()
    return buf.getvalue()


def scanned_document_pdf() -> bytes:
    """Image-only scanned PDF with zero text layer on a subtle tinted paper background."""
    img_w, img_h = 1224, 1584  # 144 DPI letter size (612x792 * 2)
    img = Image.new("RGB", (img_w, img_h), color=(248, 244, 234))  # warm cream paper
    draw = ImageDraw.Draw(img)

    # Subtle horizontal paper rule to test background reconstruction preservation
    draw.line([(80, 230), (1140, 230)], fill=(180, 175, 165), width=3)

    font_paths = [
        "/System/Library/Fonts/Helvetica.ttc",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    font_title = None
    font_body = None
    for fp in font_paths:
        try:
            font_title = ImageFont.truetype(fp, 44)
            font_body = ImageFont.truetype(fp, 30)
            break
        except Exception:
            continue
    if font_title is None:
        font_title = ImageFont.load_default()
        font_body = ImageFont.load_default()

    draw.text((90, 150), "SCANNED CONTRACT NOTICE", fill=(20, 25, 35), font=font_title)
    draw.text((90, 280), "Account Holder: John Smith", fill=(25, 30, 40), font=font_body)
    draw.text((90, 350), "Balance Due: $1,250.00", fill=(25, 30, 40), font=font_body)
    draw.text((90, 420), "Effective Date: December 1, 2026", fill=(25, 30, 40), font=font_body)

    img_buf = io.BytesIO()
    img.save(img_buf, format="PNG")
    img_buf.seek(0)

    pdf_buf = io.BytesIO()
    c = canvas.Canvas(pdf_buf, pagesize=letter)
    c.drawImage(ImageReader(img_buf), 0, 0, width=letter[0], height=letter[1])
    c.showPage()
    c.save()
    return pdf_buf.getvalue()


def xfa_mock_pdf() -> bytes:
    """Valid PDF with an /AcroForm /XFA marker to verify honest XFA limitation reporting."""
    base = native_invoice_pdf()
    with pikepdf.open(io.BytesIO(base)) as pdf:
        xfa_stream = pdf.make_stream(b"<xdp:xdp xmlns:xdp='http://ns.adobe.com/xdp/'></xdp:xdp>")
        pdf.Root.AcroForm = pikepdf.Dictionary(
            Fields=pikepdf.Array(),
            XFA=xfa_stream,
        )
        out = io.BytesIO()
        pdf.save(out)
        return out.getvalue()


def encrypted_pdf(user_password: str = "secret123", owner_password: str = "owner456") -> bytes:
    """AES-256 encrypted PDF for encryption diagnostic tests."""
    base = native_invoice_pdf()
    with pikepdf.open(io.BytesIO(base)) as pdf:
        out = io.BytesIO()
        pdf.save(
            out,
            encryption=pikepdf.Encryption(
                user=user_password,
                owner=owner_password,
                R=6,
                allow=pikepdf.Permissions(modify_other=False, extract=False),
            ),
        )
        return out.getvalue()
