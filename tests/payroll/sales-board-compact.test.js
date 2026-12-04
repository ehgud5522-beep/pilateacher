/* 2026-12-04 대표: "두 쪽이 같음 이 부분에 글이 너무 많아서 파악이 어려움 -- 필요한 정보만, 자세히 눌러야 보이게". */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pairBrief, splitPairsForBoard } from "../../src/features/sales/sales-board.js";
import { PAIR, SALES_KIND_LABELS, pairSalesEntries } from "../../functions/shared/sales-incentive.mjs";

const line = { paidOn: "2026-11-24", kind: "ot", amount: 454545, share: 1, ot: false, refundOfMonth: "", month: "2026-11", clientId: "c1", memberLabel: "" };

test("one line says only date, kind and amount", () => {
  const { pairs } = pairSalesEntries([{ id: "i1", side: "instructor", ...line }, { id: "o1", side: "office", ...line }], { nameOf: () => "김민정" });
  const brief = pairBrief(pairs[0], SALES_KIND_LABELS);
  assert.match(brief, /^11\/24 · .+ · 454,545원$/);
  assert.doesNotMatch(brief, /OT 10%/, "OT 문구는 자세히 안으로");
  assert.equal(pairBrief({ office: { ...line, share: 0.5 } }, SALES_KIND_LABELS).endsWith("반반"), true);
  assert.equal(pairBrief({}, SALES_KIND_LABELS), "");
});

test("agreed rows fold away, mismatches stay in front in their order", () => {
  const pairs = [{ code: PAIR.AGREED, n: 1 }, { code: PAIR.DIFFERS, n: 2 }, { code: PAIR.AGREED, n: 3 }, { code: "office_only", n: 4 }];
  const { attention, agreed } = splitPairsForBoard(pairs, PAIR.AGREED);
  assert.deepEqual(attention.map((pair) => pair.n), [2, 4]);
  assert.deepEqual(agreed.map((pair) => pair.n), [1, 3]);
  assert.deepEqual(splitPairsForBoard(null, PAIR.AGREED), { attention: [], agreed: [] });
});

test("the board folds agreed rows and puts the long lines behind 자세히", async () => {
  const source = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(source, /splitPairsForBoard\(list, PAIR\.AGREED\)/);
  assert.match(source, /data-sales-agreed-fold/);
  assert.match(source, /pairBrief\(pair, SALES_KIND_LABELS\)/);
  assert.match(source, /data-sales-row-more/);
  assert.match(source, /data-sales-intro/);
});
