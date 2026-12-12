"""Image validation and deterministic visual comparison.

Visual difference is only a clue: a changed region says pixels differ, not that a control's
meaning changed.
"""

from __future__ import annotations

import io
from collections import deque
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from .schemas import Box, ChangedRegions

ALLOWED_FORMATS = {"PNG": "image/png", "JPEG": "image/jpeg"}
# Pillow's own decompression-bomb guard, tightened.
Image.MAX_IMAGE_PIXELS = 25_000_000


class ImageValidationError(ValueError):
    """Raised with a plain-language message that is safe to show to the user."""


@dataclass
class LoadedImage:
    image: Image.Image   # RGB, orientation fixed
    png_bytes: bytes     # re-encoded copy without metadata, used for display and export
    width: int
    height: int


def load_image(data: bytes, *, max_bytes: int, max_side: int, label: str) -> LoadedImage:
    if not data:
        raise ImageValidationError(f"The {label} screenshot is empty.")
    if len(data) > max_bytes:
        mb = max_bytes // (1024 * 1024)
        raise ImageValidationError(f"The {label} screenshot is larger than {mb} MB.")
    try:
        probe = Image.open(io.BytesIO(data))
        fmt = probe.format
        probe.verify()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise ImageValidationError(
            f"The {label} file is not a readable PNG or JPEG image."
        ) from None
    except Image.DecompressionBombError:
        raise ImageValidationError(f"The {label} image has too many pixels.") from None
    if fmt not in ALLOWED_FORMATS:
        raise ImageValidationError(
            f"The {label} file is a {fmt or 'unknown'} image. Please use PNG or JPEG."
        )
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
        img = ImageOps.exif_transpose(img)
        img = img.convert("RGB")
    except (OSError, ValueError, Image.DecompressionBombError):
        raise ImageValidationError(f"The {label} image could not be decoded.") from None
    w, h = img.size
    if w < 64 or h < 64:
        raise ImageValidationError(f"The {label} image is too small to read ({w}x{h}).")
    if max(w, h) > max_side:
        raise ImageValidationError(
            f"The {label} image is {w}x{h}; the longest side may be at most {max_side} pixels."
        )
    buf = io.BytesIO()
    img.save(buf, format="PNG")  # drops EXIF and other metadata
    return LoadedImage(image=img, png_bytes=buf.getvalue(), width=w, height=h)


WORK_W = 640
BLOCK = 8
THRESH = 28


def changed_regions(old: LoadedImage, new: LoadedImage) -> ChangedRegions:
    """Pixel-difference regions on a common working size.

    Screenshots are only compared pixel by pixel when their aspect ratios are close; we never
    warp one image onto the other, because a forced alignment of a redesigned page is misleading.
    """
    ar_old = old.width / old.height
    ar_new = new.width / new.height
    if abs(ar_old - ar_new) / max(ar_old, ar_new) > 0.05:
        return ChangedRegions(
            aligned=False, changed_fraction=1.0, old=[], new=[],
            note="The screenshots have different shapes, so a pixel comparison was skipped. "
                 "Text and layout evidence are still used.",
        )
    work_h = max(1, round(WORK_W / ar_new))
    a = np.asarray(old.image.convert("L").resize((WORK_W, work_h)), dtype=np.int16)
    b = np.asarray(new.image.convert("L").resize((WORK_W, work_h)), dtype=np.int16)
    diff = np.abs(a - b) > THRESH
    gh, gw = work_h // BLOCK, WORK_W // BLOCK
    grid = diff[: gh * BLOCK, : gw * BLOCK].reshape(gh, BLOCK, gw, BLOCK).mean(axis=(1, 3)) > 0.04
    fraction = float(grid.mean()) if grid.size else 0.0

    boxes: list[tuple[int, int, int, int]] = []
    seen = np.zeros_like(grid, dtype=bool)
    for gy in range(gh):
        for gx in range(gw):
            if not grid[gy, gx] or seen[gy, gx]:
                continue
            q = deque([(gy, gx)])
            seen[gy, gx] = True
            y0 = y1 = gy
            x0 = x1 = gx
            while q:
                cy, cx = q.popleft()
                y0, y1, x0, x1 = min(y0, cy), max(y1, cy), min(x0, cx), max(x1, cx)
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < gh and 0 <= nx < gw and grid[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            q.append((ny, nx))
            if (y1 - y0 + 1) * (x1 - x0 + 1) >= 2:
                boxes.append((x0, y0, x1, y1))

    def scale(img: LoadedImage) -> list[Box]:
        sx = img.width / WORK_W
        sy = img.height / work_h
        out = []
        for x0, y0, x1, y1 in boxes:
            out.append(Box(
                x=int(x0 * BLOCK * sx), y=int(y0 * BLOCK * sy),
                w=int((x1 - x0 + 1) * BLOCK * sx), h=int((y1 - y0 + 1) * BLOCK * sy),
            ))
        return out

    return ChangedRegions(
        aligned=True,
        changed_fraction=round(fraction, 3),
        old=scale(old),
        new=scale(new),
        note=f"About {round(fraction * 100)}% of the page changed visually. A changed region is "
             "a clue to look at, not proof that a control's meaning changed.",
    )


def looks_like_button(img: Image.Image, box: Box) -> bool:
    """True when the text sits on a filled shape that differs from the area around it."""
    w, h = img.size
    pad_in, pad_out = 6, 16
    arr = np.asarray(img.convert("L"), dtype=np.int16)

    def ring(pad: int, inner: int) -> np.ndarray:
        x0, y0 = max(0, box.x - pad), max(0, box.y - pad)
        x1, y1 = min(w, box.x + box.w + pad), min(h, box.y + box.h + pad)
        region = arr[y0:y1, x0:x1].copy().astype(float)
        ix0, iy0 = max(0, box.x - inner) - x0, max(0, box.y - inner) - y0
        ix1, iy1 = min(w, box.x + box.w + inner) - x0, min(h, box.y + box.h + inner) - y0
        region[iy0:iy1, ix0:ix1] = np.nan
        return region[~np.isnan(region)]

    near = ring(pad_in, 2)
    far = ring(pad_out, pad_in + 4)
    if near.size < 10 or far.size < 10:
        return False
    return abs(float(np.median(near)) - float(np.median(far))) > 25 and float(near.std()) < 30
