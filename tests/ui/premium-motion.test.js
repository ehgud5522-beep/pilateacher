import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/* 2026-12-05 대표: "탭 옮길 때 · 새로 열 때 · 회원 탭 · 일정 탭 동작 모두 부드럽고 반응형 모션, 고급진 앱 느낌". */
/* 줄바꿈을 LF 로 맞춘다 -- 윈도 체크아웃(CRLF)에서는 아래 "알약이" 경계를 못 찾아 검사가 비어 통과했고, Codemagic(LF)에서만 걸렸다 (2026-12-05). */
const css = readFileSync(new URL("../../src/features/ui/premium-motion.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
const main = readFileSync(new URL("../../src/main.jsx", import.meta.url), "utf8");

test("움직임 규칙은 전부 '움직임 줄이기' 가 꺼진 기기에서만", () => {
  const block = css.indexOf("@media (prefers-reduced-motion: no-preference)");
  assert.ok(block > 0);
  const outside = css.slice(0, block) + css.slice(css.lastIndexOf("}\n\n/* 알약이"));
  assert.doesNotMatch(outside, /animation:/, "블록 밖에는 애니메이션이 없다");
  assert.doesNotMatch(css, /animation:[^;]* both;/, "fill both 를 쓰지 않는다 -- 끝난 뒤 transform 이 남아 시트 위치가 틀어지지 않게");
  assert.match(main, /import "\.\/features\/ui\/teacher-motion\.css";\r?\nimport "\.\/features\/ui\/premium-motion\.css";/, "강사 움직임 뒤에 얹는다");
});

test("탭은 옮긴 방향에서, 알약이 따라가고, 회원 · 일정은 각자 움직인다", () => {
  assert.match(app, /data-tab-dir=\{tabDirRef\.current\.dir\} className="app-motion-content/);
  assert.match(css, /\[data-tab-dir="right"\][^}]*pm-tab-in-right/);
  assert.match(css, /\[data-tab-dir="left"\][^}]*pm-tab-in-left/);
  assert.match(app, /className="pt-tab-glider" data-tab-glider/);
  assert.match(app, /className="pt-member-card-grid pt-stagger"/);
  assert.match(css, /\.pt-stagger > :nth-child\(n\+13\) \{ animation: none; \}/, "긴 목록은 기다리게 하지 않는다");
  assert.match(app, /className="pt-member-detail-pane pt-detail-in h-full min-h-0"/);
  assert.match(app, /data-week-dir=\{weekDirRef\.current\} data-week-swipe className="pt-week-in h-full min-h-0"/);
});
