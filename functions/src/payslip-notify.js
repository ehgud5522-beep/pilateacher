"use strict";

/**
 * 급여명세서 알림 (2026-12-05 대표: "확정 누른 다음 해당 강사에게 급여명세서 보내기, 강사가 모두 맞음 or 정정 요청").
 *
 * organizations/{센터}/payslips/{YYYY-MM}_{강사} 가 바뀌면:
 *   - 보냄(status sent, 처음이거나 회차가 바뀜) → 그 강사 알림함 한 줄 + 푸시 ("11월분 급여명세서가 도착했어요").
 *   - 정정 요청(status correction, 처음이거나 사유가 바뀜) → 대표 · 총괄 알림함 한 줄 ("강사 · 11월분 · 사유 앞부분").
 *   - 모두 맞아요 · 지움 → 알리지 않는다 (대표는 급여 정정 요청 화면에서 상태를 본다).
 * 알림을 못 보내도 명세서는 그대로다 -- 던지지 않고 결과 · 실패 코드만 돌려준다. 금액 · 회원 이름은 알림에 넣지 않는다.
 */

const text = (value) => String(value ?? "").trim();
const loadShared = () => import("../shared/payslip.mjs");
const millis = (value) => (typeof value?.toMillis === "function" ? value.toMillis() : value instanceof Date ? value.getTime() : Number(value) || 0);

/**
 * @param {{ firestore: any, isOwnerLevel: (membership: any) => boolean, push?: (target: any) => Promise<any>, now?: () => Date, log?: Function }} deps
 */
function createPayslipNotifier({ firestore, isOwnerLevel, push = async () => ({ push: "skipped" }), now = () => new Date(), log = () => {} }) {
  /** @returns {Promise<{ kind: string, sent?: number, push?: string, errorCode?: string }>} */
  async function handle({ organizationId, payslipId, before = null, after = null }) {
    const shared = await loadShared();
    const org = text(organizationId);
    const id = text(payslipId);
    if (!after || !org || !id) return { kind: "none" };
    const month = text(after.month);
    const instructorId = text(after.instructorId);
    const at = now();
    try {
      const resent = !before || Number(before.revision) !== Number(after.revision) || before.status !== shared.PAYSLIP_STATUS.SENT;
      if (after.status === shared.PAYSLIP_STATUS.SENT && resent) {
        if (!instructorId || instructorId.includes("/")) return { kind: "none" };
        const kind = shared.PAYSLIP_INBOX_KIND.SENT;
        const inboxId = `payslip_${id}_r${Number(after.revision) || 1}`;
        const notice = shared.payslipNotice(kind, { month });
        await firestore.collection("users").doc(instructorId).collection("inbox").doc(inboxId).set({
          kind, organizationId: org, month, instructorId, payslipId: id, title: notice.title, body: notice.body, createdAt: at,
        });
        const pushed = await push({ instructorUid: instructorId, inboxId, kind, organizationId: org, title: notice.title, body: notice.body, lessonId: "" });
        return { kind: "sent", sent: 1, push: text(pushed?.push) || "none", errorCode: text(pushed?.errorCode) };
      }
      const reasonChanged = text(before?.correctionReason) !== text(after.correctionReason);
      if (after.status === shared.PAYSLIP_STATUS.CORRECTION && (before?.status !== shared.PAYSLIP_STATUS.CORRECTION || reasonChanged)) {
        const kind = shared.PAYSLIP_INBOX_KIND.CORRECTION;
        const members = await firestore.collection("memberships").where("organizationId", "==", org).get();
        const owners = members.docs.map((document) => document.data() || {})
          .filter((row) => row.status === "active" && isOwnerLevel(row) && text(row.userId) && text(row.userId) !== instructorId);
        const notice = shared.payslipNotice(kind, { month, instructorName: after.instructorName, reason: after.correctionReason });
        const inboxId = `payslip_fix_${id}_r${Number(after.revision) || 1}_${millis(after.respondedAt) || at.getTime()}`;
        for (const owner of owners) {
          await firestore.collection("users").doc(text(owner.userId)).collection("inbox").doc(inboxId).set({
            kind, organizationId: org, month, instructorId, payslipId: id, title: notice.title, body: notice.body, createdAt: at,
          });
        }
        return { kind: "correction", sent: owners.length };
      }
      return { kind: "none" };
    } catch (error) {
      const errorCode = text(error?.code) || "unknown";
      log("error", "payslip_notify_failed", {
        feature: "payslip", stage: text(after.status), errorDomain: "firestore", errorCode,
        organizationId: org, month, correlationId: instructorId.slice(-8), message: text(error?.message).slice(0, 200),
      });
      return { kind: "failed", errorCode };
    }
  }
  return { handle };
}

module.exports = { createPayslipNotifier };
