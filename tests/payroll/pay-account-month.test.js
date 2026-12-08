/**
 * 2026-12-02 대표: 강사 급여 계좌 · 급여 화면이 처음 여는 달 · 그룹 급여에 다른 지점 강사.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { normalizePayAccount, payAccountErrors, payAccountLine, payAccountNote, payAccountsByInstructor } from "../../src/features/payroll/pay-account.js";
import { initialPayMonth, rememberPayMonth, settlementMonth } from "../../src/features/payroll/pay-month.js";
import { groupPayrollPeople } from "../../src/features/schedule/group-payroll-people.js";
import { payStatementCsv, payStatementOf } from "../../src/features/payroll/pay-statement.js";

const memoryStore = () => { const map = new Map(); return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)) }; };

test("처음 여는 달: 15일까지는 지난달, 16일부터 이번 달 · 1월 초는 지난해 12월", () => {
  assert.equal(settlementMonth(new Date(2026, 11, 2)), "2026-11");
  assert.equal(settlementMonth(new Date(2026, 11, 15)), "2026-11");
  assert.equal(settlementMonth(new Date(2026, 11, 16)), "2026-12");
  assert.equal(settlementMonth(new Date(2027, 0, 3)), "2026-12");
});

test("고른 달은 하루 기억 (급여 집계 ↔ 그룹수업, PC 웹의 다른 탭 · 새로고침) · 하루 지나면 날짜 규칙 · 늦은 달 · 깨진 값 · 저장이 막혀도 동작", () => {
  const store = memoryStore();
  const day = new Date(2026, 11, 20, 10);
  assert.equal(initialPayMonth(day, store), "2026-12");
  rememberPayMonth("2026-11", store, day);
  assert.equal(initialPayMonth(new Date(2026, 11, 20, 18), store), "2026-11", "16일 뒤에도 그날 고른 11월");
  assert.equal(initialPayMonth(new Date(2026, 11, 21, 11), store), "2026-12", "하루 지나면 날짜 규칙");
  rememberPayMonth("2027-03", store, day);
  assert.equal(initialPayMonth(day, store), "2026-12", "아직 안 온 달은 무시");
  rememberPayMonth("엉망", store, day);
  assert.equal(initialPayMonth(day, store), "2026-12", "깨진 값은 저장하지 않는다");
  store.setItem("pilateacher.payMonth", "{깨진 json");
  assert.equal(initialPayMonth(new Date(2026, 11, 2), store), "2026-11");
  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(initialPayMonth(new Date(2026, 11, 2), broken), "2026-11");
  assert.doesNotThrow(() => rememberPayMonth("2026-11", broken));
  assert.equal(initialPayMonth(new Date(2026, 11, 2), null), "2026-11");
});

test("계좌: 정리 · 막는 이유(코드) · 비우면 지우기 · 한 줄 · 계정을 바꾼 강사", () => {
  assert.deepEqual(normalizePayAccount({ bankName: " 국민 ", accountNumber: "123 45.6789--01", holder: "" }), { note: "", bankName: "국민", accountNumber: "123456789-01", holder: "" });
  assert.deepEqual(payAccountErrors({ bankName: "", accountNumber: "", holder: "" }), [], "다 비우면 지우기");
  assert.deepEqual(payAccountErrors({ bankName: "", accountNumber: "1234567" }).map((item) => item.code), ["bank_required"]);
  assert.deepEqual(payAccountErrors({ bankName: "신한", accountNumber: "12-3" }).map((item) => item.code), ["account_short"]);
  assert.equal(payAccountLine({ bankName: "국민", accountNumber: "123-456-789", holder: "김예금" }), "국민 123-456-789 (김예금)");
  assert.equal(payAccountLine({ bankName: "", accountNumber: "", holder: "" }), "");
  /* 특이사항 (2026-12-08): 계좌 없이 특이사항만 적어도 저장된다 · 한 줄로 정리 · 100자. */
  assert.deepEqual(payAccountErrors({ bankName: "", accountNumber: "", holder: "", note: "현금 지급" }), []);
  assert.equal(payAccountNote({ note: "  현금\n 지급 " }), "현금 지급");
  assert.equal(payAccountNote(null), "");
  assert.equal(normalizePayAccount({ note: "가".repeat(150) }).note.length, 100);
  const map = payAccountsByInstructor([{ instructorId: "old", bankName: "옛" }, { instructorId: "new", bankName: "새" }], (id) => (id === "old" ? "new" : id));
  assert.equal(map.get("new").bankName, "새", "새 uid 로 적은 계좌가 이긴다");
});

test("명세 CSV 에 은행 · 계좌번호 · 예금주 (없으면 빈칸)", () => {
  const statement = payStatementOf({ lessons: 1000000 });
  const csv = payStatementCsv({ month: "2026-11", status: "집계 중", rows: [
    { name: "가", statement, account: { bankName: "국민", accountNumber: "123-456", holder: "" } },
    { name: "나", statement },
  ] });
  const [head, first, second] = csv.replace("﻿", "").split("\n");
  assert.match(head, /,은행,계좌번호,예금주,특이사항$/);
  assert.match(first, /,국민,123-456,,$/);
  assert.match(second, /,,,,$/);
});

test("그룹 급여 칸: 소속 강사 → 저장된 · 지난달 · 추가한 다른 지점 강사, 비활성은 지난달 · 추가에서 빠진다", () => {
  const instructors = [
    { userId: "home", displayName: "가 소속", role: "instructor", status: "active", locationId: "daewon" },
    { userId: "nan", displayName: "노난영", role: "instructor", status: "active", locationId: "bansong" },
    { userId: "wi", displayName: "위진영", role: "instructor", status: "active", locationId: "bansong" },
    { userId: "gone", displayName: "퇴사", role: "instructor", status: "inactive", locationId: "bansong" },
    { userId: "fc", displayName: "FC", role: "manager", status: "active", locationIds: ["daewon"] },
  ];
  const base = groupPayrollPeople({ instructors, locationId: "daewon" });
  assert.deepEqual(base.people.map((person) => person.userId), ["home"]);
  assert.deepEqual(base.addable.map((person) => person.userId), ["nan", "wi"], "활성 강사만 추가할 수 있다");
  const next = groupPayrollPeople({ instructors, locationId: "daewon", storedIds: ["gone"], carriedIds: ["nan", "gone"], addedIds: ["wi"] });
  assert.deepEqual(next.people.map((person) => [person.userId, person.home]), [["home", true], ["nan", false], ["wi", false], ["gone", false]], "소속 먼저, 그 밖은 이름순");
  assert.ok(next.people.some((person) => person.userId === "gone"), "이 달 저장된 퇴사자는 보인다");
  assert.deepEqual(next.addable, []);
  assert.deepEqual(groupPayrollPeople({ instructors, locationId: "daewon", carriedIds: ["gone"] }).people.map((person) => person.userId), ["home"], "지난달의 퇴사자는 안 나온다");
});

test("규칙: payAccounts 는 대표급만 · 계좌번호는 숫자와 - 만 · 지우기 없음", () => {
  const rules = readFileSync(new URL("../../firestore.foundation.rules", import.meta.url), "utf8");
  const block = rules.slice(rules.indexOf("match /payAccounts/{accountInstructorId}"), rules.indexOf("match /payStatements/{statementId}"));
  assert.match(block, /allow get, list: if hasRole\(organizationId, ownerLevel\(\)\)/);
  assert.match(block, /accountNumber\.matches\("\^\[0-9-\]\{0,40\}\$"\)/);
  assert.match(block, /allow delete: if false/);
});

test("그룹 급여 칸: 총괄매니저도 선다 -- 소속 지점이면 그 지점 칸, 아니면 [추가] 목록 (2026-12-04 주은 부원장 · 잠깐 총괄)", () => {
  const instructors = [
    { userId: "home", displayName: "가 소속", role: "instructor", status: "active", locationId: "towol" },
    { userId: "juen", displayName: "주은", role: "area_manager", status: "active", locationId: "towol", isDeputyDirector: true },
    { userId: "area", displayName: "총괄", role: "area_manager", status: "active", locationId: "bansong" },
    { userId: "fc", displayName: "FC", role: "manager", status: "active", locationIds: ["towol"] },
    { userId: "boss", displayName: "대표", role: "owner", status: "active", locationId: "towol" },
  ];
  const { people, addable } = groupPayrollPeople({ instructors, locationId: "towol" });
  assert.deepEqual(people.map((person) => person.userId), ["home", "juen"], "총괄매니저인 부원장도 소속 지점 칸에 선다");
  assert.deepEqual(addable.map((person) => person.userId), ["area"], "다른 지점 총괄은 추가할 수 있고, FC · 대표는 아니다");
});

test("그룹 급여 칸: 부원장은 권한과 상관없이 선다 -- FC매니저 권한의 부원장도 (2026-12-05 대표 \"부원장 아직도 안 나옴\")", () => {
  const instructors = [
    { userId: "home", displayName: "가 소속", role: "instructor", status: "active", locationId: "towol" },
    { userId: "deputyFc", displayName: "부원장(FC 권한)", role: "manager", status: "active", locationIds: ["towol"], isDeputyDirector: true },
    { userId: "deputyFar", displayName: "부원장(다른 지점 FC)", role: "manager", status: "active", locationIds: ["bansong"], isDeputyDirector: true },
    { userId: "fc", displayName: "FC", role: "manager", status: "active", locationIds: ["towol"] },
    { userId: "boss", displayName: "대표", role: "owner", status: "active", locationId: "towol", isDeputyDirector: true },
    { userId: "left", displayName: "퇴사 부원장", role: "manager", status: "inactive", locationIds: ["towol"], isDeputyDirector: true },
  ];
  const { people, addable } = groupPayrollPeople({ instructors, locationId: "towol" });
  assert.deepEqual(people.map((person) => person.userId), ["home", "deputyFc"], "소속 지점이면 그 칸에");
  assert.deepEqual(addable.map((person) => person.userId), ["deputyFar"], "다른 지점 부원장은 [추가] 에. 일반 FC · 대표 · 퇴사자는 아니다");
});

test("급여 집계: 특이사항은 이름 옆 · 계좌 칸 · 오른쪽 상세에 주황으로, 직접 적기 (2026-12-08)", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /data-pay-note-badge|data-pay-note-summary/, "표에는 이름 주황만 (2026-12-08)");
  assert.match(app, /data-pay-account-note>특이사항 · \{note\}/);
  assert.match(app, /aria-label="특이사항"/);
  assert.doesNotMatch(app, /data-pay-account-note-preset/, "미리 정한 문구 버튼은 없다 (2026-12-08)");
  assert.match(app, /placeholder="특이사항 남기기"/);
  /* 이름은 주황 굵은 글씨 -- 표 · 펼치는 줄 · 오른쪽 상세 모두. */
  assert.match(app, /style=\{note \? \{ color: WARN, fontWeight: 800 \} : undefined\} data-pay-name-flagged/);
  assert.equal((app.match(/flagged=\{Boolean\(payAccountNote\(accounts\.get\(/g) || []).length, 3);
});
