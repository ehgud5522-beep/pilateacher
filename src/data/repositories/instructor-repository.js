/**
 * 조직의 강사 목록.
 *
 * ── 왜 memberships 를 읽는가 ──
 * "이 센터의 강사"를 적어 둔 곳은 memberships 말고 없다. 역할이 거기 있고,
 * 접근 판정도 거기서 나온다. 강사 명단을 따로 두면 둘이 어긋나는 날이 오고,
 * 그때 화면의 명단과 실제 권한이 다른 사람을 가리킨다.
 *
 * ── 규칙은 바꾸지 않았다 ──
 * memberships 의 read 규칙은
 *   resource.data.userId == request.auth.uid
 *   || hasRole(resource.data.organizationId, ["owner", "manager"])
 * 인데, 아래 쿼리는 organizationId 를 걸어 두 번째 가지를 증명한다. 그래서
 * 대표·매니저에게는 통과하고 강사에게는 거부된다 — 발급 화면이 대표·매니저
 * 전용이므로 그대로 맞는 경계다. 에뮬레이터로 확인했고 테스트로 고정했다.
 *
 * list 는 쿼리가 보장하는 것으로 평가된다. organizationId 필터를 빼면
 * "Property organizationId is undefined" 로 쿼리 전체가 거부된다 --
 * firestore.foundation.rules 머리말의 B 항목이 그 이야기다.
 */

import {
  COLLECTIONS, DISPLAY_NAME_BY, MEMBERSHIP_STATUS, MEMBERSHIP_TITLE, ROLES,
  displayNameSetByOwner,
} from "../schema/constants.js";
import { paths } from "../schema/paths.js";
import { AUDIT_ACTION, auditEntry, auditLogId } from "./audit-repository.js";
import { readCollection } from "./repository-read.js";

/**
 * @typedef {object} InstructorStore
 * @property {(organizationId: string, role: string) => Promise<Array<any>>} listByRole
 */

/**
 * 같은 Firestore 구현이 둘 다 들고 있지만 타입은 나눠 둔다. 읽는 목적이 다르고
 * (맡길 수 있는 강사 / 이 센터에 있었던 사람들), 가짜 저장소를 쓰는 테스트가
 * 쓰지도 않는 쪽까지 채우게 할 이유가 없다.
 *
 * @typedef {object} MembershipDirectoryStore
 * @property {(organizationId: string) => Promise<Array<any>>} listByOrganization
 */

const requiredText = (value, label) => {
  const text = String(value ?? "").trim();
  if (!text) throw new Error(`Missing ${label}`);
  return text;
};

/**
 * Firestore 를 읽는 기본 구현. 세 조건 모두 동등 비교라 복합 인덱스가 필요
 * 없다 — 정렬이나 범위를 더하는 순간 필요해지므로 이름순 정렬은 아래에서
 * 클라이언트가 한다.
 */
export function createFirestoreInstructorStore() {
  return {
    listByRole: async (organizationId, role) => {
      const { collection, getDocs, getFirestore, query, where } = await import("firebase/firestore");
      const snapshot = await getDocs(query(
        collection(getFirestore(), COLLECTIONS.MEMBERSHIPS),
        where("organizationId", "==", organizationId),
        where("role", "==", role),
        where("status", "==", MEMBERSHIP_STATUS.ACTIVE),
      ));
      return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
    },
    /* 역할도 상태도 걸지 않는다. 강사 관리 화면은 퇴사자까지 봐야 하고, 급여
       화면은 퇴사한 강사의 이름도 붙일 수 있어야 한다 -- 지난달 급여 줄이 uid
       로 떨어지면 누구 것인지 화면이 말하지 못한다.

       organizationId 하나만 건다. 규칙의 read 가 resource.data.organizationId 를
       보므로 이 필터가 없으면 쿼리 전체가 거부된다 -- 머리말의 class B. 동등
       하나뿐이라 복합 인덱스도 필요 없다. */
    listByOrganization: async (organizationId) => {
      const { collection, getDocs, getFirestore, query, where } = await import("firebase/firestore");
      const snapshot = await getDocs(query(
        collection(getFirestore(), COLLECTIONS.MEMBERSHIPS),
        where("organizationId", "==", organizationId),
      ));
      return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
    },
  };
}

const byName = (left, right) =>
  String(left.displayName || left.userId || "").localeCompare(String(right.displayName || right.userId || ""), "ko");

/**
 * 활성 강사만, 이름순으로. 이름이 없으면 userId 를 그대로 보여준다 -- 목록에서
 * 빼면 그 강사에게 회원권을 발급할 길이 사라지는데, 화면에는 그 강사가 없는
 * 것처럼만 보인다.
 *
 * displayName 은 membership 문서가 들고 있으면 쓴다. 없으면 화면이 userId 를
 * 보여주게 두고, 이름을 채우는 일은 별도 작업으로 둔다 -- users/{uid} 를
 * 강사 수만큼 더 읽는 것은 이 화면이 감당할 비용이 아니다.
 *
 * @param {string} organizationId
 * @param {{ store?: InstructorStore, role?: string }} [options]
 */
export async function listInstructors(organizationId, options = {}) {
  const { store = createFirestoreInstructorStore(), role = ROLES.INSTRUCTOR } = options;
  const organization = requiredText(organizationId, "organizationId");
  // 조회 실패는 빈 목록이 아니라 RepositoryReadError 로 나간다 -- repository-read.js 참고.
  const found = await readCollection({
    feature: "instructor_directory",
    path: `${COLLECTIONS.MEMBERSHIPS}?organizationId=${organization}&role=${role}`,
    read: () => store.listByRole(organization, role),
  });
  return found
    .map((membership) => ({
      ...membership,
      userId: String(membership.userId || ""),
      displayName: String(membership.displayName || ""),
    }))
    .filter((membership) => membership.userId)
    .sort(byName);
}

/**
 * 이 센터의 사람 전부. 퇴사자도 포함한다.
 *
 * listInstructors 와 목적이 다르다. 그쪽은 "지금 회원권을 맡길 수 있는 강사"라
 * 활성 강사만 돌려주고, 이쪽은 "이 센터에 있었던 사람들"이라 아무것도 거르지
 * 않는다. 강사 관리 화면이 퇴사자를 아래에 흐리게 보여주고, 급여 화면이 퇴사한
 * 강사의 이름을 붙이는 데 쓴다.
 *
 * 정렬은 재직이 먼저, 그 안에서 이름순이다. 퇴사자가 이름순으로 섞이면 대표가
 * 지금 일하는 사람을 찾는 데 목록을 훑어야 한다.
 *
 * @param {string} organizationId
 * @param {{ store?: MembershipDirectoryStore }} [options]
 */
export async function listMemberships(organizationId, options = {}) {
  const { store = createFirestoreInstructorStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  // 조회 실패는 빈 목록이 아니라 RepositoryReadError 로 나간다 -- repository-read.js 참고.
  const found = await readCollection({
    feature: "membership_directory",
    path: `${COLLECTIONS.MEMBERSHIPS}?organizationId=${organization}`,
    read: () => store.listByOrganization(organization),
  });
  return found
    .map((membership) => ({
      ...membership,
      userId: String(membership.userId || ""),
      displayName: String(membership.displayName || ""),
    }))
    .filter((membership) => membership.userId)
    .sort((left, right) => {
      const rank = (item) => (item.status === MEMBERSHIP_STATUS.ACTIVE ? 0 : 1);
      if (rank(left) !== rank(right)) return rank(left) - rank(right);
      return byName(left, right);
    });
}

/** 지금 이 센터에서 일하는 사람인가. 화면이 목록을 두 덩이로 가르는 데 쓴다. */
export const isActiveMembership = (membership) => membership?.status === MEMBERSHIP_STATUS.ACTIVE;

/* ── 강사를 붙이고 · 고치고 · 내보낸다 ─────────────────────────────────────

   흐름은 이렇다. 강사가 앱에 로그인하고, 대표에게 가입한 이메일을 알려주고,
   대표가 그 이메일로 uid 를 찾아 소속을 만든다.

   uid 를 주고받게 하지 않는다. 28자를 옮겨 적으면 오타가 나고, 틀리면 조용히
   매칭되지 않는다 -- 아무 일도 안 일어난 화면과 잘못 붙은 화면이 똑같이 생겼다.
   이메일은 이미 서로 아는 값이고, 틀리면 "그 이메일로 가입한 계정이 없습니다"로
   크게 실패한다. 조회는 Functions 가 한다 (functions/src/member-lookup.js) --
   Auth 는 클라이언트에서 이메일로 사용자를 찾을 수 없다.

   ── 급여를 움직이는 두 필드는 여기 없다 ──
   fullRoomRate 와 isDeputyDirector 는 아래 각자의 문으로만 들어온다. 그 문들은
   rateHistory 와 감사 항목을 같은 배치에 요구한다. 추가할 때 함께 받으면 이력
   없이 단가가 정해지는 길이 하나 생기고, 그 길로 들어온 금액은 "언제부터 이
   금액이었나"를 답하지 못한다.

   ── 퇴사해도 기록은 남는다 ──
   status 를 revoked 로 내릴 뿐 문서를 지우지 않는다. 원장은 append-only 이고 각
   항목이 그때의 instructorId 를 들고 있어, 그 사람이 한 수업과 받은 급여는 그대로
   남는다. 소속 문서가 사라지면 그 이름을 붙일 곳이 없어질 뿐이다.
   ────────────────────────────────────────────────────────────────────────── */

/** 화면이 고르게 할 직함. 규칙의 membershipProfileWellFormed() 와 같아야 한다. */
const TITLES = new Set(/** @type {Array<string>} */ (Object.values(MEMBERSHIP_TITLE)));

const requiredTitle = (value) => {
  const title = String(value ?? "").trim();
  if (!TITLES.has(title)) throw new Error("Invalid title");
  return title;
};

/** 이름은 목록에서 이 사람을 고르는 유일한 단서다. 비우면 uid 로 되돌아간다. */
const requiredDisplayName = (value) => {
  const name = requiredText(value, "displayName");
  if (name.length > 60) throw new Error("Invalid displayName");
  return name;
};

/**
 * 강사를 센터에 붙인다. 대표만.
 *
 * 소속 문서와 감사 항목을 한 배치로 쓴다. 따로 쓰면 기록 없이 붙은 사람이
 * 생기고, 감사 로그에서 그것은 "붙지 않은 사람"과 구별되지 않는다.
 *
 * 문서 id 는 조직-사용자 쌍이라 같은 사람을 두 번 붙일 수 없다. 두 번째는 create
 * 가 아니라 update 가 되고, 규칙의 update 문 어느 것도 role 과 status 를 함께
 * 받지 않으므로 거부된다 -- 세지 않고 구조로 막는 것이라 놓칠 수가 없다.
 *
 * @param {string} organizationId
 * @param {{
 *   userId: string, displayName: string, title?: string, locationId?: string,
 *   locationIds?: Array<string>,
 *   role?: string, createdBy: string, actorRole: string,
 * }} input
 * @param {{ store?: InstructorRateStore }} [options]
 */
export async function addMembership(organizationId, input, options = {}) {
  const { store = createFirestoreInstructorRateStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const userId = requiredText(input?.userId, "userId");
  const createdBy = requiredText(input?.createdBy, "createdBy");
  /* 자기 자신을 붙이지 못한다. 규칙도 막지만 permission-denied 한 줄로는 무엇이
     문제인지 알 수 없다 -- isDeputyDirector 문과 같은 이유다. */
  if (userId === createdBy) throw new Error("Invalid userId");

  const displayName = requiredDisplayName(input?.displayName);
  const title = requiredTitle(input?.title ?? MEMBERSHIP_TITLE.INSTRUCTOR);
  /* 역할은 언제나 instructor 다. 팀장도 점장도 부원장도 수업료를 받는 강사이고,
     그들을 다른 role 로 두면 규칙의 모든 hasRole 목록을 손봐야 한다 -- 하나라도
     빠뜨리면 그 사람이 조용히 아무것도 읽지 못한다. 직함은 title 이 들고 간다. */
  const role = String(input?.role ?? ROLES.INSTRUCTOR).trim() || ROLES.INSTRUCTOR;
  /* FC매니저(manager)는 예외다 (2026-09-23). 수업하지 않고 상담·계약을 받으며,
     강사 목록에 섞이면 담당 강사로 골라지고 급여가 붙는다. 그래서 role 로 가른다.
     대표는 앱에서 세우지 않는다 -- 되돌리는 문이 없다. */
  if (!/** @type {string[]} */ ([ROLES.INSTRUCTOR, ROLES.MANAGER]).includes(role)) throw new Error("Invalid role");

  const membershipPath = paths.orgMembership(organization, userId);
  const stampedAt = await store.serverTimestamp();

  const membership = {
    organizationId: organization,
    userId,
    role,
    status: MEMBERSHIP_STATUS.ACTIVE,
    displayName,
    /* 붙일 때부터 **대표가 정한 이름**이다. 표시가 없으면 그 강사가 앱을 처음
       여는 순간 로그인 계정 이름으로 덮어써진다 -- 추가 화면에서 이름을 적는
       일 자체가 무의미해진다. */
    displayNameBy: DISPLAY_NAME_BY.OWNER,
    title,
    createdAt: stampedAt,
    createdBy,
  };
  // 지점은 선택이다. 아직 지점을 나누지 않은 센터가 있고, 빈 문자열을 넣으면
  // 규칙이 거부한다 -- 없는 것은 없다고 둔다.
  const locationId = String(input?.locationId ?? "").trim();
  if (locationId) membership.locationId = locationId;
  /* 맡은 지점들. FC매니저만 온다 (2026-10-26). 빈 목록은 쓰지 않는다 --
     없는 것은 없다고 둔다. */
  const locationIds = Array.isArray(input?.locationIds)
    ? [...new Set(input.locationIds.map((item) => String(item ?? "").trim()).filter(Boolean))]
    : [];
  if (locationIds.length) membership.locationIds = locationIds;

  const audit = auditEntry(organization, {
    action: AUDIT_ACTION.MEMBER_ADDED,
    actorId: createdBy,
    actorRole: requiredText(input?.actorRole, "actorRole"),
    targetId: userId,
    title,
    locationId,
    stampedAt,
  });

  await store.commit([
    { path: membershipPath, data: membership },
    { path: paths.auditLog(auditLogId(AUDIT_ACTION.MEMBER_ADDED, userId, "")), data: audit },
  ]);
  return { userId, membership, audit };
}

/**
 * 이름 · 직함 · 지점을 고친다. 대표만.
 *
 * 셋을 한 쓰기로 보낸다. 규칙의 문도 이 셋을 함께 받는다 -- 나눠 보내면 중간에
 * 실패했을 때 화면이 보여 준 것과 저장된 것이 달라진다.
 *
 * @param {string} organizationId
 * @param {string} userId
 * @param {{
 *   displayName: string, title: string, locationId?: string, locationIds?: Array<string>,
 *   changedBy: string, actorRole: string,
 * }} input
 * @param {{ store?: InstructorRateStore }} [options]
 */
export async function setMembershipProfile(organizationId, userId, input, options = {}) {
  const { store = createFirestoreInstructorRateStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const target = requiredText(userId, "userId");
  const changedBy = requiredText(input?.changedBy, "changedBy");
  const displayName = requiredDisplayName(input?.displayName);
  const title = requiredTitle(input?.title);
  const locationId = String(input?.locationId ?? "").trim();
  /* 맡은 지점들. **FC매니저만 둘 이상이다** (2026-10-26 대표 결정).
     부르는 쪽이 보내지 않으면 건드리지 않는다 -- undefined 를 쓰면 이미
     저장된 목록이 지워진다. */
  const locationIds = Array.isArray(input?.locationIds)
    ? [...new Set(input.locationIds.map((item) => String(item ?? "").trim()).filter(Boolean))]
    : null;

  const stampedAt = await store.serverTimestamp();
  /* 지점을 비우는 일은 이 화면이 하지 않는다. 규칙이 빈 문자열을 거부하므로
     보내면 통째로 실패하고, 화면에는 "저장하지 못했다"만 남는다. */
  /* **누가 정한 이름인지 함께 적는다.** 이 표시가 없으면 그 강사가 앱을 한 번
     여는 순간 로그인 계정 이름으로 되돌아간다 -- 규칙이 본인의 이름 쓰기를
     열어 두고 있고, 그 문은 "대표가 정했는가" 를 이 칸으로만 안다. */
  const profile = {
    displayName,
    title,
    displayNameBy: DISPLAY_NAME_BY.OWNER,
    ...(locationId ? { locationId } : {}),
    ...(locationIds ? { locationIds } : {}),
  };

  const audit = auditEntry(organization, {
    action: AUDIT_ACTION.MEMBER_PROFILE_CHANGED,
    actorId: changedBy,
    actorRole: requiredText(input?.actorRole, "actorRole"),
    targetId: target,
    title,
    /* 감사 항목은 한 칸짜리만 든다. auditLogs 의 허용 목록에 locationIds 가
       없고, 그것을 여는 것은 규칙을 한 줄 더 고치는 일이라 이번 범위 밖이다.

       **여러 지점이면 첫 지점을 적는다.** 전부를 한 칸에 이어 붙이면 그
       칸을 읽는 다른 화면이 그것을 지점 id 하나로 읽는다 -- 없는 지점이
       하나 생긴 것처럼 보인다. 지점이 바뀌었다는 사실과 시각·행위자는
       그대로 남고, 그것이 이 줄의 일이다. */
    locationId: locationIds && locationIds.length ? locationIds[0] : locationId,
    stampedAt,
  });

  await store.commit([
    // set 이 아니라 update 다. set 이면 role 도 status 도 통째로 날아가고,
    // 그 순간 이 강사는 센터의 아무것도 읽지 못한다.
    { path: paths.orgMembership(organization, target), data: profile, operation: "update" },
    {
      path: paths.auditLog(auditLogId(AUDIT_ACTION.MEMBER_PROFILE_CHANGED, target, String(Date.now()))),
      data: audit,
    },
  ]);
  return { userId: target, profile, audit };
}

/**
 * 퇴사 · 복직. 대표만, 그리고 자기 자신에게는 쓸 수 없다.
 *
 * 대표가 자기 소속을 회수하면 그 센터에 owner 가 없어지고 되돌릴 문이 없다.
 * 규칙도 막지만 여기서 먼저 막는다 -- 거부된 쓰기는 permission-denied 한 줄로만
 * 돌아온다.
 *
 * @param {string} organizationId
 * @param {string} userId
 * @param {{ status: string, changedBy: string, actorRole: string }} input
 * @param {{ store?: InstructorRateStore }} [options]
 */
export async function setMembershipStatus(organizationId, userId, input, options = {}) {
  const { store = createFirestoreInstructorRateStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const target = requiredText(userId, "userId");
  const changedBy = requiredText(input?.changedBy, "changedBy");
  if (target === changedBy) throw new Error("Invalid userId");

  const status = requiredText(input?.status, "status");
  /* 이 화면이 오가는 것은 재직과 퇴사 둘뿐이다. invited·suspended 는 만들지
     않으므로 규칙도 열지 않았다 -- 화면이 보낼 수 있는 값과 규칙이 받는 값이
     어긋나면 "저장했는데 안 됐다"가 된다. */
  if (status !== MEMBERSHIP_STATUS.ACTIVE && status !== MEMBERSHIP_STATUS.REVOKED) {
    throw new Error("Invalid status");
  }

  const stampedAt = await store.serverTimestamp();
  const audit = auditEntry(organization, {
    action: AUDIT_ACTION.MEMBER_REVOKED,
    actorId: changedBy,
    actorRole: requiredText(input?.actorRole, "actorRole"),
    targetId: target,
    // 퇴사인가 복직인가. 한 동작에 두 방향이 있어 이 칸이 없으면 읽을 수 없다.
    enabled: status === MEMBERSHIP_STATUS.REVOKED,
    stampedAt,
  });

  await store.commit([
    { path: paths.orgMembership(organization, target), data: { status }, operation: "update" },
    {
      path: paths.auditLog(auditLogId(AUDIT_ACTION.MEMBER_REVOKED, target, String(Date.now()))),
      data: audit,
    },
  ]);
  return { userId: target, status, audit };
}

/**
 * 총괄매니저 지정 · 해제. **대표만, 자기 자신에게는 쓸 수 없다.**
 *
 * 총괄매니저는 지점 경계 없이 대표와 같은 권한이다. 그래서 이 자리를 세우는
 * 일만은 대표에게 남겨 두었다 -- 총괄매니저가 총괄매니저를 세울 수 있으면
 * 대표가 모르는 사이에 그 자리가 늘고, 되돌리는 문은 없다.
 *
 * 오가는 것은 area_manager 와 그 아래(강사 · FC매니저) 사이뿐이다. 대표는
 * 양쪽 어디에도 없다 -- 규칙의 role 문과 같은 선이다.
 *
 * **기본 지점이 같은 쓰기에 간다.** 지정 화면이 둘을 한 번에 저장하는데, 따로
 * 쓰면 하나가 실패했을 때 역할만 바뀌고 지점이 빈 상태가 남는다. 규칙도 그
 * 둘만 받는다 (hasOnly(["role", "locationId"])).
 *
 * @param {string} organizationId
 * @param {string} userId
 * @param {{ role: string, locationId?: string, locationIds?: Array<string>, changedBy: string, actorRole: string }} input
 * @param {{ store?: InstructorRateStore }} [options]
 */
export async function setMembershipRole(organizationId, userId, input, options = {}) {
  const { store = createFirestoreInstructorRateStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const target = requiredText(userId, "userId");
  const changedBy = requiredText(input?.changedBy, "changedBy");
  /* 자기 자신은 아니다. 대표가 자기를 총괄매니저로 내리면 그 센터에 대표가
     없어지고, 되돌릴 문이 아무 데도 없다 -- 퇴사 문과 같은 이유다. */
  if (target === changedBy) throw new Error("Invalid userId");
  /* 대표만이다. 규칙도 막지만 여기서 먼저 막는다 -- 거부된 쓰기는
     permission-denied 한 줄로만 돌아온다. */
  if (requiredText(input?.actorRole, "actorRole") !== ROLES.OWNER) throw new Error("Invalid actorRole");

  const role = requiredText(input?.role, "role");
  if (role !== ROLES.AREA_MANAGER && role !== ROLES.INSTRUCTOR && role !== ROLES.MANAGER) {
    throw new Error("Invalid role");
  }

  const locationId = String(input?.locationId ?? "").trim();
  /* FC매니저로 올릴 때 볼 지점들. 역할과 한 번에 쓴다 (규칙 머리말). */
  const locationIds = role === ROLES.MANAGER && Array.isArray(input?.locationIds)
    ? [...new Set(input.locationIds.map((id) => String(id || "").trim()).filter(Boolean))]
    : null;
  const stampedAt = await store.serverTimestamp();
  const audit = auditEntry(organization, {
    action: AUDIT_ACTION.AREA_MANAGER_SET,
    actorId: changedBy,
    actorRole: ROLES.OWNER,
    targetId: target,
    // 지정인가 해제인가. 한 동작에 두 방향이 있어 이 칸이 없으면 읽을 수 없다.
    enabled: role === ROLES.AREA_MANAGER,
    // 어느 역할로 갔는가. 강사 ↔ FC매니저도 이 기록을 쓴다 (enabled 는 false).
    stage: role,
    ...(locationId ? { locationId } : {}),
    stampedAt,
  });

  await store.commit([
    {
      path: paths.orgMembership(organization, target),
      data: { role, ...(locationId ? { locationId } : {}), ...(locationIds ? { locationIds } : {}) },
      operation: "update",
    },
    {
      path: paths.auditLog(auditLogId(AUDIT_ACTION.AREA_MANAGER_SET, target, String(Date.now()))),
      data: audit,
    },
  ]);
  return { userId: target, role, locationId, audit };
}

/* ── 풀방금액 ──────────────────────────────────────────────────────────────
   pt_1_1_repurchase_normal 한 카테고리만 이 값을 쓴다 (pay-rates.js 참고).
   강사가 등급 시험에 합격하면 오르므로 이 값은 바뀌고, "언제부터 이 금액이었나"
   를 확인할 수 있어야 한다.

   이력은 memberships/{id}/rateHistory 하위 컬렉션에 쌓는다. 회원권 문서 안에
   배열로 두지 않는 이유가 있다 -- 규칙의 isActiveMember()·hasRole() 이 판정마다
   membership 문서를 get() 하므로, 그 문서가 자라면 모든 규칙 평가가 같이
   무거워진다. 이력은 거의 읽지 않고 계속 쌓이는 데이터라 그 자리에 두면 안 된다.

   이력은 기록용이다. 급여 기준은 언제나 원장에 박힌 unitPrice 이고, 단가를
   올려도 지난달 급여는 움직이지 않는다. 이 파일을 급여 계산이 참조하면 그
   원칙이 깨진다.
   ────────────────────────────────────────────────────────────────────────── */

/**
 * @typedef {object} InstructorRateStore
 * @property {(writes: Array<{ path: string, data: object, operation?: "set" | "update" }>) => Promise<void>} commit
 * @property {() => Promise<any>} serverTimestamp
 */

/** 풀방금액을 읽는다. 없거나 숫자가 아니면 null 이다 -- 0 과 구분한다. */
export function fullRoomRateOf(membership) {
  const rate = membership?.fullRoomRate;
  return typeof rate === "number" && Number.isInteger(rate) && rate >= 0 ? rate : null;
}

/** 이 강사에게 재등록(정상) 상품을 발급할 수 있는가. 0 은 아직 정해지지 않은 것으로 본다. */
export function hasUsableFullRoomRate(membership) {
  const rate = fullRoomRateOf(membership);
  return rate !== null && rate > 0;
}

/**
 * 부원장인가.
 *
 * 부원장은 카테고리도 누적도 보지 않고 계약 금액의 5:5 를 받는다
 * (deduction-pricing.js 판정 1). 그래서 이 강사의 풀방금액은 의미를 잃는다 --
 * 화면이 금액 대신 "부원장 (5:5)" 를 보여주는 이유다.
 */
export function isDeputyDirectorOf(membership) {
  return membership?.isDeputyDirector === true;
}

export function createFirestoreInstructorRateStore() {
  const load = () => import("firebase/firestore");
  return {
    commit: async (writes) => {
      const { doc, getFirestore, writeBatch } = await load();
      const firestore = getFirestore();
      const batch = writeBatch(firestore);
      for (const write of writes) {
        const reference = doc(firestore, write.path);
        if (write.operation === "update") batch.update(reference, write.data);
        else batch.set(reference, write.data);
      }
      await batch.commit();
    },
    serverTimestamp: async () => {
      const { serverTimestamp } = await load();
      return serverTimestamp();
    },
  };
}

/**
 * 풀방금액을 바꾸고 이력을 함께 남긴다.
 *
 * 금액만 바뀌고 이력이 없으면 "언제부터 이 금액이었나"가 사라지고, 이력만
 * 남고 금액이 그대로면 둘이 어긋난다. 그래서 한 배치로 묶는다 -- 발급이 회원권과
 * 원장을 묶는 것과 같은 이유다.
 *
 * @param {string} organizationId
 * @param {string} userId 강사의 uid
 * effectiveMonth ("YYYY-MM", 선택): 그룹 급여가 이 금액을 쓰기 시작하는 달 (2026-12-04, functions/shared/group-rate.mjs).
 * 비우면 바꾼 날의 달 -- 전과 같다. 지난달 그룹 금액을 바로잡을 때 "지난달부터" 를 고른다 (박문형).
 *
 * @param {{ newRate: number | string, previousRate?: number | null, effectiveMonth?: string, changedBy: string, actorRole?: string, entryId?: string }} input
 * @param {{ store?: InstructorRateStore, newId?: () => string }} [options]
 */
export async function setInstructorFullRoomRate(organizationId, userId, input, options = {}) {
  const {
    store = createFirestoreInstructorRateStore(),
    newId = () => globalThis.crypto?.randomUUID?.() || `rate-${Date.now()}`,
  } = options;
  const organization = requiredText(organizationId, "organizationId");
  const instructorId = requiredText(userId, "userId");
  const changedBy = requiredText(input?.changedBy, "changedBy");

  // 빈 칸을 Number() 에 넘기면 0 이 된다. 0 은 "무보수"이지 "비움"이 아니다.
  const raw = input?.newRate;
  const text = typeof raw === "number" ? raw : String(raw ?? "").trim();
  if (text === "") throw new Error("Missing newRate");
  const newRate = Number(text);
  if (!Number.isInteger(newRate) || newRate < 0) throw new Error("Invalid newRate");

  const previous = input?.previousRate;
  const previousRate = typeof previous === "number" && Number.isInteger(previous) && previous >= 0
    ? previous
    : null;
  if (previousRate === newRate) throw new Error("Invalid newRate");

  const membershipPath = paths.orgMembership(organization, instructorId);
  const stampedAt = await store.serverTimestamp();
  const entryId = String(input?.entryId || newId());

  const effectiveMonth = deputyMonth(input?.effectiveMonth);
  const entry = {
    organizationId: organization,
    userId: instructorId,
    previousRate,
    newRate,
    ...(effectiveMonth ? { effectiveMonth } : {}),
    effectiveFrom: stampedAt,
    changedBy,
    createdAt: stampedAt,
  };

  /* 감사 항목을 같은 배치에 얹는다. 따로 쓰면 기록만 실패한 변경이 생기고,
     감사 로그에서 그것은 "일어나지 않은 일"과 구별되지 않는다.

     rateHistory 에도 남지만 그쪽은 한 강사의 이력이라 센터 전체를 보려면 강사
     수만큼 읽어야 한다. 감사 화면은 한 번에 읽는다 -- 목적이 다르다. */
  const auditId = auditLogId(AUDIT_ACTION.FULL_ROOM_RATE_SET, instructorId, entryId);
  const audit = auditEntry(organization, {
    action: AUDIT_ACTION.FULL_ROOM_RATE_SET,
    actorId: changedBy,
    actorRole: requiredText(input?.actorRole, "actorRole"),
    targetId: instructorId,
    amount: newRate,
    previousAmount: previousRate,
    stampedAt,
  });

  await store.commit([
    // set 이 아니라 update 다. set 이면 role 도 status 도 통째로 날아가고,
    // 그 순간 이 강사는 센터의 아무것도 읽지 못한다.
    { path: membershipPath, data: { fullRoomRate: newRate }, operation: "update" },
    { path: `${membershipPath}/${COLLECTIONS.RATE_HISTORY}/${entryId}`, data: entry },
    { path: paths.auditLog(auditId), data: audit },
  ]);
  return { userId: instructorId, entryId, newRate, previousRate, entry, audit };
}

/**
 * 부원장 지정·해제.
 *
 * ── 이력을 rateHistory 에 함께 넣는다 ──
 * 별도 컬렉션을 만들지 않았다. 두 기록이 답하는 질문이 같기 때문이다 -- "이
 * 강사의 단가 근거가 언제 무엇으로 바뀌었나". 부원장 지정은 사실상 단가 변경이다:
 * 그 순간부터 풀방금액은 쓰이지 않고 계약 금액의 5:5 가 그 자리를 대신한다.
 *
 * 나누면 분쟁 때 두 컬렉션을 시간순으로 합쳐야 하고, 합치는 코드가 없으면 한쪽만
 * 보고 "그때 단가가 안 바뀌었다"고 답하게 된다. 한 줄로 이어져 있어야 한다.
 *
 * 항목은 둘 중 한 쌍만 갖는다 -- 금액 변경이면 previousRate·newRate, 부원장
 * 변경이면 previousDeputyDirector·newDeputyDirector. 규칙이 그것을 강제한다.
 *
 * @param {string} organizationId
 * @param {string} userId
 * 부원장으로 지정할 때 적용 시작 달(deputyDirectorFrom, "YYYY-MM")을 같은 쓰기에 싣는다 (2026-12-04) --
 * 그 달 전 수업은 일반 강사 단가, 그룹 풀방도 그 달부터 25,000원 고정 (functions/shared/deputy-director.mjs).
 *
 * @param {{ isDeputyDirector?: boolean, previousDeputyDirector?: boolean | null, deputyDirectorFrom?: string, changedBy?: string, actorRole?: string, entryId?: string }} input
 * @param {{ store?: InstructorRateStore, newId?: () => string }} [options]
 */
export async function setInstructorDeputyDirector(organizationId, userId, input, options = {}) {
  const {
    store = createFirestoreInstructorRateStore(),
    newId = () => globalThis.crypto?.randomUUID?.() || `deputy-${Date.now()}`,
  } = options;
  const organization = requiredText(organizationId, "organizationId");
  const instructorId = requiredText(userId, "userId");
  const changedBy = requiredText(input?.changedBy, "changedBy");

  /* 자기 자신은 지정하지 못한다. 규칙도 막지만 여기서 먼저 막는다 -- 거부된
     쓰기는 "permission-denied" 로만 돌아와 무엇이 문제인지 말해 주지 않는다. */
  if (changedBy === instructorId) throw new Error("Invalid userId");

  const newDeputyDirector = input?.isDeputyDirector;
  if (typeof newDeputyDirector !== "boolean") throw new Error("Missing isDeputyDirector");
  const previous = input?.previousDeputyDirector;
  const previousDeputyDirector = typeof previous === "boolean" ? previous : null;
  // 바뀌지 않는 변경은 이력만 늘린다. 나중에 "그때 무슨 일이 있었나"를 흐린다.
  if (previousDeputyDirector === newDeputyDirector) throw new Error("Invalid isDeputyDirector");

  const membershipPath = paths.orgMembership(organization, instructorId);
  const stampedAt = await store.serverTimestamp();
  const entryId = String(input?.entryId || newId());

  const entry = {
    organizationId: organization,
    userId: instructorId,
    previousDeputyDirector,
    newDeputyDirector,
    effectiveFrom: stampedAt,
    changedBy,
    createdAt: stampedAt,
  };

  const auditId = auditLogId(AUDIT_ACTION.DEPUTY_DIRECTOR_SET, instructorId, entryId);
  const audit = auditEntry(organization, {
    action: AUDIT_ACTION.DEPUTY_DIRECTOR_SET,
    actorId: changedBy,
    actorRole: requiredText(input?.actorRole, "actorRole"),
    targetId: instructorId,
    enabled: newDeputyDirector,
    stampedAt,
  });

  const from = newDeputyDirector ? deputyMonth(input?.deputyDirectorFrom) : "";
  await store.commit([
    { path: membershipPath, data: { isDeputyDirector: newDeputyDirector, ...(from ? { deputyDirectorFrom: from } : {}) }, operation: "update" },
    { path: `${membershipPath}/${COLLECTIONS.RATE_HISTORY}/${entryId}`, data: entry },
    { path: paths.auditLog(auditId), data: audit },
  ]);
  return { userId: instructorId, entryId, newDeputyDirector, previousDeputyDirector, entry, audit };
}

/* "YYYY-MM" 만 받는다 (부원장 시작 달 · 풀방금액 적용 달). 빈 칸은 "", 그 밖의 모양은 던진다 -- 엉뚱한 값이 박히면 달 비교가 틀어진다. */
function deputyMonth(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) throw new Error("Invalid month");
  return text;
}

/**
 * 이미 부원장인 강사의 **적용 시작 달**만 바꾼다 (2026-12-04 대표: "주은은 부원장인데 12월부터 부원장으로 적용, 11월까지는
 * 일반강사처럼"). 빈 칸이면 처음부터 부원장. 규칙은 isDeputyDirector 와 같은 문 -- 대표만, 본인은 안 된다.
 * 이미 원장에 박힌 차감 단가는 움직이지 않는다 -- 이 값은 이제부터 확정하는 수업과 그룹 급여 저장이 본다.
 *
 * @param {string} organizationId
 * @param {string} userId
 * @param {{ deputyDirectorFrom?: string, changedBy?: string }} input
 * @param {{ store?: InstructorRateStore }} [options]
 */
export async function setInstructorDeputyDirectorFrom(organizationId, userId, input, options = {}) {
  const { store = createFirestoreInstructorRateStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const instructorId = requiredText(userId, "userId");
  const changedBy = requiredText(input?.changedBy, "changedBy");
  if (changedBy === instructorId) throw new Error("Invalid userId");
  const deputyDirectorFrom = deputyMonth(input?.deputyDirectorFrom);
  await store.commit([
    { path: paths.orgMembership(organization, instructorId), data: { deputyDirectorFrom }, operation: "update" },
  ]);
  return { userId: instructorId, deputyDirectorFrom };
}

/**
 * 내 membership 에 내 이름을 적는다.
 *
 * 대표가 강사 목록을 볼 때 uid 가 아니라 이름을 보게 하는 유일한 경로다.
 * users/{uid} 를 읽어 오지 않는 이유는 규칙 파일의 memberships 블록 주석에
 * 있다 -- 이름을 얻자고 그 문서를 열면 전화번호와 이메일이 함께 열리고,
 * Firestore 규칙은 읽기에서 필드를 가릴 수 없다.
 *
 * ── **빈칸만 채운다** ──
 * 2026-10-10 까지 이 함수는 로그인 이름과 저장된 이름이 다르면 언제나 덮어
 * 썼다. 그래서 대표가 강사 관리에서 고친 이름이 그 강사가 앱을 한 번 여는
 * 순간 **구글 계정 이름으로 되돌아갔고**, 급여 집계도 그 이름으로 섰다.
 *
 * 로그인 이름은 **씨앗이지 출처가 아니다.** 아직 아무 이름도 없을 때 한 번
 * 채우고, 그다음부터는 손대지 않는다. 센터에서 부르는 이름을 정하는 것은
 * 대표다 (setMembershipProfile).
 *
 * 규칙도 같은 선을 긋는다 -- 앱만 고치면 업데이트하지 않은 기기가 계속
 * 되돌린다. displayNameBy 가 그 표시다.
 *
 * @param {string} organizationId
 * @param {string} userId
 * @param {{ displayName: string, currentDisplayName?: string, membership?: any }} input
 * @param {{ store?: { update: (path: string, data: object) => Promise<void> } }} [options]
 * @returns {Promise<{ written: boolean, displayName: string }>}
 */
export async function syncOwnMembershipName(organizationId, userId, input, options = {}) {
  const { store = createFirestoreMembershipNameStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const id = requiredText(userId, "userId");
  const displayName = String(input?.displayName ?? "").trim();
  // 빈 이름으로 덮어쓰면 목록이 uid 로 되돌아간다. 규칙도 빈 문자열을 거부한다.
  if (!displayName) return { written: false, displayName: "" };
  if (displayName.length > 60) return { written: false, displayName: "" };
  /* **이미 이름이 있으면 손대지 않는다.** 대표가 정했든 전에 채워졌든, 그것이
     센터에서 부르는 이름이다. 로그인 이름으로 덮으면 대표가 고친 것이 조용히
     되돌아간다. */
  const current = String(input?.currentDisplayName ?? "").trim();
  if (current) return { written: false, displayName: current };
  // 표시가 있으면 더 볼 것도 없다. 규칙도 이 경우를 거부한다.
  if (displayNameSetByOwner(input?.membership)) return { written: false, displayName: current };
  await store.update(paths.orgMembership(organization, id), { displayName });
  return { written: true, displayName };
}

export function createFirestoreMembershipNameStore() {
  return {
    update: async (documentPath, data) => {
      const { doc, getFirestore, updateDoc } = await import("firebase/firestore");
      await updateDoc(doc(getFirestore(), documentPath), data);
    },
  };
}

/**
 * 이 기기가 지금 몇 번 빌드인지 내 소속 문서에 적는다.
 *
 * ── 왜 여기 적는가 ──
 * 회원 범위 규칙을 켜면 낡은 앱은 **통째로 멈춘다** -- 조건 없는 목록 읽기를
 * 규칙이 거부하기 때문이다. 그러니 "강사 전원이 새 앱을 쓰는가" 를 알기 전에는
 * 그 규칙을 누를 수 없고, 지금은 그것을 알 방법이 없다.
 *
 * 규칙은 본인 문서의 세 칸만 허용한다. 역할도 지점도 급여도 여기서 움직이지
 * 않는다.
 *
 * ── 실패해도 조용하다 ──
 * 이 쓰기는 사용자가 시킨 일이 아니다. 실패를 화면에 띄우면 앱을 열 때마다
 * 영문 모를 오류가 뜨고, 그것이 고쳐 주는 것은 없다. 진단에만 남긴다.
 *
 * @param {string} organizationId @param {string} userId
 * @param {{ version: string, build: string }} app
 * @param {{ store?: any }} [options]
 * @returns {Promise<"written"|"skipped"|"failed">}
 */
export async function reportAppVersion(organizationId, userId, app, options = {}) {
  const { store = createFirestoreInstructorRateStore() } = options;
  const organization = String(organizationId ?? "").trim();
  const target = String(userId ?? "").trim();
  const version = String(app?.version ?? "").trim();
  const build = String(app?.build ?? "").trim();
  if (!organization || !target || !version || !build) return "skipped";

  try {
    await store.commit([{
      path: paths.orgMembership(organization, target),
      operation: "update",
      data: {
        appVersion: version.slice(0, 40),
        appBuild: build.slice(0, 40),
        lastSeenAt: await store.serverTimestamp(),
      },
    }]);
    return "written";
  } catch (_error) {
    return "failed";
  }
}

/**
 * 대표가 그 강사 대신 비밀번호 재설정 메일을 보냈다는 기록.
 *
 * **메일을 보내는 것은 이 함수가 아니다.** 발송은 Firebase Auth 가 하고
 * (fbSendPasswordReset), 여기는 그 일이 있었다는 사실만 남긴다. 둘을 한
 * 함수에 묶지 않는 이유는 Auth 와 Firestore 가 서로의 실패를 되돌릴 수 없기
 * 때문이다 -- 묶으면 "메일은 갔는데 기록이 없다" 와 "기록은 있는데 메일이 안
 * 갔다" 중 하나를 고르는 자리가 생긴다. 부르는 쪽이 보낸 뒤에 적는다.
 *
 * **이메일 주소는 담지 않는다.** auditLogs 에 그 칸이 없고 열지도 않는다 --
 * 누구에게 보냈는지는 targetId(uid) 가 말한다 (CLAUDE.md §7).
 *
 * @param {string} organizationId
 * @param {{ targetId: string, changedBy: string, actorRole: string }} input
 * @param {{ store?: any }} [options]
 */
export async function recordPasswordResetSent(organizationId, input, options = {}) {
  const { store = createFirestoreInstructorRateStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const target = requiredText(input?.targetId, "targetId");
  const changedBy = requiredText(input?.changedBy, "changedBy");

  const stampedAt = await store.serverTimestamp();
  const audit = auditEntry(organization, {
    action: AUDIT_ACTION.PASSWORD_RESET_SENT,
    actorId: changedBy,
    actorRole: requiredText(input?.actorRole, "actorRole"),
    targetId: target,
    stampedAt,
  });

  await store.commit([{
    path: paths.auditLog(auditLogId(AUDIT_ACTION.PASSWORD_RESET_SENT, target, String(Date.now()))),
    data: audit,
  }]);
  return { targetId: target, audit };
}
