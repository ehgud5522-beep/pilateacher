/** 시간표 끌어 옮기기 (2026-12-09 대표 지시서). 같은 문서의 날짜 · 시간만, 출석 · 확정 · 취소는 못 옮김, 겹침은 등록과 같은 규칙. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  MOVE_BLOCK, MOVE_STEP_MIN, lessonDuration, minuteAtY, movableLesson, moveSummary, moveTargetState, movedLesson,
  newlySkippedMembers, snapStart,
} from "../../src/features/schedule/lesson-move.js";

const lesson = (over = {}) => ({
  id: "L1", date: "2026-12-10", start: "08:30", end: "09:20", type: "개인레슨", instructor: "u1", memo: "허리 조심",
  attendees: [{ memberId: "m1", status: "booked", deductFrom: null, noshowFee: null }], syncRevision: 3, ...over,
});

test("옮기면 날짜 · 시작 · 끝만 바뀐다 -- id · 회원 · 강사 · 종류 · 메모 · 회원권 연결 · 수정 번호는 그대로", () => {
  const before = lesson();
  const after = movedLesson(before, { date: "2026-12-11", start: "08:00" });
  assert.deepEqual(after, { ...before, date: "2026-12-11", start: "08:00", end: "08:50" });
  assert.equal(lessonDuration(after), lessonDuration(before));
});

test("같은 날 시간만 · 다른 날로 · 날짜와 시간 함께", () => {
  assert.equal(movedLesson(lesson(), { date: "2026-12-10", start: "10:10" }).end, "11:00");
  assert.equal(movedLesson(lesson(), { date: "2026-12-12", start: "08:30" }).date, "2026-12-12");
  const both = movedLesson(lesson({ end: "09:50" }), { date: "2026-12-13", start: "19:00" });
  assert.deepEqual([both.date, both.start, both.end], ["2026-12-13", "19:00", "20:20"]);
});

test("출석 · 노쇼 · 차감된 수업, 확정 · 다른 기기 확정, 취소, 체크한 FC 수업은 못 옮긴다", () => {
  assert.equal(movableLesson(lesson()).ok, true);
  assert.equal(movableLesson(lesson({ attendees: [{ memberId: "m1", status: "done" }] })).reason, MOVE_BLOCK.ATTENDED);
  assert.equal(movableLesson(lesson({ attendees: [{ memberId: "m1", status: "noshow" }] })).reason, MOVE_BLOCK.ATTENDED);
  assert.equal(movableLesson(lesson({ attendees: [{ memberId: "m1", status: "cancel", deductFrom: "p1" }] })).reason, MOVE_BLOCK.ATTENDED, "차감된 취소");
  assert.equal(movableLesson(lesson({ settledElsewhereAt: "2026-12-10T00:00:00Z" })).reason, MOVE_BLOCK.SETTLED);
  assert.equal(movableLesson(lesson({ restoredSettled: true })).reason, MOVE_BLOCK.SETTLED);
  assert.equal(movableLesson(lesson({ attendees: [{ memberId: "m1", status: "cancel" }] })).reason, MOVE_BLOCK.CANCELLED);
  assert.equal(movableLesson(lesson({ groupCancelled: true, attendees: [] })).reason, MOVE_BLOCK.CANCELLED);
  assert.equal(movableLesson(lesson({ groupDone: true, attendees: [] })).reason, MOVE_BLOCK.ATTENDED);
  assert.equal(movableLesson({ ...lesson(), deletedAt: 1 }).reason, MOVE_BLOCK.GONE);
  assert.equal(movableLesson(lesson({ personal: true, attendees: [], fcStatus: "done" })).reason, MOVE_BLOCK.FC_CHECKED);
  assert.equal(movableLesson(lesson({ personal: true, attendees: [], title: "휴무" })).ok, true, "개인 일정은 옮길 수 있다");
  // 듀엣에서 한 사람만 취소 -- 남은 사람 수업이라 옮길 수 있다.
  assert.equal(movableLesson(lesson({ attendees: [{ memberId: "m1", status: "booked" }, { memberId: "m2", status: "cancel" }] })).ok, true);
});

test("같은 회원의 다른 수업과 겹치면 막고, 다른 일정과 겹치면 확인창에서 알린다 (등록과 같은 규칙)", () => {
  const me = lesson();
  const sameMember = lesson({ id: "L2", date: "2026-12-11", start: "08:00", end: "08:50" });
  const other = lesson({ id: "L3", date: "2026-12-11", start: "10:00", end: "10:50", attendees: [{ memberId: "m9", status: "booked" }] });
  const schedule = [me, sameMember, other];
  const blocked = moveTargetState({ lesson: me, schedule, date: "2026-12-11", start: "08:20" });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, MOVE_BLOCK.SAME_MEMBER);
  assert.equal(blocked.clash.id, "L2");
  const warn = moveTargetState({ lesson: me, schedule, date: "2026-12-11", start: "09:30" });
  assert.equal(warn.ok, true);
  assert.equal(warn.needsConfirm, true);
  assert.equal(warn.clash.id, "L3");
  const free = moveTargetState({ lesson: me, schedule, date: "2026-12-11", start: "11:00" });
  assert.deepEqual([free.ok, free.needsConfirm], [true, false]);
  // 바로 붙은 시간은 겹침이 아니다.
  assert.equal(moveTargetState({ lesson: me, schedule, date: "2026-12-11", start: "08:50" }).needsConfirm, false);
});

test("취소로 빈 시간 · 지운 일정은 겹침이 아니다 · 자기 자리는 '제자리'", () => {
  const me = lesson();
  const cancelled = lesson({ id: "L2", date: "2026-12-11", start: "08:00", end: "08:50", attendees: [{ memberId: "m1", status: "cancel" }] });
  const deleted = { ...lesson({ id: "L3", date: "2026-12-11", start: "08:00" }), deletedAt: 1 };
  const state = moveTargetState({ lesson: me, schedule: [me, cancelled, deleted], date: "2026-12-11", start: "08:00" });
  assert.deepEqual([state.ok, state.needsConfirm], [true, false]);
  assert.equal(moveTargetState({ lesson: me, schedule: [me], date: me.date, start: me.start }).same, true);
});

test("시간표 밖(8시 전 · 자정 넘김)은 못 놓는다", () => {
  assert.equal(moveTargetState({ lesson: lesson(), schedule: [], date: "2026-12-11", start: "07:50" }).reason, MOVE_BLOCK.OUT_OF_HOURS);
  assert.equal(moveTargetState({ lesson: lesson(), schedule: [], date: "2026-12-11", start: "23:30" }).reason, MOVE_BLOCK.OUT_OF_HOURS);
});

test("회원권: 원래 시각엔 잡히던 회원이 새 시각에 빠지면 막는다 -- 원래부터 빠지던 회원은 그대로", () => {
  const before = { skips: [{ memberId: "m2", reason: "no_pass" }] };
  const after = { skips: [{ memberId: "m2", reason: "no_pass" }, { memberId: "m1", reason: "no_pass" }] };
  assert.deepEqual(newlySkippedMembers(before, after).map((row) => row.memberId), ["m1"]);
  assert.deepEqual(newlySkippedMembers(before, before), []);
});

test("세로 위치 → 분: 접힌 시간(20px)과 펼친 시간(64px)이 섞여도 맞다 · 10분 칸 · 시간표 안으로", () => {
  const heights = [64, 20, 64]; // 8시 · 9시(접힘) · 10시
  assert.equal(minuteAtY(0, heights, 8), 480);
  assert.equal(minuteAtY(32, heights, 8), 510);
  assert.equal(minuteAtY(64 + 10, heights, 8), 570);
  assert.equal(minuteAtY(84 + 16, heights, 8), 615);
  assert.equal(minuteAtY(999, heights, 8), 660);
  assert.equal(MOVE_STEP_MIN, 10);
  assert.equal(snapStart(514, { duration: 50 }), 510);
  assert.equal(snapStart(300, { duration: 50 }), 480);
  assert.equal(snapStart(1430, { duration: 50 }), 1390, "끝이 자정을 넘지 않게");
});

test("확인창 글자: 기존 · 변경", () => {
  assert.deepEqual(moveSummary(lesson(), { date: "2026-12-11", start: "08:00" }), {
    before: "12월 10일(목) 08:30~09:20",
    after: "12월 11일(금) 08:00~08:50",
  });
});

test("App: 끌기는 롱프레스 0.4초 · 확인창 · 저장은 기존 수정 길(saveSchedule) -- 지우고 새로 만들지 않는다", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /data-lesson-move-confirm/);
  assert.match(app, /수업 일정을 변경할까요\?/);
  const move = app.slice(app.indexOf("const moveSchedule = "), app.indexOf("const moveSchedule = ") + 3000);
  assert.match(move, /saveSchedule\(/);
  assert.doesNotMatch(move, /deleteSchedule\(|operation: "create"/);
});

test("서버 거절 문구 (v1.1): 이유마다 따로 · 원본 코드 함께 · 연결 문제만 '다시'", async () => {
  const { MOVE_FAILURE, moveFailure } = await import("../../src/features/schedule/lesson-move.js");
  const http = (code, reason) => Object.assign(new Error(reason), { code: `functions/${code}`, details: { reason } });
  assert.equal(moveFailure(http("aborted", "revision_conflict")).kind, MOVE_FAILURE.CONFLICT);
  assert.match(moveFailure(http("failed-precondition", "pass_expired")).msg, /기간이 끝나/);
  assert.match(moveFailure(http("failed-precondition", "pass_on_hold")).msg, /홀딩/);
  assert.equal(moveFailure(http("permission-denied", "not_lesson_instructor")).kind, MOVE_FAILURE.PERMISSION);
  assert.equal(moveFailure(http("not-found", "lesson_not_found")).kind, MOVE_FAILURE.NOT_SYNCED);
  const offline = moveFailure(Object.assign(new Error("x"), { code: "functions/unavailable" }));
  assert.deepEqual([offline.kind, offline.code], [MOVE_FAILURE.NETWORK, "unavailable"]);
  assert.match(offline.msg, /원래 자리로/);
  const odd = moveFailure(Object.assign(new Error("x"), { code: "functions/weird" }));
  assert.equal(odd.kind, MOVE_FAILURE.UNKNOWN);
  assert.match(odd.msg, /코드 weird/, "코드 없는 오류 문구 금지");
});

test("서버가 받아 준 뒤 기기에 적기 (v1.1): 번호가 맞을 때만 -- 그사이 다른 경로로 바뀌었거나 이미 받은 최신이면 덮지 않는다", async () => {
  const { applyServerMove } = await import("../../src/features/schedule/lesson-move.js");
  const applied = applyServerMove(lesson(), { baseRevision: 3, revision: 4, date: "2026-12-11", start: "10:00" });
  assert.deepEqual([applied.id, applied.date, applied.start, applied.end, applied.syncRevision, applied.memo], ["L1", "2026-12-11", "10:00", "10:50", 4, "허리 조심"]);
  assert.equal(applyServerMove(lesson({ syncRevision: 4, date: "2026-12-11", start: "10:00" }), { baseRevision: 3, revision: 4, date: "2026-12-11", start: "10:00" }), null, "실시간 반영이 이미 적음");
  assert.equal(applyServerMove(lesson({ syncRevision: 5 }), { baseRevision: 3, revision: 4, date: "2026-12-11", start: "10:00" }), null, "더 새 것");
  assert.equal(applyServerMove(lesson({ syncRevision: 2 }), { baseRevision: 3, revision: 4, date: "2026-12-11", start: "10:00" }), null);
});

test("App (v1.1): 센터 수업은 서버 함수로만 옮기고, 받아 준 뒤에야 기기에 적는다(fromServer) · 저장 중 다시 옮기기 막음", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  const move = app.slice(app.indexOf("const moveSchedule = "), app.indexOf("const deleteSchedule = (id) =>"));
  assert.match(move, /fbMoveScheduledLesson\(/);
  assert.match(move, /moveInFlightRef\.current\.has\(lessonId\)/);
  assert.match(move, /saveDb\(next, undefined, \{ fromServer: true \}\)/);
  assert.ok(move.indexOf("fbMoveScheduledLesson(") < move.indexOf("saveDb(next"), "서버가 먼저");
  assert.match(move, /setPendingMoves/);
});

test("끌기 확인창: 회원 수업은 [복사하기] 도 -- 복사는 새 수업 저장 길(saveSchedule(plan.lesson, null)), 원본은 그대로", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /data-lesson-move-copy/);
  assert.match(app, /수업을 변경하거나 복사할까요\?/);
  const copy = app.slice(app.indexOf("const copySchedule = "), app.indexOf("const moveSchedule = "));
  assert.match(copy, /planLessonCopy\(/);
  assert.match(copy, /saveSchedule\(plan\.lesson, null\)/);
  assert.doesNotMatch(copy, /deleteSchedule|fbMoveScheduledLesson/);
  assert.match(copy, /FC_MANAGER_MEMBER_ID/, "FC매니저 수업은 복사로 만들지 않는다(월 횟수 확인은 등록 화면에만)");
});

test("끌어 복사의 잔여는 센터 명부에서 -- 회원권 두 장이면 합쳐서, 기기 목록 0 으로 막지 않는다 (2026-12-12 양산 제보)", async () => {
  const { planLessonCopy } = await import("../../src/features/schedule/repeat-lesson.js");
  /* 명부의 잔여(orgRemaining)는 쓸 수 있는 회원권을 모두 더한 값 -- 앞 회원권 0 + 다음 회원권 8 = 8. */
  const roster = new Map([["m1", { id: "m1", orgRemaining: 8, regular: 0, service: 0 }]]);
  const device = new Map([["m1", { id: "m1" }]]);
  const left = (m) => (Number(m?.orgRemaining) || 0) + (Number(m?.regular) || 0) + (Number(m?.service) || 0);
  const base = { lesson: lesson(), schedule: [lesson()], newId: "N1", date: "2026-12-17", start: "08:30" };
  assert.equal(planLessonCopy({ ...base, remainingOf: (id) => left(device.get(id)) }).block, "no_remaining", "예전: 기기 목록이라 0");
  assert.equal(planLessonCopy({ ...base, remainingOf: (id) => left(roster.get(id) || device.get(id)) }).block, null, "이제: 명부");
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  const copy = app.slice(app.indexOf("const copySchedule = "), app.indexOf("const moveSchedule = "));
  assert.match(copy, /const memberForCopy = \(id\) => \(organizationRoster \? rosterMembersRef\.current\.find/);
  assert.match(copy, /remainingOf: \(id\) => left\(memberForCopy\(id\)\)/);
  assert.doesNotMatch(copy, /left\(current\.members/);
});
