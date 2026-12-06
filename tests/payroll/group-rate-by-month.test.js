/* 2026-12-01 대표: "풀방비가 오른 강사가 11월에 급여정산하고 12월에 바꿔야 하는데, 12월 1일에 그룹 수업 수 입력하면
   11월 단가가 아니라 12월 단가가 적용됨". 그룹 급여의 풀방금액은 그 달 말일 기준 (functions/shared/group-rate.mjs). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { groupFullRateForMonth, monthEndInstant, rateBeforeChangeAfter } from "../../functions/shared/group-rate.mjs";

const raise = (previousRate, newRate, iso) => ({ previousRate, newRate, effectiveFrom: new Date(iso) });

test("a month ends at the next month's 1st 00:00 in Korea", () => {
  assert.equal(monthEndInstant("2026-11").toISOString(), "2026-11-30T15:00:00.000Z");
  assert.equal(monthEndInstant("2026-12").toISOString(), "2026-12-31T15:00:00.000Z");
});

test("the rate in force on the month's last day wins, whenever the counts are saved", () => {
  const history = [raise(45000, 50000, "2026-12-01T01:00:00Z")];
  assert.equal(groupFullRateForMonth({ month: "2026-11", history, storedRate: 50000, currentRate: 50000 }), 45000);
  assert.equal(groupFullRateForMonth({ month: "2026-12", history, storedRate: 0, currentRate: 50000 }), 50000);
  // 두 번 올랐으면 그 달 뒤 첫 기록의 "바뀌기 전".
  const twice = [raise(50000, 55000, "2027-01-02T00:00:00Z"), raise(45000, 50000, "2026-12-01T01:00:00Z")];
  assert.equal(rateBeforeChangeAfter(twice, "2026-11"), 45000);
  assert.equal(rateBeforeChangeAfter(twice, "2026-12"), 50000);
  // 부원장 기록(newRate 없음)은 금액 기록이 아니다.
  assert.equal(rateBeforeChangeAfter([{ newDeputyDirector: true, effectiveFrom: new Date("2026-12-02T00:00:00Z") }], "2026-11"), null);
  // 기록이 없으면 전처럼: 저장된 금액 → 지금 금액.
  assert.equal(groupFullRateForMonth({ month: "2026-11", storedRate: 40000, currentRate: 45000 }), 40000);
  assert.equal(groupFullRateForMonth({ month: "2026-11", currentRate: 45000 }), 45000);
});

test("the editor shows the month rate and re-saves rows stored at another rate", async () => {
  const source = await readFile(new URL("../../src/features/schedule/GroupPayrollAdmin.jsx", import.meta.url), "utf8");
  assert.match(source, /record\?\.monthRates\?\.\[instructorId\]/);
  assert.match(source, /changed: staleRate \|\|/);
  assert.match(source, /data-group-rate-stale/);
  assert.match(source, /말일 기준/);
});

test("박문형: raised inside November by mistake, put back 'from last month', then raised for December (2026-12-04)", () => {
  /* 11월 25일에 3.0 → 3.1 (11월 안이라 11월 말일 = 3.1). 12월 4일 3.1 → 3.0 "지난달(11월)부터", 이어서 3.0 → 3.1 이번 달. */
  const history = [
    raise(30000, 31000, "2026-11-25T03:00:00Z"),
    { ...raise(31000, 30000, "2026-12-04T06:00:00Z"), effectiveMonth: "2026-11" },
    raise(30000, 31000, "2026-12-04T06:01:00Z"),
  ];
  assert.equal(groupFullRateForMonth({ month: "2026-11", history, storedRate: 31000, currentRate: 31000 }), 30000);
  assert.equal(groupFullRateForMonth({ month: "2026-12", history, currentRate: 31000 }), 31000);
  assert.equal(groupFullRateForMonth({ month: "2026-10", history, currentRate: 31000 }), 30000);
  // 되돌리기만 하고 "지난달부터" 를 안 고르면 전처럼 11월은 3.1 -- 그래서 고르는 칸이 필요했다.
  const plain = [raise(30000, 31000, "2026-11-25T03:00:00Z"), raise(31000, 30000, "2026-12-04T06:00:00Z"), raise(30000, 31000, "2026-12-04T06:01:00Z")];
  assert.equal(groupFullRateForMonth({ month: "2026-11", history: plain, storedRate: 31000, currentRate: 31000 }), 31000);
});

test("the editor offers 'from last month' when the rate changes", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /data-rate-month/);
  assert.match(app, /effectiveMonth: draft\.rateMonth/);
});

/* 2026-12-06 지은 매니저 11월 대방점: 12월에 풀방금액을 처음 넣은 강사는 11월이 0원으로 잡혀 서버가 저장을 거절했고,
   화면은 지금 금액(3만 원)을 보여 줬다. 처음 넣은 금액은 "바꿈" 이 아니다 -- 그 달에도 그 금액, 화면과 서버가 같은 값. */
test("a rate entered for the first time after the month counts for that month too", () => {
  const first = [raise(null, 30000, "2026-12-03T02:00:00Z")];
  assert.equal(rateBeforeChangeAfter(first, "2026-11"), 30000);
  assert.equal(groupFullRateForMonth({ month: "2026-11", history: first, currentRate: 30000 }), 30000);
  assert.equal(groupFullRateForMonth({ month: "2026-11", history: [raise(0, 30000, "2026-12-03T02:00:00Z")], currentRate: 30000 }), 30000);
  // 첫 입력 뒤 다시 바꾼 것은 그대로 말일 기준: 12월에 처음 3.0, 1월에 3.2 → 11월 · 12월 3.0.
  const later = [raise(null, 30000, "2026-12-03T02:00:00Z"), raise(30000, 32000, "2027-01-02T00:00:00Z")];
  assert.equal(groupFullRateForMonth({ month: "2026-11", history: later, currentRate: 32000 }), 30000);
  assert.equal(groupFullRateForMonth({ month: "2026-12", history: later, currentRate: 32000 }), 30000);
  // 진짜로 바뀐 것은 전처럼 바뀌기 전 금액.
  assert.equal(groupFullRateForMonth({ month: "2026-11", history: [raise(30000, 33000, "2026-12-01T01:00:00Z")], currentRate: 33000 }), 30000);
});
