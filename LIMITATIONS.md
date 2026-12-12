# Known limitations

Plainly, so judges and users know where ORYN stops.

- **Only tested on synthetic screenshots.** The six pairs in `fixtures/` were drawn for this
  project and the engine was tuned on them. Real products have denser screens, icons, dark
  themes and small text, and ORYN will do worse there. We have no accuracy number for real
  screenshots.
- **Icon-only controls are invisible** to the deterministic engine. A gear with no text next to
  it is not read by OCR. Claude vision can help, but that path has only been tested with a fake
  client, never live.
- **Synonyms are a hand-written English list** (about 20 groups such as Billing ≈ Plans &
  payments). A rename outside the list gets Low confidence or is reported missing.
- **Guides are built one step at a time.** There is no "upload the whole guide" button, and a
  guide holds at most 20 steps. A step whose new path needs a screenshot of an opened menu that
  the user did not provide is out of scope.
- **The menu-opener rule** works when the opened menu is visible in the current screenshot. If
  the screenshot shows the closed menu, ORYN cannot see what is inside it.
- **Confidence labels are rules, not calibrated probabilities.** "Medium" means "the evidence
  fits these rules", not "60% likely".
- **Region phrases are approximate** ("near the top of the left sidebar") and based on where the
  text sits, not on the real widget boundaries.
- **OCR word splitting** uses a small vocabulary. Glued words not in it stay glued.
- **Not deployed.** It runs locally. Sessions are kept in memory, so a restart loses them, and
  it is meant for one user at a time.
- **The interface has not been checked in a real browser** by the person who wrote it (no browser
  was available while building). It was checked by tests against the API and by reading the code.
  This includes the guide screen added later. [TEST_SHEET.md](TEST_SHEET.md) is the checklist for
  checking it by hand.
