"use strict";

/* 시간표 끌어 옮기기 서버 검증 (2026-12-09 대표 지시서 v1.1).
   권한 · 수정 번호 · 확정/출석 · 같은 회원 겹침 · 회원권(만료 · 홀딩) · 두 기기 동시 · 되돌리기 충돌 · 한국 시간 · 변경 알림. */

const test = require("node:test");
const assert = require("node:assert/strict");
const { createLessonMoveService, kstInstant } = require("../src/lesson-move");
const { deliverLessonMoveNotice, retryLessonMoveNotices, moveNoticeMessage } = require("../src/member-push");

const MIN = 60 * 1000;

const NOW = Date.UTC(2026, 11, 9, 3, 0); // 12/9 12:00 KST

/* ── 트랜잭션이 되는 가짜 Firestore ──────────────────────────────────────
   읽은 문서(와 조회 결과)의 버전을 적어 두고, 쓰기 직전에 그사이 바뀌었으면 처음부터 다시 돈다 -- 실제 Firestore 와 같은 동작.
   읽기마다 한 박자 쉬어 두 트랜잭션이 실제로 엇갈리게 한다. */
function txFirestore(seed = {}) {
  const store = new Map(Object.entries(seed).map(([path, data]) => [path, { data: { ...data }, version: 1 }]));
  let commits = 0;
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const snap = (path) => {
    const row = store.get(path);
    return { id: path.split("/").pop(), exists: !!row, data: () => (row ? { ...row.data } : undefined), ref: docRef(path) };
  };
  const write = (path, value, mode) => {
    const row = store.get(path);
    if (mode === "create" && row) throw Object.assign(new Error("exists"), { code: 6 });
    if (mode === "update" && !row) throw Object.assign(new Error("missing"), { code: 5 });
    const data = mode === "update" || mode === "merge" ? { ...(row?.data || {}), ...value } : { ...value };
    store.set(path, { data, version: (row?.version || 0) + 1 });
  };
  function docRef(path) {
    return {
      path, id: path.split("/").pop(),
      get: async () => { await tick(); return snap(path); },
      set: async (value, options) => write(path, value, options?.merge ? "merge" : "set"),
      update: async (value) => write(path, value, "update"),
      create: async (value) => write(path, value, "create"),
      collection: (name) => collectionRef(`${path}/${name}`),
    };
  }
  function collectionRef(path, filters = []) {
    const run = () => {
      const depth = path.split("/").length + 1;
      const docs = [...store.keys()].filter((key) => key.startsWith(`${path}/`) && key.split("/").length === depth)
        .filter((key) => filters.every(([field, op, value]) => {
          const got = store.get(key).data[field];
          return op === "==" ? got === value : op === "in" ? value.includes(got) : true;
        })).sort().map(snap);
      return { docs, size: docs.length, empty: docs.length === 0 };
    };
    return {
      path, isQuery: true, filters,
      doc: (id) => docRef(`${path}/${id}`),
      where: (field, op, value) => collectionRef(path, [...filters, [field, op, value]]),
      get: async () => { await tick(); return run(); },
      _run: run,
    };
  }
  async function runTransaction(fn) {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const reads = new Map();
      const queries = [];
      const writes = [];
      const tx = {
        get: async (target) => {
          await tick();
          if (target.isQuery) {
            const result = target._run();
            queries.push({ target, key: result.docs.map((doc) => `${doc.id}:${store.get(`${target.path}/${doc.id}`)?.version}`).join(",") });
            for (const doc of result.docs) reads.set(`${target.path}/${doc.id}`, store.get(`${target.path}/${doc.id}`)?.version || 0);
            return result;
          }
          reads.set(target.path, store.get(target.path)?.version || 0);
          return snap(target.path);
        },
        set: (ref, value, options) => writes.push([ref.path, value, options?.merge ? "merge" : "set"]),
        update: (ref, value) => writes.push([ref.path, value, "update"]),
        create: (ref, value) => writes.push([ref.path, value, "create"]),
      };
      const result = await fn(tx);
      await tick();
      const stale = [...reads].some(([path, version]) => (store.get(path)?.version || 0) !== version)
        || queries.some(({ target, key }) => target._run().docs.map((doc) => `${doc.id}:${store.get(`${target.path}/${doc.id}`)?.version}`).join(",") !== key);
      if (stale) continue;
      for (const [path, value, mode] of writes) write(path, value, mode);
      commits += 1;
      return result;
    }
    throw Object.assign(new Error("contention"), { code: 10 });
  }
  return { store, collection: (name) => collectionRef(name), runTransaction, commits: () => commits, data: (path) => store.get(path)?.data };
}

const ORG = "organizations/org";
const at = (date, time) => kstInstant(date, time);
const lessonDoc = (over = {}) => ({
  organizationId: "org", status: "scheduled", date: "2026-12-10", startsAt: at("2026-12-10", "08:30"), endsAt: at("2026-12-10", "09:20"),
  clientIds: ["c1"], clientId: "c1", instructorId: "u1", locationId: "L-a", lessonType: "solo", revision: 3, ...over,
});

function world(extra = {}) {
  return txFirestore({
    "memberships/org_u1": { status: "active", role: "instructor", userId: "u1" },
    "memberships/org_u2": { status: "active", role: "instructor", userId: "u2" },
    "memberships/org_owner": { status: "active", role: "owner", userId: "owner" },
    "memberships/org_fc": { status: "active", role: "manager", locationIds: ["L-b"], userId: "fc" },
    "memberships/org_gone": { status: "removed", role: "instructor", userId: "gone" },
    [`${ORG}/clients/c1`]: { userId: "member-1" },
    [`${ORG}/clients/c2`]: { userId: "member-2" },
    [`${ORG}/passes/p1`]: { clientId: "c1", status: "active", remainingCount: 5, expiresAt: at("2026-12-31", "23:59") },
    [`${ORG}/passes/p2`]: { clientId: "c2", status: "active", remainingCount: 5 },
    [`${ORG}/passes/p1/ledger/e1`]: { lessonId: "old", kind: "deduct", amount: 1 },
    [`${ORG}/fcLessonMonths/u1_2026-12`]: { confirmed: false, count: 2 },
    [`${ORG}/lessons/A`]: lessonDoc(),
    ...extra,
  });
}

const service = (firestore, deliver = null) => createLessonMoveService({
  firestore, membershipId: (org, uid) => `${org}_${uid}`, isOwnerLevel: (m) => ["owner", "director"].includes(m?.role),
  now: () => new Date(NOW), serverTimestamp: () => new Date(NOW), deliver,
});
const move = (firestore, input, deliver) => service(firestore, deliver).move({ callerUid: "u1", organizationId: "org", lessonId: "A", baseRevision: 3, ...input });
const refused = async (promise, reason) => {
  await assert.rejects(promise, (error) => { assert.equal(error.reason, reason); return true; });
};

test("옮기면 같은 문서의 날짜 · 시각만 바뀐다 -- 회원 · 강사 · 종류 · 지점 그대로, 수정 번호 +1, 한국 시간", async () => {
  const firestore = world();
  const result = await move(firestore, { date: "2026-12-11", start: "10:00" });
  assert.equal(result.revision, 4);
  const after = firestore.data(`${ORG}/lessons/A`);
  assert.equal(after.date, "2026-12-11");
  assert.equal(after.startsAt.toISOString(), "2026-12-11T01:00:00.000Z");
  assert.equal(after.endsAt.toISOString(), "2026-12-11T01:50:00.000Z", "길이 50분 그대로");
  assert.deepEqual([after.clientIds, after.instructorId, after.lessonType, after.locationId, after.status], [["c1"], "u1", "solo", "L-a", "scheduled"]);
});

test("회원권 · 원장 · FC 정산 문서는 건드리지 않는다 -- 바뀌는 것은 수업 · 잠금 · 알림 기록뿐", async () => {
  const firestore = world();
  const before = new Map([...firestore.store].map(([path, row]) => [path, JSON.stringify(row.data)]));
  await move(firestore, { date: "2026-12-11", start: "10:00" });
  const changed = [...firestore.store.keys()].filter((path) => before.get(path) !== JSON.stringify(firestore.data(path)));
  assert.deepEqual(changed.sort(), [
    `${ORG}/lessonClientLocks/c1_2026-12-11`, `${ORG}/lessons/A`, "notificationSends/A_c1_lessonMoved_r4",
  ].sort());
  assert.equal(firestore.data(`${ORG}/passes/p1`).remainingCount, 5);
});

test("권한: 다른 강사 · 퇴사자 · 담당 지점 밖 FC 는 못 옮긴다 -- 강사 본인 · 대표 · 지점 FC 는 된다", async () => {
  await refused(move(world(), { callerUid: "u2", date: "2026-12-11", start: "10:00" }), "not_lesson_instructor");
  await refused(move(world(), { callerUid: "gone", date: "2026-12-11", start: "10:00" }), "not_member");
  await refused(move(world(), { callerUid: "fc", date: "2026-12-11", start: "10:00" }), "out_of_scope");
  await refused(move(world(), { callerUid: "", date: "2026-12-11", start: "10:00" }), "unauthenticated");
  assert.equal((await move(world(), { callerUid: "owner", date: "2026-12-11", start: "10:00" })).ok, true);
  assert.equal((await move(world({ [`${ORG}/lessons/A`]: lessonDoc({ locationId: "L-b" }) }), { callerUid: "fc", date: "2026-12-11", start: "10:00" })).ok, true);
});

test("수정 번호가 다르면 거절 -- 다른 기기가 먼저 고쳤다", async () => {
  const firestore = world();
  await refused(move(firestore, { baseRevision: 2, date: "2026-12-11", start: "10:00" }), "revision_conflict");
  assert.equal(firestore.data(`${ORG}/lessons/A`).date, "2026-12-10");
});

test("확정 · 취소 · 출석/노쇼가 적힌 수업은 못 옮긴다 (회차 · 급여 중복 방지)", async () => {
  await refused(move(world({ [`${ORG}/lessons/A`]: lessonDoc({ status: "completed" }) }), { date: "2026-12-11", start: "10:00" }), "settled");
  await refused(move(world({ [`${ORG}/lessons/A`]: lessonDoc({ status: "cancelled" }) }), { date: "2026-12-11", start: "10:00" }), "cancelled");
  await refused(move(world({ [`${ORG}/lessons/A/participants/c1`]: { attendanceStatus: "attended" } }), { date: "2026-12-11", start: "10:00" }), "attended");
  await refused(move(world({ [`${ORG}/lessons/A/participants/c1`]: { attendanceStatus: "noshow" } }), { date: "2026-12-11", start: "10:00" }), "attended");
  assert.equal((await move(world({ [`${ORG}/lessons/A/participants/c1`]: { attendanceStatus: "booked" } }), { date: "2026-12-11", start: "10:00" })).ok, true);
});

test("같은 회원의 다른 수업과 겹치면 거절, 다른 회원 수업과는 겹쳐도 허용(기존 정책), 취소된 수업은 겹침 아님", async () => {
  const other = (id, clientIds, over = {}) => ({ [`${ORG}/lessons/${id}`]: lessonDoc({ date: "2026-12-11", startsAt: at("2026-12-11", "10:00"), endsAt: at("2026-12-11", "10:50"), clientIds, ...over }) });
  await refused(move(world(other("B", ["c1"])), { date: "2026-12-11", start: "10:30" }), "same_member");
  assert.equal((await move(world(other("B", ["c2"])), { date: "2026-12-11", start: "10:30" })).ok, true);
  assert.equal((await move(world(other("B", ["c1"], { status: "cancelled" })), { date: "2026-12-11", start: "10:30" })).ok, true);
  assert.equal((await move(world(other("B", ["c1"])), { date: "2026-12-11", start: "10:50" })).ok, true, "바로 붙은 시간은 겹침 아님");
});

test("회원권: 만료일 뒤로 · 홀딩 기간으로는 못 옮긴다, 원래부터 회원권이 없던 회원은 막지 않는다", async () => {
  await refused(move(world(), { date: "2027-01-02", start: "10:00" }), "pass_expired");
  const held = world({ [`${ORG}/passes/p1`]: { clientId: "c1", status: "active", remainingCount: 5, holdFrom: at("2026-12-11", "00:00"), holdUntil: at("2026-12-20", "00:00") } });
  await refused(move(held, { date: "2026-12-12", start: "10:00" }), "pass_on_hold");
  assert.equal((await move(held, { date: "2026-12-20", start: "10:00" })).ok, true, "홀딩이 끝나는 날부터는 된다");
  const noPass = world({ [`${ORG}/passes/p1`]: { clientId: "c1", status: "used", remainingCount: 0 } });
  assert.equal((await move(noPass, { date: "2027-01-02", start: "10:00" })).ok, true);
});

test("두 기기가 같은 회원의 서로 다른 수업을 같은 시간으로 동시에 옮기면 하나만 된다", async () => {
  const firestore = world({ [`${ORG}/lessons/B`]: lessonDoc({ date: "2026-12-12", startsAt: at("2026-12-12", "15:00"), endsAt: at("2026-12-12", "15:50"), revision: 7 }) });
  const results = await Promise.allSettled([
    move(firestore, { lessonId: "A", baseRevision: 3, date: "2026-12-11", start: "10:00", deviceId: "pc" }),
    move(firestore, { lessonId: "B", baseRevision: 7, date: "2026-12-11", start: "10:20", deviceId: "phone" }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(results.find((r) => r.status === "rejected").reason.reason, "same_member");
  const onDay = ["A", "B"].filter((id) => firestore.data(`${ORG}/lessons/${id}`).date === "2026-12-11");
  assert.equal(onDay.length, 1, "같은 회원 같은 시간에는 한 수업만");
});

test("되돌리기도 같은 검증: 그사이 다른 기기가 고쳤으면 충돌, 출석이 적혔으면 거절, 원래 자리에 같은 회원 수업이 생겼으면 거절", async () => {
  let firestore = world();
  await move(firestore, { date: "2026-12-11", start: "10:00" });
  await move(firestore, { callerUid: "owner", baseRevision: 4, date: "2026-12-11", start: "11:00" }); // 다른 기기(대표)
  await refused(move(firestore, { baseRevision: 4, date: "2026-12-10", start: "08:30" }), "revision_conflict");

  firestore = world();
  await move(firestore, { date: "2026-12-11", start: "10:00" });
  firestore.store.set(`${ORG}/lessons/A/participants/c1`, { data: { attendanceStatus: "attended" }, version: 1 });
  await refused(move(firestore, { baseRevision: 4, date: "2026-12-10", start: "08:30" }), "attended");

  firestore = world();
  await move(firestore, { date: "2026-12-11", start: "10:00" });
  firestore.store.set(`${ORG}/lessons/C`, { data: lessonDoc({ revision: 1 }), version: 1 }); // 원래 자리에 같은 회원 새 수업
  await refused(move(firestore, { baseRevision: 4, date: "2026-12-10", start: "08:30" }), "same_member");

  firestore = world();
  await move(firestore, { date: "2026-12-11", start: "10:00" });
  const back = await move(firestore, { baseRevision: 4, date: "2026-12-10", start: "08:30" });
  assert.equal(back.revision, 5);
  assert.equal(firestore.data(`${ORG}/lessons/A`).startsAt.toISOString(), at("2026-12-10", "08:30").toISOString());
});

test("한국 시간 · 날짜 경계: 12/31 23:00 → UTC 14:00, 자정을 넘기는 자리 · 10분 칸이 아닌 시각 · 없는 날짜는 거절", async () => {
  assert.equal(kstInstant("2026-12-31", "23:00").toISOString(), "2026-12-31T14:00:00.000Z");
  assert.equal(kstInstant("2027-01-01", "00:30").toISOString(), "2026-12-31T15:30:00.000Z");
  assert.equal(kstInstant("2026-02-30", "10:00"), null);
  const noExpiry = { [`${ORG}/passes/p1`]: { clientId: "c1", status: "active", remainingCount: 5 } };
  assert.equal((await move(world(noExpiry), { date: "2026-12-31", start: "23:00" })).ok, true);
  await refused(move(world(noExpiry), { date: "2026-12-31", start: "23:30" }), "out_of_hours");
  await refused(move(world(), { date: "2026-12-11", start: "10:05" }), "time_step");
  await refused(move(world(), { date: "2026-12-11", start: "07:50" }), "out_of_hours");
});

test("같은 자리면 아무것도 쓰지 않는다 -- 번호 그대로 · 알림 없음", async () => {
  const firestore = world();
  const result = await move(firestore, { date: "2026-12-10", start: "08:30" });
  assert.equal(result.unchanged, true);
  assert.equal(firestore.data(`${ORG}/lessons/A`).revision, 3);
  assert.equal([...firestore.store.keys()].filter((key) => key.startsWith("notificationSends/")).length, 0);
});

test("변경 알림: 거절된 옮기기 · 지난 시각으로 옮기기 · 앱 연결 없는 회원에게는 기록도 없다", async () => {
  const firestore = world();
  await refused(move(firestore, { baseRevision: 9, date: "2026-12-11", start: "10:00" }), "revision_conflict");
  assert.equal([...firestore.store.keys()].filter((key) => key.startsWith("notificationSends/")).length, 0, "저장 실패 → 알림 없음");
  const past = world({ [`${ORG}/lessons/A`]: lessonDoc({ date: "2026-12-08", startsAt: at("2026-12-08", "10:00"), endsAt: at("2026-12-08", "10:50") }) });
  await move(past, { date: "2026-12-08", start: "11:00" });
  assert.equal([...past.store.keys()].filter((key) => key.startsWith("notificationSends/")).length, 0);
  const unlinked = world({ [`${ORG}/clients/c1`]: {} });
  await move(unlinked, { date: "2026-12-11", start: "10:00" });
  assert.equal([...unlinked.store.keys()].filter((key) => key.startsWith("notificationSends/")).length, 0);
});

/* ── 변경 알림 보내기 ── */
function messaging({ fail = false } = {}) {
  const sent = [];
  return { sent, sendEachForMulticast: async (message) => { sent.push(message); if (fail) throw Object.assign(new Error("down"), { code: "messaging/unavailable" }); return { successCount: 1, failureCount: 0, responses: [{ success: true }] }; } };
}
const pushWorld = (extra = {}) => world({
  "runtimeConfig/memberPush": { mode: "all" },
  "memberPush/member-1": { tokens: { t1: { token: "tok-1", platform: "ios" } } },
  ...extra,
});

test("저장 뒤 한 번만 보낸다 -- 같은 변경을 다시 보내도 중복 없음 · 문구는 기존/변경 한국 시각", async () => {
  const firestore = pushWorld();
  const fcm = messaging();
  const deliver = (ids) => Promise.all(ids.map((id) => deliverLessonMoveNotice(firestore, fcm, id, { now: () => NOW })));
  const result = await move(firestore, { date: "2026-12-11", start: "10:00" }, deliver);
  assert.deepEqual(result.notified, ["sent"]);
  assert.equal(fcm.sent.length, 1);
  assert.equal(fcm.sent[0].notification.title, "수업 일정이 변경되었습니다.");
  assert.equal(fcm.sent[0].notification.body, "기존: 12월 10일 오전 8:30\n변경: 12월 11일 오전 10:00\n자세한 일정은 회원앱에서 확인해 주세요.");
  assert.equal(fcm.sent[0].data.kind, "lesson30m", "깔린 회원 앱이 누르면 그 수업을 연다");
  assert.doesNotMatch(JSON.stringify(fcm.sent[0]), /member-1|c1/, "회원 식별자 없음");
  assert.equal(await deliverLessonMoveNotice(firestore, fcm, "A_c1_lessonMoved_r4", { now: () => NOW }), "duplicate");
  await retryLessonMoveNotices(firestore, fcm, { now: () => NOW + 5 * MIN });
  assert.equal(fcm.sent.length, 1);
});

test("보내기 실패해도 옮기기는 성공 · 다음 실행이 다시 보낸다(3번까지)", async () => {
  const firestore = pushWorld();
  const down = messaging({ fail: true });
  const result = await move(firestore, { date: "2026-12-11", start: "10:00" }, (ids) => Promise.all(ids.map((id) => deliverLessonMoveNotice(firestore, down, id, { now: () => NOW }))));
  assert.equal(result.ok, true);
  assert.equal(firestore.data(`${ORG}/lessons/A`).date, "2026-12-11");
  assert.equal(firestore.data("notificationSends/A_c1_lessonMoved_r4").status, "failed");
  const up = messaging();
  await retryLessonMoveNotices(firestore, up, { now: () => NOW + 2 * MIN });
  assert.equal(up.sent.length, 1);
  assert.equal(firestore.data("notificationSends/A_c1_lessonMoved_r4").status, "sent");
  // 계속 실패하면 3번에서 멈춘다.
  const stuck = pushWorld();
  const always = messaging({ fail: true });
  await move(stuck, { date: "2026-12-11", start: "10:00" });
  for (let i = 0; i < 5; i += 1) await retryLessonMoveNotices(stuck, always, { now: () => NOW + (2 + i) * MIN });
  assert.equal(always.sent.length, 3);
});

test("그 뒤 또 옮겼거나 취소됐으면 옛 변경 알림은 보내지 않는다 · 알림 꺼 둔 회원은 건너뛴다", async () => {
  const firestore = pushWorld();
  await move(firestore, { date: "2026-12-11", start: "10:00" });
  await move(firestore, { baseRevision: 4, date: "2026-12-11", start: "11:00" });
  const fcm = messaging();
  assert.equal(await deliverLessonMoveNotice(firestore, fcm, "A_c1_lessonMoved_r4", { now: () => NOW }), "superseded");
  assert.equal(await deliverLessonMoveNotice(firestore, fcm, "A_c1_lessonMoved_r5", { now: () => NOW }), "sent");
  assert.equal(fcm.sent.length, 1);
  assert.match(fcm.sent[0].notification.body, /변경: 12월 11일 오전 11:00/);
  const off = pushWorld({ "memberPush/member-1": { tokens: { t1: { token: "tok-1" } }, prefs: { lesson30m: false } } });
  await move(off, { date: "2026-12-11", start: "10:00" });
  assert.equal(await deliverLessonMoveNotice(off, fcm, "A_c1_lessonMoved_r4", { now: () => NOW }), "skipped");
});

test("변경 알림 문구: 오후 · 자정 무렵도 한국 시간", () => {
  const message = moveNoticeMessage({ organizationId: "org", lessonId: "A", tokens: ["t"], fromStartsAt: at("2026-12-31", "23:00"), startsAt: at("2027-01-01", "14:30") });
  assert.equal(message.notification.body.split("\n")[0], "기존: 12월 31일 오후 11:00");
  assert.equal(message.notification.body.split("\n")[1], "변경: 1월 1일 오후 2:30");
});
