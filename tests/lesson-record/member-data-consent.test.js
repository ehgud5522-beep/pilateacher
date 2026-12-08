/** 설계 결정 4 · 회원 단위 수업기록 서버 보관 · AI 처리 동의. 동의 없으면 서버로 보내지 않고, 문구가 바뀌면 다시 받는다. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  MEMBER_AI_CONSENT_VERSION, MEMBER_DATA_CONSENT_SECTIONS, memberDataConsentGranted, memberDataConsentState,
} from "../../src/features/consent/member-data-consent.js";
import { createRecordStore, migrationRecordsFor } from "../../src/features/lesson-record/record-store.js";

const granted = { status: "granted", version: MEMBER_AI_CONSENT_VERSION, grantedAt: "x", grantedBy: "t1" };

test("동의 상태: 동의함 · 철회함 · 문구가 바뀜 · 없음", () => {
  assert.equal(memberDataConsentState({ orgAiConsent: granted }).key, "granted");
  assert.equal(memberDataConsentState({ orgAiConsent: { status: "revoked", version: MEMBER_AI_CONSENT_VERSION } }).key, "revoked");
  assert.equal(memberDataConsentState({ orgAiConsent: { ...granted, version: "2000-01-01" } }).key, "outdated");
  assert.equal(memberDataConsentState({}).key, "missing");
  assert.equal(memberDataConsentGranted({ aiConsent: granted }), true);
});

test("문구는 법이 알리라는 것과 민감정보 · 국외 이전 · 거부 권리를 담는다", () => {
  const all = MEMBER_DATA_CONSENT_SECTIONS.map((section) => `${section.heading} ${section.body}`).join("\n");
  for (const word of ["저장", "왜", "누가", "OpenAI", "미국", "보관", "동의하지 않으셔도", "민감정보", "철회"]) assert.match(all, new RegExp(word), word);
});

const note = { id: "n1", sid: "L1", date: "2026-11-15", type: "개인레슨", body: "브릿지" };

test("동의 없는 회원의 기록은 서버로 보내지 않는다 -- 기기 저장은 이미 끝남", () => {
  const queued = [];
  const store = createRecordStore({
    isEnabled: () => true,
    enqueue: (record) => queued.push(record),
    context: () => ({ organizationId: "o1", uid: "t1", resolveClientId: () => "c1", consentFor: (memberId) => memberId === "yes" }),
  });
  assert.equal(store.afterDeviceSave({ note, memberId: "no" }).reason, "consent_missing");
  assert.equal(store.afterDeviceSave({ note, memberId: "yes" }).queued, true);
  assert.equal(queued.length, 1);
});

test("이관 · 비교도 동의한 회원만", () => {
  const members = [
    { id: "a", orgClientId: "c1", orgAiConsent: granted, notes: [note] },
    { id: "b", orgClientId: "c2", orgAiConsent: null, notes: [{ ...note, id: "n2" }] },
  ];
  const result = migrationRecordsFor({ members, consentOf: memberDataConsentGranted, organizationId: "o1", uid: "t1" });
  assert.deepEqual(result.records.map((record) => record.data.clientId), ["c1"]);
});

test("서버와 앱이 같은 동의 버전을 본다", () => {
  const shared = readFileSync(new URL("../../functions/shared/member-summary.mjs", import.meta.url), "utf8");
  assert.match(shared, new RegExp(`MEMBER_AI_CONSENT_VERSION = "${MEMBER_AI_CONSENT_VERSION}"`));
});

test("명부가 회원 문서의 동의 칸을 싣는다", () => {
  const bridge = readFileSync(new URL("../../src/features/roster/roster-bridge.js", import.meta.url), "utf8");
  assert.match(bridge, /orgAiConsent: client\.aiConsent/);
});

/* 2026-12-08 대표: "회원 동의받기 기능 아예 없애줘 -- 바로 동의받을 필요 없이 기록만으로 정리". AI 요약 · 상담 소재 ·
   음성 기록 AI 도 동의를 보지 않는다. 동의 카드 · 동의 독려 · 동의 확인 창이 모두 없다. 요약 카드는 스위치만 본다. */
test("회원 동의 화면이 없다 -- AI 요약은 스위치가 켜진 계정의 센터 회원이면 바로", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /const memberConsentOn = Boolean\(organizationRoster\) && \(lessonRecordServerOn \|\| scheduleSyncEnabledFor\(scheduleSyncConfig\?\.memberSummary, account\?\.id\)\);/);
  assert.match(app, /if \(!context\.consentOn \|\| !clientId\) return null;/);
  assert.doesNotMatch(app, /function MemberDataConsentCard/);
  assert.doesNotMatch(app, /memberDataConsentGranted\(/);
  assert.doesNotMatch(app, /window\.confirm\(AI_CONSENT_PROMPT\)/, "음성 기록 · 리포트 AI 도 동의 창을 띄우지 않는다");
});

/* 2026-11-30 대표: "회원동의는 필요없이 그냥 진행" -- 양산 신수진 강사의 폰 · PC 수업 기록이 갈렸다. 수업기록 서버 저장 ·
   이관 · 비교는 동의를 보지 않는다. 동의는 AI 요약 · 상담 소재(서버가 OpenAI 로 보내는 쪽)에만 남는다. */
test("수업기록 서버 저장 · 이관 · 비교는 회원 동의 없이 -- 동의 없어 건너뛴 기록은 이관 v2 가 한 번 더 올린다", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /consentFor: \(memberId\) => memberDataConsentGranted/);
  assert.doesNotMatch(app, /migrationRecordsFor\(\{[^}]*consentOf/);
  assert.match(app, /pilateacher_lesson_record_migration_v2_\$\{account\.id\}/);
  // 동의 없는 회원도 이관 후보가 된다 (consentOf 기본값).
  const members = [{ id: "b", orgClientId: "c2", orgAiConsent: null, notes: [note] }];
  assert.deepEqual(migrationRecordsFor({ members, organizationId: "o1", uid: "t1" }).records.map((record) => record.data.clientId), ["c2"]);
});

test("결정 2: 목표 · 주의사항 서버 사본 -- 동의 문구에 적고, 명부가 싣고, 기기 값이 없을 때만 쓴다", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  const bridge = readFileSync(new URL("../../src/features/roster/roster-bridge.js", import.meta.url), "utf8");
  assert.match(MEMBER_DATA_CONSENT_SECTIONS[0].body, /운동 목표 · 통증 · 주의사항/);
  assert.match(bridge, /orgCareNotes: client\.careNotes/);
  assert.match(app, /if \(key === "preparation"\) consultContext\.saveCareNotes\(member, change\);/);
  assert.match(app, /if \(!lessonRecordServerOn \|\| !clientId \|\| !organizationContext\.organizationId\) return false;/);
});

test("재등록 알림 줄의 상담 소재 -> 회원 상세를 열고 바로 만든다", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /onOpenMember\?\.\(activeMember\.id, \{ consult: true \}\)/);
  assert.match(app, /openConsultOnMount=\{consultIntentId === member\.id\}/);
});
