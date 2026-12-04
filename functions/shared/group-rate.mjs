/**
 * 그룹 급여의 풀방금액은 **그 달 말일 기준** (2026-12-01 대표).
 *
 * 그룹 수업 수는 달이 끝난 뒤(다음 달 1일 쯤) 넣는다. 전에는 저장하는 순간의 풀방금액을 박았다 --
 * 12월 1일에 풀방금액을 올리고 11월 수를 넣으면 11월이 새 금액으로 계산됐다.
 * 이제 그 달이 끝난 뒤에 바뀐 기록(rateHistory)이 있으면 그 바뀌기 전 금액이 그 달 금액이다.
 *
 * 기록이 없으면 판단할 근거가 없으니 전처럼 (이미 저장한 줄의 금액 → 지금 금액). 기록은 풀방금액을 바꿀 때마다
 * 같은 배치로 남는다(instructor-repository setInstructorFullRoomRate) -- 기록이 없으면 그 달 뒤로 바뀐 적이 없다는 뜻이다.
 * 서버(group-payroll.js)와 화면(GroupPayrollAdmin)이 이 함수 하나를 쓴다.
 */

import { DEPUTY_GROUP_FULL_RATE, isDeputyDirectorInMonth } from "./deputy-director.mjs";

const KST_MS = 9 * 3600000;

/** "YYYY-MM" 이 끝나는 순간 = 다음 달 1일 0시 (한국 시각). */
export function monthEndInstant(month) {
  const [year, value] = String(month).split("-").map(Number);
  return new Date(Date.UTC(year, value, 1) - KST_MS);
}

const millisOf = (value) => {
  if (!value) return NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (typeof value?.seconds === "number") return value.seconds * 1000;
  if (typeof value?._seconds === "number") return value._seconds * 1000;
  return new Date(value).getTime();
};
const rate = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);

/**
 * 그 달이 끝난 뒤 처음 바뀐 풀방금액 기록의 "바뀌기 전" 금액. 그런 기록이 없으면 null.
 * @param {Array<{ previousRate?: number | null, newRate?: number, effectiveFrom?: any }>} history  그 강사의 rateHistory (부원장 기록 섞여도 된다)
 * @param {string} month
 * @returns {number | null}  0 = 그때는 풀방금액이 없었다
 */
export function rateBeforeChangeAfter(history, month) {
  const end = monthEndInstant(month).getTime();
  const later = (Array.isArray(history) ? history : [])
    .filter((entry) => Number.isInteger(entry?.newRate) && millisOf(entry.effectiveFrom) >= end)
    .sort((left, right) => millisOf(left.effectiveFrom) - millisOf(right.effectiveFrom));
  if (!later.length) return null;
  return rate(later[0].previousRate);
}

/**
 * 그 달 그룹 급여에 쓸 풀방금액.
 * 그 달에 부원장이면 풀방금액과 상관없이 25,000원 고정 (2026-12-04 대표 "2.5 고정", deputy-director.mjs).
 * @param {{ month: string, history?: any[], storedRate?: number, currentRate?: number, membership?: any }} input
 */
export function groupFullRateForMonth({ month, history = [], storedRate = 0, currentRate = 0, membership = null }) {
  if (isDeputyDirectorInMonth(membership, month)) return DEPUTY_GROUP_FULL_RATE;
  const before = rateBeforeChangeAfter(history, month);
  if (before !== null) return before;
  return rate(storedRate) || rate(currentRate);
}
