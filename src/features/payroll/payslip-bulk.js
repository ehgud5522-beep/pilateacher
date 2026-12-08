/**
 * 급여명세서 한 번에 보내기 (2026-12-08 대표 "급여명세서 한번에 전체 체크해서 보내기").
 *
 * 보낼 수 있는 사람: [확정]한 강사 · 명세가 있는 강사. 그중 **보낼 필요가 있는 사람**만 목록에 올린다 --
 *  - 아직 안 보냄 · 보낸 뒤 숫자가 바뀜 · 강사가 정정 요청함.
 * 이미 보냈고 숫자가 그대로인 사람은 빼고 그 수만 말한다. 다시 보내면 강사 답이 지워지기 때문이다.
 * 미확인 · 보류 강사도 빼고 그 수만 말한다 -- 확정 전에는 보내지 않는다(한 명씩 보내기와 같은 규칙).
 */
import { payslipOutdated, payslipView } from "./payslip.js";

export const BULK_REASON = Object.freeze({ NEW: "new", CHANGED: "changed", CORRECTION: "correction" });
const LABEL = { [BULK_REASON.NEW]: "안 보냄", [BULK_REASON.CHANGED]: "보낸 뒤 바뀜", [BULK_REASON.CORRECTION]: "정정 요청" };

/**
 * @param {Array<{ instructorId: string, name: string, confirmed: boolean, net: number|null, doc: any, sendable: boolean }>} rows
 * @returns {{ items: Array<{ instructorId: string, name: string, net: number, reason: string, label: string }>, alreadySent: number, notConfirmed: number }}
 */
export function payslipBulkCandidates(rows) {
  const items = [];
  let alreadySent = 0;
  let notConfirmed = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row?.sendable) continue;
    if (!row.confirmed) { notConfirmed += 1; continue; }
    const view = payslipView(row.doc);
    const reason = !row.doc ? BULK_REASON.NEW
      : view.code === "correction" ? BULK_REASON.CORRECTION
        : payslipOutdated(row.doc, row.net) ? BULK_REASON.CHANGED : "";
    if (!reason) { alreadySent += 1; continue; }
    items.push({ instructorId: String(row.instructorId), name: String(row.name || row.instructorId), net: Number(row.net) || 0, reason, label: LABEL[reason] });
  }
  return { items, alreadySent, notConfirmed };
}
