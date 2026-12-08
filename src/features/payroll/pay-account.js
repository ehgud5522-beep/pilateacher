/**
 * 강사 급여 계좌 (2026-12-02 대표: "강사별로 급여집계에 어느 계좌에 이체해야 하는지 -- 은행명 · 계좌번호").
 *
 * 저장: organizations/{센터}/payAccounts/{강사 uid} -- 대표 · 총괄만 읽고 쓴다 (firestore.foundation.rules).
 * 계좌번호는 진단 · 로그에 남기지 않는다 (CLAUDE.md 7). 있는지 여부만.
 */
export const PAY_ACCOUNT_LIMITS = Object.freeze({ bankName: 30, accountNumber: 40, holder: 30, note: 100 });

/**
 * 특이사항 (2026-12-08 대표 "급여집계 현금으로 받는 강사들이 있는데 헷갈리지 않게 특이사항 표시로 하고 적을 수 있게").
 * 계좌와 같은 문서의 note 한 칸. 계좌 없이 특이사항만 적어도 된다 -- 현금으로 받는 강사는 계좌가 없다.
 * 급여 집계 강사 이름 옆 · 계좌 칸에 주황 표시로 보인다. 금액은 바뀌지 않는다.
 */
export const PAY_ACCOUNT_NOTE_PRESETS = Object.freeze(["현금 지급"]);

const text = (value) => String(value ?? "").trim();

/** 입력 정리: 계좌번호는 숫자와 - 만 남긴다 (붙여 넣을 때 섞이는 공백 · 점). */
export function normalizePayAccount({ bankName, accountNumber, holder, note }) {
  return {
    note: text(note).replace(/\s+/g, " ").slice(0, PAY_ACCOUNT_LIMITS.note),
    bankName: text(bankName).slice(0, PAY_ACCOUNT_LIMITS.bankName),
    accountNumber: text(accountNumber).replace(/[^0-9-]/g, "").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, PAY_ACCOUNT_LIMITS.accountNumber),
    holder: text(holder).slice(0, PAY_ACCOUNT_LIMITS.holder),
  };
}

/** 저장을 막는 이유 (코드와 함께). 계좌 세 칸을 다 비우면 "계좌 없음" 으로 본다 -- 막지 않는다 (특이사항만 적어도 된다). */
export function payAccountErrors(draft) {
  const value = normalizePayAccount(draft);
  if (!value.bankName && !value.accountNumber && !value.holder) return [];
  const errors = [];
  if (!value.bankName) errors.push({ code: "bank_required", text: "은행명을 적어 주세요" });
  const digits = value.accountNumber.replace(/-/g, "");
  if (digits.length < 6) errors.push({ code: "account_short", text: "계좌번호를 확인해 주세요 (숫자 6자리 이상)" });
  return errors;
}

/** 화면 한 줄: "국민 123-45-678 (홍길동)". 없으면 "". */
export function payAccountLine(account) {
  if (!account) return "";
  const { bankName, accountNumber, holder } = normalizePayAccount(account);
  if (!bankName && !accountNumber) return "";
  return `${bankName} ${accountNumber}${holder ? ` (${holder})` : ""}`.trim();
}

/** 특이사항 한 줄. 없으면 "". */
export function payAccountNote(account) {
  return account ? normalizePayAccount(account).note : "";
}

/** 강사 → 계좌. 계정을 바꾼 강사는 옛 uid 로 적은 계좌도 합친 줄에서 보인다 (새 uid 것이 이긴다). */
export function payAccountsByInstructor(accounts, canonicalInstructorId = (id) => id) {
  const map = new Map();
  for (const item of accounts || []) {
    const raw = text(item?.instructorId);
    if (!raw) continue;
    const key = text(canonicalInstructorId(raw));
    if (map.has(key) && raw !== key) continue;
    map.set(key, item);
  }
  return map;
}
