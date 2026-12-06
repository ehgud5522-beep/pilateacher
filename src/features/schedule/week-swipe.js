/* 일정 탭 시간표를 옆으로 길게 끌면 다음 주 · 지난주 (2026-12-06 대표).
   세로 스크롤 · 빈 칸 세로로 훑어 일정 잡기와 부딪히지 않게 -- 가로로 충분히 길고(90px), 세로보다 확실히 가로일 때만.
   왼쪽으로 끌면(손가락이 왼쪽으로) 다음 주, 오른쪽으로 끌면 지난주. */
export const WEEK_SWIPE_MIN_PX = 90;
export const WEEK_SWIPE_MAX_MS = 900;
export function weekSwipeStep({ dx = 0, dy = 0, ms = 0 } = {}) {
  const x = Number(dx) || 0;
  const y = Number(dy) || 0;
  if (Math.abs(x) < WEEK_SWIPE_MIN_PX) return 0;
  if (Math.abs(x) < Math.abs(y) * 1.8) return 0;
  if (Number(ms) > WEEK_SWIPE_MAX_MS) return 0;
  return x < 0 ? 1 : -1;
}
