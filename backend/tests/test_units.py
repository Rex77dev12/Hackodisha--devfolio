import io

import pytest
from PIL import Image

from app.imaging import ImageValidationError, load_image
from app.instruction import split_clauses
from app.text import clean_label, synonym_similarity, text_similarity

LIMIT = {"max_bytes": 8 * 1024 * 1024, "max_side": 4096, "label": "old"}


def _png(w=200, h=120, fmt="PNG", mode="RGB"):
    buf = io.BytesIO()
    Image.new(mode, (w, h), "white").save(buf, fmt)
    return buf.getvalue()


def test_valid_png_and_jpeg():
    assert load_image(_png(), **LIMIT).width == 200
    assert load_image(_png(fmt="JPEG"), **LIMIT).height == 120


@pytest.mark.parametrize("data", [b"", b"not an image", b"GIF89a" + b"0" * 50])
def test_rejects_non_images(data):
    with pytest.raises(ImageValidationError):
        load_image(data, **LIMIT)


def test_rejects_gif_format():
    with pytest.raises(ImageValidationError):
        load_image(_png(fmt="GIF", mode="P"), **LIMIT)


def test_rejects_too_large_and_too_small():
    with pytest.raises(ImageValidationError):
        load_image(_png(), max_bytes=10, max_side=4096, label="old")
    with pytest.raises(ImageValidationError):
        load_image(_png(30, 30), **LIMIT)
    with pytest.raises(ImageValidationError):
        load_image(_png(5000, 100), **LIMIT)


def test_reencode_strips_metadata():
    buf = io.BytesIO()
    img = Image.new("RGB", (100, 100), "white")
    exif = img.getexif()
    exif[0x010F] = "SecretCameraMaker"
    img.save(buf, "JPEG", exif=exif)
    out = load_image(buf.getvalue(), **LIMIT)
    assert b"SecretCameraMaker" not in out.png_bytes


def test_clean_label_fixes_ocr_spacing():
    assert clean_label("Plans&payments") == "Plans & payments"
    assert clean_label("Accountsettings") == "Account settings"


def test_similarity():
    assert text_similarity("Export", "Export") == 1.0
    assert text_similarity("Share", "Share project") > 0.6
    assert synonym_similarity("Billing", "Plans & payments")[0] > 0.9
    assert synonym_similarity("Log out", "Sign out")[0] > 0.9
    assert synonym_similarity("Archive", "Delete")[0] == 0


def test_split_clauses():
    parts = split_clauses("Click the Settings gear in the top-right corner, then select Billing.")
    assert len(parts) == 2
    assert "Billing" in parts[1]
