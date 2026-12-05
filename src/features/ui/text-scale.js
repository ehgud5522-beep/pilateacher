/* 글자 크기 (2026-12-05 대표 "글자 크기 · 폴드폰 · 모바일에서 잘 보이게").

   더보기 › 화면 설정에서 보통 · 크게 · 아주 크게 중 고른다. 이 기기에만 저장된다.
   글자 여섯 단계(type-scale.js)가 모두 CSS 변수라, 변수 여섯 개만 바꾸면 앱 전체 글자가 같이 커진다.
   "작게" 는 없다 -- 바닥 13px 아래는 읽는 것이 아니라 알아보는 것이다 (type-scale.js). */
import { TYPE_STEPS, TYPE_STEP_NAMES } from "./type-scale.js";

export const TEXT_SCALE_KEY = "pilateacher_text_scale_v1";
export const TEXT_SCALES = Object.freeze([
  Object.freeze({ key: "normal", label: "보통", factor: 1 }),
  Object.freeze({ key: "large", label: "크게", factor: 1.13 }),
  Object.freeze({ key: "xlarge", label: "아주 크게", factor: 1.27 }),
]);

export function normalizeTextScale(value) {
  return TEXT_SCALES.some((item) => item.key === value) ? value : "normal";
}

/** 단계마다 px. 보통이면 type-scale.js 값 그대로. */
export function textScaleVars(value) {
  const factor = TEXT_SCALES.find((item) => item.key === normalizeTextScale(value)).factor;
  return Object.fromEntries(TYPE_STEP_NAMES.map((name) => [`--t-${name}`, `${Math.round(TYPE_STEPS[name] * factor)}px`]));
}

/** 문서 루트에 적용한다. 보통이면 index.css 값으로 돌아가게 지운다. */
export function applyTextScale(value, root = typeof document !== "undefined" ? document.documentElement : null) {
  if (!root?.style) return;
  const key = normalizeTextScale(value);
  for (const [name, px] of Object.entries(textScaleVars(key))) {
    if (key === "normal") root.style.removeProperty(name);
    else root.style.setProperty(name, px);
  }
}
