/** 일정 탭 옆으로 끌어 주 넘기기 -- 끈적하게 (2026-12-06 · 2026-12-08 대표 "바로 안 넘어감, 몇 번 해야 넘어감"). */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { weekSwipeAxis, weekSwipeCommit, weekSwipeOffset } from "../../src/features/schedule/week-swipe.js";

test("방향: 처음 12px 은 모름, 가로가 확실하면 옆, 아니면 위아래", () => {
  assert.equal(weekSwipeAxis({ dx: 8, dy: 3 }), null);
  assert.equal(weekSwipeAxis({ dx: -20, dy: 5 }), "x");
  assert.equal(weekSwipeAxis({ dx: 14, dy: 12 }), "y", "비스듬하면 스크롤");
  assert.equal(weekSwipeAxis({ dx: 3, dy: 30 }), "y");
});

test("손을 떼면: 폭의 18%(최소 56px) 넘게 끌었거나 빠르게 튕기면 넘긴다", () => {
  assert.equal(weekSwipeCommit({ dx: -80, ms: 600, width: 390 }), 1, "390 폭에서 70px 넘게 = 다음 주");
  assert.equal(weekSwipeCommit({ dx: 80, ms: 600, width: 390 }), -1, "오른쪽 = 지난주");
  assert.equal(weekSwipeCommit({ dx: -60, ms: 600, width: 390 }), 0, "천천히 조금은 제자리");
  assert.equal(weekSwipeCommit({ dx: -40, ms: 60, width: 390 }), 1, "짧아도 빠르게 튕기면 넘김");
  assert.equal(weekSwipeCommit({ dx: -20, ms: 20, width: 390 }), 0, "30px 안은 튕김도 아님 (카드 누르다 밀림)");
  assert.equal(weekSwipeCommit({ dx: -150, ms: 3000, width: 390 }), 1, "천천히 길게 끌어도 넘긴다 -- 시간 제한 없음");
  assert.equal(weekSwipeCommit({ dx: -150, ms: 600, width: 1000 }), 0, "넓은 화면은 180px");
});

test("따라가는 거리는 폭의 절반까지", () => {
  assert.equal(weekSwipeOffset({ dx: -100, width: 390 }), -100);
  assert.equal(weekSwipeOffset({ dx: -300, width: 390 }), -195);
  assert.equal(weekSwipeOffset({ dx: 500, width: 390 }), 195);
});

test("시간표가 손가락을 따라오고, 위아래로 정해지면 따라오지 않는다", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /data-week-swipe className="pt-week-in h-full min-h-0" ref=\{weekPaneRef\} \{\.\.\.weekSwipe\}/);
  assert.match(app, /if \(begin\.axis === "x"\) paneMove\(weekSwipeOffset/);
  assert.match(app, /if \(begin\.axis !== "x"\) \{ paneMove\(0, false\); return; \}/);
  assert.match(app, /if \(dir\) \{ paneMove\(0, false\); step\(dir\); \} else paneMove\(0, true\);/);
});
