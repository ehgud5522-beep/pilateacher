/* 2026-11-30 대표: 강사들이 매출 인센 입력 칸이 불편해서 PC 로 한다. 375px 로 재어 보니 칸 글자가 13px --
   아이폰은 16px 보다 작은 칸을 누르면 화면을 확대한다. 칸 17px(TYPE.title, 16px 이상) · 44px, 누르는 버튼 44px 이상. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
const start = app.indexOf("function SalesEntryEditor(");
const editor = app.slice(start, app.indexOf("/** 결제 줄 한 개 (목록). */", start));

test("sales entry fields are at least 16px (TYPE.title) and 44px tall so iPhone does not zoom on focus", () => {
  assert.match(editor, /const input = \{ height: 44, .*fontSize: TYPE\.title,/);
  assert.doesNotMatch(editor, /className="min-h-9 /, "kind chips are 44px");
  assert.doesNotMatch(editor, /className="h-10 /, "no 40px buttons left in the form");
  assert.match(editor, /받은 금액 \(현금가\)/, "short label keeps date and amount on one line");
});
