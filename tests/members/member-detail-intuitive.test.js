import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

/* 2026-12-06 대표 "회원 탭 직관성 다 고쳐줘". */
const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");

test("빈 말(다음 확인 없음 · 특이사항 없음)은 칩이 아니라 옅은 글자", async () => {
  const briefing = await readFile(new URL("../../src/features/schedule/LessonBriefing.jsx", import.meta.url), "utf8");
  const pattern = new RegExp(briefing.match(/const EMPTY_PHRASE = \/(.+)\/;/)[1]);
  assert.equal(pattern.test("다음 확인 없음"), true);
  assert.equal(pattern.test("특이사항 없음"), true);
  assert.equal(pattern.test("골반 안정"), false);
  assert.match(briefing, /data-briefing-words="empty"/);
});

test("동의 줄은 없다 -- AI 요약은 맨 위 한 자리만 (2026-12-08)", () => {
  const card = app.slice(app.indexOf("function MemberAiSummaryCard("), app.indexOf("function MemberNudgeDialog("));
  assert.match(card, /if \(slot !== "top"\) return null;/);
  assert.doesNotMatch(app, /slot="bottom"/);
  assert.doesNotMatch(app, /data-consent-compact/);
});

test("머리줄은 상태 · 지점 · 담당 (센터 회원은 지점)", () => {
  assert.match(app, /export function memberDetailSubline\(/);
  assert.match(app, /data-member-detail-sub/);
  assert.match(app, /locations=\{rosterLocations\}/);
});

test("재등록 레이더는 영어 상태 코드를 글자로 보여 주지 않는다", () => {
  const radar = app.slice(app.indexOf("const recordText = (row)"), app.indexOf("const recordText = (row)") + 9000);
  assert.doesNotMatch(radar, /`코드 \$\{renewal\.code\}`/);
  assert.doesNotMatch(app, /recordCode\(/);
});
