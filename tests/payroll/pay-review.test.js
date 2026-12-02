/**
 * 강사별 확정 · 보류 · 지점 조정 (2026-12-02 대표 "지점별로 나와서 조정", "확정된 강사는 확정 버튼, 보류 버튼도").
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  PAY_REVIEW, adjustmentLabel, adjustmentsAtLocation, payReviewCounts, payReviewDoc, payReviewId, payReviewOf,
} from "../../src/features/payroll/pay-review.js";
import { adjustmentsOf, payStatementOf } from "../../src/features/payroll/pay-statement.js";

const MONTH = "2026-11";

test("확인 상태: 없음 → 미확인 · 보류(사유) · 확정 · 확정 뒤 실수령이 바뀌면 '확정 뒤 바뀜'", () => {
  assert.equal(payReviewOf([], "a").code, "open");
  assert.equal(payReviewOf(undefined, "a").label, "미확인");
  const held = payReviewOf([{ instructorId: "a", status: "held", reason: "대타 확인" }], "a");
  assert.deepEqual([held.code, held.label, held.reason], ["held", "보류", "대타 확인"]);
  const reviews = [{ instructorId: "a", status: "confirmed", net: 1000000 }];
  assert.equal(payReviewOf(reviews, "a", { net: 1000000 }).code, "confirmed");
  const changed = payReviewOf(reviews, "a", { net: 970000 });
  assert.deepEqual([changed.code, changed.label, changed.savedNet], ["changed", "확정 뒤 바뀜", 1000000]);
  assert.equal(payReviewOf([{ instructorId: "a", status: "open" }], "a").code, "open", "풀면 미확인");
});

test("계정을 바꾼 강사: 옛 uid 로 남긴 확인도 합친 줄에서 보인다", () => {
  const canonical = (id) => (id === "old" ? "new" : id);
  assert.equal(payReviewOf([{ instructorId: "old", status: "held" }], "new", { canonicalInstructorId: canonical }).code, "held");
});

test("수 세기 · 저장 문서 모양 (규칙 payReviews 와 같은 칸)", () => {
  const views = ["confirmed", "held", "open", "changed", "confirmed"].map((code) => ({ code }));
  assert.deepEqual(payReviewCounts(views), { confirmed: 2, held: 1, open: 1, changed: 1 });
  assert.equal(payReviewId(MONTH, "a"), "2026-11_a");
  assert.deepEqual(payReviewDoc({ organizationId: "o", month: MONTH, instructorId: "a", status: PAY_REVIEW.CONFIRMED, net: 1234.4 }),
    { organizationId: "o", month: MONTH, instructorId: "a", status: "confirmed", net: 1234 });
  assert.deepEqual(payReviewDoc({ organizationId: "o", month: MONTH, instructorId: "a", status: PAY_REVIEW.HELD, reason: "  확인 중 ", net: 5 }),
    { organizationId: "o", month: MONTH, instructorId: "a", status: "held", reason: "확인 중" }, "보류는 실수령을 남기지 않는다");
  assert.throws(() => payReviewDoc({ organizationId: "o", month: MONTH, instructorId: "a", status: "paid" }), /pay_review_status_invalid:paid/);
});

test("지점 조정: 지점 탭은 그 지점 조정만 · 명세 합계는 지점을 가리지 않는다 · 줄 이름에 지점", () => {
  const adjustments = [
    { id: "1", instructorId: "a", amount: -30000, reason: "중복", locationId: "loc-a" },
    { id: "2", instructorId: "a", amount: 50000, reason: "대타", locationId: "loc-b" },
    { id: "3", instructorId: "a", amount: 10000, reason: "교통비" },
  ];
  assert.deepEqual(adjustmentsAtLocation(adjustments, "loc-a").map((item) => item.id), ["1"]);
  assert.deepEqual(adjustmentsAtLocation(adjustments, "").map((item) => item.id), ["3"]);
  const statement = payStatementOf({ lessons: 1000000, adjustments: adjustmentsOf(adjustments, "a") });
  assert.equal(statement.adjustTotal, 30000, "지점 조정도 사람 급여에 다 더해진다");
  const names = { "loc-a": "강남점" };
  assert.equal(adjustmentLabel(adjustments[0], (id) => names[id] || id), "조정 · 강남점 · 중복");
  assert.equal(adjustmentLabel(adjustments[2]), "조정 · 교통비");
});

test("규칙: 조정의 locationId 는 선택 칸 · payReviews 는 대표급만 · 확정된 달은 잠김", () => {
  const rules = readFileSync(new URL("../../firestore.foundation.rules", import.meta.url), "utf8");
  assert.match(rules, /"reason", "locationId", "createdBy", "createdAt"\]/);
  const block = rules.slice(rules.indexOf("match /payReviews/{reviewId}"), rules.indexOf("match /payStatements/{statementId}"));
  assert.match(block, /hasRole\(organizationId, ownerLevel\(\)\)/);
  assert.match(block, /status in \["confirmed", "held", "open"\]/);
  assert.match(block, /!payMonthClosed\(organizationId, request\.resource\.data\.month\)/);
  assert.match(block, /allow delete: if false/);
});
