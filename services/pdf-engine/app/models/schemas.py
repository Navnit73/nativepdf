from __future__ import annotations

from typing import Annotated, Literal, Optional
from pydantic import BaseModel, Field

# Reject values like "red" at the boundary instead of crashing in reportlab with a 500.
HexColor = Annotated[str, Field(pattern=r"^#[0-9A-Fa-f]{6}$")]


class BBox(BaseModel):
    """Normalized top-left origin PDF-point bounding box (matches web canvas)."""
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def width(self) -> float:
        return max(0.0, self.x1 - self.x0)

    @property
    def height(self) -> float:
        return max(0.0, self.y1 - self.y0)


class FidelityWarning(BaseModel):
    code: str
    message: str
    page: Optional[int] = None
    severity: Literal["info", "warning", "error"] = "warning"


class DocumentDiagnostics(BaseModel):
    valid: bool
    pdf_version: str = "1.7"
    page_count: int = 0
    size_bytes: int = 0
    sha256: str = ""
    is_encrypted: bool = False
    needs_password: bool = False
    can_modify: bool = True
    has_xfa: bool = False
    has_acroform: bool = False
    has_digital_signatures: bool = False
    repaired: bool = False
    scanned_pages: list[int] = Field(default_factory=list)
    warnings: list[FidelityWarning] = Field(default_factory=list)


class TextSpan(BaseModel):
    id: str
    text: str
    bbox: BBox
    font_name: str
    font_size: float
    color_hex: str = "#000000"
    is_bold: bool = False
    is_italic: bool = False
    is_subset_font: bool = False


class ImageElement(BaseModel):
    id: str
    name: str
    bbox: BBox
    width_px: int
    height_px: int


class PageStructure(BaseModel):
    page: int
    width: float
    height: float
    rotation: int = 0
    is_scanned: bool = False
    text_spans: list[TextSpan] = Field(default_factory=list)
    images: list[ImageElement] = Field(default_factory=list)


class ExtractStructureResponse(BaseModel):
    page_count: int
    pages: list[PageStructure]
    diagnostics: DocumentDiagnostics


# --- Engine 1: Native Content Editor ---

class NativeTextReplaceOp(BaseModel):
    type: Literal["replace_text"] = "replace_text"
    page: int = Field(..., ge=1)
    bbox: BBox
    original_text: str = ""
    new_text: str
    font_name: Optional[str] = None
    font_size: Optional[float] = None
    color_hex: Optional[HexColor] = None
    preserve_style: bool = True


class NativeParagraphReplaceOp(BaseModel):
    type: Literal["replace_paragraph"] = "replace_paragraph"
    page: int = Field(..., ge=1)
    bbox: BBox
    new_text: str
    font_name: Optional[str] = None
    font_size: Optional[float] = None
    color_hex: Optional[HexColor] = None
    line_height: float = 1.25
    align: Literal["left", "center", "right"] = "left"


class TrueRedactOp(BaseModel):
    type: Literal["redact"] = "redact"
    page: int = Field(..., ge=1)
    bbox: BBox
    fill_color_hex: HexColor = "#000000"
    label: str = ""


class NativeImageReplaceOp(BaseModel):
    type: Literal["replace_image"] = "replace_image"
    page: int = Field(..., ge=1)
    bbox: BBox
    image_base64: str
    mime_type: Literal["image/png", "image/jpeg"] = "image/png"


NativeOperation = (
    NativeTextReplaceOp
    | NativeParagraphReplaceOp
    | TrueRedactOp
    | NativeImageReplaceOp
)


class NativeEditRequest(BaseModel):
    operations: list[NativeOperation] = Field(..., min_length=1)


class PdfMutationResponse(BaseModel):
    pdf_base64: str
    sha256: str
    size_bytes: int
    page_count: int
    applied_operations: int
    fidelity_warnings: list[FidelityWarning] = Field(default_factory=list)


# --- Engine 2: Universal Form Detector & Filler ---

FormFieldType = Literal[
    "text", "textarea", "checkbox", "radio", "dropdown", "date", "email", "phone", "signature", "photo"
]


class DetectedFormField(BaseModel):
    field_id: str
    name: str
    label: str
    source: Literal["acroform", "visual"]
    field_type: FormFieldType
    page: int = Field(..., ge=1)
    bbox: BBox
    value: Optional[str | bool] = None
    options: list[str] = Field(default_factory=list)
    required: bool = False
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)


class FormDetectResponse(BaseModel):
    has_xfa: bool = False
    xfa_warning: Optional[str] = None
    fields: list[DetectedFormField] = Field(default_factory=list)
    fidelity_warnings: list[FidelityWarning] = Field(default_factory=list)


class FormFillEntry(BaseModel):
    field_id: str
    name: Optional[str] = None
    source: Literal["acroform", "visual"]
    field_type: FormFieldType
    page: int = Field(..., ge=1)
    bbox: BBox
    value: str | bool
    font_size: Optional[float] = None
    color_hex: HexColor = "#111827"


class FormFillRequest(BaseModel):
    fields: list[FormFillEntry] = Field(..., min_length=1)
    flatten: bool = False


# --- Engine 3: Scanned PDF OCR & Reconstructor ---

class OcrTextBlock(BaseModel):
    id: str
    page: int
    text: str
    bbox: BBox
    confidence: float
    estimated_font_size: float
    estimated_color_hex: str = "#111827"
    estimated_bg_hex: str = "#FFFFFF"


class OcrAnalyzeResponse(BaseModel):
    pages_analyzed: list[int]
    blocks: list[OcrTextBlock]
    fidelity_warnings: list[FidelityWarning] = Field(default_factory=list)


class OcrReplacement(BaseModel):
    page: int = Field(..., ge=1)
    bbox: BBox
    new_text: str
    font_size: Optional[float] = None
    color_hex: Optional[HexColor] = None
    background_mode: Literal["inpaint", "solid"] = "inpaint"
    # Scans carry no font info: the user picks the closest standard face.
    font_family: Literal["sans", "serif", "mono"] = "sans"
    bold: bool = False


class OcrEditRequest(BaseModel):
    replacements: list[OcrReplacement] = Field(default_factory=list)
    embed_searchable_layer: bool = True
    dpi: int = Field(default=200, ge=100, le=300)


# --- Signatures & Annotations ---

class AnnotationOp(BaseModel):
    type: Literal["highlight", "underline", "rectangle", "freehand_ink", "sticky_note", "text_callout", "signature"]
    page: int = Field(..., ge=1)
    bbox: BBox
    color_hex: HexColor = "#FACC15"
    opacity: float = Field(default=0.35, ge=0.05, le=1.0)
    text: Optional[str] = None
    points: list[Annotated[list[float], Field(min_length=2, max_length=2)]] = Field(default_factory=list)
    image_base64: Optional[str] = None
    font_size: float = 12.0


class AnnotateRequest(BaseModel):
    annotations: list[AnnotationOp] = Field(..., min_length=1)


# --- Page Operations & Export ---

class PageOperationRequest(BaseModel):
    action: Literal["reorder", "rotate", "delete", "extract", "split", "merge"]
    order: list[int] = Field(default_factory=list)
    pages: list[int] = Field(default_factory=list)
    degrees: Literal[90, 180, 270] = 90
    ranges: list[str] = Field(default_factory=list)


class SplitPdfPart(BaseModel):
    label: str
    page_count: int
    pdf_base64: str
    sha256: str


class SplitResponse(BaseModel):
    parts: list[SplitPdfPart]


class ExportOptionsRequest(BaseModel):
    flatten_forms: bool = False
    linearize: bool = False
    strip_metadata: bool = False
    compress_streams: bool = True
    encrypt_user_password: Optional[str] = None
    encrypt_owner_password: Optional[str] = None


class ExportResponse(BaseModel):
    pdf_base64: str
    sha256: str
    size_bytes: int
    page_count: int
    validation: DocumentDiagnostics
