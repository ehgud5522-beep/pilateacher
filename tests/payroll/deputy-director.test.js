/* 2026-12-04 대표: "부원장 그룹단가 입력하는 칸이 없다고 함, 만들어줘, 2.5 고정이야" ·
   "주은은 부원장인데 12월부터 부원장으로 적용, 11월까지는 일반강사처럼 적용해야 함" (functions/shared/deputy-director.mjs). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  DEPUTY_GROUP_FULL_RATE, deputyDirectorFromOf, isDeputyDirectorAt, isDeputyDirectorInMonth, kstMonthOf,
} from "../../functions/shared/deputy-director.mjs";
import { groupFullRateForMonth } from "../../functions/shared/group-rate.mjs";

const deputy = (deputyDirectorFrom) => ({ isDeputyDirector: true, ...(deputyDirectorFrom === undefined ? {} : { deputyDirectorFrom }) });

test("2.5 fixed means 25,000 won per full-room group lesson", () => {
  assert.equal(DEPUTY_GROUP_FULL_RATE, 25000);
});

test("a deputy counts from the start month; before it they are an ordinary instructor", () => {
  const juEun = deputy("2026-12");
  assert.equal(isDeputyDirectorInMonth(juEun, "2026-11"), false);
  assert.equal(isDeputyDirectorInMonth(juEun, "2026-12"), true);
  assert.equal(isDeputyDirectorInMonth(juEun, "2027-01"), true);
  // 시작 달이 없으면 전처럼 언제나 부원장 -- 이미 지정된 부원장은 바뀌지 않는다.
  assert.equal(isDeputyDirectorInMonth(deputy(), "2020-01"), true);
  assert.equal(isDeputyDirectorInMonth(deputy(""), "2020-01"), true);
  // 부원장이 아니면 시작 달이 있어도 아니다.
  assert.equal(isDeputyDirectorInMonth({ isDeputyDirector: false, deputyDirectorFrom: "2026-01" }, "2026-12"), false);
  assert.equal(isDeputyDirectorInMonth(null, "2026-12"), false);
  // 이상한 값은 없는 것으로 본다.
  assert.equal(deputyDirectorFromOf({ deputyDirectorFrom: "2026-13" }), "");
});

test("a lesson is judged by the Korean month it happened in", () => {
  const juEun = deputy("2026-12");
  // 11월 30일 밤 11시(한국) 수업을 12월 2일에 확정해도 11월 수업이다.
  assert.equal(kstMonthOf(new Date("2026-11-30T14:00:00Z")), "2026-11");
  assert.equal(isDeputyDirectorAt(juEun, new Date("2026-11-30T14:00:00Z")), false);
  // 12월 1일 0시(한국)는 12월.
  assert.equal(kstMonthOf(new Date("2026-11-30T15:00:00Z")), "2026-12");
  assert.equal(isDeputyDirectorAt(juEun, new Date("2026-11-30T15:00:00Z")), true);
});

test("group payroll uses 25,000 in deputy months and the full-room amount before", () => {
  const juEun = { ...deputy("2026-12"), fullRoomRate: 40000 };
  assert.equal(groupFullRateForMonth({ month: "2026-11", currentRate: 40000, membership: juEun }), 40000);
  assert.equal(groupFullRateForMonth({ month: "2026-12", currentRate: 40000, membership: juEun }), 25000);
  // 풀방금액이 없는 부원장도 단가 미설정이 아니다.
  assert.equal(groupFullRateForMonth({ month: "2026-12", membership: deputy() }), 25000);
  // 일반 강사는 그대로.
  assert.equal(groupFullRateForMonth({ month: "2026-12", currentRate: 45000, membership: { fullRoomRate: 45000 } }), 45000);
});

test("the screens use the lesson date, and the editor has the start month and the fixed rate", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /isDeputyDirector: organization(Context)?\??\.isDeputyDirector === true/,
    "차감 · 미리보기가 지금 플래그를 그대로 쓰면 11월 수업이 5:5 로 박힌다");
  assert.equal((app.match(/isDeputyDirectorAt\(/g) || []).length, 3, "직접 차감 · 수업 확정 · 미리보기");
  assert.match(app, /data-deputy-from/);
  assert.match(app, /부원장 그룹 단가/);
  assert.match(app, /setInstructorDeputyDirectorFrom\(/);
  const group = await readFile(new URL("../../src/features/schedule/GroupPayrollAdmin.jsx", import.meta.url), "utf8");
  assert.match(group, /isDeputyDirectorInMonth\(person, month\)/);
  assert.match(group, /부원장 고정/);
});
