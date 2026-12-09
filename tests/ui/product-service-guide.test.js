import test from "node:test";
import assert from "node:assert/strict";
import { productServiceRuleText } from "../../src/features/membership/product-service-rule.js";

test("회원권 상품 추가: 재등록 이벤트는 서비스 첫 1회 수업료 1만원이 나간다고 보인다", () => {
  assert.match(productServiceRuleText({ category: "pt_1_1_repurchase_event", totalSessions: 20, name: "1:1 재등록 이벤트 20회" }), /첫 1회만 수업료 1만원이 나갑니다/);
  assert.match(productServiceRuleText({ category: "pt_2_1_repurchase_event", totalSessions: 10 }), /첫 1회만 수업료 1만원/);
});

test("회원권 상품 추가: 일반 재등록 20회는 기준표대로 서비스 2회", () => {
  assert.match(productServiceRuleText({ category: "pt_1_1_repurchase", totalSessions: 20, name: "1:1 20회" }), /서비스 2회 수업료가 나갑니다 \(첫 1회 1만원 · 나머지 회당 2만원\)/);
  assert.equal(productServiceRuleText({ category: "" }), "");
});
