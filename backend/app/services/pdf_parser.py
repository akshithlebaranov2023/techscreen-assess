"""PDF text extraction helper using pypdf."""

import io
from pypdf import PdfReader


def extract_text_from_pdf(file_bytes: bytes, max_chars: int = 25000) -> str:
    """Extract clean readable text from an uploaded PDF byte stream."""
    if not file_bytes:
        return ""

    reader = PdfReader(io.BytesIO(file_bytes))
    chunks: list[str] = []
    total_len = 0

    for page in reader.pages:
        page_text = (page.extract_text() or "").strip()
        if not page_text:
            continue
        chunks.append(page_text)
        total_len += len(page_text)
        if total_len >= max_chars:
            break

    combined = "\n\n".join(chunks)
    return combined[:max_chars].strip()
