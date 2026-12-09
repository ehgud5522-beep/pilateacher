"use strict";

/**
 * 회원 수업 알림 (2026-11-07 대표, 지시서 2차 기본 기능).
 *
 * 두 가지다. 문구는 대표가 정한 그대로이고 **회원 이름은 어디에도 싣지 않는다** --
 * 잠금 화면에 그대로 뜬다.
 *
 *   수업 종료 10분 뒤: 실제 출석한 회원에게 평가 요청 한 번. 30시간 알림은 폐지.
 *   수업 24시간 전 · 3시간 전  수업 리마인드 두 번 (2026-12-09 대표: "30분 전이면 다른 일 하다 까먹는다").
 *                              전에는 30분 전 한 번이었다.
 *
 * ── 언제 보내는가 ──
 * 1분마다 돈다. 지난번에 훑은 곳(sweptUntil)부터 지금까지를 한 칸으로 보고,
 * 수업 시작이 그 칸 + 24시간 · + 3시간, 또는 수업 종료가 그 칸 - 10분 안에 드는 것만 고른다. 칸이 이어 붙어서
 * 겹침도 빈틈도 없다. 함수가 한동안 못 돌았으면 최대 15분까지만 거슬러 간다 --
 * 오래 멈췄다 깨어나 지난 알림을 한꺼번에 쏟지 않게.
 *
 * 그래서 **늦게 잡힌 수업은 놓친다**: 3시간(24시간) 안쪽에 새로 넣은 수업, 시작 시각을 이미
 * 훑은 칸 안쪽으로 옮긴 수업. 기본 기능의 한계이고 PR 에 적었다.
 *
 * ── 보내기 직전에 다시 본다 ──
 * 수업 문서를 다시 읽는다. 평가 알림은 출석·미평가·평가 기능 스위치까지 확인한다. 시각이
 * 바뀌었으면 새 시각으로 다시 판정한다 (칸 밖이면 이번에는 안 보내고, 새 시각이
 * 다음 칸에 들어올 때 보낸다).
 *
 * ── 한 번만 ──
 * (수업, 회원, 종류) 하나에 기록 문서 하나 -- notificationSends/{lessonId}_{clientId}_{kind}.
 * create 는 이미 있으면 실패하므로, 두 실행이 겹쳐도 하나만 보낸다. 리마인드를 보낸 뒤 수업을 다른 시각으로 옮겼으면
 * 새 시각 것을 {..}_{kind}_{startsAt ms} 로 한 번 더 (2026-12-09).
 *
 * ── 누구에게 ──
 * 수업의 clientIds 각각 (듀엣은 회원마다 따로). 회원 문서의 userId 가 연결된 회원
 * 앱 계정이다. 그 계정의 memberPush/{uid} 에 기기 토큰과 알림 설정이 있다.
 *
 * ── 스위치 ──
 * runtimeConfig/memberPush { mode: off | listed | all, userIds }. 없거나 못 읽으면
 * 꺼진 것이다. listed 는 회원 계정 uid 목록이다 (시험용).
 *
 * 로그와 기록에는 이름 · 번호 · 토큰 값을 남기지 않는다 (§7). 토큰은 개수만.
 */

const crypto = require("node:crypto");

const MINUTE = 60 * 1000;

/* LESSON_30M 은 이제 보내는 종류가 아니라 **수업 리마인드 스위치와 알림 표시의 이름**이다.
   회원 앱(1.1.11)이 알림 설정의 "수업 리마인드" 를 lesson30m 으로 저장하고, 누르면 data.kind ===
   "lesson30m" 일 때 그 수업 상세를 연다. 이름을 바꾸면 깔린 앱에서 둘 다 끊기므로 그대로 둔다. */
const PUSH_KIND = Object.freeze({
  LESSON_RATING: "lessonRating", LESSON_30M: "lesson30m", LESSON_24H: "lesson24h", LESSON_3H: "lesson3h",
});

const HOUR = 60 * MINUTE;

/** 종류마다 문구와 "시작 몇 분 전". pref: 따르는 회원 설정 · dataKind: 회원 앱이 읽는 알림 표시. */
const PUSH_COPY = Object.freeze({
  [PUSH_KIND.LESSON_RATING]: Object.freeze({
    title: "오늘 수업은 어떠셨나요?",
    body: "10초만 들려주세요. 더 좋은 수업을 위한 피드백을 기다려요.",
    label: "수업 후 평가",
    field: "endsAt",
    lead: -10 * MINUTE,
  }),
  [PUSH_KIND.LESSON_24H]: Object.freeze({
    title: "내일 수업이 있어요",
    body: (time) => `내일 ${time} 수업이에요. 일정을 한 번 확인해 주세요.`,
    label: "수업 리마인드 (하루 전)",
    lead: 24 * HOUR,
    pref: PUSH_KIND.LESSON_30M,
    dataKind: PUSH_KIND.LESSON_30M,
  }),
  [PUSH_KIND.LESSON_3H]: Object.freeze({
    title: "오늘 수업 3시간 전",
    /* 2026-11-28 대표: 몸 상태를 미리 전하도록. 누르면 그 수업 상세(몸 상태 칸)가 열린다. */
    body: (time) => `오늘 ${time} 수업이에요. 오늘 몸 상태를 강사에게 미리 전해 주세요.`,
    label: "수업 리마인드 (3시간 전)",
    lead: 3 * HOUR,
    pref: PUSH_KIND.LESSON_30M,
    dataKind: PUSH_KIND.LESSON_30M,
  }),
});

/** 오래 멈췄다 깨어나도 이만큼만 거슬러 간다. */
const MAX_CATCH_UP = 15 * MINUTE;

/** 안드로이드 알림 채널. 회원 앱이 같은 id 로 만든다. */
const ANDROID_CHANNEL = "lesson_reminders";

/** 이 오류는 그 토큰이 죽었다는 뜻이다 -- 지운다. */
const DEAD_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

const text = (value) => String(value ?? "").trim();

const toMillis = (value) => {
  if (!value) return NaN;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return new Date(value).getTime();
};

/** 이 계정에 보내도 되는가 (스위치). */
function pushAllowedFor(config, userId) {
  const mode = text(config?.mode);
  if (mode === "all") return true;
  if (mode === "listed") return (Array.isArray(config?.userIds) ? config.userIds : []).map(text).includes(text(userId));
  return false;
}

/**
 * 이번 실행이 훑을 칸. (from, to] -- 왼쪽은 열고 오른쪽은 닫는다.
 *
 * @param {{ now: number, sweptUntil?: number | null }} input
 */
function sweepWindow({ now, sweptUntil = null }) {
  const floor = now - MAX_CATCH_UP;
  const from = Number.isFinite(sweptUntil) ? Math.max(sweptUntil, floor) : floor;
  return { from: Math.min(from, now), to: now };
}

/**
 * 이 수업이 이 칸에서 받을 알림 종류. 시작이 (from + lead, to + lead] 안이면 그 종류다.
 * 이미 시작한 수업은 아무것도 받지 않는다.
 *
 * @param {number} startsAt @param {{ from: number, to: number }} window
 */
function dueKinds(startsAt, window, endsAt = NaN) {
  return Object.entries(PUSH_COPY)
    .filter(([, copy]) => {
      const at = copy.field === "endsAt" ? endsAt : startsAt;
      return Number.isFinite(at) && at > window.from + copy.lead && at <= window.to + copy.lead;
    })
    .map(([kind]) => kind);
}

/** 보낼 수 있는 수업인가. */
function sendableLesson(lesson, kind) {
  const statuses = kind === PUSH_KIND.LESSON_RATING ? ["scheduled", "completed"] : ["scheduled"];
  return Boolean(lesson) && statuses.includes(text(lesson.status)) && !lesson.deletedAt
    && Array.isArray(lesson.clientIds) && lesson.clientIds.length > 0;
}

const sendKey = (lessonId, clientId, kind) => `${text(lessonId)}_${text(clientId)}_${text(kind)}`;

/** 토큰을 문서 칸 이름으로. 값 자체는 칸 이름에 쓰지 않는다. */
const tokenKey = (token) => crypto.createHash("sha256").update(text(token)).digest("hex").slice(0, 32);

/** 회원 알림 설정. 없으면 둘 다 켜짐이다. */
function prefsOf(doc) {
  const prefs = doc?.prefs && typeof doc.prefs === "object" ? doc.prefs : {};
  return {
    [PUSH_KIND.LESSON_RATING]: typeof prefs[PUSH_KIND.LESSON_RATING] === "boolean" ? prefs[PUSH_KIND.LESSON_RATING] : !(prefs.lesson30h === false && prefs.lesson30m === false),
    [PUSH_KIND.LESSON_30M]: prefs[PUSH_KIND.LESSON_30M] !== false,
  };
}

function tokensOf(doc) {
  const map = doc?.tokens && typeof doc.tokens === "object" ? doc.tokens : {};
  return Object.entries(map)
    .map(([key, value]) => ({ key, token: text(value?.token) }))
    .filter((item) => item.token);
}

/** 수업 시각 "오후 2:00" (한국 시간). 이름 · 장소는 싣지 않는다 -- 시각만. */
function lessonTimeLabel(startsAt) {
  const at = toMillis(startsAt);
  if (!Number.isFinite(at)) return "";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(at));
}

/** FCM 에 보낼 한 통. 이름 없음 -- 데이터는 수업 id 와 종류뿐이다. */
function messageFor({ kind, organizationId, lessonId, clientId, tokens, startsAt = null }) {
  const copy = PUSH_COPY[kind];
  const time = lessonTimeLabel(startsAt) || "예정된";
  const body = typeof copy.body === "function" ? copy.body(time) : copy.body;
  const reminder = copy.pref === PUSH_KIND.LESSON_30M;
  return {
    tokens,
    notification: { title: copy.title, body },
    data: { kind: copy.dataKind || kind, organizationId: text(organizationId), lessonId: text(lessonId), open: kind === PUSH_KIND.LESSON_RATING ? "rating" : reminder ? "condition" : "home", ...(kind === PUSH_KIND.LESSON_RATING ? { clientId: text(clientId) } : {}) },
    android: { priority: "high", notification: { channelId: ANDROID_CHANNEL } },
    apns: { payload: { aps: { sound: "default" } } },
  };
}

/* ── 일정 변경 알림 (2026-12-09 시간표 끌어 옮기기 v1.1) ───────────────────────────
   옮기기 서버 함수(lesson-move.js)가 저장과 같은 트랜잭션에서 notificationSends/{lessonId}_{clientId}_lessonMoved_r{번호} 를
   "pending" 으로 적는다. 여기서 보낸다: 먼저 트랜잭션으로 "sending" 을 잡은 쪽만 보낸다(두 번 안 나감). 보내기 직전에 수업을 다시
   읽어 그 뒤 또 옮겼거나 취소됐거나 이미 지난 수업이면 보내지 않는다(옛 변경 알림이 새 일정을 덮지 않게). 실패는 "failed" 로 두고
   runMemberPush 가 1분마다 3번까지 다시 본다. 설정은 수업 리마인드 스위치(lesson30m)를 따른다. 이름은 싣지 않는다 -- 시각만. */
const MOVE_NOTICE_KIND = "lessonMoved";
const MOVE_NOTICE_MAX_ATTEMPTS = 3;
const MOVE_NOTICE_RETRY_WINDOW = 6 * HOUR;

/** "12월 10일 오전 9:00" (한국 시간). */
function lessonDateTimeLabel(startsAt) {
  const at = toMillis(startsAt);
  if (!Number.isFinite(at)) return "";
  const parts = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" }).formatToParts(new Date(at));
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return `${month}월 ${day}일 ${lessonTimeLabel(at)}`;
}

function moveNoticeMessage({ organizationId, lessonId, tokens, fromStartsAt, startsAt }) {
  return {
    tokens,
    notification: {
      title: "수업 일정이 변경되었습니다.",
      body: `기존: ${lessonDateTimeLabel(fromStartsAt)}\n변경: ${lessonDateTimeLabel(startsAt)}\n자세한 일정은 회원앱에서 확인해 주세요.`,
    },
    /* 깔린 회원 앱(1.1.11)이 lesson30m 이면 그 수업 상세를 연다. */
    data: { kind: PUSH_KIND.LESSON_30M, notice: MOVE_NOTICE_KIND, organizationId: text(organizationId), lessonId: text(lessonId), open: "condition" },
    android: { priority: "high", notification: { channelId: ANDROID_CHANNEL } },
    apns: { payload: { aps: { sound: "default" } } },
  };
}

/** 한 통. 결과: sent | failed | skipped | superseded | duplicate */
async function deliverLessonMoveNotice(firestore, messaging, noticeId, options = {}) {
  const now = (options.now || Date.now)();
  const stamp = options.serverTimestamp || (() => new Date(now));
  const ref = firestore.collection("notificationSends").doc(text(noticeId));
  const claimed = await firestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const notice = snap.exists ? snap.data() : null;
    if (!notice || notice.kind !== MOVE_NOTICE_KIND) return null;
    if (!["pending", "failed"].includes(text(notice.status))) return null;
    if ((Number(notice.attempts) || 0) >= MOVE_NOTICE_MAX_ATTEMPTS) return null;
    tx.update(ref, { status: "sending", attempts: (Number(notice.attempts) || 0) + 1, claimedAt: stamp() });
    return notice;
  });
  if (!claimed) return "duplicate";
  const attempts = (Number(claimed.attempts) || 0) + 1;
  /* moveRetry: 다시 볼 것만 true -- 1분마다 도는 재시도가 이것만 읽는다(옛 리마인드 기록은 안 읽음). */
  const finish = (status, extra = {}) => ref.update({
    status, finishedAt: stamp(), moveRetry: status === "failed" && attempts < MOVE_NOTICE_MAX_ATTEMPTS, ...extra,
  }).then(() => status);

  const org = firestore.collection("organizations").doc(text(claimed.organizationId));
  const lessonSnap = await org.collection("lessons").doc(text(claimed.lessonId)).get();
  const lesson = lessonSnap.exists ? lessonSnap.data() : null;
  if (!lesson || text(lesson.status) !== "scheduled" || lesson.deletedAt
    || toMillis(lesson.startsAt) !== toMillis(claimed.startsAt)
    || !(Array.isArray(lesson.clientIds) ? lesson.clientIds : []).map(text).includes(text(claimed.clientId))) return finish("superseded");
  if (toMillis(lesson.startsAt) <= now) return finish("superseded");

  const configSnap = await firestore.collection("runtimeConfig").doc("memberPush").get();
  if (!pushAllowedFor(configSnap.exists ? configSnap.data() : null, claimed.userId)) return finish("skipped", { skipReason: "switch" });
  const device = await firestore.collection("memberPush").doc(text(claimed.userId)).get();
  const data = device.exists ? device.data() : null;
  if (!prefsOf(data)[PUSH_KIND.LESSON_30M]) return finish("skipped", { skipReason: "prefs" });
  const tokens = tokensOf(data);
  if (!tokens.length) return finish("skipped", { skipReason: "no_device" });
  try {
    const response = await messaging.sendEachForMulticast(moveNoticeMessage({ ...claimed, tokens: tokens.map((item) => item.token) }));
    const successCount = Number(response?.successCount) || 0;
    const errorCodes = [...new Set((Array.isArray(response?.responses) ? response.responses : [])
      .filter((item) => !item?.success).map((item) => text(item?.error?.code) || "unknown"))];
    return finish(successCount > 0 ? "sent" : "failed", { successCount, errorCodes });
  } catch (error) {
    options.log?.warn?.("member_push_failed", { feature: "member_push", stage: "move_notice", errorDomain: "fcm", errorCode: text(error?.code) || "unknown" });
    return finish("failed", { errorCodes: [text(error?.code) || "unknown"] });
  }
}

/** 못 보낸 변경 알림을 다시 본다 (pending 은 1분 넘게 남은 것만 -- 옮기기 직후 보내는 중일 수 있다). */
async function retryLessonMoveNotices(firestore, messaging, options = {}) {
  const now = (options.now || Date.now)();
  const page = await firestore.collection("notificationSends").where("moveRetry", "==", true).get();
  const tally = { retried: 0, reads: page.size };
  for (const doc of page.docs) {
    const notice = doc.data() || {};
    if (notice.kind !== MOVE_NOTICE_KIND) continue;
    const created = toMillis(notice.createdAt);
    if (Number.isFinite(created) && (now - created > MOVE_NOTICE_RETRY_WINDOW || (notice.status === "pending" && now - created < MINUTE))) continue;
    if ((Number(notice.attempts) || 0) >= MOVE_NOTICE_MAX_ATTEMPTS) continue;
    await deliverLessonMoveNotice(firestore, messaging, doc.id, options);
    tally.retried += 1;
  }
  return tally;
}

/**
 * 한 번 돈다. firestore 는 Admin SDK, messaging 은 { sendEachForMulticast }.
 *
 * @param {any} firestore
 * @param {{ sendEachForMulticast: (message: any) => Promise<any> }} messaging
 * @param {{ now?: () => number, log?: { info?: Function, warn?: Function, error?: Function }, serverTimestamp?: () => any }} [options]
 */
async function runMemberPush(firestore, messaging, options = {}) {
  const now = (options.now || Date.now)();
  const log = options.log || {};
  const stamp = options.serverTimestamp || (() => new Date(now));
  const tally = { lessons: 0, planned: 0, sent: 0, failed: 0, skipped: 0, duplicate: 0, noAccount: 0, reads: 0 };

  const switchSnap = await firestore.collection("runtimeConfig").doc("memberPush").get();
  tally.reads += 1;
  const config = switchSnap.exists ? switchSnap.data() : null;
  const stateRef = firestore.collection("notificationState").doc("memberPush");
  const stateSnap = await stateRef.get();
  tally.reads += 1;
  const window = sweepWindow({ now, sweptUntil: toMillis(stateSnap.exists ? stateSnap.data()?.sweptUntil : null) });

  if (text(config?.mode) !== "all" && text(config?.mode) !== "listed") {
    /* 꺼져 있어도 칸은 앞으로 민다 -- 켜는 순간 지난 수업 알림이 몰려 나가지 않게. */
    await stateRef.set({ sweptUntil: new Date(window.to), updatedAt: stamp() }, { merge: true });
    return { ...tally, switch: "off", window };
  }

  const organizations = await firestore.collection("organizations").select().get();
  tally.reads += organizations.size;
  for (const organization of organizations.docs) {
    const organizationId = organization.id;
    const lessons = organization.ref.collection("lessons");
    /* 시작/종료 시각을 각각 조회한다. 단일 필드 인덱스만 사용한다. */
    const found = new Map();
    for (const copy of Object.values(PUSH_COPY)) {
      const page = await lessons
        .where(copy.field || "startsAt", ">", new Date(window.from + copy.lead))
        .where(copy.field || "startsAt", "<=", new Date(window.to + copy.lead))
        .get();
      tally.reads += page.size;
      for (const doc of page.docs) found.set(doc.id, doc.data());
    }
    for (const [lessonId, lesson] of found) {
      tally.lessons += 1;
      for (const kind of dueKinds(toMillis(lesson.startsAt), window, toMillis(lesson.endsAt))) {
        if (!sendableLesson(lesson, kind)) continue;
        for (const clientId of lesson.clientIds.map(text).filter(Boolean)) {
          tally.planned += 1;
          const outcome = await sendOne(firestore, messaging, {
            organizationId, lessonId, clientId, kind, window, config, stamp, log,
          });
          tally.reads += outcome.reads || 0;
          tally[outcome.result] = (tally[outcome.result] || 0) + 1;
        }
      }
    }
  }
  await stateRef.set({ sweptUntil: new Date(window.to), updatedAt: stamp() }, { merge: true });
  try {
    const retry = await retryLessonMoveNotices(firestore, messaging, options);
    tally.reads += retry.reads;
    tally.moveRetried = retry.retried;
  } catch (error) {
    log.warn?.("member_push_failed", { feature: "member_push", stage: "move_notice_retry", errorDomain: "firestore", errorCode: text(error?.code) || "unknown" });
  }
  return { ...tally, switch: text(config?.mode), window };
}

/** 한 회원에게 한 종류를 한 번. 결과: sent | failed | skipped | duplicate | noAccount */
async function sendOne(firestore, messaging, input) {
  const { organizationId, lessonId, clientId, kind, window, config, stamp, log } = input;
  const org = firestore.collection("organizations").doc(organizationId);
  let reads = 0;

  const client = await org.collection("clients").doc(clientId).get();
  reads += 1;
  const userId = text(client.exists ? client.data()?.userId : "");
  if (!userId) return { result: "noAccount", reads };
  if (!pushAllowedFor(config, userId)) return { result: "skipped", reads };

  const device = await firestore.collection("memberPush").doc(userId).get();
  reads += 1;
  const data = device.exists ? device.data() : null;
  if (!prefsOf(data)[PUSH_COPY[kind]?.pref || kind]) return { result: "skipped", reads };
  const tokens = tokensOf(data);
  if (tokens.length === 0) return { result: "skipped", reads };

  /* 보내기 직전에 다시 본다 -- 강사가 방금 취소했거나 시각을 옮겼을 수 있다. */
  const fresh = await org.collection("lessons").doc(lessonId).get();
  reads += 1;
  const lesson = fresh.exists ? fresh.data() : null;
  if (!sendableLesson(lesson, kind) || !lesson.clientIds.map(text).includes(clientId)
    || !dueKinds(toMillis(lesson.startsAt), window, toMillis(lesson.endsAt)).includes(kind)) {
    return { result: "skipped", reads };
  }

  if (kind === PUSH_KIND.LESSON_RATING) {
    const policy = await import("../shared/lesson-rating.mjs");
    const [participant, rating, sync] = await Promise.all([
      org.collection("lessons").doc(lessonId).collection("participants").doc(clientId).get(),
      org.collection("lessonRatings").doc(policy.ratingDocId(lessonId, clientId)).get(),
      firestore.collection("runtimeConfig").doc("scheduleSync").get(),
    ]);
    reads += 3;
    if (participant.data()?.attendanceStatus !== "attended" || !policy.decideLessonRating({
      now: new Date(window.to), lesson, clientId, existing: rating.exists,
      scheduleSyncDoc: sync.exists ? sync.data() : {},
    }).ok) return { result: "skipped", reads };
  }

  const record = {
    organizationId, lessonId, clientId, kind, status: "sending",
    startsAt: lesson.startsAt, tokenCount: tokens.length, createdAt: stamp(),
  };
  const exists = (error) => Number(error?.code) === 6 || text(error?.code) === "already-exists";
  let ref = firestore.collection("notificationSends").doc(sendKey(lessonId, clientId, kind));
  try {
    await ref.create(record);
  } catch (error) {
    /* 이미 있다 -- 다른 실행이 보냈거나 보내는 중이다. */
    if (!exists(error)) throw error;
    /* 옮긴 수업 (2026-12-09 시간표 끌어 옮기기): 전에 보낸 리마인드가 옛 시각 것이면 새 시각으로 한 번 더 보낸다.
       새 시각마다 기록 문서가 따로라(create) 같은 시각으로는 여전히 한 번뿐이다. 평가 알림은 수업이 끝난 뒤라 해당 없다. */
    if (kind === PUSH_KIND.LESSON_RATING) return { result: "duplicate", reads };
    const prior = await ref.get();
    reads += 1;
    const priorAt = toMillis(prior.exists ? prior.data()?.startsAt : null);
    const nowAt = toMillis(lesson.startsAt);
    if (!priorAt || !nowAt || priorAt === nowAt) return { result: "duplicate", reads };
    ref = firestore.collection("notificationSends").doc(`${sendKey(lessonId, clientId, kind)}_${nowAt}`);
    try {
      await ref.create(record);
    } catch (again) {
      if (exists(again)) return { result: "duplicate", reads };
      throw again;
    }
  }

  let response;
  try {
    response = await messaging.sendEachForMulticast(messageFor({
      kind, organizationId, lessonId, clientId, tokens: tokens.map((item) => item.token), startsAt: lesson.startsAt,
    }));
  } catch (error) {
    const errorCode = text(error?.code) || "unknown";
    await ref.update({ status: "failed", errorCodes: [errorCode], finishedAt: stamp() });
    log.warn?.("member_push_failed", {
      feature: "member_push", stage: "send", errorDomain: "fcm", errorCode, organizationId, kind,
    });
    return { result: "failed", reads };
  }

  const responses = Array.isArray(response?.responses) ? response.responses : [];
  const errorCodes = [...new Set(responses.filter((item) => !item?.success)
    .map((item) => text(item?.error?.code) || "unknown"))];
  const dead = responses
    .map((item, index) => (!item?.success && DEAD_TOKEN_CODES.has(text(item?.error?.code)) ? tokens[index]?.key : ""))
    .filter(Boolean);
  if (dead.length) {
    const { FieldValue } = require("firebase-admin/firestore");
    await firestore.collection("memberPush").doc(userId).set({
      tokens: Object.fromEntries(dead.map((key) => [key, FieldValue.delete()])),
    }, { merge: true });
  }
  const successCount = Number(response?.successCount) || 0;
  const failureCount = Number(response?.failureCount) || 0;
  await ref.update({
    status: successCount > 0 ? "sent" : "failed",
    successCount, failureCount, errorCodes, removedTokens: dead.length, finishedAt: stamp(),
  });
  if (successCount === 0) {
    log.warn?.("member_push_failed", {
      feature: "member_push", stage: "send", errorDomain: "fcm",
      errorCode: errorCodes[0] || "unknown", organizationId, kind, failureCount,
    });
  }
  return { result: successCount > 0 ? "sent" : "failed", reads };
}

/* ── 회원 앱이 부르는 통로 ─────────────────────────────────────────────────
   토큰과 알림 설정은 서버만 쓴다 (memberPush/{uid}). 회원 앱에 Firestore 쓰기 문을
   새로 내지 않는다 -- 규칙 변경 없이 간다. */

const PLATFORMS = new Set(["ios", "android"]);
/* 앱이 켜진 흔적 (2026-11-15). 회원 앱은 켜질 때마다 get 을 부르며 어디서 켰는지(ios · android · web) 함께 보낸다.
   대표의 "보니따 앱 설치 현황" 이 이것을 본다(member-app-status.js). 12시간에 한 번만 적는다 -- 켤 때마다 쓰지 않게. */
const SEEN_PLATFORMS = new Set(["ios", "android", "web"]);
const SEEN_EVERY_MS = 12 * 60 * 60 * 1000;

const settingsError = (httpsCode, code) => Object.assign(new Error(code), { httpsCode, code });

/**
 * @param {any} firestore
 * @param {{ callerUid: string, action: string, token?: string, platform?: string, prefs?: any, now?: () => Date }} input
 */
async function handleMemberPushSettings(firestore, input) {
  const uid = text(input?.callerUid);
  if (!uid) throw settingsError("unauthenticated", "unauthenticated");
  /* 회원 앱 계정만. 연결 문서가 없는 계정(강사 · 아무나)은 여기에 쓸 일이 없다. */
  const link = await firestore.collection("memberLinks").doc(uid).get();
  if (!link.exists) throw settingsError("permission-denied", "member_link_missing");

  const ref = firestore.collection("memberPush").doc(uid);
  const at = (input?.now || (() => new Date()))();
  const action = text(input?.action);

  const seenPlatform = text(input?.seenPlatform);
  if (action === "get" && SEEN_PLATFORMS.has(seenPlatform)) {
    const before = await ref.get();
    const last = toMillis(before.exists ? before.data()?.seen?.[seenPlatform] : null);
    if (!Number.isFinite(last) || at.getTime() - last >= SEEN_EVERY_MS) {
      const version = text(input?.appVersion).slice(0, 20);
      await ref.set({ seen: { [seenPlatform]: at }, ...(/^[0-9][0-9A-Za-z.() -]*$/.test(version) ? { appVersion: { [seenPlatform]: version } } : {}) }, { merge: true });
    }
  }

  if (action === "register" || action === "unregister") {
    const token = text(input?.token);
    if (!token || token.length > 4096) throw settingsError("invalid-argument", "push_token_invalid");
    if (action === "register") {
      const platform = text(input?.platform);
      if (!PLATFORMS.has(platform)) throw settingsError("invalid-argument", "push_platform_invalid");
      await ref.set({ tokens: { [tokenKey(token)]: { token, platform, updatedAt: at } }, updatedAt: at }, { merge: true });
    } else {
      const { FieldValue } = require("firebase-admin/firestore");
      await ref.set({ tokens: { [tokenKey(token)]: FieldValue.delete() }, updatedAt: at }, { merge: true });
    }
  } else if (action === "save") {
    const raw = input?.prefs && typeof input.prefs === "object" ? input.prefs : {};
    const prefs = {};
    for (const kind of Object.values(PUSH_KIND)) {
      if (kind in raw) {
        if (typeof raw[kind] !== "boolean") throw settingsError("invalid-argument", "push_prefs_invalid");
        prefs[kind] = raw[kind];
      }
    }
    // 옛 앱에서 알림을 모두 끄는 선택도 보존한다. 30시간 발송 자체는 항상 중단된다.
    if ("lesson30h" in raw && typeof raw.lesson30h !== "boolean") throw settingsError("invalid-argument", "push_prefs_invalid");
    if (typeof raw.lesson30h === "boolean") prefs.lesson30h = raw.lesson30h;
    if (!Object.keys(prefs).length) throw settingsError("invalid-argument", "push_prefs_invalid");
    await ref.set({ prefs, updatedAt: at }, { merge: true });
  } else if (action !== "get") {
    throw settingsError("invalid-argument", "push_action_invalid");
  }

  const snapshot = await ref.get();
  const data = snapshot.exists ? snapshot.data() : null;
  return { prefs: prefsOf(data), devices: tokensOf(data).length };
}

module.exports = {
  ANDROID_CHANNEL,
  MAX_CATCH_UP,
  PUSH_COPY,
  PUSH_KIND,
  dueKinds,
  deliverLessonMoveNotice,
  handleMemberPushSettings,
  lessonDateTimeLabel,
  messageFor,
  moveNoticeMessage,
  prefsOf,
  pushAllowedFor,
  retryLessonMoveNotices,
  runMemberPush,
  sendKey,
  sendableLesson,
  sweepWindow,
  tokenKey,
};
