/**
 * 보니따 회원 앱 — 웨이프리(WeighFree) 설치 홍보 (2026-12-12 대표 지시서 v1.3).
 *
 * 웨이프리는 보니따 안의 기능이 아니라 따로 있는 앱이다. 보니따는 홍보 카드 한 장과 MY 의 한 줄,
 * 그리고 **공식 스토어 링크**만 준다. 회원 정보를 넘기지 않고, 웨이프리 화면을 만들지 않는다.
 *
 * **판정은 여기 한 곳이다.** 대표 웹(설정 화면) · 회원 앱 · 규칙 테스트가 같은 값을 쓴다.
 *
 * ── 모양 ──
 * 센터마다 문서 하나: organizations/{센터}/memberNotices/weighfree. 공지 팝업(popup)과 같은 칸에 산다 --
 * 회원 앱이 이미 읽을 수 있는 자리이고, 규칙도 같은 사람(대표 · 총괄)에게만 쓰기를 연다.
 * 한 센터(보니따)의 모든 지점 회원이 같은 문서를 읽는다 -- 저장하면 전 지점에 적용된다.
 *
 * ── 기본은 꺼짐 ──
 * 문서가 없거나 · 못 읽거나 · 꺼져 있거나 · 그 폰의 공식 링크가 없거나 틀리면 **아무것도 그리지 않는다.**
 * 링크는 앱 코드에 적지 않는다 -- 출시 후 대표가 설정 화면에 넣는다. 그래서 앱을 다시 내지 않고 켜고 끈다.
 * Android 링크만 있으면 Android 회원에게만, iOS 링크만 있으면 iPhone 회원에게만 보인다.
 *
 * ── 공식 스토어 주소만 ──
 * Google Play: https://play.google.com/store/apps/details?id=패키지
 * App Store:   https://apps.apple.com/(나라/)app/(이름/)id숫자
 * 그 밖의 주소(단축 주소 · 테스트 트랙 · 다운로드 파일 · 소개 페이지)는 저장도 노출도 안 된다.
 *
 * ── 다시 보지 않기 ──
 * 그 폰에 적는다(회원 계정별). 대표가 껐다 켜도 지우지 않는다 -- 키에 설정 판(updatedAt)을 넣지 않는 이유다.
 * MY 의 한 줄은 다시 보지 않기와 상관없이 홍보가 켜져 있으면 늘 있다.
 */

export const WEIGHFREE_PROMO_DOC_ID = "weighfree";
export const WEIGHFREE_URL_MAX = 300;

export const WEIGHFREE_PROMO_FIELDS = Object.freeze([
  "organizationId", "enabled", "androidUrl", "iosUrl", "updatedAt", "updatedBy",
]);

/* 규칙(firestore.foundation.rules)이 같은 식을 쓴다 -- 바꾸면 둘 다 바꾼다. */
export const PLAY_STORE_URL = /^https:\/\/play\.google\.com\/store\/apps\/details\?id=[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+(&[A-Za-z0-9_=.-]+)*$/;
export const APP_STORE_URL = /^https:\/\/apps\.apple\.com\/([a-z]{2}\/)?app\/([A-Za-z0-9%._-]+\/)?id[0-9]{6,12}([?][A-Za-z0-9_=&.-]*)?$/;

const text = (value) => String(value ?? "").trim();

export const isPlayStoreUrl = (value) => text(value).length <= WEIGHFREE_URL_MAX && PLAY_STORE_URL.test(text(value));
export const isAppStoreUrl = (value) => text(value).length <= WEIGHFREE_URL_MAX && APP_STORE_URL.test(text(value));

/** 왜 저장할 수 없는가. 코드 하나. 저장해도 되면 "". 빈 링크는 "아직 없음" 이라 저장된다. */
export function weighFreePromoError(value) {
  const android = text(value?.androidUrl);
  const ios = text(value?.iosUrl);
  if (android && !isPlayStoreUrl(android)) return "weighfree_android_url";
  if (ios && !isAppStoreUrl(ios)) return "weighfree_ios_url";
  if (value?.enabled === true && !android && !ios) return "weighfree_no_url";
  return "";
}

export const WEIGHFREE_ERROR_TEXT = Object.freeze({
  weighfree_android_url: "Google Play 공식 설치 주소가 아니에요. https://play.google.com/store/apps/details?id=… 모양이어야 해요.",
  weighfree_ios_url: "App Store 공식 설치 주소가 아니에요. https://apps.apple.com/…/id숫자 모양이어야 해요.",
  weighfree_no_url: "공식 설치 링크가 하나도 없어서 켤 수 없어요. 출시 후 링크를 먼저 넣어 주세요.",
});

/**
 * 이 폰에 홍보를 보일지. 보이면 { show: true, url }, 아니면 { show: false, reason }.
 * platform 은 "android" | "ios" | 그 밖(웹 · 모름 -- 보이지 않는다).
 */
export function weighFreePromoFor(doc, platform) {
  if (!doc || typeof doc !== "object") return { show: false, url: "", reason: "no_doc" };
  if (doc.enabled !== true) return { show: false, url: "", reason: "off" };
  const os = text(platform);
  const url = os === "android" ? text(doc.androidUrl) : os === "ios" ? text(doc.iosUrl) : "";
  if (os !== "android" && os !== "ios") return { show: false, url: "", reason: "platform" };
  if (!url) return { show: false, url: "", reason: "no_url" };
  const ok = os === "android" ? isPlayStoreUrl(url) : isAppStoreUrl(url);
  return ok ? { show: true, url, reason: "" } : { show: false, url: "", reason: "bad_url" };
}

/** 다시 보지 않기 -- 폰에 회원 계정별로. 설정 판을 넣지 않는다 (대표가 껐다 켜도 유지). */
export const weighFreeHideKey = (userId) => `bonita.weighfree.hidden.${text(userId) || "anon"}`;

export function weighFreeHidden(storage, userId) {
  try { return storage?.getItem(weighFreeHideKey(userId)) === "1"; } catch (_error) { return false; }
}

export function hideWeighFreeForever(storage, userId) {
  try { storage?.setItem(weighFreeHideKey(userId), "1"); return true; } catch (_error) { return false; }
}

/** 화면 문구. 지시서 그대로 -- 버튼 아래 안내 세 줄은 2026-12-12 대표 "무료로 시작하기 밑에 글자 없애줘" 로 뺐다. */
export const WEIGHFREE_COPY = Object.freeze({
  eyebrow: "보니따가 추천하는 건강관리 앱",
  titleLines: ["운동은 보니따.", "식단은 웨이프리."],
  body: "음식 저울 없이, 사진 한 장으로 간편하게.",
  cta: "무료로 시작하기",
  close: "닫기",
  hideForever: "다시 보지 않기",
  myTitle: "식단관리 추천 앱",
  mySub: "WeighFree · 사진으로 간편한 식단 기록",
});
