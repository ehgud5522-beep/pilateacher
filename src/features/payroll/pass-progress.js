/**
 * 급여 집계 회원별 줄의 "몇 회째 · 몇 회 남음" (2026-12-02 대표: 종이 세션 카드와 맞춰 보며 정산 중 -- "몇 회 남았는지도 한 번에 보이게").
 *
 * 카드는 회차 번호(1, 2, … 22)와 달마다 그은 줄로 센다. 그래서 한 줄에
 *   "17~22회째 · 11월 끝 남은 8회 · 총 30회"
 * 로 보인다. 남은 횟수는 **그 달 말일 기준**이다 -- 12월 2일에 11월을 보면 지금 남은 수에는 12월 수업이 빠져 있어 카드와 안 맞는다.
 * 그 달이 끝난 뒤의 원장 항목(차감 · 보정 · 잔여 조정 …)의 delta 를 지금 잔여에서 되돌려 말일 잔여를 낸다.
 * 회차 = 총 횟수 − 말일 잔여 (그 달 마지막 회차), 첫 회차 = 마지막 − 그 달 횟수 + 1.
 * 대표가 잔여를 손으로 조정한 회원권은 회차가 카드와 어긋날 수 있다 -- 남은 횟수는 그래도 맞다.
 */
const int = (value) => (Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : null);

/** 회원권 총 횟수 (정규 + 서비스). 없으면 null. */
export function passTotalCount(pass) {
  const total = int(pass?.totalSessions);
  if (total === null) return null;
  return total + (int(pass?.serviceSessions) || 0);
}

/** 그 달이 끝난 뒤 원장 항목 → 회원권별 delta 합. */
export function laterDeltaByPass(entries) {
  const map = new Map();
  for (const entry of entries || []) {
    const passId = String(entry?.passId || "").trim();
    const delta = int(entry?.delta);
    if (!passId || delta === null) continue;
    map.set(passId, (map.get(passId) || 0) + delta);
  }
  return map;
}

/** 회원권별 그 달 횟수 (강사 · 단가가 갈려도 한 회원권으로 모은다). */
export function monthSessionsByPass(summary) {
  const map = new Map();
  for (const instructor of summary?.byInstructor || []) {
    for (const row of instructor.byClient || []) {
      const passId = String(row?.passId || "");
      if (!passId) continue;
      map.set(passId, (map.get(passId) || 0) + (int(row.sessions) || 0));
    }
  }
  return map;
}

/**
 * @param {{ pass: any, monthSessions: number, laterDelta: number | null }} input  laterDelta = null 이면 그 뒤 원장을 못 읽음
 * @returns {null | { total: number|null, remainingNow: number, remainingAtEnd: number|null, first: number|null, last: number|null }}
 */
export function passProgressAtMonthEnd({ pass, monthSessions, laterDelta }) {
  const remainingNow = int(pass?.remainingCount);
  if (!pass || remainingNow === null) return null;
  const total = passTotalCount(pass);
  if (laterDelta === null || laterDelta === undefined) return { total, remainingNow, remainingAtEnd: null, first: null, last: null };
  const remainingAtEnd = remainingNow - laterDelta;
  const sessions = int(monthSessions) || 0;
  if (total === null || sessions <= 0) return { total, remainingNow, remainingAtEnd, first: null, last: null };
  const last = total - remainingAtEnd;
  const first = last - sessions + 1;
  /* 이관 · 조정으로 앞뒤가 안 맞으면 회차는 내지 않는다 -- 틀린 번호는 카드 대조를 망친다. */
  if (first < 1 || last > total) return { total, remainingNow, remainingAtEnd, first: null, last: null };
  return { total, remainingNow, remainingAtEnd, first, last };
}

/** 화면 한 줄. monthLabel 예: "11월". */
export function passProgressLine(progress, monthLabel) {
  if (!progress) return "";
  const parts = [];
  if (progress.first !== null && progress.last !== null) parts.push(progress.first === progress.last ? `${progress.last}회째` : `${progress.first}~${progress.last}회째`);
  if (progress.remainingAtEnd !== null) parts.push(`${monthLabel} 끝 남은 ${progress.remainingAtEnd}회`);
  else parts.push(`지금 남은 ${progress.remainingNow}회`);
  if (progress.total !== null) parts.push(`총 ${progress.total}회`);
  return parts.join(" · ");
}
