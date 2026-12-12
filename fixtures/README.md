# Test screenshot pairs

Each folder in `pairs/` holds `old.png`, `new.png` and `case.json` (the old step and the
expected result). They show **Kettle Studio**, a fictional app drawn by
`scripts/make_fixtures.py` with Pillow and the DejaVu Sans font. They are not screenshots of any
real product. Redraw them with `make fixtures`.

| Pair | What changed | Expected |
|---|---|---|
| demo_settings_billing | Settings gear removed; settings now in a profile menu behind a "PN" avatar; Billing renamed "Plans & payments" | Settings → PN (replaced), Billing → Plans & payments (renamed), neither High |
| moved_control | Export moved from the top toolbar to the bottom of the sidebar | moved, High |
| renamed_control | "Log out" became "Sign out" | renamed, not No match |
| removed_control | Archive is gone | missing, No match, exact missing-control message |
| ambiguous_match | "Share" became two buttons, "Share project" and "Share file" | uncertain, Low, reviewer chooses |
| major_redesign | Top navigation replaced by a sidebar; Reports became Analytics | renamed or replaced, not High, redesign notice |

## Example guide

`guides/demo_guide.json` is a 3-step guide on the demo pair. Steps 1 and 2 get new wording
(Plans & payments, Your profile). Step 3 asks for Security, which is not on either screenshot,
so ORYN reports it as not found and asks the reviewer to write it.
