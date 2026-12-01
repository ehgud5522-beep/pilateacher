/* 2026-12-01: Codemagic "xcode: latest" 가 27.2 로 바뀐 뒤 만든 강사 1.1.66 이 iOS 27 폰에서 켜자마자 꺼졌다
   (_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption -- iOS 27 SDK 는 UIScene 생명주기를 요구한다).
   SceneDelegate 를 붙이고 실기기로 확인하기 전까지 iOS 빌드는 Xcode 버전을 고정한다. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const yaml = await readFile(new URL("../../codemagic.yaml", import.meta.url), "utf8");
const info = await readFile(new URL("../../ios/App/App/Info.plist", import.meta.url), "utf8");

test("iOS workflows pin Xcode instead of following latest while the app has no scene lifecycle", () => {
  assert.doesNotMatch(yaml, /^\s*xcode:\s*(latest|edge)\s*$/m);
  const pins = [...yaml.matchAll(/^\s*xcode:\s*(\S+)\s*$/gm)].map((match) => match[1]);
  assert.ok(pins.length >= 2, "teacher and member iOS workflows");
  if (!info.includes("UIApplicationSceneManifest")) {
    for (const pin of pins) assert.ok(Number(pin.split(".")[0]) <= 26, `xcode ${pin} needs UIScene adoption first`);
  }
});
