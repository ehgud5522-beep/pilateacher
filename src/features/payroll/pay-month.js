/**
 * 급여 화면이 처음 여는 달 (2026-12-02 대표: "급여 집계 · 그룹수업에 들어갈 때마다 12월이 떠서 헷갈림, 11월을 계속 봐야 함").
 *
 * 급여는 다음 달 15일에 나간다 -- 1일~15일에 하는 일은 거의 전부 **지난달** 정산이다. 그래서
 *   1. 이번에 앱을 켠 뒤 대표가 고른 달이 있으면 그 달 (급여 집계 ↔ 그룹수업을 오가도 같은 달)
 *   2. 없으면 15일까지는 지난달, 16일부터는 이번 달
 * 고른 달은 이 기기(브라우저)에 하루만 남긴다 -- PC 웹에서 급여 집계와 그룹수업을 다른 탭으로 열거나 새로고침해도 같은 달,
 * 다음 날부터는 2번 규칙으로 돌아간다(한 달 뒤에도 11월에 머물지 않게). (2026-12-02 대표 "웹에서 하는 게 편함")
 */
export const PAY_MONTH_SWITCH_DAY = 15;
const KEY = "pilateacher.payMonth";
export const PAY_MONTH_MEMORY_MS = 24 * 60 * 60 * 1000;
const valid = (month) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ""));
const keyOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

/** 날짜만으로 고른 달. */
export function settlementMonth(today = new Date()) {
  const at = today instanceof Date ? today : new Date(String(today));
  if (at.getDate() <= PAY_MONTH_SWITCH_DAY) return keyOf(new Date(at.getFullYear(), at.getMonth() - 1, 1));
  return keyOf(at);
}

const storage = () => {
  try { return globalThis.localStorage || null; } catch { return null; }
};

/** 처음 여는 달: 하루 안에 고른 달(이번 달보다 늦지 않은 것) → 없으면 settlementMonth. */
export function initialPayMonth(today = new Date(), store = storage()) {
  const at = today instanceof Date ? today : new Date(String(today));
  const current = keyOf(at);
  let remembered = null;
  try { remembered = JSON.parse(String(store?.getItem(KEY) || "null")); } catch { remembered = null; }
  const month = String(remembered?.month || "");
  const savedAt = Number(remembered?.savedAt) || 0;
  const fresh = savedAt > 0 && at.getTime() - savedAt >= 0 && at.getTime() - savedAt < PAY_MONTH_MEMORY_MS;
  if (fresh && valid(month) && month <= current) return month;
  return settlementMonth(at);
}

/** 대표가 달을 바꾸면 기억한다. 저장이 막힌 브라우저(사생활 보호)에서는 조용히 넘어간다 -- 화면은 그대로 동작. */
export function rememberPayMonth(month, store = storage(), now = new Date()) {
  if (!valid(month)) return;
  try { store?.setItem(KEY, JSON.stringify({ month: String(month), savedAt: now.getTime() })); } catch { /* 저장 못 해도 지금 화면은 그 달을 보고 있다 */ }
}
