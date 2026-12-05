"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { manageGroupPayroll } = require("../src/group-payroll");

function fixture() {
  const org = "organizations/studio";
  const month = `${org}/groupPayroll/2026-11/locations`;
  const member = (userId, fields) => ({ organizationId: "studio", userId, status: "active", ...fields });
  const data = new Map([
    ["memberships/studio_owner", member("owner", { role: "owner" })],
    ["memberships/studio_fc", member("fc", { role: "manager", locationIds: ["east"] })],
    ["memberships/studio_teacher", member("teacher", { role: "instructor", locationId: "east", fullRoomRate: 45000 })],
    ["memberships/studio_other", member("other", { role: "instructor", locationId: "west", fullRoomRate: 30000 })],
    ["memberships/studio_unpriced", member("unpriced", { role: "instructor", locationId: "east" })],
    [`${org}/locations/east`, {}],
    [`${org}/locations/west`, {}],
  ]);
  const snap = (path) => ({ id: path.split("/").at(-1), exists: data.has(path), data: () => data.get(path) });
  const children = (path) => [...data.keys()].filter((key) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes("/")).map(snap);
  const ref = (path) => ({
    path,
    collection: (name) => ref(`${path}/${name}`),
    doc: (name) => ref(`${path}/${name}`),
    /* rateHistory 의 effectiveFrom >= 와 memberships 의 organizationId == 만 흉내 낸다. */
    where: (field, op, value) => ({
      get: async () => ({ docs: children(path).filter((doc) => {
        const got = doc.data()?.[field];
        return op === ">=" ? got.getTime() >= value.getTime() : got === value;
      }) }),
    }),
    get: async () => path === month || path === "memberships" || path.endsWith("/rateHistory")
      ? { docs: children(path) }
      : snap(path),
  });
  const db = {
    collection: ref,
    runTransaction: async (run) => {
      const writes = new Map();
      const result = await run({
        get: (doc) => doc.get(),  // 문서도 쿼리도 .get()
        getAll: (...docs) => Promise.all(docs.map((doc) => doc.get())),
        set: (doc, value) => writes.set(doc.path, value),
      });
      for (const [path, value] of writes) data.set(path, value);
      return result;
    },
  };
  const call = (uid, action, fields) => manageGroupPayroll(db, uid, {
    organizationId: "studio", month: "2026-11", action, ...fields,
  }, () => 123);
  return { call, data };
}

const edit = (instructorId, fullCount, emptyCount) => ({ instructorId, fullCount, emptyCount });

test("branch counts replace prior counts, retain the recorded rate and reject concurrent edits", async () => {
  const { call, data } = fixture();
  const first = await call("fc", "save", { locationId: "east", revision: 0, edits: [edit("teacher", 2, 3)] });
  assert.deepEqual(first, { revision: 1, rows: [{ ...edit("teacher", 2, 3), fullRate: 45000 }] });
  data.get("memberships/studio_teacher").fullRoomRate = 60000;
  await assert.rejects(call("fc", "save", { locationId: "east", revision: 0, edits: [edit("teacher", 4, 2)] }), { httpsCode: "aborted" });
  const second = await call("fc", "save", { locationId: "east", revision: 1, edits: [edit("teacher", 4, 2)] });
  assert.deepEqual(second.rows, [{ ...edit("teacher", 4, 2), fullRate: 45000 }]);
  const { rows } = await call("owner", "list");
  assert.deepEqual(rows, [{ ...second.rows[0], locationId: "east" }]);
  const cleared = await call("owner", "save", { locationId: "east", revision: 2, edits: [edit("teacher", 0, 0)] });
  assert.deepEqual(cleared, { revision: 3, rows: [] });
});

test("FC can save only their branches and a failed batch leaves every instructor unchanged", async () => {
  const { call } = fixture();
  await assert.rejects(call("fc", "list"), { httpsCode: "permission-denied" });
  await assert.rejects(call("fc", "save", { locationId: "west", revision: 0, edits: [edit("other", 1, 0)] }), { httpsCode: "permission-denied" });
  await assert.rejects(call("teacher", "list", { locationId: "east" }), { httpsCode: "permission-denied" });
  await assert.rejects(call("fc", "save", { locationId: "east", revision: 0, edits: [edit("teacher", 2, 3), edit("unpriced", 1, 0)] }), { message: "group_payroll_rate" });
  assert.deepEqual(await call("fc", "list", { locationId: "east" }), { revision: 0, rows: [], monthRates: { teacher: 45000, other: 30000, unpriced: 0 } });
  assert.deepEqual((await call("fc", "save", { locationId: "east", revision: 0, edits: [edit("unpriced", 0, 2)] })).rows,
    [{ ...edit("unpriced", 0, 2), fullRate: 0 }]);
});

/* 2026-12-02 대표: "노난영 강사가 반송 · 대원 두 군데서 수업" -- 다른 지점 소속 강사도 이 지점 그룹 급여에 넣는다. 활성 강사만. */
test("an instructor based at another branch can be paid for group classes here; inactive or non-instructor members cannot", async () => {
  const { call, data } = fixture();
  const saved = await call("fc", "save", { locationId: "east", revision: 0, edits: [edit("other", 2, 1)] });
  assert.deepEqual(saved.rows, [{ ...edit("other", 2, 1), fullRate: 30000 }], "west 소속 강사를 east 에 그 강사 풀방 금액으로");
  data.set("memberships/studio_gone", { organizationId: "studio", userId: "gone", status: "inactive", role: "instructor", locationId: "west", fullRoomRate: 30000 });
  await assert.rejects(call("fc", "save", { locationId: "east", revision: 1, edits: [edit("gone", 1, 0)] }), { message: "group_payroll_instructor" });
  await assert.rejects(call("fc", "save", { locationId: "east", revision: 1, edits: [edit("fc", 1, 0)] }), { message: "group_payroll_instructor" });
});

/* 2026-12-01 대표: 풀방금액이 오른 강사의 11월 그룹 수를 12월 1일에 넣으면 12월(새) 금액이 박혔다. 이제 그 달 말일 기준. */
test("a raise recorded after the month ends does not reach that month's group pay, and a row saved at the new rate is corrected", async () => {
  const { call, data } = fixture();
  const teacher = "memberships/studio_teacher";
  data.get(teacher).fullRoomRate = 50000; // 12월 1일 10시(한국)에 45,000 → 50,000
  data.set(`${teacher}/rateHistory/r1`, { previousRate: 45000, newRate: 50000, effectiveFrom: new Date("2026-12-01T01:00:00Z") });
  data.set(`${teacher}/rateHistory/d1`, { previousDeputyDirector: false, newDeputyDirector: false, effectiveFrom: new Date("2026-12-01T02:00:00Z") });
  const listed = await call("fc", "list", { locationId: "east" });
  assert.equal(listed.monthRates.teacher, 45000);
  assert.equal(listed.monthRates.unpriced, 0);
  const saved = await call("fc", "save", { locationId: "east", revision: 0, edits: [edit("teacher", 3, 0)] });
  assert.deepEqual(saved.rows, [{ ...edit("teacher", 3, 0), fullRate: 45000 }]);
  // 고치기 전에 새 금액으로 박힌 줄 -- 같은 수로 다시 저장하면 11월 금액으로.
  data.set("organizations/studio/groupPayroll/2026-11/locations/east", { rows: [{ ...edit("teacher", 3, 0), fullRate: 50000 }], revision: 5 });
  const fixed = await call("fc", "save", { locationId: "east", revision: 5, edits: [edit("teacher", 3, 0)] });
  assert.deepEqual(fixed.rows, [{ ...edit("teacher", 3, 0), fullRate: 45000 }]);
});

test("a raise during the month counts for that month; with no later record the stored rate stays", async () => {
  const { call, data } = fixture();
  const teacher = "memberships/studio_teacher";
  data.get(teacher).fullRoomRate = 50000;
  data.set(`${teacher}/rateHistory/r1`, { previousRate: 45000, newRate: 50000, effectiveFrom: new Date("2026-11-20T01:00:00Z") });
  assert.equal((await call("fc", "list", { locationId: "east" })).monthRates.teacher, 50000);
  // 11월 30일 23시 59분(한국)까지는 11월 -- 12월 1일 0시부터 12월.
  data.set(`${teacher}/rateHistory/r2`, { previousRate: 50000, newRate: 55000, effectiveFrom: new Date("2026-11-30T14:59:00Z") });
  data.set(`${teacher}/rateHistory/r3`, { previousRate: 55000, newRate: 60000, effectiveFrom: new Date("2026-11-30T15:00:00Z") });
  data.get(teacher).fullRoomRate = 60000;
  assert.equal((await call("fc", "list", { locationId: "east" })).monthRates.teacher, 55000);
});

test("a deputy's full-room rate is 25,000 fixed from the start month, the full-room amount before (2026-12-04)", async () => {
  const { call, data } = fixture();
  data.set("memberships/studio_deputy", { organizationId: "studio", userId: "deputy", status: "active", role: "instructor", locationId: "east", isDeputyDirector: true });
  data.set("memberships/studio_juen", { organizationId: "studio", userId: "juen", status: "active", role: "instructor", locationId: "east",
    isDeputyDirector: true, deputyDirectorFrom: "2026-12", fullRoomRate: 40000 });
  const listed = await call("owner", "list", { locationId: "east" });
  assert.equal(listed.monthRates.deputy, 25000, "풀방금액이 없어도 단가 미설정이 아니다");
  assert.equal(listed.monthRates.juen, 40000, "11월은 아직 일반 강사");
  const saved = await call("owner", "save", { locationId: "east", revision: 0, edits: [edit("deputy", 2, 1), edit("juen", 1, 0)] });
  assert.deepEqual(saved.rows.find((row) => row.instructorId === "deputy"), { instructorId: "deputy", fullCount: 2, emptyCount: 1, fullRate: 25000 });
  assert.equal(saved.rows.find((row) => row.instructorId === "juen").fullRate, 40000);
});

test("a rate put back 'from last month' is November's rate on the server too (2026-12-04, 박문형)", async () => {
  const { call, data } = fixture();
  const teacher = "memberships/studio_teacher";
  data.set(teacher, { ...data.get(teacher), fullRoomRate: 31000 });
  data.set(`${teacher}/rateHistory/a`, { previousRate: 30000, newRate: 31000, effectiveFrom: new Date("2026-11-25T03:00:00Z") });
  data.set(`${teacher}/rateHistory/b`, { previousRate: 31000, newRate: 30000, effectiveMonth: "2026-11", effectiveFrom: new Date("2026-12-04T06:00:00Z") });
  data.set(`${teacher}/rateHistory/c`, { previousRate: 30000, newRate: 31000, effectiveFrom: new Date("2026-12-04T06:01:00Z") });
  assert.equal((await call("owner", "list", { locationId: "east" })).monthRates.teacher, 30000);
  const saved = await call("owner", "save", { locationId: "east", revision: 0, edits: [edit("teacher", 3, 0)] });
  assert.equal(saved.rows.find((row) => row.instructorId === "teacher").fullRate, 30000);
});

test("an area manager who teaches gets a group payroll row -- 주은 부원장, 잠깐 총괄매니저 (2026-12-04)", async () => {
  const { call, data } = fixture();
  data.set("memberships/studio_juen", { organizationId: "studio", userId: "juen", status: "active", role: "area_manager", locationId: "east",
    isDeputyDirector: true, fullRoomRate: 40000 });
  const listed = await call("owner", "list", { locationId: "east" });
  assert.equal(listed.monthRates.juen, 25000, "총괄이어도 부원장 단가");
  const saved = await call("owner", "save", { locationId: "east", revision: 0, edits: [edit("juen", 3, 1)] });
  assert.deepEqual(saved.rows.find((row) => row.instructorId === "juen"), { instructorId: "juen", fullCount: 3, emptyCount: 1, fullRate: 25000 });
  await assert.rejects(call("owner", "save", { locationId: "east", revision: 1, edits: [edit("owner", 1, 0)] }), { message: "group_payroll_instructor" },
    "대표 · FC매니저는 여전히 안 된다");
});

test("a deputy with the FC manager role still gets a group payroll row (2026-12-05 \"부원장 아직도 안 나옴\")", async () => {
  const { call, data } = fixture();
  data.set("memberships/studio_deputyfc", { organizationId: "studio", userId: "deputyfc", status: "active", role: "manager", locationIds: ["east"],
    isDeputyDirector: true });
  data.set("memberships/studio_plainfc", { organizationId: "studio", userId: "plainfc", status: "active", role: "manager", locationIds: ["east"] });
  const listed = await call("owner", "list", { locationId: "east" });
  assert.equal(listed.monthRates.deputyfc, 25000, "FC 권한이어도 부원장 단가");
  const saved = await call("owner", "save", { locationId: "east", revision: 0, edits: [edit("deputyfc", 2, 0)] });
  assert.deepEqual(saved.rows.find((row) => row.instructorId === "deputyfc"), { instructorId: "deputyfc", fullCount: 2, emptyCount: 0, fullRate: 25000 });
  await assert.rejects(call("owner", "save", { locationId: "east", revision: 1, edits: [edit("plainfc", 1, 0)] }), { message: "group_payroll_instructor" },
    "부원장이 아닌 FC 는 여전히 안 된다");
});
