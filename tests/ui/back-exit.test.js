import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { BACK_EXIT_HINT, createBackExitGuard } from "../../src/features/ui/back-exit.js";

/* 2026-12-05 대표: "뒤로 누르면 앱이 안 꺼지게, 또 누르면 종료한다는 문구". */
test("첫 화면: 한 번 = 문구, 2초 안에 또 = 종료, 2초 넘으면 다시 문구", () => {
  let clock = 0;
  const guard = createBackExitGuard({ now: () => clock });
  assert.equal(guard.press(false), "hint");
  clock = 1500;
  assert.equal(guard.press(false), "exit");
  clock = 5000;
  assert.equal(guard.press(false), "hint");
  clock = 7500;
  assert.equal(guard.press(false), "hint", "2초가 지나면 처음부터");
});

test("열린 화면(히스토리)이 있으면 그것만 닫고, 종료 대기도 풀린다", () => {
  let clock = 0;
  const guard = createBackExitGuard({ now: () => clock });
  assert.equal(guard.press(false), "hint");
  clock = 500;
  assert.equal(guard.press(true), "back");
  clock = 900;
  assert.equal(guard.press(false), "hint", "닫은 뒤 첫 누름은 다시 문구");
});

test("강사 앱 · 회원 앱 둘 다 단다", () => {
  assert.equal(BACK_EXIT_HINT, "한 번 더 누르면 앱이 종료돼요");
  const teacher = readFileSync(new URL("../../src/main.jsx", import.meta.url), "utf8");
  const member = readFileSync(new URL("../../member/src/main.jsx", import.meta.url), "utf8");
  assert.match(teacher, /installBackExit\(CapacitorApp\)/);
  assert.match(member, /installBackExit\(CapacitorApp\)/);
});
