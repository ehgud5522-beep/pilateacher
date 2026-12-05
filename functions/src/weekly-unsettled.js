"use strict";

/**
 * 금요일 "이번 주 확정 안 된 수업" 알림 (2026-12-05 대표: "매주 금요일마다 알림으로 이번 주 수업 확정 안 된 수업 누구 있다고 알려 줘").
 *
 * 매주 금요일 저녁, 센터마다:
 *   - 강사: 이번 주(월 0시 ~ 지금, 한국 시각) 끝난 수업 중 아직 확정 안 된 것 → 자기 알림함 한 건 + 폰 푸시
 *   - 대표 · 총괄: 강사별 건수 요약 한 건 + 폰 푸시
 * "확정 안 됨" = 서버 수업 문서가 아직 scheduled (확정하면 completed, 지우면 cancelled · deletedAt). 회원이 없는 수업은 뺀다.
 * 서버에 일정이 없는 강사(일정 동기화 꺼짐)는 셀 수 없다 -- 그 강사에게는 가지 않는다.
 *
 * 한 주에 한 번만: 알림함 문서 id 가 주(週)마다 정해져 create 로 쓴다 (다시 돌아도 두 번 가지 않는다).
 * 푸시 문구에 회원 이름을 싣지 않는다 (잠금 화면). 강사 알림함에는 날짜 · 시각만.
 */

const KST_OFFSET_MS = 9 * 3600000;
const DAY_MS = 86400000;
const DEFAULT_LESSON_MS = 50 * 60000;
const OWNER_ROLES = ["owner", "area_manager"];
const MAX_LISTED = 10;
const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

const text = (value) => String(value ?? "").trim();
const millisOf = (value) => {
  if (!value) return NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  return new Date(value).getTime();
};
const isAlreadyExists = (error) => Number(error?.code) === 6 || text(error?.code) === "already-exists";

/** 이번 주 월요일 0시(한국 시각)와 주 이름 "2026-12-01". */
function weekOf(now) {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const back = (kst.getUTCDay() + 6) % 7; // 월요일까지 며칠
  const monday = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() - back);
  const start = new Date(monday - KST_OFFSET_MS);
  const key = new Date(monday).toISOString().slice(0, 10);
  return { start, key };
}

/** "12/3(수) 19:00" (한국 시각). */
function lessonLabel(startsAt) {
  const kst = new Date(startsAt + KST_OFFSET_MS);
  const pad = (number) => String(number).padStart(2, "0");
  return `${kst.getUTCMonth() + 1}/${kst.getUTCDate()}(${WEEKDAY[kst.getUTCDay()]}) ${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}`;
}

/**
 * 순수 함수: 이번 주 확정 안 된 수업 → 강사별 묶음.
 * @param {{ lessons: any[], now: Date, weekStart: Date }} input
 * @returns {Map<string, Array<{ id: string, startsAt: number, label: string }>>}
 */
function unsettledByInstructor({ lessons, now, weekStart }) {
  const result = new Map();
  for (const lesson of lessons || []) {
    if (text(lesson?.status) !== "scheduled" || lesson?.deletedAt) continue;
    const instructorId = text(lesson?.instructorId);
    if (!instructorId) continue;
    if (!(Array.isArray(lesson?.clientIds) && lesson.clientIds.some((id) => text(id)))) continue;
    const startsAt = millisOf(lesson?.startsAt);
    if (!Number.isFinite(startsAt) || startsAt < weekStart.getTime()) continue;
    const endsAt = Number.isFinite(millisOf(lesson?.endsAt)) && millisOf(lesson.endsAt) > startsAt ? millisOf(lesson.endsAt) : startsAt + DEFAULT_LESSON_MS;
    if (endsAt > now.getTime()) continue; // 아직 안 끝난 수업은 확정할 때가 아니다
    if (!result.has(instructorId)) result.set(instructorId, []);
    result.get(instructorId).push({ id: text(lesson.id), startsAt, label: lessonLabel(startsAt) });
  }
  for (const list of result.values()) list.sort((left, right) => left.startsAt - right.startsAt);
  return result;
}

const listed = (items) => {
  const shown = items.slice(0, MAX_LISTED).join(" · ");
  return items.length > MAX_LISTED ? `${shown} 외 ${items.length - MAX_LISTED}건` : shown;
};

/**
 * 알림함에 쓸 것 (순수 함수).
 * @returns {{ instructors: Array<{ uid: string, inboxId: string, title: string, body: string, pushBody: string, count: number }>, owners: Array<{ uid: string, inboxId: string, title: string, body: string, pushBody: string }> }}
 */
function weeklyUnsettledMessages({ byInstructor, members, weekKey }) {
  const nameOf = new Map((members || []).map((member) => [text(member?.userId), text(member?.displayName) || "이름 없음"]));
  const instructors = [...byInstructor].map(([uid, lessons]) => ({
    uid, count: lessons.length, inboxId: `weekly_unsettled_${weekKey}`,
    title: `[이번 주 확정 안 된 수업 ${lessons.length}건]`,
    body: `${listed(lessons.map((lesson) => lesson.label))} -- 일정에서 출석 · 확정해 주세요.`,
    pushBody: `이번 주 끝난 수업 중 확정 안 된 수업이 ${lessons.length}건 있어요. 앱에서 확정해 주세요.`,
  }));
  if (!instructors.length) return { instructors, owners: [] };
  const total = instructors.reduce((sum, item) => sum + item.count, 0);
  const summary = [...instructors].sort((left, right) => right.count - left.count || (nameOf.get(left.uid) || "").localeCompare(nameOf.get(right.uid) || "", "ko"))
    .map((item) => `${nameOf.get(item.uid) || "이름 없음"} ${item.count}건`);
  const owners = (members || [])
    .filter((member) => member?.status === "active" && OWNER_ROLES.includes(text(member?.role)) && text(member?.userId))
    .map((member) => ({
      uid: text(member.userId), inboxId: `weekly_unsettled_summary_${weekKey}`,
      title: `[이번 주 확정 안 된 수업 · 강사 ${instructors.length}명 ${total}건]`,
      body: listed(summary),
      pushBody: `이번 주 확정 안 된 수업: ${listed(summary)}`,
    }));
  return { instructors, owners };
}

/**
 * 한 센터를 돈다. 알림함 create(주마다 한 번) → 만든 것만 푸시.
 * @param {any} firestore Admin SDK
 * @param {{ organizationId: string, now: Date, push?: (target: any) => Promise<any>, stamp?: () => any }} input
 */
async function runWeeklyUnsettled(firestore, { organizationId, now, push = async () => null, stamp = () => new Date() }) {
  const { start, key } = weekOf(now);
  const centre = firestore.collection("organizations").doc(organizationId);
  const [lessonSnap, memberSnap] = await Promise.all([
    centre.collection("lessons").where("startsAt", ">=", start).where("startsAt", "<", now).get(),
    firestore.collection("memberships").where("organizationId", "==", organizationId).get(),
  ]);
  const lessons = lessonSnap.docs.map((document) => ({ id: document.id, ...document.data() }));
  const members = memberSnap.docs.map((document) => document.data());
  const byInstructor = unsettledByInstructor({ lessons, now, weekStart: start });
  const { instructors, owners } = weeklyUnsettledMessages({ byInstructor, members, weekKey: key });
  const out = { instructors: 0, owners: 0, duplicate: 0, pushed: [] };
  for (const [kind, list] of [["weekly_unsettled", instructors], ["weekly_unsettled_summary", owners]]) {
    for (const item of list) {
      try {
        await firestore.collection("users").doc(item.uid).collection("inbox").doc(item.inboxId).create({
          kind, organizationId, title: item.title, body: item.body, week: key, createdAt: stamp(),
        });
      } catch (error) {
        if (isAlreadyExists(error)) { out.duplicate += 1; continue; }
        throw error;
      }
      if (kind === "weekly_unsettled") out.instructors += 1; else out.owners += 1;
      const pushed = await push({ instructorUid: item.uid, inboxId: item.inboxId, kind, title: item.title, body: item.pushBody, organizationId });
      out.pushed.push(pushed?.push || "none");
    }
  }
  return out;
}

module.exports = { weekOf, lessonLabel, unsettledByInstructor, weeklyUnsettledMessages, runWeeklyUnsettled };
