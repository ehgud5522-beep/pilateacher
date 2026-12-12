import { PAY_CATEGORY } from "../../data/schema/constants.js";
import { defaultUnitPriceFor } from "../../data/schema/pay-rates.js";
import { DIOSA_A_SERVICE_UNIT_PRICE, SERVICE_EXTRA_UNIT_PRICE, paidServiceSessionsFor } from "../../data/schema/deduction-pricing.js";

/** 회원권 상품의 서비스 수업료 기준 한 줄. 발급 화면 안내(serviceGuide)와 같은 규칙. */
export function productServiceRuleText({ category, totalSessions = 0, name = "" }) {
  if (!category || category === PAY_CATEGORY.SERVICE) return "";
  const rule = paidServiceSessionsFor({ category, totalSessions, productName: name });
  const won = (value) => `${(value / 10000).toLocaleString()}만원`;
  const diosa = category === PAY_CATEGORY.DIOSA_A;
  const first = won(diosa ? DIOSA_A_SERVICE_UNIT_PRICE : defaultUnitPriceFor(PAY_CATEGORY.SERVICE) || 0);
  if (rule.excluded) return `서비스 수업료: 이 상품은 등록 횟수별 서비스 기준이 적용되지 않아요 -- 서비스는 첫 1회만 수업료 ${first}이 나갑니다.`;
  if (rule.table) return `서비스 수업료: ${totalSessions}회 등록 → 서비스 ${rule.paid}회 수업료가 나갑니다 (첫 1회 ${first} · 나머지 회당 ${won(diosa ? DIOSA_A_SERVICE_UNIT_PRICE : SERVICE_EXTRA_UNIT_PRICE)}).`;
  return `서비스 수업료: 서비스는 첫 1회만 수업료 ${first}이 나갑니다${totalSessions ? "" : " (20 · 30 · 40 · 50회면 기준표대로 더 나가요)"}.`;
}

