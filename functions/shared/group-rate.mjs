/**
 * 그룹 급여의 풀방금액은 **그 달 말일 기준** (2026-12-01 대표). 2026-12-04 부터는 바꿀 때 고른 적용 달도 본다 (아래 effectiveMonth).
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

/* ── 적용 달 (effectiveMonth, 2026-12-04 대표) ──
   박문형: 11월 안에 3.0 → 3.1 로 올려서 11월 그룹이 3.1. 12월에 3.0 으로 되돌려도 그 기록은 "12월에 3.1→3.0" 이라
   11월 말일 = 3.1 로 읽혀 바뀌지 않았다. 그래서 풀방금액을 바꿀 때 "지난달부터 적용" 을 고를 수 있다 -- 기록에 effectiveMonth.
   기록 하나의 적용 달 = effectiveMonth (있으면) / 없으면 기록된 때의 달 (한국 시각) -- 전과 같다.
   그 달 금액 = 적용 달이 그 달 이하인 기록 중 **가장 나중에 남긴 것**의 새 금액. 그런 기록이 없으면 가장 먼저 남긴 기록의 "바뀌기 전".
   그 달 뒤로 적용되는 기록이 하나도 없으면 판단할 근거가 없으니 전처럼 (저장된 금액 → 지금 금액). */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthOfInstant = (ms) => {
  const kst = new Date(ms + KST_MS);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}`;
};
/** 기록 하나가 적용되는 달 "YYYY-MM". 알 수 없으면 "". */
export function rateEntryMonth(entry) {
  const chosen = String(entry?.effectiveMonth ?? "");
  if (MONTH.test(chosen)) return chosen;
  const ms = millisOf(entry?.effectiveFrom);
  return Number.isFinite(ms) ? monthOfInstant(ms) : "";
}

/**
 * 그 달의 풀방금액을 기록으로 정한다. 그 달 뒤로 적용되는 기록이 없으면 null.
 * @param {Array<{ previousRate?: number | null, newRate?: number, effectiveFrom?: any, effectiveMonth?: string }>} history  그 강사의 rateHistory 전부 (부원장 기록 섞여도 된다)
 * @param {string} month
 * @returns {number | null}  null = 기록으로 정할 수 없음 (처음 넣은 금액 포함)
 */
export function rateBeforeChangeAfter(history, month) {
  const entries = (Array.isArray(history) ? history : [])
    .filter((entry) => Number.isInteger(entry?.newRate) && rateEntryMonth(entry))
    .map((entry, index) => ({ entry, index, at: millisOf(entry.effectiveFrom) }))
    .sort((left, right) => ((left.at || 0) - (right.at || 0)) || (left.index - right.index));
  if (!entries.some(({ entry }) => rateEntryMonth(entry) > month)) return null;
  const applied = entries.filter(({ entry }) => rateEntryMonth(entry) <= month);
  if (applied.length) return rate(applied[applied.length - 1].entry.newRate);
  /* 처음 넣은 풀방금액 (2026-12-06 대표 "일단 일치는 해야 하잖아"). 바뀌기 전 금액이 없으면 그 기록은 "바꿈" 이 아니라
     앱에 처음 적은 것이다 -- 그 강사는 그 달에도 그 단가로 수업했다. 전에는 0 을 돌려줘 서버가 저장을 거절했고
     (group_payroll_rate), 화면은 0 을 "모름" 으로 보고 지금 금액을 보여 줘 둘이 어긋났다 (지은 매니저 11월 대방점).
     이제 처음 적은 금액을 그 전 달에도 쓴다. 처음 적은 뒤 다시 바꾼 것은 전처럼 말일 기준이다. */
  const before = rate(entries[0].entry.previousRate);
  return before || rate(entries[0].entry.newRate) || null;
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
