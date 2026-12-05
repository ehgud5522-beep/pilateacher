/**
 * 간부 인센 (2026-12-04 대표 결정). 점장 = (그룹재등록 + 내부 PT) × 1% · 부원장 = 실매출 × 1% · 팀장 = 20만 · 메인 보너스 = 직접.
 * 누가 그 지점 간부인지는 대표가 지점마다 고른다 -- 주은은 수업은 토월, 관리는 대방이라 **대방 명세**로 부원장 인센.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  EXECUTIVE_CODE, TEAM_LEAD_PAY, achievementOf, cleanExecutiveBranch, executiveBranchTotal, executiveLinesByInstructor, executiveLinesOfBranch,
} from "../../functions/shared/executive-pay.mjs";
import { extrasByInstructor } from "../../functions/shared/extra-pay.mjs";
import { branchPayStatementsOf, branchStatementFromSnapshot, branchStatementSnapshot, payStatementCsv, withholdingOf } from "../../functions/shared/pay-statement.mjs";
import { buildPayClose } from "../../functions/shared/pay-close.mjs";
import { executiveBranchesForSave } from "../../src/data/repositories/executive-pay-repository.js";
import {
  amountOfInput, branchCandidates, carryDesignations, deputyCandidates, draftFromDoc, executiveCandidates, executiveDraftKey, executiveSummary, inputOfAmount,
  loadExecutiveDraft, storeExecutiveDraft,
} from "../../src/features/payroll/executive-pay-view.js";

const daebang = { sales: 52000000, target: 60000000, groupRenewal: 8000000, internalPt: 3500000, managerId: "manager-d", deputyId: "jueun", teamLeadIds: ["lead-1"], bonuses: [{ instructorId: "manager-d", amount: 300000, note: "11월 목표 달성" }] };
const month = { organizationId: "org", month: "2026-12", branches: { daebang, towol: { sales: 40000000, managerId: "manager-t", groupRenewal: 2000000 } } };

test("한 지점: 점장 · 부원장 · 팀장 · 메인 보너스 줄과 금액", () => {
  const lines = executiveLinesOfBranch("daebang", daebang);
  const by = Object.fromEntries(lines.map((line) => [`${line.code}:${line.instructorId}`, line.amount]));
  assert.equal(by[`${EXECUTIVE_CODE.MANAGER}:manager-d`], 115000, "(8,000,000 + 3,500,000) × 1%");
  assert.equal(by[`${EXECUTIVE_CODE.DEPUTY}:jueun`], 520000, "52,000,000 × 1%");
  assert.equal(by[`${EXECUTIVE_CODE.TEAM_LEAD}:lead-1`], TEAM_LEAD_PAY);
  assert.equal(by[`${EXECUTIVE_CODE.BONUS}:manager-d`], 300000);
  assert.ok(lines.every((line) => line.locationId === "daebang"), "줄은 고른 지점에 단다");
  assert.equal(executiveBranchTotal("daebang", daebang), 115000 + 520000 + 200000 + 300000);
  assert.equal(achievementOf(daebang), 52000000 / 60000000);
  assert.equal(achievementOf({ sales: 1 }), null, "목표 없으면 null");
});

test("0 인 줄은 없다 · 깨진 칸은 0 · 빈칸", () => {
  assert.deepEqual(executiveLinesOfBranch("x", { managerId: "m" }), [], "점장을 골랐어도 그룹재등록 · 내부 PT 가 비면 줄 없음");
  assert.deepEqual(executiveLinesOfBranch("x", { sales: 1000000 }), [], "부원장을 안 고르면 줄 없음");
  const clean = cleanExecutiveBranch({ sales: "abc", target: -5, managerId: "a/b", teamLeadIds: ["t", "t", ""], bonuses: [{ instructorId: "", amount: 1 }, { instructorId: "p", amount: 0 }, { instructorId: "p", amount: 5.6 }] });
  assert.equal(clean.sales, 0);
  assert.equal(clean.target, 0);
  assert.equal(clean.managerId, "");
  assert.deepEqual(clean.teamLeadIds, ["t"]);
  assert.deepEqual(clean.bonuses, [{ instructorId: "p", amount: 6, note: "" }]);
  assert.deepEqual(executiveLinesByInstructor(null), new Map());
});

test("주은: 소속은 토월이어도 대방에서 고르면 대방 명세에 부원장 인센 · 3.3% 는 대방 명세에서", () => {
  const extras = extrasByInstructor({ salesMonths: [], fcMonths: [], executiveMonth: month });
  const jueun = extras.get("jueun");
  assert.equal(jueun.confirmedTotal, 520000);
  const statement = branchPayStatementsOf({
    branches: [{ locationId: "towol", pt: 2000000, group: 300000 }],
    extraLines: jueun.lines, homeLocationId: "towol",
  });
  const towol = statement.branches.find((item) => item.locationId === "towol");
  const dae = statement.branches.find((item) => item.locationId === "daebang");
  assert.ok(dae, "대방 명세가 따로 선다");
  assert.equal(dae.parts.executive, 520000);
  assert.equal(dae.gross, 520000);
  assert.equal(dae.tax.total, withholdingOf(520000).total);
  assert.equal(towol.parts.executive || 0, 0);
  assert.equal(towol.gross, 2300000);
  /* 확정 스냅샷을 거쳐도 간부 인센이 남는다 (강사가 확정 뒤 보는 명세). */
  const again = branchStatementFromSnapshot(branchStatementSnapshot(statement));
  assert.equal(again.branches.find((item) => item.locationId === "daebang").parts.executive, 520000);
});

test("서버 확정 계산에 간부 인센이 들어간다 · 수업 없는 간부도 명세가 선다", () => {
  const result = buildPayClose({
    lessons: new Map([["jueun", 2300000]]),
    lessonBranches: new Map([["jueun", [{ locationId: "towol", pt: 2000000, group: 300000 }]]]),
    homeLocationOf: () => "towol",
    executiveMonth: month,
  });
  const ids = result.statements.map((item) => item.instructorId);
  for (const id of ["jueun", "manager-d", "manager-t", "lead-1"]) assert.ok(ids.includes(id), id);
  const managerT = result.statements.find((item) => item.instructorId === "manager-t").snapshot;
  assert.equal(managerT.gross, 20000, "2,000,000 × 1%");
  const without = buildPayClose({ lessons: new Map([["jueun", 2300000]]), lessonBranches: new Map([["jueun", [{ locationId: "towol", pt: 2000000, group: 300000 }]]]), homeLocationOf: () => "towol" });
  assert.equal(result.totals.gross - without.totals.gross, 115000 + 520000 + 200000 + 300000 + 20000);
});

test("CSV 에 간부 인센 칸", () => {
  const extras = extrasByInstructor({ executiveMonth: month });
  const statement = branchPayStatementsOf({ branches: [], extraLines: extras.get("jueun").lines, homeLocationId: "towol" });
  const csv = payStatementCsv({ month: "2026-12", status: "open", rows: [{ name: "주은", statement }], nameOfLocation: () => "대방점" });
  const [head, row] = csv.replace(/^﻿/, "").split(/\r?\n/).map((line) => line.split(","));
  const at = head.indexOf("간부 인센");
  assert.ok(at > 0);
  assert.equal(Number(row[at]), 520000);
});

test("화면: 고를 사람 · 금액 칸 · 지난달 간부 이어받기 · 합계 · 이 기기 보관", () => {
  const people = executiveCandidates([
    { userId: "b", displayName: "나", role: "instructor", status: "active" },
    { userId: "a", displayName: "가", role: "area_manager", status: "active" },
    { userId: "o", displayName: "대표", role: "owner", status: "active" },
    { userId: "x", displayName: "퇴사", role: "instructor", status: "inactive" },
  ]);
  assert.deepEqual(people.map((person) => person.userId), ["a", "b"], "총괄매니저도 · 대표 · 퇴사자 빼고 · 이름순");
  assert.equal(amountOfInput("3,000,000원"), 3000000);
  assert.equal(amountOfInput(""), 0);
  assert.equal(inputOfAmount(3000000), "3,000,000");
  assert.equal(inputOfAmount(0), "");

  const carried = carryDesignations({ towol: { ...draftFromDoc(month).towol, managerId: "new-t" } }, month);
  assert.equal(carried.daebang.deputyId, "jueun");
  assert.equal(carried.daebang.sales, 0, "숫자는 넘기지 않는다");
  assert.deepEqual(carried.daebang.bonuses, [], "메인 보너스는 넘기지 않는다");
  assert.equal(carried.towol.managerId, "new-t", "이번 달에 고른 건 그대로");

  const summary = executiveSummary(draftFromDoc(month));
  assert.equal(summary.total, 115000 + 520000 + 200000 + 300000 + 20000);
  assert.equal(summary.byPerson.get("manager-d"), 415000);
  assert.equal(summary.byBranch.get("towol"), 20000);

  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) };
  storeExecutiveDraft(storage, "org", "2026-12", { daebang });
  assert.deepEqual(loadExecutiveDraft(storage, "org", "2026-12"), { daebang });
  assert.ok(store.has(executiveDraftKey("org", "2026-12")));
  storeExecutiveDraft(storage, "org", "2026-12", null);
  assert.equal(loadExecutiveDraft(storage, "org", "2026-12"), null);
  assert.equal(loadExecutiveDraft({ getItem: () => "{broken" }, "org", "2026-12"), null);
});

test("저장 모양: 빈 지점 · 이상한 지점 id 는 빼고 깨끗하게", () => {
  const saved = executiveBranchesForSave({ daebang, empty: {}, "a/b": daebang, " ": daebang });
  assert.deepEqual(Object.keys(saved), ["daebang"]);
  assert.deepEqual(saved.daebang, cleanExecutiveBranch(daebang));
});

test("앱 연결: 메뉴 · 화면 · 급여 집계가 간부 인센 문서를 읽는다 · 명세에 줄", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /key: "executive-pay", title: "간부 인센"/);
  assert.match(app, /view === "executive-pay" && showPayroll/);
  assert.match(app, /toleratingReadFailure\(readExecutiveMonth\(organizationId, month\)\)/);
  assert.match(app, /executiveMonth: executiveResult\.failed \? null : executiveResult\.items \|\| null/);
  assert.match(app, /row\("간부 인센", signed\(branch\.parts\.executive\)/);
  const server = readFileSync(new URL("../../functions/src/pay-close.js", import.meta.url), "utf8");
  assert.match(server, /tx\.get\(centre\.collection\("executivePay"\)\.doc\(key\)\)/);
  assert.match(server, /executiveMonth: executive\.exists \? executive\.data\(\) : null/);
});

test("고를 사람: 점장 · 팀장 · 메인 보너스는 그 지점 소속만, 부원장은 전 지점 (2026-12-05 대표)", () => {
  const people = executiveCandidates([
    { userId: "yeon", displayName: "강연이", role: "instructor", status: "active", locationIds: ["daebang"] },
    { userId: "jueun", displayName: "주은", role: "area_manager", status: "active", locationIds: ["towol"], isDeputyDirector: true },
    { userId: "fcdep", displayName: "FC부원장", role: "manager", status: "active", locationIds: ["sinwol"], isDeputyDirector: true },
    { userId: "boss", displayName: "총괄", role: "area_manager", status: "active" },
    { userId: "old", displayName: "옛", role: "instructor", status: "active", locationId: "daebang" },
  ]);
  assert.deepEqual(branchCandidates(people, "daebang").map((person) => person.userId).sort(), ["boss", "old", "yeon"], "토월 소속 주은은 대방 점장 칸에 안 나옴 · 지점 없는 총괄은 나옴");
  assert.deepEqual(branchCandidates(people, "towol").map((person) => person.userId).sort(), ["boss", "jueun"]);
  const screen = readFileSync(new URL("../../src/features/payroll/ExecutivePayAdmin.jsx", import.meta.url), "utf8");
  /* 부원장 칸은 부원장 표시가 붙은 사람만, 지점 · 권한 상관없이 (2026-12-05 대표 "왜 모든 강사가 다 나오는 거야"). */
  assert.deepEqual(deputyCandidates(people).map((person) => person.userId).sort(), ["fcdep", "jueun"]);
  assert.match(screen, /value=\{branch\.deputyId\} people=\{deputies\}/, "부원장은 부원장 표시 목록");
  assert.match(screen, /value=\{branch\.managerId\} people=\{people\}/, "점장은 그 지점 목록");
  assert.match(screen, /people=\{branchCandidates\(people, location\.id\)\} deputies=\{deputyCandidates\(people\)\}/);
});

test("메인 보너스는 간부 인센과 따로 칸 (2026-12-05 대표 '간부 인센과 메인 인센 따로 표기')", () => {
  const lines = [
    { code: "exec_deputy", amount: 100000, state: "confirmed", locationId: "daebang" },
    { code: "exec_bonus", amount: 50000, state: "confirmed", locationId: "daebang" },
  ];
  const statement = branchPayStatementsOf({ branches: [], extraLines: lines, homeLocationId: "daebang" });
  const dae = statement.branches[0];
  assert.equal(dae.parts.executive, 100000);
  assert.equal(dae.parts.mainBonus, 50000);
  assert.equal(dae.gross, 150000, "합계는 그대로");
  const again = branchStatementFromSnapshot(branchStatementSnapshot(statement)).branches[0];
  assert.equal(again.parts.mainBonus, 50000, "확정 스냅샷에도 따로 남는다");
  assert.equal(again.extras, 150000);
  const csv = payStatementCsv({ month: "2026-12", status: "open", rows: [{ name: "주은", statement }], nameOfLocation: () => "대방점" });
  const [head, row] = csv.replace(/^﻿/, "").split(/\r?\n/).map((line) => line.split(","));
  assert.equal(Number(row[head.indexOf("메인 보너스")]), 50000);
  assert.equal(Number(row[head.indexOf("간부 인센")]), 100000);
});
