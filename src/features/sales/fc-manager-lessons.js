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

/** 회원 선택 맨 위 줄의 설명 -- "이번 달 3/8회". 다 찼으면 고르지 못한다. */
export function fcManagerPickerLine(summary) {
  const used = Number(summary?.scheduled) || 0;
  if (summary?.full) return `이번 달 ${used}/${FC_LESSON_MONTHLY_CAP}회 · 다 찼어요`;
  return `이번 달 ${used}/${FC_LESSON_MONTHLY_CAP}회 · 회원권에서 빠지지 않아요`;
}
