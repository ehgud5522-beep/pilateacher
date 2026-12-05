/**
 * 그룹 급여 입력칸에 세울 강사 (2026-12-02 대표: "노난영 강사가 반송 · 대원 두 군데서 수업하는데 그룹수업 입력칸이 반송점밖에 없음,
 * 여러 군데서 대강 뛰는 강사가 많음").
 *
 * 강사는 소속 지점이 하나다(회원 보기 · 일정이 그 지점에 묶인다) -- 소속을 늘리면 그 강사가 다른 지점 회원까지 보게 된다.
 * 그래서 소속은 그대로 두고 **그룹 급여 칸만** 지점을 넘는다:
 *   1. 이 지점 소속 강사 (전처럼)
 *   2. 이 달 이 지점에 이미 저장된 강사
 *   3. 지난달 이 지점에 저장된 강사 -- 대강을 매달 다시 고르지 않게. 한 달 안 쓰면 다음 달부터는 안 나온다
 *   4. 이번에 [다른 지점 강사 추가] 로 고른 강사
 * 순서: 소속 강사 → 그 밖(이름순). addable 은 아직 목록에 없는 활성 강사.
 */
import { scopedLocationIds } from "../../data/repositories/location-repository.js";

const text = (value) => String(value ?? "").trim();
/* 총괄매니저도 수업을 한다 (2026-12-04 대표: 주은 부원장을 급여 정산 때문에 잠깐 총괄로 두었더니 토월점 그룹 급여 칸이 사라짐).
   권한이 강사 · 총괄매니저인 활성 소속이면 칸에 선다. 서버(functions/src/group-payroll.js GROUP_PAYROLL_ROLES)와 같은 목록. */
export const GROUP_PAYROLL_ROLES = Object.freeze(["instructor", "area_manager"]);
/* 부원장은 권한과 상관없이 선다 (2026-12-05 대표 "그룹 급여 정산에 부원장 아직도 안 나옴").
   부원장 표시(isDeputyDirector)는 강사 관리에서 권한과 따로 붙는다 -- FC매니저 권한의 부원장은 위 목록에 없어 칸에도,
   [다른 지점 강사 추가] 에도 없었다. 대표 계정은 빼고. 서버(functions/src/group-payroll.js teaches)와 같은 판정. */
export const teachesGroup = (person) => person?.status === "active"
  && (GROUP_PAYROLL_ROLES.includes(person?.role) || (person?.isDeputyDirector === true && person?.role !== "owner"));
const activeInstructor = teachesGroup;

export function groupPayrollPeople({ instructors = [], locationId, storedIds = [], carriedIds = [], addedIds = [] }) {
  const byId = new Map(instructors.filter((person) => text(person?.userId)).map((person) => [text(person.userId), person]));
  const home = instructors.filter((person) => activeInstructor(person) && scopedLocationIds(person).includes(locationId))
    .map((person) => ({ ...person, home: true }));
  const listed = new Set(home.map((person) => text(person.userId)));
  const others = [];
  const push = (id, { needActive }) => {
    const key = text(id);
    if (!key || listed.has(key)) return;
    const person = byId.get(key);
    /* 저장된 줄은 퇴사자라도 보인다(그 달 급여). 지난달 · 추가는 활성 강사만. */
    if (needActive && !activeInstructor(person)) return;
    listed.add(key);
    others.push({ ...(person || { userId: key }), userId: key, home: false });
  };
  storedIds.forEach((id) => push(id, { needActive: false }));
  carriedIds.forEach((id) => push(id, { needActive: true }));
  addedIds.forEach((id) => push(id, { needActive: true }));
  others.sort((left, right) => String(left.displayName || left.userId).localeCompare(String(right.displayName || right.userId), "ko"));
  const addable = instructors.filter((person) => activeInstructor(person) && !listed.has(text(person.userId)))
    .sort((left, right) => String(left.displayName || left.userId).localeCompare(String(right.displayName || right.userId), "ko"));
  return { people: [...home, ...others], addable };
}
