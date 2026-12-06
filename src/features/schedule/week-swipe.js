/* 일정 탭 시간표를 옆으로 길게 끌면 다음 주 · 지난주 (2026-12-06 대표).
   왼쪽으로 끌면(손가락이 왼쪽으로) 다음 주, 오른쪽으로 끌면 지난주.

   예민하면 안 된다 (2026-12-06 대표 "스케줄 옆으로 넘길 때 예민하게 반응하면 안 됨").
   세로로 스크롤하다 손이 옆으로 조금 흘러도, 수업 카드를 누르다 살짝 밀려도 주가 넘어가면
   보던 자리를 잃는다. 그래서 전부 맞아야 넘긴다:
   - 가로로 화면 폭의 40% 이상, 그리고 최소 140px
   - 세로로는 60px 안에서, 가로가 세로의 2.5배 이상 (확실히 옆으로)
   - 0.8초 안에 (천천히 끄는 것은 넘김이 아니다) */
export const WEEK_SWIPE_MIN_PX = 140;
export const WEEK_SWIPE_MIN_WIDTH_RATIO = 0.4;
export const WEEK_SWIPE_MAX_DY = 60;
export const WEEK_SWIPE_MIN_RATIO = 2.5;
export const WEEK_SWIPE_MAX_MS = 800;
export function weekSwipeStep({ dx = 0, dy = 0, ms = 0, width = 0 } = {}) {
  const x = Number(dx) || 0;
  const y = Number(dy) || 0;
  const need = Math.max(WEEK_SWIPE_MIN_PX, (Number(width) || 0) * WEEK_SWIPE_MIN_WIDTH_RATIO);
  if (Math.abs(x) < need) return 0;
  if (Math.abs(y) > WEEK_SWIPE_MAX_DY) return 0;
  if (Math.abs(x) < Math.abs(y) * WEEK_SWIPE_MIN_RATIO) return 0;
  if (Number(ms) > WEEK_SWIPE_MAX_MS) return 0;
  return x < 0 ? 1 : -1;
}
