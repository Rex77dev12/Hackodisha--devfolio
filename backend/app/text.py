"""Text helpers: normalising OCR text, similarity, and a small built-in list of interface
synonyms ("Billing" and "Plans & payments" both mean the billing area).

The synonym list is hand-written and deliberately small. A synonym match is reported as
"known interface synonym", never as proof that two controls do the same thing.
"""

from __future__ import annotations

import re
from difflib import SequenceMatcher
from functools import lru_cache

# concept -> phrases that commonly label it in software interfaces
CONCEPTS: dict[str, tuple[str, ...]] = {
    "billing": ("billing", "payments", "payment", "plans", "plan", "subscription",
                "subscriptions", "invoices", "invoice", "pricing", "billing and plans",
                "plans and payments", "payment methods", "upgrade"),
    "settings": ("settings", "preferences", "options", "configuration", "configure",
                 "account settings", "gear", "setup"),
    "profile": ("profile", "your profile", "my profile", "my account", "account", "avatar",
                "me", "personal info"),
    "signout": ("sign out", "log out", "logout", "signout", "sign off", "log off",
                "exit"),
    "signin": ("sign in", "log in", "login", "signin"),
    "notifications": ("notifications", "notification", "alerts", "notification settings"),
    "security": ("security", "privacy", "password", "login and security", "two factor",
                 "2fa", "privacy and security"),
    "team": ("team", "members", "people", "users", "workspace members", "collaborators",
             "staff"),
    "help": ("help", "support", "help center", "docs", "documentation", "faq"),
    "export": ("export", "download", "export data", "save as"),
    "import": ("import", "upload", "import data"),
    "share": ("share", "invite", "send", "share link"),
    "delete": ("delete", "remove", "trash", "bin", "discard"),
    "archive": ("archive", "archived", "hide", "store"),
    "create": ("new", "create", "add", "new project", "plus"),
    "save": ("save", "apply", "done", "update", "confirm"),
    "home": ("home", "dashboard", "overview", "start"),
    "reports": ("reports", "report", "analytics", "insights", "statistics", "stats",
                "metrics"),
    "projects": ("projects", "project", "workspaces", "workspace", "boards", "spaces"),
    "search": ("search", "find", "look up"),
    "integrations": ("integrations", "apps", "connected apps", "extensions", "plugins",
                     "add ons"),
    "edit": ("edit", "modify", "change", "rename"),
}

# words used to split OCR text that lost its spaces ("Accountsettings")
_VOCAB = {
    w for phrases in CONCEPTS.values() for p in phrases for w in p.split()
} | {
    "your", "my", "account", "settings", "plans", "payments", "sign", "log", "out", "in",
    "share", "file", "files", "project", "projects", "new", "open", "view", "all", "the",
    "and", "of", "to", "for", "with", "more", "menu", "user", "users", "data", "page", "pages",
    "general", "billing", "method", "methods", "history", "details", "manage", "privacy",
    "team", "teams", "member", "members", "app", "apps", "link", "links", "copy", "print",
    "tasks", "task", "completed", "reviews", "waiting", "active", "month", "this", "week",
    "recent", "activity", "assigned", "me", "inbox", "survey", "field", "responses", "last",
    "sync", "minutes", "ago", "clinic", "riverside", "welcome", "back", "good", "morning",
    "changed", "here", "is", "what", "updated", "days", "hours", "workspace", "workspaces",
    "people", "analytics", "notifications", "security", "profile", "help", "home", "export",
}

_WS = re.compile(r"\s+")
_NON_ALNUM = re.compile(r"[^a-z0-9]+")


def squash(s: str) -> str:
    """Lower-case, '&' -> 'and', and drop everything that is not a letter or digit."""
    s = s.lower().replace("&", "and")
    return _NON_ALNUM.sub("", s)


def words(s: str) -> list[str]:
    s = s.lower().replace("&", " and ")
    return [w for w in _NON_ALNUM.split(s) if w]


# "signout" -> "sign out" when the spaced form is a known phrase
_GLUED = {p.replace(" ", ""): p for phrases in CONCEPTS.values() for p in phrases if " " in p}


def _segment(token: str) -> list[str] | None:
    """Split a glued lower-case token into vocabulary words, or None."""
    n = len(token)
    best: list[list[str] | None] = [None] * (n + 1)
    best[0] = []
    for i in range(1, n + 1):
        for j in range(max(0, i - 14), i):
            part = token[j:i]
            if best[j] is not None and part in _VOCAB and (len(part) > 1 or part in {"a"}):
                cand = best[j] + [part]
                if best[i] is None or len(cand) < len(best[i]):
                    best[i] = cand
    return best[n]


def clean_label(raw: str) -> str:
    """Readable version of an OCR string. Only spacing changes; letters are never invented."""
    s = _WS.sub(" ", raw).strip()
    s = re.sub(r"\s*&\s*", " & ", s)
    out = []
    for tok in s.split(" "):
        core = re.sub(r"[^A-Za-z]", "", tok)
        if core == tok and core.lower() in _GLUED:
            joined = _GLUED[core.lower()]
            out.append(joined[0].upper() + joined[1:] if tok[0].isupper() else joined)
            continue
        if len(core) >= 6 and core == tok and core.lower() not in _VOCAB:
            parts = _segment(core.lower())
            if parts and len(parts) > 1:
                joined = " ".join(parts)
                if tok[0].isupper():
                    joined = joined[0].upper() + joined[1:]
                out.append(joined)
                continue
        out.append(tok)
    return " ".join(out)


def text_similarity(a: str, b: str) -> float:
    """1.0 for the same label (ignoring case, spaces and punctuation), partial credit when one
    label contains the other, otherwise a character-level ratio."""
    sa, sb = squash(a), squash(b)
    if not sa or not sb:
        return 0.0
    if sa == sb:
        return 1.0
    short, long_ = (sa, sb) if len(sa) <= len(sb) else (sb, sa)
    if len(short) >= 3 and short in long_:
        return round(0.6 + 0.3 * len(short) / len(long_), 3)
    return round(SequenceMatcher(None, sa, sb).ratio(), 3)


@lru_cache(maxsize=4096)
def concepts(label: str) -> frozenset[str]:
    ws = words(label)
    joined = " ".join(ws)
    found = set()
    for concept, phrases in CONCEPTS.items():
        for p in phrases:
            if " " in p:
                if re.search(rf"\b{re.escape(p)}\b", joined):
                    found.add(concept)
            elif p in ws:
                found.add(concept)
    return frozenset(found)


def synonym_similarity(a: str, b: str) -> tuple[float, list[str]]:
    ca, cb = concepts(a), concepts(b)
    if not ca or not cb:
        return 0.0, []
    shared = ca & cb
    if not shared:
        return 0.0, []
    return round(len(shared) / len(ca | cb), 3), sorted(shared)


def is_initials(label: str) -> bool:
    t = label.strip()
    return 1 <= len(t) <= 3 and t.isalpha() and t.isupper()
