/** 웨이프리 설치 홍보 (2026-12-12 지시서 v1.3). 기본 꺼짐 · 공식 스토어만 · 폰별 링크 · 다시 보지 않기 유지. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  WEIGHFREE_COPY, hideWeighFreeForever, isAppStoreUrl, isPlayStoreUrl, weighFreeHidden, weighFreePromoError, weighFreePromoFor,
} from "../../functions/shared/weighfree-promo.mjs";

const PLAY = "https://play.google.com/store/apps/details?id=com.weighfree.app";
const APPLE = "https://apps.apple.com/kr/app/weighfree/id1234567890";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("기본 꺼짐: 문서 없음 · 못 읽음(null) · 꺼짐 · 링크 없음 · 웹이면 보이지 않는다", () => {
  assert.equal(weighFreePromoFor(null, "android").show, false);
  assert.equal(weighFreePromoFor({ enabled: false, androidUrl: PLAY, iosUrl: APPLE }, "android").show, false);
  assert.equal(weighFreePromoFor({ enabled: true, androidUrl: "", iosUrl: "" }, "android").show, false);
  assert.equal(weighFreePromoFor({ enabled: true, androidUrl: PLAY, iosUrl: APPLE }, "").show, false, "웹 · 모름");
  assert.equal(weighFreePromoFor({ enabled: "true", androidUrl: PLAY }, "android").show, false, "문자열 true 는 켬이 아니다");
});

test("켜짐 + 그 폰의 공식 링크가 있을 때만 -- Android 만 출시면 Android 에게만", () => {
  const androidOnly = { enabled: true, androidUrl: PLAY, iosUrl: "" };
  assert.deepEqual(weighFreePromoFor(androidOnly, "android"), { show: true, url: PLAY, reason: "" });
  assert.equal(weighFreePromoFor(androidOnly, "ios").show, false);
  const iosOnly = { enabled: true, androidUrl: "", iosUrl: APPLE };
  assert.equal(weighFreePromoFor(iosOnly, "ios").url, APPLE);
  assert.equal(weighFreePromoFor(iosOnly, "android").show, false);
});

test("공식 스토어 주소만 -- 단축 · 테스트 트랙 · 테스트플라이트 · http · 파일은 거절, 잘못 저장돼 있어도 숨김", () => {
  assert.ok(isPlayStoreUrl(PLAY));
  assert.ok(isPlayStoreUrl(`${PLAY}&hl=ko`));
  assert.ok(isAppStoreUrl(APPLE));
  assert.ok(isAppStoreUrl("https://apps.apple.com/app/id1234567890"));
  for (const bad of ["https://bit.ly/wf", "http://play.google.com/store/apps/details?id=com.weighfree.app",
    "https://play.google.com/apps/testing/com.weighfree.app", "https://example.com/weighfree.apk", "https://testflight.apple.com/join/abc",
    "https://apps.apple.com.evil.com/app/id1234567890", "https://play.google.com/store/apps/details?id=com.weighfree.app#x"]) {
    assert.equal(isPlayStoreUrl(bad) || isAppStoreUrl(bad), false, bad);
  }
  assert.equal(weighFreePromoFor({ enabled: true, androidUrl: "https://bit.ly/wf" }, "android").show, false);
  assert.equal(weighFreePromoFor({ enabled: true, iosUrl: PLAY }, "ios").show, false, "칸이 바뀌어 들어가도 숨김");
});

test("저장 판정: 빈 링크로 꺼 두기는 된다, 링크 없이 켜기 · 틀린 주소는 코드로 막는다", () => {
  assert.equal(weighFreePromoError({ enabled: false, androidUrl: "", iosUrl: "" }), "");
  assert.equal(weighFreePromoError({ enabled: true, androidUrl: "", iosUrl: "" }), "weighfree_no_url");
  assert.equal(weighFreePromoError({ enabled: false, androidUrl: "https://bit.ly/x" }), "weighfree_android_url");
  assert.equal(weighFreePromoError({ enabled: true, iosUrl: "https://testflight.apple.com/join/abc" }), "weighfree_ios_url");
});

test("다시 보지 않기: 계정별로 폰에 남고, 설정 판과 무관하다 (대표가 껐다 켜도 유지)", () => {
  const box = new Map();
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)) };
  assert.equal(weighFreeHidden(storage, "u1"), false);
  assert.equal(hideWeighFreeForever(storage, "u1"), true);
  assert.equal(weighFreeHidden(storage, "u1"), true);
  assert.equal(weighFreeHidden(storage, "u2"), false, "다른 계정은 따로");
  assert.equal(weighFreeHidden({ getItem: () => { throw new Error("blocked"); } }, "u1"), false, "저장소가 막혀도 앱은 돈다");
});

test("문구는 지시서 그대로", () => {
  assert.equal(WEIGHFREE_COPY.eyebrow, "보니따가 추천하는 건강관리 앱");
  assert.deepEqual(WEIGHFREE_COPY.titleLines, ["운동은 보니따.", "식단은 웨이프리."]);
  assert.equal(WEIGHFREE_COPY.cta, "무료로 시작하기");
  assert.equal(WEIGHFREE_COPY.facts, undefined, "버튼 아래 안내 줄은 뺐다 (2026-12-12 대표)");
  assert.equal(WEIGHFREE_COPY.myTitle, "식단관리 추천 앱");
  assert.equal(WEIGHFREE_COPY.mySub, "WeighFree · 사진으로 간편한 식단 기록");
});

test("화면 자리: MY 한 줄은 의견 보내기 바로 위, 홈 카드는 마지막 회원관리 칸 아래", () => {
  const screens = read("../../member/src/screens.jsx");
  const my = screens.slice(screens.indexOf("export function MyPage("), screens.indexOf("export function PushSettings("));
  assert.ok(my.indexOf("{recommend}") > my.indexOf("<PushSettings"), "알림 설정 아래");
  assert.ok(my.indexOf("{recommend}") < my.indexOf('<Card className="say">'), "의견 보내기 위");
  assert.equal(my.slice(my.indexOf("{recommend}"), my.indexOf('<Card className="say">')).match(/<Card|<section|<a /g), null, "사이에 다른 칸 없음");
  const home = screens.slice(screens.indexOf("export function Home("), screens.indexOf("export function recordMonthAt("));
  assert.ok(home.indexOf("{promo}") > home.indexOf("최근 수업 기록"));
});

test("회원 앱 연결: 홍보 링크에 회원 정보를 붙이지 않고, 별도 화면 · 탭 · 팝업 · 푸시가 없다", () => {
  const app = read("../../member/src/App.jsx");
  const promo = read("../../member/src/weighfree-promo.jsx");
  assert.match(app, /weighFreePromoFor\(state\.offlineAt \? null : weighFreeDoc, platformOf\(\)\)/);
  assert.match(app, /weighFree\.show && !weighFreeClosed && !weighFreeNever/);
  assert.match(app, /const weighFreeMyRow = weighFree\.show \?/, "MY 는 다시 보지 않기와 무관");
  assert.doesNotMatch(promo, /href=\{`|href=\{url \+|\?uid|clientId|phone/, "링크는 공식 주소 그대로");
  assert.doesNotMatch(app, /tab === "weighfree"|WeighFreePopup|weighfree.*push/i);
});

test("대표 웹: 더보기 → 관리 → 웨이프리 홍보 관리, 대표 · 총괄(showMemberApp)만", () => {
  const app = read("../../src/App.jsx");
  assert.match(app, /\.\.\.\(showMemberApp \? \[\{ key: "weighfree-promo", title: "웨이프리 홍보 관리"/);
  assert.match(app, /view === "weighfree-promo" && showMemberApp && \(/);
  const rules = read("../../firestore.foundation.rules");
  assert.match(rules, /allow create, update: if noticeId == "weighfree"\n\s+&& hasRole\(organizationId, ownerLevel\(\)\)/);
});

test("대표 웹 견본: 더보기 → 관리 → 웨이프리 홍보 관리가 열린다", async (t) => {
  const { createServer } = await import("vite");
  const react = (await import("@vitejs/plugin-react")).default;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const vite = await createServer({ root: new URL("../../", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"), configFile: false, plugins: [react()], appType: "custom", optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true }, ssr: { noExternal: ["@capgo/camera-preview"] }, logLevel: "silent" });
  t.after(() => vite.close());
  const { createAppScreenSmokeCases } = await vite.ssrLoadModule("/src/App.jsx");
  const found = createAppScreenSmokeCases().find((item) => item.name === "더보기 탭 · PC · 웨이프리 홍보 관리");
  assert.ok(found);
  const html = renderToStaticMarkup(found.element);
  /* 서버 그림은 첫 순간(설정 읽는 중)이다. 메뉴 자리와 화면 제목만 본다 -- 꺼짐 · 저장 잠김은 판정 테스트가 본다. */
  assert.match(html, /웨이프리 홍보 관리/);
  assert.match(html, /설정을 불러오는 중/);
});

test("부드럽게: 떠오르며 나타나고, 닫으면 접히며 사라진 뒤에 숨긴다 (움직임 줄이기면 바로)", () => {
  const css = read("../../member/src/motion.css");
  const block = css.slice(css.indexOf("@media (prefers-reduced-motion: no-preference)"));
  assert.match(block, /\.wf-card, \.wf-row \{ animation: member-card-in 360ms var\(--m-glide\) backwards; \}/);
  assert.match(block, /\.wfwrap\[data-closing\] \{ grid-template-rows: 0fr; opacity: 0; margin-top: 0; \}/);
  const promo = read("../../member/src/weighfree-promo.jsx");
  assert.match(promo, /const \{ closing, close \} = useMotionClose\(\(\) => \{ if \(forever\.current\) onHideForever\?\.\(\); else onClose\?\.\(\); \}\);/);
  assert.match(promo, /inert=\{closing \? "" : undefined\}/, "접히는 동안 다시 눌리지 않는다");
  assert.match(promo, /decoding="async"/);
});
