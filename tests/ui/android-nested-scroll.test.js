/* 2026-11-30 갤럭시: "이번 달 급여 → 자세히 보기 → 급여 계산 내역 밑으로 스크롤이 안 내려감. 아이폰은 됨.
   화면 가장자리를 밀면 됨, 가운데는 안 됨".

   원인: 운영 화면이 내 급여를 fill 없는 AppOverlay(바깥 겹이 overflow-y-auto)에 담았다. 안쪽 .pt-scroll 은
   높이가 내용만큼 늘어나 스스로는 못 움직이는데 overscroll-behavior: contain 이라 움직임을 바깥으로 넘기지도
   않는다. 안드로이드 크롬(웹뷰)은 거기서 멈추고, 아이폰은 넘겨서 됐다. 미리보기 화면만 fill 이었다.
   화면 견본 309개를 폰 크기로 그려 같은 함정(넘기지 않는 스크롤 상자가 다른 스크롤 상자 안에 있음)을 쟀고,
   이 화면 하나뿐이었다. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../../src/App.jsx', import.meta.url), 'utf8');

test('내 급여 is opened in a fill overlay everywhere -- the live screen, not only the preview', () => {
  const opens = app.match(/<AppOverlay layer="PAGE" name="이달 예상 급여"[^>]*>/g) || [];
  assert.ok(opens.length >= 2, 'live + preview');
  for (const tag of opens) assert.match(tag, /\sfill>/, tag);
});

test('a non-fill overlay lets inner .pt-scroll hand the swipe to it (overscroll-behavior: auto)', () => {
  assert.match(app, /fill \? "absolute inset-0 overflow-hidden" : "app-overlay-flow absolute inset-0 overflow-y-auto"/);
  assert.match(app, /\.app-overlay-flow \.pt-scroll \{ overscroll-behavior: auto; \}/);
  // 전역 .pt-scroll 은 그대로 contain -- 스스로 스크롤하는 곳에서는 뒤 화면이 끌려오지 않게.
  assert.match(app, /\.pt-scroll \{ -webkit-overflow-scrolling: touch; overscroll-behavior: contain;/);
});
