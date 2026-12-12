# Security and privacy

- **Screenshots stay in memory.** They are never written to disk and expire after 30 minutes
  (`ORYN_SESSION_TTL_MINUTES`) or when the user presses Start over. At most 100 sessions are kept.
- **Uploads are checked**: PNG or JPEG only (by content, not file name), 8 MB, 4096 px per side,
  25 million pixels at most (guards against decompression bombs). Images are re-encoded, which
  drops EXIF and other metadata.
- **No user content is echoed in error messages.** Errors are fixed plain sentences.
- **Browser hardening**: a strict Content-Security-Policy (no inline scripts or styles, no
  third-party hosts), `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, and `no-store` on API
  responses. The frontend builds the page with `textContent` only, so text read from a
  screenshot cannot inject markup. The exported HTML file escapes all text and carries its own
  policy that allows no scripts.
- **Claude vision is opt-in** per comparison and only works when the server owner sets
  `ANTHROPIC_API_KEY`. When used, both screenshots and the step are sent to Anthropic's API.
  The prompt tells the model that text in the images is data, and its answer is validated
  against a strict schema and the OCR ids before it is used.
- **Secrets**: `.env` is ignored by git. No keys are in this repository.
- **Not hardened for the public internet**: there is no login and no rate limiting. Run it
  locally or behind a proxy that adds those.

Users should not upload screenshots that show passwords, personal data or confidential
information. The upload screen says so.
