import assert from "node:assert/strict";
import test from "node:test";
import { TEXT_SCALES, applyTextScale, normalizeTextScale, textScaleVars } from "../../src/features/ui/text-scale.js";

test("글자 크기: 보통은 index.css 값 그대로, 크게 · 아주 크게는 여섯 단계가 같이 커진다", () => {
  assert.deepEqual(TEXT_SCALES.map((item) => item.key), ["normal", "large", "xlarge"]);
  assert.equal(textScaleVars("normal")["--t-body"], "15px");
  assert.equal(textScaleVars("large")["--t-body"], "17px");
  assert.equal(textScaleVars("xlarge")["--t-caption"], "17px");
  assert.equal(normalizeTextScale("tiny"), "normal", "모르는 값은 보통");
  for (const item of TEXT_SCALES) assert.ok(parseInt(textScaleVars(item.key)["--t-caption"], 10) >= 13, "바닥 13px 아래로는 없다");
});

test("글자 크기 적용: 크게는 변수를 넣고, 보통은 지워 index.css 로 돌아간다", () => {
  const props = new Map();
  const root = { style: { setProperty: (name, value) => props.set(name, value), removeProperty: (name) => props.delete(name) } };
  applyTextScale("large", root);
  assert.equal(props.get("--t-title"), "19px");
  applyTextScale("normal", root);
  assert.equal(props.size, 0);
});
