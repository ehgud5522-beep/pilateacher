/**
 * FC매니저 수업 -- 일정에 넣고 · 했는지 체크하고 · 규칙대로 수업료 (2026-12-05 대표:
 *   "FC 수업하는 강사 지정되면 수업에 회원칸 맨 위에 FC매니저 수업 넣기로 해서 넣을 수 있게",
 *   "월 8회로 횟수 제한 표시도", "수업했는지 안 했는지 체크 꼭 해야 하고 규칙대로 수업료 나가야 함").
 *
 * - 그 달 FC 복지 수업 강사로 지정된 사람만 일정 등록 회원 선택 맨 위에 "FC매니저 수업" 이 선다.
 * - 일정에는 개인 일정(personal, title "FC매니저 수업")으로 남는다 -- FC 는 앱 회원이 아니고 회원권에서 빠질 것이 없다.
 * - 수업마다 [진행] / [캔슬] 을 체크한다 (fcStatus). 체크 안 한 수업은 수업료에 들어가지 않는다.
 * - 수업료 규칙은 그대로 functions/shared/fc-lessons.mjs: 진행 25,000 · 캔슬 15,000, 한 달 진행 + 캔슬 8회, FC · 대표 · 총괄 확정.
 *   일정 체크를 모아 FC 복지 수업 횟수로 넣는다 -- 저장 · 확정 길은 원래 길(saveFcCounts → confirmFcLessonMonth) 하나다.
 * 순수 함수다.
 */
import { FC_LESSON_MONTHLY_CAP, fcLessonTotals } from "../../../functions/shared/fc-lessons.mjs";

export const FC_MANAGER_LESSON_TITLE = "FC매니저 수업";
export const FC_MANAGER_MEMBER_ID = "__fc_manager__";
export const FC_MANAGER_STATUS = Object.freeze({ DONE: "done", CANCEL: "cancel" });

export const isFcManagerLesson = (lesson) => Boolean(lesson?.personal) && String(lesson?.title || "") === FC_MANAGER_LESSON_TITLE;
export const fcManagerStatusOf = (lesson) => (Object.values(FC_MANAGER_STATUS).includes(lesson?.fcStatus) ? lesson.fcStatus : "");

/**
 * 그 달 FC매니저 수업 -- 넣은 것 · 진행 · 캔슬 · 체크 안 함 · 남은 칸.
 * @param {Array<any>} schedule
 * @param {string} month YYYY-MM
 * @param {{ excludeId?: string, today?: string }} [options] excludeId: 지금 고치는 수업은 빼고 센다. today: 지난 수업 중 체크 안 한 것.
 */
export function fcManagerMonth(schedule, month, { excludeId = "", today = "" } = {}) {
  const lessons = (Array.isArray(schedule) ? schedule : [])
    .filter((lesson) => isFcManagerLesson(lesson) && String(lesson.date || "").slice(0, 7) === String(month) && String(lesson.id || "") !== String(excludeId || ""));
  const done = lessons.filter((lesson) => fcManagerStatusOf(lesson) === FC_MANAGER_STATUS.DONE).length;
  const cancel = lessons.filter((lesson) => fcManagerStatusOf(lesson) === FC_MANAGER_STATUS.CANCEL).length;
  const unchecked = lessons.filter((lesson) => !fcManagerStatusOf(lesson));
  return {
    scheduled: lessons.length, done, cancel,
    unchecked: unchecked.length,
    uncheckedPast: today ? unchecked.filter((lesson) => String(lesson.date || "") <= String(today)).length : 0,
    remaining: Math.max(0, FC_LESSON_MONTHLY_CAP - lessons.length),
    full: lessons.length >= FC_LESSON_MONTHLY_CAP,
    totals: fcLessonTotals({ done, cancel }),
  };
}

/** 회원 선택 맨 위 줄의 설명 -- "이번 달 3회 · 최대 8회". 8회는 상한이지 채울 목표가 아니다 (2026-12-05 대표 "꼭 8회 안 채워도 됨"). 다 찼으면 고르지 못한다. */
export function fcManagerPickerLine(summary) {
  const used = Number(summary?.scheduled) || 0;
  if (summary?.full) return `이번 달 ${used}회 · 최대 ${FC_LESSON_MONTHLY_CAP}회 다 찼어요`;
  return `이번 달 ${used}회 · 최대 ${FC_LESSON_MONTHLY_CAP}회 · 회원권에서 빠지지 않아요`;
}

/**
 * 체크한 FC매니저 수업의 날짜 (2026-12-05 대표: FC 가 확정할 때 언제 했는지 보이게). 날짜 순, 한 달 상한(8)까지.
 * 제출 문서(fcLessonMonths.lessons)에 그대로 들어간다 -- [{ date: "YYYY-MM-DD", status: "done" | "cancel" }].
 */
export function fcManagerLessonDates(schedule, month) {
  return (Array.isArray(schedule) ? schedule : [])
    .filter((lesson) => isFcManagerLesson(lesson) && String(lesson.date || "").slice(0, 7) === String(month) && fcManagerStatusOf(lesson))
    .map((lesson) => ({ date: String(lesson.date).slice(0, 10), status: fcManagerStatusOf(lesson) }))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, FC_LESSON_MONTHLY_CAP);
}

/** "12.3 진행 · 12.5 캔슬" -- 날짜가 없으면(직접 넣은 횟수) 빈 글자. */
export function fcLessonDatesLine(lessons) {
  const list = (Array.isArray(lessons) ? lessons : []).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(String(row?.date || "")));
  return list.map((row) => `${Number(row.date.slice(5, 7))}.${Number(row.date.slice(8, 10))} ${row.status === FC_MANAGER_STATUS.CANCEL ? "캔슬" : "진행"}`).join(" · ");
}

/**
 * 일정 체크로 자동 제출할 때 -- 이미 낸 횟수보다 줄어드나 (2026-12-05: 다른 기기 · 새 폰에서 일정이 덜 있으면 덮어쓰지 않게 묻는다).
 */
export const fcSubmitShrinks = (current, next) => Boolean(current) && current.status === "submitted"
  && (Number(next?.done) || 0) + (Number(next?.cancel) || 0) < (Number(current.done) || 0) + (Number(current.cancel) || 0);

/** 일정 탭 맨 위: 지난 FC매니저 수업 중 체크 안 한 것 (이번 달 · 지난달). */
export function fcUncheckedPast(schedule, today) {
  const day = String(today || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
  const year = Number(day.slice(0, 4));
  const monthNumber = Number(day.slice(5, 7));
  const previous = monthNumber === 1 ? `${year - 1}-12` : `${year}-${String(monthNumber - 1).padStart(2, "0")}`;
  return (Array.isArray(schedule) ? schedule : [])
    .filter((lesson) => isFcManagerLesson(lesson) && !fcManagerStatusOf(lesson)
      && [day.slice(0, 7), previous].includes(String(lesson.date || "").slice(0, 7)) && String(lesson.date || "") < day)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
