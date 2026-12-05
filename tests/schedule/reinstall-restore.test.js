/**
 * 앱을 지우고 다시 깐 뒤 일정 되찾기 (2026-12-05 대표: 1.1.66 이 켜지자마자 꺼져 지우고 다시 깔았더니 11월 일정이 11월 말까지 다 사라짐).
 *   1. 서버에서 받을 때 확정된 수업도 잠근 채로 넣는다 (전에는 기기에 없으면 건너뜀)
 *   2. 지난달 1일부터 리스너 범위 전까지 기기마다 한 번 더 받는다
 *   3. 달력에서 확정됨 / 확정 안 됨이 갈린다
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { backfillMarkKey, backfillWindow, mergeServerLessons, syncWindow } from "../../src/features/schedule/schedule-sync.js";
import { CONFIRM_STATE, canEditLessonInfo, lessonConfirmState, lessonDeletePolicy, DELETE_MODE } from "../../src/features/schedule/schedule-edit.js";
import { needsSettlement } from "../../src/features/schedule/lesson-settlement.js";

const ROSTER = [{ id: "m-1", name: "하나", orgClientId: "client-1" }, { id: "m-2", name: "두리", orgClientId: "client-2" }];
const doc = (id, extra = {}) => ({
  id, lessonId: id, status: "scheduled", date: "2026-11-10",
  startsAt: new Date(2026, 10, 10, 19, 0), endsAt: new Date(2026, 10, 10, 19, 50),
  clientIds: ["client-1"], scheduleType: "개인레슨", room: "1번룸", equipmentIds: [], revision: 2, instructorId: "me",
  updatedAt: new Date(2026, 10, 10, 20, 0), ...extra,
});
const merge = (schedule, docs) => mergeServerLessons({ schedule, docs, rosterMembers: ROSTER, staffName: "정강사" });

test("빈 기기: 확정된 수업도 잠근 채로 돌아온다 · 예정 수업도 돌아온다 · 지운 수업은 안 돌아온다", () => {
  const result = merge([], [
    doc("done1", { status: "completed" }),
    doc("open1", { date: "2026-11-12", startsAt: new Date(2026, 10, 12, 10, 0), endsAt: new Date(2026, 10, 12, 10, 50) }),
    doc("gone", { status: "completed", deletedAt: new Date() }),
    doc("cancel", { status: "cancelled", deletedAt: new Date() }),
  ]);
  const byId = new Map(result.schedule.map((entry) => [entry.id, entry]));
  assert.deepEqual([...byId.keys()].sort(), ["done1", "open1"]);
  const done = byId.get("done1");
  assert.ok(done.settledElsewhereAt, "확정 수업은 잠김");
  assert.equal(done.restoredSettled, true);
  assert.deepEqual(done.attendees.map((attendee) => [attendee.memberId, attendee.status, attendee.deductFrom]), [["m-1", "done", null]]);
  assert.equal(canEditLessonInfo(done), false, "날짜 · 회원을 못 고침");
  assert.equal(lessonDeletePolicy(done).mode, DELETE_MODE.BLOCKED, "못 지움");
  assert.equal(needsSettlement(done, { now: new Date(2026, 10, 20) }), false, "다시 확정하라고 하지 않음");
  assert.equal(result.summary.added, 2);
});

test("이미 기기에 있는 확정 수업은 예전처럼 잠금만 (두 번 넣지 않음)", () => {
  const local = { id: "done1", date: "2026-11-10", start: "19:00", end: "19:50", attendees: [{ memberId: "m-1", status: "done" }], syncRevision: 1 };
  const result = merge([local], [doc("done1", { status: "completed" })]);
  assert.equal(result.schedule.length, 1);
  assert.ok(result.schedule[0].settledElsewhereAt);
  assert.equal(result.summary.added, 0);
  assert.equal(result.summary.lockedElsewhere, 1);
});

test("명부에 없는 회원뿐인 확정 수업은 넣지 않는다 (빈 칸 수업이 생기지 않게)", () => {
  const result = merge([], [doc("x", { status: "completed", clientIds: ["unknown"] })]);
  assert.equal(result.schedule.length, 0);
  assert.deepEqual(result.unmatchedClientIds, ["unknown"]);
});

test("한 번 더 받는 범위: 지난달 1일 ~ 리스너 시작 전, 기기마다 한 번 (달이 바뀌면 다시)", () => {
  const now = new Date(2026, 11, 5, 9, 0);
  const range = backfillWindow(now);
  assert.deepEqual(range.from, new Date(2026, 10, 1));
  assert.deepEqual(range.to, syncWindow(now).from);
  assert.equal(range.mark, "2026-11");
  assert.equal(backfillWindow(new Date(2026, 11, 31)).mark, "2026-11");
  assert.equal(backfillMarkKey("uid-1"), "pilateacher.scheduleBackfill.uid-1");
  /* 리스너 범위(14일 전)가 이미 지난달 1일보다 앞이면 받을 것이 없다. */
  assert.equal(backfillWindow(new Date(2026, 11, 14, 9)).to <= backfillWindow(new Date(2026, 11, 14, 9)).from ? "x" : "ok", "ok");
});

test("달력 표시: 확정됨 · 확정 안 됨(끝났는데) · 아직(안 끝남 · 개인 일정 · 전원 취소)", () => {
  const now = new Date(2026, 11, 5, 12, 0);
  const base = { id: "a", date: "2026-12-04", start: "10:00", end: "10:50", attendees: [{ memberId: "m-1", status: "booked" }] };
  assert.equal(lessonConfirmState(base, now), CONFIRM_STATE.UNSETTLED, "출석을 안 눌렀어도 끝났으면 확정 안 됨");
  assert.equal(lessonConfirmState({ ...base, attendees: [{ memberId: "m-1", status: "done" }] }, now), CONFIRM_STATE.UNSETTLED);
  assert.equal(lessonConfirmState({ ...base, orgSettledAt: "2026-12-04T11:00:00Z" }, now), CONFIRM_STATE.SETTLED);
  assert.equal(lessonConfirmState({ ...base, settledElsewhereAt: "2026-12-04T11:00:00Z" }, now), CONFIRM_STATE.SETTLED);
  assert.equal(lessonConfirmState({ ...base, date: "2026-12-06" }, now), CONFIRM_STATE.OPEN, "아직 안 끝남");
  assert.equal(lessonConfirmState({ ...base, personal: true }, now), CONFIRM_STATE.OPEN);
  assert.equal(lessonConfirmState({ ...base, attendees: [{ memberId: "m-1", status: "cancel" }] }, now), CONFIRM_STATE.OPEN);
  assert.equal(lessonConfirmState({ ...base, attendees: [] }, now), CONFIRM_STATE.OPEN);
});

test("앱 연결: 달력이 확정 안 됨을 주황 점선으로 · 한 번 더 받기 · 금요일 알림을 누르면 확정할 수업 목록", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /lessonConfirmState\(s\) === CONFIRM_STATE\.UNSETTLED/);
  assert.match(app, /b\.unsettled \? `1\.5px dashed \$\{WARN\}`/);
  assert.match(app, /confirmMarks=\{organizationMode\}/);
  assert.match(app, /readMyLessons\(\{ organizationId, instructorId: accountId, from: range\.from, to: range\.to \}\)/);
  assert.match(app, /INBOX_KIND\.WEEKLY_UNSETTLED\) \{ setInboxOpen\(false\); setQueueOpen\(true\)/);
  assert.match(app, /!s\.restoredSettled && list\.some/, "다시 받은 확정 수업은 기록 필요 점을 안 찍음");
});
