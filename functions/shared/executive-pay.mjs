/**
 * 간부 인센 (2026-12-04 대표 결정). 앱 · 서버가 이 파일 하나를 같이 쓴다 -- 대표 급여 집계와 서버 확정이 같은 숫자를 낸다.
 *
 * ── 대표 결정 ──
 *  1. 지점마다 한 달 한 장: 실매출 · 지점 목표 · 그룹재등록 · 내부 PT 를 **대표 · 총괄만** 넣는다.
 *  2. 점장   = 그 지점 (그룹재등록 + 내부 PT) × 1%. 점장 없는 지점은 없다.
 *  3. 부원장 = 그 지점 실매출 × 1%.
 *  4. 팀장   = 한 달 20만 원.
 *  5. 메인 보너스 = 대표가 사람 · 금액을 **직접 추가** ("매번 달라져서 정하기 애매함, 우리가 추가로 넣을 수 있게만").
 *  6. 간부 보너스도 3.3% 뗀다 -- 급여 명세의 "수업료 외" 로 들어가 지점 명세의 세금에 같이 잡힌다.
 *  7. **누가 그 지점 간부인지는 지점마다 대표가 고른다** -- 소속(홈) 지점으로 정하지 않는다.
 *     (주은: 12월부터 수업은 토월에서 주로 하고 관리는 대방에서 해서 **대방에서** 부원장 인센을 받는다.)
 *     인센은 그 지점(관리하는 지점) 명세에 들어간다.
 *
 * 문서: organizations/{센터}/executivePay/{YYYY-MM}
 *   { organizationId, month, branches: { [지점]: { sales, target, groupRenewal, internalPt, managerId, deputyId, teamLeadIds: [], bonuses: [{ instructorId, amount, note }] } }, updatedBy, updatedAt }
 * 순수 함수다. 문서가 깨져 있어도 던지지 않고 쓸 수 있는 칸만 쓴다.
 */

const text = (value) => String(value ?? "").trim();
const won = (value) => {
  const number = Math.round(Number(value) || 0);
  return Number.isFinite(number) && number > 0 ? Math.min(number, EXECUTIVE_AMOUNT_MAX) : 0;
};
const id = (value) => {
  const key = text(value);
  return key && key.length <= 128 && !key.includes("/") ? key : "";
};

export const EXECUTIVE_RATE = 0.01;
export const TEAM_LEAD_PAY = 200000;
/** 한 칸 상한 (오타 방지 · 규칙과 같은 값). */
export const EXECUTIVE_AMOUNT_MAX = 10000000000;
export const EXECUTIVE_BONUS_MAX_ROWS = 30;
export const EXECUTIVE_TEAM_LEADS_MAX = 10;

export const EXECUTIVE_CODE = Object.freeze({
  MANAGER: "exec_manager",
  DEPUTY: "exec_deputy",
  TEAM_LEAD: "exec_team_lead",
  BONUS: "exec_bonus",
});
export const EXECUTIVE_LABEL = Object.freeze({
  [EXECUTIVE_CODE.MANAGER]: "점장 인센",
  [EXECUTIVE_CODE.DEPUTY]: "부원장 인센",
  [EXECUTIVE_CODE.TEAM_LEAD]: "팀장 수당",
  [EXECUTIVE_CODE.BONUS]: "메인 보너스",
});
export const isExecutiveCode = (code) => text(code).startsWith("exec_");

const manwonText = (value) => `${Math.round(Number(value) || 0).toLocaleString("ko-KR")}원`;

/** 지점 한 장을 쓸 수 있는 모양으로 (깨진 칸은 0 · 빈칸). */
export function cleanExecutiveBranch(branch) {
  const teamLeadIds = [...new Set((Array.isArray(branch?.teamLeadIds) ? branch.teamLeadIds : []).map(id).filter(Boolean))].slice(0, EXECUTIVE_TEAM_LEADS_MAX);
  const bonuses = (Array.isArray(branch?.bonuses) ? branch.bonuses : [])
    .map((row) => ({ instructorId: id(row?.instructorId), amount: won(row?.amount), note: text(row?.note).slice(0, 60) }))
    .filter((row) => row.instructorId && row.amount > 0)
    .slice(0, EXECUTIVE_BONUS_MAX_ROWS);
  return {
    sales: won(branch?.sales), target: won(branch?.target), groupRenewal: won(branch?.groupRenewal), internalPt: won(branch?.internalPt),
    managerId: id(branch?.managerId), deputyId: id(branch?.deputyId), teamLeadIds, bonuses,
  };
}

/** 달성률 (실매출 ÷ 목표). 목표가 없으면 null -- 화면이 "목표 없음" 으로 보인다. */
export const achievementOf = (branch) => {
  const clean = cleanExecutiveBranch(branch);
  return clean.target > 0 ? clean.sales / clean.target : null;
};

/**
 * 한 지점의 간부 인센 줄. 줄 = { instructorId, code, label, amount, locationId, note }.
 * 금액이 0 인 줄은 내지 않는다 (점장을 골랐는데 그룹재등록 · 내부 PT 가 비었으면 줄 없음).
 */
export function executiveLinesOfBranch(locationId, branch) {
  const where = id(locationId);
  const clean = cleanExecutiveBranch(branch);
  const lines = [];
  const push = (instructorId, code, amount, note) => {
    if (instructorId && amount > 0) lines.push({ instructorId, code, label: EXECUTIVE_LABEL[code], amount, locationId: where, note });
  };
  const managerBase = clean.groupRenewal + clean.internalPt;
  push(clean.managerId, EXECUTIVE_CODE.MANAGER, Math.round(managerBase * EXECUTIVE_RATE),
    `(그룹재등록 ${manwonText(clean.groupRenewal)} + 내부 PT ${manwonText(clean.internalPt)}) × 1%`);
  push(clean.deputyId, EXECUTIVE_CODE.DEPUTY, Math.round(clean.sales * EXECUTIVE_RATE), `실매출 ${manwonText(clean.sales)} × 1%`);
  for (const teamLeadId of clean.teamLeadIds) push(teamLeadId, EXECUTIVE_CODE.TEAM_LEAD, TEAM_LEAD_PAY, "한 달 고정");
  for (const bonus of clean.bonuses) push(bonus.instructorId, EXECUTIVE_CODE.BONUS, bonus.amount, bonus.note || "대표 입력");
  return lines;
}

/**
 * 한 달 문서 → 강사별 줄. 계정을 바꾼 강사는 한 사람으로 (canonicalInstructorId, 급여 집계와 같은 함수).
 * @returns {Map<string, any[]>}
 */
export function executiveLinesByInstructor(monthDoc, { canonicalInstructorId = (value) => text(value) } = {}) {
  const result = new Map();
  const branches = monthDoc?.branches && typeof monthDoc.branches === "object" ? monthDoc.branches : {};
  for (const [locationId, branch] of Object.entries(branches)) {
    for (const line of executiveLinesOfBranch(locationId, branch)) {
      const key = text(canonicalInstructorId(line.instructorId)) || line.instructorId;
      if (!result.has(key)) result.set(key, []);
      result.get(key).push({ ...line, instructorId: key });
    }
  }
  return result;
}

/** 지점 한 장의 합계 (화면 아래 "이 지점 간부 인센 합계"). */
export const executiveBranchTotal = (locationId, branch) => executiveLinesOfBranch(locationId, branch).reduce((sum, line) => sum + line.amount, 0);
