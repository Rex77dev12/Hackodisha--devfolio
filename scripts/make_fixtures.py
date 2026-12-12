"""Draw ORYN's synthetic test screenshots.

Every screenshot here is of a fictional demo app ("Kettle Studio") that we drew ourselves for
this hackathon. No real product's interface is used. Run from the project folder:

    backend/.venv/bin/python scripts/make_fixtures.py

It writes fixtures/pairs/<case>/old.png, new.png and case.json (instruction + expected outcome).
The expected outcomes were written by hand before the engine was run on these images.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "fixtures" / "pairs"
W, H = 1280, 800

BG = (247, 248, 250)
BAR = (255, 255, 255)
LINE = (222, 226, 232)
TEXT = (28, 33, 43)
MUTED = (96, 104, 118)
ACCENT = (52, 92, 214)
CARD = (255, 255, 255)
SIDEBAR = (236, 239, 244)

FONT_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "C:/Windows/Fonts/segoeui.ttf",
    "C:/Windows/Fonts/arial.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
]
BOLD_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "C:/Windows/Fonts/segoeuib.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
]


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for p in BOLD_PATHS if bold else FONT_PATHS:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default(size)


class Canvas:
    def __init__(self) -> None:
        self.img = Image.new("RGB", (W, H), BG)
        self.d = ImageDraw.Draw(self.img)

    def text(self, xy, s, size=18, bold=False, fill=TEXT):
        self.d.text(xy, s, font=font(size, bold), fill=fill)

    def box(self, xy, fill=CARD, outline=LINE, radius=8, width=1):
        self.d.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)

    def button(self, x, y, label, primary=False, size=18):
        f = font(size, bold=primary)
        tw = self.d.textlength(label, font=f)
        w, h = int(tw) + 36, size + 22
        fill = ACCENT if primary else CARD
        self.box((x, y, x + w, y + h), fill=fill, outline=ACCENT if primary else LINE, radius=6)
        self.d.text((x + 18, y + 10), label, font=f, fill=(255, 255, 255) if primary else TEXT)
        return x + w

    def topbar(self, logo="Kettle Studio", nav=("Dashboard", "Projects", "Reports")):
        self.d.rectangle((0, 0, W, 64), fill=BAR)
        self.d.line((0, 64, W, 64), fill=LINE, width=1)
        self.d.ellipse((24, 18, 52, 46), fill=ACCENT)
        self.text((62, 20), logo, size=20, bold=True)
        x = 260
        for item in nav:
            self.text((x, 22), item, size=18, fill=MUTED)
            x += int(self.d.textlength(item, font=font(18))) + 44

    def gear(self, cx, cy, r=11):
        teeth = 8
        pts = []
        for i in range(teeth * 2):
            ang = math.pi * i / teeth
            rr = r + 4 if i % 2 == 0 else r
            pts.append((cx + rr * math.cos(ang), cy + rr * math.sin(ang)))
        self.d.polygon(pts, fill=MUTED)
        self.d.ellipse((cx - 5, cy - 5, cx + 5, cy + 5), fill=BAR)

    def avatar(self, cx, cy, initials="PN", r=20):
        self.d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(214, 226, 255), outline=ACCENT)
        f = font(17, bold=True)
        tw = self.d.textlength(initials, font=f)
        self.d.text((cx - tw / 2, cy - 11), initials, font=f, fill=ACCENT)

    def menu(self, x, y, items, width=240, header=None):
        rows = len(items) + (1 if header else 0)
        h = rows * 44 + 16
        self.box((x + 3, y + 4, x + width + 3, y + h + 4), fill=(225, 228, 234), outline=None)
        self.box((x, y, x + width, y + h), fill=CARD, outline=LINE)
        yy = y + 12
        if header:
            self.text((x + 20, yy + 4), header, size=16, fill=MUTED)
            yy += 44
            self.d.line((x + 12, yy - 6, x + width - 12, yy - 6), fill=LINE)
        for it in items:
            self.text((x + 20, yy + 6), it, size=18)
            yy += 44

    def card(self, x, y, w, h, title, lines=()):
        self.box((x, y, x + w, y + h))
        self.text((x + 20, y + 18), title, size=20, bold=True)
        yy = y + 58
        for ln in lines:
            self.text((x + 20, yy), ln, size=16, fill=MUTED)
            yy += 30

    def save(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.img.save(path, optimize=True)


def dashboard_body(c: Canvas, x0=40, y0=100):
    c.text((x0, y0), "Good morning, Priya", size=28, bold=True)
    c.text((x0, y0 + 44), "Here is what changed in your projects this week.", size=17, fill=MUTED)
    c.card(x0, y0 + 100, 360, 200, "Active projects", ["Riverside clinic app", "Monsoon field survey"])
    c.card(x0 + 390, y0 + 100, 360, 200, "This month", ["14 tasks completed", "3 reviews waiting"])


def case_demo():
    old = Canvas()
    old.topbar()
    dashboard_body(old)
    old.gear(1110, 32)
    old.text((1140, 21), "Settings", size=18)
    old.menu(1010, 72, ["Profile", "Notifications", "Billing", "Security"], width=240)

    new = Canvas()
    new.topbar(nav=("Home", "Projects", "Reports", "Help"))
    dashboard_body(new)
    new.avatar(1226, 32)
    new.menu(
        990, 72, ["Your profile", "Account settings", "Plans & payments", "Sign out"],
        width=260, header="Priya Nair",
    )
    return old, new, {
        "name": "demo_settings_billing",
        "title": "Demo: Settings moved into the profile menu, Billing renamed",
        "kind": "demo",
        "instruction": "Click the Settings gear in the top-right corner, then select Billing.",
        "expected": [
            {"old": "Settings", "new": "PN", "types": ["replaced", "renamed", "moved"],
             "confidence_not": ["High"]},
            {"old": "Billing", "new": "Plans & payments", "types": ["renamed", "moved"],
             "confidence_not": ["High", "No match"]},
        ],
        "revised_must_include": ["Plans & payments", "profile menu"],
        "notes": "Old: gear + Settings menu. New: avatar opens a profile menu; Billing is now "
                 "Plans & payments.",
    }


def case_moved():
    old = Canvas()
    old.topbar()
    old.d.rectangle((0, 64, W, 120), fill=BAR)
    old.d.line((0, 120, W, 120), fill=LINE)
    old.text((40, 80), "Monsoon field survey", size=20, bold=True)
    old.button(960, 74, "Share")
    old.button(1080, 74, "Export", primary=True)
    old.card(40, 150, 700, 300, "Responses", ["212 responses collected", "Last sync 10 minutes ago"])

    new = Canvas()
    new.topbar()
    new.d.rectangle((0, 64, 230, H), fill=SIDEBAR)
    new.text((24, 92), "Survey", size=16, fill=MUTED)
    new.text((24, 132), "Overview", size=18)
    new.text((24, 172), "Responses", size=18)
    new.button(20, 640, "Export", primary=True)
    new.text((270, 90), "Monsoon field survey", size=20, bold=True)
    new.button(1120, 84, "Share")
    new.card(270, 150, 700, 300, "Responses", ["212 responses collected", "Last sync 10 minutes ago"])
    return old, new, {
        "name": "moved_control",
        "title": "Moved: Export left the toolbar for the sidebar",
        "kind": "test",
        "instruction": "Click Export in the top toolbar.",
        "expected": [{"old": "Export", "new": "Export", "types": ["moved"],
                      "confidence": ["High"]}],
        "revised_must_include": ["Export"],
        "notes": "Same label, different position.",
    }


def sidebar_app(c: Canvas, bottom_label: str, items=("Inbox", "Assigned to me", "Archive")):
    c.topbar()
    c.d.rectangle((0, 64, 240, H), fill=SIDEBAR)
    y = 100
    for it in items:
        c.text((24, y), it, size=18)
        y += 44
    c.text((24, 736), bottom_label, size=18)
    c.card(280, 100, 760, 260, "Assigned to me", ["Fix login copy", "Review survey export"])


def case_renamed():
    old, new = Canvas(), Canvas()
    sidebar_app(old, "Log out")
    sidebar_app(new, "Sign out")
    return old, new, {
        "name": "renamed_control",
        "title": "Renamed: Log out became Sign out",
        "kind": "test",
        "instruction": "Click Log out at the bottom of the sidebar.",
        "expected": [{"old": "Log out", "new": "Sign out", "types": ["renamed"],
                      "confidence_not": ["No match"]}],
        "revised_must_include": ["Sign out"],
        "notes": "Same function and place, different label.",
    }


def case_removed():
    old = Canvas()
    old.topbar()
    old.text((40, 96), "Projects", size=28, bold=True)
    old.button(860, 96, "New project", primary=True)
    old.button(1030, 96, "Archive")
    old.card(40, 170, 760, 200, "Riverside clinic app", ["Updated 2 days ago"])

    new = Canvas()
    new.topbar()
    new.text((40, 96), "Projects", size=28, bold=True)
    new.button(1030, 96, "New project", primary=True)
    new.card(40, 170, 760, 200, "Riverside clinic app", ["Updated 2 days ago"])
    return old, new, {
        "name": "removed_control",
        "title": "Removed: Archive has no equivalent",
        "kind": "test",
        "instruction": "Click Archive to hide old projects.",
        "expected": [{"old": "Archive", "new": None, "types": ["missing"],
                      "confidence": ["No match"]}],
        "revised_must_include": [],
        "notes": "No defensible replacement is visible. ORYN must not invent one.",
    }


def case_ambiguous():
    old = Canvas()
    old.topbar()
    old.text((40, 96), "Riverside clinic app", size=26, bold=True)
    old.button(1100, 96, "Share")
    old.card(40, 170, 760, 240, "Files", ["intake-form.pdf", "clinic-hours.png"])

    new = Canvas()
    new.topbar()
    new.text((40, 96), "Riverside clinic app", size=26, bold=True)
    new.button(980, 96, "Share project")
    new.card(40, 170, 760, 240, "Files", ["intake-form.pdf", "clinic-hours.png"])
    new.button(600, 220, "Share file")
    return old, new, {
        "name": "ambiguous_match",
        "title": "Ambiguous: two Share buttons now",
        "kind": "test",
        "instruction": "Click Share.",
        "expected": [{"old": "Share", "new": None, "types": ["uncertain"],
                      "confidence": ["Low"], "min_candidates": 2}],
        "revised_must_include": [],
        "notes": "Several plausible candidates. ORYN must ask, not pick.",
    }


def case_redesign():
    old = Canvas()
    old.topbar(nav=("Dashboard", "Projects", "Reports", "Team"))
    dashboard_body(old)
    old.card(40, 440, 750, 220, "Recent activity", ["Survey export finished", "2 new comments"])

    new = Canvas()
    new.d.rectangle((0, 0, 250, H), fill=(30, 36, 48))
    new.d.ellipse((24, 26, 52, 54), fill=ACCENT)
    new.text((62, 28), "Kettle", size=20, bold=True, fill=(255, 255, 255))
    y = 120
    for it in ("Home", "Workspaces", "Analytics", "People"):
        new.text((28, y), it, size=18, fill=(220, 225, 235))
        y += 48
    new.text((300, 40), "Welcome back", size=30, bold=True)
    new.card(300, 120, 280, 300, "Workspaces", ["Riverside clinic app", "Monsoon survey"])
    new.card(610, 120, 280, 300, "Activity", ["Survey export finished"])
    new.card(920, 120, 320, 140, "Tasks", ["14 completed"])
    return old, new, {
        "name": "major_redesign",
        "title": "Major redesign: top navigation replaced by a dark sidebar",
        "kind": "test",
        "instruction": "Open Reports from the top navigation.",
        "expected": [{"old": "Reports", "new": "Analytics", "types": ["renamed", "replaced"],
                      "confidence_not": ["High"]}],
        "revised_must_include": ["Analytics"],
        "expect_redesign_notice": True,
        "notes": "Layout changed substantially; positions are not trustworthy evidence.",
    }


def main() -> None:
    for maker in (case_demo, case_moved, case_renamed, case_removed, case_ambiguous, case_redesign):
        old, new, meta = maker()
        d = OUT / meta["name"]
        old.save(d / "old.png")
        new.save(d / "new.png")
        (d / "case.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
        print("wrote", d.relative_to(ROOT))


if __name__ == "__main__":
    main()
