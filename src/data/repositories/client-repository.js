/**
 * 회원 읽기·쓰기.
 *
 * 생년월일과 주소는 받지 않는다. 종이 계약서에 있고, 서버에 둘수록 관리 부담만
 * 는다. 연락처는 숫자만 저장한다 — 같은 번호를 010-1234-5678 과 01012345678 로
 * 나눠 저장하면 동명이인 확인도 검색도 조용히 빗나간다.
 *
 * 같은 제약을 firestore.foundation.rules 의 clients 블록이 강제한다. 여기서
 * 먼저 막는 것은 규칙에 도달하기 전에 무엇이 잘못됐는지 알려주기 위해서다 —
 * 규칙 거부는 permission-denied 한 줄로만 돌아온다.
 */

import { CLIENT_STATUS } from "../schema/constants.js";
import { paths } from "../schema/paths.js";
import { readCollection } from "./repository-read.js";
import { nameMatchesSearch } from "../../features/members/name-search.js";
import { AUDIT_ACTION, auditEntry, auditLogId } from "./audit-repository.js";
import {
  CLIENT_EDIT_ERROR, archiveBlock, isArchivedClient, validateClientName,
} from "../../features/members/client-archive.js";

/**
 * @typedef {object} ClientStore
 * @property {(collectionPath: string, options?: { instructorId?: string }) => Promise<Array<any>>} list
 * @property {(documentPath: string, data: object) => Promise<void>} create
 * @property {() => Promise<any>} serverTimestamp
 */

/**
 * 새로 만드는 회원이 가질 수 있는 상태. CLIENT_STATUS 에는 deleted 와 inactive
 * 도 있지만 그 둘은 기존 데이터를 옮길 때 쓰는 값이고, 등록 화면이 만들어 낼
 * 수 있는 값이 아니다.
 */
export const CLIENT_STATUS_FOR_CREATE = Object.freeze([
  String(CLIENT_STATUS.ACTIVE), String(CLIENT_STATUS.HOLD), String(CLIENT_STATUS.ENDED),
]);

const requiredText = (value, label) => {
  const text = String(value ?? "").trim();
  if (!text) throw new Error(`Missing ${label}`);
  return text;
};

/* 하이픈·공백·괄호를 떼고 숫자만 남긴다. **원본은 functions/shared/phone.mjs**
   에 있다 -- 회원 앱의 연결 함수가 인증된 전화번호로 같은 회원을 찾아야 하고,
   Functions 는 functions/ 만 배포되기 때문이다. 두 벌이 되면 같은 사람이 서로
   다른 회원이 된다. 부르는 쪽은 바뀔 것이 없다. */
import { normalizePhone } from "../../../functions/shared/phone.mjs";

export { normalizePhone };

/**
 * Firestore 를 읽고 쓰는 기본 구현. firebase 모듈은 호출 시점에만 불러온다 —
 * product-repository.js 의 createFirestoreProductStore 와 같은 방식이다.
 */
/**
 * @param {{ firestore?: any }} [storeOptions]  규칙 테스트가 에뮬레이터를 넘긴다.
 *   앱은 넘기지 않는다 -- 그때는 getFirestore().
 */
export function createFirestoreClientStore(storeOptions = {}) {
  const load = () => import("firebase/firestore");
  const db = async () => storeOptions.firestore || (await load()).getFirestore();
  return {
    list: async (collectionPath, options = {}) => {
      const { collection, getDocs, query, where } = await load();
      const base = collection(await db(), collectionPath);
      /* 강사는 **조건이 붙은 질의만** 보낸다. 조건 없는 목록 읽기는 규칙이
         거부하므로(3단계), 여기서 안 붙이면 화면이 통째로 빈다. 단일 조건이라
         자동 인덱스로 처리된다 -- 새 색인이 필요 없다. */
      const scoped = options.instructorId
        ? query(base, where("instructorIds", "array-contains", options.instructorId))
        : base;
      const snapshot = await getDocs(scoped);
      return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
    },
    create: async (documentPath, data) => {
      const { doc, setDoc } = await load();
      await setDoc(doc(await db(), documentPath), data);
    },
    /* 이 번호를 쓰는 회원 -- 등록 직전에 서버에 다시 묻는다 (2026-10-31).
       화면이 들고 있는 명부는 열 때의 것이라, 다른 PC 가 그사이 같은 회원을
       등록했으면 모른다. 단일 조건이라 자동 인덱스로 풀린다. */
    findByPhone: async (collectionPath, phone) => {
      const { collection, getDocs, query, where } = await load();
      const snapshot = await getDocs(query(collection(await db(), collectionPath), where("phone", "==", phone)));
      return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
    },
    serverTimestamp: async () => {
      const { serverTimestamp } = await load();
      return serverTimestamp();
    },
    /* 회원 문서 수정과 감사 기록을 한 배치로. 하나가 거부되면 둘 다 안 나간다 --
       기록 없는 수정도, 수정 없는 기록도 남지 않는다. */
    commit: async (writes) => {
      const { doc, writeBatch } = await load();
      const firestore = await db();
      const batch = writeBatch(firestore);
      for (const write of writes) {
        const reference = doc(firestore, write.path);
        if (write.operation === "update") batch.update(reference, write.data);
        else batch.set(reference, write.data);
      }
      await batch.commit();
    },
  };
}

const clientsCollection = (organizationId) => {
  // paths.client 로 문서 경로를 만든 뒤 마지막 한 칸을 떼어 컬렉션 경로를 얻는다.
  // 컬렉션 이름 리터럴을 여기에 다시 적지 않기 위해서다.
  const documentPath = paths.client(organizationId, "placeholder");
  return documentPath.slice(0, documentPath.lastIndexOf("/"));
};

/**
 * 이 번호를 이미 쓰는 회원.
 *
 * ── 동명이인과 다르다: 이쪽은 막는다 ──
 * 이름이 같은 사람은 실제로 있다. 번호가 같은 사람은 없다 -- 같은 번호가 둘이면
 * 회원 앱이 둘을 찾아 **누구의 잔여인지 정하지 못하고**(link-result 의
 * ambiguous), 연락처 변경도 그 번호를 영영 거부한다.
 *
 * 서버의 중복 검사와 같은 판정이다 (functions/src/client-phone-store.js).
 * 저쪽은 쿼리이고 이쪽은 이미 읽어 둔 목록이라 방법이 다르지만, 답은 같아야
 * 한다 -- 철자를 양쪽 다 normalizePhone 으로 맞추는 이유다.
 *
 * @param {Array<any>} clients @param {string} phone
 */
export function findSamePhoneClients(clients, phone) {
  const digits = normalizePhone(phone);
  if (!digits) return [];
  return (Array.isArray(clients) ? clients : [])
    .filter(Boolean)
    .filter((client) => normalizePhone(client.phone) === digits);
}

const byStatusThenName = (left, right) => {
  const rank = (client) => (client.status === CLIENT_STATUS.ACTIVE ? 0 : 1);
  if (rank(left) !== rank(right)) return rank(left) - rank(right);
  return String(left.name || "").localeCompare(String(right.name || ""), "ko");
};

/**
 * 이름 또는 연락처 부분 일치. 검색어의 하이픈도 떼고 비교하므로 010-1234 로
 * 쳐도 01012345678 을 찾는다.
 *
 * 화면도 이 함수를 쓴다. 목록을 한 번 받아 두고 타이핑마다 다시 읽지는 않는데,
 * 거르는 규칙을 화면이 따로 구현하면 "검색으로는 안 나오는데 목록에는 있는"
 * 회원이 생긴다.
 *
 * @param {any} client @param {string} search
 */
export const clientMatchesSearch = (client, search) => {
  const text = String(search ?? "").trim();
  if (!text) return true;
  /* 초성도 (2026-12-08 강사 요청): "ㄱㅁㅈ" · "김ㅁ" 로 김민정. name-search.js. */
  if (nameMatchesSearch(client.name, text)) return true;
  const digits = normalizePhone(text);
  return digits.length > 0 && normalizePhone(client.phone).includes(digits);
};

/**
 * 지점과 검색어로 거른 목록을 운영중 먼저, 이름순으로 돌려준다.
 *
 * 거르는 일은 클라이언트에서 한다. 반송점 120명 규모에서는 전체를 받아 거르는
 * 편이 단순하고, 지점·검색어 조합마다 복합 인덱스를 만들지 않아도 된다. 규모가
 * 커지면 여기부터 서버 쿼리로 옮긴다.
 *
 * ── 강사는 본인 담당만 ──
 * instructorId 를 주면 그 강사가 담당인 회원만 서버에서 골라 온다. 기기에서
 * 거르는 것이 아니라 **애초에 내려오지 않는다** -- 화면 필터는 보여주지 않을
 * 뿐 주지 않은 것이 아니고, 강사 기기 한 대가 털리면 그 차이가 드러난다.
 *
 * 누가 좁혀지는지는 features/members/client-scope.js 가 정한다.
 *
 * @param {string} organizationId
 * @param {{ locationId?: string, search?: string, includeEnded?: boolean,
 *   instructorId?: string, store?: ClientStore }} [options]
 */
export async function listClients(organizationId, options = {}) {
  const {
    locationId = "", search = "", includeEnded = true, instructorId = "",
    store = createFirestoreClientStore(),
  } = options;
  const organization = requiredText(organizationId, "organizationId");
  // 조회 실패는 빈 목록이 아니라 RepositoryReadError 로 나간다 -- repository-read.js 참고.
  const found = await readCollection({
    feature: "client_directory",
    path: clientsCollection(organization),
    read: (path) => store.list(path, { instructorId }),
  });
  return found
    .filter((client) => (locationId ? client.locationId === locationId : true))
    .filter((client) => (includeEnded ? true : client.status !== CLIENT_STATUS.ENDED))
    .filter((client) => clientMatchesSearch(client, search))
    .sort(byStatusThenName);
}

/**
 * 같은 이름이 이미 있는지 본다. 막지는 않는다 — 동명이인은 실제로 있고, 등록을
 * 거부하면 사람이 이름 뒤에 1, 2 를 붙이기 시작해서 데이터가 더 나빠진다.
 * 화면이 "이미 있습니다"라고 알려 주고 계속할지 묻는 데 쓴다.
 *
 * @param {Array<any>} clients
 * @param {string} name
 */
export function findSameNameClients(clients, name) {
  const text = String(name ?? "").trim();
  if (!text) return [];
  return (Array.isArray(clients) ? clients : [])
    .filter(Boolean)
    .filter((client) => String(client.name || "").trim() === text);
}

/**
 * 규칙이 createdAt == request.time 을 요구하므로 서버 시각을 넣는다. 클라이언트가
 * 만든 시각은 그것이 정확하더라도 거부된다.
 *
 * @param {string} organizationId
 * @param {{
 *   name: string, phone: string, locationId: string, createdBy: string,
 *   status?: string, clientId?: string, existingClients?: Array<any>,
 * }} input
 * @param {{ store?: ClientStore, newId?: () => string }} [options]
 */
/**
 * @param {string} organizationId
 * @param {any} input
 * @param {{ store?: any, newId?: () => string, checkServer?: boolean }} [options]
 */
export async function createClient(organizationId, input, options = {}) {
  const {
    store = createFirestoreClientStore(),
    newId = () => globalThis.crypto?.randomUUID?.() || `client-${Date.now()}`,
  } = options;
  const organization = requiredText(organizationId, "organizationId");
  const status = String(input?.status ?? CLIENT_STATUS.ACTIVE).trim() || CLIENT_STATUS.ACTIVE;
  if (!CLIENT_STATUS_FOR_CREATE.includes(status)) throw new Error("Invalid status");

  // 연락처는 숫자만 남긴 뒤에 검사한다. 하이픈만 친 값이 통과해서 빈 번호가
  // 저장되면, 동명이인 화면이 구분할 것을 잃는다.
  const phone = normalizePhone(input?.phone);
  if (!phone) throw new Error("Missing phone");
  /* 부르는 쪽이 이미 읽어 둔 명부를 넘겨 주면 여기서도 한 번 본다. 화면이
     먼저 막지만, 화면만 막으면 다른 호출부가 생기는 날 조용히 뚫린다.
     넘겨주지 않으면 검사하지 않는다 -- 여기서 명부 전체를 읽으면 등록 한
     번에 회원 수만큼 읽기가 붙는다. */
  /* checkServer: 등록 직전에 서버에 한 번 더 묻는다. 센터에는 PC 가 두 대인
     곳이 많다 -- 두 사람이 같은 회원을 거의 동시에 등록하면 화면의 명부로는
     못 막는다. 같은 번호가 있으면 **새로 만들지 않고** 그 회원을 알려 준다. */
  const onServer = options.checkServer === true && typeof store.findByPhone === "function"
    ? await store.findByPhone(clientsCollection(organization), phone)
    : [];
  const taken = [...findSamePhoneClients(input?.existingClients, phone), ...onServer];
  if (taken.length > 0) {
    const name = String(input?.name ?? "").trim();
    throw Object.assign(new Error("duplicate_phone"), {
      code: "duplicate_phone",
      clientName: String(taken[0]?.name || ""),
      existingClientId: String(taken[0]?.id || ""),
      /* 이름까지 같으면 같은 사람이다 -- "기존 회원 보기" 로 안내한다.
         이름이 다르면 번호를 잘못 친 것일 수 있다. */
      sameName: Boolean(name) && String(taken[0]?.name || "").trim() === name,
    });
  }

  const document = {
    organizationId: organization,
    name: requiredText(input?.name, "name"),
    phone,
    locationId: requiredText(input?.locationId, "locationId"),
    status,
    createdAt: await store.serverTimestamp(),
    createdBy: requiredText(input?.createdBy, "createdBy"),
  };

  const clientId = String(input?.clientId || newId());
  await store.create(paths.client(organization, clientId), document);
  return { clientId, ...document };
}

/**
 * 기기 청소 직전의 사본을 남긴다. **이 쓰기가 성공해야만 지운다.**
 *
 * 규칙은 만들기만 허용한다 -- 같은 날 두 번째 청소는 덮어쓰기 금지에 막히고,
 * 그때는 지우지 않는다. 한 번 남긴 사본이 그날의 되돌릴 자리로 남는다.
 *
 * 읽는 사람은 대표뿐이다. users/{uid} 밑에 두면 강사가 남의 회원 기록을 계속
 * 가지게 되고, 이 작업 전체가 없애려는 것이 그것이다.
 *
 * @param {string} organizationId @param {string} snapshotId
 * @param {object} payload @param {{ store?: ClientStore }} [options]
 */
export async function saveScopeSnapshot(organizationId, snapshotId, payload, options = {}) {
  const { store = createFirestoreClientStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const id = requiredText(snapshotId, "snapshotId");
  await store.create(
    `${paths.organization(organization)}/scopeSnapshots/${id}`,
    { ...payload, createdAt: await store.serverTimestamp() },
  );
}

/** 고칠 수 없는 이유를 코드로 던진다. 화면이 clientEditMessage 로 문구를 고른다. */
const editError = (code) => Object.assign(new Error(code), { code, feature: "client_edit" });

/**
 * 회원 이름을 고친다. **대표·총괄매니저·FC매니저** (감사 기록이 규칙의
 * canRegisterClient 로 막힌다 -- 같은 배치라 이름도 함께 막힌다).
 *
 * 이름 한 칸만 update 한다. set 으로 쓰면 연락처 · 지점 · 담당 강사 목록이 통째로
 * 덮인다. 회원권 · 원장은 이름이 아니라 clientId 로 이어져 있어 손대지 않는다.
 * 회원 앱의 이름은 회원 문서가 바뀌면 서버 트리거가 다시 만든다
 * (rebuildMemberViewOnClientWrite).
 *
 * @param {string} organizationId
 * @param {{ id: string, name?: string, locationId?: string }} client
 * @param {{ name: string, actorId: string, actorRole: string }} input
 * @param {{ store?: any, stamp?: () => string }} [options]
 */
export async function renameClient(organizationId, client, input, options = {}) {
  const { store = createFirestoreClientStore(), stamp = () => String(Date.now()) } = options;
  const organization = requiredText(organizationId, "organizationId");
  const clientId = requiredText(client?.id, "clientId");
  const checked = validateClientName(input?.name, { current: client?.name });
  if ("code" in checked) throw editError(checked.code);
  const audit = auditEntry(organization, {
    action: AUDIT_ACTION.CLIENT_RENAMED,
    actorId: input?.actorId,
    actorRole: input?.actorRole,
    targetId: clientId,
    clientId,
    locationId: client?.locationId || "",
    stampedAt: await store.serverTimestamp(),
  });
  await store.commit([
    { path: paths.client(organization, clientId), data: { name: checked.name }, operation: "update" },
    { path: paths.auditLog(auditLogId(AUDIT_ACTION.CLIENT_RENAMED, clientId, stamp())), data: audit },
  ]);
  return { clientId, name: checked.name };
}

/**
 * 회원을 보관하거나 되살린다. **지우지 않는다** -- client-archive.js 머리말 참고.
 *
 * 보관은 쓸 수 있는 회원권이 하나도 없을 때만 (archiveBlock). 판정에 쓰는
 * 회원권은 부르는 쪽이 넘긴다 -- 회원 상세가 이미 읽어 들고 있는 것이다.
 *
 * @param {string} organizationId
 * @param {{ id: string, archived?: boolean, locationId?: string }} client
 * @param {boolean} archived
 * @param {{ actorId: string, actorRole: string, passes?: Array<any>, now?: Date }} input
 * @param {{ store?: any, stamp?: () => string }} [options]
 */
export async function setClientArchived(organizationId, client, archived, input, options = {}) {
  const { store = createFirestoreClientStore(), stamp = () => String(Date.now()) } = options;
  const organization = requiredText(organizationId, "organizationId");
  const clientId = requiredText(client?.id, "clientId");
  if (archived) {
    const blocked = archiveBlock(client, input?.passes, input?.now instanceof Date ? input.now : new Date());
    if (blocked) throw editError(blocked);
  } else if (!isArchivedClient(client)) {
    throw editError(CLIENT_EDIT_ERROR.NOT_ARCHIVED);
  }
  const actorId = requiredText(input?.actorId, "actorId");
  const stampedAt = await store.serverTimestamp();
  const audit = auditEntry(organization, {
    action: AUDIT_ACTION.CLIENT_ARCHIVED,
    actorId,
    actorRole: input?.actorRole,
    targetId: clientId,
    clientId,
    locationId: client?.locationId || "",
    // 방향. 보관인지 되살림인지가 없으면 줄을 읽을 수 없다.
    enabled: Boolean(archived),
    stampedAt,
  });
  const data = archived
    ? { archived: true, archivedAt: stampedAt, archivedBy: actorId }
    : { archived: false, archivedAt: null, archivedBy: null };
  await store.commit([
    { path: paths.client(organization, clientId), data, operation: "update" },
    { path: paths.auditLog(auditLogId(AUDIT_ACTION.CLIENT_ARCHIVED, clientId, stamp())), data: audit },
  ]);
  return { clientId, archived: Boolean(archived) };
}
