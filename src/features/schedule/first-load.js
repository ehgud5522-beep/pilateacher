/**
 * 처음 불러오는 중인가 (2026-12-06 대표: "앱 업데이트하고 나면 스케줄이나 회원 불러오는 데
 * 시간이 걸리는데 없다고 하지 말고 불러오는 중으로, 오해 없게").
 *
 * 센터 소속이면 회원 명부와 일정은 서버에서 온다. 시작 화면이 걷힌 뒤 몇 초 동안 목록이
 * 비어 있고, 그 사이 "등록한 회원이 없습니다" · "등록된 수업이 없습니다" 가 뜨면 강사는
 * 데이터가 날아갔다고 읽는다. 그 몇 초는 빈 것이 아니라 아직 안 온 것이다.
 *
 * 끝이 있어야 한다. 받기가 멈춰 영영 "불러오는 중" 이면 그것도 거짓이다 -- 실패는
 * 실패로(rosterError · 동기화 상태 줄), 너무 오래면(expired) 원래의 빈 화면으로 돌아간다.
 * 순수 함수다.
 */

/** 이만큼 지나도 안 오면 "불러오는 중" 을 거둔다. */
export const FIRST_LOAD_MAX_MS = 25000;

/** 센터 회원 명부를 처음 읽는 중인가. 읽었거나(loadedAt) 실패했으면(error) 아니다. */
export function rosterFirstLoading({ organizationMode = false, loadedAt = null, error = "", expired = false } = {}) {
  if (!organizationMode || expired) return false;
  return !loadedAt && !error;
}

/** 서버 일정을 처음 받는 중인가. 명부를 읽어야 일정을 그릴 수 있으니 명부가 먼저다. */
export function scheduleFirstLoading({ organizationMode = false, rosterLoading = false, sync = null, expired = false } = {}) {
  if (!organizationMode || expired) return false;
  if (rosterLoading) return true;
  const state = String(sync?.state || "");
  if (state === "idle") return true;
  if (state === "listening" && (sync?.received === null || sync?.received === undefined)) return true;
  return false;
}
