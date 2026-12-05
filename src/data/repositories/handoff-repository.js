/**
 * 회원 인계 번호 (2026-12-05 대표 "내 자료 넘기기 해 봤는데 안 됐음").
 *
 * 전에는 번호를 만들면 자료가 **이 폰 안(localStorage)에만** 저장됐다. 옛 Bolt 환경의 "공유 저장소" 를
 * 쓰려던 코드였는데 앱에는 그런 저장소가 없어(shim 이 거절), 다른 폰에서 번호를 넣으면 늘 "찾지 못했습니다" 였다.
 *
 * 이제 번호 자리에 Storage 파일 하나를 올린다: `handoffs/{번호 8자}/pack.json`.
 * - 올리기: 로그인한 사람, 처음 한 번만(덮어쓰기 없음), JSON · 20MB 까지. 올린 사람 uid 를 메타데이터에 남긴다.
 * - 받기: 로그인한 사람이 **번호를 알 때만** (목록 조회 불가), 만든 지 24시간 안.
 * - 지우기: 24시간 안에 번호를 아는 로그인한 사람 (받는 쪽이 적용한 뒤 지운다).
 * 규칙은 storage.rules, 테스트는 tests/rules 의 H 묶음이 이 코드를 그대로 돌린다.
 */

export const HANDOFF_TTL_HOURS = 24;
export const handoffPath = (code) => `handoffs/${code}/pack.json`;
export const isHandoffCode = (code) => /^[2-9A-HJ-NP-Z]{8}$/.test(String(code || ""));

export async function putHandoff(storage, uid, code, text) {
  if (!isHandoffCode(code)) throw Object.assign(new Error("bad handoff code"), { code: "handoff/bad-code" });
  const { ref, uploadBytes } = await import("firebase/storage");
  await uploadBytes(ref(storage, handoffPath(code)), new globalThis.TextEncoder().encode(String(text)), {
    contentType: "application/json",
    customMetadata: { from: String(uid) },
  });
  return { path: handoffPath(code) };
}

/** 없거나 지났으면 null. 그 밖의 실패(연결 등)는 던진다 -- 화면이 "번호 확인" 과 "연결 확인" 을 가른다. */
export async function getHandoff(storage, code) {
  if (!isHandoffCode(code)) return null;
  const { ref, getBytes } = await import("firebase/storage");
  try {
    return new globalThis.TextDecoder().decode(await getBytes(ref(storage, handoffPath(code))));
  } catch (error) {
    if (["storage/object-not-found", "storage/unauthorized"].includes(error?.code)) return null;
    throw error;
  }
}

export async function deleteHandoff(storage, code) {
  if (!isHandoffCode(code)) return;
  const { ref, deleteObject } = await import("firebase/storage");
  await deleteObject(ref(storage, handoffPath(code)));
}
