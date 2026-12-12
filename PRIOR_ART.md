# Prior art

We did not run a full search, so this is a short, honest list of nearby ideas, not a claim that
ORYN is new. Similar products almost certainly exist.

- **Guide recorders and digital adoption platforms** (for example Scribe, Tango, Guidde, WalkMe,
  Whatfix) capture or play back step-by-step guides. Some re-record or flag broken steps when an
  interface changes. Their focus is capturing new guides inside one product; ORYN works from any
  two screenshots and an existing written step.
- **Visual regression testing** (for example Percy, Applitools, Chromatic) compares screenshots
  to catch unintended interface changes. It tells you *that* something changed, not how to
  rewrite a tutorial step.
- **Test automation "self-healing" locators** remap a test's reference to a moved or renamed
  element. Same core problem (where did this control go), different output (a test fix instead
  of human-readable instructions).
- **General vision-language models** can be asked "where is Billing now?" directly. ORYN uses one
  only as an optional second opinion, because on its own it can invent controls.

What ORYN focuses on: the written step as the input and output, never naming a control that is
not on the current screen, evidence split into observed and inferred, and a person approving
every change.
