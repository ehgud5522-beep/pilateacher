/* 회원권을 상품 없이 바로 적어 발급하기 (2026-12-08 대표: "FC 가 매번 다르게 하는데
   굳이 등록하지 않고 횟수랑 바로 입력하는 칸으로").

   상품 목록 44개 중에서 고르던 것을, 수업 종류 · 등록 구분만 누르고 횟수 · 금액을 바로
   적는 것으로 바꾼다. 상품이 정하던 것 중 급여에 쓰이는 것은 세 가지였다.

     payCategory · sessionType -- 등록 구분이 이미 정한다 (같은 구분의 상품은 다 같다)
     상품 이름 -- 깍두기 · 이벤트 · 공동구매 · 전환 · 세션업이면 서비스 수업료가 첫 1회만
                  (deduction-pricing.mjs 의 SERVICE_TABLE_EXCLUDED_NAME)

   그래서 이름은 버리지 않고 "1:1 신규 20회 깍두기" 처럼 지어서 박는다. 그 단어가 이름에
   들어가야 급여 계산이 지금과 같다 -- 숫자만 받으면 깍두기 회원권이 일반 기준으로
   서비스 수업료를 더 받는다.

   기타처럼 회당 단가를 상품이 들고 있는 구분은 바로 적기를 쓰지 않는다 (상품마다 단가가
   달라서 아무 상품이나 기준으로 삼을 수 없다). */

export const DIRECT_ISSUE_KINDS = Object.freeze(["일반", "깍두기", "공동구매", "이벤트", "전환", "세션업"]);
export const DIRECT_ISSUE_DEFAULT_KIND = "일반";

const SPECIAL_NAME = /깍두기|세션\s*업|전환|이벤트|공동구매|체험/i;
const text = (value) => String(value ?? "").trim();

/**
 * 바로 적기의 기준 상품 -- payCategory · sessionType 을 빌려 올 상품 하나.
 * 이름에 특별한 단어가 없는 상품을 먼저 고른다. 없으면 첫 상품.
 * @param {Array<any>} items 같은 등록 구분의 상품들
 */
export function directIssueBase(items) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  return list.find((item) => !SPECIAL_NAME.test(text(item?.name))) || list[0] || null;
}

/**
 * 회원권 이름. "1:1 신규 20회" · "1:1 신규 20회 깍두기".
 * @param {{ categoryLabel?: string, sessions?: string | number, kind?: string }} input
 */
export function directIssueName({ categoryLabel = "", sessions = "", kind = DIRECT_ISSUE_DEFAULT_KIND } = {}) {
  const count = Number(sessions);
  const parts = [text(categoryLabel), Number.isInteger(count) && count > 0 ? `${count}회` : ""];
  const tag = text(kind);
  if (tag && tag !== DIRECT_ISSUE_DEFAULT_KIND && DIRECT_ISSUE_KINDS.includes(tag)) parts.push(tag);
  return parts.filter(Boolean).join(" ");
}

/* ── 만료일 빠른 선택 ──
   계약서에 적힌 날을 받는 칸이라 기본값은 없다. 누르면 그 날로 채울 뿐이다. */
export const EXPIRY_PRESETS = Object.freeze([
  { key: "3m", label: "3개월", months: 3 },
  { key: "6m", label: "6개월", months: 6 },
  { key: "1y", label: "1년", months: 12 },
]);

const pad = (value) => String(value).padStart(2, "0");

/** 오늘에서 n 달 뒤 하루 전 (3/10 시작 3개월 → 6/9). 달 끝을 넘지 않는다. */
export function expiryAfterMonths(from, months) {
  const start = from instanceof Date ? from : new Date(from);
  if (Number.isNaN(start.getTime()) || !Number.isInteger(months)) return "";
  const year = start.getFullYear();
  const month = start.getMonth() + months;
  const lastDay = new Date(year, month + 1, 0).getDate();
  const end = new Date(year, month, Math.min(start.getDate(), lastDay));
  end.setDate(end.getDate() - 1);
  return `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`;
}

/** 만료일까지 며칠 남았는가 (오늘 = 0). 날짜가 아니면 null. */
export function daysUntil(dateText, now) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(dateText));
  if (!match) return null;
  const today = now instanceof Date ? now : new Date(now);
  const end = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((end.getTime() - base.getTime()) / 86400000);
}
