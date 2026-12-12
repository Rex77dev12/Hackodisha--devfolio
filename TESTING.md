# Testing

Run everything from this folder:

```
make test   # 39 tests, about 30 seconds on a laptop CPU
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

## What has not been tested

- Real product screenshots.
- A live call to the Claude API (no key was available while building).
- The interface in a real browser, including keyboard and screen-reader use. [TEST_SHEET.md](TEST_SHEET.md) is the checklist for this.
- Load: one user at a time was the target.

## Baseline comparison

`scripts/run_eval.py` compares ORYN with a simple check: does the old label appear word for word
in the current screenshot? On the six pairs the simple check handles 1 of 7 controls (it gets
"Archive is gone" right and says Export is "unchanged" with High confidence when it moved);
ORYN handles 7 of 7 with no wrong High answers. Because the engine was tuned on these pairs, a
full score is expected; the useful part is that the simple check's failures are exactly the
cases ORYN was built for.
