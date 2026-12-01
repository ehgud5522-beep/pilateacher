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
