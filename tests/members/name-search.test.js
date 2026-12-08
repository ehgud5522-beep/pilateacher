/** 회원 이름 초성 검색 (2026-12-08 강사 요청). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { choseongOf, nameMatchesSearch } from "../../src/features/members/name-search.js";
import { clientMatchesSearch } from "../../src/data/repositories/client-repository.js";

test("초성만 · 섞어서 · 중간부터 · 띄어쓰기 무시", () => {
  assert.equal(choseongOf("김"), "ㄱ");
  assert.equal(choseongOf("쌍"), "ㅆ");
  assert.equal(nameMatchesSearch("김민정", "ㄱㅁㅈ"), true);
  assert.equal(nameMatchesSearch("김민정", "김ㅁ"), true);
  assert.equal(nameMatchesSearch("김민정", "ㅁㅈ"), true);
  assert.equal(nameMatchesSearch("김민정", "민"), true);
  assert.equal(nameMatchesSearch("김 민정", "ㄱ ㅁ"), true);
  assert.equal(nameMatchesSearch("Anna Kim", "annak"), true);
  assert.equal(nameMatchesSearch("김민정", ""), true);
});

test("맞지 않는 것", () => {
  assert.equal(nameMatchesSearch("김민정", "ㄱㅈ"), false, "이어진 글자만");
  assert.equal(nameMatchesSearch("김민정", "ㅂ"), false);
  assert.equal(nameMatchesSearch("김민정", "김민정이"), false);
  assert.equal(nameMatchesSearch("", "ㄱ"), false);
});

test("센터 회원 검색도 초성 · 연락처는 그대로", () => {
  assert.equal(clientMatchesSearch({ name: "박서연", phone: "01012345678" }, "ㅂㅅㅇ"), true);
  assert.equal(clientMatchesSearch({ name: "박서연", phone: "01012345678" }, "010-1234"), true);
  assert.equal(clientMatchesSearch({ name: "박서연", phone: "01012345678" }, "ㅋ"), false);
});

test("회원을 찾는 곳은 모두 같은 함수", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.equal((app.match(/nameMatchesSearch\(/g) || []).length, 6);
  assert.doesNotMatch(app, /\(m\.name \|\| ""\)\.includes\(q/);
});
