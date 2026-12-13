# Third-party components

ORYN's own code is MIT licensed (see LICENSE).

One third-party file is copied into this repository: the **Archivo** font
(`frontend/fonts/archivo-latin.woff2`, Latin characters only), by The Archivo Project Authors,
under the SIL Open Font License 1.1. The licence text is in `frontend/fonts/OFL.txt`.

The frontend uses no JavaScript libraries. The backend depends on these packages, installed by uv
and not copied into this repository:

| Component | Used for | License |
|---|---|---|
| RapidOCR (rapidocr-onnxruntime) | OCR wrapper | Apache-2.0 |
| PaddleOCR PP-OCR models (shipped inside RapidOCR) | Text detection and recognition | Apache-2.0 |
| ONNX Runtime | Running the OCR models on CPU | MIT |
| OpenCV (opencv-python) | Image handling inside RapidOCR | Apache-2.0 |
| FastAPI, Starlette | Web API | MIT, BSD-3-Clause |
| Uvicorn | Web server | BSD-3-Clause |
| Pydantic | Data validation | MIT |
| python-multipart | File uploads | Apache-2.0 |
| Pillow | Image checks and drawing the test screenshots | MIT-CMU (HPND) |
| NumPy | Pixel comparison | BSD-3-Clause |
| Anthropic Python SDK (optional extra) | Claude vision second opinion | MIT |
| pytesseract and Tesseract (optional) | Fallback OCR | Apache-2.0 |
| pytest, httpx, ruff (development only) | Tests and linting | MIT, BSD-3-Clause, MIT |

The test screenshots are drawn at build time with the DejaVu Sans font found on the machine
(Bitstream Vera / DejaVu license, free to use); the font itself is not included. The rendered
PNGs in `fixtures/pairs/` contain text drawn with it.

Licenses are as published by each project at the time of writing; check each project before
redistributing.
