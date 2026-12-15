import assert from "node:assert/strict";
import test from "node:test";
import { passInstructorOf, passNextLessonRate } from "../../src/features/membership/pass-next-rate.js";

/* 2026-12-15 반송 점장 제보: 재등록(이벤트) 기준 단가 3.0 이 보여 "3.1 아니냐". 실제 차감은 31,000 이었다. */
const now = new Date("2026-12-15T03:00:00Z");
const pass = {
  id: "p1", clientId: "c1", instructorId: "old-uid", category: "pt_1_1_repurchase_event", baseUnitPrice: 30000,
  totalSessions: 20, serviceSessions: 0, serviceUsed: 0, remainingCount: 10, status: "active", contractPrice: 1300000,
  paymentMethod: "card", expiresAt: new Date("2027-06-01T00:00:00Z"), handedOver: false,
};
const manager = { userId: "new-uid", status: "active", title: "branch_manager", previousUids: ["old-uid"] };
const swapped = { userId: "old-uid", status: "swapped", title: "branch_manager" };
const plain = { userId: "u2", status: "active", title: "instructor" };

test("점장: 그 회원과 20회 넘으면 31,000 -- 기준 단가 30,000 이 아니라", () => {
  const rate = passNextLessonRate({ pass, instructors: [swapped, manager], totals: [{ id: "new-uid_c1", sessions: 40 }], now });
  assert.equal(rate.unitPrice, 31000);
  assert.equal(rate.rule, "senior_title_event");
  assert.equal(rate.later, undefined);
});

test("계정을 바꾼 강사는 지금 계정으로 찾는다", () => {
  assert.equal(passInstructorOf(pass, [swapped, manager]).userId, "new-uid");
});

test("20회 미만이면 신규 단가와 함께 몇 회 뒤 얼마인지", () => {
  const rate = passNextLessonRate({ pass, instructors: [manager], totals: [{ id: "new-uid_c1", sessions: 13 }], now });
  assert.equal(rate.unitPrice, 25000);
  assert.equal(rate.rule, "new_to_instructor");
  assert.deepEqual(rate.later, { unitPrice: 31000, rule: "senior_title_event", afterSessions: 7 });
});

test("일반 강사는 기준 단가 30,000", () => {
  const rate = passNextLessonRate({ pass: { ...pass, instructorId: "u2" }, instructors: [plain], totals: [{ id: "u2_c1", sessions: 30 }], now });
  assert.equal(rate.unitPrice, 30000);
  assert.equal(rate.rule, "base_category");
});

test("모르면 그리지 않는다: 누적 못 읽음 · 강사 없음 · 다 쓴 회원권", () => {
  assert.equal(passNextLessonRate({ pass, instructors: [manager], totals: null, now }), null);
  assert.equal(passNextLessonRate({ pass, instructors: [], totals: [], now }), null);
  assert.equal(passNextLessonRate({ pass: { ...pass, remainingCount: 0 }, instructors: [manager], totals: [], now }), null);
});

test("2:1 은 두 사람 중 적은 누적", () => {
  const duet = { ...pass, category: "pt_2_1_repurchase_event", baseUnitPrice: 32000, clientIds: ["c1", "c2"], isDuet: true };
  const rate = passNextLessonRate({ pass: duet, instructors: [manager], now,
    totals: [{ id: "new-uid_c1", sessions: 40 }, { id: "new-uid_c2", sessions: 5 }] });
  assert.equal(rate.rule, "new_to_instructor");
});
