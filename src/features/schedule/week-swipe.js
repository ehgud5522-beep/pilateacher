/* 일정 탭 시간표를 옆으로 끌면 다음 주 · 지난주 (2026-12-06 대표).
   왼쪽으로 끌면(손가락이 왼쪽으로) 다음 주, 오른쪽으로 끌면 지난주.

   2026-12-08 대표 "바로 안 넘어감 -- 끈적하게 넘어가게, 몇 번 손으로 해야 넘어감":
   12-06 판(폭 40% · 최소 140px · 0.8초 안 · 세로 60px 안)은 손을 뗄 때 한 번만 판정해서, 조금 모자라면 아무 일도 없었다.
   이제 시간표가 손가락을 따라 움직이고(끈적하게), 손을 떼면 넘기거나 제자리로 돌아간다.
   - 방향 정하기(weekSwipeAxis): 처음 12px 안에서 가로가 세로의 1.3배를 넘으면 "옆", 세로가 더 크면 "위아래" --
     한 번 위아래로 정해지면 그 손짓 동안 시간표는 따라오지 않는다. 세로 스크롤 중 손이 흘러도 주가 넘어가지 않는다.
   - 넘기기(weekSwipeCommit): 폭의 18%(최소 56px) 넘게 끌었거나, 빠르게 튕겼으면(0.5px/ms, 30px 이상) 넘긴다.
   - 따라가는 거리(weekSwipeOffset): 끈 만큼 그대로, 폭의 절반까지만. */
export const WEEK_SWIPE_LOCK_PX = 12;
export const WEEK_SWIPE_AXIS_RATIO = 1.3;
export const WEEK_SWIPE_COMMIT_RATIO = 0.18;
export const WEEK_SWIPE_COMMIT_MIN_PX = 56;
export const WEEK_SWIPE_FLICK_SPEED = 0.5;
export const WEEK_SWIPE_FLICK_MIN_PX = 30;

/** @returns {"x"|"y"|null} null 이면 아직 모름(더 움직여 봐야 함). */
export function weekSwipeAxis({ dx = 0, dy = 0 } = {}) {
  const x = Math.abs(Number(dx) || 0);
  const y = Math.abs(Number(dy) || 0);
  if (Math.max(x, y) < WEEK_SWIPE_LOCK_PX) return null;
  return x > y * WEEK_SWIPE_AXIS_RATIO ? "x" : "y";
}

/** 손을 뗐을 때: 1 다음 주 · -1 지난주 · 0 제자리. */
export function weekSwipeCommit({ dx = 0, ms = 0, width = 0 } = {}) {
  const x = Number(dx) || 0;
  const distance = Math.abs(x);
  const need = Math.max(WEEK_SWIPE_COMMIT_MIN_PX, (Number(width) || 0) * WEEK_SWIPE_COMMIT_RATIO);
  const speed = distance / Math.max(1, Number(ms) || 0);
  const go = distance >= need || (distance >= WEEK_SWIPE_FLICK_MIN_PX && speed >= WEEK_SWIPE_FLICK_SPEED);
  if (!go) return 0;
  return x < 0 ? 1 : -1;
}

/** 끄는 동안 시간표를 옮길 거리 (px). 폭의 절반까지. */
export function weekSwipeOffset({ dx = 0, width = 0 } = {}) {
  const limit = Math.max(80, (Number(width) || 0) * 0.5);
  return Math.max(-limit, Math.min(limit, Number(dx) || 0));
}
