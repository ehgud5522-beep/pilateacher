/**
 * 부원장 -- **적용 시작 달**과 **그룹 풀방 단가 고정** (2026-12-04 대표).
 *
 * ── 시작 달 (deputyDirectorFrom, "YYYY-MM") ──
 * 대표: "주은은 부원장인데 12월부터 부원장으로 적용, 11월까지는 일반강사처럼 적용해야 함".
 * isDeputyDirector 는 "지금 부원장인가" 하나뿐이라, 12월에 지정해도 11월 수업을 12월 초에 확정하면 그 회차가 5:5 로
 * 박혔다 (원장은 append-only 라 되돌릴 수 없다). 그래서 수업이 **일어난 달**이 시작 달 전이면 일반 강사로 본다.
 * 시작 달이 없으면 전처럼 언제나 부원장이다 -- 이미 지정된 부원장의 급여는 그대로다.
 *
 * ── 그룹 풀방 단가 2.5만원 고정 ──
 * 대표: "부원장 그룹단가 입력하는 칸이 없다고 함, 만들어줘, 2.5 고정이야".
 * 그룹 급여의 풀방 단가는 강사 관리의 풀방금액(만원 단위 칸)이다 (group-payroll.js). 부원장은 1:1 이 5:5 라 그 칸을
 * 숨겨 왔고, 그래서 그룹 급여에서 부원장 줄이 "단가 미설정" 이 됐다. 부원장인 달은 풀방금액 대신 25,000원으로 고정한다.
 * 빈방 단가(25,000)는 모두 같다.
 */

/** 부원장 그룹 수업 풀방 1회 단가 (원). "2.5 고정" = 2.5만원. */
export const DEPUTY_GROUP_FULL_RATE = 25000;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const KST_MS = 9 * 3600000;

/** "YYYY-MM" 이면 그대로, 아니면 "". */
export function deputyDirectorFromOf(membership) {
  const value = String(membership?.deputyDirectorFrom ?? "");
  return MONTH.test(value) ? value : "";
}

/** 그 순간의 달 (한국 시각) "YYYY-MM". */
export function kstMonthOf(when) {
  const at = when instanceof Date ? when : new Date(when);
  if (!Number.isFinite(at.getTime())) return "";
  const kst = new Date(at.getTime() + KST_MS);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * 그 달에 부원장으로 계산하는가.
 * @param {{ isDeputyDirector?: boolean, deputyDirectorFrom?: string } | null | undefined} membership
 * @param {string} month "YYYY-MM"
 */
export function isDeputyDirectorInMonth(membership, month) {
  if (membership?.isDeputyDirector !== true) return false;
  const from = deputyDirectorFromOf(membership);
  if (!from) return true;
  return MONTH.test(String(month)) ? String(month) >= from : true;
}

/** 그 시각(수업이 일어난 때)에 부원장으로 계산하는가. */
export function isDeputyDirectorAt(membership, when) {
  const month = kstMonthOf(when);
  return isDeputyDirectorInMonth(membership, month || "");
}
