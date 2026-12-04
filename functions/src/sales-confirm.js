"use strict";

/**
 * 강사 개인매출 인센 확정 (2026-11-21 대표: "강사 입력 + FC · 대표 입력이 같아야 확정이 되는 구조").
 *
 * 확정은 이 서버 함수만 한다 -- 규칙은 salesMonths 의 confirmed 를 앱에 열지 않는다. 앱이 "같다" 고 말해도 서버가 두 쪽
 * 줄을 직접 읽어 다시 짝짓고(shared/sales-incentive.mjs 의 pairSalesEntries), 한 줄이라도 다르거나 빠지면 거절한다.
 * 거절할 때는 무엇이 몇 건 어긋났는지를 그 달 문서(lastCheck)에 남긴다 -- 강사도 자기 줄 중 어느 것이 걸렸는지 본다.
 *
 * 누가: 대표 · 총괄, 또는 그 강사가 맡은 지점 안인 FC매니저(규칙의 instructorInManagerScope 와 같은 판단).
 * **자기 매출은 자기가 확정하지 못한다** (대표가 강사로 수업해도) -- 두 사람이 맞춰 보는 구조다.
 *
 * ── FC 단독 확정 + 대표 알림 (2026-11-21 대표 결정) ──
 * FC 가 혼자 확정한다. 확정하는 순간 대표 · 총괄의 알림함(users/{uid}/inbox)에 한 줄이 간다 -- 누가 · 어느 강사 · 몇 월 ·
 * 얼마를 확정했는지. 확정한 본인에게는 보내지 않는다. 알림을 못 보내도 확정은 그대로다 (진단만 남긴다) -- 알림 때문에
 * 급여 확정이 막히면 안 된다. 회원 이름은 넣지 않는다 (강사 · FC 이름과 금액만).
 */

const text = (value) => String(value ?? "").trim();
const loadShared = () => import("../shared/sales-incentive.mjs");
/* 홈 지점 = 강사 관리의 첫 지점 -- 급여 명세와 같은 함수 (shared/pay-close.mjs). */
const loadHome = () => import("../shared/pay-close.mjs").then((module) => module.homeLocationOfMembership);
const MONTH = /^\d{4}-\d{2}$/;

class SalesConfirmError extends Error {
  constructor(httpsCode, reason, details = {}) {
    super(reason);
    this.httpsCode = httpsCode;
    this.reason = reason;
    this.details = details;
  }
}

/** 소속의 지점 (규칙의 scopedLocationsOf 와 같은 읽기). */
function scopedLocations(data) {
  const many = Array.isArray(data?.locationIds) ? data.locationIds.map(text).filter(Boolean) : [];
  if (many.length) return many;
  const one = text(data?.locationId);
  return one ? [one] : [];
}

/**
 * @param {{ firestore: any, membershipId: (org: string, uid: string) => string, isOwnerLevel: (membership: any) => boolean, now?: () => Date }} deps
 */
function createSalesConfirmService({ firestore, membershipId, isOwnerLevel, now = () => new Date(), log = () => {} }) {
  /** 대표 · 총괄 알림함에 확정 한 줄. 던지지 않는다 -- 보낸 수와 실패 코드를 돌려준다. */
  async function notifyOwners({ org, instructor, key, callerUid, caller, snapshot, at, shared }) {
    try {
      const members = await firestore.collection("memberships").where("organizationId", "==", org).get();
      const rows = members.docs.map((document) => document.data() || {});
      const nameOf = (uid, fallback) => text(rows.find((row) => text(row.userId) === uid)?.displayName) || fallback;
      const owners = rows.filter((row) => row.status === "active" && isOwnerLevel(row) && text(row.userId) && text(row.userId) !== text(callerUid));
      const id = `sales_${instructor}_${key}_${at.getTime()}`;
      const notice = shared.salesConfirmedNotice({
        confirmerName: nameOf(text(callerUid), caller?.role === "manager" ? "FC" : "관리자"),
        instructorName: nameOf(instructor, "강사"), month: key, snapshot,
      });
      let sent = 0;
      for (const owner of owners) {
        await firestore.collection("users").doc(text(owner.userId)).collection("inbox").doc(id).set({
          kind: shared.SALES_CONFIRMED_INBOX_KIND, organizationId: org, instructorId: instructor, month: key,
          confirmedBy: text(callerUid), title: notice.title, body: notice.body, createdAt: at,
        });
        sent += 1;
      }
      return { sent, errorCode: "" };
    } catch (error) {
      const errorCode = String(error?.code || "unknown");
      log("error", "sales_confirm_notice_failed", { feature: "sales_incentive", stage: "notify_owner", errorDomain: "firestore", errorCode, organizationId: org, month: key, correlationId: instructor.slice(-8) });
      return { sent: 0, errorCode };
    }
  }

  async function authorize(organizationId, callerUid, instructorId) {
    if (!callerUid) throw new SalesConfirmError("unauthenticated", "unauthenticated");
    if (callerUid === instructorId) throw new SalesConfirmError("permission-denied", "own_sales");
    const [mine, target] = await Promise.all([
      firestore.collection("memberships").doc(membershipId(organizationId, callerUid)).get(),
      firestore.collection("memberships").doc(membershipId(organizationId, instructorId)).get(),
    ]);
    const membership = mine.exists ? mine.data() : null;
    if (!membership || membership.status !== "active") throw new SalesConfirmError("permission-denied", "not_member");
    if (isOwnerLevel(membership)) return membership;
    if (membership.role !== "manager") throw new SalesConfirmError("permission-denied", "not_confirmer");
    const myLocations = scopedLocations(membership);
    if (!myLocations.length) return membership;
    if (!target.exists) throw new SalesConfirmError("permission-denied", "instructor_unknown");
    const theirs = scopedLocations(target.data());
    if (theirs.length && !theirs.some((location) => myLocations.includes(location))) throw new SalesConfirmError("permission-denied", "out_of_scope");
    return membership;
  }


  /**
   * @returns {Promise<{ status: "confirmed", snapshot: any, counts: any } >}
   */
  async function confirm({ callerUid, organizationId, instructorId, month }) {
    const shared = await loadShared();
    const homeOf = await loadHome();
    const org = text(organizationId);
    const instructor = text(instructorId);
    const key = text(month);
    if (!org || !instructor || org.includes("/") || instructor.includes("/") || !MONTH.test(key)) throw new SalesConfirmError("invalid-argument", "target_required");
    const caller = await authorize(org, callerUid, instructor);

    const monthRef = firestore.doc(`organizations/${org}/salesMonths/${instructor}_${key}`);
    const entriesQuery = (month) => firestore.collection(`organizations/${org}/salesEntries`).where("instructorId", "==", instructor).where("month", "==", month);
    const rowsOf = (snapshot) => snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
    const at = now();
    /* 읽기 · 대조 · 확정을 한 트랜잭션으로 (2026-11-22 검토 지적: 읽은 뒤 저장 사이에 강사 장부가 바뀌어도 이전 금액으로 확정됐다).
       트랜잭션 안에서 읽은 줄이 바뀌면 Firestore 가 처음부터 다시 돌리거나 실패시킨다. */
    const outcome = await firestore.runTransaction(async (tx) => {
      const monthSnapshot = await tx.get(monthRef);
      const current = monthSnapshot.exists ? monthSnapshot.data() : null;
      if (current?.status === "confirmed") return { kind: "already_confirmed" };
      const entries = rowsOf(await tx.get(entriesQuery(key)));
      /* 홈 지점 (2026-12-04 지점마다 확정): 지점 칸이 빈 줄(예전 줄 · 옛 앱)은 강사 관리의 첫 지점으로 본다 -- 화면과 같은 함수. */
      const targetMembership = await tx.get(firestore.collection("memberships").doc(membershipId(org, instructor)));
      const homeLocationId = homeOf(targetMembership.exists ? targetMembership.data() : null);
      /* 명부 이름 (2026-12-02): 이름만 쓴 줄과 명부에서 고른 줄을 화면과 같게 짝짓는다 (shared.pairSalesEntries 4번). 줄이 가리키는 회원만 읽는다. */
      const clientIds = [...new Set(entries.map((entry) => text(entry.clientId)).filter((id) => id && !id.includes("/")))];
      const clientDocs = clientIds.length ? await tx.getAll(...clientIds.map((id) => firestore.doc(`organizations/${org}/clients/${id}`))) : [];
      const clientNames = new Map(clientDocs.filter((document) => document.exists).map((document) => [document.id, text(document.data()?.name)]));
      const { pairs, counts, canConfirm } = shared.pairSalesEntries(entries, { nameOf: (id) => clientNames.get(text(id)) || "", homeLocationId });
      if (!canConfirm) return { kind: "sides_differ", current, pairs, counts };
      /* 그룹은 FC 반반 매출이 없다 -- 화면 · 규칙이 막지만 예전에 넣은 줄 · 옛 앱이 남았을 수 있다. */
      const halfGroups = entries.filter((entry) => shared.entryProblems(entry).includes("share_not_for_group"));
      if (halfGroups.length) return { kind: "group_half_share", count: halfGroups.length };
      /* 환수 계산: 환불이 가리키는 달부터 지난달까지 (그 사이 달의 환불까지 -- shared.refundRangeMonths). 강사 쪽만 -- 확정된 달은 두 쪽이 같다. */
      const mine = entries.filter((entry) => entry.side === shared.SALES_SIDE.INSTRUCTOR);
      const prior = [];
      for (const month of shared.refundRangeMonths(mine, key)) {
        prior.push(...rowsOf(await tx.get(entriesQuery(month))).filter((entry) => entry.side === shared.SALES_SIDE.INSTRUCTOR));
      }
      const statement = shared.monthStatementByBranch({ entries: [...mine, ...prior], month: key, homeLocationId });
      const snapshot = shared.confirmSnapshot(statement, mine.length);
      tx.set(monthRef, {
        organizationId: org, instructorId: instructor, month: key, status: "confirmed",
        confirmedBy: text(callerUid), confirmedAt: at, snapshot,
        lastCheck: { checkedAt: at, checkedBy: text(callerUid), agreed: counts[shared.PAIR.AGREED] || 0, differs: 0, instructorOnly: 0, officeOnly: 0, instructorEntryIds: [], officeEntryIds: [] },
        updatedBy: text(callerUid), updatedAt: at,
      }, { merge: true });
      return { kind: "confirmed", snapshot, counts };
    });
    if (outcome.kind === "already_confirmed") throw new SalesConfirmError("failed-precondition", "already_confirmed");
    if (outcome.kind === "group_half_share") throw new SalesConfirmError("failed-precondition", "group_half_share", { count: outcome.count });
    if (outcome.kind === "sides_differ") {
      const { pairs, counts, current } = outcome;
      /* 무엇이 어긋났는지 남긴다. 줄 id 만 -- 금액 · 회원은 이미 각 줄에 있고, 강사는 자기 줄 id 로 어느 것이 걸렸는지 안다. */
      const mismatched = pairs.filter((pair) => pair.code !== shared.PAIR.AGREED);
      await monthRef.set({
        organizationId: org, instructorId: instructor, month: key,
        status: current?.status || "submitted",
        lastCheck: {
          checkedAt: at, checkedBy: text(callerUid), agreed: counts[shared.PAIR.AGREED] || 0,
          differs: counts[shared.PAIR.DIFFERS] || 0, instructorOnly: counts[shared.PAIR.INSTRUCTOR_ONLY] || 0, officeOnly: counts[shared.PAIR.OFFICE_ONLY] || 0,
          instructorEntryIds: mismatched.map((pair) => text(pair.instructor?.id)).filter(Boolean).slice(0, 200),
          officeEntryIds: mismatched.map((pair) => text(pair.office?.id)).filter(Boolean).slice(0, 200),
        },
        updatedBy: text(callerUid), updatedAt: at,
      }, { merge: true });
      throw new SalesConfirmError("failed-precondition", "sides_differ", counts);
    }
    const { snapshot, counts } = outcome;
    const notified = await notifyOwners({ org, instructor, key, callerUid, caller, snapshot, at, shared });
    return { status: "confirmed", snapshot, counts, notified };
  }

  return { confirm };
}

module.exports = { createSalesConfirmService, SalesConfirmError };
