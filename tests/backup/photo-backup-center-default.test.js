/**
 * 센터 소속 강사는 사진 클라우드 백업이 저절로 켜진다 (2026-12-05 대표: "자동 백업 기능 기본으로 켤 수 있게").
 * 기록 · 일정 백업은 원래 늘 자동이다. 개인 모드는 지금처럼 본인이 눌러 켠다.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CLOUD_PHOTO_CONSENT_VERSION, shouldAutoEnablePhotoBackup } from "../../src/features/backup/cloud-backup.js";

test("센터 소속 · 백업 자리 잡음(safe) · 아직 안 켜짐 → 켠다", () => {
  assert.equal(shouldAutoEnablePhotoBackup({ settings: {}, centerMember: true, backupState: "safe" }), true);
  assert.equal(shouldAutoEnablePhotoBackup({ settings: { cloudPhotoBackupEnabled: true, cloudPhotoConsentVersion: "old" }, centerMember: true, backupState: "safe" }), true, "옛 동의 판본이면 다시 켠다");
});

test("안 켜는 경우: 개인 모드 · 아직 여는 중 · 복원 확인 대기 · 이미 켜짐", () => {
  assert.equal(shouldAutoEnablePhotoBackup({ settings: {}, centerMember: false, backupState: "safe" }), false);
  assert.equal(shouldAutoEnablePhotoBackup({ settings: {}, centerMember: true, backupState: "idle" }), false);
  assert.equal(shouldAutoEnablePhotoBackup({ settings: {}, centerMember: true, backupState: "blocked" }), false);
  assert.equal(shouldAutoEnablePhotoBackup({ settings: { cloudPhotoBackupEnabled: true, cloudPhotoConsentVersion: CLOUD_PHOTO_CONSENT_VERSION }, centerMember: true, backupState: "safe" }), false);
});

test("앱 연결: 센터 기본은 묻지 않고 켜고, 개인 모드 버튼은 지금처럼 묻는다", () => {
  const app = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /shouldAutoEnablePhotoBackup\(\{ settings: db\?\.settings, centerMember: organizationRoster, backupState: cloudBackupStatus\.state \}\)/);
  assert.match(app, /enablePhotoBackup\(\{ centerDefault: true \}\)/);
  assert.match(app, /if \(!centerDefault\) \{\s*const accepted = window\.confirm/);
  assert.match(app, /onClick=\{\(\) => onEnablePhotos\(\)\}/, "버튼 클릭 이벤트가 centerDefault 로 새지 않게");
});
