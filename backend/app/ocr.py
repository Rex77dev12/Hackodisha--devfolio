"""OCR engines behind one interface. OCR output is imperfect evidence: it can merge words
("Plans&payments"), drop letters next to icons, and it cannot read icon-only controls."""

from __future__ import annotations

import threading
from dataclasses import dataclass

import numpy as np
from PIL import Image


@dataclass
class OcrLine:
    text: str
    x: int
    y: int
    w: int
    h: int
    confidence: float


class OcrUnavailable(RuntimeError):
    pass


class _RapidEngine:
    name = "RapidOCR (PP-OCR models, ONNX, runs on CPU)"

    def __init__(self) -> None:
        from rapidocr_onnxruntime import RapidOCR  # heavy import, done once

        self._engine = RapidOCR()
        self._lock = threading.Lock()

    def read(self, img: Image.Image) -> list[OcrLine]:
        arr = np.asarray(img.convert("RGB"))[:, :, ::-1]  # engine expects BGR
        with self._lock:
            result, _ = self._engine(arr)
        lines: list[OcrLine] = []
        for box, text, conf in result or []:
            xs = [p[0] for p in box]
            ys = [p[1] for p in box]
            x0, y0 = int(min(xs)), int(min(ys))
            lines.append(OcrLine(
                text=str(text).strip(), x=x0, y=y0,
                w=int(max(xs)) - x0, h=int(max(ys)) - y0, confidence=float(conf),
            ))
        return [ln for ln in lines if ln.text]


class _TesseractEngine:
    name = "Tesseract"

    def __init__(self) -> None:
        import pytesseract

        pytesseract.get_tesseract_version()  # raises if the program is not installed
        self._t = pytesseract

    def read(self, img: Image.Image) -> list[OcrLine]:
        data = self._t.image_to_data(img, output_type=self._t.Output.DICT)
        groups: dict[tuple[int, int, int], list[int]] = {}
        for i, word in enumerate(data["text"]):
            if word.strip() and float(data["conf"][i]) > 0:
                key = (data["block_num"][i], data["par_num"][i], data["line_num"][i])
                groups.setdefault(key, []).append(i)
        lines: list[OcrLine] = []
        for idx in groups.values():
            # split a tesseract line where the horizontal gap is large (separate controls)
            idx.sort(key=lambda i: data["left"][i])
            chunk: list[int] = [idx[0]]
            for i in idx[1:]:
                prev = chunk[-1]
                gap = data["left"][i] - (data["left"][prev] + data["width"][prev])
                if gap > 2.2 * data["height"][prev]:
                    lines.append(self._merge(data, chunk))
                    chunk = [i]
                else:
                    chunk.append(i)
            lines.append(self._merge(data, chunk))
        return lines

    @staticmethod
    def _merge(d: dict, idx: list[int]) -> OcrLine:
        x0 = min(d["left"][i] for i in idx)
        y0 = min(d["top"][i] for i in idx)
        x1 = max(d["left"][i] + d["width"][i] for i in idx)
        y1 = max(d["top"][i] + d["height"][i] for i in idx)
        conf = sum(float(d["conf"][i]) for i in idx) / len(idx) / 100.0
        return OcrLine(" ".join(d["text"][i] for i in idx), x0, y0, x1 - x0, y1 - y0, conf)


_engine = None
_engine_error: str | None = None
_lock = threading.Lock()


def get_engine(preference: str = "auto"):
    global _engine, _engine_error
    with _lock:
        if _engine is not None:
            return _engine
        errors = []
        order = {"auto": ["rapidocr", "tesseract"], "rapidocr": ["rapidocr"],
                 "tesseract": ["tesseract"]}.get(preference, ["rapidocr", "tesseract"])
        for name in order:
            try:
                _engine = _RapidEngine() if name == "rapidocr" else _TesseractEngine()
                return _engine
            except Exception as exc:  # noqa: BLE001 - report which engines failed
                errors.append(f"{name}: {type(exc).__name__}")
        _engine_error = "; ".join(errors)
        raise OcrUnavailable(
            "No OCR engine could start (" + _engine_error + "). Install the backend "
            "dependencies with `uv sync` in the backend folder."
        )


def engine_name(preference: str = "auto") -> str:
    try:
        return get_engine(preference).name
    except OcrUnavailable:
        return "unavailable"


def read_text(img: Image.Image, preference: str = "auto") -> list[OcrLine]:
    return get_engine(preference).read(img)
