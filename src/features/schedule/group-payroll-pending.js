/**
 * 그룹 급여 저장 전 입력 (2026-12-04 대표: "다른 지점 갔다가 다시 대방으로 가면 적은 칸이 사라진다").
 * 달 · 지점마다 { draft, added } 를 GroupPayrollAdmin 이 들고 있다 -- 지점 탭을 바꾸면 편집기가 새로 그려져도 남는다.
 *
 * **이 기기에도 남긴다** (같은 날 저녁 지은매니저: "또 적어 둔 게 없어졌어요 그룹 풀빈", 웹). 화면 메모리에만 있어서
 * 새로고침 · 창 닫기 · 다른 메뉴에 다녀오기 · 새 버전 [새로고침] 에 사라졌다. 저장 전 숫자만 남기고(회원 정보 없음),
 * 저장하면 그 칸은 지운다. 오래된 입력이 서버 숫자를 덮지 않게 14일 지나면 버린다.
 */
export const EMPTY_PENDING = Object.freeze({ draft: Object.freeze({}), added: Object.freeze([]) });

/** 저장 전 입력을 묶는 열쇠 -- 달 · 지점. */
export const pendingKey = (month, locationId) => `${month}|${locationId}`;

/** 저장 전 입력 한 칸을 바꾼다 -- 다른 달 · 지점 칸은 그대로. update 는 값 또는 (지금 값) => 새 값. */
export function nextPending(all, key, field, update) {
  const current = all[key] || EMPTY_PENDING;
  const value = typeof update === "function" ? update(current[field]) : update;
  return { ...all, [key]: { ...current, [field]: value } };
}

/** 그 칸에 저장 안 한 숫자가 있는가. */
export const hasUnsaved = (entry) => Boolean(entry?.draft) && Object.keys(entry.draft).length > 0;

export const PENDING_STORAGE_PREFIX = "pilateacher.groupPayrollPending.";
export const PENDING_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const storage = () => {
  try { return globalThis.localStorage || null; } catch { return null; }
};
const storageKey = (organizationId) => `${PENDING_STORAGE_PREFIX}${String(organizationId ?? "").trim()}`;
const COUNT = /^\d{0,4}$/;

/** 남길 모양만 (숫자 칸 · 강사 id 목록). 저장 안 한 숫자가 있는 칸만 남긴다. */
function cleaned(all) {
  const result = {};
  for (const [key, entry] of Object.entries(all || {})) {
    if (!/^\d{4}-\d{2}\|[^|]+$/.test(key) || !hasUnsaved(entry)) continue;
    const draft = {};
    for (const [instructorId, input] of Object.entries(entry.draft)) {
      const fullCount = String(input?.fullCount ?? "");
      const emptyCount = String(input?.emptyCount ?? "");
      if (instructorId && COUNT.test(fullCount) && COUNT.test(emptyCount)) draft[instructorId] = { fullCount, emptyCount };
    }
    if (!Object.keys(draft).length) continue;
    const added = Array.isArray(entry.added) ? entry.added.map((id) => String(id ?? "").trim()).filter(Boolean) : [];
    result[key] = { draft, added };
  }
  return result;
}

/** 이 기기에 남은 저장 전 입력. 없거나 깨졌거나 14일 지났으면 빈 것. */
export function loadPending(organizationId, { store = storage(), now = Date.now() } = {}) {
  if (!String(organizationId ?? "").trim()) return {};
  try {
    const saved = JSON.parse(String(store?.getItem(storageKey(organizationId)) || "null"));
    const savedAt = Number(saved?.savedAt) || 0;
    if (!savedAt || now - savedAt < 0 || now - savedAt > PENDING_MAX_AGE_MS) return {};
    return cleaned(saved.pending);
  } catch {
    return {};
  }
}

/** 저장 전 입력을 이 기기에 남긴다. 남길 것이 없으면 지운다. 저장이 막힌 브라우저면 조용히 넘어간다 -- 화면은 그대로 동작. */
export function storePending(organizationId, all, { store = storage(), now = Date.now() } = {}) {
  if (!String(organizationId ?? "").trim()) return;
  const pending = cleaned(all);
  try {
    if (Object.keys(pending).length) store?.setItem(storageKey(organizationId), JSON.stringify({ savedAt: now, pending }));
    else store?.removeItem(storageKey(organizationId));
  } catch { /* 저장 못 해도 지금 화면의 입력은 그대로다 */ }
}
