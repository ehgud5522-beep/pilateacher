/**
 * 웨이프리 설치 홍보 설정 읽고 쓰기 (대표 웹). **판정은 `functions/shared/weighfree-promo.mjs`.**
 *
 * 문서 하나: organizations/{센터}/memberNotices/weighfree. 규칙이 대표 · 총괄의 직접 쓰기만 연다
 * (지점 관리자 · 강사 · 회원은 거절). 저장하면 그 센터의 모든 지점 회원 앱에 바로 적용된다.
 */

import { WEIGHFREE_PROMO_DOC_ID, weighFreePromoError } from "../../../functions/shared/weighfree-promo.mjs";

export { WEIGHFREE_ERROR_TEXT, weighFreePromoError } from "../../../functions/shared/weighfree-promo.mjs";

const text = (value) => String(value ?? "").trim();

export const weighFreePromoPath = (organizationId) => `organizations/${text(organizationId)}/memberNotices/${WEIGHFREE_PROMO_DOC_ID}`;

/** 처음 상태. 꺼짐 · 빈 링크. 문서가 없을 때도 화면은 이것으로 그린다. */
export const WEIGHFREE_DEFAULT = Object.freeze({ enabled: false, androidUrl: "", iosUrl: "" });

export function createFirestoreWeighFreeStore() {
  const load = () => import("firebase/firestore");
  return {
    read: async (path) => {
      const { doc, getDoc, getFirestore } = await load();
      const snapshot = await getDoc(doc(getFirestore(), path));
      return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
    },
    write: async (path, value) => {
      const { doc, getFirestore, serverTimestamp, setDoc } = await load();
      const { getAuth } = await import("firebase/auth");
      await setDoc(doc(getFirestore(), path), {
        ...value, updatedAt: serverTimestamp(), updatedBy: getAuth().currentUser?.uid || "",
      });
    },
  };
}

export async function readWeighFreePromoSetting(organizationId, { store = createFirestoreWeighFreeStore() } = {}) {
  if (!text(organizationId)) throw new Error("Missing organizationId");
  /** @type {any} */
  const found = await store.read(weighFreePromoPath(organizationId));
  return found
    ? { enabled: found.enabled === true, androidUrl: text(found.androidUrl), iosUrl: text(found.iosUrl) }
    : { ...WEIGHFREE_DEFAULT };
}

/** 저장 전에 화면이 먼저 본다. 규칙이 다시 본다. 거절은 code 를 가진 오류. */
export async function saveWeighFreePromoSetting(organizationId, value, { store = createFirestoreWeighFreeStore() } = {}) {
  if (!text(organizationId)) throw new Error("Missing organizationId");
  const clean = {
    organizationId: text(organizationId),
    enabled: value?.enabled === true,
    androidUrl: text(value?.androidUrl),
    iosUrl: text(value?.iosUrl),
  };
  const refused = weighFreePromoError(clean);
  if (refused) throw Object.assign(new Error(refused), { code: refused });
  await store.write(weighFreePromoPath(organizationId), clean);
  return clean;
}
