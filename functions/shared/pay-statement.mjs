/**
 * 강사 급여 명세 (2026-11-21 대표 승인): 수업료 + 수업료 외(확정된 매출 인센 · FC 수업료) + 대표 조정 = 세전 → 세금 → 실수령.
 *
 *   - 급여일: 일한 달의 **다음 달 15일** (대표: "확정 매달 급여는 15일에 나감").
 *   - 세금: 기본 3.3% (사업소득 원천징수). 소득세 3% 는 10원 미만 버림, 지방소득세는 소득세의 10% 를 10원 미만 버림
 *     (국세청 계산 방식). 강사별로 "공제 없음" 을 고를 수 있다 (4대보험 직원 등) -- payrollSettings/tax.noTaxIds.
 *   - 조정: 대표 · 총괄만 넣는 + / − 와 사유 (대표: "강사 급여가 3만 원 4만 원 차이 날 수도 있어서 대표급만 추가 · 빼기").
 *   - 급여 확정(payMonths/{달}.status == "closed") 뒤에는 그때 남긴 명세(payStatements)가 강사 화면의 숫자다.
 * 순수 함수다.
 */

const text = (value) => String(value ?? "").trim();
const int = (value) => Math.round(Number(value) || 0);
const floorTen = (value) => Math.floor(value / 10) * 10;

export const TAX_TYPE = Object.freeze({ FREELANCE: "3.3", NONE: "none" });
export const TAX_TYPE_LABELS = Object.freeze({ [TAX_TYPE.FREELANCE]: "3.3% (소득세 3% · 지방세 0.3%)", [TAX_TYPE.NONE]: "공제 없음 (4대보험 등은 따로)" });
/** 맨 아래 숫자의 이름. 공제 없음 직원은 이 숫자가 실수령이 아니다 -- 4대보험 · 소득세는 외부 급여에서 뗀다 (2026-11-22 검토 지적). */
export const NET_LABELS = Object.freeze({ [TAX_TYPE.FREELANCE]: "실수령 (세후)", [TAX_TYPE.NONE]: "지급액 (공제 전 · 공제는 따로)" });
export const PAY_ADJUSTMENT_MAX = 10000000;
export const PAY_ADJUSTMENT_REASON_MAX = 100;

/**
 * 세금. 세전이 0 이하면 0.
 * @param {number} gross
 * @param {string} [taxType]
 */
export function withholdingOf(gross, taxType = TAX_TYPE.FREELANCE) {
  const base = int(gross);
  if (taxType === TAX_TYPE.NONE || base <= 0) return { incomeTax: 0, localTax: 0, total: 0 };
  const incomeTax = floorTen(base * 0.03);
  const localTax = floorTen(incomeTax * 0.1);
  return { incomeTax, localTax, total: incomeTax + localTax };
}

/** 강사의 세금 종류. 설정에 "공제 없음" 으로 올라 있지 않으면 3.3%. */
export function taxTypeOf(settings, instructorId) {
  const ids = Array.isArray(settings?.noTaxIds) ? settings.noTaxIds.map(text) : [];
  return ids.includes(text(instructorId)) ? TAX_TYPE.NONE : TAX_TYPE.FREELANCE;
}

/** 취소한 조정인가. */
export const isCanceled = (adjustment) => Boolean(adjustment?.canceledAt || text(adjustment?.cancelReason));

/** 일한 달 → 급여일 (다음 달 15일). */
export function paydayOf(month) {
  const [year, monthNumber] = text(month).split("-").map(Number);
  if (!year || !monthNumber) return { date: "", label: "" };
  const nextYear = monthNumber === 12 ? year + 1 : year;
  const nextMonth = monthNumber === 12 ? 1 : monthNumber + 1;
  return { date: `${nextYear}-${String(nextMonth).padStart(2, "0")}-15`, label: `${nextMonth}월 15일` };
}

/** "11월분 · 12월 15일 지급". */
export function payPeriodLabel(month) {
  const monthNumber = Number(text(month).slice(5, 7));
  return monthNumber ? `${monthNumber}월분 · ${paydayOf(month).label} 지급` : "";
}

/** 그 강사 · 그 달의 조정만, 오래된 것부터. */
export function adjustmentsOf(adjustments, instructorId, canonicalInstructorId = (id) => text(id)) {
  const key = text(instructorId);
  const millis = (value) => (typeof value?.toMillis === "function" ? value.toMillis() : value instanceof Date ? value.getTime() : Number(value) || 0);
  return (adjustments || [])
    .filter((item) => text(canonicalInstructorId(text(item?.instructorId))) === key || text(item?.instructorId) === key)
    .slice().sort((left, right) => millis(left.createdAt) - millis(right.createdAt));
}

/**
 * 명세 한 장.
 * @param {{ lessons: number, extrasConfirmed?: number, adjustments?: any[], taxType?: string }} input
 */
export function payStatementOf({ lessons, extrasConfirmed = 0, adjustments = [], taxType = TAX_TYPE.FREELANCE }) {
  /* 취소한 조정은 남겨 두되 더하지 않는다 (2026-11-22: 지우지 않고 취소 기록). */
  const adjustTotal = (adjustments || []).filter((item) => !isCanceled(item)).reduce((sum, item) => sum + int(item?.amount), 0);
  const gross = int(lessons) + int(extrasConfirmed) + adjustTotal;
  const tax = withholdingOf(gross, taxType);
  return { lessons: int(lessons), extras: int(extrasConfirmed), adjustTotal, adjustments: adjustments || [], gross, taxType, tax, net: gross - tax.total };
}

/** 확정 때 남기는 숫자 (규칙 payStatementOk 와 같은 모양). */
export function statementSnapshot(statement) {
  return {
    lessons: int(statement.lessons), extras: int(statement.extras), adjustTotal: int(statement.adjustTotal), gross: int(statement.gross),
    incomeTax: int(statement.tax?.incomeTax), localTax: int(statement.tax?.localTax), net: int(statement.net),
    taxType: statement.taxType === TAX_TYPE.NONE ? TAX_TYPE.NONE : TAX_TYPE.FREELANCE,
  };
}

/**
 * 확정된 달의 내 명세가 지금 회차의 것인가 -- 되돌린 뒤 다시 확정하면 회차가 오른다. 예전 회차 명세는 숫자의 근거가 아니다.
 * 회차가 없는 예전 확정(서버 확정 전)은 그대로 쓴다.
 */
export function statementOfRevision(statementDoc, payMonth) {
  if (!statementDoc) return null;
  const want = Number(payMonth?.revision || 0);
  if (!want) return statementDoc;
  return Number(statementDoc.revision || 0) === want ? statementDoc : null;
}

/** 남겨 둔 숫자 → 명세 모양 (화면이 같은 그릇으로 그린다). */
export function statementFromSnapshot(snapshot, adjustments = []) {
  const incomeTax = int(snapshot?.incomeTax);
  const localTax = int(snapshot?.localTax);
  return {
    lessons: int(snapshot?.lessons), extras: int(snapshot?.extras), adjustTotal: int(snapshot?.adjustTotal), adjustments,
    gross: int(snapshot?.gross), taxType: snapshot?.taxType === TAX_TYPE.NONE ? TAX_TYPE.NONE : TAX_TYPE.FREELANCE,
    tax: { incomeTax, localTax, total: incomeTax + localTax }, net: int(snapshot?.net),
  };
}

/** 급여 달 상태 → 칩. */
export function payMonthStatusView(payMonth) {
  const status = text(payMonth?.status);
  if (status === "paid") return { code: "paid", label: "지급 완료", tone: "good", locked: true };
  if (status === "closed") return { code: "closed", label: "급여 확정", tone: "good", locked: true };
  if (status === "reopened") return { code: "reopened", label: `확정 되돌림${text(payMonth?.reopenReason) ? ` · ${text(payMonth.reopenReason)}` : ""}`, tone: "warn", locked: false };
  return { code: "open", label: "집계 중", tone: "muted", locked: false };
}

/** 조정 입력 → 막을 것 (코드 함께). */
export function adjustmentErrors({ amount, reason }) {
  const problems = [];
  const value = int(amount);
  if (!value) problems.push({ code: "adjust_amount_required", text: "금액을 적어 주세요 (0원은 넣지 않아요)" });
  else if (Math.abs(value) > PAY_ADJUSTMENT_MAX) problems.push({ code: "adjust_amount_too_large", text: "한 번에 1,000만 원까지 조정할 수 있어요" });
  const why = text(reason);
  if (!why) problems.push({ code: "adjust_reason_required", text: "사유를 적어 주세요 -- 강사에게도 보여요" });
  else if (why.length > PAY_ADJUSTMENT_REASON_MAX) problems.push({ code: "adjust_reason_too_long", text: `사유는 ${PAY_ADJUSTMENT_REASON_MAX}자까지예요` });
  return problems;
}

/* 급여 명세 CSV (2026-11-22 외부 검토 2차: 화면 총액과 내보낸 지급 자료가 같아야 한다). 한 줄이 강사 한 명. */
const csvText = (value) => {
  const raw = String(value ?? "");
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
/**
 * 지점별 명세가 있으면 **한 줄이 강사 한 명 · 지점 하나** (2026-12-04: 지점마다 입금하는 대표자가 달라 지점 칸으로 거른다).
 * @param {{ month: string, status: string, revision?: number, nameOfLocation?: (id: string) => string, rows: { name: string, statement: any, account?: { bankName?: string, accountNumber?: string, holder?: string, note?: string } | null }[] }} input
 */
export function payStatementCsv({ month, status, revision = 0, rows, nameOfLocation = (id) => id }) {
  /* 은행 · 계좌번호 · 예금주 (2026-12-02) · 특이사항 (2026-12-08, 예: 현금 지급): 이체할 때 이 파일 하나로 끝나게. 없으면 빈칸. 계좌번호는 적은 그대로(- 포함). */
  const head = ["월", "지급일", "상태", "회차", "강사", "지점", "수업료", "PT 수업", "그룹 수업", "수업료 외", "매출 인센", "그룹 매출 인센", "FC 수업료", "간부 인센", "메인 보너스", "조정", "세전", "소득세", "지방세", "공제 합", "세금 종류", "실수령(공제 없음은 지급액)", "은행", "계좌번호", "예금주", "특이사항"];
  const lines = [head.join(",")];
  for (const { name, statement, account } of rows || []) {
    if (!statement) continue;
    const pieces = Array.isArray(statement.branches) && statement.branches.length ? statement.branches : [statement];
    for (const piece of pieces) {
      const branch = Array.isArray(statement.branches) && statement.branches.length;
      lines.push([month, paydayOf(month).date, status, revision || "", name, branch ? (nameOfLocation(piece.locationId) || piece.locationId || "") : "",
        piece.lessons, branch ? piece.pt : "", branch ? piece.group : "", piece.extras,
        branch ? piece.parts.salesPersonal : "", branch ? piece.parts.salesGroup : "", branch ? piece.parts.fc : "", branch ? (piece.parts.executive || 0) : "", branch ? (piece.parts.mainBonus || 0) : "",
        piece.adjustTotal, piece.gross,
        piece.tax.incomeTax, piece.tax.localTax, piece.tax.total, piece.taxType === TAX_TYPE.NONE ? "공제 없음" : "3.3%", piece.net,
        String(account?.bankName || ""), String(account?.accountNumber || ""), String(account?.holder || ""), String(account?.note || "")].map(csvText).join(","));
    }
  }
  return `\uFEFF${lines.join("\n")}`;
}

/* ── 지점별 명세 (2026-12-04 대표: "지점마다 입금해 주는 대표자가 달라서 나눠서 보여야 함") ──────────────────────────
   한 강사가 두 지점에서 일하면 지점마다 명세가 한 장씩이다 -- 그 지점 대표자가 그 지점 몫만 보낸다.
   지점 명세 = 그 지점 PT 수업 + 그 지점 그룹 수업 + (홈 지점이면) 수업료 외 + 그 지점 조정 → 세전 → 세금(지점마다) → 실수령.
     - 수업료 외: 지점마다 확정한 매출 인센(줄에 locationId, 2026-12-04 2단계)은 그 지점에, 지점이 없는 것(예전 확정 · FC 수업료)은
       홈 지점(강사 관리의 첫 지점)에 둔다.
     - 지점이 안 붙은 조정(2026-12-02 전, 또는 전 지점 합계에서 넣은 것)도 홈 지점에 둔다.
   세금을 지점마다 떼므로 원 단위가 합쳐서 뗄 때와 조금 다를 수 있다 -- 실제 입금이 지점마다라 이것이 맞는 숫자다.
   돌려주는 것은 예전 명세와 같은 모양(합계) + branches. 확정 · 확정/보류 · 합계 줄은 합계를 그대로 쓴다. */

/** 확정된 수업료 외 줄 → 매출 인센 · 그룹 매출 인센 · FC 수업료. 환수는 매출 인센에서 뺀다. */
export function extrasPartsOf(lines) {
  const parts = { salesPersonal: 0, salesGroup: 0, fc: 0, executive: 0, mainBonus: 0 };
  for (const line of lines || []) {
    if (line?.state !== "confirmed") continue;
    const amount = int(line.amount);
    if (line.code === "sales_group") parts.salesGroup += amount;
    else if (line.code === "fc_lessons") parts.fc += amount;
    /* 메인 보너스는 간부 인센과 따로 (2026-12-05 대표 "간부 인센과 메인 인센 따로 표기"). */
    else if (line.code === "exec_bonus") parts.mainBonus += amount;
    /* 간부 인센 (2026-12-04, executive-pay.mjs) -- 점장 · 부원장 · 팀장. */
    else if (String(line.code || "").startsWith("exec_")) parts.executive += amount;
    else parts.salesPersonal += amount;
  }
  return parts;
}

/**
 * @param {{
 *   branches?: Array<{ locationId: string, pt?: number, group?: number }>,
 *   extraLines?: any[], homeLocationId?: string, adjustments?: any[], taxType?: string,
 * }} input
 */
export function branchPayStatementsOf({ branches = [], extraLines = [], homeLocationId = "", adjustments = [], taxType = TAX_TYPE.FREELANCE }) {
  const order = [];
  const slots = new Map();
  const slot = (locationId) => {
    const key = text(locationId);
    if (!slots.has(key)) { slots.set(key, { locationId: key, pt: 0, group: 0, parts: { salesPersonal: 0, salesGroup: 0, fc: 0, executive: 0, mainBonus: 0 }, adjustments: [] }); order.push(key); }
    return slots.get(key);
  };
  for (const branch of branches || []) {
    if (!int(branch?.pt) && !int(branch?.group)) continue;
    const item = slot(branch.locationId);
    item.pt += int(branch.pt);
    item.group += int(branch.group);
  }
  const home = text(homeLocationId) || order[0] || "";
  /* 지점이 붙은 수업료 외(지점마다 확정한 매출 인센 -- 2026-12-04 2단계, extra-pay.mjs)는 그 지점, 안 붙은 것은 홈. */
  const linesByBranch = new Map();
  for (const line of extraLines || []) {
    const where = text(line?.locationId) || home;
    if (!linesByBranch.has(where)) linesByBranch.set(where, []);
    linesByBranch.get(where).push(line);
  }
  for (const [where, lines] of linesByBranch) {
    const parts = extrasPartsOf(lines);
    if (!parts.salesPersonal && !parts.salesGroup && !parts.fc && !parts.executive && !parts.mainBonus) continue;
    const item = slot(where);
    item.parts = { salesPersonal: item.parts.salesPersonal + parts.salesPersonal, salesGroup: item.parts.salesGroup + parts.salesGroup, fc: item.parts.fc + parts.fc, executive: item.parts.executive + parts.executive, mainBonus: item.parts.mainBonus + parts.mainBonus };
  }
  for (const adjustment of adjustments || []) {
    const where = text(adjustment?.locationId);
    /* 지점이 붙은 조정은 그 지점 (수업이 없는 지점이어도 그 지점 대표가 보낸다), 안 붙은 것은 홈. */
    slot(where || home).adjustments.push(adjustment);
  }
  if (!order.length) slot(home);
  const list = order.map((key) => {
    const item = slots.get(key);
    const extras = item.parts.salesPersonal + item.parts.salesGroup + item.parts.fc + item.parts.executive + item.parts.mainBonus;
    const statement = payStatementOf({ lessons: item.pt + item.group, extrasConfirmed: extras, adjustments: item.adjustments, taxType });
    return { ...statement, locationId: key, pt: item.pt, group: item.group, parts: item.parts, home: key === home };
  });
  /* 홈 지점을 맨 앞에, 나머지는 금액 큰 순. */
  list.sort((left, right) => Number(right.home) - Number(left.home) || right.gross - left.gross);
  const sum = (pick) => list.reduce((total, item) => total + pick(item), 0);
  const incomeTax = sum((item) => item.tax.incomeTax);
  const localTax = sum((item) => item.tax.localTax);
  return {
    lessons: sum((item) => item.lessons), extras: sum((item) => item.extras), adjustTotal: sum((item) => item.adjustTotal),
    adjustments: adjustments || [], gross: sum((item) => item.gross), taxType,
    tax: { incomeTax, localTax, total: incomeTax + localTax }, net: sum((item) => item.net),
    branches: list,
  };
}

/** 지점 명세 한 장 → 확정 때 남기는 숫자. */
const branchSnapshot = (branch) => ({
  locationId: text(branch.locationId), pt: int(branch.pt), group: int(branch.group),
  salesPersonal: int(branch.parts?.salesPersonal), salesGroup: int(branch.parts?.salesGroup), fc: int(branch.parts?.fc), executive: int(branch.parts?.executive), mainBonus: int(branch.parts?.mainBonus),
  adjustTotal: int(branch.adjustTotal), gross: int(branch.gross), incomeTax: int(branch.tax?.incomeTax), localTax: int(branch.tax?.localTax), net: int(branch.net),
});

/** 확정 명세(지점별 포함). 지점이 없는 예전 명세는 statementSnapshot 그대로. */
export function branchStatementSnapshot(statement) {
  const base = statementSnapshot(statement);
  return Array.isArray(statement?.branches) ? { ...base, branches: statement.branches.map(branchSnapshot) } : base;
}

/** 남겨 둔 숫자 → 지점별 명세. 지점 기록이 없는 예전 확정이면 branches 없이 (화면은 합친 한 장으로). */
export function branchStatementFromSnapshot(snapshot, adjustments = []) {
  const base = statementFromSnapshot(snapshot, adjustments);
  if (!Array.isArray(snapshot?.branches)) return base;
  const byLocation = (locationId) => (adjustments || []).filter((item) => text(item?.locationId) === text(locationId));
  const branches = snapshot.branches.map((item, index) => {
    const incomeTax = int(item.incomeTax);
    const localTax = int(item.localTax);
    const parts = { salesPersonal: int(item.salesPersonal), salesGroup: int(item.salesGroup), fc: int(item.fc), executive: int(item.executive), mainBonus: int(item.mainBonus) };
    /* 지점이 안 붙은 조정은 홈(첫 줄)에 -- 확정 때 그렇게 계산했다. */
    const mine = index === 0 ? [...byLocation(item.locationId), ...(adjustments || []).filter((adjustment) => !text(adjustment?.locationId) || !snapshot.branches.some((branch) => text(branch.locationId) === text(adjustment.locationId)))] : byLocation(item.locationId);
    return {
      locationId: text(item.locationId), pt: int(item.pt), group: int(item.group), parts, home: index === 0,
      lessons: int(item.pt) + int(item.group), extras: parts.salesPersonal + parts.salesGroup + parts.fc + parts.executive + parts.mainBonus, adjustTotal: int(item.adjustTotal), adjustments: mine,
      gross: int(item.gross), taxType: base.taxType, tax: { incomeTax, localTax, total: incomeTax + localTax }, net: int(item.net),
    };
  });
  return { ...base, branches };
}
