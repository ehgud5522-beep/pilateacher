/** 겹치는 일정 (2026-12-08 대표 "회원 위에 수업이 겹쳐서 예약이 됨"). 같은 회원은 막고, 다른 일정은 한 번 더 묻는다. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { registerClashState } from "../../src/features/schedule/register-view.js";

const lesson = (id, memberId, status = "booked") => ({ id, date: "2026-12-08", start: "10:00", end: "10:50", attendees: [{ memberId, status }] });

test("같은 회원이 그 시간에 이미 있으면 막는다", () => {
  const state = registerClashState({ clashes: [lesson("a", "m1")], memberIds: ["m1"], isNew: true, timeChanged: true });
  assert.equal(state.sameMember.id, "a");
  assert.equal(state.needsConfirm, false);
});

test("다른 회원 · 개인 일정과 겹치면 막지 않고 묻는다", () => {
  assert.deepEqual(registerClashState({ clashes: [lesson("a", "m2")], memberIds: ["m1"], isNew: true, timeChanged: true }), { sameMember: null, needsConfirm: true });
  assert.equal(registerClashState({ clashes: [{ id: "off", date: "2026-12-08", start: "10:00", end: "11:00", personal: true }], memberIds: [], isNew: true, timeChanged: true }).needsConfirm, true);
});

test("그 수업에서 취소한 회원은 막지 않는다 · 겹침이 없으면 아무것도 없다", () => {
  assert.equal(registerClashState({ clashes: [lesson("a", "m1", "cancel")], memberIds: ["m1"], isNew: true, timeChanged: true }).sameMember, null);
  assert.deepEqual(registerClashState({ clashes: [], memberIds: ["m1"], isNew: true, timeChanged: true }), { sameMember: null, needsConfirm: false });
});

test("이미 있는 일정은 시간을 바꿨을 때만 묻는다 (같은 회원은 언제나 막는다)", () => {
  assert.equal(registerClashState({ clashes: [lesson("a", "m2")], memberIds: ["m1"], isNew: false, timeChanged: false }).needsConfirm, false);
  assert.equal(registerClashState({ clashes: [lesson("a", "m2")], memberIds: ["m1"], isNew: false, timeChanged: true }).needsConfirm, true);
  assert.ok(registerClashState({ clashes: [lesson("a", "m1")], memberIds: ["m1"], isNew: false, timeChanged: false }).sameMember);
});

test("화면: 같은 회원이면 버튼이 꺼지고, 겹치면 첫 누름은 묻기만 한다", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /&& !clashState\.sameMember;/);
  assert.match(app, /if \(clashNeedsPress\) \{ setClashConfirmedKey\(clashKey\); return; \}/);
  assert.match(app, /data-register-submit onClick=\{pressSubmit\}/);
  assert.doesNotMatch(app, /겹쳐서 등록됩니다\." \}/, "노란 한 줄만 띄우고 저장하던 옛 길");
  assert.match(app, /s\.id !== draft\.id && !s\.deletedAt && !freesSlot\(s\)/);
});
