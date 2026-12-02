/**
 * 정산 모드 -- 회원별 줄 옆 확인 체크 (2026-12-02 대표: "정산 모드 만들어서 옆에 체크 하나씩, 회원 한 명 한 명 누르고 전체 해제,
 * 세션지와 이 화면을 비교해서 보는 것").
 *
 * 체크는 이 브라우저에만 남긴다 (localStorage) -- 새로고침 · 다른 탭에도 그대로, 다른 기기 · 다른 사람과는 나누지 않는다.
 * 금액 · 확정과는 관계없는 대조 표시다. 키는 센터 · 달 · 강사, 값은 회원별 줄의 key (회원 | 회원권 | 단가).
 * 오래된 달은 쌓이지 않게 저장할 때 120일 넘은 것을 지운다.
 */
const PREFIX = "pilateacher.settleChecks.";
export const SETTLE_CHECK_KEEP_MS = 120 * 24 * 60 * 60 * 1000;

export const settleCheckKey = ({ organizationId, month, instructorId }) => `${PREFIX}${String(organizationId || "")}|${String(month || "")}|${String(instructorId || "")}`;

const storage = () => {
  try { return globalThis.localStorage || null; } catch { return null; }
};

/** 저장된 체크 (없거나 읽기가 막히면 빈 목록). */
export function loadSettleChecks(key, store = storage()) {
  try {
    const parsed = JSON.parse(String(store?.getItem(key) || "null"));
    return new Set(Array.isArray(parsed?.keys) ? parsed.keys.map(String) : []);
  } catch {
    return new Set();
  }
}

/** 저장. 실패해도 화면의 체크는 남는다 -- 새로고침하면 사라질 뿐이라 false 를 돌려 화면이 그 사실을 말하게 한다. */
export function saveSettleChecks(key, checked, store = storage(), now = Date.now()) {
  try {
    if (!store) return false;
    const keys = [...(checked || [])].map(String);
    if (keys.length) store.setItem(key, JSON.stringify({ keys, savedAt: now }));
    else store.removeItem?.(key);
    pruneSettleChecks(store, now);
    return true;
  } catch {
    return false;
  }
}

function pruneSettleChecks(store, now) {
  const length = Number(store?.length) || 0;
  const stale = [];
  for (let index = 0; index < length; index += 1) {
    const name = store.key?.(index);
    if (!name || !name.startsWith(PREFIX)) continue;
    try {
      const savedAt = Number(JSON.parse(String(store.getItem(name) || "null"))?.savedAt) || 0;
      if (now - savedAt > SETTLE_CHECK_KEEP_MS) stale.push(name);
    } catch { stale.push(name); }
  }
  stale.forEach((name) => store.removeItem?.(name));
}

/** 체크 하나 뒤집기 (새 Set). */
export function toggleSettleCheck(checked, rowKey) {
  const next = new Set(checked || []);
  if (next.has(rowKey)) next.delete(rowKey); else next.add(rowKey);
  return next;
}

/** "확인 3 / 12" -- 지금 줄에 있는 것만 센다 (지난 저장에 남은, 지금은 없는 줄은 빼고). */
export function settleCheckCount(checked, rowKeys) {
  const keys = [...new Set(rowKeys || [])];
  return { done: keys.filter((key) => checked?.has(key)).length, total: keys.length };
}
