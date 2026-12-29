// What 1Click told us about our books, for a page that cannot ask it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { toldUs } from "../../js/ask.js";
import known from "../../js/answers.json" with { type: "json" };

const hash = (deposit) => createHash("sha256").update(deposit).digest("hex");

test("the answers are found by the hash of a deposit address, and only if there is one for each", () => {
  const file = { date: "2026-12-29", answers: { [hash("0xAb")]: "SUCCESS", [hash("cd")]: "FAILED" } };
  assert.deepEqual([...toldUs(["0xAb", "cd"], file).statuses], [["0xAb", "SUCCESS"], ["cd", "FAILED"]]);
  assert.equal(toldUs(["0xAb", "cd", "ef"], file), undefined, "a page that we have not asked about");
  assert.equal(toldUs([], file), undefined);
});

test("our file gives no address away, and holds only final answers", () => {
  assert.match(known.date, /^\d{4}-\d\d-\d\d$/);
  for (const [key, status] of Object.entries(known.answers)) {
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.ok(["SUCCESS", "FAILED", "REFUNDED"].includes(status));
  }
});
