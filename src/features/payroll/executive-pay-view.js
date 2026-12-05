/**
 * 간부 인센 입력 화면의 판정 (2026-12-04). 계산은 functions/shared/executive-pay.mjs. 순수 함수다 (저장소 접근은 storage 인자로).
 */
import { cleanExecutiveBranch, executiveLinesOfBranch } from "../../../functions/shared/executive-pay.mjs";

const text = (value) => String(value ?? "").trim();

/** 간부로 고를 수 있는 사람: 활성 강사 · FC · 총괄매니저 (대표는 급여를 받지 않는다). 이름순. */
export const EXECUTIVE_ROLES = Object.freeze(["instructor", "manager", "area_manager"]);
export function executiveCandidates(members = []) {
  return (members || [])
    .filter((person) => person?.status === "active" && EXECUTIVE_ROLES.includes(person?.role) && text(person?.userId))
    .sort((left, right) => String(left.displayName || left.userId).localeCompare(String(right.displayName || right.userId), "ko"));
}

/* 지점의 사람 (2026-12-05 대표: "강사 고를 때 자기 지점 강사만 나오게, 부원장은 전 지점에 다 나오게").
   점장 · 팀장 · 메인 보너스 = 그 지점 소속(강사 관리의 지점)만. 지점이 비어 있는 사람(전 지점 총괄 등)은 어느 지점에나.
   부원장 = 전 지점 사람 -- 주은처럼 수업은 토월, 관리는 대방인 경우. */
const homeIdsOf = (person) => {
  const many = Array.isArray(person?.locationIds) ? person.locationIds.map(text).filter(Boolean) : [];
  if (many.length) return many;
  const one = text(person?.locationId);
  return one ? [one] : [];
};
export function branchCandidates(people = [], locationId) {
  const key = text(locationId);
  return (people || []).filter((person) => { const ids = homeIdsOf(person); return !ids.length || ids.includes(key); });
}

/* 부원장 칸 = 강사 관리에서 부원장 표시(isDeputyDirector)가 붙은 사람만, 지점 상관없이
   (2026-12-05 대표 "간부 인센 부원장에 부원장 리스트만 나오게, 왜 모든 강사가 다 나오는 거야"). */
export function deputyCandidates(people = []) {
  return (people || []).filter((person) => person?.isDeputyDirector === true);
}

/** 입력칸 문자열 → 원 (쉼표 · 공백 · "원" 무시). 숫자가 없으면 0. */
export const amountOfInput = (value) => {
  const digits = String(value ?? "").replace(/[^\d]/g, "");
  return digits ? Number(digits.slice(0, 11)) : 0;
};
/** 원 → 입력칸 문자열 ("3,000,000"). 0 이면 빈칸. */
export const inputOfAmount = (value) => (Number(value) > 0 ? Math.round(Number(value)).toLocaleString("ko-KR") : "");

export const emptyExecutiveBranch = () => ({ sales: 0, target: 0, groupRenewal: 0, internalPt: 0, managerId: "", deputyId: "", teamLeadIds: [], bonuses: [] });

/** 문서 → 화면 초안 (지점마다 깨끗한 모양). */
export function draftFromDoc(monthDoc) {
  const branches = monthDoc?.branches && typeof monthDoc.branches === "object" ? monthDoc.branches : {};
  return Object.fromEntries(Object.entries(branches).map(([locationId, branch]) => [locationId, cleanExecutiveBranch(branch)]));
}

/**
 * 지난달 간부 지정만 이어받기 (점장 · 부원장 · 팀장). 숫자 · 메인 보너스는 매달 다르니 넘기지 않는다.
 * 이번 달에 이미 넣은 지점은 그대로 둔다.
 */
export function carryDesignations(current = {}, previousDoc) {
  const previous = draftFromDoc(previousDoc);
  const next = { ...current };
  for (const [locationId, branch] of Object.entries(previous)) {
    const mine = next[locationId] || emptyExecutiveBranch();
    next[locationId] = {
      ...mine,
      managerId: mine.managerId || branch.managerId,
      deputyId: mine.deputyId || branch.deputyId,
      teamLeadIds: mine.teamLeadIds?.length ? mine.teamLeadIds : branch.teamLeadIds,
    };
  }
  return next;
}

/** 지점 · 전체 합계와 사람별 합계 (화면 아래 요약). */
export function executiveSummary(draft = {}) {
  const lines = Object.entries(draft).flatMap(([locationId, branch]) => executiveLinesOfBranch(locationId, branch));
  const byBranch = new Map();
  const byPerson = new Map();
  for (const line of lines) {
    byBranch.set(line.locationId, (byBranch.get(line.locationId) || 0) + line.amount);
    byPerson.set(line.instructorId, (byPerson.get(line.instructorId) || 0) + line.amount);
  }
  return { lines, byBranch, byPerson, total: lines.reduce((sum, line) => sum + line.amount, 0) };
}

/* 저장 전 입력을 이 기기에 남긴다 -- 그룹 급여 때처럼 새로고침 · 새 버전 [새로고침] 에 지워지지 않게 (2026-12-04). */
export const executiveDraftKey = (organizationId, month) => `executivePayDraft:${text(organizationId)}:${text(month)}`;
export function loadExecutiveDraft(storage, organizationId, month) {
  try {
    const raw = storage?.getItem(executiveDraftKey(organizationId, month));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch { return null; }
}
export function storeExecutiveDraft(storage, organizationId, month, draft) {
  try {
    if (draft) storage?.setItem(executiveDraftKey(organizationId, month), JSON.stringify(draft));
    else storage?.removeItem(executiveDraftKey(organizationId, month));
  } catch { /* 저장 공간이 없어도 화면은 돈다 */ }
}
