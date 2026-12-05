"use strict";

const EMPTY_ROOM_RATE = 25000;
const id = (value) => typeof value === "string" && value.length > 0 && value.length <= 200
  && !value.includes("/") && value !== "." && value !== "..";
const count = (value) => Number.isInteger(value) && value >= 0 && value <= 1000;
const rate = (value) => Number.isSafeInteger(value) && value > 0 ? value : 0;
/* 그룹 급여 칸에 설 수 있는 권한 -- 총괄매니저도 수업한다 (2026-12-04, src/features/schedule/group-payroll-people.js 와 같은 목록). */
const GROUP_PAYROLL_ROLES = Object.freeze(["instructor", "area_manager"]);
/* 부원장은 권한과 상관없이 (2026-12-05, group-payroll-people.js teachesGroup 과 같은 판정). 대표 계정은 빼고. */
const teaches = (person) => person?.status === "active"
  && (GROUP_PAYROLL_ROLES.includes(person?.role) || (person?.isDeputyDirector === true && person?.role !== "owner"));
const locationsOf = (membership) => membership?.locationIds?.length && Array.isArray(membership.locationIds)
  ? membership.locationIds : [membership?.locationId].filter(Boolean);

function fail(httpsCode, reason) {
  throw Object.assign(new Error(reason), { httpsCode });
}

function authorize(caller, organizationId, uid, locationId) {
  if (caller?.status === "active" && caller.organizationId === organizationId && caller.userId === uid) {
    if (["owner", "area_manager"].includes(caller.role)) return;
    if (caller.role === "manager" && locationId && locationsOf(caller).includes(locationId)) return;
  }
  fail("permission-denied", "group_payroll_scope");
}

const loadRate = () => import("../shared/group-rate.mjs");

/* 그 강사의 풀방금액 기록 **전부** (group-rate.mjs 머리말). 2026-12-04 부터 "지난달부터 적용" 기록이 있어 그 달 뒤의 것만으로는
   판단이 안 된다 -- 강사 한 명의 기록은 몇 줄뿐이다. get = 트랜잭션 안이면 transaction.get. month 는 이제 쓰지 않는다. */
async function historyAfter(memberships, organizationId, instructorId, month, get) {
  void month;
  const snapshot = await get(memberships.doc(`${organizationId}_${instructorId}`).collection("rateHistory"));
  return (snapshot?.docs || []).map((doc) => doc.data());
}

function buildRows(edits, previous, instructors, locationId, rateFor) {
  const rows = new Map(previous.map((row) => [row.instructorId, row]));
  const seen = new Set();
  for (const { instructorId, fullCount, emptyCount } of edits) {
    const existing = rows.get(instructorId);
    const instructor = instructors.get(instructorId);
    if (seen.has(instructorId)) fail("invalid-argument", "group_payroll_duplicate");
    seen.add(instructorId);
    /* 다른 지점 소속 강사도 넣는다 (2026-12-02 대표 "여러 지점에서 대강 뛰는 강사가 많음"). 같은 센터의 활성 강사면 된다 --
       소속 지점은 회원 보기 · 일정 범위라 그대로 두고, 그룹 급여 칸만 지점을 넘는다 (src/features/schedule/group-payroll-people.js). */
    if (!existing && !teaches(instructor)) {
      fail("failed-precondition", "group_payroll_instructor");
    }
    if (fullCount === 0 && emptyCount === 0) {
      rows.delete(instructorId);
      continue;
    }
    /* 그 달 말일 기준 (2026-12-01). 저장할 때의 금액이 아니다 -- group-rate.mjs. */
    const fullRate = rateFor(instructorId, existing, instructor);
    if (fullCount > 0 && !fullRate) fail("failed-precondition", "group_payroll_rate");
    if (!Number.isSafeInteger(fullCount * fullRate + emptyCount * EMPTY_ROOM_RATE)) {
      fail("invalid-argument", "group_payroll_amount");
    }
    rows.set(instructorId, { instructorId, fullCount, emptyCount, fullRate });
  }
  return [...rows.values()];
}

async function manageGroupPayroll(firestore, uid, data, serverTimestamp) {
  if (!uid) fail("unauthenticated", "group_payroll_login");
  const { organizationId, month, action, locationId = "", edits, revision } = data || {};
  if (!id(organizationId) || typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    || (locationId !== "" && !id(locationId)) || !["list", "save"].includes(action)) {
    fail("invalid-argument", "group_payroll_input");
  }
  const organization = firestore.collection("organizations").doc(organizationId);
  const locations = organization.collection("groupPayroll").doc(month).collection("locations");
  const memberships = firestore.collection("memberships");
  const caller = memberships.doc(`${organizationId}_${uid}`);

  if (action === "list") {
    authorize((await caller.get()).data(), organizationId, uid, locationId);
    if (!locationId) {
      const snapshot = await locations.get();
      return { rows: snapshot.docs.flatMap((doc) => (doc.data().rows || []).map((row) => ({ ...row, locationId: doc.id }))) };
    }
    const snapshot = await locations.doc(locationId).get();
    const rows = snapshot.data()?.rows || [];
    return { rows, revision: snapshot.data()?.revision || 0, monthRates: await monthRatesFor(memberships, organizationId, month, locationId, rows) };
  }

  if (!locationId || !Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(edits)
    || edits.length === 0 || edits.length > 200 || edits.some((row) => !id(row?.instructorId)
      || !count(row.fullCount) || !count(row.emptyCount))) {
    fail("invalid-argument", "group_payroll_input");
  }
  const target = locations.doc(locationId);
  return firestore.runTransaction(async (transaction) => {
    authorize((await transaction.get(caller)).data(), organizationId, uid, locationId);
    const [snapshot, location] = await transaction.getAll(target, organization.collection("locations").doc(locationId));
    if (!location.exists) fail("failed-precondition", "group_payroll_location");
    const previous = snapshot.data() || {};
    if ((previous.revision || 0) !== revision) fail("aborted", "group_payroll_conflict");
    const refs = [...new Set(edits.map(({ instructorId }) => instructorId))]
      .map((instructorId) => memberships.doc(`${organizationId}_${instructorId}`));
    const instructorDocs = await transaction.getAll(...refs);
    const instructors = new Map(instructorDocs.flatMap((doc) => {
      const instructor = doc.data();
      return instructor?.organizationId === organizationId && doc.id === `${organizationId}_${instructor.userId}`
        ? [[instructor.userId, instructor]] : [];
    }));
    const { groupFullRateForMonth } = await loadRate();
    const histories = new Map(await Promise.all([...instructors.keys()].map(async (instructorId) => (
      [instructorId, await historyAfter(memberships, organizationId, instructorId, month, (query) => transaction.get(query))]))));
    const rateFor = (instructorId, existing, instructor) => groupFullRateForMonth({
      month, history: histories.get(instructorId) || [], storedRate: existing?.fullRate, currentRate: instructor?.fullRoomRate, membership: instructor,
    });
    const rows = buildRows(edits, previous.rows || [], instructors, locationId, rateFor);
    transaction.set(target, { rows, revision: revision + 1, updatedBy: uid, updatedAt: serverTimestamp() });
    return { rows, revision: revision + 1 };
  });
}

/**
 * 화면이 보여 줄 그 달 풀방금액 (저장할 때 서버가 쓸 값과 같은 함수). 센터 활성 강사 + 이미 저장된 줄.
 * 이미 저장한 줄의 금액이 이것과 다르면 화면이 그 줄을 다시 저장할 대상으로 잡는다 -- 그래야 바로잡힌다.
 */
async function monthRatesFor(memberships, organizationId, month, locationId, rows) {
  const { groupFullRateForMonth } = await loadRate();
  const stored = new Map(rows.map((row) => [row.instructorId, row]));
  const snapshot = await memberships.where("organizationId", "==", organizationId).get();
  /* 센터의 활성 강사 전부 -- 다른 지점 강사를 추가해도 그 달 금액이 바로 보이게 (2026-12-02). locationId 는 이제 쓰지 않는다. */
  void locationId;
  const people = (snapshot?.docs || []).map((doc) => doc.data()).filter((person) => person?.userId && (stored.has(person.userId)
    || teaches(person)));
  const pairs = await Promise.all(people.map(async (person) => [person.userId, groupFullRateForMonth({
    month, history: await historyAfter(memberships, organizationId, person.userId, month, (query) => query.get()),
    storedRate: stored.get(person.userId)?.fullRate, currentRate: person.fullRoomRate, membership: person,
  })]));
  return Object.fromEntries(pairs);
}

module.exports = { manageGroupPayroll };
