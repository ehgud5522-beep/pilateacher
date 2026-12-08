import assert from "node:assert/strict";
import test from "node:test";

import {
  DIRECT_ISSUE_KINDS, daysUntil, directIssueBase, directIssueName, expiryAfterMonths,
} from "../../src/features/membership/direct-issue.js";
import { paidServiceSessionsFor } from "../../functions/shared/deduction-pricing.mjs";

test("the name carries the category, the count and the kind", () => {
  assert.equal(directIssueName({ categoryLabel: "1:1 신규", sessions: "20" }), "1:1 신규 20회");
  assert.equal(directIssueName({ categoryLabel: "1:1 신규", sessions: 20, kind: "깍두기" }), "1:1 신규 20회 깍두기");
  assert.equal(directIssueName({ categoryLabel: "1:1 신규", sessions: "" }), "1:1 신규");
  assert.equal(directIssueName({ categoryLabel: "1:1 신규", sessions: 20, kind: "아무거나" }), "1:1 신규 20회");
});

test("pay reads the typed kind exactly as it read the product name", () => {
  /* The reason the kind exists: a 깍두기 pass must not earn the 20-session service table. */
  const plain = paidServiceSessionsFor({ category: "pt_1_1_new", totalSessions: 20, productName: directIssueName({ categoryLabel: "1:1 신규", sessions: 20 }) });
  assert.deepEqual(plain, { paid: 2, table: true, excluded: false });
  for (const kind of DIRECT_ISSUE_KINDS.filter((item) => item !== "일반")) {
    const name = directIssueName({ categoryLabel: "1:1 신규", sessions: 20, kind });
    assert.equal(paidServiceSessionsFor({ category: "pt_1_1_new", totalSessions: 20, productName: name }).excluded, true, name);
  }
});

test("the base product is a plain one when there is one", () => {
  const items = [{ id: "a", name: "1:1 pt 1회 체험비" }, { id: "b", name: "1:1 PT 깍두기 10회" }, { id: "c", name: "1:1 PT 10회" }];
  assert.equal(directIssueBase(items).id, "c");
  assert.equal(directIssueBase([{ id: "x", name: "깍두기" }]).id, "x");
  assert.equal(directIssueBase([]), null);
});

test("expiry presets end the day before the same date", () => {
  const from = new Date(2026, 11, 8);
  assert.equal(expiryAfterMonths(from, 3), "2027-03-07");
  assert.equal(expiryAfterMonths(from, 12), "2027-12-07");
  assert.equal(expiryAfterMonths(new Date(2026, 7, 31), 6), "2027-02-27");
});

test("days left counts from today", () => {
  const now = new Date(2026, 11, 8, 15);
  assert.equal(daysUntil("2026-12-08", now), 0);
  assert.equal(daysUntil("2026-12-18", now), 10);
  assert.equal(daysUntil("", now), null);
});
