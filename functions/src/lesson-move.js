"use strict";

/**
 * 시간표 끌어 옮기기 -- 서버 검증 (2026-12-09 대표 지시서 v1.1).
 *
 * ── 왜 서버인가 ──
 * 화면(src/features/schedule/lesson-move.js)도 같은 것을 보지만 화면 판정만 믿지 않는다. 옮기기는 이 함수
 * 하나로만 서버 수업 문서(lessons/{id})를 바꾼다 -- 앱은 서버가 받아 준 뒤에야 기기에 저장한다.
 *
 * ── 한 트랜잭션 안에서 ──
 *   1. 권한: 그 수업의 강사 본인, 대표 · 총괄, 또는 그 지점을 맡은 FC매니저
 *   2. 수정 번호(revision): 기기가 본 번호와 다르면 거절 -- 다른 기기가 먼저 고쳤다 (되돌리기도 같다)
 *   3. 확정(completed) · 취소 · 출석/노쇼가 적힌 수업은 거절 -- 회차 · 급여가 두 번 잡히지 않게
 *   4. 같은 회원이 새 시간에 다른 수업이 있으면 거절. 다른 회원과 겹침은 허용(기존 정책: 경고 후 허용)
 *   5. 회원권: 원래 시각엔 쓸 수 있던 회원이 새 시각엔 못 쓰면(만료 · 홀딩) 거절
 *
 * ── 동시에 두 기기가 ──
 * 같은 회원을 같은 날로 옮기는 두 요청은 (회원, 날짜) 잠금 문서 lessonClientLocks/{clientId}_{date} 를 함께
 * 읽고 쓴다. 트랜잭션은 읽은 문서가 그사이 바뀌면 다시 돈다 -- 두 번째 요청은 첫 번째가 옮긴 수업을 보고 거절된다.
 *
 * ── 회원 알림 ──
 * 일정 변경 알림은 **같은 트랜잭션에서** notificationSends 에 "pending" 으로 적는다 -- 저장이 안 되면 알림도 없다.
 * 보내기는 저장 뒤에 따로 한다(member-push.js deliverLessonMoveNotice). 실패해도 저장은 그대로이고 1분마다 다시 본다.
 *
 * 로그에는 이름 · 번호를 남기지 않는다 (§7).
 */

const text = (value) => String(value ?? "").trim();
const MINUTE = 60 * 1000;
const KST_MS = 9 * 60 * MINUTE;
const DAY_START = 8 * 60;
const DAY_END = 24 * 60;
const STEP = 10;
/** 이 상태의 출석이 있으면 이미 수업을 처리한 것이다. */
const DONE_ATTENDANCE = new Set(["attended", "noshow"]);

class LessonMoveError extends Error {
  constructor(httpsCode, reason, details = {}) {
    super(reason);
    this.httpsCode = httpsCode;
    this.reason = reason;
    this.details = details;
  }
}

const toMillis = (value) => {
  if (value === null || value === undefined || value === "") return NaN;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "object" && Number.isFinite(value.seconds)) return value.seconds * 1000;
  return new Date(value).getTime();
};

/** "2026-12-11" + "08:00" → 한국 시각의 그 순간. 틀리면 null. */
function kstInstant(date, hhmm) {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(date));
  const time = /^(\d{2}):(\d{2})$/.exec(text(hhmm));
  if (!day || !time) return null;
  const [y, m, d] = day.slice(1).map(Number);
  const [h, mi] = time.slice(1).map(Number);
  if (h > 23 || mi > 59) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return new Date(Date.UTC(y, m - 1, d, h, mi) - KST_MS);
}

/** 그 순간의 한국 날짜 "YYYY-MM-DD". */
function kstDay(ms) {
  const at = new Date(ms + KST_MS);
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}-${String(at.getUTCDate()).padStart(2, "0")}`;
}

/** 그 시각에 이 회원권으로 수업할 수 있는가 -- 활성 · 남은 회차 · 만료 전 · 홀딩 밖. */
function passUsableAt(pass, at) {
  if (!pass || text(pass.status) !== "active") return false;
  const remaining = pass.remainingCount;
  if (!(typeof remaining === "number" && Number.isInteger(remaining) && remaining > 0)) return false;
  const expiry = toMillis(pass.expiresAt);
  if (Number.isFinite(expiry) && expiry < at) return false;
  const from = toMillis(pass.holdFrom);
  const until = toMillis(pass.holdUntil);
  if (Number.isFinite(from) && Number.isFinite(until) && from <= at && at < until) return false;
  return true;
}

/** 왜 못 쓰는가 -- 화면 문구를 가른다. */
function passBlockReason(passes, at) {
  const live = passes.filter((pass) => text(pass?.status) === "active");
  const held = live.some((pass) => {
    const from = toMillis(pass.holdFrom);
    const until = toMillis(pass.holdUntil);
    return Number.isFinite(from) && Number.isFinite(until) && from <= at && at < until;
  });
  if (held) return "pass_on_hold";
  const expired = live.some((pass) => Number.isFinite(toMillis(pass.expiresAt)) && toMillis(pass.expiresAt) < at);
  return expired ? "pass_expired" : "pass_unusable";
}

function scopedLocations(data) {
  const many = Array.isArray(data?.locationIds) ? data.locationIds.map(text).filter(Boolean) : [];
  if (many.length) return many;
  const one = text(data?.locationId);
  return one ? [one] : [];
}

/** 이 사람이 이 수업을 옮겨도 되는가. 거절이면 이유. */
function moveAuthority({ callerUid, membership, lesson, isOwnerLevel }) {
  if (!callerUid) return "unauthenticated";
  if (!membership || text(membership.status) !== "active") return "not_member";
  if (isOwnerLevel(membership)) return "";
  if (text(membership.role) === "manager") {
    const mine = scopedLocations(membership);
    if (!mine.length || !text(lesson?.locationId) || mine.includes(text(lesson.locationId))) return "";
    return "out_of_scope";
  }
  return text(lesson?.instructorId) === text(callerUid) ? "" : "not_lesson_instructor";
}

function validateInput({ organizationId, lessonId, date, start, baseRevision }) {
  if (!text(organizationId) || !text(lessonId)) throw new LessonMoveError("invalid-argument", "lesson_required");
  if (!kstInstant(date, start)) throw new LessonMoveError("invalid-argument", "time_invalid");
  const minutes = Number(text(start).slice(0, 2)) * 60 + Number(text(start).slice(3, 5));
  if (minutes % STEP !== 0) throw new LessonMoveError("invalid-argument", "time_step");
  if (!Number.isInteger(Number(baseRevision)) || Number(baseRevision) < 0) throw new LessonMoveError("invalid-argument", "revision_required");
  return minutes;
}

/**
 * @param {{ firestore: any, membershipId: (org: string, uid: string) => string, isOwnerLevel: (m: any) => boolean,
 *   serverTimestamp?: () => any, now?: () => Date, deliver?: (noticeIds: string[]) => Promise<any>, log?: Function }} deps
 */
function createLessonMoveService({ firestore, membershipId, isOwnerLevel, serverTimestamp = () => new Date(), now = () => new Date(), deliver = null, log = () => {} }) {
  async function move({ callerUid, organizationId, lessonId, date, start, baseRevision, deviceId = "" }) {
    if (!text(callerUid)) throw new LessonMoveError("unauthenticated", "unauthenticated");
    const startMin = validateInput({ organizationId, lessonId, date, start, baseRevision });
    const org = firestore.collection("organizations").doc(text(organizationId));
    const lessonRef = org.collection("lessons").doc(text(lessonId));
    const membershipRef = firestore.collection("memberships").doc(membershipId(text(organizationId), text(callerUid)));

    const outcome = await firestore.runTransaction(async (tx) => {
      const [lessonSnap, membershipSnap] = [await tx.get(lessonRef), await tx.get(membershipRef)];
      if (!lessonSnap.exists) throw new LessonMoveError("not-found", "lesson_not_found");
      const lesson = lessonSnap.data() || {};
      const refusal = moveAuthority({ callerUid: text(callerUid), membership: membershipSnap.exists ? membershipSnap.data() : null, lesson, isOwnerLevel });
      if (refusal) throw new LessonMoveError(refusal === "unauthenticated" ? "unauthenticated" : "permission-denied", refusal);

      const status = text(lesson.status);
      if (status === "completed") throw new LessonMoveError("failed-precondition", "settled");
      if (status === "cancelled" || lesson.deletedAt) throw new LessonMoveError("failed-precondition", "cancelled");
      const revision = Math.max(0, Number(lesson.revision) || 0);
      if (revision !== Number(baseRevision)) throw new LessonMoveError("aborted", "revision_conflict", { revision });

      const oldStart = toMillis(lesson.startsAt);
      const oldEnd = toMillis(lesson.endsAt);
      const duration = Number.isFinite(oldStart) && Number.isFinite(oldEnd) && oldEnd > oldStart ? oldEnd - oldStart : 50 * MINUTE;
      if (startMin < DAY_START || startMin + duration / MINUTE > DAY_END) throw new LessonMoveError("invalid-argument", "out_of_hours");
      const newStart = kstInstant(date, start).getTime();
      const newEnd = newStart + duration;
      if (newStart === oldStart) return { unchanged: true, revision, startsAt: oldStart, endsAt: oldEnd };

      const participants = await tx.get(lessonRef.collection("participants"));
      if (participants.docs.some((doc) => DONE_ATTENDANCE.has(text(doc.data()?.attendanceStatus)))) {
        throw new LessonMoveError("failed-precondition", "attended");
      }

      const clientIds = [...new Set((Array.isArray(lesson.clientIds) ? lesson.clientIds : []).map(text).filter(Boolean))];
      const day = text(date);
      const lockRefs = clientIds.map((clientId) => org.collection("lessonClientLocks").doc(`${clientId}_${day}`));
      for (const ref of lockRefs) await tx.get(ref);

      const sameDay = await tx.get(org.collection("lessons").where("date", "==", day));
      const mine = new Set(clientIds);
      const clash = sameDay.docs.find((doc) => {
        if (doc.id === text(lessonId)) return false;
        const other = doc.data() || {};
        if (text(other.status) === "cancelled" || other.deletedAt) return false;
        if (!(Array.isArray(other.clientIds) ? other.clientIds : []).some((id) => mine.has(text(id)))) return false;
        const a = toMillis(other.startsAt);
        const b = Number.isFinite(toMillis(other.endsAt)) ? toMillis(other.endsAt) : a + 50 * MINUTE;
        return newStart < b && a < newEnd;
      });
      if (clash) throw new LessonMoveError("failed-precondition", "same_member", { clashStartsAt: toMillis(clash.data()?.startsAt) });

      for (const clientId of clientIds) {
        const passes = (await tx.get(org.collection("passes").where("clientId", "==", clientId))).docs.map((doc) => doc.data() || {});
        const before = Number.isFinite(oldStart) ? passes.some((pass) => passUsableAt(pass, oldStart)) : true;
        const after = passes.some((pass) => passUsableAt(pass, newStart));
        if (before && !after) throw new LessonMoveError("failed-precondition", passBlockReason(passes, newStart));
      }

      const clients = [];
      for (const clientId of clientIds) {
        const snap = await tx.get(org.collection("clients").doc(clientId));
        clients.push({ clientId, userId: text(snap.exists ? snap.data()?.userId : "") });
      }

      const nextRevision = revision + 1;
      const stamp = serverTimestamp();
      tx.update(lessonRef, {
        date: day,
        startsAt: new Date(newStart),
        endsAt: new Date(newEnd),
        revision: nextRevision,
        updatedAt: stamp,
        updatedBy: text(callerUid),
        updatedDevice: text(deviceId),
        lastMove: { fromStartsAt: Number.isFinite(oldStart) ? new Date(oldStart) : null, toStartsAt: new Date(newStart), by: text(callerUid), revision: nextRevision },
      });
      for (const ref of lockRefs) tx.set(ref, { lessonId: text(lessonId), revision: nextRevision, updatedAt: stamp });

      /* 회원 앱에 연결된 회원에게만, 아직 오지 않은 수업만. 수정 번호마다 한 통 -- 같은 변경으로 두 번 나가지 않는다. */
      const noticeIds = [];
      if (newStart > now().getTime() && Number.isFinite(oldStart)) {
        for (const { clientId, userId } of clients) {
          if (!userId) continue;
          const id = `${text(lessonId)}_${clientId}_lessonMoved_r${nextRevision}`;
          noticeIds.push(id);
          tx.set(firestore.collection("notificationSends").doc(id), {
            organizationId: text(organizationId), lessonId: text(lessonId), clientId, userId, kind: "lessonMoved",
            status: "pending", moveRetry: true, attempts: 0, revision: nextRevision,
            fromStartsAt: new Date(oldStart), startsAt: new Date(newStart), createdAt: stamp,
          });
        }
      }
      return { unchanged: false, revision: nextRevision, startsAt: newStart, endsAt: newEnd, noticeIds };
    });

    let notified = null;
    if (!outcome.unchanged && outcome.noticeIds?.length && deliver) {
      /* 저장은 끝났다. 알림이 실패해도 옮기기는 성공이다 -- 남은 것은 1분마다 다시 본다. */
      try { notified = await deliver(outcome.noticeIds); } catch (error) {
        log("warn", "lesson_move_notice_failed", { feature: "lesson_move", stage: "notify", errorDomain: "fcm", errorCode: text(error?.code) || "unknown" });
      }
    }
    return {
      ok: true, unchanged: outcome.unchanged, revision: outcome.revision, date: text(date), start: text(start),
      startsAt: outcome.startsAt, endsAt: outcome.endsAt, notices: outcome.noticeIds?.length || 0, notified,
    };
  }
  return { move };
}

module.exports = { LessonMoveError, createLessonMoveService, kstDay, kstInstant, moveAuthority, passUsableAt };
