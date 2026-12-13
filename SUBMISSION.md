# Devfolio submission text (draft for the team to review and paste)

Nothing here has been submitted. The team submits on Devfolio.

**Project name:** ORYN: Interface Time Machine

**Tagline:** Update outdated software tutorials by comparing an old screenshot with the current
interface.

**The problem it solves:** Software interfaces change constantly, and tutorials, help articles
and training guides go out of date with them. Buttons move, menus get renamed, settings move
behind a profile menu. Fixing a guide means opening the product, hunting for the new path and
rewriting each step by hand. ORYN takes the old screenshot, a current screenshot and the old
step, finds where each control went, shows its evidence and confidence, and drafts the updated
step for a person to approve.

**Who it is for:** documentation writers, customer support teams, people who maintain training
material for internal tools, and teachers with step-by-step guides.

**How it works:** OCR reads both screenshots (RapidOCR on CPU, offline). ORYN types each element
(menu item, avatar, button), detects menus and the control that opens them, finds which old
controls the step names, and scores every current label by text, synonyms, position,
neighbours and type. Each match is labelled unchanged, moved, renamed, replaced, missing or
uncertain with a rule-based confidence (High, Medium, Low, No match), with evidence split into
what was observed and what was inferred. The revised step is written only from labels that are
on the current screen. A reviewer accepts, edits or rejects it, can pick a different match, and
exports the result as HTML (prints to PDF) or JSON. An optional Claude vision second opinion is
checked against the OCR results before it is used.

**What makes it different:** it never names a control that is not on the current screen; when
something is missing it says so in plain words; when two controls fit it asks; confidence is
honest (renames are Medium at best); and a person approves every change.

**The interface:** the old screen is red ink, the current one is blue. Printed on top of each
other they turn black where nothing changed. Then each control is cut out of the old screenshot and
followed in 3D to where it is now. A removed control falls to the floor. It is drawn from the real
result, so it works the same on your own screenshots, and the page works without 3D too.

**Built with:** Python, FastAPI, RapidOCR (PaddleOCR models on ONNX Runtime), Pillow, NumPy,
Pydantic, plain HTML/CSS/JavaScript, WebGL2 (no 3D library), optional Anthropic Claude API, pytest.

**Implemented:** single-step comparison end to end, six test screenshot pairs (moved, renamed,
removed, ambiguous, major redesign, and the demo), reviewer choose/accept/edit/reject, HTML and
JSON export, multi-step guides (up to 20 steps, screenshot reuse, one export), change history,
print to PDF, 3D, overprint and side by side views, 39 backend tests, 13 page tests, a baseline
comparison.

**Planned:** uploading a whole guide in one go, reading icon-only controls, learning synonyms from accepted
edits, docs-tool integrations, hosted version.

**Challenges:** OCR glues words together; moves into a menu make the old control simply vanish,
which needed a rule linking menu items to the control that opens them; and keeping confidence
honest instead of making every answer look certain.

**AI disclosure:** built with help from Claude Code. No code reused from earlier projects.

**Repository:** https://github.com/Rex77dev12/Hackodisha--devfolio (private for now, see RULES.md
about access).

**Screenshots of the interface:** `docs/images/landing.png`, `result.png`, `overprint.png`,
`removed.png` and `ambiguous.png`.

**Links to fill in:** demo video URL, team members.
