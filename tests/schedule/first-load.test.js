import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { rosterFirstLoading, scheduleFirstLoading } from "../../src/features/schedule/first-load.js";

/* 2026-12-06 대표: 업데이트 뒤 처음 불러올 때 "없다" 하지 말고 불러오는 중으로. */
test("명부: 아직 안 왔으면 불러오는 중, 왔거나 실패했거나 너무 오래면 아니다", () => {
  assert.equal(rosterFirstLoading({ organizationMode: true, loadedAt: null, error: "" }), true);
  assert.equal(rosterFirstLoading({ organizationMode: true, loadedAt: 123, error: "" }), false);
  assert.equal(rosterFirstLoading({ organizationMode: true, loadedAt: null, error: "unavailable" }), false, "실패는 실패로 말한다");
  assert.equal(rosterFirstLoading({ organizationMode: true, loadedAt: null, expired: true }), false, "영영 불러오는 중은 거짓");
  assert.equal(rosterFirstLoading({ organizationMode: false, loadedAt: null }), false, "개인 강사는 기기 저장이라 기다릴 것이 없다");
});

test("일정: 명부 먼저, 그다음 서버 일정을 받을 때까지", () => {
  assert.equal(scheduleFirstLoading({ organizationMode: true, rosterLoading: true }), true);
  assert.equal(scheduleFirstLoading({ organizationMode: true, sync: { state: "idle" } }), true);
  assert.equal(scheduleFirstLoading({ organizationMode: true, sync: { state: "listening" } }), true, "받는 중");
  assert.equal(scheduleFirstLoading({ organizationMode: true, sync: { state: "listening", received: 0 } }), false, "0건을 받았으면 진짜 없음");
  assert.equal(scheduleFirstLoading({ organizationMode: true, sync: { state: "listening", received: 5 } }), false);
  assert.equal(scheduleFirstLoading({ organizationMode: true, sync: { state: "error", errorCode: "x" } }), false, "실패는 상태 줄이 말한다");
  assert.equal(scheduleFirstLoading({ organizationMode: true, sync: { state: "off" } }), false);
  assert.equal(scheduleFirstLoading({ organizationMode: true, sync: null }), false, "동기화가 꺼진 계정");
  assert.equal(scheduleFirstLoading({ organizationMode: true, rosterLoading: true, expired: true }), false);
  assert.equal(scheduleFirstLoading({ organizationMode: false, rosterLoading: true }), false);
});

test("화면: 불러오는 중이면 빈 안내 대신 지렁이", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /firstLoading && \(db\.members\.length === 0 \|\| db\.schedule\.length === 0\) \? <div[^>]*data-first-loading="schedule"><LoadingWorm/);
  assert.match(app, /!realMembers\.length && rosterLoading && <div[^>]*data-first-loading="members"><LoadingWorm/);
  assert.match(app, /!realMembers\.length && !rosterLoading && /);
  assert.match(app, /firstLoading=\{scheduleLoading\}/);
  assert.match(app, /rosterLoading=\{rosterLoading\}/);
});
