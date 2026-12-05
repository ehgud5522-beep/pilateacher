/**
 * 강사 급여 명세 저장소 (2026-11-21 대표 승인). 계산은 src/features/payroll/pay-statement.js, 규칙은 firestore.foundation.rules.
 *
 *   organizations/{센터}/payAdjustments/{자동}           대표 · 총괄 조정 (+ / − · 사유). 고치지 않는다 -- 지우고 다시
 *   organizations/{센터}/payMonths/{YYYY-MM}             급여 확정 · 되돌림
 *   organizations/{센터}/payStatements/{강사}_{YYYY-MM}  확정 때 남기는 세전 · 세금 · 실수령
 *   organizations/{센터}/payrollSettings/tax             3.3% 를 떼지 않는 강사
 *   organizations/{센터}/payReviews/{YYYY-MM}_{강사}     강사별 확정 · 보류 (2026-12-02, src/features/payroll/pay-review.js)
 *   organizations/{센터}/payAccounts/{강사}              급여 계좌 (2026-12-02, src/features/payroll/pay-account.js)
 *   organizations/{센터}/payslips/{YYYY-MM}_{강사}       보낸 급여명세서 · 강사 답 (2026-12-05, src/features/payroll/payslip.js)
 */
import { readCollection } from "./repository-read.js";
import { payReviewDoc, payReviewId } from "../../features/payroll/pay-review.js";
import { normalizePayAccount } from "../../features/payroll/pay-account.js";
import { payslipDoc, payslipId, payslipResponse } from "../../features/payroll/payslip.js";

const load = () => import("firebase/firestore");
const text = (value) => String(value ?? "").trim();
const org = (organizationId) => String(organizationId);
export const payStatementId = (instructorId, month) => `${text(instructorId)}_${text(month)}`;

/** 대표 · 총괄: 그 달 센터 전체 조정. */
export function listPayAdjustments(organizationId, month) {
  return readCollection({
    feature: "pay_adjustments",
    path: `organizations/${organizationId}/payAdjustments?month=${month}`,
    read: async () => {
      const { collection, getDocs, getFirestore, query, where } = await load();
      const snapshot = await getDocs(query(collection(getFirestore(), "organizations", org(organizationId), "payAdjustments"), where("month", "==", String(month))));
      return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    },
  });
}

/** 강사: 그 달 내 조정 (사유 포함). */
export function listMyPayAdjustments(organizationId, instructorId, month) {
  return readCollection({
    feature: "pay_adjustments",
    path: `organizations/${organizationId}/payAdjustments?instructorId=me&month=${month}`,
    read: async () => {
      const { collection, getDocs, getFirestore, query, where } = await load();
      const snapshot = await getDocs(query(
        collection(getFirestore(), "organizations", org(organizationId), "payAdjustments"),
        where("instructorId", "==", String(instructorId)), where("month", "==", String(month)),
      ));
      return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    },
  });
}

/** locationId: 지점 탭에서 넣은 조정이면 그 지점 (2026-12-02). 전 지점 합계에서 넣으면 칸을 두지 않는다. */
export async function addPayAdjustment(organizationId, { instructorId, month, amount, reason, locationId = "" }, { uid }) {
  const { addDoc, collection, getFirestore, serverTimestamp } = await load();
  const reference = await addDoc(collection(getFirestore(), "organizations", org(organizationId), "payAdjustments"), {
    organizationId: org(organizationId), instructorId: text(instructorId), month: text(month),
    amount: Math.round(Number(amount) || 0), reason: text(reason).slice(0, 100),
    ...(text(locationId) ? { locationId: text(locationId) } : {}),
    createdBy: String(uid), createdAt: serverTimestamp(),
  });
  return reference.id;
}

/** 취소 기록 -- 지우지 않는다 (2026-11-22 외부 검토 2차). 금액 · 사유 · 넣은 사람은 남고 계산에서만 빠진다. */
export async function cancelPayAdjustment(organizationId, adjustmentId, reason, { uid }) {
  const { doc, getFirestore, serverTimestamp, updateDoc } = await load();
  await updateDoc(doc(getFirestore(), "organizations", org(organizationId), "payAdjustments", String(adjustmentId)), {
    canceledBy: String(uid), canceledAt: serverTimestamp(), cancelReason: text(reason).slice(0, 100),
  });
}

export async function readPayMonth(organizationId, month) {
  const { doc, getDoc, getFirestore } = await load();
  const snapshot = await getDoc(doc(getFirestore(), "organizations", org(organizationId), "payMonths", String(month)));
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}

export async function readPayStatement(organizationId, instructorId, month) {
  const { doc, getDoc, getFirestore } = await load();
  const snapshot = await getDoc(doc(getFirestore(), "organizations", org(organizationId), "payStatements", payStatementId(instructorId, month)));
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}

/* 급여 확정은 서버 함수 closePayMonth 만 한다 (lib/firebase.js 의 fbClosePayMonth) -- 서버가 원자료로 다시 계산하고 회차 이력을 남긴다. */

/** 대표 · 총괄: 확정 되돌림 (사유). 회차 · 합계는 그대로 둔다 -- 규칙이 그 칸을 못 건드리게 막는다. */
export async function reopenPayMonth(organizationId, month, reason, { uid }) {
  const { doc, getFirestore, serverTimestamp, updateDoc } = await load();
  await updateDoc(doc(getFirestore(), "organizations", org(organizationId), "payMonths", String(month)), {
    status: "reopened", reopenReason: text(reason).slice(0, 200), updatedBy: String(uid), updatedAt: serverTimestamp(),
  });
}

/** 대표 · 총괄: 지급 완료 표시 (확정된 달에서만). */
export async function markPayMonthPaid(organizationId, month, { uid }) {
  const { doc, getFirestore, serverTimestamp, updateDoc } = await load();
  await updateDoc(doc(getFirestore(), "organizations", org(organizationId), "payMonths", String(month)), {
    status: "paid", paidBy: String(uid), paidAt: serverTimestamp(), updatedBy: String(uid), updatedAt: serverTimestamp(),
  });
}

/** 대표 · 총괄: 그 달 확정 회차 이력 (되돌려도 남는다). */
export function listPayCloseRuns(organizationId, month) {
  return readCollection({
    feature: "pay_close_runs",
    path: `organizations/${organizationId}/payCloseRuns?month=${month}`,
    read: async () => {
      const { collection, getDocs, getFirestore, query, where } = await load();
      const snapshot = await getDocs(query(collection(getFirestore(), "organizations", org(organizationId), "payCloseRuns"), where("month", "==", String(month))));
      return snapshot.docs.map((item) => /** @type {any} */ ({ id: item.id, ...item.data() })).sort((left, right) => Number(right.revision || 0) - Number(left.revision || 0));
    },
  });
}

export async function readPayTaxSettings(organizationId) {
  const { doc, getDoc, getFirestore } = await load();
  const snapshot = await getDoc(doc(getFirestore(), "organizations", org(organizationId), "payrollSettings", "tax"));
  return snapshot.exists() ? snapshot.data() : null;
}

export async function savePayTaxSettings(organizationId, noTaxIds, { uid }) {
  const { doc, getFirestore, serverTimestamp, setDoc } = await load();
  await setDoc(doc(getFirestore(), "organizations", org(organizationId), "payrollSettings", "tax"), {
    organizationId: org(organizationId), noTaxIds: [...new Set((noTaxIds || []).map(text).filter(Boolean))].slice(0, 200),
    updatedBy: String(uid), updatedAt: serverTimestamp(),
  });
}

/** 대표 · 총괄: 확정 때 남긴 그 달 강사별 명세. */
export function listPayStatements(organizationId, month) {
  return readCollection({
    feature: "pay_statements",
    path: `organizations/${organizationId}/payStatements?month=${month}`,
    read: async () => {
      const { collection, getDocs, getFirestore, query, where } = await load();
      const snapshot = await getDocs(query(collection(getFirestore(), "organizations", org(organizationId), "payStatements"), where("month", "==", String(month))));
      return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    },
  });
}

/* ── 정산 점검 (2026-11-22) ── 결과는 서버가 쓴다(payCheckNightly · runPayCheck · closePayMonth). 앱은 읽고, 확인함만 남긴다. */
export async function readPayCheck(organizationId, month) {
  const { doc, getDoc, getFirestore } = await load();
  const snapshot = await getDoc(doc(getFirestore(), "organizations", org(organizationId), "payChecks", String(month)));
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}

export function listPayCheckAcks(organizationId, month) {
  return readCollection({
    feature: "pay_check_acks",
    path: `organizations/${organizationId}/payCheckAcks?month=${month}`,
    read: async () => {
      const { collection, getDocs, getFirestore, query, where } = await load();
      const snapshot = await getDocs(query(collection(getFirestore(), "organizations", org(organizationId), "payCheckAcks"), where("month", "==", String(month))));
      return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    },
  });
}

/** 대표 · 총괄: 점검 항목 확인함 (사유). 그때의 내용(signature)을 함께 남겨, 내용이 바뀌면 다시 뜬다. */
export async function savePayCheckAck(organizationId, month, item, reason, { uid }) {
  const { collection, doc, getFirestore, serverTimestamp, writeBatch } = await load();
  const db = getFirestore();
  const key = text(item?.key);
  const data = {
    organizationId: org(organizationId), month: text(month), key, kind: text(item?.kind), signature: text(item?.signature),
    reason: text(reason).slice(0, 200), ackedBy: String(uid), ackedAt: serverTimestamp(),
  };
  /* 지금 상태(덮어씀) + 이력(덧붙이기만) 을 한 번에. 이력이 없으면 다시 확인할 때 이전 확인자 · 사유가 사라진다. */
  const batch = writeBatch(db);
  batch.set(doc(db, "organizations", org(organizationId), "payCheckAcks", `${text(month)}__${key.replaceAll("/", "_")}`), data);
  batch.set(doc(collection(db, "organizations", org(organizationId), "payCheckAckLog")), data);
  await batch.commit();
}

/* ── 강사별 확정 · 보류 (2026-12-02) ── 대표급만. 금액에는 영향 없음, 달 전체 확정은 서버 그대로. */
export function listPayReviews(organizationId, month) {
  return readCollection({
    feature: "pay_reviews",
    path: `organizations/${organizationId}/payReviews?month=${month}`,
    read: async () => {
      const { collection, getDocs, getFirestore, query, where } = await load();
      const snapshot = await getDocs(query(collection(getFirestore(), "organizations", org(organizationId), "payReviews"), where("month", "==", String(month))));
      return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    },
  });
}

/** status: confirmed · held · open(되돌림). 확정이면 그때의 실수령(net)을 함께 남긴다. */
export async function savePayReview(organizationId, { month, instructorId, status, reason = "", net = null }, { uid }) {
  const { doc, getFirestore, serverTimestamp, setDoc } = await load();
  const data = payReviewDoc({ organizationId: org(organizationId), month, instructorId, status, reason, net });
  await setDoc(doc(getFirestore(), "organizations", org(organizationId), "payReviews", payReviewId(month, instructorId)), {
    ...data, updatedBy: String(uid), updatedAt: serverTimestamp(),
  });
}

/* ── 강사 급여 계좌 (2026-12-02) ── 대표급만. 계좌번호는 로그 · 진단에 남기지 않는다. */
export function listPayAccounts(organizationId) {
  return readCollection({
    feature: "pay_accounts",
    path: `organizations/${organizationId}/payAccounts`,
    read: async () => {
      const { collection, getDocs, getFirestore } = await load();
      const snapshot = await getDocs(collection(getFirestore(), "organizations", org(organizationId), "payAccounts"));
      return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    },
  });
}

/** 셋 다 비우면 지운 것과 같다 (문서는 남고 칸만 빈다 -- 규칙이 지우기를 막는다). */
export async function savePayAccount(organizationId, instructorId, draft, { uid }) {
  const { doc, getFirestore, serverTimestamp, setDoc } = await load();
  await setDoc(doc(getFirestore(), "organizations", org(organizationId), "payAccounts", text(instructorId)), {
    organizationId: org(organizationId), instructorId: text(instructorId), ...normalizePayAccount(draft || {}),
    updatedBy: String(uid), updatedAt: serverTimestamp(),
  });
}

/* ── 급여명세서 (2026-12-05 대표 "확정 뒤 강사에게 급여명세서 보내기 · 강사가 모두 맞음 or 정정 요청") ──
   organizations/{센터}/payslips/{YYYY-MM}_{강사}. 모양 · 한도는 src/features/payroll/payslip.js, 알림은 서버 트리거(notifyPayslip). */

/** 대표 · 총괄: 그 달 보낸 명세서 전부. */
export function listPayslips(organizationId, month) {
  return readCollection({
    feature: "payslips",
    path: `organizations/${organizationId}/payslips?month=${month}`,
    read: async () => {
      const { collection, getDocs, getFirestore, query, where } = await load();
      const snapshot = await getDocs(query(collection(getFirestore(), "organizations", org(organizationId), "payslips"), where("month", "==", String(month))));
      return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    },
  });
}

/** 대표 · 총괄: 정정 요청 화면 -- 최근 몇 달 것을 한 번에 (month in [...], 10 개까지). */
export function listPayslipsForMonths(organizationId, months) {
  const keys = [...new Set((months || []).map(text).filter(Boolean))].slice(0, 10);
  return readCollection({
    feature: "payslips",
    path: `organizations/${organizationId}/payslips?months=${keys.join(",")}`,
    read: async () => {
      if (!keys.length) return [];
      const { collection, getDocs, getFirestore, query, where } = await load();
      const snapshot = await getDocs(query(collection(getFirestore(), "organizations", org(organizationId), "payslips"), where("month", "in", keys)));
      return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    },
  });
}

/** 강사: 내 명세서 한 장 (없으면 빈 목록 -- 읽기 모양을 목록으로 맞춘다). */
export function readMyPayslip(organizationId, instructorId, month) {
  return readCollection({
    feature: "payslips",
    path: `organizations/${organizationId}/payslips/${payslipId(month, instructorId)}`,
    read: async () => {
      const { doc, getDoc, getFirestore } = await load();
      const snapshot = await getDoc(doc(getFirestore(), "organizations", org(organizationId), "payslips", payslipId(month, instructorId)));
      return snapshot.exists() ? [{ id: snapshot.id, ...snapshot.data() }] : [];
    },
  });
}

/** 대표 · 총괄: 보내기 / 다시 보내기. revision = 이전 회차 + 1 (처음 1). 강사 답은 지워진다. */
export async function sendPayslip(organizationId, { month, instructorId, instructorName = "", slip, revision = 1 }, { uid }) {
  const { doc, getFirestore, serverTimestamp, setDoc } = await load();
  const data = payslipDoc({ organizationId: org(organizationId), month, instructorId, instructorName, slip, revision });
  await setDoc(doc(getFirestore(), "organizations", org(organizationId), "payslips", payslipId(month, instructorId)), {
    ...data, sentBy: String(uid), sentAt: serverTimestamp(),
  });
}

/** 강사: 모두 맞아요 / 정정 요청(사유). */
export async function respondPayslip(organizationId, { month, instructorId, status, reason = "" }) {
  const { doc, getFirestore, serverTimestamp, updateDoc } = await load();
  const answer = payslipResponse({ status, reason });
  await updateDoc(doc(getFirestore(), "organizations", org(organizationId), "payslips", payslipId(month, instructorId)), {
    ...answer, respondedAt: serverTimestamp(),
  });
}
