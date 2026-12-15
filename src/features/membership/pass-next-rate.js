/**
 * 회원권 한 장의 "다음 수업 수업료" (2026-12-14 대표: "문구 말고 이 수강권에 실제 차감되는 수업료를 자동으로 적어 놓으면 --
 * 문구가 있어도 강사들이 확인 안 하면 의미 없다").
 *
 * 반송 점장 제보: 재등록(이벤트) 회원권의 기준 단가가 3.0 으로 보여 "3.1 이 아니다" 로 읽었다. 실제 차감은 점장 단가 31,000
 * 이었다 -- 직급 단가는 발급이 아니라 차감 때 붙고, 그 회원과 21회차부터다. 그래서 기준 단가가 아니라 **차감이 쓰는 판정 그대로**
 * 계산한 값을 보여준다 (previewMemberRate → resolveDeductionUnitPrice, 일정 카드의 예상 단가와 같은 함수).
 *
 * 누구의 수업료인가: 회원권의 담당 강사. 계정을 바꾼 강사(swapped)는 지금 계정으로 -- 차감은 수업하는 계정의 id 로 누적을 읽는다.
 * 2:1 은 두 사람 누적 중 적은 쪽 (pass-repository deductPass 와 같다).
 *
 * 모르면 null: 누적을 못 읽었거나, 담당 강사를 못 찾았거나, 쓸 수 없는 회원권. 지어낸 숫자는 보이지 않는다 --
 * 누적이 없으면 신규 단가로 보이는데 그것이 바로 이번 오해의 모양이다.
 */

import { NEW_TO_INSTRUCTOR_THRESHOLD, PRICING_RULE } from "../../data/schema/deduction-pricing.js";
import { isDeputyDirectorAt } from "../../data/schema/deputy-director.js";
import { isDeductablePass } from "../../data/repositories/pass-repository.js";
import { passClientIds, pricingPriorSessions } from "../../../functions/shared/pass-clients.mjs";
import { instructorClientSessionsOf, previewMemberRate } from "../schedule/lesson-rate-preview.js";

const text = (value) => String(value ?? "").trim();

/** 회원권의 담당 강사 소속 문서. 바꾼 계정이면 지금 쓰는 계정. */
export function passInstructorOf(pass, instructors = []) {
  const id = text(pass?.instructorId);
  if (!id) return null;
  const list = Array.isArray(instructors) ? instructors : [];
  const active = (item) => text(item?.status || "active") === "active";
  return list.find((item) => text(item?.userId) === id && active(item))
    || list.find((item) => active(item) && Array.isArray(item?.previousUids) && item.previousUids.map(text).includes(id))
    || null;
}

/**
 * @param {{ pass?: any, instructors?: Array<any>, totals?: Array<any> | null, now?: Date }} input
 * @returns {null | { unitPrice: number, rule: string, priorSessions: number, later?: { unitPrice: number, rule: string, afterSessions: number } }}
 */
export function passNextLessonRate(input = {}) {
  const pass = input.pass;
  const now = input.now instanceof Date ? input.now : new Date();
  if (!pass || !Array.isArray(input.totals)) return null;
  if (!isDeductablePass(pass, now)) return null;
  const instructor = passInstructorOf(pass, input.instructors);
  if (!instructor) return null;
  const instructorId = text(instructor.userId);
  const clientIds = passClientIds(pass);
  if (!clientIds.length) return null;
  const priorSessions = pricingPriorSessions(clientIds.map((id) => instructorClientSessionsOf(input.totals, instructorId, id)));
  const rateAt = (prior) => previewMemberRate({
    member: { orgClientId: clientIds[0] }, chosen: pass, passes: [pass], totals: input.totals,
    instructorId, priorSessions: prior, now,
    isDeputyDirector: isDeputyDirectorAt(instructor, now), title: text(instructor.title),
  });
  const next = rateAt(priorSessions);
  if (!Number.isInteger(next?.unitPrice)) return null;
  const result = { unitPrice: next.unitPrice, rule: next.rule, priorSessions };
  /* 지금 신규 단가면, 21회차부터의 금액도 함께 -- "3.0 인데 3.1 아니냐" 는 물음의 답이 여기 있다. */
  if (next.rule === PRICING_RULE.NEW_TO_INSTRUCTOR) {
    const after = rateAt(NEW_TO_INSTRUCTOR_THRESHOLD);
    if (Number.isInteger(after?.unitPrice) && after.unitPrice !== next.unitPrice) {
      result.later = { unitPrice: after.unitPrice, rule: after.rule, afterSessions: NEW_TO_INSTRUCTOR_THRESHOLD - priorSessions };
    }
  }
  return result;
}
