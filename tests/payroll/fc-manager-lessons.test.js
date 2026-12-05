import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  FC_MANAGER_LESSON_TITLE, FC_MANAGER_STATUS, fcManagerMonth, fcManagerPickerLine, isFcManagerLesson,
} from "../../src/features/sales/fc-manager-lessons.js";

/* 2026-12-05 대표: "FC매니저 수업 넣기", "월 8회로 횟수 제한 표시", "수업했는지 안 했는지 체크 꼭, 규칙대로 수업료". */

const fc = (id, date, fcStatus) => ({ id, date, start: "10:00", personal: true, title: FC_MANAGER_LESSON_TITLE, ...(fcStatus ? { fcStatus } : {}) });

test("FC매니저 수업만 센다 -- 상담 · 휴무 · 회원 수업은 아니다", () => {
  assert.equal(isFcManagerLesson(fc("a", "2026-12-01")), true);
  assert.equal(isFcManagerLesson({ personal: true, title: "상담" }), false);
  assert.equal(isFcManagerLesson({ title: FC_MANAGER_LESSON_TITLE }), false);
});

test("그 달 진행 · 캔슬 · 체크 안 함, 수업료는 진행 25,000 · 캔슬 15,000", () => {
  const schedule = [
    fc("a", "2026-12-01", FC_MANAGER_STATUS.DONE), fc("b", "2026-12-02", FC_MANAGER_STATUS.DONE), fc("c", "2026-12-03", FC_MANAGER_STATUS.CANCEL),
    fc("d", "2026-12-04"), fc("e", "2026-12-20"), fc("z", "2026-11-30", FC_MANAGER_STATUS.DONE),
    { id: "x", date: "2026-12-01", personal: true, title: "상담" },
  ];
  const month = fcManagerMonth(schedule, "2026-12", { today: "2026-12-05" });
  assert.equal(month.scheduled, 5);
  assert.equal(month.done, 2);
  assert.equal(month.cancel, 1);
  assert.equal(month.unchecked, 2);
  assert.equal(month.uncheckedPast, 1, "지난 수업 중 체크 안 한 것만");
  assert.equal(month.totals.amount, 2 * 25000 + 15000, "체크 안 한 수업은 수업료에 없다");
  assert.equal(month.remaining, 3);
});

test("월 8회 -- 다 차면 표시가 바뀌고, 고치는 수업은 빼고 센다", () => {
  const schedule = Array.from({ length: 8 }, (_, index) => fc(`l${index}`, `2026-12-${String(index + 1).padStart(2, "0")}`));
  const full = fcManagerMonth(schedule, "2026-12");
  assert.equal(full.full, true);
  assert.equal(fcManagerPickerLine(full), "이번 달 8회 · 최대 8회 다 찼어요");
  const editing = fcManagerMonth(schedule, "2026-12", { excludeId: "l0" });
  assert.equal(editing.full, false);
  assert.equal(fcManagerPickerLine(fcManagerMonth(schedule.slice(0, 3), "2026-12")), "이번 달 3회 · 최대 8회 · 회원권에서 빠지지 않아요");
});

test("화면: 회원 선택 맨 위 · 진행/캔슬 체크 · FC 복지 수업에 일정 체크대로 넣기", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /value: FC_MANAGER_MEMBER_ID/);
  assert.match(app, /data-fc-manager-check/);
  assert.match(app, /data-fc-from-schedule/);
  /* 체크하면 그 달 FC 횟수로 자동 제출 -- 확정은 FC · 대표 · 총괄 (2026-12-05 "FC 수업하고 나면 급여 집계에 자동으로") */
  assert.match(app, /onFcChecked\?\.\(\{ month, done: rest\.done/);
  assert.match(app, /saveFcCounts\(organizationId, account\.id, month/);
  assert.match(app, /fcStatus: fcManagerPicked \? \(fcOverride \? fcOverride\.fcStatus : fcStatus\)/);
});

/* 2026-12-05 점검 뒤: 날짜 같이 넘기기 · 줄어들면 묻기 · 일정 탭 체크 안 한 수업 */
import { fcLessonDatesLine, fcManagerLessonDates, fcSubmitShrinks, fcUncheckedPast } from "../../src/features/sales/fc-manager-lessons.js";

const fcLesson = (id, date, fcStatus) => ({ id, date, personal: true, title: "FC매니저 수업", ...(fcStatus ? { fcStatus } : {}) });

test("체크한 FC매니저 수업 날짜 -- 날짜 순, 체크 안 한 것 · 다른 달은 빼고, 줄로", () => {
  const schedule = [fcLesson("b", "2026-12-05", "cancel"), fcLesson("a", "2026-12-03", "done"), fcLesson("c", "2026-12-08"), fcLesson("d", "2026-11-28", "done")];
  const dates = fcManagerLessonDates(schedule, "2026-12");
  assert.deepEqual(dates, [{ date: "2026-12-03", status: "done" }, { date: "2026-12-05", status: "cancel" }]);
  assert.equal(fcLessonDatesLine(dates), "12.3 진행 · 12.5 캔슬");
  assert.equal(fcLessonDatesLine(undefined), "");
});

test("이미 낸 횟수보다 줄어들면 묻는다 -- 늘거나 같으면 그냥, 확정 · 처음은 해당 없음", () => {
  const current = { status: "submitted", done: 5, cancel: 1 };
  assert.equal(fcSubmitShrinks(current, { done: 2, cancel: 0 }), true);
  assert.equal(fcSubmitShrinks(current, { done: 5, cancel: 1 }), false);
  assert.equal(fcSubmitShrinks(current, { done: 6, cancel: 1 }), false);
  assert.equal(fcSubmitShrinks(null, { done: 0, cancel: 0 }), false);
  assert.equal(fcSubmitShrinks({ status: "confirmed", done: 5, cancel: 1 }, { done: 1, cancel: 0 }), false);
});

test("일정 탭: 지난 FC매니저 수업 중 체크 안 한 것 (이번 달 · 지난달, 오늘 · 앞으로는 빼고)", () => {
  const schedule = [fcLesson("a", "2026-12-03"), fcLesson("b", "2026-12-04", "done"), fcLesson("c", "2026-11-20"), fcLesson("d", "2026-12-05"), fcLesson("e", "2026-10-30"), fcLesson("f", "2026-12-09")];
  assert.deepEqual(fcUncheckedPast(schedule, "2026-12-05").map((lesson) => lesson.id), ["c", "a"]);
  assert.deepEqual(fcUncheckedPast([fcLesson("x", "2025-12-20")], "2026-01-02").map((lesson) => lesson.id), ["x"]);
});

test("화면: 자동 제출은 날짜와 함께, 줄면 묻고, FC 확정 칸에 날짜, 일정 탭 띠", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /lessons: fcManagerLessonDates\(withThis, month\)/);
  assert.match(app, /fcSubmitShrinks\(current, \{ done, cancel \}\)[\s\S]{0,400}window\.confirm\(/);
  assert.match(app, /data-fc-board-dates/);
  assert.match(app, /data-fc-unchecked-banner/);
  assert.match(app, /급여 정정 요청 \$\{payCorrectionCount\}건/);
});
