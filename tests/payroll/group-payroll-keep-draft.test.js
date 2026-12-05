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

/* 2026-12-04 저녁 지은매니저 (웹): "또 적어 둔 게 없어졌어요 그룹 풀빈" -- 새로고침 · 새 버전 [새로고침] 에 사라졌다. 이 기기에도 남긴다. */
import { PENDING_MAX_AGE_MS, loadPending, storePending } from "../../src/features/schedule/group-payroll-pending.js";

const memoryStore = () => {
  const map = new Map();
  return { map, getItem: (key) => (map.has(key) ? map.get(key) : null), setItem: (key, value) => map.set(key, String(value)), removeItem: (key) => map.delete(key) };
};

test("새로고침해도 저장 전 숫자가 남는다 -- 저장해 비운 칸 · 다른 센터 · 14일 지난 것은 없다", () => {
  const store = memoryStore();
  const now = Date.UTC(2026, 11, 4, 11);
  const towol = pendingKey("2026-11", "towol");
  const daebang = pendingKey("2026-11", "daebang");
  const all = {
    [towol]: { draft: { juen: { fullCount: "12", emptyCount: "3" } }, added: ["juen"] },
    [daebang]: { draft: {}, added: ["x"] },
  };
  storePending("studio", all, { store, now });
  assert.deepEqual(loadPending("studio", { store, now: now + 60000 }), { [towol]: { draft: { juen: { fullCount: "12", emptyCount: "3" } }, added: ["juen"] } });
  assert.deepEqual(loadPending("other", { store, now }), {}, "센터마다 따로");
  assert.deepEqual(loadPending("studio", { store, now: now + PENDING_MAX_AGE_MS + 1 }), {}, "오래된 입력은 버린다");
  storePending("studio", { [towol]: { draft: {}, added: ["juen"] } }, { store, now });
  assert.equal(store.map.size, 0, "저장해서 비면 기기에서도 지운다");
  store.setItem("pilateacher.groupPayrollPending.studio", "{깨짐");
  assert.deepEqual(loadPending("studio", { store, now }), {});
  assert.doesNotThrow(() => storePending("studio", all, { store: { setItem: () => { throw new Error("quota"); }, removeItem: () => {} }, now }));
});

test("화면: 기기에서 읽어 시작 · 바뀔 때마다 남김 · 저장 안 한 입력 안내와 [입력 버리기]", async () => {
  const source = await readFile(new URL("../../src/features/schedule/GroupPayrollAdmin.jsx", import.meta.url), "utf8");
  assert.match(source, /useState\(\(\) => loadPending\(organizationId\)\)/);
  assert.match(source, /storePending\(organizationId, pending\)/);
  assert.match(source, /data-group-unsaved/);
  assert.match(source, /data-group-discard/);
});
