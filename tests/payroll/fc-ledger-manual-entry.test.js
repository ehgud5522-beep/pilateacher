/* 2026-11-30 대표: "FC 가 매출 인센 입력하는 장부에서 앱에서 가지고 오면 안 되고, 강사가 입력한 걸 FC 도 똑같이
   입력하게끔. 지금은 '앱 기록에서 사무실 장부로 넣기' 방식이 아니라 강사가 입력하는 칸을 FC 도 똑같이".
   두 장부는 서로를 확인하려고 따로 친다 -- 앱이 결제일 · 금액을 채워 주면 그 확인이 사라진다. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";

const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");

test("the FC board no longer offers app records to drop into the office ledger", () => {
  assert.doesNotMatch(app, />앱 기록에서 사무실 장부로 넣기</);
  assert.doesNotMatch(app, /entryFromSuggestion\(item, \{ side: "office"/);
  // 강사와 같은 버튼 이름, 같은 빈칸에서 시작.
  // 지점 칸만 강사의 홈 지점으로 채운다 (2026-12-04 지점마다 인센) -- 나머지는 빈칸.
  assert.match(app, /blankEntry\(\{ side: "office", instructorId: row\.instructorId, month, locationId: row\.homeLocationId \}\)\)\}[^>]*>\+ 개인 매출 추가</);
  assert.match(app, /blankEntry\(\{ side: "office", instructorId: row\.instructorId, month, kind: "group", locationId: row\.homeLocationId \}\)\)\}[^>]*>\+ 그룹 회원 매출 추가</);
  // 강사 쪽 안내(앱이 찾은 내 담당 결제)는 그대로.
  assert.match(app, /앱이 찾은 이번 달 내 담당 결제/);
});

test("the FC screen renders the add buttons and no 넣기 rows", async () => {
  const vite = await createServer({ root: fileURLToPath(new URL("../../", import.meta.url)), configFile: false, plugins: [react()], server: { middlewareMode: true }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] }, ssr: { noExternal: ["@capgo/camera-preview"] }, logLevel: "silent" });
  try {
    const { createAppScreenSmokeCases } = await vite.ssrLoadModule("/src/App.jsx");
    const element = createAppScreenSmokeCases().find((item) => item.name === "매출 인센 · FC · PC")?.element;
    assert.ok(element, "smoke case exists");
    const html = renderToStaticMarkup(element);
    assert.ok(html.includes("+ 개인 매출 추가") && html.includes("+ 그룹 회원 매출 추가"));
    assert.ok(!html.includes("앱 기록에서 사무실 장부로"));
  } finally { await vite.close(); }
});
