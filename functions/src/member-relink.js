"use strict";

/**
 * 막힌 회원 앱 연결을 다시 묻게 한다 (2026-11-29, 대표: "회원 로그인이 안 됨 -- 필라티쳐에서 삭제된 회원").
 *
 * 회원을 지우거나 대표가 끊으면 memberLinks/{uid} 가 rejected 로 남는다. 깔려 있는 보니따(1.1.7 까지)는 rejected 를
 * 다시 묻지 않는다 -- 센터가 같은 번호로 다시 등록해도 회원은 들어오지 못한다. 앱을 다시 내기 전에도 풀리도록,
 * 센터가 그 번호의 회원 문서를 만들거나 고치면 그 번호의 rejected 연결을 not_found 로 바꾼다. not_found 는 깔린 앱도
 * 열 때마다 다시 묻는 상태다(member/src/link-result.js RECHECK).
 *
 * 다시 물었을 때 **대표가 직접 끊은 회원 문서는 다시 잇지 않는다**(member-link.js eligibleAfterUnlink).
 *
 * 이름 · 번호는 로그에 남기지 않는다. 던지지 않는다 -- 회원 데이터 다시 만들기를 막으면 안 된다.
 */

const text = (value) => String(value ?? "").trim();

/**
 * @param {any} firestore Admin SDK
 * @param {{ phone: string, clientUserId?: string, at?: Date }} input
 * @param {{ log?: any }} [options]
 * @returns {Promise<{ reopened: number, errorCode?: string }>}
 */
async function reopenRejectedLinks(firestore, input, options = {}) {
  const phone = text(input?.phone);
  /* 이미 누군가와 이어진 회원 문서는 건드릴 일이 없다. */
  if (!phone || text(input?.clientUserId)) return { reopened: 0 };
  const at = input?.at instanceof Date ? input.at : new Date();
  try {
    const page = await firestore.collection("memberLinks")
      .where("phone", "==", phone).where("status", "==", "rejected").get();
    if (page.empty) return { reopened: 0 };
    const batch = firestore.batch();
    for (const snapshot of page.docs) {
      batch.set(snapshot.ref, { status: "not_found", reopenedAt: at }, { merge: true });
    }
    await batch.commit();
    return { reopened: page.size };
  } catch (error) {
    const errorCode = text(error?.code) || "unknown";
    options.log?.warn?.("member_link_reopen_failed", {
      feature: "member_link", stage: "reopen_rejected", errorDomain: "firestore", errorCode, message: text(error?.message).slice(0, 200),
    });
    return { reopened: 0, errorCode };
  }
}

module.exports = { reopenRejectedLinks };
