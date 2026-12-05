"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createPayslipNotifier } = require("../src/payslip-notify");

/* 2026-12-05 대표: "확정 누른 다음 강사에게 급여명세서 보내기, 강사가 모두 맞음 or 정정 요청(사유)". */

function fakeFirestore(members = []) {
  const writes = [];
  const collection = (name) => ({
    doc: (id) => ({
      collection: (sub) => ({ doc: (subId) => ({ set: async (data) => { writes.push({ path: `${name}/${id}/${sub}/${subId}`, data }); } }) }),
    }),
    where: () => ({ get: async () => ({ docs: members.map((row) => ({ data: () => row })) }) }),
  });
  return { firestore: { collection }, writes };
}
const isOwnerLevel = (row) => ["owner", "area_manager"].includes(row.role);
const members = [
  { userId: "boss", role: "owner", status: "active" }, { userId: "area", role: "area_manager", status: "active" },
  { userId: "fc", role: "manager", status: "active" }, { userId: "kim", role: "instructor", status: "active" },
];
const slip = (extra = {}) => ({ month: "2026-11", instructorId: "kim", instructorName: "김지나", status: "sent", revision: 1, ...extra });

test("보내면 그 강사 알림함 + 푸시 · 금액은 알림에 없다", async () => {
  const { firestore, writes } = fakeFirestore(members);
  const pushes = [];
  const notifier = createPayslipNotifier({ firestore, isOwnerLevel, push: async (target) => { pushes.push(target); return { push: "sent" }; } });
  const result = await notifier.handle({ organizationId: "org", payslipId: "2026-11_kim", before: null, after: slip() });
  assert.equal(result.kind, "sent");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, "users/kim/inbox/payslip_2026-11_kim_r1");
  assert.equal(writes[0].data.kind, "payslip_sent");
  assert.equal(writes[0].data.body, "11월분 급여명세서가 도착했어요 · 확인해 주세요");
  assert.equal(pushes[0].instructorUid, "kim");
  assert.equal(pushes[0].inboxId, "payslip_2026-11_kim_r1");
});

test("다시 보내면(회차 +1) 새 알림, 같은 회차가 다시 쓰이면 조용히", async () => {
  const { firestore, writes } = fakeFirestore(members);
  const notifier = createPayslipNotifier({ firestore, isOwnerLevel });
  await notifier.handle({ organizationId: "org", payslipId: "2026-11_kim", before: slip(), after: slip() });
  assert.equal(writes.length, 0);
  await notifier.handle({ organizationId: "org", payslipId: "2026-11_kim", before: slip({ status: "correction" }), after: slip({ revision: 2 }) });
  assert.equal(writes[0].path, "users/kim/inbox/payslip_2026-11_kim_r2");
});

test("정정 요청이면 대표 · 총괄 알림함 (FC · 본인 아님), 모두 맞아요는 조용히", async () => {
  const { firestore, writes } = fakeFirestore(members);
  const notifier = createPayslipNotifier({ firestore, isOwnerLevel });
  const agreed = await notifier.handle({ organizationId: "org", payslipId: "2026-11_kim", before: slip(), after: slip({ status: "agreed" }) });
  assert.equal(agreed.kind, "none");
  const result = await notifier.handle({
    organizationId: "org", payslipId: "2026-11_kim", before: slip(),
    after: slip({ status: "correction", correctionReason: "11/12 대타 1회가 빠졌어요", respondedAt: new Date(5000) }),
  });
  assert.equal(result.kind, "correction");
  assert.deepEqual(writes.map((item) => item.path.split("/")[1]).sort(), ["area", "boss"]);
  assert.equal(writes[0].data.title, "[급여 정정 요청]");
  assert.match(writes[0].data.body, /김지나 · 11월분 · 11\/12 대타 1회가 빠졌어요/);
});

test("알림을 못 써도 던지지 않는다 -- 실패 코드만", async () => {
  const failing = { set: async () => { const error = new Error("x"); error.code = "unavailable"; throw error; } };
  const firestore = { collection: () => ({ doc: () => ({ collection: () => ({ doc: () => failing }) }) }) };
  const logs = [];
  const notifier = createPayslipNotifier({ firestore, isOwnerLevel, log: (...args) => logs.push(args) });
  const result = await notifier.handle({ organizationId: "org", payslipId: "2026-11_kim", before: null, after: slip() });
  assert.deepEqual(result, { kind: "failed", errorCode: "unavailable" });
  assert.equal(logs[0][1], "payslip_notify_failed");
});
