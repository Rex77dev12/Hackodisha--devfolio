# ORYN: Interface Time Machine

ORYN updates outdated software tutorials. You give it the old tutorial screenshot, a screenshot
of the product as it looks today, and the old step ("Click the Settings gear in the top-right
corner, then select Billing."). ORYN reads both screens, finds where each control went, shows
its evidence and how sure it is, and proposes a new step. A person accepts, edits or rejects
it before anything is exported.

Built for **HackOdisha 6.0** (Devfolio, online, 12 to 13 December 2026) by team **AMLABERS**.

> Status: working prototype. Everything listed under "Implemented" below runs and is tested.
> The demo screenshots are a fictional app drawn for this project (see
> [fixtures/README.md](fixtures/README.md)); the analysis runs live on them every time.

![The result: each control followed from the old screen to the current one](docs/images/result.png)

## The problem

Software changes faster than its documentation. Buttons move, menus get renamed, whole
workflows move behind a profile menu. Support teams, teachers and docs writers find out when a
user writes in "this button doesn't exist". Finding the new path means opening the product,
clicking around and rewriting the step by hand, for every screenshot in every guide.

Who it is for: documentation writers, customer support teams, people who make training
material for internal tools, and teachers who keep step-by-step guides for students.

## What it does

The demo case, end to end:

| | |
|---|---|
| Old step | Click the Settings gear in the top-right corner, then select Billing. |
| What changed | The gear is gone. Settings now lives in a profile menu behind a "PN" avatar, and "Billing" is now "Plans & payments". |
| ORYN's mappings | Settings → the "PN" avatar (replaced, Medium). Billing → Plans & payments (renamed, Medium). |
| Proposed step | Open your profile menu (the "PN" avatar in the top-right corner), then select Plans & payments. |
| Then | The reviewer accepts or edits it, and downloads the updated step as an HTML page (prints to PDF) or JSON. |

What ORYN will not do: invent a control. If the old control is not in the current screenshot,
ORYN says exactly: *"The original control was not found in the current screenshot. The workflow
may have changed. Please inspect the current product or provide another screenshot."* When two
current controls fit equally well, it asks the reviewer to choose instead of guessing.

### Confidence labels

High, Medium, Low and No match are **rule-based labels, not probabilities**. High needs the
same label in the current screenshot, read clearly by OCR, with no close rival. A renamed
control is at most Medium. A guess between rivals is Low. The rules are in
[backend/app/mapping.py](backend/app/mapping.py) and explained in [ARCHITECTURE.md](ARCHITECTURE.md).

### Evidence

Every mapping lists what ORYN **observed** (OCR text, where it is, OCR confidence) separately
from what it **inferred** ("'Plans & payments' probably replaces 'Billing'; check that it does
the same job").

## How it works

```mermaid
flowchart LR
  A[Old screenshot] --> V[Check and re-encode images]
  B[Current screenshot] --> V
  V --> O[OCR: text and boxes]
  V --> D[Pixel diff: changed areas]
  O --> L[Layout: element types, regions, menus and their openers]
  I[Old step] --> C[Find the controls the step names]
  L --> C
  C --> M[Score candidates: text, synonyms, position, neighbours, type]
  D --> M
  M --> K[Classify: unchanged, moved, renamed, replaced, missing, uncertain + confidence]
  K --> X{Claude vision on?}
  X -- yes --> Y[Second opinion, checked against OCR ids]
  X -- no --> R
  Y --> R[Write the revised step from what was found]
  R --> H[Human accepts, edits or rejects]
  H --> E[Export HTML or JSON]
```

1. **Image checks.** PNG or JPEG only, 8 MB and 4096 px per side at most. Images are re-encoded,
   which drops metadata such as camera or location data.
2. **OCR** with RapidOCR (PaddleOCR's models running on ONNX Runtime, CPU only, offline).
   Tesseract is a fallback if installed. Glued OCR words like "Plans&payments" are re-spaced
   from a word list; letters are never changed.
3. **Visual diff** finds areas that changed, when both screenshots have the same shape.
4. **Layout.** Each text box gets a type (toolbar item, avatar, menu item, button, heading…) and
   a plain region ("in the top-right corner"). Vertical lists are detected as menus, together
   with the control that opens them.
5. **Clause matching** splits the step into parts ("…, then …") and finds which old control
   each part names.
6. **Candidate scoring** compares every current label with the old one: exact text, a
   hand-written synonym list (Billing ≈ Plans & payments, Log out ≈ Sign out), position,
   neighbouring labels and element type. If the layout changed a lot, position is ignored.
7. **Menu openers.** If the old step opens a menu and picks an item, and that item now lives in
   a menu opened by something else, the first part maps to the new opener (the gear became the
   avatar).
8. **Optional Claude vision** (off unless the server has an `ANTHROPIC_API_KEY` and the user
   ticks the box). Claude sees both images and the OCR list and returns structured JSON. Its
   answer can only point at controls OCR actually found, cannot raise a renamed match to High,
   and its wording is used only if every control it names is on screen. Any error or refusal
   falls back to the deterministic result.
9. **Rewrite and review.** The new step is built only from labels on the current screen. Nothing
   is exportable until a person accepts or edits it.

## Implemented vs planned

| Implemented and tested | Planned, not built |
|---|---|
| Upload of two screenshots and one step, with validation | Comparing a whole guide in one upload (steps are added one at a time) |
| OCR, element typing, region phrases, menu detection | Reading icon-only controls without Claude vision |
| Moved, renamed, replaced, missing, uncertain detection with rule-based confidence | Learning synonyms from accepted edits |
| Menu-opener mapping (gear → profile avatar) | Capturing the current screenshot automatically from a URL |
| Evidence split into observed and inferred | Integrations with docs tools (Notion, Confluence, GitBook) |
| Reviewer can pick a different candidate or say none matches | Accounts, teams, saved history |
| Accept, edit, reject; export to HTML (print to PDF) and JSON | Hosted deployment |
| Optional Claude vision second opinion with guardrails (tested with a fake client only) | Tested live against the Claude API |
| Guides of up to 20 steps: reorder, remove, reuse the previous step's screenshots, one export for the whole guide | Evaluation on real product screenshots |
| Change history for each step, shown on screen and in exports; Print or save as PDF button | |
| 3D view of both screens, overprint and side by side views, drag and drop, paste; works without 3D, by keyboard, on phones | |
| Six synthetic test pairs, a 3-step example guide, 39 backend tests, 13 page tests, a baseline comparison | |

## Run it locally

Needs Python 3.11+ and [uv](https://docs.astral.sh/uv/). Works on a normal laptop, no GPU.

```
git clone https://github.com/Rex77dev12/Hackodisha--devfolio.git
cd Hackodisha--devfolio
make install      # uv sync in backend/ (about 470 MB, mostly OCR and OpenCV)
make run          # http://127.0.0.1:8000
```

Then open http://127.0.0.1:8000 and press **Find the new path**.

Optional Claude vision: `cd backend && uv sync --extra vision`, copy `.env.example` to `.env`,
put your key in `ANTHROPIC_API_KEY`, and start the server with that environment loaded
(`make run-vision`). Without a key ORYN works exactly the same, minus the second opinion.

Other commands: `make test`, `make test-ui` (needs Node 22+), `make lint`, `make eval` (writes [docs/eval_results.md](docs/eval_results.md)),
`make fixtures` (redraws the demo screenshots).

For hands-on testing in a browser, follow [TEST_SHEET.md](TEST_SHEET.md).

## The interface

Red ink is the old screen, blue ink is today's. Printed on top of each other they turn black where
nothing changed, so change is visible before you read a word. Three views show the same result:

- **In depth**: both screens in 3D, with each control cut out of the old one and followed to its new
  place. Drag to turn it. The slider moves between then and now.
- **Overprint**: one screen on top of the other.
- **Side by side**: plain screenshots with numbered outlines, and a wipe.

![A removed control falls off the screen instead of being matched to something else](docs/images/removed.png)

It is plain HTML, CSS and JavaScript with no libraries and no build step. The 3D is WebGL2 written
for this page; without it ORYN shows the flat views. A **Motion** switch in the header turns all
animation off. Design decisions, tokens and how to extend it are in [DESIGN.md](DESIGN.md).

## Testing and evaluation

- 39 automated tests (`make test`): image validation and metadata stripping, OCR clean-up,
  every fixture pair's expected mapping and confidence, the exact missing-control message, no
  export before approval, the reviewer's choose/accept/edit/reject flow over HTTP, error
  messages for bad uploads, the vision guardrails (with a fake client: invented ids, invented
  wording, refusal, bad JSON, network error), and the pairs again after resizing the current
  screenshot to 75% and 150% and saving it as JPEG.
- 13 unit tests for the page's helpers (`make test-ui`), and a browser pass over every workflow in
  Chrome, described in [TESTING.md](TESTING.md).
- Baseline comparison (`make eval`): a find-the-same-word check gets 1 of 7 controls right on the
  six pairs; ORYN gets 7 of 7. These pairs were built alongside the engine, so this mostly shows
  the engine does what it was designed to do. Details and caveats in [TESTING.md](TESTING.md)
  and [docs/eval_results.md](docs/eval_results.md).

## Challenges

- OCR glues words together ("Plans&payments", "Accountsettings") and sometimes cuts letters off
  next to icons. We re-space from a word list but never change letters.
- The hard case is not renames, it is *moves into a menu*: the gear simply disappears. Linking a
  menu item to the control that opens it is what makes the demo case work.
- Being honest about confidence. It is easy to make every answer look sure. The rules make
  renamed matches Medium at best and turn near-ties into a question for the reviewer.

## Known limitations

See [LIMITATIONS.md](LIMITATIONS.md). The big ones: icon-only controls are invisible to OCR, the
synonym list is hand-written and English only, one step and one screenshot per state, and it has
only been tested on synthetic screenshots.

## Prize tracks

We did not build on any sponsor's product, so we are not entering sponsor tracks unless the team
decides otherwise. See [RULES.md](RULES.md).

## AI tools disclosure

This project was built during the hackathon with help from **Claude Code** (Anthropic's coding
assistant), which wrote much of the code, tests and docs under the team's direction. The app
itself can optionally call the Claude API for a second opinion; that is off by default. No code
was reused from earlier projects. See [RULES.md](RULES.md) for the Devfolio disclosure rules.

## Team

AMLABERS. Member names to be added by the team.

## License

MIT, see [LICENSE](LICENSE). The Archivo font is under the SIL Open Font License. Third-party components are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
