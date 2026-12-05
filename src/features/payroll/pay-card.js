/**
 * 일정 탭 급여 카드 -- 몇 월 숫자인지, 15일까지는 지난달 확정 급여 한 줄 (2026-12-05 대표: "일정 탭 위 급여랑 최종 급여 집계가
 * 다르게 표시된다는 강사가 많음").
 *
 * 다르게 보인 까닭:
 *   1. 카드는 이번 달(진행 중), 급여 집계는 15일까지 지난달(정산 중)을 연다.
 *   2. 강사 화면에는 그룹 수업료 · 간부 인센 · 메인 보너스가 없다 (대표 · 총괄만 읽는 자료).
 * 그래서 카드는 달 이름을 말하고, 지난달 최종 숫자는 **대표가 보낸 급여명세서**로 보인다 -- 명세서가 곧 급여 집계 숫자다.
 * 순수 함수다.
 */
import { settlementMonth } from "./pay-month.js";

const won = (value) => Math.round(Number(value) || 0).toLocaleString("ko-KR");
const keyOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

/** 카드 아래 지난달 줄을 둘 달. 16일부터는 없다(빈 글자). */
export function payCardPreviousMonth(today = new Date()) {
  const at = today instanceof Date ? today : new Date(String(today));
  const month = settlementMonth(at);
  return month === keyOf(at) ? "" : month;
}

/**
 * 지난달 줄.
 * @param {{ month: string, doc?: any, errorCode?: string, loading?: boolean }} previous
 * @returns {{ code: "sent" | "waiting" | "error" | "loading", text: string } | null}
 */
export function payCardPreviousLine(previous) {
  const month = String(previous?.month || "");
  const number = Number(month.slice(5, 7)) || 0;
  if (!number) return null;
  if (previous.loading) return { code: "loading", text: `${number}월 급여명세서 확인 중…` };
  if (previous.errorCode) return { code: "error", text: `${number}월 급여명세서를 읽지 못했어요 (코드 ${previous.errorCode})` };
  const slip = previous.doc?.slip;
  if (!slip) return { code: "waiting", text: `${number}월 급여는 확정 중이에요 · 명세서가 오면 여기서 최종 금액을 봐요` };
  const amount = slip.taxType === "none" ? `지급액 ₩${won(slip.gross)}` : `실수령 ₩${won(slip.net)}`;
  const answer = previous.doc.status === "agreed" ? " · 확인 완료" : previous.doc.status === "correction" ? " · 정정 요청함" : " · 명세서 보기";
  return { code: "sent", text: `${number}월 최종 급여 ${amount}${answer}` };
}
