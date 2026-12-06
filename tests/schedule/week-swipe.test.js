import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { weekSwipeStep } from "../../src/features/schedule/week-swipe.js";

/* 2026-12-06 대표 "일정 탭에서 스케줄 옆으로 길게 드래그하면 다음 주 · 전주로". */
test("옆으로 길게 끌면 주가 넘어가고, 짧거나 세로면 그대로", () => {
  assert.equal(weekSwipeStep({ dx: -180, dy: 10, ms: 300, width: 390 }), 1, "왼쪽으로 끌면 다음 주");
  assert.equal(weekSwipeStep({ dx: 180, dy: -20, ms: 300, width: 390 }), -1, "오른쪽으로 끌면 지난주");
  assert.equal(weekSwipeStep({ dx: -60, dy: 0, ms: 200, width: 390 }), 0, "짧으면 그대로");
  assert.equal(weekSwipeStep({ dx: -120, dy: 200, ms: 300, width: 390 }), 0, "세로 스크롤 · 빈 칸 훑기는 그대로");
  assert.equal(weekSwipeStep({ dx: -200, dy: 0, ms: 2000, width: 390 }), 0, "천천히 오래 끈 것은 주 넘김이 아니다");
});

/* 2026-12-06 대표 "스케줄 옆으로 넘길 때 예민하게 반응하면 안 됨". */
test("예민하지 않게: 어중간한 밀기는 넘기지 않는다", () => {
  assert.equal(weekSwipeStep({ dx: -120, dy: 5, ms: 200, width: 390 }), 0, "120px 는 아직 짧다 (폰 폭 40% = 156px)");
  assert.equal(weekSwipeStep({ dx: -150, dy: 5, ms: 200, width: 390 }), 0, "156px 에 못 미치면 그대로");
  assert.equal(weekSwipeStep({ dx: -160, dy: 5, ms: 200, width: 390 }), 1);
  assert.equal(weekSwipeStep({ dx: -200, dy: 70, ms: 300, width: 390 }), 0, "세로로 60px 넘게 흐르면 스크롤로 본다");
  assert.equal(weekSwipeStep({ dx: -140, dy: 59, ms: 300, width: 300 }), 0, "가로가 세로의 2.5배가 안 되면 대각선");
  assert.equal(weekSwipeStep({ dx: -300, dy: 0, ms: 300, width: 1000 }), 0, "넓은 화면은 폭의 40%(400px)");
  assert.equal(weekSwipeStep({ dx: -420, dy: 0, ms: 300, width: 1000 }), 1);
  assert.equal(weekSwipeStep({ dx: -200, dy: 0, ms: 850, width: 390 }), 0, "0.8초 넘게 끈 것은 넘기지 않는다");
});

test("시간표가 스와이프를 듣는다", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /data-week-swipe className="pt-week-in h-full min-h-0" \{\.\.\.weekSwipe\}/);
  assert.match(app, /if \(dir\) step\(dir\);/);
});
