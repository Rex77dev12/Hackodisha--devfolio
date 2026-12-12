# Three-minute demo script

Setup before recording: `make run`, open http://127.0.0.1:8000, browser zoom at 100%, close
other tabs. Do one practice run so OCR is warm.

**0:00 to 0:25, the problem.** "Software changes every month. Tutorials don't. When a button
moves, every guide that mentions it is wrong, and someone has to click around the product to
find the new path and rewrite the step by hand. ORYN does the first draft of that, and shows its
work."

**0:25 to 0:45, the input.** Press *Try the demo example* (or upload the two screenshots from
`fixtures/pairs/demo_settings_billing/`). Point at the old screenshot: the Settings gear and the
Billing item. Point at the current one: the gear is gone, there is a "PN" avatar with a profile
menu, and Billing is now "Plans & payments". Read the old step aloud.

**0:45 to 1:30, the comparison.** Show the highlighted boxes: 1 is Settings → PN, 2 is Billing →
Plans & payments. Open the evidence for each: *Observed* is what OCR read and where; *Inferred*
is ORYN's reasoning, kept separate. Point out the confidence labels are Medium, not High,
because these are renames and moves into a menu, and ORYN says so.

**1:30 to 2:00, the review.** Show the proposed step: "Open your profile menu (the "PN" avatar in
the top-right corner), then select Plans & payments." Edit a word to show the reviewer is in
control, then accept. Download the HTML guide and open it: the new step, the old one struck
through, both screenshots with the matches marked.

**2:00 to 2:35, honesty.** Run the *Removed: Archive has no equivalent* example: ORYN says the control was not found
and asks for another screenshot instead of making one up. Run *Ambiguous: two Share buttons now*: ORYN
asks the reviewer to choose. Mention the tests: 39 automated tests and a baseline that only
gets 1 of 7 controls right on our pairs.

**Optional, if time allows:** press *Try the example guide (3 steps)* to show three steps
together, the third one honestly flagged as not found, and one download for the whole guide.

**2:35 to 3:00, what's next.** Uploading a whole guide in one go, icon reading with vision models, learning
from accepted edits, and plugging into docs tools. "ORYN never invents a button. If it is not
on the screen, it tells you."

Do not say it is the first tool of its kind, and do not show the confidence labels as
percentages.
