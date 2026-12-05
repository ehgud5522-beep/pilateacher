import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

/* 2026-12-05 대표: "맨 앞 로딩창 동그라미로 게이지 형태로 로그인되는 걸로, 고급스럽게 · 더보기에서도 로딩할 때 동그라미 돌아가게". */
test("시작 화면은 막대 대신 동그라미 게이지, 로딩 글자에는 도는 동그라미", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../../src/features/ui/loading-ring.css", import.meta.url), "utf8");
  const splash = app.slice(app.indexOf("function Splash()"), app.indexOf("function Splash()") + 3000);
  assert.match(splash, /<LoadingRing size=\{20\} color=/, "시작 화면도 더보기처럼 작게 도는 동그라미 (2026-12-06)");
  assert.doesNotMatch(splash, /<LoadingRing[^>]*gauge/);
  assert.doesNotMatch(splash, /loadbar/);
  assert.doesNotMatch(app, /<Loader2 /, "돌아가는 아이콘은 모두 동그라미로");
  assert.doesNotMatch(app, /[^/]>불러오는 중…<\/p>/, "불러오는 중 글자 앞에는 동그라미");
  assert.match(css, /@keyframes pt-ring-gauge/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.pt-ring-spin \{ animation-duration: 2\.8s; \}/, "움직임 줄이기에서도 느리게 돈다");
  const main = await readFile(new URL("../../src/main.jsx", import.meta.url), "utf8");
  assert.match(main, /import "\.\/features\/ui\/loading-ring\.css";/, "앱이 불러온다");
});
