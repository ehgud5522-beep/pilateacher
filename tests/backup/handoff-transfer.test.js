import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { handoffPath, isHandoffCode } from "../../src/data/repositories/handoff-repository.js";

/* 2026-12-05 대표 "내 자료 넘기기 해 봤는데 안 됐음": 번호가 보낸 폰 안에만 있었다 (shim 이 공유 저장소를 거절). */
test("인계 번호는 서버 자리에 올리고, 받는 쪽은 서버에서 먼저 찾는다", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  const card = app.slice(app.indexOf("function HandoffCard("), app.indexOf("const backupTimeLabel = "));
  assert.match(card, /await fbPutHandoff\(normCode\(c\), text\)/);
  assert.match(card, /val = await fbGetHandoff\(normCode\(code\)\)/);
  assert.match(card, /if \(takenCode\) fbDeleteHandoff\(takenCode\)/, "적용하면 서버 사본을 지운다");
  assert.doesNotMatch(card, /window\.storage\.(set|get)\([^)]*, true\)/, "앱에 없는 공유 저장소는 더 쓰지 않는다");
});

test("인계 번호 모양: 헷갈리는 글자(0 · 1 · I · O) 없이 8자", () => {
  assert.equal(isHandoffCode("ABCD2345"), true);
  assert.equal(isHandoffCode("ABCD-2345"), false, "하이픈은 빼고 넘긴다");
  assert.equal(isHandoffCode("ABCD0123"), false);
  assert.equal(handoffPath("ABCD2345"), "handoffs/ABCD2345/pack.json");
});
