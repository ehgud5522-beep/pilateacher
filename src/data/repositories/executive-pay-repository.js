/**
 * 간부 인센 저장소 (2026-12-04 대표 결정). 계산은 functions/shared/executive-pay.mjs.
 *
 *   organizations/{센터}/executivePay/{YYYY-MM}   지점마다 실매출 · 목표 · 그룹재등록 · 내부 PT · 점장 · 부원장 · 팀장 · 메인 보너스
 *
 * 대표 · 총괄만 읽고 쓴다 (규칙). 급여 확정된 달은 규칙이 막는다.
 */
import { cleanExecutiveBranch } from "../../../functions/shared/executive-pay.mjs";

const load = () => import("firebase/firestore");
const text = (value) => String(value ?? "").trim();

/** 그 달 문서 (없으면 null). */
export async function readExecutiveMonth(organizationId, month) {
  const { doc, getDoc, getFirestore } = await load();
  const snapshot = await getDoc(doc(getFirestore(), "organizations", String(organizationId), "executivePay", String(month)));
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}

/** 저장할 모양 (깨진 칸은 정리, 빈 지점은 뺀다). 순수 함수 -- 테스트가 본다. */
export function executiveBranchesForSave(branches) {
  const out = {};
  for (const [locationId, branch] of Object.entries(branches || {})) {
    const key = text(locationId);
    if (!key || key.includes("/")) continue;
    const clean = cleanExecutiveBranch(branch);
    const empty = !clean.sales && !clean.target && !clean.groupRenewal && !clean.internalPt
      && !clean.managerId && !clean.deputyId && !clean.teamLeadIds.length && !clean.bonuses.length;
    if (!empty) out[key] = clean;
  }
  return out;
}

/**
 * 대표 · 총괄: 그 달 한 장을 통째로 저장.
 * @param {string} organizationId
 * @param {string} month
 * @param {Record<string, any>} branches
 * @param {{ uid: string }} actor
 */
export async function saveExecutiveMonth(organizationId, month, branches, { uid }) {
  const { doc, getFirestore, serverTimestamp, setDoc } = await load();
  await setDoc(doc(getFirestore(), "organizations", String(organizationId), "executivePay", String(month)), {
    organizationId: String(organizationId), month: String(month),
    branches: executiveBranchesForSave(branches),
    updatedBy: String(uid), updatedAt: serverTimestamp(),
  });
}
