/* 2026-12-04 대표: 그룹 급여에서 "다른 지점 갔다가 다시 대방으로 가면 적은 칸이 사라진다".
   저장 전 입력이 지점마다 새로 그려지는 편집기 안에 있었다 -- 이제 부모가 달 · 지점마다 들고 있다. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { nextPending, pendingKey } from "../../src/features/schedule/group-payroll-pending.js";

test("대방에 적고 반송에 갔다 와도 대방 칸이 남는다", () => {
  const daebang = pendingKey("2026-11", "daebang");
  const bansong = pendingKey("2026-11", "bansong");
  let all = {};
  all = nextPending(all, daebang, "draft", (current) => ({ ...current, park: { fullCount: "12", emptyCount: "3" } }));
  all = nextPending(all, bansong, "draft", (current) => ({ ...current, kim: { fullCount: "4", emptyCount: "" } }));
  all = nextPending(all, daebang, "added", (current) => [...current, "other"]);
  assert.deepEqual(all[daebang].draft, { park: { fullCount: "12", emptyCount: "3" } });
  assert.deepEqual(all[daebang].added, ["other"]);
  assert.deepEqual(all[bansong].draft, { kim: { fullCount: "4", emptyCount: "" } });
  /* 저장하면 그 지점 칸만 비운다. */
  all = nextPending(all, daebang, "draft", {});
  assert.deepEqual(all[daebang].draft, {});
  assert.deepEqual(all[bansong].draft, { kim: { fullCount: "4", emptyCount: "" } });
  assert.notEqual(pendingKey("2026-10", "daebang"), daebang, "달이 다르면 다른 칸");
});

test("편집기는 입력을 부모에게서 받고, 저장 안 한 지점 탭에 표시", async () => {
  const source = await readFile(new URL("../../src/features/schedule/GroupPayrollAdmin.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /const \[draft, setDraft\] = useState/);
  assert.doesNotMatch(source, /const \[added, setAdded\] = useState/);
  assert.match(source, /draft=\{pendingOf\(pendingKey\(month, selected\.id\)\)\.draft\}/);
  assert.match(source, /data-branch-unsaved/);
});
