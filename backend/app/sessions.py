"""In-memory guide sessions. Screenshots never touch the disk and expire after a short time
(30 minutes by default) or when the user deletes the session."""

from __future__ import annotations

import secrets
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import UTC, datetime

from .pipeline import Analysis


@dataclass
class GuideSession:
    id: str
    created: float
    expires: float
    analysis: Analysis
    status: str = "analysed"
    history: list[dict] = field(default_factory=list)

    @staticmethod
    def iso(ts: float) -> str:
        return datetime.fromtimestamp(ts, UTC).isoformat(timespec="seconds")

    def log(self, event: str, detail: str = "") -> None:
        self.history.append({"at": self.iso(time.time()), "event": event, "detail": detail})


class SessionStore:
    def __init__(self, ttl_seconds: int, max_sessions: int) -> None:
        self.ttl = ttl_seconds
        self.max = max_sessions
        self._items: OrderedDict[str, GuideSession] = OrderedDict()
        self._lock = threading.Lock()

    def _purge(self) -> None:
        now = time.time()
        for sid in [s for s, v in self._items.items() if v.expires < now]:
            del self._items[sid]
        while len(self._items) > self.max:
            self._items.popitem(last=False)

    def create(self, analysis: Analysis) -> GuideSession:
        now = time.time()
        s = GuideSession(id=secrets.token_urlsafe(12), created=now, expires=now + self.ttl,
                         analysis=analysis)
        s.log("compared", f"{len(analysis.mappings)} control(s) mapped")
        with self._lock:
            self._items[s.id] = s
            self._purge()
        return s

    def get(self, sid: str) -> GuideSession | None:
        with self._lock:
            self._purge()
            return self._items.get(sid)

    def delete(self, sid: str) -> bool:
        with self._lock:
            return self._items.pop(sid, None) is not None
