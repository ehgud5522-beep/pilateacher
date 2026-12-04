/**
 * 급여 집계 요약(summarizeOrganizationPay) → 한 강사의 지점별 PT · 그룹 수업료 (2026-12-04 지점별 명세).
 * 서버 확정(functions/shared/pay-close.mjs 의 lessonBranchesByInstructor)과 같은 숫자여야 한다 -- 지점 칸의 합이 강사 합이다.
 */
import { GROUP_EMPTY_ROOM_RATE } from "../../../functions/shared/pay-close.mjs";

const text = (value) => String(value ?? "").trim();
const groupAmount = (row) => (Number(row?.fullCount) || 0) * (Number(row?.fullRate) || 0) + (Number(row?.emptyCount) || 0) * GROUP_EMPTY_ROOM_RATE;

/**
 * @param {{ byLocation?: Array<{ locationId: string, byInstructor?: Array<{ instructorId: string, total: number, groupRows?: any[] }> }> } | null} summary
 * @param {string} instructorId
 * @returns {Array<{ locationId: string, pt: number, group: number }>}
 */
export function lessonBranchesFromSummary(summary, instructorId) {
  const out = [];
  for (const location of summary?.byLocation || []) {
    const bucket = (location.byInstructor || []).find((item) => text(item.instructorId) === text(instructorId));
    if (!bucket) continue;
    const group = (bucket.groupRows || []).reduce((sum, row) => sum + groupAmount(row), 0);
    out.push({ locationId: text(location.locationId), pt: (Number(bucket.total) || 0) - group, group });
  }
  return out;
}

/** 강사 본인 화면: 그 달 원장 항목(이미 거른 것) → 지점별 PT. 그룹 수업료는 강사 화면에 아직 없다. */
export function lessonBranchesFromEntries(entries) {
  const byLocation = new Map();
  for (const entry of entries || []) {
    const key = text(entry?.locationId);
    const amount = -(Number(entry?.delta) || 0) * (Number(entry?.unitPrice) || 0);
    byLocation.set(key, (byLocation.get(key) || 0) + amount);
  }
  return [...byLocation].map(([locationId, pt]) => ({ locationId, pt, group: 0 }));
}
