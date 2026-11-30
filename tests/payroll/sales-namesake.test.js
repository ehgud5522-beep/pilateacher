/* 2026-11-30 양산 FC: "김민서님 매출이 계속 어긋난다 -- 회원명 김민서 쓰면 3개가 뜨는데 동명이인인지".
   두 장부는 clientId 로 짝을 맞춘다. FC 는 센터 전체 명부라 이름으로 고르면 늘 첫 김민서로 붙었다 -- 결제일 · 금액이 같아도 "강사만 / FC 만 넣음". */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { clientChoicesFor, resolveClientChoice } from "../../src/features/sales/sales-board.js";
import { pairSalesEntries } from "../../functions/shared/sales-incentive.mjs";

const clients = [
  { id: "c-other1", name: "김민서", phone: "010-1111-2222", instructorIds: ["t-ra"] },
  { id: "c-mine", name: "김민서", phone: "010-3333-4444", instructorIds: ["t-kim"] },
  { id: "c-other2", name: "김민서", phone: "", instructorIds: [] },
  { id: "c-ji", name: "이지안", phone: "010-5555-6666", instructorIds: ["t-kim"] },
];
const nameOfInstructor = (id) => ({ "t-ra": "라미영", "t-kim": "김지나" })[id] || "";

test("namesakes get the teacher and phone tail; unique names stay plain; the instructor's own come first", () => {
  const choices = clientChoicesFor(clients, { instructorId: "t-kim", nameOfInstructor });
  assert.deepEqual(choices.map((item) => item.id).slice(0, 2), ["c-mine", "c-ji"]);
  assert.equal(choices.find((item) => item.id === "c-mine").label, "김민서 · 김지나 담당 · 뒷자리 4444");
  assert.equal(choices.find((item) => item.id === "c-other1").label, "김민서 · 라미영 담당 · 뒷자리 2222");
  assert.equal(choices.find((item) => item.id === "c-other2").label, "김민서 · 담당 없음 · 번호 her2");
  assert.equal(choices.find((item) => item.id === "c-ji").label, "이지안");
  assert.equal(new Set(choices.map((item) => item.label)).size, choices.length, "every option is distinct");
});

test("typing a bare namesake picks the instructor's own member, never the first in the list", () => {
  const choices = clientChoicesFor(clients, { instructorId: "t-kim", nameOfInstructor });
  assert.deepEqual(resolveClientChoice(choices, "김민서"), { clientId: "c-mine", ambiguous: 0 });
  assert.deepEqual(resolveClientChoice(choices, "김민서 · 라미영 담당 · 뒷자리 2222"), { clientId: "c-other1", ambiguous: 0 });
  assert.deepEqual(resolveClientChoice(choices, "이지안"), { clientId: "c-ji", ambiguous: 0 });
  // 이 강사 담당이 아닌 동명이인뿐이면 고르지 않고 몇 명인지 알린다.
  const none = clientChoicesFor(clients, { instructorId: "t-none", nameOfInstructor });
  assert.deepEqual(resolveClientChoice(none, "김민서"), { clientId: "", ambiguous: 3 });
});

test("the FC line resolved this way pairs with the instructor's line", () => {
  const choices = clientChoicesFor(clients, { instructorId: "t-kim", nameOfInstructor });
  const line = { paidOn: "2026-11-09", kind: "repurchase", amount: 318182, share: 1, ot: false, refundOfMonth: "" };
  const { pairs } = pairSalesEntries([
    { ...line, id: "i1", side: "instructor", clientId: "c-mine" },
    { ...line, id: "o1", side: "office", clientId: resolveClientChoice(choices, "김민서").clientId },
  ]);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].code, "agreed");
});

test("the editor uses the namesake choices and blocks saving an ambiguous name; the FC board passes teacher names", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  const start = app.indexOf("function SalesEntryEditor(");
  const editor = app.slice(start, app.indexOf("/** 결제 줄 한 개 (목록). */", start));
  assert.match(editor, /resolveClientChoice\(choices, value\)\.clientId/);
  assert.match(editor, /<option key=\{item\.id\} value=\{item\.label\} \/>/);
  assert.match(editor, /code: "member_namesake"/);
  assert.doesNotMatch(editor, /String\(item\.name \|\| ""\)\.trim\(\) === value\.trim\(\)/, "no first-name-wins lookup");
  assert.match(app, /clients=\{data\.clients\} busy=\{busy\} month=\{month\} nameOfInstructor=\{nameOfTeacher\}/);
});
