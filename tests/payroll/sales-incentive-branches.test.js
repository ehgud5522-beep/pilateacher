/**
 * 매출 인센 지점마다 (2026-12-04 대표: "지점마다 입금해 주는 대표자가 다름" → 2단계 "매출 줄마다 지점 고르기",
 * 구간제라 합쳤을 때와 금액이 달라질 수 있음 -- 승인). 계산 · 대조 · 확정 숫자 · 급여 명세의 지점 배치.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  PAIR, SALES_KIND, branchOfEntry, confirmSnapshot, entryProblems, monthStatement, monthStatementByBranch, pairSalesEntries, suggestionsFor,
} from "../../functions/shared/sales-incentive.mjs";
import { extraPayOf } from "../../functions/shared/extra-pay.mjs";
import { branchPayStatementsOf } from "../../functions/shared/pay-statement.mjs";
import { blankEntry, entryFromSuggestion, entryPreview, mySalesView, salesBoardRows } from "../../src/features/sales/sales-board.js";

const sale = (amount, extra = {}) => ({ month: "2026-11", side: "instructor", kind: SALES_KIND.REPURCHASE, amount, share: 1, ot: false, clientId: "c1", ...extra });

test("빈 지점 칸 = 홈 지점 -- 지점이 하나면 예전 monthStatement 와 같은 숫자", () => {
  const entries = [sale(4200000), sale(900000, { clientId: "c2", locationId: "bansong" })];
  const old = monthStatement({ entries, month: "2026-11" });
  const byBranch = monthStatementByBranch({ entries, month: "2026-11", homeLocationId: "bansong" });
  assert.equal(branchOfEntry(entries[0], "bansong"), "bansong");
  assert.equal(byBranch.payout, old.payout);
  assert.equal(byBranch.bracket.amount, old.bracket.amount);
  assert.deepEqual(byBranch.branches.map((item) => item.locationId), ["bansong"]);
});

test("지점마다 구간: 반송 420만 + 토월 420만 = 16만 + 16만 (합쳐 840만이면 64만) · OT · 그룹도 지점마다", () => {
  const entries = [
    sale(4200000, { locationId: "towol" }),
    sale(4200000, { clientId: "c2", ot: true }),
    sale(1000000, { clientId: "", memberLabel: "그룹", kind: SALES_KIND.GROUP, locationId: "towol" }),
  ];
  const statement = monthStatementByBranch({ entries, month: "2026-11", homeLocationId: "bansong" });
  assert.deepEqual(statement.branches.map((item) => item.locationId), ["bansong", "towol"], "홈 먼저");
  const [bansong, towol] = statement.branches;
  assert.equal(bansong.bracket.amount, 160000);
  assert.equal(bansong.otBonus, 420000);
  assert.equal(towol.bracket.amount, 160000);
  assert.equal(towol.groupBonus, 50000);
  assert.equal(statement.bracket.amount, 320000);
  assert.equal(statement.payout, 160000 + 420000 + 160000 + 50000);
  assert.ok(statement.payout < monthStatement({ entries, month: "2026-11" }).payout, "합쳐 세면 64만 구간");
});

test("환수도 같은 지점끼리 -- 10월 토월 500만 → 11월 토월 환불 100만 = 25만 → 16만, 9만 환수 (반송 매출은 상관없음)", () => {
  const entries = [
    sale(5000000, { month: "2026-10", locationId: "towol" }),
    sale(4000000, { month: "2026-10", clientId: "c3" }),
    sale(1000000, { kind: SALES_KIND.REFUND, refundOfMonth: "2026-10", locationId: "towol" }),
  ];
  const statement = monthStatementByBranch({ entries, month: "2026-11", homeLocationId: "bansong" });
  assert.deepEqual(statement.branches.map((item) => item.locationId), ["towol"]);
  assert.equal(statement.clawbackTotal, 90000);
});

test("두 장부 대조: 지점 칸도 맞춰 본다 -- 빈 칸 = 홈 지점이라 옛 앱 줄과 홈 지점을 고른 줄은 같음", () => {
  const office = (extra = {}) => sale(4200000, { side: "office", ...extra });
  assert.equal(pairSalesEntries([sale(4200000), office({ locationId: "bansong" })], { homeLocationId: "bansong" }).pairs[0].code, PAIR.AGREED);
  const differs = pairSalesEntries([sale(4200000, { locationId: "towol" }), office()], { homeLocationId: "bansong" }).pairs[0];
  assert.equal(differs.code, PAIR.DIFFERS);
  assert.deepEqual(differs.diffs.map((item) => item.label), ["지점"]);
});

test("확정 숫자에 지점마다 -- 급여 명세가 그 지점에 넣는다, 예전 확정(지점 없음)은 홈", () => {
  const statement = monthStatementByBranch({ entries: [sale(4200000, { locationId: "towol" }), sale(4200000, { clientId: "c2" })], month: "2026-11", homeLocationId: "bansong" });
  const snapshot = confirmSnapshot(statement, 2);
  assert.deepEqual(snapshot.branches.map((item) => [item.locationId, item.bracketAmount, item.payout]), [["bansong", 160000, 160000], ["towol", 160000, 160000]]);
  assert.equal(confirmSnapshot(monthStatement({ entries: [sale(4200000)], month: "2026-11" }), 1).branches, undefined, "monthStatement 만이면 예전 모양");

  const extra = extraPayOf({ salesMonth: { status: "confirmed", snapshot } });
  assert.deepEqual(extra.lines.map((line) => [line.code, line.locationId, line.amount]), [["sales_personal", "bansong", 160000], ["sales_personal", "towol", 160000]]);
  const pay = branchPayStatementsOf({ branches: [{ locationId: "bansong", pt: 1000000 }], extraLines: extra.lines, homeLocationId: "bansong" });
  assert.deepEqual(pay.branches.map((item) => [item.locationId, item.parts.salesPersonal]), [["bansong", 160000], ["towol", 160000]], "수업이 없는 지점이어도 그 지점 명세");

  const legacy = extraPayOf({ salesMonth: { status: "confirmed", snapshot: { total: 4200000, bracketAmount: 160000, otBonus: 0, payout: 160000 } } });
  assert.equal(legacy.lines[0].locationId, undefined);
  assert.equal(branchPayStatementsOf({ branches: [{ locationId: "daewon", pt: 1 }], extraLines: legacy.lines, homeLocationId: "bansong" })
    .branches.find((item) => item.locationId === "bansong").parts.salesPersonal, 160000);
});

test("후보 · 빈 줄은 지점을 채워 둔다 -- 회원권 발급 지점, 없으면 홈", () => {
  const records = [{ recordId: "r1", passId: "p1", clientId: "c1", instructorId: "t1", kind: "issue", cashPrice: 1000000, pass: { locationId: "towol" } },
    { recordId: "r2", passId: "p2", clientId: "c2", instructorId: "t1", kind: "issue", cashPrice: 1000000, pass: {} }];
  const [first, second] = suggestionsFor({ instructorId: "t1", records, claims: [] });
  assert.equal(entryFromSuggestion(first, { side: "instructor", instructorId: "t1", month: "2026-11", locationId: "bansong" }).locationId, "towol");
  assert.equal(entryFromSuggestion(second, { side: "instructor", instructorId: "t1", month: "2026-11", locationId: "bansong" }).locationId, "bansong");
  assert.equal(blankEntry({ side: "office", instructorId: "t1", month: "2026-11", locationId: "bansong" }).locationId, "bansong");
  assert.deepEqual(entryProblems({ ...sale(1), locationId: "a/b" }).includes("location_invalid"), true);
});

test("화면: 미리보기는 그 줄의 지점 합계로, 강사 · 대조 화면도 지점마다", () => {
  const entries = [sale(3800000, { id: "a", locationId: "towol" }), sale(4200000, { id: "b", clientId: "c2" })];
  const preview = entryPreview({ entries, month: "2026-11", homeLocationId: "bansong", draft: sale(300000, { side: "instructor", clientId: "c9", locationId: "towol" }) });
  assert.equal(preview.delta, 160000, "토월 380만 → 410만이면 첫 구간");
  assert.equal(preview.branchAfter.total, 4100000);
  assert.equal(preview.manyBranches, true);

  const mine = mySalesView({ entries, records: [], instructorId: "t1", month: "2026-11", monthDoc: null, homeLocationId: "bansong" });
  assert.equal(mine.statement.payout, 160000);
  assert.equal(mine.cheerLocationId, "bansong", "응원은 매출이 가장 큰 지점");

  const rows = salesBoardRows({ instructors: [{ userId: "t1", displayName: "노난영", locationIds: ["bansong", "daewon"] }], entriesByInstructor: new Map([["t1", [
    { ...entries[0], instructorId: "t1" }, { ...entries[0], id: "c", side: "office", instructorId: "t1" },
  ]]]), monthsByInstructor: new Map(), month: "2026-11", viewerUid: "boss", homeOf: (member) => member.locationIds[0] });
  assert.equal(rows[0].homeLocationId, "bansong");
  assert.equal(rows[0].pairing.canConfirm, true);
  assert.deepEqual(rows[0].statement.branches.map((item) => item.locationId), ["towol"]);
});
