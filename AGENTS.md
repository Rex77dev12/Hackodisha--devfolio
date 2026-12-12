# Notes for coding agents working on ORYN

- This repository holds only ORYN. Its history was carried over from the `hackodisha-oryn`
  folder of the team's private Hackathons repository, where it was first built.
- Backend: Python 3.11+, FastAPI, managed with uv in `backend/`. Frontend: plain HTML, CSS and
  JS in `frontend/`, no build step. The page's Content-Security-Policy forbids inline scripts and
  styles, and the JS must build DOM with `textContent`, never `innerHTML` with data.
- The rule that matters most: ORYN must never name a control that is not in the current
  screenshot's OCR output. Keep `test_every_chosen_control_exists` and the vision guardrail tests
  passing.
- Confidence labels are rule-based. Do not show them as percentages or call them probabilities.
- The missing-control message in `backend/app/mapping.py` (`MISSING_MESSAGE`) is fixed wording.
- Run `make test` and `make lint` before committing. If you change the engine, run `make eval`
  and commit the updated `docs/eval_results.md`.
- Never commit `.env` or API keys. Claude vision must stay optional, with the deterministic path
  working offline.
