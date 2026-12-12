/**
 * 강사 개인매출 · 그룹 인센 화면 판정 (2026-11-21 대표 승인 2단계). 계산 · 대조는 functions/shared/sales-incentive.mjs --
 * 여기는 화면이 쓰는 줄 · 문구 · 코드만. 순수 함수다.
 *
 *   강사 화면 (내 매출 인센)   : 자기 장부만 본다. 앱이 이 달 내 담당 발급 · 세션업을 후보로 채워 두고, 강사는 넣기 · 구분 · OT · 반반만.
 *   FC · 대표 화면 (매출 인센) : 강사별로 두 장부를 맞춰 보고, 같으면 확정 (서버). FC 가 확정하면 대표님에게 알림이 간다.
 */
import {
  CONFIRM_NOTICE_HINT, GROUP_BONUS_RATE, OT_BONUS_RATE, PAIR, SALES_KIND, SALES_SIDE, cheerLine, creditOf, entryProblems, isGroup, isRefund, monthStatementByBranch, nextBracketOf, pairSalesEntries, suggestionsFor,
} from "../../../functions/shared/sales-incentive.mjs";

const text = (value) => String(value ?? "").trim();
const KST_MS = 9 * 3600000;

export { CONFIRM_NOTICE_HINT };

/** 화면이 고르는 구분 (순서 = 칩 순서). */
export const SALES_KIND_CHOICES = Object.freeze([
  SALES_KIND.OT, SALES_KIND.CONVERSION, SALES_KIND.SESSION_UP, SALES_KIND.REPURCHASE, SALES_KIND.GROUP, SALES_KIND.REFUND, SALES_KIND.GROUP_REFUND,
]);
/** 개인 칸 · 그룹 칸이 따로 고르는 구분 (2026-11-21 대표: "그룹 인센 칸도 크게 반반 나누면 -- 하나에 다 들어가 있게 말고"). */
export const SALES_KIND_CHOICES_BY_SECTION = Object.freeze({
  personal: Object.freeze([SALES_KIND.OT, SALES_KIND.CONVERSION, SALES_KIND.SESSION_UP, SALES_KIND.REPURCHASE, SALES_KIND.REFUND]),
  group: Object.freeze([SALES_KIND.GROUP, SALES_KIND.GROUP_REFUND]),
});

/** 이 줄로 받는 OT 10% 추가 인센 (OT 를 받는 개인 줄만, 환불이면 음수). */
export const otBonusOf = (entry) => (!isGroup(entry) && entry?.ot === true ? Math.round(creditOf(entry) * OT_BONUS_RATE) : 0);

const millisOf = (value) => {
  if (!value) return NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (typeof value?.seconds === "number") return value.seconds * 1000;
  return new Date(value).getTime();
};
/** 한국 날짜 "YYYY-MM-DD". */
export const kstDate = (value) => {
  const at = millisOf(value);
  return Number.isFinite(at) ? new Date(at + KST_MS).toISOString().slice(0, 10) : "";
};

/** 달 문서 → 상태 칩. */
export function monthStatusView(monthDoc) {
  const status = text(monthDoc?.status);
  if (status === "confirmed") return { code: "confirmed", label: "확정됨", tone: "good" };
  if (status === "reopened") return { code: "reopened", label: `되돌림${text(monthDoc?.reopenReason) ? ` · ${text(monthDoc.reopenReason)}` : ""}`, tone: "warn" };
  if (status === "submitted") return { code: "submitted", label: "제출함", tone: "muted" };
  return { code: "draft", label: "작성 중", tone: "muted" };
}

/** 제출 시각 → "11월 20일 14:03" (한국 시각). */
export function kstDateTimeLabel(value) {
  const at = millisOf(value);
  if (!Number.isFinite(at)) return "";
  const kst = new Date(at + KST_MS);
  return `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일 ${String(kst.getUTCHours()).padStart(2, "0")}:${String(kst.getUTCMinutes()).padStart(2, "0")}`;
}

/**
 * 제출할 때 남기는 요약 (규칙 salesSubmittedSummaryOk 와 같은 모양).
 * @param {{ entries: any[], statement: any }} input  entries = 이 달 강사 장부, statement = 화면이 보여 주는 계산
 */
export function submittedSummaryOf({ entries, statement }) {
  const mine = (entries || []).filter((entry) => text(entry.side) === SALES_SIDE.INSTRUCTOR && text(entry.id));
  const whole = (value) => Math.round(Number(value) || 0);
  return {
    lines: mine.length, total: whole(statement?.total), groupBase: whole(statement?.groupBase), payout: whole(statement?.payout),
    entryIds: mine.map((entry) => text(entry.id)).slice(0, 500),
  };
}

/**
 * 제출한 내용 vs 지금 (2026-11-21 대표: "제출 이후에도 다시 수정하거나 어떤 내용을 제출했는지 확인이 돼야 함").
 * 제출 뒤 새로 넣은 줄(added) · 고친 줄(edited) · 지운 줄 수(removed). 요약이 없는 예전 제출은 시각으로만 가리고 지운 줄은 모른다.
 * @param {{ entries: any[], monthDoc: any }} input  entries = 이 달 강사 장부
 */
export function submissionView({ entries, monthDoc }) {
  const status = text(monthDoc?.status);
  const at = millisOf(monthDoc?.submittedAt);
  const summary = monthDoc?.submittedSummary && typeof monthDoc.submittedSummary === "object" ? monthDoc.submittedSummary : null;
  const none = { submitted: false, submittedAt: NaN, label: "", summary: null, changeOf: new Map(), added: 0, edited: 0, removed: 0, dirty: false };
  if (!["submitted", "confirmed"].includes(status) || !Number.isFinite(at)) return none;
  const mine = (entries || []).filter((entry) => text(entry.side) === SALES_SIDE.INSTRUCTOR);
  const sentIds = Array.isArray(summary?.entryIds) ? new Set(summary.entryIds.map(text)) : null;
  /** @type {Map<string, "added" | "edited">} */
  const changeOf = new Map();
  for (const entry of mine) {
    const id = text(entry.id);
    const isNew = sentIds ? !sentIds.has(id) : millisOf(entry.createdAt) > at;
    if (isNew) changeOf.set(id, "added");
    else if (millisOf(entry.updatedAt) > at) changeOf.set(id, "edited");
  }
  const current = new Set(mine.map((entry) => text(entry.id)));
  const removed = sentIds ? [...sentIds].filter((id) => !current.has(id)).length : 0;
  const added = [...changeOf.values()].filter((value) => value === "added").length;
  const edited = changeOf.size - added;
  return { submitted: true, submittedAt: at, label: kstDateTimeLabel(at), summary, changeOf, added, edited, removed, dirty: status === "submitted" && Boolean(added || edited || removed) };
}

/** 바뀐 것 → 한 줄 ("고친 줄 1개 · 새로 넣은 줄 1개 · 지운 줄 1개"). */
export function submissionChangeText(view) {
  return [view.edited ? `고친 줄 ${view.edited}개` : "", view.added ? `새로 넣은 줄 ${view.added}개` : "", view.removed ? `지운 줄 ${view.removed}개` : ""].filter(Boolean).join(" · ");
}

/** 서버가 남긴 마지막 대조(lastCheck) → 한 줄. 없으면 null. */
export function lastCheckLine(monthDoc) {
  const check = monthDoc?.lastCheck;
  if (!check || text(monthDoc?.status) === "confirmed") return null;
  const parts = [];
  if (check.differs) parts.push(`다름 ${check.differs}건`);
  if (check.instructorOnly) parts.push(`강사만 넣음 ${check.instructorOnly}건`);
  if (check.officeOnly) parts.push(`FC · 대표만 넣음 ${check.officeOnly}건`);
  if (!parts.length) return null;
  return { code: "sides_differ", text: `두 장부가 달라 아직 확정되지 않았어요 · ${parts.join(" · ")}`, entryIds: new Set([...(check.instructorEntryIds || []), ...(check.officeEntryIds || [])]) };
}

/**
 * 후보 → 새 줄의 처음 값. 구분은 세션업이면 채우고, 발급이면 비워 둔다 (전환 · 재등록 · OT 는 강사가 안다).
 * @param {any} suggestion  suggestionsFor 의 한 줄
 */
export function entryFromSuggestion(suggestion, { side, instructorId, month, locationId = "" }) {
  return {
    instructorId: text(instructorId), side, month: text(month),
    paidOn: kstDate(suggestion.occurredAt) || `${text(month)}-01`,
    /* OT 10% 는 강사가 받음 · 안 받음을 꼭 고른다 (대표: "체크 표시 하나로는 받는지 안 받는지 애매함") -- 처음엔 비워 둔다. */
    kind: text(suggestion.kind), amount: Math.round(Number(suggestion.amount) || 0), share: 1, ot: null,
    clientId: text(suggestion.clientId), memberLabel: "", productLabel: "", recordId: text(suggestion.recordId), passId: text(suggestion.passId),
    refundOfMonth: "", note: "",
    /* 회원권을 발급한 지점, 없으면 강사의 홈 지점 (2026-12-04 지점마다 인센). */
    locationId: text(suggestion.locationId) || text(locationId),
  };
}

/** 빈 줄 (앱 밖 결제 · 그룹 회원). */
export const blankEntry = ({ side, instructorId, month, kind = "", locationId = "" }) => ({
  instructorId: text(instructorId), side, month: text(month), paidOn: `${text(month)}-01`, kind, amount: 0, share: 1,
  ot: kind === SALES_KIND.GROUP || kind === SALES_KIND.GROUP_REFUND ? false : null,
  clientId: "", memberLabel: "", productLabel: "", recordId: "", passId: "", refundOfMonth: "", note: "",
  locationId: text(locationId),
});

/**
 * 입력 중인 한 줄로 예상 받는 금액 (2026-11-22 대표: "예상 받는 금액을 크게 포인트로"). 그 줄을 넣기 전 · 후 지급 예정의 차이.
 * 개인 매출은 구간이 정액이라 한 줄만으로는 0 일 수 있다 -- 그때는 다음 구간까지 남은 금액을 함께 준다.
 * @param {{ entries: any[], priorEntries?: any[], month: string, draft: any }} input  entries = 같은 장부의 이 달 줄들
 */
export function entryPreview({ entries, priorEntries = [], month, draft, homeLocationId = "" }) {
  const side = text(draft?.side);
  const others = (entries || []).filter((entry) => text(entry.side) === side && (!text(draft?.id) || text(entry.id) !== text(draft.id)));
  const candidate = { ...draft, amount: Math.max(0, Math.round(Number(draft?.amount) || 0)), ot: draft?.ot === true, month: text(month) };
  /* 지점마다 구간 (2026-12-04) -- 이 줄의 지점 합계로 본다. */
  const before = monthStatementByBranch({ entries: [...others, ...(priorEntries || [])], month, homeLocationId });
  const after = monthStatementByBranch({ entries: [...others, candidate, ...(priorEntries || [])], month, homeLocationId });
  const branch = text(candidate.locationId) || text(homeLocationId);
  const branchOf = (statement) => statement.branches.find((item) => text(item.locationId) === branch) || { total: 0, bracket: { amount: 0 }, next: nextBracketOf(0) };
  const group = isGroup(candidate);
  return {
    group,
    delta: after.payout - before.payout,
    before, after,
    groupBonus: group ? Math.round(creditOf(candidate) * GROUP_BONUS_RATE) : 0,
    otBonus: otBonusOf(candidate),
    nextBracket: group ? null : nextBracketOf(branchOf(after).total),
    /* 이 줄의 지점 합계 · 구간 (여러 지점이면 화면이 "율하점 합계" 로 보인다). */
    branchBefore: branchOf(before), branchAfter: branchOf(after), manyBranches: after.branches.length > 1,
  };
}

/** 저장 전 막을 것 → 사용자 문구 (코드 함께). */
const PROBLEM_TEXT = Object.freeze({
  month_invalid: "달이 맞지 않아요",
  kind_required: "구분을 골라 주세요",
  amount_invalid: "받은 금액(현금가)을 1원 이상 적어 주세요",
  share_invalid: "반반 여부를 다시 골라 주세요",
  member_required: "회원을 고르거나 이름을 적어 주세요",
  side_required: "어느 장부인지 알 수 없어요",
  refund_month_invalid: "환불한 결제의 달을 다시 골라 주세요",
  refund_month_future: "환불한 결제의 달은 이번 달보다 뒤일 수 없어요",
  ot_not_for_group: "그룹 수강권에는 OT 인센이 없어요",
  ot_choice_required: "OT 10% 를 받는지 안 받는지 골라 주세요",
  share_not_for_group: "그룹 수강권에는 FC 반반 매출이 없어요",
  location_invalid: "지점을 다시 골라 주세요",
  paid_on_month: "결제일이 이 달이 아니에요",
});
export function entryErrors(entry) {
  const problems = entryProblems(entry);
  if (text(entry?.paidOn).slice(0, 7) !== text(entry?.month)) problems.push("paid_on_month");
  if (!isGroup(entry) && typeof entry?.ot !== "boolean") problems.push("ot_choice_required");
  return problems.map((code) => ({ code, text: PROBLEM_TEXT[code] || code }));
}

/**
 * 강사 화면 한 장.
 * @param {{ entries: any[], priorEntries?: any[], records: any[], instructorId: string, month: string, monthDoc: any, canonicalInstructorId?: (id: unknown) => string }} input
 *   entries = 이 달 내 장부, priorEntries = 환불이 가리키는 지난 달 내 장부, records = salesRecordsOf(그 달)
 */
export function mySalesView({ entries, priorEntries = [], records, instructorId, month, monthDoc, canonicalInstructorId, homeLocationId = "" }) {
  const mine = (entries || []).filter((entry) => text(entry.side) === SALES_SIDE.INSTRUCTOR);
  const statement = monthStatementByBranch({ entries: [...mine, ...(priorEntries || [])], month, homeLocationId });
  const check = lastCheckLine(monthDoc);
  /* 응원은 지점 하나의 구간으로 (여러 지점이면 매출이 가장 큰 지점 -- 구간이 지점마다라 합계로 말하면 틀린다). */
  const lead = statement.branches.length > 1 ? statement.branches.find((item) => item.locationId === statement.nextLocationId) : null;
  return {
    statement,
    cheer: cheerLine(lead || statement),
    cheerLocationId: lead ? lead.locationId : "",
    status: monthStatusView(monthDoc),
    locked: text(monthDoc?.status) === "confirmed",
    check,
    submission: submissionView({ entries: mine, monthDoc }),
    rows: mine.slice().sort((left, right) => text(right.paidOn).localeCompare(text(left.paidOn))).map((entry) => ({ ...entry, flagged: Boolean(check?.entryIds.has(text(entry.id))) })),
    suggestions: suggestionsFor({ instructorId, records, claims: mine, canonicalInstructorId }),
    homeLocationId: text(homeLocationId),
  };
}

/**
 * FC · 대표 화면의 강사 줄들.
 * @param {{ instructors: any[], entriesByInstructor: Map<string, any[]>, monthsByInstructor: Map<string, any>, month: string, viewerUid: string, alsoInclude?: Set<string>, nameOfClient?: ((clientId: string) => string) | null }} input
 *   alsoInclude = 매출은 없어도 줄에 세울 강사 (FC 복지 수업만 넣은 강사)
 */
export function salesBoardRows({ instructors, entriesByInstructor, monthsByInstructor, month, viewerUid, alsoInclude = new Set(), nameOfClient = null, homeOf = () => "" }) {
  return (instructors || []).map((member) => {
    const instructorId = text(member.userId);
    const entries = entriesByInstructor.get(instructorId) || [];
    const monthDoc = monthsByInstructor.get(instructorId) || null;
    const mine = entries.filter((entry) => text(entry.side) === SALES_SIDE.INSTRUCTOR);
    const office = entries.filter((entry) => text(entry.side) === SALES_SIDE.OFFICE);
    /* 명부 이름 -- 이름만 쓴 줄과 명부에서 고른 줄을 짝짓는다 (2026-12-02). 서버 확정(sales-confirm.js)도 같은 이름으로 본다. */
    /* 홈 지점 = 강사 관리의 첫 지점 -- 지점 칸이 빈 줄을 그 지점으로 본다 (2026-12-04, 서버 확정과 같다). */
    const homeLocationId = text(homeOf(member));
    const pairing = pairSalesEntries(entries, { nameOf: nameOfClient, homeLocationId });
    const statement = monthStatementByBranch({ entries: mine, month, homeLocationId });
    const officeStatement = monthStatementByBranch({ entries: office, month, homeLocationId });
    return {
      instructorId,
      homeLocationId,
      name: text(member.displayName) || instructorId,
      active: text(member.status || "active") === "active",
      monthDoc,
      status: monthStatusView(monthDoc),
      confirmed: text(monthDoc?.status) === "confirmed",
      mineCount: mine.length,
      officeCount: office.length,
      mineTotal: statement.total + statement.groupBase,
      officeTotal: officeStatement.total + officeStatement.groupBase,
      pairing,
      statement: text(monthDoc?.status) === "confirmed" && monthDoc?.snapshot ? { ...statement, ...monthDoc.snapshot } : statement,
      /* 자기 매출은 자기가 확정하지 못한다 -- 버튼을 처음부터 잠근다 (서버도 막는다). */
      ownSales: instructorId === text(viewerUid),
      submission: submissionView({ entries: mine, monthDoc }),
      attention: pairing.pairs.filter((pair) => pair.code !== PAIR.AGREED).length,
    };
  }).filter((row) => row.mineCount || row.officeCount || row.monthDoc || alsoInclude.has(row.instructorId))
    .sort((left, right) => Number(left.confirmed) - Number(right.confirmed) || right.attention - left.attention || left.name.localeCompare(right.name, "ko"));
}

/** 확정 거절 → 사용자 문구 (원본 코드 함께). */
export function confirmFailureText(error) {
  const details = error?.details || {};
  const reason = text(details.reason || error?.message || error?.code || "unknown").replace(/^functions\//, "");
  if (reason === "sides_differ") {
    const parts = [];
    if (details.differs) parts.push(`다름 ${details.differs}건`);
    if (details.instructor_only) parts.push(`강사만 넣음 ${details.instructor_only}건`);
    if (details.office_only) parts.push(`FC · 대표만 넣음 ${details.office_only}건`);
    return { kind: "invalid_request", code: reason, text: `두 장부가 달라 확정하지 못했어요 · ${parts.join(" · ")} (코드 ${reason})` };
  }
  const known = {
    own_sales: "자기 매출은 다른 사람이 확정해야 해요",
    out_of_scope: "맡은 지점 강사가 아니에요",
    not_confirmer: "확정은 FC · 대표 · 총괄만 할 수 있어요",
    already_confirmed: "이미 확정된 달이에요",
    target_required: "강사 · 달을 다시 골라 주세요",
    group_half_share: "그룹 수강권 줄에 FC 반반이 남아 있어요 -- 두 장부에서 반반을 풀고 다시 확정해 주세요",
  };
  if (known[reason]) return { kind: reason === "already_confirmed" ? "data_conflict" : reason === "group_half_share" ? "invalid_request" : "permission", code: reason, text: `${known[reason]} (코드 ${reason})` };
  if (/unavailable|deadline|network|aborted/.test(reason)) return { kind: "network", code: reason, text: `연결이 불안정해 확정하지 못했어요. 다시 눌러 주세요 (코드 ${reason})` };
  return { kind: "unknown", code: reason, text: `확정하지 못했어요 (코드 ${reason})` };
}

/** 줄 한 개의 짧은 설명 (목록용). 회원 이름은 화면이 붙인다. */
export function entryLine(entry, kindLabels) {
  const bits = [kindLabels[text(entry.kind)] || "구분 없음", `${Math.round(Number(entry.amount) || 0).toLocaleString("ko-KR")}원`];
  if (Number(entry.share) === 0.5) bits.push("반반");
  /* OT 10% 는 받는지 안 받는지를 줄마다 글로 (대표: "이 매출에선 OT 10% 금액을 받는지 안 받는지 명확하게"). */
  if (!isGroup(entry)) bits.push(entry.ot === true ? `OT 10% 받음 +${otBonusOf(entry).toLocaleString("ko-KR")}원` : "OT 10% 안 받음");
  if (isRefund(entry) && text(entry.refundOfMonth)) bits.push(`${Number(text(entry.refundOfMonth).slice(5, 7))}월 결제 환불`);
  return bits.join(" · ");
}

/* ── 대조 화면을 한눈에 (2026-12-04 대표: "두 쪽이 같음 이 부분에 글이 너무 많아서 파악이 어려움 -- 필요한 정보만, 자세히 눌러야 보이게") ──
   한 줄에는 날짜 · 구분 · 금액만 적는다. 강사 / 사무실 줄 전체 · OT 문구 · 앱 기록 · 고치기 버튼은 [자세히] 안으로.
   같은 줄은 "두 쪽이 같음 N줄" 로 접고, 어긋난 줄만 펼쳐 둔다 -- 볼 것은 어긋난 줄이다. */

/** 짝 한 개의 한 줄 요약: "11/24 · OT · 454,545원". 회원 이름 · 상태는 화면이 붙인다. */
export function pairBrief(pair, kindLabels) {
  const source = pair?.office || pair?.instructor;
  if (!source) return "";
  const [, month, day] = text(source.paidOn).split("-");
  const bits = [month && day ? `${Number(month)}/${Number(day)}` : "", (kindLabels || {})[text(source.kind)] || "구분 없음", `${Math.round(Number(source.amount) || 0).toLocaleString("ko-KR")}원`];
  if (Number(source.share) === 0.5) bits.push("반반");
  return bits.filter(Boolean).join(" · ");
}

/** 어긋난 줄(먼저 보일 것)과 같은 줄(접어 둘 것)로 나눈다. 순서는 그대로. */
export function splitPairsForBoard(pairs, agreedCode) {
  const list = Array.isArray(pairs) ? pairs : [];
  return { attention: list.filter((pair) => pair?.code !== agreedCode), agreed: list.filter((pair) => pair?.code === agreedCode) };
}

/* ── 회원 고르기 · 동명이인 (2026-11-30 대표) ──────────────────────────────────────────
   두 장부는 회원 이름이 아니라 회원 번호(clientId)로 짝을 맞춘다. 강사는 자기 담당 회원만 보지만 FC 는 센터 전체를 본다 --
   김민서가 3명이면 이름으로 고른 줄이 늘 목록의 첫 김민서로 붙어서, 결제일 · 금액이 다 같아도 "강사만 / FC 만 넣음" 으로 갈렸다.
   같은 이름이 둘 이상이면 담당 강사 · 전화 뒷자리를 붙여 따로 보이고, 이 강사 담당 회원을 앞에 둔다. */

const phoneTail = (value) => String(value ?? "").replace(/\D/g, "").slice(-4);

/**
 * @param {any[]} clients  명부
 * @param {{ instructorId?: string, nameOfInstructor?: (id: string) => string }} [options]
 * @returns {Array<{ id: string, name: string, label: string, mine: boolean }>}
 */
export function clientChoicesFor(clients, { instructorId = "", nameOfInstructor = () => "" } = {}) {
  const list = (Array.isArray(clients) ? clients : []).filter((item) => item && text(item.id) && text(item.name));
  const count = new Map();
  for (const item of list) count.set(text(item.name), (count.get(text(item.name)) || 0) + 1);
  const owner = text(instructorId);
  const choices = list.map((item) => {
    const name = text(item.name);
    const ids = Array.isArray(item.instructorIds) ? item.instructorIds.map(text).filter(Boolean) : [];
    const mine = Boolean(owner) && ids.includes(owner);
    if (count.get(name) < 2) return { id: text(item.id), name, label: name, mine };
    const teachers = ids.map((id) => text(nameOfInstructor(id))).filter(Boolean).join(", ");
    const tail = phoneTail(item.phone);
    const who = teachers ? `${teachers} 담당` : ids.length ? "" : "담당 없음";
    return { id: text(item.id), name, label: [name, who, tail ? `뒷자리 ${tail}` : `번호 ${text(item.id).slice(-4)}`].filter(Boolean).join(" · "), mine };
  });
  return [...choices.filter((item) => item.mine), ...choices.filter((item) => !item.mine)];
}

/**
 * 칸에 쓴 글자 → 회원. 붙인 이름(label)이 맞으면 그 사람, 이름만 맞으면 하나일 때 · 같은 이름 중 이 강사 담당이 하나일 때만.
 * @returns {{ clientId: string, ambiguous: number }}  ambiguous = 이름만으로는 못 고르는 같은 이름 수 (0 이면 문제 없음)
 */
export function resolveClientChoice(choices, value) {
  const typed = text(value);
  if (!typed) return { clientId: "", ambiguous: 0 };
  const byLabel = (choices || []).find((item) => item.label === typed);
  if (byLabel) return { clientId: byLabel.id, ambiguous: 0 };
  const same = (choices || []).filter((item) => item.name === typed);
  if (same.length === 1) return { clientId: same[0].id, ambiguous: 0 };
  const mine = same.filter((item) => item.mine);
  if (mine.length === 1) return { clientId: mine[0].id, ambiguous: 0 };
  return { clientId: "", ambiguous: same.length };
}

/* ── 다른 지점 회원 (2026-12-04 대방점 곽소형 · 김민정) ─────────────────────────────────────────────
   강사 화면의 명부는 자기 범위(clientScopeFor)뿐이다. 다른 지점 김민정(나한흠 담당)에게 판 줄에 "김민정" 을 치면
   강사 명부의 하나뿐인 김민정 -- 다른 사람 -- 에게 저절로 붙었다. 사무실은 센터 전체에서 나한흠 담당 김민정을 골라
   "두 쪽이 다름 · 회원 (같은 이름 · 다른 기록)" 이 남았고, 대조 화면은 사무실 쪽 회원만 보여 줘 누가 누구인지 몰랐다.
     - 강사 칸: 붙은 회원을 전화 뒷자리와 함께 보여 주고, [명부에 없는 다른 회원] 으로 이름만 저장할 수 있다.
       이름만 쓴 줄은 사무실이 명부에서 고른 같은 이름 줄과 같은 회원으로 짝이 된다 (pairSalesEntries 4번).
     - 대조 화면: 회원이 다르면 두 쪽 회원을 다 적는다. */

/** 강사 칸 아래 한 줄 -- 친 이름이 명부의 어느 회원에 붙었나. 그룹 · 앱 기록 줄 · 이름만 쓴 줄은 null. */
export function attachedMemberHint(draft, clients) {
  if (!draft || isGroup(draft) || text(draft.recordId) || !text(draft.clientId)) return null;
  const client = (Array.isArray(clients) ? clients : []).find((item) => text(item?.id) === text(draft.clientId));
  if (!client) return null;
  const tail = phoneTail(client.phone);
  return { name: text(client.name), text: `명부의 ${text(client.name)}${tail ? ` (뒷자리 ${tail})` : ""} 회원으로 저장돼요` };
}

/** [명부에 없는 다른 회원] -- 회원 번호를 떼고 이름만 남긴다. */
export function detachToNameOnly(draft, name) {
  return { ...draft, clientId: "", memberLabel: text(name) };
}

/* 2026-12-06 대방점 곽소형 · 김민정 (다시): 강사가 [넣기] 로 앱 발급 기록에서 가져온 줄은 회원 칸이 잠겨 [다른 회원이에요] 가 뜨지 않았다.
   FC 는 강사를 기다릴 수밖에 없었다. 이제
     - 강사 칸: 앱 기록 줄도 [앱 기록 말고 직접 쓰기] 로 이름만 남길 수 있다.
     - 대조 화면: 두 쪽의 앱 기록을 따로 보이고, FC 가 [사무실 줄을 강사 쪽 회원으로] 바로 맞출 수 있다. */

/** [앱 기록 말고 직접 쓰기] -- 앱 기록과 회원 번호를 떼고 이름만 남긴다. 금액 · 날짜 · 구분은 그대로. */
export function detachFromRecord(draft, name) {
  return { ...draft, recordId: "", passId: "", clientId: "", memberLabel: text(name) };
}

/** [사무실 줄을 강사 쪽 회원으로] -- 사무실 줄의 회원만 강사 줄의 회원으로 바꾼 고칠 줄. 강사 줄이 이름만이면 이름을 옮긴다. */
export function officeDraftWithInstructorMember(pair) {
  if (!pair?.office || !pair?.instructor) return null;
  const clientId = text(pair.instructor.clientId);
  return { ...pair.office, clientId, memberLabel: clientId ? "" : text(pair.instructor.memberLabel) };
}

/** 대조 한 줄의 회원이 두 쪽에서 다를 때 (같은 이름 · 다른 기록) 두 쪽 회원 이름표. 아니면 null. */
export function memberSidesOf(pair, labelOf) {
  if (!pair?.instructor || !pair?.office || !(pair.diffs || []).some((item) => item.field === "clientId")) return null;
  const label = (entry) => text(typeof labelOf === "function" ? labelOf(entry) : "") || text(entry.memberLabel) || text(entry.clientId);
  return { instructor: label(pair.instructor), office: label(pair.office) };
}
