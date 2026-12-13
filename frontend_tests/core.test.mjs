// Unit tests for frontend/js/core.js. Run with `make test-ui` (Node 22 or newer, no packages).
import test from "node:test";
import assert from "node:assert/strict";
import {
  boxToPercent, chosenText, confidenceText, contenders, decisionsPayload, guidePath, headline,
  mappingTypeText, markNames, safePath, sessionPath, signalRows, splitTitle, validateFile,
} from "../frontend/js/core.js";

const els = { old: [], new: [{ id: "n1", visible_text: "PN" }, { id: "n2", visible_text: "Export" }] };
const result = (...mappings) => ({ elements: els, mappings });
const mapping = (type, confidence, extra) => ({
  id: "m1", old_text: "Settings", mapping_type: type, confidence_label: confidence,
  chosen_new_element_id: "n1", candidates: [], ...extra,
});

test("headline: anything below High is worded as probable until a person confirms it", () => {
  assert.equal(headline(result(mapping("replaced", "Medium"))), "“Settings” was probably replaced by “PN”.");
  assert.equal(headline(result(mapping("renamed", "Low"))), "“Settings” is probably now “PN”.");
  assert.equal(headline(result(mapping("renamed", "Medium", { human_decision: "accepted" }))), "“Settings” is now “PN”.");
  assert.equal(headline(result(mapping("moved", "High"))), "“Settings” moved.");
  assert.equal(headline(result(mapping("moved", "Medium"))), "“Settings” probably moved.");
  assert.equal(headline(result(mapping("unchanged", "High"))), "“Settings” has not changed.");
});

test("headline: never names a control that the server did not choose", () => {
  assert.equal(headline(result(mapping("missing", "No match", { chosen_new_element_id: null }))), "“Settings” was not found.");
  const unknown = headline(result(mapping("renamed", "Medium", { chosen_new_element_id: "not-there" })));
  assert.equal(unknown, "“Settings” needs your choice.");
});

test("headline: counts only the controls the question is about", () => {
  const candidates = ["Share project", "Share file", "Dashboard"].map((text, i) => ({ new_element_id: "c" + i, text }));
  const m = mapping("uncertain", "Low", {
    old_text: "Share", chosen_new_element_id: null, candidates,
    unresolved_questions: ['Which control replaces "Share"? Choose one of "Share project", "Share file".'],
  });
  assert.equal(headline(result(m)), "“Share” could be either of two controls.");
  assert.deepEqual(contenders(m).map((c) => c.text), ["Share project", "Share file"]);
  assert.equal(contenders({ ...m, unresolved_questions: [] }).length, 3);
  assert.deepEqual(contenders(null), []);
});

test("headline: empty and long results", () => {
  assert.equal(headline({ mappings: [] }), "No part of this step could be matched");
  assert.equal(headline(null), "No part of this step could be matched");
  const four = [1, 2, 3, 4].map(() => mapping("moved", "High"));
  assert.equal(headline(result(...four)), "4 controls checked");
});

test("labels are words, never numbers, and unknown ones pass through", () => {
  assert.equal(mappingTypeText("replaced"), "Replaced");
  assert.equal(confidenceText("No match"), "No match");
  assert.equal(confidenceText(undefined), "Unknown");
});

test("signal rows: the menu rule appears only where it was used", () => {
  const names = (s) => signalRows(s).map(([k]) => k);
  assert.deepEqual(names({ text: 1 }), ["text", "synonym", "position", "context", "element_type"]);
  assert.deepEqual(names({ structural: 1 }), ["structural"]);
  assert.equal(names({ structural: 1, text: 0.4 })[0], "structural");
  assert.equal(names(undefined).length, 5);
});

test("chosenText looks in the candidates, then in the OCR list", () => {
  const m = mapping("moved", "High", { chosen_new_element_id: "n2" });
  assert.equal(chosenText(m, result(m)), "Export");
  assert.equal(chosenText({ ...m, candidates: [{ new_element_id: "n2", text: "Export CSV" }] }, result(m)), "Export CSV");
  assert.equal(chosenText({ ...m, chosen_new_element_id: null }, result(m)), null);
});

test("markNames marks whole words, longest first, and keeps the text intact", () => {
  const parts = markNames("Open Plans & payments, then Plans.", ["Plans", "Plans & payments"]);
  assert.deepEqual(parts.filter((p) => p.name).map((p) => p.text), ["Plans & payments", "Plans"]);
  assert.equal(parts.map((p) => p.text).join(""), "Open Plans & payments, then Plans.");
  assert.equal(markNames("Reshare this", ["Share"]).some((p) => p.name), false);
  assert.equal(markNames("Press (a+b)*", ["(a+b)*"])[1].text, "(a+b)*");
  assert.deepEqual(markNames("", ["x"]), []);
});

test("boxToPercent stays inside the picture", () => {
  const img = { width: 200, height: 100 };
  assert.deepEqual(boxToPercent({ x: 50, y: 10, w: 100, h: 20 }, img), { left: 25, top: 10, width: 50, height: 20 });
  assert.deepEqual(boxToPercent({ x: -20, y: 90, w: 60, h: 40 }, img), { left: 0, top: 90, width: 20, height: 10 });
  assert.equal(boxToPercent({ x: 300, y: 0, w: 10, h: 10 }, img), null);
  assert.equal(boxToPercent({ x: 0, y: 0, w: 1, h: 1 }, { width: 0, height: 0 }), null);
});

test("only same-origin paths are used for pictures", () => {
  assert.equal(safePath("/api/x.png"), "/api/x.png");
  ["//evil.test/x.png", "https://evil.test/x.png", "javascript:alert(1)", "x.png", null, 4].forEach((u) => assert.equal(safePath(u), ""));
  assert.equal(sessionPath("a/b?c", "/review"), "/api/sessions/a%2Fb%3Fc/review");
  assert.equal(guidePath("g 1"), "/api/guides/g%201");
});

test("decisions are sent only for this result's mappings", () => {
  const r = result(mapping("moved", "High"));
  assert.deepEqual(decisionsPayload({ m1: "accepted", other: "accepted" }, r), [{ mapping_id: "m1", decision: "accepted" }]);
  assert.deepEqual(decisionsPayload({ m1: "pending" }, r), []);
  assert.deepEqual(decisionsPayload({}, null), []);
});

test("file checks", () => {
  const f = (name, type, size) => ({ name, type, size });
  assert.equal(validateFile(f("a.png", "image/png", 10), 8), "");
  assert.equal(validateFile(f("a.JPG", "", 10), 8), "");
  assert.match(validateFile(null, 8), /Choose/);
  assert.match(validateFile(f("a.gif", "image/gif", 10), 8), /PNG or JPEG/);
  assert.match(validateFile(f("a.png", "text/plain", 10), 8), /PNG or JPEG/);
  assert.match(validateFile(f("a.png", "image/png", 9 * 1024 * 1024), 8), /larger than 8 MB/);
  assert.match(validateFile(f("a.png", "image/png", 0), 8), /empty/);
});

test("example titles split at the first colon", () => {
  assert.deepEqual(splitTitle("Moved: Export left the toolbar"), { kind: "Moved", what: "Export left the toolbar" });
  assert.deepEqual(splitTitle("No colon here"), { kind: "", what: "No colon here" });
  assert.deepEqual(splitTitle(null), { kind: "", what: "" });
});
