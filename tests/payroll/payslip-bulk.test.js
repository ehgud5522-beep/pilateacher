/** 급여명세서 한 번에 보내기 · 저장 뒤 화면이 튀지 않기 (2026-12-08 대표). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BULK_REASON, payslipBulkCandidates } from "../../src/features/payroll/payslip-bulk.js";

const sent = (net, extra = {}) => ({ status: "sent", slip: { net }, ...extra });

test("보낼 필요가 있는 확정 강사만 -- 안 보냄 · 바뀜 · 정정 요청", () => {
  const result = payslipBulkCandidates([
    { instructorId: "a", name: "가", confirmed: true, net: 1000, doc: null, sendable: true },
    { instructorId: "b", name: "나", confirmed: true, net: 2000, doc: sent(1500), sendable: true },
    { instructorId: "c", name: "다", confirmed: true, net: 3000, doc: sent(3000, { status: "correction", correctionReason: "x" }), sendable: true },
    { instructorId: "d", name: "라", confirmed: true, net: 4000, doc: sent(4000), sendable: true },
    { instructorId: "e", name: "마", confirmed: true, net: 5000, doc: sent(5000, { status: "agreed" }), sendable: true },
    { instructorId: "f", name: "바", confirmed: false, net: 6000, doc: null, sendable: true },
    { instructorId: "g", name: "사", confirmed: true, net: null, doc: null, sendable: false },
  ]);
  assert.deepEqual(result.items.map((item) => [item.instructorId, item.reason]), [["a", BULK_REASON.NEW], ["b", BULK_REASON.CHANGED], ["c", BULK_REASON.CORRECTION]]);
  assert.equal(result.alreadySent, 2, "이미 보냈고 그대로인 사람은 빼고 센다 -- 다시 보내면 강사 답이 지워진다");
  assert.equal(result.notConfirmed, 1);
});

test("화면: 한 번에 보내기 칸 · 저장 뒤 다시 읽기는 조용히 (불러오는 중으로 갈아 끼우지 않는다)", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /<PayslipBulkSend key=\{month\} candidates=\{bulkSlip\} branches=\{slipBranches\} busy=\{payBusy\} onSend=\{sendSlipsBulk\} \/>/);
  assert.match(app, /data-payslip-bulk-branch=/, "지점별로 보낸다 (2026-12-09)");
  assert.match(app, /data-payslip-bulk-all/);
  assert.match(app, /if \(!quiet\) setLoading\(true\);/);
  assert.match(app, /const refresh = useCallback\(\(\) => reload\(\{ quiet: true \}\), \[reload\]\);/);
  const payroll = app.slice(app.indexOf("const refresh = useCallback"), app.indexOf("const statementSlotFor"));
  assert.doesNotMatch(payroll, /\.then\(reload\)|await reload\(\)/, "저장 뒤에는 refresh 만");
});

