/**
 * 회원을 열 때 독려 알림창 (2026-12-05 대표: "회원 동의 안 누른 강사 및 수업기록 안 하는 회원, 비포애프터 안 보내는 강사들한테
 * 그 회원 누를 때 독려하는 알림창"). 판정 → 줄 → 코드, 하루 한 번.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  MEMBER_NUDGE_CODE, markMemberNudgeSeen, memberNudgeSeenToday, memberOpenNudges, recentRecordGap,
} from "../../src/features/records/record-nudges.js";

const NOW = new Date(2026, 11, 5, 20, 0).getTime();
const lesson = (id, date, status = "done") => ({ id, date, start: "10:00", end: "10:50", attendees: [{ memberId: "m1", status }] });
const note = (sid) => ({ sid, body: "골반 안정 좋아짐", type: "수업" });
const schedule = [lesson("l1", "2026-10-20"), lesson("l2", "2026-11-25"), lesson("l3", "2026-12-01"), lesson("l4", "2026-12-04"), lesson("f", "2026-12-20")];

test("최근 출석부터 기록 없이 이어진 수업 수 -- 기록이 나오면 멈춘다", () => {
  assert.equal(recentRecordGap({ member: { id: "m1", notes: [note("l2")] }, schedule, now: NOW }), 2);
  assert.equal(recentRecordGap({ member: { id: "m1", notes: [note("l4")] }, schedule, now: NOW }), 0);
});

test("동의 · 수업기록 · 비포애프터 -- 셋 다 빠지면 세 줄, 다 했으면 없음", () => {
  const share = { linked: true, lastSentAt: null };
  const all = memberOpenNudges({ member: { id: "m1", notes: [] }, schedule, consentOn: true, consentGranted: false, share, now: NOW });
  assert.deepEqual(all.map((line) => line.code), [MEMBER_NUDGE_CODE.CONSENT, MEMBER_NUDGE_CODE.RECORD, MEMBER_NUDGE_CODE.BEFORE_AFTER_NEVER]);
  assert.match(all[1].title, /최근 4번 수업에 일지가 없어요/);
  const none = memberOpenNudges({ member: { id: "m1", notes: [note("l4")] }, schedule, consentOn: true, consentGranted: true, share: { linked: true, lastSentAt: NOW - 86400000 }, now: NOW });
  assert.deepEqual(none, []);
  /* 동의 기능이 꺼진 센터 · 예시 회원에게는 뜨지 않는다 */
  assert.deepEqual(memberOpenNudges({ member: { id: "m1", notes: [note("l4")] }, schedule, consentOn: false, consentGranted: false, now: NOW }), []);
  assert.deepEqual(memberOpenNudges({ member: { id: "m1", isSample: true, notes: [] }, schedule, consentOn: true, consentGranted: false, now: NOW }), []);
});

test("같은 회원은 하루 한 번 -- 다음 날 다시", () => {
  const memory = new Map();
  const store = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
  assert.equal(memberNudgeSeenToday("m1", { now: NOW, store }), false);
  markMemberNudgeSeen("m1", { now: NOW, store });
  assert.equal(memberNudgeSeenToday("m1", { now: NOW, store }), true);
  assert.equal(memberNudgeSeenToday("m2", { now: NOW, store }), false);
  assert.equal(memberNudgeSeenToday("m1", { now: NOW + 86400000, store }), false);
});

test("화면: 회원 상세가 열릴 때 알림창, 동의가 빠졌으면 [동의 받으러 가기]", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /function MemberNudgeDialog/);
  assert.match(app, /memberOpenNudges\(\{\s*member, schedule, consentOn/);
  assert.match(app, /data-member-nudge-consent/);
  assert.match(app, /markMemberNudgeSeen\(member\?\.id\)/);
});

test("알림창은 담당 강사에게만 -- 대표 · 총괄 · 남의 회원은 안 뜬다", async () => {
  const { isMemberNudgeAudience } = await import("../../src/features/records/record-nudges.js");
  const member = { id: "m1", orgInstructorIds: ["t1"] };
  assert.equal(isMemberNudgeAudience({ member, viewerId: "t1" }), true);
  assert.equal(isMemberNudgeAudience({ member, viewerId: "t2" }), false);
  assert.equal(isMemberNudgeAudience({ member, viewerId: "t1", ownerLevel: true }), false);
  assert.equal(isMemberNudgeAudience({ member: { id: "m2", instructorIds: ["t2"] }, viewerId: "t2" }), true);
  assert.equal(isMemberNudgeAudience({ member: { id: "m3" }, viewerId: "t1" }), false);
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /isMemberNudgeAudience\(\{ member, viewerId, ownerLevel: isOwnerLevelRole\(viewerRole\) \}\)/);
});
