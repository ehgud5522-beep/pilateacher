import assert from "node:assert/strict";
import test from "node:test";
import { holdBlocksLesson, holdThrough, isPassHeld, planPassHold } from "../../functions/shared/pass-hold.mjs";
import { isUsablePass } from "../../src/features/membership/pass-cards.js";
import { deductPass, isDeductablePass } from "../../src/data/repositories/pass-repository.js";
import { planPassSelection } from "../../src/features/schedule/lesson-settlement.js";

const now = new Date("2026-11-10T03:00:00Z");
const pass = { id: "p", clientId: "c", locationId: "l", status: "active", remainingCount: 10,
  category: "pt_1_1_new", expiresAt: new Date("2027-03-01T00:00:00Z") };
const plan = planPassHold(pass, { action: "hold", days: 7, reason: "여행" }, now);
const held = { ...pass, ...plan };

test("hold preserves balance, extends expiry, blocks both app predicates and resumes at boundary", () => {
  assert.equal(held.remainingCount, 10);
  assert.equal(plan.expiresAt - pass.expiresAt, 7 * 86400000);
  assert.equal(isPassHeld(held, now), true);
  assert.equal(isDeductablePass(held, now), false);
  assert.equal(isUsablePass(held, now), false);
  assert.equal(isUsablePass(held, plan.holdUntil), true);
  assert.equal(isPassHeld(held, new Date(now.getTime() - 1)), false);
  assert.equal(isPassHeld({ holdFrom: { seconds: now.getTime() / 1000 }, holdUntil: plan.holdUntil.toISOString() }, now), true);
});

test("duplicate hold cannot extend twice and early release credits only actual time", () => {
  assert.throws(() => planPassHold(held, { action: "hold", days: 7, reason: "중복" }, now), /hold_already_active/);
  const releaseAt = new Date(now.getTime() + 2 * 86400000);
  const release = planPassHold(held, { action: "release", reason: "복귀" }, releaseAt);
  /* 11-10 12시(한국)에 걸고 11-12 12시에 해제 → 11-12 0시부터 다시 쓴다. 멈춘 날은 11-10 · 11-11 이틀 -- 만료일도 날수로 이틀만 뒤로. */
  assert.equal(release.holdUntil.toISOString(), "2026-11-11T15:00:00.000Z");
  assert.equal(release.expiresAt - pass.expiresAt, 2 * 86400000);
  assert.equal(isPassHeld({ ...held, ...release }, releaseAt), false);
  assert.throws(() => planPassHold({ ...held, ...release }, { action: "release", reason: "중복" }, releaseAt), /hold_not_active/);
});

test("hold validates period, reason and pass state", () => {
  for (const days of [0, -1, 366, 1.5, NaN]) assert.throws(() => planPassHold(pass, { action: "hold", days, reason: "사유" }, now), /hold_days_invalid/);
  assert.throws(() => planPassHold(pass, { action: "hold", days: 1 }, now), /hold_reason_required/);
  assert.throws(() => planPassHold({ ...pass, status: "cancelled" }, { action: "hold", days: 1, reason: "사유" }, now), /hold_pass_unusable/);
});

const lesson = { id: "s", date: "2026-11-10", start: "12:00", end: "12:50", type: "개인레슨", attendees: [{ memberId: "m", status: "done" }] };
const input = { lesson, members: [{ id: "m", orgClientId: "c" }], passes: [held], now, requireAttendance: false };
test("booking and settlement explain hold; another usable pass remains usable", () => {
  assert.equal(planPassSelection(input).skips[0].reason, "pass_on_hold");
  const another = { ...pass, id: "other" };
  assert.equal(planPassSelection({ ...input, passes: [held, another] }).deductions[0].pass.id, "other");
  const after = new Date(plan.holdUntil.getTime() + 86400000);
  assert.equal(planPassSelection({ ...input, now: after }).skips[0].reason, "pass_on_hold", "past lesson during hold stays blocked after expiry");
});

test("duet shared hold blocks both participants", () => {
  const result = planPassSelection({ ...input,
    lesson: { ...lesson, type: "듀엣", attendees: [{ memberId: "m", status: "done" }, { memberId: "m2", status: "done" }] },
    members: [...input.members, { id: "m2", orgClientId: "c2" }],
    passes: [{ ...held, clientIds: ["c", "c2"], category: "pt_2_1_new" }],
  });
  assert.equal(result.deductions.length, 0);
  assert.ok(result.skips.every((row) => row.reason === "pass_on_hold"));
});

/* 2026-11-14 대표: 홀딩을 걸기 전에 한 수업은 지금 홀딩 중이어도 차감한다.
   지금 시각으로 막으면 홀딩이 풀릴 때 7일 차감 기한이 지나 영영 확정할 수 없다. */
test("a lesson taught before the hold started still settles while the hold is active", () => {
  const settleAt = new Date(now.getTime() + 2 * 86400000);
  const before = { ...lesson, date: "2026-11-09", start: "10:00", end: "10:50" };
  const result = planPassSelection({ ...input, lesson: before, now: settleAt });
  assert.equal(result.skips.length, 0);
  assert.equal(result.deductions[0].pass.id, "p");
  assert.equal(holdBlocksLesson(held, new Date("2026-11-09T10:00:00"), settleAt), false);
  assert.equal(holdBlocksLesson(held, new Date(now.getTime() + 3600000), settleAt), true);
  // 수업 시각을 모르면 지금으로 본다 -- 예전처럼 막는다.
  assert.equal(holdBlocksLesson(held, null, settleAt), true);
  assert.equal(holdBlocksLesson(held, "not-a-date", settleAt), true);
});

test("a lesson inside the hold window stays blocked while the hold is active", () => {
  const settleAt = new Date(now.getTime() + 2 * 86400000);
  const inside = { ...lesson, date: "2026-11-11", start: "10:00", end: "10:50" };
  assert.equal(planPassSelection({ ...input, lesson: inside, now: settleAt }).skips[0].reason, "pass_on_hold");
});

test("direct deduction of a pre-hold lesson is not stopped by the hold", async () => {
  const settleAt = new Date(now.getTime() + 2 * 86400000);
  // 홀딩 검사를 지나 다음 검사까지 간다 -- 여기서 멈추는 이유가 pass_on_hold 가 아니어야 한다.
  await assert.rejects(deductPass("org", held, { instructorId: "teacher", createdBy: "teacher",
    occurredAt: new Date(now.getTime() - 86400000) }, {
    now: () => settleAt, store: { commit: () => assert.fail("must not reach commit") },
  }), (error) => { assert.notEqual(error.code, "pass_on_hold"); assert.doesNotMatch(error.message, /pass_on_hold/); return true; });
});

test("direct deduction of a held pass writes nothing", async () => {
  await assert.rejects(deductPass("org", held, { instructorId: "teacher", createdBy: "teacher", occurredAt: now }, {
    now: () => now, store: { commit: () => assert.fail("must not write") },
  }), /pass_on_hold/);
});

/* 2026-11-30 대표: 홀딩은 회원이 원하는 날짜까지 ("27년 2월까지 홀딩").
   오늘부터 그 날까지 멈추고 다음 날 0시(한국)에 풀린다. */
test("hold through a chosen date resumes at Korean midnight after it and extends expiry by the same days", () => {
  // now = 2026-11-10 12:00 KST
  const through = holdThrough("2026-11-16", now);
  assert.equal(through.days, 7);
  assert.equal(through.holdUntil.toISOString(), "2026-11-16T15:00:00.000Z");
  const planned = planPassHold(pass, { action: "hold", until: "2026-11-16", days: 7, reason: "여행" }, now);
  assert.equal(planned.holdUntil.toISOString(), "2026-11-16T15:00:00.000Z");
  assert.equal(planned.expiresAt - pass.expiresAt, 7 * 86400000);
  assert.match(planned.reason, /^홀딩 7일 \(2026-11-16까지\) · 여행$/);
  const onHold = { ...pass, ...planned };
  assert.equal(isPassHeld(onHold, new Date("2026-11-16T14:59:59Z")), true);
  assert.equal(isPassHeld(onHold, new Date("2026-11-16T15:00:00Z")), false);
  // 오늘까지만 멈추면 1일
  assert.equal(holdThrough("2026-11-10", now).days, 1);
  // 한국 날짜로 센다 -- UTC 로는 아직 전날 밤이어도
  assert.equal(holdThrough("2026-11-10", new Date("2026-11-09T16:00:00Z")).days, 1);
});

test("hold through date rejects the past, over a year and malformed dates", () => {
  for (const until of ["2026-11-09", "2027-11-10", "2026-02-30", "2026/11/20", "내일"]) {
    assert.equal(holdThrough(until, now), null, until);
    assert.throws(() => planPassHold(pass, { action: "hold", until, days: 7, reason: "사유" }, now), /hold_until_invalid/);
  }
  assert.equal(holdThrough("2027-11-09", now).days, 365);
});

/* 2026-12-14 지민 팀장: "오늘 홀딩 풀린 분들은 오늘 수업을 못 넣을까요?" -- 오후에 해제하면 그 날 오전 수업이 막혔다. */
test("release resumes from 0시 of the release day, so that day's earlier lessons are usable", () => {
  const startAt = new Date("2026-12-10T01:00:00Z"); // 12-10 10시(한국)
  const hold = planPassHold(pass, { action: "hold", until: "2026-12-20", reason: "여행" }, startAt);
  const onHold = { ...pass, ...hold };
  const releaseAt = new Date("2026-12-14T06:00:00Z"); // 12-14 15시(한국)
  const release = planPassHold(onHold, { action: "release", reason: "복귀" }, releaseAt);
  const after = { ...onHold, ...release };
  assert.equal(release.holdUntil.toISOString(), "2026-12-13T15:00:00.000Z");
  assert.equal(holdBlocksLesson(after, new Date("2026-12-14T01:00:00Z"), releaseAt), false, "그 날 10시 수업");
  assert.equal(holdBlocksLesson(after, new Date("2026-12-13T05:00:00Z"), releaseAt), true, "전날 수업은 여전히 홀딩");
  /* 12-10 ~ 12-13 나흘 멈춤 -- 만료일은 나흘만 뒤로. */
  assert.equal(release.expiresAt - pass.expiresAt, 4 * 86400000);
  const lesson14 = { id: "s14", date: "2026-12-14", start: "10:00", end: "10:50", type: "개인레슨", attendees: [{ memberId: "m", status: "done" }] };
  const members = [{ id: "m", name: "회원", clientId: "c" }];
  const planned = planPassSelection({ lesson: lesson14, members, passes: [after], requireAttendance: false, now: releaseAt });
  assert.equal(planned.skips.some((row) => row.reason === "pass_on_hold"), false);
});

test("release on the day the hold started leaves no hold time and no extension", () => {
  const startAt = new Date("2026-12-14T01:00:00Z");
  const onHold = { ...pass, ...planPassHold(pass, { action: "hold", until: "2026-12-20", reason: "여행" }, startAt) };
  const release = planPassHold(onHold, { action: "release", reason: "취소" }, new Date("2026-12-14T06:00:00Z"));
  assert.equal(release.holdUntil.getTime(), startAt.getTime());
  assert.equal(release.expiresAt.getTime(), pass.expiresAt.getTime());
});

/* 2026-12-14 실제 사례: 일수로 건 옛 홀딩(11-30 07:54, 29일)을 12-14 에 해제 → 멈춘 날 14일(11-30 ~ 12-13), 만료 시각은 그대로 23:59. */
test("release refunds whole days, keeping the expiry time of day", () => {
  const base = { ...pass, expiresAt: new Date("2027-01-30T14:59:00Z") }; // 1/30 23:59 KST
  const startAt = new Date("2026-11-29T22:54:00Z"); // 11-30 07:54 KST
  const onHold = { ...base, ...planPassHold(base, { action: "hold", days: 29, reason: "임신" }, startAt) };
  const release = planPassHold(onHold, { action: "release", reason: "복귀" }, new Date("2026-12-14T02:20:00Z"));
  assert.equal(release.expiresAt.toISOString(), "2027-02-13T14:59:00.000Z"); // 2/13 23:59 KST
});
