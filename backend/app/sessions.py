"""In-memory guide sessions. Screenshots never touch the disk and expire after a short time
(30 minutes by default, renewed on use) or when the user deletes them.

A step session holds one comparison. A guide is an ordered list of step sessions."""

from __future__ import annotations

import secrets
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import UTC, datetime

from .pipeline import Analysis

MAX_GUIDE_STEPS = 20


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, UTC).isoformat(timespec="seconds")


@dataclass
class GuideSession:
    id: str
    created: float
    expires: float
    analysis: Analysis
    guide_id: str | None = None
    history: list[dict] = field(default_factory=list)

    iso = staticmethod(iso)

    def log(self, event: str, detail: str = "") -> None:
        self.history.append({"at": iso(time.time()), "event": event, "detail": detail})


@dataclass
class Guide:
    id: str
    created: float
    expires: float
    title: str
    step_ids: list[str] = field(default_factory=list)


class SessionStore:
    def __init__(self, ttl_seconds: int, max_sessions: int) -> None:
        self.ttl = ttl_seconds
        self.max = max_sessions
        self._items: OrderedDict[str, GuideSession] = OrderedDict()
        self._guides: OrderedDict[str, Guide] = OrderedDict()
        self._lock = threading.Lock()

    def _purge(self) -> None:
        now = time.time()
        for sid in [s for s, v in self._items.items() if v.expires < now]:
            del self._items[sid]
        while len(self._items) > self.max:
            self._items.popitem(last=False)
        for gid in [g for g, v in self._guides.items() if v.expires < now]:
            del self._guides[gid]
        while len(self._guides) > self.max:
            self._guides.popitem(last=False)
        for g in self._guides.values():
            g.step_ids = [s for s in g.step_ids if s in self._items]

    def create(self, analysis: Analysis, guide_id: str | None = None) -> GuideSession:
        now = time.time()
        s = GuideSession(id=secrets.token_urlsafe(12), created=now, expires=now + self.ttl,
                         analysis=analysis, guide_id=guide_id)
        s.log("compared", f"{len(analysis.mappings)} control(s) mapped")
        with self._lock:
            self._items[s.id] = s
            if guide_id and guide_id in self._guides:
                g = self._guides[guide_id]
                g.step_ids.append(s.id)
                g.expires = now + self.ttl
            self._purge()
        return s

    def get(self, sid: str) -> GuideSession | None:
        with self._lock:
            self._purge()
            s = self._items.get(sid)
            if s:
                s.expires = time.time() + self.ttl
            return s

    def delete(self, sid: str) -> bool:
        with self._lock:
            for g in self._guides.values():
                if sid in g.step_ids:
                    g.step_ids.remove(sid)
            return self._items.pop(sid, None) is not None

    # ---- guides ---------------------------------------------------------------------------

    def create_guide(self, title: str) -> Guide:
        now = time.time()
        g = Guide(id=secrets.token_urlsafe(12), created=now, expires=now + self.ttl, title=title)
        with self._lock:
            self._guides[g.id] = g
            self._purge()
        return g

    def get_guide(self, gid: str) -> Guide | None:
        with self._lock:
            self._purge()
            g = self._guides.get(gid)
            if g:
                g.expires = time.time() + self.ttl
                for sid in g.step_ids:
                    self._items[sid].expires = g.expires
            return g

    def guide_steps(self, g: Guide) -> list[GuideSession]:
        with self._lock:
            return [self._items[s] for s in g.step_ids if s in self._items]

    def move_step(self, gid: str, sid: str, delta: int) -> bool:
        with self._lock:
            g = self._guides.get(gid)
            if not g or sid not in g.step_ids:
                return False
            i = g.step_ids.index(sid)
            j = max(0, min(len(g.step_ids) - 1, i + delta))
            g.step_ids.insert(j, g.step_ids.pop(i))
            return True

    def delete_guide(self, gid: str) -> bool:
        with self._lock:
            g = self._guides.pop(gid, None)
            if g is None:
                return False
            for sid in g.step_ids:
                self._items.pop(sid, None)
            return True
