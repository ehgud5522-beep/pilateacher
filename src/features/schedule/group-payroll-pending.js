/**
 * 그룹 급여 저장 전 입력 (2026-12-04 대표: "다른 지점 갔다가 다시 대방으로 가면 적은 칸이 사라진다").
 * 달 · 지점마다 { draft, added } 를 GroupPayrollAdmin 이 들고 있다 -- 지점 탭을 바꾸면 편집기가 새로 그려져도 남는다.
 */
export const EMPTY_PENDING = Object.freeze({ draft: Object.freeze({}), added: Object.freeze([]) });

/** 저장 전 입력을 묶는 열쇠 -- 달 · 지점. */
export const pendingKey = (month, locationId) => `${month}|${locationId}`;

/** 저장 전 입력 한 칸을 바꾼다 -- 다른 달 · 지점 칸은 그대로. update 는 값 또는 (지금 값) => 새 값. */
export function nextPending(all, key, field, update) {
  const current = all[key] || EMPTY_PENDING;
  const value = typeof update === "function" ? update(current[field]) : update;
  return { ...all, [key]: { ...current, [field]: value } };
}
