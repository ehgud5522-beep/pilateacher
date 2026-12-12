/* 2026-12-04 대방점 곽소형 · 김민정: 다른 지점 김민정(나한흠 담당)에게 판 줄이 "두 쪽이 다름 · 회원 (같은 이름 · 다른 기록)" 으로 남았다.
   강사 명부는 자기 범위뿐이라 "김민정" 을 치면 강사 담당의 다른 김민정에게 저절로 붙었고, 사무실은 센터 전체에서 나한흠 담당 김민정을 골랐다. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { attachedMemberHint, clientChoicesFor, detachToNameOnly, memberSidesOf, resolveClientChoice } from "../../src/features/sales/sales-board.js";
import { PAIR, pairSalesEntries } from "../../functions/shared/sales-incentive.mjs";

/* 강사(곽소형)가 보는 명부: 자기 담당 김민정 하나. 센터 전체에는 나한흠 담당 김민정이 하나 더 있다. */
const mine = { id: "c-daebang", name: "김민정", phone: "010-2222-1111", instructorIds: ["t-kwak"] };
const otherBranch = { id: "c-other", name: "김민정", phone: "010-9999-4315", instructorIds: ["t-na"] };
const nameOf = (id) => [mine, otherBranch].find((item) => item.id === id)?.name || "";
const line = { paidOn: "2026-11-24", kind: "ot", amount: 454545, share: 1, ot: false, refundOfMonth: "", month: "2026-11" };

test("typing the name in the instructor's own list attaches to her member -- and says which one", () => {
  const choices = clientChoicesFor([mine], { instructorId: "t-kwak" });
  const typed = resolveClientChoice(choices, "김민정");
  assert.equal(typed.clientId, "c-daebang");
  const hint = attachedMemberHint({ ...line, side: "instructor", clientId: typed.clientId, memberLabel: "" }, [mine]);
  assert.equal(hint.text, "명부의 김민정 (뒷자리 1111) 회원으로 저장돼요");
  assert.equal(attachedMemberHint({ ...line, kind: "group", clientId: "c-daebang" }, [mine]), null, "그룹은 명부에 없다");
  assert.equal(attachedMemberHint({ ...line, clientId: "c-daebang", recordId: "p1_issue" }, [mine]), null, "앱 기록에서 가져온 줄은 회원이 정해져 있다");
  assert.equal(attachedMemberHint({ ...line, clientId: "", memberLabel: "김민정" }, [mine]), null);
});

test("the wrong attachment is what split the two ledgers, and both members are now shown", () => {
  const instructor = { id: "i1", side: "instructor", clientId: "c-daebang", memberLabel: "", ...line };
  const office = { id: "o1", side: "office", clientId: "c-other", memberLabel: "", ...line };
  const { pairs } = pairSalesEntries([instructor, office], { nameOf });
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].code, PAIR.DIFFERS);
  const labels = { "c-daebang": "김민정 · 곽소형 담당 · 뒷자리 1111", "c-other": "김민정 · 나한흠 담당 · 뒷자리 4315" };
  assert.deepEqual(memberSidesOf(pairs[0], (entry) => labels[entry.clientId]), {
    instructor: "김민정 · 곽소형 담당 · 뒷자리 1111", office: "김민정 · 나한흠 담당 · 뒷자리 4315",
  });
});

test("[다른 지점 · 명부에 없는 다른 회원] saves the name only, which pairs with the office's pick as the same member", () => {
  const attached = { id: "i1", side: "instructor", clientId: "c-daebang", memberLabel: "", ...line };
  const fixed = detachToNameOnly(attached, "김민정");
  assert.equal(fixed.clientId, "");
  assert.equal(fixed.memberLabel, "김민정");
  const office = { id: "o1", side: "office", clientId: "c-other", memberLabel: "", ...line };
  const { pairs, canConfirm } = pairSalesEntries([fixed, office], { nameOf });
  assert.equal(pairs[0].code, PAIR.AGREED);
  assert.equal(canConfirm, true);
  assert.equal(memberSidesOf(pairs[0], () => "x"), null, "같으면 두 쪽 회원 줄은 없다");
});

test("other differences don't produce the two-member line", () => {
  const instructor = { id: "i1", side: "instructor", clientId: "c-other", memberLabel: "", ...line };
  const office = { id: "o1", side: "office", clientId: "c-other", memberLabel: "", ...line, amount: 400000 };
  const { pairs } = pairSalesEntries([instructor, office], { nameOf });
  assert.equal(pairs[0].code, PAIR.DIFFERS);
  assert.equal(memberSidesOf(pairs[0], () => "x"), null);
});

test("the screen wires the hint, the detach button (instructor only) and the two-member line", async () => {
  const source = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(source, /attachedMemberHint\(draft, clients\)/);
  assert.match(source, /nameOfInstructor === undefined \? <button[^>]*\n?[^>]*data-sales-detach/);
  assert.match(source, /onChange\(detachToNameOnly\(draft, hint\.name\)\)/);
  assert.match(source, /memberSidesOf\(pair, nameOf\)/);
  assert.match(source, /data-sales-member-sides/);
});

/* 2026-12-06 (다시): 강사가 [넣기] 로 앱 기록에서 가져온 줄은 [다른 회원이에요] 가 안 떠 줄이 그대로 남았다. */
test("a line taken from an app record can be turned into a name-only line", async () => {
  const { detachFromRecord } = await import("../../src/features/sales/sales-board.js");
  const fromRecord = { id: "i1", side: "instructor", clientId: "c-daebang", memberLabel: "", recordId: "p1_issue", passId: "p1", ...line };
  const fixed = detachFromRecord(fromRecord, "김민정");
  assert.deepEqual([fixed.recordId, fixed.passId, fixed.clientId, fixed.memberLabel], ["", "", "", "김민정"]);
  assert.equal(fixed.amount, 454545, "금액 · 날짜 · 구분은 그대로");
  const office = { id: "o1", side: "office", clientId: "c-other", memberLabel: "", ...line };
  assert.equal(pairSalesEntries([fixed, office], { nameOf }).pairs[0].code, PAIR.AGREED);
});

test("the office can take the instructor's member in one tap", async () => {
  const { officeDraftWithInstructorMember } = await import("../../src/features/sales/sales-board.js");
  const instructor = { id: "i1", side: "instructor", clientId: "c-daebang", memberLabel: "", recordId: "p1_issue", ...line };
  const office = { id: "o1", side: "office", clientId: "c-other", memberLabel: "", ...line };
  const before = pairSalesEntries([instructor, office], { nameOf }).pairs[0];
  assert.equal(before.code, PAIR.DIFFERS);
  const draft = officeDraftWithInstructorMember(before);
  assert.equal(draft.id, "o1", "사무실 줄을 고친다");
  assert.equal(draft.clientId, "c-daebang");
  assert.equal(pairSalesEntries([instructor, draft], { nameOf }).pairs[0].code, PAIR.AGREED);
  const nameOnly = officeDraftWithInstructorMember({ instructor: { ...instructor, clientId: "", memberLabel: "김민정" }, office });
  assert.deepEqual([nameOnly.clientId, nameOnly.memberLabel], ["", "김민정"]);
  assert.equal(officeDraftWithInstructorMember({ instructor, office: null }), null);
});

test("the screen wires the record detach (instructor only), the office take button and both sides' app records", async () => {
  const source = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(source, /nameOfInstructor === undefined \? <button[^>]*data-sales-detach-record/);
  assert.match(source, /setDraft\(officeDraftWithInstructorMember\(pair\)\)/);
  assert.match(source, /data-sales-evidence="instructor"/);
});
