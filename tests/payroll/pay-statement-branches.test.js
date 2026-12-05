/**
 * 지점별 급여 명세 (2026-12-04 대표: "노난영 강사 지점에서 합쳐서 보임 나눠서 보이게 해 주고 …
 * 지점마다 입금해 주는 대표자가 달라서 나눠서 보여야 함").
 * 노난영 11월: 반송점 120회 3,413,000 · 대원점 44회 1,313,000, 수업료 외 223,635 → 예전엔 전 지점 합계 한 장(실수령 4,786,315).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { summarizeOrganizationPay } from "../../src/data/repositories/payroll-repository.js";
import { lessonBranchesFromEntries, lessonBranchesFromSummary } from "../../src/features/payroll/pay-branches.js";
import {
  branchPayStatementsOf, branchStatementFromSnapshot, branchStatementSnapshot, payStatementCsv, withholdingOf,
} from "../../functions/shared/pay-statement.mjs";
import { buildPayClose, homeLocationOfMembership, lessonBranchesByInstructor, lessonTotalsByInstructor } from "../../functions/shared/pay-close.mjs";

const sales = [{ code: "sales_personal", amount: 223635, state: "confirmed" }];
const names = { bansong: "반송점", daewon: "대원점" };

test("노난영: 지점마다 한 장 -- 수업료 외는 홈(첫 지점), 세금은 지점마다", () => {
  const statement = branchPayStatementsOf({
    branches: [{ locationId: "daewon", pt: 1313000, group: 0 }, { locationId: "bansong", pt: 3413000, group: 0 }],
    extraLines: sales, homeLocationId: "bansong",
  });
  assert.deepEqual(statement.branches.map((item) => item.locationId), ["bansong", "daewon"], "홈이 맨 앞");
  const [bansong, daewon] = statement.branches;
  assert.equal(bansong.gross, 3413000 + 223635);
  assert.equal(bansong.parts.salesPersonal, 223635);
  assert.equal(daewon.gross, 1313000);
  assert.equal(daewon.parts.salesPersonal, 0);
  assert.equal(bansong.tax.total, withholdingOf(3636635).total);
  assert.equal(daewon.net, 1313000 - withholdingOf(1313000).total);
  assert.equal(statement.gross, 4949635, "세전 합은 예전과 같다");
  assert.equal(statement.net, bansong.net + daewon.net);
});

test("조정: 지점이 붙으면 그 지점, 안 붙으면 홈. 수업 없는 지점에 붙인 조정도 그 지점 명세가 생긴다", () => {
  const statement = branchPayStatementsOf({
    branches: [{ locationId: "bansong", pt: 1000000 }, { locationId: "daewon", pt: 500000 }], homeLocationId: "bansong",
    adjustments: [
      { id: "a", amount: -30000, reason: "x", locationId: "daewon" },
      { id: "b", amount: 10000, reason: "y" },
      { id: "c", amount: 20000, reason: "z", locationId: "yangsan" },
      { id: "d", amount: 50000, reason: "취소", locationId: "daewon", canceledAt: new Date() },
    ],
  });
  const by = Object.fromEntries(statement.branches.map((item) => [item.locationId, item]));
  assert.equal(by.daewon.adjustTotal, -30000, "취소한 조정은 더하지 않는다");
  assert.equal(by.daewon.adjustments.length, 2);
  assert.equal(by.bansong.adjustTotal, 10000);
  assert.equal(by.yangsan.gross, 20000);
  assert.equal(statement.adjustTotal, 0);
});

test("수업이 없고 인센만 있으면 홈 지점 한 장", () => {
  const statement = branchPayStatementsOf({ extraLines: [{ code: "fc_lessons", amount: 90000, state: "confirmed" }, { code: "sales_waiting", amount: 0, state: "waiting" }], homeLocationId: "daewon" });
  assert.equal(statement.branches.length, 1);
  assert.equal(statement.branches[0].locationId, "daewon");
  assert.equal(statement.branches[0].parts.fc, 90000);
});

test("확정 기록 → 다시 읽어도 같은 지점별 숫자", () => {
  const statement = branchPayStatementsOf({ branches: [{ locationId: "bansong", pt: 3413000, group: 75000 }, { locationId: "daewon", pt: 1313000 }], extraLines: sales, homeLocationId: "bansong",
    adjustments: [{ id: "a", amount: -30000, reason: "x", locationId: "daewon" }, { id: "b", amount: 5000, reason: "y" }] });
  const snapshot = branchStatementSnapshot(statement);
  assert.equal(snapshot.net, statement.net);
  const back = branchStatementFromSnapshot(snapshot, statement.adjustments);
  assert.deepEqual(back.branches.map((item) => [item.locationId, item.pt, item.group, item.gross, item.net, item.adjustments.length]),
    statement.branches.map((item) => [item.locationId, item.pt, item.group, item.gross, item.net, item.adjustments.length]));
  /* 지점 기록이 없는 예전 확정은 합친 한 장 그대로. */
  assert.equal(branchStatementFromSnapshot({ lessons: 100, gross: 100, net: 97 }).branches, undefined);
});

const ORG = "o1";
const entry = (id, instructorId, unitPrice, locationId) => ({
  id, organizationId: ORG, instructorId, type: "deduct", delta: -1, unitPrice, clientId: "c1", locationId, category: "pt_1_1_new", occurredAt: new Date("2026-11-12T03:00:00Z"),
});
const entries = [entry("a", "nan", 30000, "bansong"), entry("b", "nan", 28000, "daewon"), entry("c", "nan", 30000, "bansong"), entry("d", "t2", 25000, "daewon")];
const groupRows = [{ instructorId: "nan", locationId: "daewon", fullCount: 2, fullRate: 30000, emptyCount: 1 }];

test("화면(요약)과 서버(원장)의 지점별 PT · 그룹이 같고, 지점 합 = 강사 합", () => {
  const screen = summarizeOrganizationPay(entries, { groupRows });
  const server = lessonBranchesByInstructor({ organizationId: ORG, month: "2026-11", entries, groupRows });
  const totals = lessonTotalsByInstructor({ organizationId: ORG, month: "2026-11", entries, groupRows });
  const sort = (list) => list.slice().sort((a, b) => a.locationId.localeCompare(b.locationId));
  assert.deepEqual(sort(lessonBranchesFromSummary(screen, "nan")), sort(server.get("nan")));
  assert.deepEqual(sort(server.get("nan")), [{ locationId: "bansong", pt: 60000, group: 0 }, { locationId: "daewon", pt: 28000, group: 85000 }]);
  assert.equal(server.get("nan").reduce((sum, item) => sum + item.pt + item.group, 0), totals.get("nan"));
  assert.deepEqual(lessonBranchesFromEntries(entries.filter((item) => item.instructorId === "nan")).sort((a, b) => a.locationId.localeCompare(b.locationId)),
    [{ locationId: "bansong", pt: 60000, group: 0 }, { locationId: "daewon", pt: 28000, group: 0 }]);
});

test("서버 확정: 지점별 명세를 남기고 합계 실수령은 화면 계산과 같다", () => {
  const lessons = lessonTotalsByInstructor({ organizationId: ORG, month: "2026-11", entries, groupRows });
  const lessonBranches = lessonBranchesByInstructor({ organizationId: ORG, month: "2026-11", entries, groupRows });
  const homes = { nan: "bansong", t2: "daewon" };
  const result = buildPayClose({ lessons, lessonBranches, homeLocationOf: (id) => homes[id] || "",
    salesMonths: [{ instructorId: "nan", status: "confirmed", snapshot: { bracketAmount: 200000, otBonus: 0, total: 3000000 } }] });
  const nan = result.statements.find((item) => item.instructorId === "nan").snapshot;
  assert.deepEqual(nan.branches.map((item) => item.locationId), ["bansong", "daewon"]);
  assert.equal(nan.branches[0].salesPersonal, 200000);
  const screen = branchPayStatementsOf({ branches: lessonBranches.get("nan"), extraLines: [{ code: "sales_personal", amount: 200000, state: "confirmed" }], homeLocationId: "bansong" });
  assert.equal(nan.net, screen.net);
  assert.equal(result.totals.net, result.statements.reduce((sum, item) => sum + item.snapshot.net, 0));
});

test("홈 지점 = 강사 관리의 첫 지점", () => {
  assert.equal(homeLocationOfMembership({ locationIds: ["bansong", "daewon"], locationId: "daewon" }), "bansong");
  assert.equal(homeLocationOfMembership({ locationId: "daewon" }), "daewon");
  assert.equal(homeLocationOfMembership(null), "");
});

test("명세 CSV: 지점별 명세면 한 줄이 강사 · 지점 하나", () => {
  const statement = branchPayStatementsOf({ branches: [{ locationId: "bansong", pt: 3413000 }, { locationId: "daewon", pt: 1313000 }], extraLines: sales, homeLocationId: "bansong" });
  const csv = payStatementCsv({ month: "2026-11", status: "집계 중", nameOfLocation: (id) => names[id], rows: [{ name: "노난영", statement }] });
  const [head, first, second, third] = csv.replace("\uFEFF", "").split("\n");
  assert.match(head, /^월,지급일,상태,회차,강사,지점,수업료,PT 수업,그룹 수업,수업료 외,매출 인센,/);
  assert.match(first, /,노난영,반송점,3413000,3413000,0,223635,223635,/);
  assert.match(second, /,노난영,대원점,1313000,1313000,0,0,0,/);
  assert.equal(third, undefined);
});
