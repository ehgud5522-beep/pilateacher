/**
 * 일정 탭 급여 카드 -- 달 이름 · 15일까지 지난달 최종 급여(급여명세서) (2026-12-05 대표: "일정 탭 급여와 최종 급여 집계가 다르다는 강사가 많음").
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { payCardPreviousLine, payCardPreviousMonth } from "../../src/features/payroll/pay-card.js";

test("지난달 줄은 15일까지만 -- 급여 집계가 지난달을 여는 날과 같다", () => {
  assert.equal(payCardPreviousMonth(new Date(2026, 11, 5)), "2026-11");
  assert.equal(payCardPreviousMonth(new Date(2026, 11, 15)), "2026-11");
  assert.equal(payCardPreviousMonth(new Date(2026, 11, 16)), "");
  assert.equal(payCardPreviousMonth(new Date(2027, 0, 3)), "2026-12");
});

test("지난달 줄: 명세서 받음(실수령 · 답) / 확정 중 / 못 읽음(코드)", () => {
  const slip = { taxType: "3.3", gross: 3000000, net: 2901000 };
  assert.deepEqual(payCardPreviousLine({ month: "2026-11", doc: { status: "sent", slip } }), { code: "sent", text: "11월 최종 급여 실수령 ₩2,901,000 · 명세서 보기" });
  assert.match(payCardPreviousLine({ month: "2026-11", doc: { status: "agreed", slip } }).text, /확인 완료$/);
  assert.match(payCardPreviousLine({ month: "2026-11", doc: { status: "correction", slip } }).text, /정정 요청함$/);
  assert.match(payCardPreviousLine({ month: "2026-11", doc: { status: "sent", slip: { taxType: "none", gross: 1000000, net: 1000000 } } }).text, /지급액 ₩1,000,000/);
  assert.equal(payCardPreviousLine({ month: "2026-11", doc: null }).code, "waiting");
  assert.deepEqual(payCardPreviousLine({ month: "2026-11", errorCode: "permission-denied" }), { code: "error", text: "11월 급여명세서를 읽지 못했어요 (코드 permission-denied)" });
  assert.equal(payCardPreviousLine({ month: "" }), null);
});

test("화면: 카드가 달 이름 · 진행 중 · 빠진 항목을 말하고, 지난달 줄은 카드 밖 따로 버튼", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /const cardLabel = monthNumber \? `\$\{monthNumber\}월 급여` : "이번 달 급여"/);
  assert.match(app, /data-pay-card-progress/);
  assert.match(app, /그룹 수업료 · 간부 인센은 확정 뒤 명세서로/);
  assert.match(app, /data-pay-card-previous=\{previousLine\.code\}/);
  assert.match(app, /previous=\{payMonth === monthKey\(todayISO\(\)\) \? previousSlip : null\}/);
});
