/**
 * 급여 집계 회원별 줄: 몇 회째 · 그 달 말일 잔여 · 총 횟수 (2026-12-02 대표: 종이 세션 카드와 맞춰 보며 정산).
 * 캡처의 카드: 총 30회, 11월에 17~22회째(6회), 12월 2일에 23회째 -- 12월 2일에 11월을 보면 "17~22회째 · 11월 끝 남은 8회 · 총 30회".
 */
import assert from "node:assert/strict";
import test from "node:test";
import { laterDeltaByPass, monthSessionsByPass, passProgressAtMonthEnd, passProgressLine } from "../../src/features/payroll/pass-progress.js";

const pass = { id: "p", totalSessions: 30, serviceSessions: 0, remainingCount: 7 };

test("카드와 같은 숫자: 12월 수업 1회를 되돌려 11월 끝 잔여 8 · 17~22회째", () => {
  const later = laterDeltaByPass([{ passId: "p", delta: -1 }, { passId: "other", delta: -2 }, { passId: "", delta: -1 }]);
  const progress = passProgressAtMonthEnd({ pass, monthSessions: 6, laterDelta: later.get("p") || 0 });
  assert.deepEqual(progress, { total: 30, remainingNow: 7, remainingAtEnd: 8, first: 17, last: 22 });
  assert.equal(passProgressLine(progress, "11월"), "17~22회째 · 11월 끝 남은 8회 · 총 30회");
});

test("서비스 회차는 총 횟수에 · 한 회면 'N회째' · 이 달 뒤 기록을 못 읽으면 지금 잔여만", () => {
  const withService = { ...pass, totalSessions: 20, serviceSessions: 2, remainingCount: 5 };
  assert.equal(passProgressLine(passProgressAtMonthEnd({ pass: withService, monthSessions: 1, laterDelta: 0 }), "11월"), "17회째 · 11월 끝 남은 5회 · 총 22회");
  assert.equal(passProgressLine(passProgressAtMonthEnd({ pass, monthSessions: 6, laterDelta: null }), "11월"), "지금 남은 7회 · 총 30회");
  assert.equal(passProgressLine(passProgressAtMonthEnd({ pass: null, monthSessions: 6, laterDelta: 0 }), "11월"), "");
});

test("이관 · 조정으로 앞뒤가 안 맞으면 회차는 내지 않는다 (잔여는 낸다)", () => {
  const migrated = { id: "m", totalSessions: 10, remainingCount: 9 };
  const progress = passProgressAtMonthEnd({ pass: migrated, monthSessions: 3, laterDelta: 0 });
  assert.equal(progress.first, null);
  assert.equal(passProgressLine(progress, "11월"), "11월 끝 남은 9회 · 총 10회");
});

test("회원권별 그 달 횟수는 강사 · 단가가 갈려도 한 회원권으로 모은다", () => {
  const summary = { byInstructor: [
    { byClient: [{ passId: "p", sessions: 4 }, { passId: "p", sessions: 1 }] },
    { byClient: [{ passId: "p", sessions: 1 }, { passId: "q", sessions: 2 }] },
  ] };
  assert.deepEqual([...monthSessionsByPass(summary)], [["p", 6], ["q", 2]]);
});
