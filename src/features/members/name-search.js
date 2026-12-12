/**
 * 회원 이름 초성 검색 (2026-12-08 강사 요청 → 대표 "회원 이름 찾을 때 초성으로 치면 바로 찾을 수 있게").
 *
 * "ㄱㅁㅈ" → 김민정, "김ㅁ" → 김민정 · 김미영. 글자 하나하나를 보는데, 검색어 글자가 초성(ㄱ~ㅎ)이면 이름 글자의 첫소리와
 * 맞으면 되고, 완성 글자면 그 글자와 같아야 한다. 이름의 어느 자리에서 시작해도 된다(부분 일치 -- "ㅁㅈ" 도 김민정).
 * 검색어 · 이름의 띄어쓰기는 무시한다. 영문은 대소문자를 가리지 않는다.
 * 연락처 · 목표 같은 다른 칸 검색은 부르는 쪽이 따로 한다 -- 여기는 이름만.
 */
const CHOSEONG = ["ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
const CHOSEONG_SET = new Set(CHOSEONG);
const squash = (value) => String(value ?? "").replace(/\s+/g, "").toLowerCase();

/** 한 글자의 첫소리. 완성형 한글이 아니면 그 글자 그대로. */
export function choseongOf(char) {
  const code = String(char).charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return CHOSEONG[Math.floor((code - 0xac00) / 588)];
  return char;
}

const charMatches = (queryChar, nameChar) => queryChar === nameChar || (CHOSEONG_SET.has(queryChar) && choseongOf(nameChar) === queryChar);

/** 이름이 검색어에 맞나. 빈 검색어는 모두 맞다. */
export function nameMatchesSearch(name, query) {
  const q = [...squash(query)];
  if (!q.length) return true;
  const n = [...squash(name)];
  for (let start = 0; start + q.length <= n.length; start += 1) {
    let ok = true;
    for (let i = 0; i < q.length; i += 1) {
      if (!charMatches(q[i], n[start + i])) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}
