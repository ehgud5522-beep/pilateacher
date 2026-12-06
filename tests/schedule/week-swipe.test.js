import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { weekSwipeStep } from "../../src/features/schedule/week-swipe.js";

/* 2026-12-06 대표 "일정 탭에서 스케줄 옆으로 길게 드래그하면 다음 주 · 전주로". */
test("옆으로 길게 끌면 주가 넘어가고, 짧거나 세로면 그대로", () => {
  assert.equal(weekSwipeStep({ dx: -140, dy: 10, ms: 300 }), 1, "왼쪽으로 끌면 다음 주");
  assert.equal(weekSwipeStep({ dx: 150, dy: -20, ms: 300 }), -1, "오른쪽으로 끌면 지난주");
  assert.equal(weekSwipeStep({ dx: -60, dy: 0, ms: 200 }), 0, "짧으면 그대로");
  assert.equal(weekSwipeStep({ dx: -120, dy: 200, ms: 300 }), 0, "세로 스크롤 · 빈 칸 훑기는 그대로");
  assert.equal(weekSwipeStep({ dx: -200, dy: 0, ms: 2000 }), 0, "천천히 오래 끈 것은 주 넘김이 아니다");
});

test("시간표가 스와이프를 듣는다", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /data-week-swipe className="pt-week-in h-full min-h-0" \{\.\.\.weekSwipe\}/);
  assert.match(app, /if \(dir\) step\(dir\);/);
});
