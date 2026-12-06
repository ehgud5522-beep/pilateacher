import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

/* 2026-12-05 대표: "맨 앞 로딩창 동그라미로 게이지 형태로 로그인되는 걸로, 고급스럽게 · 더보기에서도 로딩할 때 동그라미 돌아가게". */
test("시작 화면은 막대 대신 동그라미 게이지, 로딩 글자에는 도는 동그라미", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../../src/features/ui/loading-ring.css", import.meta.url), "utf8");
  const splash = app.slice(app.indexOf("function Splash()"), app.indexOf("function Splash()") + 3000);
  assert.match(splash, /<LoadingWorm width=\{88\} label="로그인하는 중" \/>/, "시작 화면은 지렁이 로딩 (2026-12-06)");
  assert.doesNotMatch(splash, /<LoadingRing[^>]*gauge/);
  assert.doesNotMatch(splash, /loadbar/);
  assert.doesNotMatch(app, /<Loader2 /, "돌아가는 아이콘은 모두 동그라미로");
  const lines = app.split(/\r?\n/);
  const bare = lines.filter((line, i) => /<p(?: [^>]*)?>[^<>{}]*(?:읽는|불러오는) 중…<\/p>/.test(line) && !/LoadingWorm/.test(line) && !/LoadingWorm/.test(lines[i - 1] || ""));
  assert.deepEqual(bare, [], "불러오는 · 읽는 중 글자 앞에는 지렁이");
  assert.match(css, /@keyframes pt-ring-gauge/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.pt-ring-spin \{ animation-duration: 2\.8s; \}/, "움직임 줄이기에서도 느리게 돈다");
  const main = await readFile(new URL("../../src/main.jsx", import.meta.url), "utf8");
  assert.match(main, /import "\.\/features\/ui\/loading-ring\.css";/, "앱이 불러온다");
});

test("지렁이 로딩: 핫핑크 토막이 옆으로 기어간다 (2026-12-06)", async () => {
  const css = await readFile(new URL("../../src/features/ui/loading-ring.css", import.meta.url), "utf8");
  const worm = await readFile(new URL("../../src/features/ui/LoadingWorm.jsx", import.meta.url), "utf8");
  assert.match(css, /@keyframes pt-worm-crawl/);
  assert.match(css, /#FF1F8E/);
  assert.match(worm, /data-loading-worm/);
  for (const file of ["../../src/features/schedule/GroupPayrollAdmin.jsx", "../../src/features/payroll/ExecutivePayAdmin.jsx", "../../src/features/members/DeductionCalendar.jsx"]) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /<p(?: [^>]*)?>[^<>{}]*(?:읽는|불러오는) 중…<\/p>/, file);
  }
});
