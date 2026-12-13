# Architecture

```
Hackodisha--devfolio/
  backend/app/
    main.py         HTTP API, security headers, serves the frontend
    pipeline.py     runs one comparison from bytes to result
    imaging.py      upload checks, re-encoding, pixel diff
    ocr.py          RapidOCR (default) or Tesseract
    text.py         OCR clean-up, similarity, synonym groups
    layout.py       element types, region phrases, menus and their openers
    instruction.py  splits the step and finds the controls it names
    mapping.py      candidate scoring, change type and confidence rules
    rewrite.py      writes the revised step from what was found
    vision.py       optional Claude vision second opinion and its guardrails
    sessions.py     in-memory sessions and guides with expiry, change history
    export.py       HTML and JSON export for one step or a guide, only after approval
    schemas.py      every request and response shape (Pydantic)
  frontend/         the page: index.html, styles.css, js/ (no build step, see below)
  frontend_tests/   unit tests for the page helpers (node --test)
  fixtures/pairs/   six synthetic screenshot pairs with expected results
  fixtures/guides/  a 3-step example guide built on the demo pair
  scripts/          make_fixtures.py, run_eval.py
```

## Frontend

Plain ES modules served by the backend. `app.js` runs the screens and the calls to the API,
`results.js` draws one comparison, `core.js` holds the pure helpers that are unit tested and
`page.js` the shared state and fetch wrapper. Two optional parts load after the page has been
painted: `stage/` (the 3D view) and `cursor/`. If either cannot start, the page works without it.

The 3D view takes the same JSON as the rest of the page. Boxes come from `elements`, hatching from
`changed_regions`, and each chip and thread from one entry in `mappings`. It computes nothing about
the match itself. [DESIGN.md](DESIGN.md) covers the visual side.

## Guides

A guide is an ordered list of step sessions (up to 20), kept in memory with the same expiry as
a step. Each step is compared on its own. A step can reuse the screenshots of the step before
it, so several steps on the same screens need only one upload. Reading the text in a screenshot
is the slow part, so results are cached by a hash of the image (last 32 images), which makes a
reused screenshot near instant. The guide export shows each screenshot pair once; steps nobody
approved keep their original wording, marked as not reviewed.

Every step records a short history (compared, picked a match, accepted, edited, rejected, with
times in UTC). It is shown on the review screen and in both exports.

## Scoring

For each current label ORYN computes, from 0 to 1:

- **text**: same label (after removing case, spaces and punctuation) is 1; one label inside the
  other gets partial credit; otherwise a character-level ratio.
- **synonym**: overlap of synonym groups (Billing and "Plans & payments" share the billing group).
- **position**: how close the two boxes are, as a share of the screen.
- **context**: how many neighbouring labels the two controls share.
- **type**: same element type (menu item, toolbar item, button…).

Only labels with `max(text, 0.82 × synonym) ≥ 0.5` become candidates. The score is
0.6 × lexical + 0.15 × context + 0.15 × position + 0.1 × type. When the layout changed a lot
(fewer than 30% of old labels are still in place and the screen changed a lot), position is
dropped and context counts more.

## Confidence rules

| Situation | Change type | Confidence |
|---|---|---|
| No candidate | missing | No match |
| Two candidates nearly tied, or two exact matches | uncertain | Low (reviewer chooses) |
| Same label, clearly read, no close rival | unchanged or moved | High |
| Same label but blurry OCR or a near-exact rival | unchanged or moved | Medium |
| Different label, strong synonym or text match, supported by position or neighbours (or a redesign) | renamed | Medium |
| Different label, weaker support | renamed | Low |
| Step's first control opened a menu; the next control now lives in a menu opened by something else | replaced | Medium if the menu item's match is Medium or better |
| Claude vision agrees or disagrees | as merged | never above Medium unless the deterministic result was already High |

## Claude vision guardrails

- Off unless the server has a key and the user ticks the box.
- Structured output with a strict JSON schema; validated again with Pydantic.
- The model may only refer to OCR element ids it was given; unknown ids are dropped.
- Its wording is used only if every quoted control in it is on the current screen; otherwise
  ORYN keeps its own wording and says so.
- Refusals, timeouts, network errors and invalid output all fall back to the deterministic result,
  with a note in the interface.
