import assert from "node:assert/strict";
import test from "node:test";
import { payrollClientCsv, summarizeOrganizationPay } from "../../src/data/repositories/payroll-repository.js";

test("monthly group pay joins ordinary pay and remains visible for group-only instructors and in CSV", () => {
  const entries = [{ instructorId: "a", locationId: "east", delta: -1, unitPrice: 30000 }];
  const groupRows = [
    { instructorId: "a", locationId: "east", fullCount: 2, emptyCount: 1, fullRate: 45000 },
    { instructorId: "a", locationId: "west", fullCount: 0, emptyCount: 1, fullRate: 45000 },
    { instructorId: "b", locationId: "east", fullCount: 0, emptyCount: 2, fullRate: 0 },
  ];
  const summary = { month: "2026-11", ...summarizeOrganizationPay(entries, { groupRows }) };
  assert.equal(summary.total, 220000);
  assert.equal(summary.sessions, 7);
  assert.deepEqual(summary.byInstructor.map(({ instructorId, total }) => [instructorId, total]), [["a", 170000], ["b", 50000]]);
  assert.deepEqual(summary.byLocation.map(({ locationId, total }) => [locationId, total]), [["east", 195000], ["west", 25000]]);
  const csv = payrollClientCsv(summary, {}, { instructorId: "a", locationId: "east" });
  assert.match(csv, /east,a,,그룹 풀방,,2,45000,90000/);
  assert.match(csv, /east,a,,그룹 빈방,,1,25000,25000/);
  assert.doesNotMatch(csv, /west|east,b/);
});

/* 2026-12-02 대표: "같은 강사라도 다른 지점에서 수업하면 급여 집계에 두 지점에 다 나와야 함".
   개인 수업은 회원권의 지점, 그룹 수업은 입력한 지점으로 나뉜다 -- 노난영(반송 소속)이 대원 회원 PT · 대원 그룹을 하면 대원 탭에도 선다. */
test("an instructor who teaches at two branches appears under both branches, and once in the all-branch total", () => {
  const entries = [
    { instructorId: "nan", locationId: "bansong", delta: -1, unitPrice: 30000 },
    { instructorId: "nan", locationId: "daewon", delta: -1, unitPrice: 25000 },
  ];
  const groupRows = [
    { instructorId: "nan", locationId: "daewon", fullCount: 2, emptyCount: 0, fullRate: 40000 },
    { instructorId: "nan", locationId: "bansong", fullCount: 1, emptyCount: 0, fullRate: 40000 },
  ];
  const summary = summarizeOrganizationPay(entries, { groupRows });
  const at = (locationId) => summary.byLocation.find((location) => location.locationId === locationId)?.byInstructor.find((row) => row.instructorId === "nan");
  assert.equal(at("bansong")?.total, 70000, "반송: PT 30,000 + 그룹 40,000");
  assert.equal(at("daewon")?.total, 105000, "대원: PT 25,000 + 그룹 80,000");
  assert.deepEqual(summary.byInstructor.map(({ instructorId, total }) => [instructorId, total]), [["nan", 175000]], "지급은 한 줄 (전 지점 합계)");
});
