/** 정산 모드 체크 (2026-12-02 대표: 세션지와 화면을 회원 한 명씩 대조, 전체 해제). */
import assert from "node:assert/strict";
import test from "node:test";
import { SETTLE_CHECK_KEEP_MS, loadSettleChecks, saveSettleChecks, settleCheckCount, settleCheckKey, toggleSettleCheck } from "../../src/features/payroll/settle-checks.js";

const memoryStore = () => {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null), setItem: (key, value) => map.set(key, String(value)), removeItem: (key) => map.delete(key),
    key: (index) => [...map.keys()][index] ?? null, get length() { return map.size; },
  };
};

test("체크 · 해제 · 저장 · 다시 읽기 · 센터 · 달 · 강사마다 따로", () => {
  const store = memoryStore();
  const key = settleCheckKey({ organizationId: "o", month: "2026-11", instructorId: "t" });
  let checked = toggleSettleCheck(new Set(), "c1|p1|25000");
  checked = toggleSettleCheck(checked, "c2|p2|31000");
  checked = toggleSettleCheck(checked, "c1|p1|25000");
  assert.deepEqual([...checked], ["c2|p2|31000"]);
  assert.equal(saveSettleChecks(key, checked, store), true);
  assert.deepEqual([...loadSettleChecks(key, store)], ["c2|p2|31000"]);
  assert.deepEqual([...loadSettleChecks(settleCheckKey({ organizationId: "o", month: "2026-10", instructorId: "t" }), store)], [], "다른 달은 따로");
  saveSettleChecks(key, new Set(), store);
  assert.deepEqual([...loadSettleChecks(key, store)], [], "전체 해제는 지운다");
});

test("확인 수는 지금 있는 줄만 · 저장이 막히면 false · 깨진 값은 빈 목록 · 오래된 달은 지운다", () => {
  assert.deepEqual(settleCheckCount(new Set(["a", "gone"]), ["a", "b", "c"]), { done: 1, total: 3 });
  const blocked = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
  assert.equal(saveSettleChecks("k", new Set(["a"]), blocked), false);
  assert.deepEqual([...loadSettleChecks("k", blocked)], []);
  assert.equal(saveSettleChecks("k", new Set(["a"]), null), false);
  const store = memoryStore();
  store.setItem("k", "{깨짐");
  assert.deepEqual([...loadSettleChecks("k", store)], []);
  const old = settleCheckKey({ organizationId: "o", month: "2026-01", instructorId: "t" });
  saveSettleChecks(old, new Set(["a"]), store, 0);
  saveSettleChecks(settleCheckKey({ organizationId: "o", month: "2026-11", instructorId: "t" }), new Set(["b"]), store, SETTLE_CHECK_KEEP_MS + 1000);
  assert.deepEqual([...loadSettleChecks(old, store)], [], "120일 넘은 체크는 지운다");
});
