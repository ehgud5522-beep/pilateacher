/**
 * 시간표에서 수업 카드를 끌어 날짜 · 시간 옮기기 (2026-12-09 대표 지시서). **순수 함수만** -- 그리기는 App.jsx WeekGrid.
 *
 * ── 원칙 ──
 * - 옮기기는 **같은 수업 문서의 날짜 · 시작 · 끝만** 바꾼다. 지우고 새로 만들지 않는다 -- id · 회원 · 강사 · 종류 ·
 *   길이 · 회원권 연결(deductFrom) · 메모 · 기록이 그대로다. 저장은 기존 수정 길(saveSchedule → mergeFormEdit)을 탄다.
 * - 출석 · 노쇼 · 차감 · 확정이 된 수업, 취소된 수업은 옮기지 않는다. 회차가 한 번 더 빠지거나 급여가 두 번 잡힐 틈을 없앤다.
 * - 겹침은 일정 등록과 같은 규칙(register-view.js registerClashState): 같은 회원이 그 시간 다른 수업에 있으면 막고,
 *   다른 일정과 겹치면 확인창에서 한 번 더 알린다. 따로 예약 체계를 만들지 않는다.
 */

import { freesSlot } from "./member-cancel-view.js";
import { registerClashState } from "./register-view.js";
import { isLockedBySettlement } from "./schedule-edit.js";

const text = (value) => String(value ?? "").trim();
const attendeesOf = (lesson) => (Array.isArray(lesson?.attendees) ? lesson.attendees : []);

/** 한 칸 -- 일정 등록의 분 선택(0 · 10 · 20 …)과 같다. */
export const MOVE_STEP_MIN = 10;
/** 폰 · 태블릿: 이만큼 꾹 누르면 옮기기가 켜진다. */
export const MOVE_LONG_PRESS_MS = 400;
/** 꾹 누르는 동안 이만큼 움직이면 스크롤로 본다. */
export const MOVE_TOUCH_SLOP = 8;
/** PC: 이만큼 끌면 옮기기. 그 전에 떼면 그냥 누르기(상세 열기). */
export const MOVE_MOUSE_SLOP = 5;

export const MOVE_BLOCK = Object.freeze({
  GONE: "gone",
  SETTLED: "settled",
  ATTENDED: "attended",
  CANCELLED: "cancelled",
  FC_CHECKED: "fc_checked",
  SAME_MEMBER: "same_member",
  OUT_OF_HOURS: "out_of_hours",
  PASS: "pass",
});

export const MOVE_COPY = Object.freeze({
  [MOVE_BLOCK.GONE]: "지워진 수업이라 옮길 수 없어요.",
  [MOVE_BLOCK.SETTLED]: "확정된 수업은 옮길 수 없어요.",
  [MOVE_BLOCK.ATTENDED]: "출석 · 노쇼 처리한 수업은 옮길 수 없어요. 출석을 먼저 되돌려 주세요.",
  [MOVE_BLOCK.CANCELLED]: "취소된 수업은 옮길 수 없어요.",
  [MOVE_BLOCK.FC_CHECKED]: "진행 · 캔슬을 체크한 FC매니저 수업은 옮길 수 없어요.",
  [MOVE_BLOCK.SAME_MEMBER]: "같은 회원의 다른 수업과 겹쳐요.",
  [MOVE_BLOCK.OUT_OF_HOURS]: "시간표 밖이에요.",
  [MOVE_BLOCK.PASS]: "그 날짜엔 회원권을 쓸 수 없어요 (기간 · 횟수 · 홀딩). 수업 관리에서 확인해 주세요.",
});

export const minuteOf = (hhmm) => {
  const [h, m] = text(hhmm).split(":").map(Number);
  return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : 0;
};
export const hhmmOf = (minutes) => {
  const value = Math.max(0, Math.round(minutes));
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
};

/** 수업 길이(분). 끝이 없으면 50분 -- 시간표 그리기와 같다. */
export function lessonDuration(lesson) {
  const start = minuteOf(lesson?.start);
  const end = minuteOf(lesson?.end);
  return end > start ? end - start : 50;
}

/** 이 카드를 끌 수 있는가. 안 되면 왜. */
export function movableLesson(lesson) {
  if (!lesson || lesson.deletedAt) return { ok: false, reason: MOVE_BLOCK.GONE };
  if (isLockedBySettlement(lesson) || lesson.restoredSettled) return { ok: false, reason: MOVE_BLOCK.SETTLED };
  if (lesson.personal) {
    return text(lesson.fcStatus) ? { ok: false, reason: MOVE_BLOCK.FC_CHECKED } : { ok: true, reason: "" };
  }
  if (lesson.groupCancelled) return { ok: false, reason: MOVE_BLOCK.CANCELLED };
  if (lesson.groupDone) return { ok: false, reason: MOVE_BLOCK.ATTENDED };
  const list = attendeesOf(lesson);
  if (list.some((attendee) => {
    const status = text(attendee?.status) || "booked";
    return status === "done" || status === "noshow" || Boolean(attendee?.deductFrom);
  })) return { ok: false, reason: MOVE_BLOCK.ATTENDED };
  if (freesSlot(lesson)) return { ok: false, reason: MOVE_BLOCK.CANCELLED };
  return { ok: true, reason: "" };
}

/** 옮긴 뒤의 수업. 날짜 · 시작 · 끝만 바뀐다 -- 길이는 그대로. */
export function movedLesson(lesson, { date, start }) {
  return { ...lesson, date: text(date), start: text(start), end: hhmmOf(minuteOf(start) + lessonDuration(lesson)) };
}

const activeMemberIds = (lesson) => {
  if (lesson?.personal) return [];
  return attendeesOf(lesson).filter((attendee) => text(attendee?.status) !== "cancel")
    .map((attendee) => text(attendee?.memberId)).filter(Boolean);
};

/**
 * 놓으려는 자리. { ok, same, reason, needsConfirm, clash, end }.
 * same: 제자리 (확인창 없이 돌아간다). needsConfirm: 다른 일정과 겹친다 -- 확인창이 말해 준다.
 */
export function moveTargetState({ lesson, schedule, date, start, dayStart = 8 * 60, dayEnd = 24 * 60 }) {
  const begin = minuteOf(start);
  const end = begin + lessonDuration(lesson);
  const base = { ok: false, same: false, reason: "", needsConfirm: false, clash: null, end: hhmmOf(end) };
  if (text(date) === text(lesson?.date) && text(start) === text(lesson?.start)) return { ...base, ok: true, same: true };
  if (begin < dayStart || end > dayEnd) return { ...base, reason: MOVE_BLOCK.OUT_OF_HOURS };
  const clashes = (Array.isArray(schedule) ? schedule : []).filter((other) => other?.date === text(date)
    && other.id !== lesson?.id && !other.deletedAt && !freesSlot(other)).filter((other) => {
    const a = minuteOf(other.start);
    const b = minuteOf(other.end) || a + 50;
    return begin < b && a < end;
  });
  const state = registerClashState({ clashes, memberIds: activeMemberIds(lesson), isNew: false, timeChanged: true });
  if (state.sameMember) return { ...base, reason: MOVE_BLOCK.SAME_MEMBER, clash: state.sameMember };
  return { ...base, ok: true, needsConfirm: state.needsConfirm, clash: clashes[0] || null };
}

/**
 * 회원권: 원래 시각엔 회원권으로 잡히던 회원이 새 시각엔 빠지면(기간 끝 · 홀딩 등) 막는다.
 * 원래부터 빠지던 회원은 옮겨도 달라지지 않으니 막지 않는다. 두 plan 은 planPassSelection 의 결과.
 */
export function newlySkippedMembers(beforePlan, afterPlan) {
  const before = new Set((beforePlan?.skips || []).map((row) => text(row?.memberId)));
  return (afterPlan?.skips || []).filter((row) => !before.has(text(row?.memberId)));
}

/**
 * 손가락 · 마우스의 세로 위치(y, 시간표 몸통 기준 px) → 분. 시간마다 높이가 다르다(빈 시간은 접힌다).
 * heights[i] 는 (hour0 + i)시 칸의 높이.
 */
export function minuteAtY(y, heights, hour0) {
  const list = Array.isArray(heights) ? heights : [];
  let acc = 0;
  for (let i = 0; i < list.length; i += 1) {
    const h = list[i];
    if (y < acc + h) return (hour0 + i) * 60 + Math.max(0, (y - acc) / h) * 60;
    acc += h;
  }
  return (hour0 + list.length) * 60;
}

/** 분을 한 칸(10분)에 붙이고, 수업이 시간표 안에 들어오게 자른다. */
export function snapStart(minutes, { duration, dayStart = 8 * 60, dayEnd = 24 * 60, step = MOVE_STEP_MIN }) {
  const snapped = Math.round(minutes / step) * step;
  const latest = Math.floor((dayEnd - duration) / step) * step;
  return Math.max(dayStart, Math.min(latest, snapped));
}

const DAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];
const dayLabel = (iso) => {
  const [y, m, d] = text(iso).split("-").map(Number);
  if (!y || !m || !d) return text(iso);
  const weekday = DAY_NAMES[new Date(y, m - 1, d).getDay()];
  return `${m}월 ${d}일(${weekday})`;
};

/** 확인창 · 끄는 동안 뜨는 글자. "12월 11일(목) 08:00~08:50" */
export function slotLabel(date, start, end) {
  return `${dayLabel(date)} ${text(start)}~${text(end)}`;
}

export function moveSummary(lesson, target) {
  const moved = movedLesson(lesson, target);
  return {
    before: slotLabel(lesson?.date, lesson?.start, hhmmOf(minuteOf(lesson?.start) + lessonDuration(lesson))),
    after: slotLabel(moved.date, moved.start, moved.end),
  };
}

/* ── 서버가 거절했을 때 (2026-12-09 v1.1) ──────────────────────────────────
   옮기기는 서버 함수 moveScheduledLesson 이 다시 검증한다(functions/src/lesson-move.js). 거절 · 실패는 원래 자리로 되돌리고
   이유를 종류별로 말한다 (CLAUDE.md §3). 연결 문제만 "다시 시도" -- 자동 재시도는 하지 않는다(사람이 다시 끌면 된다). */
export const MOVE_FAILURE = Object.freeze({
  CONFLICT: "conflict", RULE: "rule", PERMISSION: "permission", NOT_SYNCED: "not_synced", NETWORK: "network", UNKNOWN: "unknown",
});

const SERVER_COPY = Object.freeze({
  revision_conflict: [MOVE_FAILURE.CONFLICT, "다른 기기에서 먼저 바뀐 수업이에요. 최신 일정으로 맞춘 뒤 다시 옮겨 주세요."],
  same_member: [MOVE_FAILURE.RULE, MOVE_COPY[MOVE_BLOCK.SAME_MEMBER]],
  pass_expired: [MOVE_FAILURE.RULE, "그 날짜엔 회원권 기간이 끝나 옮길 수 없어요."],
  pass_on_hold: [MOVE_FAILURE.RULE, "그 날짜엔 회원권이 홀딩 중이라 옮길 수 없어요."],
  pass_unusable: [MOVE_FAILURE.RULE, MOVE_COPY[MOVE_BLOCK.PASS]],
  settled: [MOVE_FAILURE.RULE, MOVE_COPY[MOVE_BLOCK.SETTLED]],
  attended: [MOVE_FAILURE.RULE, MOVE_COPY[MOVE_BLOCK.ATTENDED]],
  cancelled: [MOVE_FAILURE.RULE, MOVE_COPY[MOVE_BLOCK.CANCELLED]],
  out_of_hours: [MOVE_FAILURE.RULE, "그 시간으로는 옮길 수 없어요."],
  time_step: [MOVE_FAILURE.RULE, "그 시간으로는 옮길 수 없어요."],
  time_invalid: [MOVE_FAILURE.RULE, "그 시간으로는 옮길 수 없어요."],
  not_lesson_instructor: [MOVE_FAILURE.PERMISSION, "이 수업을 옮길 권한이 없어요."],
  out_of_scope: [MOVE_FAILURE.PERMISSION, "이 수업을 옮길 권한이 없어요."],
  not_member: [MOVE_FAILURE.PERMISSION, "이 수업을 옮길 권한이 없어요."],
  unauthenticated: [MOVE_FAILURE.PERMISSION, "로그인이 풀려 옮기지 못했어요. 다시 로그인해 주세요."],
  lesson_not_found: [MOVE_FAILURE.NOT_SYNCED, "아직 센터 서버에 올라가지 않은 수업이에요. 잠시 뒤 다시 옮겨 주세요."],
});
const NETWORK_CODES = new Set(["unavailable", "deadline-exceeded", "timeout", "network", "internal", "resource-exhausted", "aborted_network"]);

/** 서버 오류 → { kind, reason, code, msg }. reason 은 서버가 준 이유, code 는 원본 코드(진단용). */
export function moveFailure(error) {
  const reason = text(error?.details?.reason) || text(error?.reason) || "";
  const code = text(error?.code).replace(/^functions\//, "") || "unknown";
  const known = SERVER_COPY[reason];
  if (known) return { kind: known[0], reason, code, msg: known[1] };
  if (NETWORK_CODES.has(code) || reason === "lesson_move_failed") {
    return { kind: MOVE_FAILURE.NETWORK, reason, code, msg: "연결이 불안정해 옮기지 못했어요. 원래 자리로 돌려놨어요 -- 다시 옮겨 주세요." };
  }
  return { kind: MOVE_FAILURE.UNKNOWN, reason, code, msg: `옮기지 못했어요 (코드 ${reason || code}). 원래 자리로 돌려놨어요.` };
}

/** 서버가 받아 준 뒤 기기 일정에 적을 것. 그사이 이 수업이 다른 경로로 바뀌었으면(번호가 다르면) null -- 최신을 덮지 않는다. */
export function applyServerMove(lesson, { baseRevision, revision, date, start }) {
  if (!lesson) return null;
  const local = Math.max(0, Number(lesson.syncRevision) || 0);
  if (local >= Number(revision)) return null;
  if (local !== Math.max(0, Number(baseRevision) || 0)) return null;
  return { ...movedLesson(lesson, { date, start }), syncRevision: Number(revision) };
}
