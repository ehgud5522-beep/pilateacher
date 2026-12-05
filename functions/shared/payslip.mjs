/**
 * 급여명세서 보내기 · 강사 확인 · 정정 요청 (2026-12-05 대표: "확정 누른 다음에 해당 강사에게 급여명세서 보내 주고 싶음,
 * 깔끔하게 정리된 상태로. 강사가 보고 모두 맞음 or 정정 요청(사유 적게). 급여 정정 요청 탭 칸도 따로").
 *
 * 문서: organizations/{센터}/payslips/{YYYY-MM}_{강사}
 *   대표 · 총괄이 강사별 [확정](payReviews confirmed) 뒤에 보낸다 -- 보낼 때의 명세를 **깔끔한 줄**로 굳혀 둔다(slip).
 *   강사는 자기 것만 읽고, status 를 agreed(모두 맞아요) 또는 correction(정정 요청 + 사유)로만 바꾼다.
 *   고친 뒤 다시 보내면 revision 이 올라가고 답은 지워진다(덮어쓴다).
 * 알림: 서버 트리거(functions/src/payslip-notify.js)가 보낼 때 강사 알림함 · 푸시, 정정 요청이면 대표 · 총괄 알림함.
 * 화면 · 서버 · 규칙(firestore.foundation.rules payslips)이 이 파일의 이름 · 한도를 같이 쓴다.
 */
import { isCanceled, paydayOf, payPeriodLabel, NET_LABELS, TAX_TYPE } from "./pay-statement.mjs";

const text = (value) => String(value ?? "").trim();
const int = (value) => Math.round(Number(value) || 0);

export const PAYSLIP_STATUS = Object.freeze({ SENT: "sent", AGREED: "agreed", CORRECTION: "correction" });
export const PAYSLIP_REASON_MAX = 300;
export const PAYSLIP_MAX_BRANCHES = 10;
export const PAYSLIP_MAX_LINES = 40;
export const PAYSLIP_INBOX_KIND = Object.freeze({ SENT: "payslip_sent", CORRECTION: "payslip_correction" });

export const payslipId = (month, instructorId) => `${text(month)}_${text(instructorId)}`;

const adjustLabel = (item, nameOfLocation) => {
  const location = text(item?.locationId);
  const reason = text(item?.reason);
  return location ? `조정 · ${nameOfLocation(location) || location} · ${reason}` : `조정 · ${reason}`;
};

/**
 * 급여 명세(branchPayStatementsOf 또는 확정 스냅샷에서 되살린 것) → 강사에게 보낼 깔끔한 명세.
 * 0 원 줄은 뺀다. 취소한 조정은 뺀다(강사에게는 결과만).
 */
export function payslipOf({ statement, month, nameOfLocation = (id) => id }) {
  if (!statement) return null;
  const taxType = statement.taxType === TAX_TYPE.NONE ? TAX_TYPE.NONE : TAX_TYPE.FREELANCE;
  const line = (label, amount, note = "") => (int(amount) ? { label, amount: int(amount), ...(note ? { note } : {}) } : null);
  const adjustLines = (items) => (items || []).filter((item) => !isCanceled(item)).map((item) => line(adjustLabel(item, nameOfLocation), item.amount));
  const tail = (piece) => ({ gross: int(piece.gross), tax: int(piece.tax?.total), net: int(piece.net) });
  const list = Array.isArray(statement.branches) && statement.branches.length ? statement.branches : null;
  const branches = list ? list.map((branch) => ({
    name: text(nameOfLocation(branch.locationId)) || (list.length > 1 ? "지점 없음" : ""),
    lines: [
      line("PT 수업", branch.pt, "확정된 수업"), line("그룹 수업", branch.group),
      line("매출 인센", branch.parts?.salesPersonal), line("그룹 매출 인센", branch.parts?.salesGroup),
      line("FC 복지 수업료", branch.parts?.fc), line("간부 인센", branch.parts?.executive, "점장 · 부원장 · 팀장"),
      line("메인 보너스", branch.parts?.mainBonus), ...adjustLines(branch.adjustments),
    ].filter(Boolean).slice(0, PAYSLIP_MAX_LINES),
    ...tail(branch),
  })).slice(0, PAYSLIP_MAX_BRANCHES) : [{
    name: "",
    lines: [line("수업료", statement.lessons, "확정된 수업"), line("수업료 외", statement.extras), ...adjustLines(statement.adjustments)].filter(Boolean).slice(0, PAYSLIP_MAX_LINES),
    ...tail(statement),
  }];
  return {
    period: payPeriodLabel(month), payDate: paydayOf(month).date, taxType, netLabel: NET_LABELS[taxType],
    branches, gross: int(statement.gross), tax: int(statement.tax?.total), net: int(statement.net),
  };
}

/** 보낼 문서 (규칙 payslips 와 같은 모양, 시각 · 사람은 저장소가 붙인다). */
export function payslipDoc({ organizationId, month, instructorId, instructorName = "", slip, revision = 1 }) {
  if (!text(organizationId) || !/^\d{4}-\d{2}$/.test(text(month)) || !text(instructorId)) throw new Error("payslip_target_invalid");
  if (!slip || !Array.isArray(slip.branches) || !slip.branches.length) throw new Error("payslip_empty");
  return {
    organizationId: text(organizationId), month: text(month), instructorId: text(instructorId),
    instructorName: text(instructorName).slice(0, 40), slip, revision: Math.max(1, int(revision)), status: PAYSLIP_STATUS.SENT,
  };
}

/** 강사 답. 정정 요청은 사유가 있어야 한다. */
export function payslipResponse({ status, reason = "" }) {
  const why = text(reason).slice(0, PAYSLIP_REASON_MAX);
  if (status === PAYSLIP_STATUS.AGREED) return { status, correctionReason: "" };
  if (status === PAYSLIP_STATUS.CORRECTION) {
    if (!why) throw new Error("payslip_reason_required");
    return { status, correctionReason: why };
  }
  throw new Error(`payslip_status_invalid:${status}`);
}

/** 화면 표시 (대표 · 강사 공통). */
export function payslipView(doc) {
  if (!doc) return { code: "none", label: "명세서 안 보냄", tone: "muted" };
  if (doc.status === PAYSLIP_STATUS.AGREED) return { code: "agreed", label: "강사 확인 완료", tone: "good" };
  if (doc.status === PAYSLIP_STATUS.CORRECTION) return { code: "correction", label: "정정 요청", tone: "warn", reason: text(doc.correctionReason) };
  return { code: "sent", label: "보냄 · 강사 확인 대기", tone: "muted" };
}

/** 보낸 뒤 숫자가 바뀌었나 (지금 실수령과 보낸 실수령). */
export const payslipOutdated = (doc, net) => Boolean(doc?.slip) && Number.isFinite(Number(net)) && int(doc.slip.net) !== int(net);

/** 알림 문구. 금액 · 회원 이름은 넣지 않는다 (푸시는 잠금 화면에 뜬다). */
export function payslipNotice(kind, { month, instructorName = "", reason = "" }) {
  const monthNumber = Number(text(month).slice(5, 7)) || "";
  if (kind === PAYSLIP_INBOX_KIND.SENT) return { title: "[급여명세서]", body: `${monthNumber}월분 급여명세서가 도착했어요 · 확인해 주세요` };
  const why = text(reason).slice(0, 60);
  return { title: "[급여 정정 요청]", body: `${text(instructorName) || "강사"} · ${monthNumber}월분${why ? ` · ${why}` : ""}` };
}
