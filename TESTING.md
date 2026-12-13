# Testing

Run everything from this folder:

```
make test   # 39 tests, about 30 seconds on a laptop CPU
make test-ui # 13 tests for the page helpers, under a second, needs Node 22+
make lint
make eval   # writes docs/eval_results.md
```

## What the tests cover

| File | What it checks |
|---|---|
| `tests/test_units.py` | PNG and JPEG accepted; empty, non-image, GIF, too big, too small and too wide files rejected; JPEG metadata removed on re-encode; OCR spacing fixes; text and synonym similarity; splitting a step into parts |
| `tests/test_pairs.py` | Each of the six pairs gives the expected control, change type and confidence; the demo rewrite says "profile menu" and "Plans & payments"; the missing case uses the exact message; the ambiguous case asks instead of guessing; redesign is flagged; High only for same-label matches; every chosen control exists in the current OCR |
| `tests/test_api.py` | Full HTTP flow: upload, export blocked until approval, accept, export HTML and JSON, delete; edit and reject; accept blocked when a control is missing; reviewer picks a candidate; plain error messages for bad uploads; unknown example paths are 404 |
| `tests/test_vision.py` | Claude vision with a fake client: network error, refusal and bad JSON fall back to the deterministic result; invented ids and invented wording are ignored; a model answer cannot raise a renamed match to High; an agreeing answer is merged and marked as coming from Claude |
| `tests/test_guides.py` | Splitting "open X and choose Y" into two parts; the example guide: export blocked until a step is approved, unapproved steps keep their original wording, shared screenshots shown once; a hand-built guide with screenshot reuse, move, remove and delete; a clear error when a screenshot is missing; change history recorded and exported |
| `tests/test_robustness.py` | All pairs still pass when the current screenshot is resized to 75% or 150% and saved as JPEG |

| `frontend_tests/core.test.mjs` | Result headings never sound surer than the confidence label and never name a control the server did not choose; an ambiguous result counts only the controls the question names; boxes stay inside the picture; only same-origin image paths; file checks |

## Checked in a browser

On 13 December 2026 we drove the page with scripts in headless Chrome on a Windows 11 laptop (AMD
Radeon 740M integrated graphics, 144 Hz screen). The scripts are not in the repository because they
need Puppeteer; [TEST_SHEET.md](TEST_SHEET.md) covers the same ground by hand.

| Area | Result |
|---|---|
| Uploads: pickers, drop, paste, wrong type, too big, empty, unreadable, server refusal | Pass |
| All six examples against the expected type, confidence and wording | Pass |
| Accept, edit, reject, review again, pick another match, none of these, start over | Pass |
| HTML and JSON downloads for a step and for a guide, print layout | Pass |
| Guides: example guide, own guide, reuse screenshots, move. Remove and delete were checked in the page with a stand-in server answer; the real calls are covered by `test_guides.py` | Pass |
| Expired comparison, expired guide, server unreachable | Pass |
| Keyboard only: skip link, focus after each screen change, arrow keys on the 3D view, slider | Pass |
| Reduced motion and the Motion switch, including that it is remembered | Pass |
| No WebGL, software-only graphics, graphics driver reset during use | Pass, flat view takes over |
| 320 (same as 400% zoom), 360, 390, 768, 1024, 1280, 1440 and 1920 px wide: no sideways scrolling | Pass |
| Cursor: one layer after many screen changes, never takes clicks, normal cursor over text fields, off for touch | Pass |
| Edge: demo example only | Pass |
| Console | No errors except the failed requests the tests caused on purpose |

Speed, same laptop:

| | 1440×900 | 1920×1080 | 1440×900 at 2× |
|---|---|---|---|
| Frames per second while the comparison plays | 138 | 138 | 116 |
| Frames per second while turning the model | 144 | 144 | 107 |

The landing page downloads about 420 KB in 19 files, with no layout shift. After 13 comparisons in a row memory was level at about 2 MB. At rest nothing is
drawn. In a fresh browser profile there is one pause of about a quarter of a second as the result
page is first painted, while the browser prepares its own drawing code; it was gone the second time.

## What has not been tested

- Real product screenshots.
- A live call to the Claude API (no key was available while building).
- Firefox and Safari.
- A real phone or tablet (only Chrome's phone-size mode with touch).
- A screen reader. Names, labels and focus order were checked by script, not by listening.
- Load: one user at a time was the target.

## Baseline comparison

`scripts/run_eval.py` compares ORYN with a simple check: does the old label appear word for word
in the current screenshot? On the six pairs the simple check handles 1 of 7 controls (it gets
"Archive is gone" right and says Export is "unchanged" with High confidence when it moved);
ORYN handles 7 of 7 with no wrong High answers. Because the engine was tuned on these pairs, a
full score is expected; the useful part is that the simple check's failures are exactly the
cases ORYN was built for.
