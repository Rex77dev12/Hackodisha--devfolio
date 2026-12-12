# Evaluation results

Made by `scripts/run_eval.py` on the six synthetic screenshot pairs in `fixtures/pairs/`. These pairs were drawn for this project, so this shows that the engine behaves as designed on known cases. It is not a measure of accuracy on real products. The engine's rules and thresholds were tuned while these pairs were being built, so a full score here is expected and proves little on its own. Real screenshots will do worse.

Baseline: search the current screenshot's OCR text for the old label word for word.

| Pair | Old control | Expected | Baseline (control / change / confidence) | | ORYN (control / change / confidence) | |
|---|---|---|---|---|---|---|
| ambiguous_match | Share | ask the reviewer | none / missing / No match | wrong | none / uncertain / Low | right |
| demo_settings_billing | Settings | PN | none / missing / No match | wrong | PN / replaced / Medium | right |
| demo_settings_billing | Billing | Plans & payments | none / missing / No match | wrong | Plans & payments / renamed / Medium | right |
| major_redesign | Reports | Analytics | none / missing / No match | wrong | Analytics / renamed / Medium | right |
| moved_control | Export | Export | Export / unchanged / High | wrong | Export / moved / High | right |
| removed_control | Archive | none (missing) | none / missing / No match | right | none / missing / No match | right |
| renamed_control | Log out | Sign out | none / missing / No match | wrong | Sign out / renamed / Medium | right |

| | Baseline | ORYN |
|---|---|---|
| Controls handled right | 1 of 7 | 7 of 7 |
| Wrong answers stated as High confidence | 1 | 0 |

Average time per pair (OCR of both images included, CPU only): 0.9 s.
OCR engine: RapidOCR (PP-OCR models, ONNX, runs on CPU).
