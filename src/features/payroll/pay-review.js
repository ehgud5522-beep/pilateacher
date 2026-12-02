/**
 * 강사별 정산 확인 -- 확정 · 보류 (2026-12-02 대표 "급여정산하면서 확정된 강사는 확정 버튼, 보류 버튼도").
 *
 * 달 전체 급여 확정(서버 closePayMonth)과는 다른 것이다. 대표가 강사를 한 명씩 보면서
 * "이 사람은 맞다(확정) / 아직 확인할 게 있다(보류)" 를 남기는 표시이고, 금액에는 손대지 않는다.
 * 확정할 때의 실수령(net)을 같이 남겨, 그 뒤에 조정 · 수업이 바뀌어 숫자가 달라지면 "확정 뒤 바뀜" 으로 보인다.
 *
 * 저장: organizations/{센터}/payReviews/{YYYY-MM}_{강사} (규칙 firestore.foundation.rules).
 *
 * 지점 조정 (같은 날 "지점별로 나와서 조정"): 지점 탭에서 넣은 조정은 locationId 를 단다.
 * 급여는 사람에게 한 번 나가므로 명세 합계는 지점을 가리지 않는다 -- 지점은 어디서 생긴 조정인지 보여 주는 꼬리표다.
 */

export const PAY_REVIEW = Object.freeze({ OPEN: "open", CONFIRMED: "confirmed", HELD: "held" });
export const PAY_REVIEW_REASON_MAX = 100;

const text = (value) => String(value ?? "").trim();

export const payReviewId = (month, instructorId) => `${text(month)}_${text(instructorId)}`;

/**
 * 그 강사의 확인 상태 → 칩.
 * @param {any[]} reviews 그 달 payReviews
 * @param {string} instructorId 화면 줄의 강사 (계정을 바꾼 강사는 합친 id)
 * @param {{ net?: number|null, canonicalInstructorId?: (id: string) => string }} [options]
 */
export function payReviewOf(reviews, instructorId, { net = null, canonicalInstructorId = (id) => id } = {}) {
  const key = text(instructorId);
  const found = (reviews || []).find((item) => text(canonicalInstructorId(text(item?.instructorId))) === key || text(item?.instructorId) === key);
  const status = text(found?.status);
  const reason = text(found?.reason);
  if (status === PAY_REVIEW.HELD) return { code: "held", label: "보류", tone: "warn", reason, review: found };
  if (status === PAY_REVIEW.CONFIRMED) {
    const savedNet = Number.isInteger(found?.net) ? found.net : null;
    if (savedNet !== null && Number.isFinite(Number(net)) && net !== null && Math.round(Number(net)) !== savedNet) {
      return { code: "changed", label: "확정 뒤 바뀜", tone: "warn", reason, savedNet, review: found };
    }
    return { code: "confirmed", label: "확정", tone: "good", reason, savedNet, review: found };
  }
  return { code: "open", label: "미확인", tone: "muted", reason: "", review: found || null };
}

/** 확정 · 보류 · 미확인 · 확정 뒤 바뀜 수. */
export function payReviewCounts(views) {
  const counts = { confirmed: 0, held: 0, open: 0, changed: 0 };
  for (const view of views || []) counts[view?.code in counts ? view.code : "open"] += 1;
  return counts;
}

/** 저장할 문서 (규칙 payReviews 와 같은 모양, 시각 · 사람은 저장소가 붙인다). */
export function payReviewDoc({ organizationId, month, instructorId, status, reason = "", net = null }) {
  if (!Object.values(PAY_REVIEW).includes(status)) throw new Error(`pay_review_status_invalid:${status}`);
  const doc = { organizationId: text(organizationId), month: text(month), instructorId: text(instructorId), status };
  const why = text(reason).slice(0, PAY_REVIEW_REASON_MAX);
  if (why) doc.reason = why;
  if (status === PAY_REVIEW.CONFIRMED && Number.isFinite(Number(net)) && net !== null) doc.net = Math.round(Number(net));
  return doc;
}

/** 지점 탭: 그 지점에서 넣은 조정만. */
export function adjustmentsAtLocation(adjustments, locationId) {
  const key = text(locationId);
  return (adjustments || []).filter((item) => text(item?.locationId) === key);
}

/** 조정 줄 이름 -- 지점에서 넣은 것은 지점 이름을 앞에 붙인다. */
export function adjustmentLabel(item, nameOfLocation = (id) => id) {
  const location = text(item?.locationId);
  const reason = text(item?.reason);
  return location ? `조정 · ${nameOfLocation(location)} · ${reason}` : `조정 · ${reason}`;
}
