"""Settings read from environment variables. Nothing secret is ever sent to the browser."""

from __future__ import annotations

import os
from dataclasses import dataclass


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    max_upload_bytes: int = _int("ORYN_MAX_UPLOAD_MB", 8) * 1024 * 1024
    max_image_side: int = _int("ORYN_MAX_IMAGE_SIDE", 4096)
    session_ttl_seconds: int = _int("ORYN_SESSION_TTL_MINUTES", 30) * 60
    max_sessions: int = _int("ORYN_MAX_SESSIONS", 100)
    max_instruction_chars: int = 600
    # Claude vision is optional. It is used only when a key is configured on the server
    # AND the user ticks "use Claude vision" for a comparison.
    anthropic_api_key_set: bool = bool(os.environ.get("ANTHROPIC_API_KEY"))
    vision_model: str = os.environ.get("ORYN_VISION_MODEL", "claude-sonnet-5-5")
    vision_timeout_seconds: float = float(os.environ.get("ORYN_VISION_TIMEOUT", "60"))
    ocr_engine: str = os.environ.get("ORYN_OCR_ENGINE", "auto")  # auto | rapidocr | tesseract


def get_settings() -> Settings:
    return Settings()
