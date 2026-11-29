/**
 * 회원권 발급·조회, 그리고 담당 강사 교체.
 *
 * ── 두 문서는 반드시 함께 쓰인다 ──
 * 발급은 passes/{passId} 와 passes/{passId}/ledger/{entryId} 두 문서를 만든다.
 * 회원권만 생기고 원장 항목이 없으면 잔여 횟수의 근거가 없고, 원장만 생기면
 * 가리킬 회원권이 없다. 규칙이 원장을 append-only 로 막으므로 어느 쪽도 나중에
 * 고칠 수 없다 -- 그래서 한 배치로 묶는다. 실패하면 둘 다 안 쓰인다.
 *
 * ── 단가는 두 번 정해진다 ──
 * 발급할 때 pay-rates.js 의 표를 한 번 읽어 passes.baseUnitPrice 에 박는다.
 * 차감할 때 deduction-pricing.js 의 판정이 그 회차의 실제 단가를 정하고, 그
 * 값이 원장 항목의 unitPrice 가 된다.
 *
 * 둘은 자주 다르다 -- 부원장이거나, 인수인계받았거나, 이 강사에게 이 회원이
 * 아직 20회 미만이면 기준값은 쓰이지 않는다. 급여의 유일한 근거는 원장 항목의
 * unitPrice 다. 급여를 합산하는 코드는 표도 회원권도 아니라 원장을 읽어야 한다.
 *
 * ── 서비스 회차를 먼저 쓴다 ──
 * 회원권 하나가 결제 회차와 서비스 회차를 함께 들고 있고 잔여는 둘을 합친 숫자
 * 하나라, 어느 쪽을 먼저 쓸지는 순서로만 정해진다. 서비스가 먼저다 -- 강사가
 * 중도 퇴사하면 남은 서비스는 쓰이지 못하고 사라지기 때문이다. 근거는
 * deduction-pricing.js 의 spendsServiceSession 에 적어 두었다.
 *
 * ── 담당 강사가 바뀌어도 과거는 그대로다 ──
 * 이미 차감된 회차는 그 항목의 instructorId 가 들고 있으므로 자동으로 그 시점
 * 강사의 급여로 남는다. 남은 회차는 새 강사가 차감하면서 새 강사의 급여가
 * 된다. 그래서 바꿀 것은 passes 문서의 instructorId 하나뿐이고, 과거 항목은
 * 건드리지 않는다. 다만 덮어쓰기만 하면 "언제 누구에게서 누구로"가 사라지므로
 * type "transfer" 항목을 함께 남긴다.
 */

import {
  ATTENDANCE_STATUS, LEDGER_ENTRY_TYPE, LEDGER_REASON_MAX, LESSON_STATUS, PASS_STATUS,
  MIXED_PAYMENT_PARTS, PAYMENT_NOTE_MAX, PAY_CATEGORY, PAYMENT_METHOD, ROLES, isOwnerLevelRole,
} from "../schema/constants.js";
import {
  netContractPriceFor, netContractPriceOf, paidServiceSessionsFor, resolveDeductionUnitPrice, spendsServiceSession,
} from "../schema/deduction-pricing.js";
import { holdBlocksLesson, isPassHeld } from "../../../functions/shared/pass-hold.mjs";
import {
  FLOW_BYPASS_REASON_MAX, FLOW_BYPASS_REASON_MIN, FLOW_PT_COLLECTION, FLOW_PT_STATE,
} from "../../../functions/shared/flow-pt-queue.mjs";
import { paths } from "../schema/paths.js";
import {
  normalizePassClientIds, passBelongsTo, passClientIds, pricingPriorSessions,
} from "../schema/pass-clients.js";
import {
  TRANSFER_BLOCK, checkTransfer, transferPricing,
} from "../schema/pass-transfer.js";
import { toDate } from "./payroll-repository.js";
import {
  ISSUE_UNIT_PRICE_SOURCE, defaultUnitPriceFor, resolveIssueUnitPrice, resolveUnitPrice,
} from "../schema/pay-rates.js";
import { RepositoryReadError, readCollection } from "./repository-read.js";

/**
 * @typedef {object} PassStore
 * @property {(collectionPath: string) => Promise<Array<any>>} list
 * @property {(writes: Array<{ path: string, data: object, operation?: "set" | "update" | "decrement" | "bump" | "merge" }>) => Promise<void>} commit
 * @property {(documentPath: string) => Promise<any | null>} read
 * @property {(organizationId: string) => Promise<Array<any>>} [listLedgerByOrganization]
 * @property {(collectionPath: string, since: Date) => Promise<Array<any>>} [listCreatedSince]
 * @property {() => Promise<any>} serverTimestamp
 */

const values = (constant) => new Set(Object.values(constant));

const requiredText = (value, label) => {
  const text = String(value ?? "").trim();
  if (!text) throw new Error(`Missing ${label}`);
  return text;
};

const requiredInt = (value, label, { min }) => {
  const number = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isInteger(number)) throw new Error(`Invalid ${label}`);
  if (number < min) throw new Error(`Invalid ${label}`);
  return number;
};

/**
 * Firestore 를 읽고 쓰는 기본 구현. firebase 모듈은 호출 시점에만 불러온다 —
 * product-repository.js 의 createFirestoreProductStore 와 같은 방식이다.
 *
 * 규칙 테스트는 에뮬레이터의 firestore 를 넘겨 이 배치를 그대로 돌린다.
 *
 * @param {{ firestore?: any }} [options]
 */
export function createFirestorePassStore(options = {}) {
  const load = () => import("firebase/firestore");
  return {
    list: async (collectionPath) => {
      const { collection, getDocs, getFirestore } = await load();
      const snapshot = await getDocs(collection((options.firestore || getFirestore()), collectionPath));
      return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
    },
    /* 그 시각 이후에 발급된 회원권만. 명단의 가벼운 갱신이 쓴다 (roster-refresh.js) --
       전체를 다시 읽으면 강사 한 명에게 천 건이 넘는다. createdAt 하나에 거는
       범위라 기본 색인으로 된다. */
    listCreatedSince: async (collectionPath, since) => {
      const { collection, getDocs, getFirestore, query, where } = await load();
      const snapshot = await getDocs(query(
        collection((options.firestore || getFirestore()), collectionPath),
        where("createdAt", ">=", since),
      ));
      return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
    },
    /* writeBatch 는 전부 쓰이거나 전부 안 쓰인다. 회원권과 원장 항목이 갈라져
       저장되면 잔여 횟수의 근거가 사라지고, 원장은 고칠 수 없다.

       operation 을 나누는 이유: 담당 강사 교체는 회원권의 한 필드만 바꾼다.
       이것을 set 으로 쓰면 계약 금액도 잔여 횟수도 통째로 날아간다. */
    commit: async (writes) => {
      const { doc, getFirestore, writeBatch } = await load();
      const firestore = (options.firestore || getFirestore());
      const batch = writeBatch(firestore);
      for (const write of writes) {
        const reference = doc(firestore, write.path);
        if (write.operation === "bump") {
          /* 없으면 만들고, 있으면 더한다. 첫 수업에 update 를 쓰면 문서가 없어
             배치 전체가 실패한다 -- 차감까지 함께 죽는다. */
          const { increment } = await load();
          const { delta, ...fields } = write.data;
          const deltas = Object.fromEntries(
            Object.entries(delta || {}).map(([field, by]) => [field, increment(Number(by))]),
          );
          batch.set(reference, { ...fields, ...deltas }, { merge: true });
        } else if (write.operation === "decrement") {
          /* 읽어서 빼지 않는다. 두 강사가 같은 순간에 눌러도 하나가 다른 하나를
             덮어쓰지 않도록 서버가 더한다. */
          const { increment } = await load();
          const deltas = Object.fromEntries(
            Object.entries(write.data).map(([field, by]) => [field, increment(Number(by))]),
          );
          batch.update(reference, deltas);
        } else if (write.operation === "update") batch.update(reference, write.data);
        /* 합쳐 쓴다. 확정이 일정 문서를 통째로 덮으면 종류 · 방 · 수정 번호가
           사라져, 확정을 되돌렸을 때 그 수업을 다시 그릴 수 없다 (2026-10-31). */
        else if (write.operation === "merge") batch.set(reference, write.data, { merge: true });
        else batch.set(reference, write.data);
      }
      await batch.commit();
    },
    read: async (documentPath) => {
      const { doc, getDoc, getFirestore } = await load();
      const snapshot = await getDoc(doc((options.firestore || getFirestore()), documentPath));
      return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
    },
    /* 센터 전체의 원장. 잔여 점검이 쓴다.
       회원권마다 하위 컬렉션을 따로 읽으면 회원권 수만큼 질의가 나간다 --
       200건이면 200번이다. collectionGroup 한 번이면 끝나고, 인덱스는 이미
       있다 (organizationId + occurredAt). 이름은 paths.js 의 ledger 와 같다. */
    listLedgerByOrganization: async (organizationId) => {
      const { collectionGroup, getDocs, getFirestore, orderBy, query, where } = await load();
      const snapshot = await getDocs(query(
        collectionGroup((options.firestore || getFirestore()), "ledger"),
        where("organizationId", "==", organizationId),
        orderBy("occurredAt", "asc"),
      ));
      return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
    },
    serverTimestamp: async () => {
      const { serverTimestamp } = await load();
      return serverTimestamp();
    },
  };
}

/**
 * 센터의 모든 회원권을 원장과 견줄 재료.
 *
 * 질의 둘로 끝난다 -- 회원권 목록 하나, 원장 전체 하나. 회원권마다 하위
 * 컬렉션을 읽으면 200건짜리 센터에서 201번 나간다.
 *
 * @param {string} organizationId
 * @param {{ store?: PassStore }} [options]
 * @returns {Promise<Array<{ pass: any, entries: Array<any> }>>}
 */
export async function loadPassReconcileRows(organizationId, options = {}) {
  const { store = createFirestorePassStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const [passes, entries] = await Promise.all([
    listPasses(organization, { store, includeExpired: true }),
    /* 이 메서드가 없는 저장소는 테스트용 가짜뿐이다. 없으면 원장이 비고, 점검은
       "확인 불가" 로 센다 -- 없는 것을 0 으로 치고 "안 맞는다" 고 하지 않는다. */
    store.listLedgerByOrganization ? store.listLedgerByOrganization(organization) : [],
  ]);
  const byPass = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const passId = String(entry?.passId ?? "").trim();
    if (!passId) continue;
    if (!byPass.has(passId)) byPass.set(passId, []);
    byPass.get(passId).push(entry);
  }
  return (Array.isArray(passes) ? passes : [])
    .map((pass) => ({ pass, entries: byPass.get(String(pass?.id ?? "")) || [] }));
}

const passesCollection = (organizationId) => {
  // paths.pass 로 문서 경로를 만든 뒤 마지막 한 칸을 떼어 컬렉션 경로를 얻는다.
  // 컬렉션 이름 리터럴을 여기에 다시 적지 않기 위해서다.
  const documentPath = paths.pass(organizationId, "placeholder");
  return documentPath.slice(0, documentPath.lastIndexOf("/"));
};

const byIssuedAtDesc = (left, right) => {
  const round = (pass) => Number(pass.purchaseRound) || 0;
  if (round(left) !== round(right)) return round(right) - round(left);
  return String(right.id || "").localeCompare(String(left.id || ""));
};

/**
 * 회원권 목록. 최근 차수가 앞이다.
 *
 * 거르는 일은 클라이언트에서 한다 -- client-repository 와 같은 이유이고, 같은
 * 규모에서 같은 선택이다. 회원별·상태별 조합마다 복합 인덱스를 만들지 않는다.
 *
 * @param {string} organizationId
 * @param {{ clientId?: string, includeExpired?: boolean, store?: PassStore }} [options]
 */
export async function listPasses(organizationId, options = {}) {
  const { clientId = "", includeExpired = true, store = createFirestorePassStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  // 조회 실패는 빈 목록이 아니라 RepositoryReadError 로 나간다 -- repository-read.js 참고.
  const found = await readCollection({
    feature: "pass_directory",
    path: passesCollection(organization),
    read: (path) => store.list(path),
  });
  return found
    /* 듀엣은 짝의 화면에서도 같은 회원권이 보여야 한다. 대표만 보면 짝에게는
       "회원권 없음" 이 되고, 잔여도 여정도 단가도 그 사람에게만 사라진다. */
    .filter((pass) => (clientId ? passBelongsTo(pass, clientId) : true))
    .filter((pass) => (includeExpired ? true : pass.status === PASS_STATUS.ACTIVE))
    .sort(byIssuedAtDesc);
}

/**
 * 그 시각 이후에 발급된 회원권. 명단의 가벼운 갱신이 쓴다 (roster-refresh.js).
 *
 * 저장소가 범위 조회를 모르면(테스트 저장소 · 옛 주입) 전체를 읽어 거른다 --
 * 결과는 같고 읽는 양만 다르다.
 *
 * @param {string} organizationId @param {Date} since
 * @param {{ store?: PassStore }} [options]
 */
export async function listPassesIssuedSince(organizationId, since, options = {}) {
  const { store = createFirestorePassStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  if (!(since instanceof Date) || !Number.isFinite(since.getTime())) throw new Error("Invalid since");
  const path = passesCollection(organization);
  const found = await readCollection({
    feature: "pass_directory_since",
    path,
    read: (collectionPath) => (typeof store.listCreatedSince === "function"
      ? store.listCreatedSince(collectionPath, since)
      : store.list(collectionPath)),
  });
  return found.filter((pass) => toDate(pass.createdAt).getTime() >= since.getTime());
}

/**
 * 발급. 회원권과 원장의 발급 항목을 한 배치로 쓴다.
 *
 * delta 는 총 회차(기준 + 서비스)다. 서비스 회차도 차감되는 수업이므로 잔여
 * 횟수에 들어가야 하고, 들어가지 않으면 마지막 두 번의 수업이 근거 없이
 * 사라진다.
 *
 * occurredAt 은 createdAt 과 같다. 차감은 밤에 몰아 입력하는 일이 있어 규칙이
 * 7일 창을 열어 두지만, 발급은 그 자리에서 일어난다.
 *
 * @param {string} organizationId
 * @param {{
 *   clientId: string, locationId: string, productId: string, productName?: string,
 *   payCategory: string,
 *   totalSessions: number, contractPrice: number, instructorId: string, createdBy: string,
 *   serviceSessions?: number, purchaseRound?: number, paymentMethod?: string,
 *   paymentBreakdown?: Record<string, number>, balance?: number,
 *   balanceEdited?: boolean, paymentNote?: string,
 *   unitPrice?: number, fullRoomRate?: number, expiresAt?: Date | string,
 *   manualUnitPrice?: number, unitPriceReason?: string, issuerRole?: string,
 *   flowPostId?: string, flowBypassReason?: string,
 *   passId?: string, entryId?: string, clientIds?: Array<string>,
 * }} input
 * @param {{ store?: PassStore, newId?: () => string }} [options]
 */
export async function issuePass(organizationId, input, options = {}) {
  const {
    store = createFirestorePassStore(),
    newId = () => globalThis.crypto?.randomUUID?.() || `pass-${Date.now()}`,
  } = options;
  const organization = requiredText(organizationId, "organizationId");
  const payCategory = requiredText(input?.payCategory, "payCategory");
  /* 결제 수단은 기본값이 없다 (2026-11-07 대표 결정). 전에는 비면 카드였고,
     현금으로 받고 손대지 않은 회원권이 카드로 박혀 공급가액(부원장 단가의
     분자)이 1.1 로 나뉘었다 -- 원장은 고칠 수 없다. */
  const paymentMethod = requiredText(input?.paymentMethod, "paymentMethod");
  /* 옛 값(제로페이 · 바우처)은 여기서 거부된다. 읽기는 하지만 **새로 만들지는
     않는다** -- 접어 둔 수단으로 다시 발급되면 변환이 끝나지 않는다. */
  if (!values(PAYMENT_METHOD).has(paymentMethod)) throw new Error("Invalid paymentMethod");
  const mixed = paymentMethod === PAYMENT_METHOD.MIXED;
  /* 복합결제의 수단별 금액. **복합결제가 아니면 넣지 않는다** -- 네 칸이 전부
     0 인 객체가 단일 결제 회원권에 붙으면, 매출 집계가 그것을 "쪼갠 적이 있는
     계약" 으로 읽고 수단별 합계가 0 쪽으로 샌다. */
  const paymentBreakdown = mixed ? readPaymentBreakdown(input?.paymentBreakdown) : null;
  /* 잔금. 단일 결제든 복합결제든 들고 있다 (대표 결정: 단일은 0). 합계와
     어긋나도 막지 않는다 -- FC 가 판단할 일이라고 대표가 정했다. */
  const balance = requiredInt(input?.balance ?? 0, "balance", { min: 0 });
  const balanceEdited = input?.balanceEdited === true;
  /* 기타결제의 "내용". 제로페이 · 평생교육바우처처럼 **무엇이었는지**가 여기
     남는다. 수단을 하나로 접으면서 잃을 뻔한 글자다. */
  const paymentNote = String(input?.paymentNote ?? "").trim().slice(0, PAYMENT_NOTE_MAX);

  const totalSessions = requiredInt(input?.totalSessions, "totalSessions", { min: 1 });
  const serviceSessions = requiredInt(input?.serviceSessions ?? 0, "serviceSessions", { min: 0 });
  const contractPrice = requiredInt(input?.contractPrice, "contractPrice", { min: 0 });
  const purchaseRound = requiredInt(input?.purchaseRound ?? 1, "purchaseRound", { min: 1 });
  /* 단가가 어디서 오든 -- 표, 담당 강사의 풀방금액, 직접 입력 -- 정해지지
     않으면 여기서 거부된다. 물어보지 않고 0원으로 발급되면 그 수업들이 통째로
     무보수로 기록되고, 원장은 고칠 수 없다. */
  /* 발급하는 사람이 기준 단가를 직접 정할 수 있다 (2026-11-07 대표 결정 2·3).
     바뀌는 것은 기준값 하나이고 차감 판정은 그대로 그 위에 선다. 역할 검사와
     "제안값과 다르면 사유" 는 resolveIssueUnitPrice 가 한다 (pay-rates.mjs). */
  const issuePrice = resolveIssueUnitPrice(payCategory, {
    unitPrice: input?.unitPrice,
    fullRoomRate: input?.fullRoomRate,
    manualUnitPrice: input?.manualUnitPrice,
    unitPriceReason: input?.unitPriceReason,
    issuerRole: input?.issuerRole,
  });
  const unitPrice = issuePrice.unitPrice;

  const clientId = requiredText(input?.clientId, "clientId");
  /* 듀엣이면 둘. 없으면 대표 한 명짜리 배열이 된다 -- 1:1 회원권도 같은 모양을
     들고 있어야 읽는 쪽이 갈래를 만들지 않는다. */
  const clientIds = normalizePassClientIds(clientId, input?.clientIds);
  /* 계약서에 적힌 만료일. 회원이 가장 자주 묻는 값이라 지어내지 않고 받는다. */
  const expiresAt = input?.expiresAt instanceof Date ? input.expiresAt : new Date(String(input?.expiresAt ?? ""));
  if (!Number.isFinite(expiresAt.getTime())) throw new Error("Invalid expiresAt");
  const locationId = requiredText(input?.locationId, "locationId");
  const productId = requiredText(input?.productId, "productId");
  /* 상품 이름을 회원권에 함께 박는다. **id 는 사람이 읽을 것이 아니다.**

     이름을 안 박았을 때 카드가 productId 를 제목으로 썼고, 앱 발급분은 그것이
     상품 문서의 id 라 긴 식별자가 회원 화면에 떴다. 상품 목록에서 찾으면 되지만
     그 조회는 상품이 지워지거나 이름이 바뀌면 끊긴다 -- **팔릴 때의 이름**이
     그 회원권의 이름이어야 한다. 계약 금액과 단가를 발급 시점에 박는 것과 같은
     이유다.

     없으면 넣지 않는다. 규칙의 passes create 는 hasAll(하한)이라 칸이 하나
     늘어도 거부되지 않지만, 빈 문자열을 박으면 "이름이 없다" 와 "이름이 빈
     문자열이다" 가 구별되지 않는다. */
  const productName = String(input?.productName ?? "").trim();
  const instructorId = requiredText(input?.instructorId, "instructorId");
  const createdBy = requiredText(input?.createdBy, "createdBy");

  /* 플로우 발급 대기와 잇기 (2026-11-24). 켜져 있는지(scheduleSync.flowPtGate)는 화면과 규칙이 본다 -- 여기서는
     받은 값을 그대로 박고, 글을 골랐으면 같은 배치에서 그 글을 issued 로 바꾼다 (functions/shared/flow-pt-queue.mjs). */
  const flowPostId = String(input?.flowPostId ?? "").trim();
  const flowBypassReason = String(input?.flowBypassReason ?? "").trim().slice(0, FLOW_BYPASS_REASON_MAX);
  if (flowPostId && !/^[0-9A-Za-z_-]{1,40}$/.test(flowPostId)) throw Object.assign(new Error("Invalid flowPostId"), { code: "flow_post_invalid" });
  if (flowBypassReason && flowBypassReason.length < FLOW_BYPASS_REASON_MIN) throw Object.assign(new Error("Invalid flowBypassReason"), { code: "flow_bypass_reason_short" });
  if (flowPostId && flowBypassReason) throw Object.assign(new Error("Both flowPostId and flowBypassReason"), { code: "flow_pt_both" });

  const passId = String(input?.passId || newId());
  const entryId = String(input?.entryId || `${passId}_issue`);
  const stampedAt = await store.serverTimestamp();
  const totalCount = totalSessions + serviceSessions;

  const pass = {
    organizationId: organization,
    clientId,
    /* 대표를 포함한 전부. 1:1 이면 길이 1 이다 -- 옛 회원권에는 이 필드가 없고,
       읽는 쪽(passClientIds)이 그때 대표 한 명으로 읽는다. */
    clientIds,
    locationId,
    productId,
    ...(productName ? { productName } : {}),
    category: payCategory,
    totalSessions,
    serviceSessions,
    contractPrice,
    /* 계약 금액에서 부가세를 뺀 값. 부원장의 5:5 는 이 숫자를 반으로 접는다
       (deduction-pricing.js 판정 1) -- 카드 110만이면 100만이다.

       발급 시점에 박는다. 세율이 바뀌어도, 결제 수단을 나중에 고쳐도, 이미
       팔린 회원권의 급여 근거는 그때의 것이어야 한다. 담당 강사가 지금
       부원장이 아니어도 넣는다 -- 부원장 지정은 나중에 일어날 수 있고, 그때
       이 값이 없으면 발급 조건이 아니라 그 시점의 세율로 계산된다. */
    netContractPrice: netContractPriceFor(contractPrice, paymentMethod, paymentBreakdown),
    paymentMethod,
    ...(paymentBreakdown ? { paymentBreakdown } : {}),
    balance,
    ...(balanceEdited ? { balanceEdited: true } : {}),
    ...(paymentNote ? { paymentNote } : {}),
    purchaseRound,
    remainingCount: totalCount,
    expiresAt,
    /* 발급 시점에는 아직 아무도 넘겨받지 않았다. 담당이 교체되면 true 가 되고,
       그 뒤로 이 회원권의 차감은 판정 2 (인수인계 25,000)를 탄다. */
    handedOver: false,
    /* 판정 4 가 쓰는 기준값이며, 이 회원권의 실제 단가가 아니다.
       (deduction-pricing.js)

       차감 한 회차가 얼마인지는 그때 판정이 정한다 -- 부원장이면 계약 금액의
       5:5, 인수인계받았거나 이 강사에게 20회 미만이면 25,000 이고, 이 값은
       쓰이지 않는다. 앞의 셋 중 어느 것에도 걸리지 않을 때에만 이 숫자가 그
       회차의 단가가 된다.

       그래도 발급 시점에 박아 둔다. 표가 나중에 바뀌어도, 담당 강사의 풀방금액이
       나중에 올라도, 이 회원권이 팔린 조건은 그때의 것이어야 한다. */
    baseUnitPrice: unitPrice,
    /* 기준값이 어디서 왔는가 -- table · full_room_rate · product · manual.
       manual 이면 원래 제안값(standardUnitPrice)과 사유가 함께 남는다. 누가는
       createdBy 다. 규칙의 passes create 는 hasAll(하한)이라 칸이 늘어도
       거부되지 않는다. */
    unitPriceSource: issuePrice.source,
    ...(issuePrice.standardUnitPrice !== null ? { standardUnitPrice: issuePrice.standardUnitPrice } : {}),
    ...(issuePrice.reason ? { unitPriceReason: issuePrice.reason } : {}),
    /* 이 회원권에서 이미 나간 service 차감 수. 센터가 급여를 주는 서비스는
       회원권당 1회분뿐이고, 두 번째부터는 판정 0 이 0원으로 만든다. */
    serviceUsed: 0,
    instructorId,
    status: PASS_STATUS.ACTIVE,
    createdAt: stampedAt,
    createdBy,
    ...(flowPostId ? { flowPostId } : {}),
    ...(flowBypassReason ? { flowBypassReason } : {}),
  };

  const entry = {
    organizationId: organization,
    passId,
    clientId,
    locationId,
    type: LEDGER_ENTRY_TYPE.ISSUE,
    delta: totalCount,
    category: payCategory,
    unitPrice,
    instructorId,
    occurredAt: stampedAt,
    createdAt: stampedAt,
    createdBy,
  };

  await store.commit([
    { path: paths.pass(organization, passId), data: pass },
    { path: paths.passLedgerEntry(organization, passId, entryId), data: entry },
    ...(flowPostId ? [{
      operation: /** @type {"update"} */ ("update"),
      path: `organizations/${organization}/${FLOW_PT_COLLECTION}/${flowPostId}`,
      data: { state: FLOW_PT_STATE.ISSUED, handledBy: createdBy, handledAt: stampedAt, passId },
    }] : []),
  ]);
  return { passId, entryId, pass, entry };
}

/**
 * 담당 강사 교체.
 *
 * 과거 항목은 손대지 않는다. 이미 차감된 회차는 그 항목의 instructorId 가 들고
 * 있어 그 시점 강사의 급여로 확정돼 있고, 남은 회차는 새 강사가 차감하면서
 * 새 강사의 급여가 된다. 그래서 바뀌는 것은 passes 문서의 instructorId 하나다.
 *
 * transfer 항목에는 category 와 unitPrice 를 넣지 않는다. 교체는 돈이 오가는
 * 일이 아니라 이 두 필드에 넣을 참값이 없고, 자리를 채우려고 아무 값이나 넣으면
 * 급여를 카테고리별로 묶는 계산에 그 거짓이 섞여 든다. 없는 것은 없다고 둔다.
 *
 * @param {string} organizationId
 * @param {string} passId
 * @param {{
 *   clientId: string, fromInstructorId: string, toInstructorId: string,
 *   locationId: string, createdBy: string, entryId?: string,
 *   clientIds?: Array<string>,
 * }} input
 *   clientIds 듀엣이면 두 사람 모두
 * @param {{ store?: PassStore, newId?: () => string }} [options]
 *
 * ── 누적은 따라가지 않는다 (2026-10-23 대표 결정) ──
 * **새 강사의 누적은 새 강사가 실제로 한 수업만 센다.** 전 강사의 누적을
 * 더하면 새 강사는 한 번도 보지 않은 회원을 "이미 20회 넘긴 회원" 으로
 * 물려받고, 첫 수업부터 기준 단가가 된다.
 *
 * 회원권 자체는 그대로 인수인계 단가다 (handedOver → 판정 2). 남은 회차
 * 전부가 신규 단가이므로 누적을 옮기지 않아도 단가는 낮게 유지된다 -- 둘은
 * 다른 층위다.
 */
export async function transferPassInstructor(organizationId, passId, input, options = {}) {
  const {
    store = createFirestorePassStore(),
    newId = () => globalThis.crypto?.randomUUID?.() || `transfer-${Date.now()}`,
  } = options;
  const organization = requiredText(organizationId, "organizationId");
  const id = requiredText(passId, "passId");
  const clientId = requiredText(input?.clientId, "clientId");
  const fromInstructorId = requiredText(input?.fromInstructorId, "fromInstructorId");
  const toInstructorId = requiredText(input?.toInstructorId, "toInstructorId");
  // 같은 사람으로의 교체는 이력만 어지럽힌다. 화면이 실수로 보내는 것을 여기서 막는다.
  if (fromInstructorId === toInstructorId) throw new Error("Invalid toInstructorId");
  const locationId = requiredText(input?.locationId, "locationId");
  const createdBy = requiredText(input?.createdBy, "createdBy");

  const entryId = String(input?.entryId || `${id}_transfer_${newId()}`);

  const stampedAt = await store.serverTimestamp();

  const entry = {
    organizationId: organization,
    passId: id,
    clientId,
    locationId,
    type: LEDGER_ENTRY_TYPE.TRANSFER,
    delta: 0,
    fromInstructorId,
    toInstructorId,
    occurredAt: stampedAt,
    createdAt: stampedAt,
    createdBy,
  };

  /* 회원권의 주인이 바뀌었는데 이력이 없거나, 이력만 있고 주인이 그대로이면
     둘 다 틀린 상태다. 발급과 같은 이유로 한 배치에 묶는다. */
  await store.commit([
    { path: paths.passLedgerEntry(organization, id, entryId), data: entry },
    /* set 이 아니라 update 다. set 이면 계약 금액도 잔여 횟수도 통째로 날아간다.
       handedOver 를 함께 올린다 -- 담당만 바뀌고 이 플래그가 안 서면 새 강사가
       인수인계 단가가 아니라 기준 단가를 받는다. */
    {
      path: paths.pass(organization, id),
      data: { instructorId: toInstructorId, handedOver: true },
      operation: "update",
    },
    { path: `organizations/${organization}/clients/${clientId}`, operation: "update",
      data: { [`photoAccessRevoked.${fromInstructorId}`]: true, [`photoAccessRevoked.${toInstructorId}`]: false } },
  ]);
  /* carriedSessions 는 **늘 빈 배열이다** (2026-10-23). 부르는 쪽이 이 칸을
     읽고 있어 모양은 남긴다 -- 없애면 undefined 를 세게 된다. */
  return { passId: id, entryId, entry, carriedSessions: [] };
}

/* ── 출석 체크(차감) ───────────────────────────────────────────────────────
   차감 한 번이 세 문서를 건드린다.

     lessons/{lessonId}                        이 차감이 가리키는 수업
     lessons/{lessonId}/participants/{client}  누가 그 수업에 왔는가
     passes/{passId}/ledger/{entryId}          급여의 근거
     passes/{passId}.remainingCount            잔여 횟수

   규칙이 deduct 에 lessonId 를 필수로 요구한다. 아직 일정 기능과 이어지지
   않았지만, 그 요구를 규칙에서 푸는 대신 수업 문서를 함께 만든다.

     - 원장은 append-only 다. lessonId 없이 쌓인 항목은 나중에 채울 수 없고,
       "이 급여가 어느 수업에서 나왔나"를 영영 답할 수 없게 된다.
     - 없는 수업을 가리키는 id 를 지어 넣는 것은 더 나쁘다. 참조가 깨진 채로
       남고, 그 사실을 아무도 모른다.
     - 수업 문서를 만드는 데 드는 비용은 같은 배치에 쓰기 두 번뿐이고, 나중에
       일정과 이을 때 그 데이터가 이미 자리에 있다.

   단가는 회원권에 박힌 값을 그대로 쓴다. 표도 강사의 풀방금액도 다시 보지
   않는다 -- 발급 뒤에 그것들이 바뀌어도 이 회원권의 급여는 움직이지 않는다.
   ────────────────────────────────────────────────────────────────────────── */

/** 규칙이 occurredAt 을 이 창 안으로 제한한다. 화면도 같은 범위만 고르게 한다. */
/* 2026-11-19 대표: 7일 → 14일. 규칙(firestore.foundation.rules 원장 occurredAt)과 같은 숫자다. */
export const DEDUCT_BACKDATE_LIMIT_DAYS = 14;

/**
 * 이 수업을 확정(차감)할 수 있는 **마지막 순간** -- occurredAt + 14일.
 *
 * 규칙의 `occurredAt > request.time - duration.value(14, "d")` 와 같은 선이다: 지금이
 * 이 시각과 **같거나 지났으면** 거절된다. 확정 전 검사(deductPass)와 "확인할 수업" 큐
 * (lesson-queue.js)가 이 하나를 쓴다 -- 둘이 따로 세면 큐에는 남아 있는데 누르면
 * 거절되거나, 아직 확정할 수 있는데 큐에서 사라진다 (2026-11-07 대표).
 *
 * occurredAt 은 수업 시작 시각이다 (settlementTime: 기기 날짜 + 시작 시각).
 *
 * @param {Date | number | string} occurredAt
 * @returns {Date | null} 시각을 못 읽으면 null
 */
export function settleDeadline(occurredAt) {
  const at = occurredAt instanceof Date ? occurredAt : new Date(occurredAt);
  if (!Number.isFinite(at.getTime())) return null;
  return new Date(at.getTime() + DEDUCT_BACKDATE_LIMIT_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * 차감 시각이 창을 벗어나는 세 가지 이유.
 *
 * 규칙도 같은 창을 본다(occurredAt <= request.time, 그리고 7일). 여기서 먼저
 * 막는 것은 **무엇이 문제인지 말해 주기 위해서**다 -- 규칙이 거부하면
 * permission-denied 한 줄만 남고, 미래인지 오래됐는지 아무도 모른다.
 */
export const DEDUCT_WINDOW = Object.freeze({
  /** 날짜로 읽을 수 없다. */
  INVALID: "occurred_at_invalid",
  /** 아직 일어나지 않은 수업이다. */
  FUTURE: "occurred_at_future",
  /** 7일보다 오래됐다. 되돌릴 수 없는 기록이라 창을 둔다. */
  TOO_OLD: "occurred_at_too_old",
});

const deductionWindowError = (code) => Object.assign(new Error(code), { code });

/**
 * 양도가 막힌 이유를 코드와 함께 던진다.
 *
 * 화면이 "듀엣이라 안 된다" 와 "회차가 모자란다" 를 다른 문구로 말할 수 있어야
 * 한다. 한 문구로 뭉개면 대표는 무엇을 고쳐야 하는지 알 수 없다.
 *
 * @param {{ code?: string, limit?: number }} blocked
 */
const transferBlockedError = (blocked) => {
  const code = String(blocked?.code || "transfer_blocked");
  return Object.assign(new Error(code), { code, limit: blocked?.limit });
};

/**
 * 잔여 횟수. 정수가 아니면 0 으로 본다 -- 규칙이 remainingCount 를 int 로만
 * 받으므로, 문자열로 저장된 값을 화면이 숫자처럼 보여 주면 누를 수는 있는데
 * 서버가 거부하는 회원권이 된다.
 *
 * @param {any} pass
 */
export function remainingCountOf(pass) {
  const count = pass?.remainingCount;
  return typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : 0;
}

/**
 * 만료일이 지났는가.
 *
 * status 는 사람이나 배치가 바꿔 주기 전까지 active 로 남는다. 만료일만 지나고
 * status 가 그대로인 회원권이 반드시 생기므로, 날짜도 함께 본다 -- 그러지 않으면
 * 화면이 쓸 수 없는 회차를 "남았다"고 말한다. 분쟁 때 여는 화면이라 그 숫자가
 * 곧 근거가 된다.
 *
 * 만료일이 없는 회원권은 만료되지 않은 것으로 본다. 이 필드가 생기기 전에
 * 발급된 건을 하루아침에 못 쓰게 만들 수는 없다.
 *
 * @param {any} pass @param {Date} [now]
 */
export function isExpiredPass(pass, now = new Date()) {
  const at = pass?.expiresAt;
  if (at === undefined || at === null || at === "") return false;
  const expiry = toDate(at);
  if (!Number.isFinite(expiry.getTime())) return false;
  return expiry.getTime() < now.getTime();
}

/** 차감할 수 있는 회원권인가. 화면이 목록에서 거르는 데 쓴다. @param {any} pass @param {Date} [now] */
export function hasActivePassBalance(pass, now = new Date()) {
  return pass?.status === PASS_STATUS.ACTIVE && remainingCountOf(pass) > 0 && !isExpiredPass(pass, now);
}

export function isDeductablePass(pass, now = new Date()) {
  return hasActivePassBalance(pass, now) && !isPassHeld(pass, now);
}

/**
 * 한 회차를 차감한다. 위 네 가지를 한 배치로 쓴다.
 *
 * @param {string} organizationId
 * @param {any} pass 회원권 문서 (id, clientId, locationId, category, baseUnitPrice,
 *   contractPrice, totalSessions, serviceSessions, handedOver, serviceUsed,
 *   remainingCount)
 * @param {{
 *   instructorId: string, createdBy: string, occurredAt: Date, isDeputyDirector?: boolean,
 *   title?: string,
 *   lessonId?: string, entryId?: string,
 *   attendanceByClientId?: Record<string, string>,
 * }} input
 * @param {{ store?: PassStore, newId?: () => string, now?: () => Date }} [options]
 */
export async function deductPass(organizationId, pass, input, options = {}) {
  const {
    store = createFirestorePassStore(),
    newId = () => globalThis.crypto?.randomUUID?.() || `lesson-${Date.now()}`,
    now = () => new Date(),
  } = options;
  const organization = requiredText(organizationId, "organizationId");
  const passId = requiredText(pass?.id || pass?.passId, "passId");
  const clientId = requiredText(pass?.clientId, "clientId");
  const locationId = requiredText(pass?.locationId, "locationId");
  const instructorId = requiredText(input?.instructorId, "instructorId");
  const createdBy = requiredText(input?.createdBy, "createdBy");

  /* 잔여가 없는 회원권은 여기서 막는다. 원장은 고칠 수 없으므로 음수 잔여가
     한 번 생기면 그 회원권의 기록은 영영 앞뒤가 안 맞는다.

     **주입받은 시계로 본다.** 이 함수는 now 를 옵션으로 받으면서 만료 판정만
     진짜 시계를 보고 있었다 -- 한 번의 차감 안에서 두 개의 "지금" 이 쓰인
     셈이고, 그래서 시계를 옮긴 테스트가 무너졌다. 운영에서는 둘이 같은 값이라
     동작이 바뀌지 않는다. */
  /* 홀딩은 수업 시각으로 본다 (holdBlocksLesson). 홀딩 전에 한 수업은 지금
     홀딩 중이어도 차감한다 -- 규칙도 원장 occurredAt 으로 같은 선을 긋는다. */
  if (holdBlocksLesson(pass, input?.occurredAt, now())) throw Object.assign(new Error("pass_on_hold"), { code: "pass_on_hold" });
  if (!hasActivePassBalance(pass, now())) throw new Error("Missing remainingCount");

  const category = requiredText(pass?.category, "category");
  /* 개명 전에 발급된 회원권은 이 값을 unitPrice 라는 이름으로 들고 있다. 이름만
     바뀌었고 값의 뜻은 같으므로 옛 이름도 읽는다 -- 읽지 않으면 이미 팔린
     회원권이 차감되지 않고, 그 회원권을 다시 발급할 방법은 없다.

     규칙은 create 에서 baseUnitPrice 를 요구하므로 새로 발급되는 것은 모두 새
     이름이다. 이 한 줄은 옛 데이터를 위한 것이고, 그 데이터가 다 소진되면
     지워도 된다. */
  const baseUnitPrice = Number.isInteger(pass?.baseUnitPrice) ? pass.baseUnitPrice : pass?.unitPrice;
  /* 그래도 없으면 지어내지 않는다. 표에서 다시 읽으면 그 사이 바뀐 단가가 지난
     회원권에 소급되고, 0 을 넣으면 그 수업이 무보수가 된다. */
  if (!Number.isInteger(baseUnitPrice) || baseUnitPrice < 0) throw new Error("Missing baseUnitPrice");

  /* 부원장인가. 조직 컨텍스트가 들고 있는 값이다 -- 로그인할 때 읽은 내
     membership 에서 온다 (organization-context.js).

     기본값을 두지 않는다. 호출하는 쪽이 빠뜨리면 부원장의 수업이 통째로 신규
     단가로 기록되고, 원장은 append-only 라 고칠 수 없다. 조용히 false 로 가느니
     여기서 멈춘다. */
  const isDeputyDirector = input?.isDeputyDirector;
  if (typeof isDeputyDirector !== "boolean") throw new Error("Missing isDeputyDirector");
  /* 차감 시점의 직급. 판정 1.5 가 본다 (deduction-pricing.mjs).

     없으면 빈 문자열이고 판정 1.5 는 그냥 지나간다 -- 직급을 못 읽었다고
     차감이 막히면 안 된다. isDeputyDirector 와 다른 선인 이유: 저쪽은 없으면
     5:5 를 못 세어 금액 자체가 틀리고, 이쪽은 없으면 일반 강사 단가로 떨어져
     기존과 같다. */
  const title = String(input?.title ?? "").trim();

  /* 세 가지가 서로 다른 일이다. 한 문구로 뭉개면 화면이 "Invalid occurredAt" 만
     보여 주고, 대표는 날짜가 미래인지 너무 오래됐는지 알 수 없다.

     실제로 그렇게 끝났다 -- 아직 시작하지 않은 수업을 확정했는데 화면이
     "차감이 저장되지 않았습니다 (Invalid occurredAt)" 라고만 말했다. */
  const occurredAt = input?.occurredAt instanceof Date ? input.occurredAt : new Date(String(input?.occurredAt ?? ""));
  if (!Number.isFinite(occurredAt.getTime())) throw deductionWindowError(DEDUCT_WINDOW.INVALID);
  const today = now();
  if (occurredAt.getTime() > today.getTime()) throw deductionWindowError(DEDUCT_WINDOW.FUTURE);
  // 규칙이 같은 창으로 막는다. 여기서 먼저 막는 것은 무엇이 문제인지 말해 주기 위해서다.
  // 큐(lesson-queue.js)도 같은 settleDeadline 으로 "지난 항목" 을 가른다.
  if (/** @type {Date} */ (settleDeadline(occurredAt)).getTime() <= today.getTime()) {
    throw deductionWindowError(DEDUCT_WINDOW.TOO_OLD);
  }

  /* 판정 3 이 보는 누적은 지금 이 순간의 값이어야 한다. 화면이 열릴 때 읽어
     두면 20회째에서 한 칸 뒤처지고, 그 한 회차만 신규 단가로 굳는다.

     두 강사가 같은 순간에 누르면 이 읽기가 서로의 증가를 못 볼 수 있다. 저장된
     누적은 서버가 더하므로 언제나 맞고, 어긋날 수 있는 것은 그 순간의 단가
     하나다 -- 같은 회원을 두 강사가 같은 초에 차감할 때에만 일어난다. */
  /* 듀엣이면 두 사람의 누적을 모두 읽고 적은 쪽을 쓴다. 판정 3 의 뜻이 "이
     강사가 이 회원을 아직 모른다" 이고, 한 명이 새 사람이면 그 수업은 강사에게
     아직 새 수업이다 (pass-clients.js pricingPriorSessions). */
  const clientIds = passClientIds(pass);
  const sessionsPerClient = await Promise.all(clientIds.map((id) => (
    readInstructorClientSessions(organization, instructorId, id, { store })
  )));
  const priorSessions = pricingPriorSessions(sessionsPerClient);

  /* 서비스 회차를 먼저 쓴다 (deduction-pricing.js 의 spendsServiceSession).
     그래서 이 한 회차의 성격은 회원권의 카테고리가 아니라 "몇 번째 차감인가"가
     정한다 -- 결제 회차가 남아 있어도 서비스가 남아 있으면 서비스부터다. */
  const spendsService = spendsServiceSession({
    category,
    serviceSessions: pass?.serviceSessions,
    serviceUsed: pass?.serviceUsed,
  });
  const pricingCategory = spendsService ? PAY_CATEGORY.SERVICE : category;
  /* 서비스 회차의 기준 단가는 회원권에 박혀 있지 않다. 회원권이 들고 있는 것은
     그 회원권이 팔린 카테고리의 기준값이고, 서비스는 팔린 것이 아니다.

     그래서 차감 시점에 표를 읽는다. 발급 시점을 고정하지 않는 것이 여기서는
     맞다 -- 이 값은 계약 조건이 아니라 센터가 정한 금액이고, 판정 2·3 의
     25,000(NEW_TO_INSTRUCTOR_UNIT_PRICE)과 같은 층위다. 그 둘도 차감 시점에
     읽는다. 서비스를 먼저 쓰므로 발급과 차감 사이가 가장 짧기도 하다.

     회원권 자체가 service 카테고리이면 박힌 값이 이미 그 금액이라 그대로 쓴다. */
  const pricingBaseUnitPrice = pricingCategory === category
    ? baseUnitPrice
    : defaultUnitPriceFor(PAY_CATEGORY.SERVICE);

  /* 여기서 이 한 회차가 얼마인지 정해진다. 확정본의 판정 순서를 그대로 옮긴
     순수 함수이고, 어느 판정이 이겼는지(rule)를 함께 돌려준다. */
  const { unitPrice, rule } = resolveDeductionUnitPrice({
    category: pricingCategory,
    baseUnitPrice: pricingBaseUnitPrice,
    /* 부원장 판정만 쓰는 값이라 여기서 읽지 못해도 던지지 않는다 -- null 로
       두고, 정말 부원장일 때에만 판정 1 이 "Invalid netContractPrice" 로 멈춘다.
       부원장이 아닌 회원권까지 결제 수단 때문에 차감이 막히면 안 된다. */
    netContractPrice: netContractPriceOf(pass),
    totalSessions: pass?.totalSessions,
    isDeputyDirector,
    title,
    handedOver: pass?.handedOver === true,
    priorSessions,
    serviceUsedCount: pass?.serviceUsed,
    /* 등록 횟수별 서비스 (2026-11-28): 수업료가 나가는 서비스 회차 수와 디오사A 여부. 미리보기와 같은 값. */
    passCategory: category,
    paidServiceSessions: paidServiceSessionsFor(pass).paid,
  });

  const lessonId = String(input?.lessonId || newId());
  const entryId = String(input?.entryId || `${lessonId}_deduct`);
  const stampedAt = await store.serverTimestamp();

  const lesson = {
    organizationId: organization,
    lessonId,
    clientId,
    clientIds,
    locationId,
    instructorId,
    startsAt: occurredAt,
    status: LESSON_STATUS.COMPLETED,
    /* 어느 회원권에서 뺐는가 (2026-10-31). 규칙이 이것으로 같은 배치의 원장 항목
       ({lessonId}_deduct)을 찾는다 -- "완료" 는 실제 차감과 함께일 때만 받는다.
       듀엣에서 회원권이 둘이면 두 번째 확정이 덮지만, 그 배치에도 자기 항목이 있다. */
    settledPassId: passId,
    createdAt: stampedAt,
    createdBy,
  };
  /* 듀엣이면 참가자 문서가 둘이다. 한 명이 노쇼여도 차감도 급여도 그대로지만,
     누가 왔고 누가 안 왔는지는 기록이 남아야 한다 -- 없으면 두 달 뒤 "그날 나는
     안 갔는데" 에 답할 것이 없다. */
  const attendanceOf = (id) => {
    const given = input?.attendanceByClientId?.[id];
    return values(ATTENDANCE_STATUS).has(String(given)) ? String(given) : ATTENDANCE_STATUS.ATTENDED;
  };
  const participants = clientIds.map((id) => ({
    path: paths.lessonParticipant(organization, lessonId, id),
    data: {
      organizationId: organization,
      lessonId,
      clientId: id,
      attendanceStatus: attendanceOf(id),
    },
  }));
  const entry = {
    organizationId: organization,
    passId,
    clientId,
    locationId,
    type: LEDGER_ENTRY_TYPE.DEDUCT,
    delta: -1,
    /* 회원권의 카테고리가 아니라 이 회차의 카테고리다. 급여가 카테고리별로
       묶이므로, 서비스 회차를 결제 카테고리로 적으면 그 금액이 1:1 매출로
       집계되고 원장은 고칠 수 없다. 되돌리기도 이 값을 보고 서비스 카운터를
       되돌린다 (correctDeduction). */
    category: pricingCategory,
    unitPrice,
    /* 왜 이 금액인가. 나중에 다시 계산할 수 없어서 함께 적는다 -- 그때의 누적
       횟수는 계속 올라가 사라지고, 부원장 지정과 서비스 사용 수도 그 뒤로
       움직인다. 이 한 글자가 없으면 반년 뒤 "왜 25,000 이냐"에 아무도 답할 수
       없다. 급여 화면이 이 값을 한 줄로 보여준다. */
    rule,
    /* 직급은 따로 적지 않는다. 규칙의 ledger create 가 닫힌 목록(hasOnly)이라
       칸을 하나 늘리면 규칙을 배포하기 전까지 **모든 차감이 거부된다** --
       급여 규칙 하나를 바꾸자고 전체를 규칙 배포에 묶을 이유가 없다.

       답은 이미 위 rule 에 있다: senior_title_event 가 적혀 있으면 그때 그
       강사가 점장이거나 팀장이었다는 뜻이다. 둘 중 어느 쪽이었는지는 남지
       않지만, 금액이 같아 급여를 설명하는 데는 쓰이지 않는다. */
    lessonId,
    instructorId,
    occurredAt,
    createdAt: stampedAt,
    createdBy,
  };

  await store.commit([
    /* 일정이 먼저 있다 (동기화 1단계) -- 그 문서 위에 "완료" 를 합쳐 쓴다. */
    { path: paths.lesson(organization, lessonId), data: lesson, operation: "merge" },
    ...participants,
    { path: paths.passLedgerEntry(organization, passId, entryId), data: entry },
    /* 잔여는 읽어서 빼지 않고 서버가 하나 줄인다. 두 강사가 같은 순간에 눌러도
       하나가 다른 하나를 덮어쓰지 않는다. 규칙은 계산된 값을 보고 -1 인지 따진다.
       서비스 카운터도 같은 이유로 같은 방식이고, 같은 update 에 얹는다 -- 차감과
       카운터가 갈라져 저장되면 다음 회차가 서비스인지 아닌지부터 틀린다.
       serviceUsed 는 두 가지를 가른다: 다음 차감이 서비스인가
       (spendsServiceSession), 그리고 그 서비스가 급여를 받는가 (판정 0). */
    {
      path: paths.pass(organization, passId),
      data: spendsService ? { remainingCount: -1, serviceUsed: 1 } : { remainingCount: -1 },
      operation: "decrement",
    },
    /* 이 강사가 이 회원에게 몇 회를 했는가. 급여 판정이 이 숫자를 보고 신규
       단가인지 기준 단가인지 가른다 (deduction-pricing.js 판정 3).
       원장으로는 셀 수 없다 -- 항목이 회원권마다 흩어져 있고, 세려면 센터
       전체를 훑어야 한다. 차감과 같은 배치라 둘이 어긋날 수 없다. */
    /* 듀엣이면 두 사람 모두 올린다. 강사는 그 시간에 두 사람을 각각 가르쳤고,
       한 명만 올리면 짝은 스무 번을 같이 하고도 영영 "처음 보는 회원" 으로
       남는다. 단가를 정할 때 둘 중 적은 쪽을 보는 것은 위에서 따로 한다. */
    /* **서비스 회차는 세지 않는다** (2026-10-13 대표 확정). 서비스는 따로
       정산하는 회차라 "이 강사와 몇 번 했는가" 에 들어가지 않는다.

       전에는 조건 없이 올렸다. 서비스를 먼저 쓰므로 회원권마다 앞쪽 몇
       회차가 서비스인데 그것이 전부 20 에 들어갔고, 그만큼 신규 단가 구간이
       일찍 끝났다 -- 강사가 받을 25,000 짜리 회차 몇 개가 조용히 사라졌다. */
    ...(spendsService ? [] : clientIds.map((id) => ({
      path: paths.instructorClientTotal(organization, instructorId, id),
      data: {
        organizationId: organization,
        instructorId,
        clientId: id,
        delta: { sessions: 1 },
      },
      operation: /** @type {"bump"} */ ("bump"),
    }))),
  ]);
  return { passId, lessonId, entryId, entry, lesson };
}

/* ── 회원 한 명의 회원권과 이력 ────────────────────────────────────────────
   분쟁이 생겼을 때 여는 자리다. "몇 회 남았나"와 "언제 무엇이 일어났나"가
   같은 화면에서 답해져야 한다.

   ── 왜 collectionGroup 을 쓰지 않는가 ──
   원장 항목은 clientId 를 들고 있지 않다. 가진 것은 passId 뿐이라, 회원 기준
   그룹 쿼리는 인덱스를 추가해서 되는 일이 아니라 append-only 기록에 필드를
   더해야 하는 일이다. 그리고 이미 쌓인 항목에는 그 필드가 영영 없다.

   회원권 쪽으로 도는 편이 맞기도 하다. 한 회원의 회원권은 차수만큼이라 보통
   한두 개, 많아야 다섯이다. 급여 집계가 그룹 쿼리를 쓰는 이유(강사 한 사람의
   한 달이 센터 전체에 흩어져 있다)가 여기서는 성립하지 않는다.

   그래서 인덱스도 규칙도 그대로다.
   ────────────────────────────────────────────────────────────────────────── */

const ledgerCollection = (organizationId, passId) => {
  const documentPath = paths.passLedgerEntry(organizationId, passId, "placeholder");
  return documentPath.slice(0, documentPath.lastIndexOf("/"));
};

/**
 * 회원권 하나의 원장. 발급·차감·담당 교체가 모두 들어 있다.
 *
 * @param {string} organizationId
 * @param {string} passId
 * @param {{ store?: PassStore }} [options]
 */
export async function listPassLedger(organizationId, passId, options = {}) {
  const { store = createFirestorePassStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const id = requiredText(passId, "passId");
  // 조회 실패는 빈 목록이 아니라 RepositoryReadError 로 나간다 -- repository-read.js 참고.
  return readCollection({
    feature: "pass_ledger",
    path: ledgerCollection(organization, id),
    read: (path) => store.list(path),
  });
}

/**
 * 지금 쓸 수 있는 회차의 합.
 *
 * 종료·취소된 회원권도, 만료일이 지난 회원권도 빼고 센다. 남은 숫자가 들어
 * 있더라도 그 회원권으로 수업할 수 없으므로, 더하면 화면이 실제보다 많이
 * 남았다고 말하게 된다 -- 분쟁 때 여는 화면이라 그 숫자가 곧 근거가 된다.
 *
 * @param {Array<any>} passes @param {Date} [now]
 */
export function activeRemainingTotal(passes, now = new Date()) {
  return (Array.isArray(passes) ? passes : [])
    .filter((pass) => pass?.status === PASS_STATUS.ACTIVE && !isExpiredPass(pass, now))
    .reduce((sum, pass) => sum + remainingCountOf(pass), 0);
}

/** 최신이 위. 같은 시각이면 발급이 차감보다 먼저 일어난 것으로 본다. */
const byOccurredAtDesc = (left, right) => {
  const gap = toDate(right.occurredAt).getTime() - toDate(left.occurredAt).getTime();
  if (gap !== 0 && Number.isFinite(gap)) return gap;
  const rank = (entry) => (entry.type === LEDGER_ENTRY_TYPE.ISSUE ? 1 : 0);
  return rank(left) - rank(right);
};

/**
 * 회원 한 명의 회원권과 그 원장 전체.
 *
 * 회원권마다 원장을 읽는다. 한 회원의 회원권은 보통 한두 개라 이 편이 그룹
 * 쿼리보다 단순하고, 무엇보다 원장이 clientId 를 들고 있지 않아 그룹 쿼리로는
 * 애초에 회원을 지목할 수 없다.
 *
 * 원장 하나를 못 읽어도 나머지는 보여준다. 분쟁 중에 화면이 통째로 비는 것보다
 * "이 회원권의 이력을 못 읽었다"가 낫다 -- 못 읽은 회원권은 failedPassIds 로
 * 나가고 화면이 그 사실을 말한다.
 *
 * @param {string} organizationId
 * @param {string} clientId
 * @param {{ store?: PassStore, now?: () => Date }} [options]
 */
export async function loadClientPassHistory(organizationId, clientId, options = {}) {
  const { store = createFirestorePassStore(), now = () => new Date() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const client = requiredText(clientId, "clientId");
  const passes = await listPasses(organization, { clientId: client, store });

  const failedPassIds = [];
  const ledgers = await Promise.all(passes.map((pass) => (
    listPassLedger(organization, pass.id, { store })
      .then((entries) => entries.map((entry) => ({ ...entry, passId: entry.passId || pass.id })))
      .catch(() => { failedPassIds.push(pass.id); return []; })
  )));

  return {
    passes,
    remainingTotal: activeRemainingTotal(passes, now()),
    entries: ledgers.flat().sort(byOccurredAtDesc),
    failedPassIds,
  };
}

/* ── 강사-회원 누적 진행 횟수 ──────────────────────────────────────────────
   급여 판정이 "이 강사에게 이 회원 누적 20회 미만이면 신규 단가"를 묻는다
   (deduction-pricing.js 판정 3). 원장으로는 셀 수 없다 -- 항목이 회원권마다
   흩어져 있고, 세려면 센터 전체를 훑어야 한다.

   그래서 차감할 때마다 한 칸 올리는 문서를 따로 둔다. 차감과 같은 배치에
   들어가므로 둘이 어긋날 수 없다.

   기준은 강사-회원 쌍이다. 같은 회원이라도 강사가 다르면 각자 0부터 세고,
   같은 강사에게 재등록해도 그 강사 기준으로 이어 센다.
   ────────────────────────────────────────────────────────────────────────── */

/**
 * 이 센터의 강사-회원 누적 전부.
 *
 * 한 쌍씩 읽는 readInstructorClientSessions 와 목적이 다르다. 그쪽은 차감 직전에
 * "지금 이 순간의 값" 을 확인하는 것이고, 이쪽은 화면이 여러 회원의 누적을 한
 * 번에 그리기 위한 것이다 -- 주간 그리드 한 화면에 열 명이 서면 한 쌍씩 읽어서는
 * 왕복이 열 번이다.
 *
 * 경로가 조직을 고정하므로 필터도 인덱스도 필요 없다. 규칙의 read 가
 * resource.data 를 보지 않아 목록 조회가 그대로 통과한다 -- 머리말의 class A.
 *
 * @param {string} organizationId
 * @param {{ store?: PassStore }} [options]
 */
export async function listInstructorClientTotals(organizationId, options = {}) {
  const { store = createFirestorePassStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const path = paths.instructorClientTotal(organization, "placeholder", "placeholder");
  // 조회 실패는 빈 목록이 아니라 RepositoryReadError 로 나간다 -- repository-read.js 참고.
  return readCollection({
    feature: "instructor_client_totals",
    path: path.slice(0, path.lastIndexOf("/")),
    read: (collectionPath) => store.list(collectionPath),
  });
}

/**
 * 이 강사가 이 회원에게 이미 진행한 횟수.
 *
 * 문서가 없으면 0 이다 -- 아직 한 번도 안 했다는 뜻이고, 판정 3 이 그것을
 * 신규로 읽는다. 읽지 못한 것과는 다르다: 그때는 던진다. 조용히 0 으로 떨어지면
 * 20회를 넘긴 강사가 신규 단가를 받고, 그 값이 원장에 박혀 고칠 수 없게 된다.
 *
 * @param {string} organizationId
 * @param {string} instructorId
 * @param {string} clientId
 * @param {{ store?: PassStore }} [options]
 * @returns {Promise<number>}
 */
export async function readInstructorClientSessions(organizationId, instructorId, clientId, options = {}) {
  const { store = createFirestorePassStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const instructor = requiredText(instructorId, "instructorId");
  const client = requiredText(clientId, "clientId");
  const path = paths.instructorClientTotal(organization, instructor, client);
  let found = null;
  try {
    found = await store.read(path);
  } catch (error) {
    const code = error?.code || "unknown";
    throw new RepositoryReadError({
      feature: "instructor_client_totals", stage: "get", path, code, cause: error,
    });
  }
  const sessions = found?.sessions;
  return typeof sessions === "number" && Number.isInteger(sessions) && sessions >= 0 ? sessions : 0;
}

/**
 * 수업 확정 · 되돌리기가 바꾼 문서만 다시 읽는다 (2026-11-04).
 *
 * 확정 한 번에 움직이는 것은 그 회원권(잔여 · 서비스 사용)과 그 강사 · 회원의
 * 누적 문서뿐이다. 전에는 명부 전체(회원권 · 누적 · 상품 전부, 강사 한 명에게
 * 2천 건 넘게)를 다시 읽었다.
 *
 * 회원권이 없어졌으면(missingPassIds) 부르는 쪽이 전체 읽기로 돌아간다 -- 여기서
 * 지우면 명부가 "그 회원권이 없다" 를 이 기기 혼자 아는 상태가 된다. 누적 문서가
 * 없는 것은 0 이라는 뜻이라 그대로 건너뛴다 (readInstructorClientSessions 와 같음).
 *
 * @param {string} organizationId
 * @param {{ passIds: Array<string>, totals: Array<{ instructorId: string, clientId: string }> }} targets
 * @param {{ store?: PassStore }} [options]
 */
export async function readSettledRosterDocs(organizationId, targets, options = {}) {
  const { store = createFirestorePassStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const passIds = [...new Set((targets?.passIds || []).map((id) => String(id || "").trim()).filter(Boolean))];
  const totalKeys = [...new Map((targets?.totals || [])
    .filter((item) => String(item?.instructorId || "").trim() && String(item?.clientId || "").trim())
    .map((item) => [`${item.instructorId}_${item.clientId}`, item])).values()];
  const read = async (path, feature) => {
    try {
      return await store.read(path);
    } catch (error) {
      throw new RepositoryReadError({ feature, stage: "get", path, code: error?.code || "unknown", cause: error });
    }
  };
  const [passes, totals] = await Promise.all([
    Promise.all(passIds.map((id) => read(paths.pass(organization, id), "pass_settle_refresh"))),
    Promise.all(totalKeys.map((item) => read(
      paths.instructorClientTotal(organization, item.instructorId, item.clientId), "instructor_client_totals",
    ))),
  ]);
  return {
    passes: passes.filter(Boolean),
    totals: totals.filter(Boolean),
    missingPassIds: passIds.filter((id, index) => !passes[index]),
    read: passIds.length + totalKeys.length,
  };
}

/* ── 고치는 항목 ────────────────────────────────────────────────────────────

   원장은 append-only 다. 잘못 차감한 건을 지울 수는 없고, 되돌리는 항목을 더한다.
   원래 항목은 그대로 남아 이력에 둘 다 보인다 -- "고쳤다"가 아니라 "고친 기록이
   있다"가 되어야 한다. 잘못 눌렀다는 사실 자체가 사라지면 그것도 기록이 아니다.

   둘 다 대표만 한다. 강사와 매니저가 스스로 되돌릴 수 있으면 기록의 의미가
   없다 -- 잘못 누른 사람이 그것을 지울 수 있다는 뜻이기 때문이다.
   ────────────────────────────────────────────────────────────────────────── */

/** 이 항목을 되돌리는 항목의 id. 같은 항목을 두 번 보정할 수 없게 하는 장치다. */
export const correctionEntryId = (entryId) => `${requiredText(entryId, "entryId")}_correction`;

/** 이 차감이 이미 보정됐는가. 화면이 버튼을 잠그는 데 쓴다. */
export function isCorrectedEntry(entry, entries) {
  const target = String(entry?.id || "");
  if (!target) return false;
  return (Array.isArray(entries) ? entries : []).some((item) => (
    item?.type === LEDGER_ENTRY_TYPE.CORRECTION && item?.correctsEntryId === target
  ));
}

/** 되돌릴 수 있는 항목인가. 차감만, 그리고 아직 보정되지 않은 것만. */
export function isCorrectableEntry(entry, entries) {
  return entry?.type === LEDGER_ENTRY_TYPE.DEDUCT && !isCorrectedEntry(entry, entries);
}

/**
 * FC매니저가 취소할 수 있는 창. **발급 직후 · 한 회차도 안 쓴 것만** (2026-10-26).
 *
 * ── 왜 조건을 둘이나 거는가 ──
 * 취소는 발급을 없던 일로 만든다. 그 회원권에 걸린 급여 근거가 통째로
 * 사라지고, 원장은 append-only 라 되돌리려면 또 한 줄을 쌓아야 한다. 대표에게
 * 묶여 있던 이유가 그것이다.
 *
 * FC매니저에게 여는 것은 **자기가 방금 잘못 발급한 것**을 되무르는 자리다.
 * 그래서 "갓 발급" 과 "아직 안 씀" 을 함께 요구한다 -- 하나만 걸면 어제 판
 * 회원권을 지우거나, 다 쓴 회원권을 지우는 길이 열린다.
 *
 * ── 안 쓴 것을 어떻게 아는가 ──
 * **잔여가 총회차(서비스 포함)와 같은가**로 본다. 차감 건수를 세지 않는다 --
 * 규칙이 하위 컬렉션을 훑을 수 없어서, 세는 방식으로는 앱과 규칙이 같은 조건을
 * 쓸 수 없다 (대표 결정 ②).
 *
 * 대가 하나: **차감했다가 보정으로 되돌린 회원권**도 잔여가 돌아와 통과한다.
 * 그 경우에도 "쓴 적 없음" 과 수업료가 오간 흔적은 다르지만, 보정 자체가
 * 대표만 할 수 있는 일이라 그 앞 단계에서 이미 걸러진다.
 *
 * ── 창의 길이 ──
 * **24시간이다.** 규칙은 UTC 만 알아서 "같은 날" 을 한국 날짜로 판정할 수
 * 없다 -- KST 아침에 취소하면 UTC 로는 어제라 거부된다. 24시간으로 두면
 * 시간대를 건드리지 않고 "갓 발급" 을 똑같이 뜻한다.
 *
 * **규칙의 freshlyIssuedPass() 와 같은 조건이다.** 한쪽만 고치면 화면은
 * 되는데 규칙이 막거나 그 반대가 되고, 둘 다 쓰는 사람에게는 "눌렀는데
 * 아무 일도 안 일어남" 으로 도착한다.
 *
 * @param {any} pass
 * @param {Date} [now]
 */
export const MANAGER_CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;

export function isFreshlyIssuedPass(pass, now = new Date()) {
  if (!pass) return false;
  const total = Number(pass.totalSessions);
  const service = Number(pass.serviceSessions ?? 0);
  const remaining = Number(pass.remainingCount);
  if (!Number.isInteger(total) || !Number.isInteger(remaining)) return false;
  const untouched = remaining === total + (Number.isInteger(service) ? service : 0);
  if (!untouched) return false;
  const issuedAt = toDate(pass.createdAt);
  const at = Number.isFinite(issuedAt?.getTime?.()) ? issuedAt.getTime() : null;
  /* 발급 시각을 못 읽으면 창 밖으로 본다. 모를 때 열어 두면 옛 회원권이
     전부 통과한다 -- 그 칸이 없던 시절에 만들어진 것이 실제로 있다. */
  if (at === null) return false;
  const elapsed = now.getTime() - at;
  return elapsed >= 0 && elapsed <= MANAGER_CANCEL_WINDOW_MS;
}

/**
 * 복합결제의 수단별 금액을 네 칸 정수로. 빈 칸은 0 이다.
 *
 * 전부 0 이어도 받는다. 대표가 "합계가 계약 금액과 달라도 막지 않는다" 고
 * 정했고, 적다 만 것과 0 원을 여기서 구별할 방법이 없다 -- 구별한 척하면
 * 발급이 막히는 자리가 하나 늘 뿐이다.
 *
 * 음수와 소수는 거부한다. 그것은 적다 만 것이 아니라 틀린 것이고, 그대로
 * 받으면 공급가액이 계약 금액보다 커진다.
 *
 * @param {any} input @returns {Record<string, number>}
 */
function readPaymentBreakdown(input) {
  const source = input && typeof input === "object" ? input : {};
  /** @type {Record<string, number>} */
  const parts = {};
  for (const part of MIXED_PAYMENT_PARTS) {
    parts[part] = requiredInt(source[part] ?? 0, `paymentBreakdown.${part}`, { min: 0 });
  }
  return parts;
}

/** 이 회원권을 취소할 수 있는가. 실제로 일어난 수업은 없던 일이 되지 않는다. */
export function isCancellablePass(pass, entries) {
  if (!pass || pass.status !== PASS_STATUS.ACTIVE) return false;
  const rows = Array.isArray(entries) ? entries : [];
  const mine = rows.filter((entry) => entry.passId === (pass.id || pass.passId));
  const deducts = mine.filter((entry) => entry.type === LEDGER_ENTRY_TYPE.DEDUCT);
  // 보정된 차감은 없던 것으로 친다. 그래서 전부 보정하면 취소할 수 있다.
  return deducts.every((entry) => isCorrectedEntry(entry, mine));
}

/**
 * 차감 한 건을 되돌린다. 대표만.
 *
 * 되돌리는 항목은 원래 항목의 단가와 카테고리를 그대로 들고 간다. 급여는 원장을
 * 더해서 나오므로, 같은 값이어야 그 회차가 정확히 상쇄된다 -- 표를 다시 읽으면
 * 그 사이 바뀐 단가로 빼게 되고 차액이 남는다.
 *
 * @param {string} organizationId
 * @param {any} pass 회원권 문서
 * @param {any} entry 되돌릴 차감 항목
 * @param {{ reason?: string, createdBy?: string }} input
 * @param {{ store?: PassStore }} [options]
 */
export async function correctDeduction(organizationId, pass, entry, input, options = {}) {
  const { store = createFirestorePassStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const passId = requiredText(pass?.id || pass?.passId, "passId");
  const clientId = requiredText(pass?.clientId, "clientId");
  const locationId = requiredText(pass?.locationId, "locationId");
  const createdBy = requiredText(input?.createdBy, "createdBy");
  const correctsEntryId = requiredText(entry?.id, "entryId");

  if (entry?.type !== LEDGER_ENTRY_TYPE.DEDUCT) throw new Error("Invalid entry");
  if (entry?.passId && entry.passId !== passId) throw new Error("Invalid entry");
  const instructorId = requiredText(entry?.instructorId, "instructorId");
  const category = requiredText(entry?.category, "category");
  const unitPrice = entry?.unitPrice;
  if (!Number.isInteger(unitPrice) || unitPrice < 0) throw new Error("Missing unitPrice");

  /* 사유는 비워 둘 수 없다. 반년 뒤 이 줄을 보는 사람에게 "왜 되돌렸나"가
     없으면, 되돌린 것 자체가 실수인지 아닌지 알 수 없다. */
  const reason = requiredText(input?.reason, "reason");
  if (reason.length > LEDGER_REASON_MAX) throw new Error("Invalid reason");

  const stampedAt = await store.serverTimestamp();
  const entryId = correctionEntryId(correctsEntryId);

  const correction = {
    organizationId: organization,
    passId,
    clientId,
    locationId,
    type: LEDGER_ENTRY_TYPE.CORRECTION,
    delta: 1,
    category,
    unitPrice,
    correctsEntryId,
    reason,
    /* 원래 차감을 한 강사의 급여에서 빠져야 한다. 되돌린 사람(대표)이 아니다 --
       createdBy 가 누가 눌렀는지를 따로 들고 있다. */
    instructorId,
    occurredAt: stampedAt,
    createdAt: stampedAt,
    createdBy,
  };

  /* 서비스 회차를 되돌리면 카운터도 되돌린다. 그러지 않으면 센터가 내주기로 한
     1회분이 실수 하나로 사라지고, 회원의 다음 서비스 수업이 강사 봉사가 된다. */
  const returnsService = category === PAY_CATEGORY.SERVICE && (Number(pass?.serviceUsed) || 0) > 0;
  /* 되돌리는 것이 서비스 회차인가. 위 returnsService 와 다르다 -- 저쪽은
     "서비스 카운터를 되돌릴 것이 남아 있는가" 까지 보고, 이쪽은 종류만 본다.
     카운터가 이미 0 이어도 그 회차는 누적에 들어간 적이 없다. */
  const correctsService = category === PAY_CATEGORY.SERVICE;

  await store.commit([
    { path: paths.passLedgerEntry(organization, passId, entryId), data: correction },
    {
      path: paths.pass(organization, passId),
      data: returnsService ? { remainingCount: 1, serviceUsed: -1 } : { remainingCount: 1 },
      operation: "decrement",
    },
    /* 누적도 되돌린다. 급여 판정 3 이 이 숫자로 신규 단가인지 기준 단가인지
       가르므로, 있지도 않은 수업이 남아 있으면 20회째가 앞당겨진다.

       차감이 둘 다 올렸으면 되돌리는 것도 둘 다다. 한쪽만 되돌리면 두 사람의
       누적이 영영 1 만큼 어긋난 채로 남고, 그 차이는 20회째 단가를 서로 다른
       날에 오게 만든다 -- 원장으로는 고칠 수 없는 종류의 어긋남이다.

       **서비스 회차는 애초에 올리지 않았으므로 내리지도 않는다.** 내리면
       누적이 취소할 때마다 줄어, 되돌린 적도 없는 회차가 사라진다. 차감 쪽과
       같은 조건이어야 한다 (deductPass 의 spendsService). */
    ...(correctsService ? [] : passClientIds(pass).map((id) => ({
      path: paths.instructorClientTotal(organization, instructorId, id),
      data: { organizationId: organization, instructorId, clientId: id, delta: { sessions: -1 } },
      operation: /** @type {"bump"} */ ("bump"),
    }))),
  ]);
  return { passId, entryId, entry: correction };
}

/* 누가 눌렀는가의 **역할**. createdBy 는 uid 뿐이라, 반년 뒤 그 줄을 보는
   사람은 누른 사람이 그때 무엇이었는지 알 수 없다 -- 소속 문서는 지금 상태만
   들고 있고, 그 사이에 역할이 바뀌거나 퇴사했을 수 있다.

   총괄매니저가 생기면서 그 질문이 실제로 생겼다 (2026-10-10): 잔여 조정과
   발급 취소를 대표가 했는지 총괄매니저가 했는지.

   **없어도 된다.** 이 필드가 생기기 전 항목이 이미 쌓여 있고, 옛 앱은 보내지
   않는다. 규칙은 보낼 때만 소속 문서와 대조한다. */
const actorRoleOf = (input) => {
  const role = String(input?.actorRole ?? "").trim();
  return role ? { actorRole: role } : {};
};

/**
 * 잘못 발급한 회원권을 무효화한다. 대표만.
 *
 * 이미 차감이 있으면 취소하지 않는다 -- 그 수업은 실제로 일어났고, 없던 일로
 * 만들면 그 회차의 급여도 함께 사라진다. 차감을 먼저 전부 보정한 뒤에 취소한다.
 *
 * @param {string} organizationId
 * @param {any} pass
 * @param {{ reason?: string, createdBy?: string, actorRole?: string, entries?: Array<any> }} input
 * @param {{ store?: PassStore }} [options]
 */
export async function cancelPass(organizationId, pass, input, options = {}) {
  const { store = createFirestorePassStore() } = options;
  const organization = requiredText(organizationId, "organizationId");
  const passId = requiredText(pass?.id || pass?.passId, "passId");
  const clientId = requiredText(pass?.clientId, "clientId");
  const locationId = requiredText(pass?.locationId, "locationId");
  const createdBy = requiredText(input?.createdBy, "createdBy");
  const reason = requiredText(input?.reason, "reason");
  if (reason.length > LEDGER_REASON_MAX) throw new Error("Invalid reason");

  const remainingCount = pass?.remainingCount;
  if (!Number.isInteger(remainingCount) || remainingCount < 0) throw new Error("Missing remainingCount");
  if (pass?.status !== PASS_STATUS.ACTIVE) throw new Error("Invalid status");

  /* 화면이 이미 막지만 여기서도 본다. 규칙은 원장을 셀 수 없어 이 조건을 강제할
     수 없고, 이것이 마지막 문이다. */
  if (!isCancellablePass(pass, input?.entries)) throw new Error("Invalid entries");

  const stampedAt = await store.serverTimestamp();
  const entryId = `${passId}_cancel`;

  const entry = {
    organizationId: organization,
    passId,
    clientId,
    locationId,
    type: LEDGER_ENTRY_TYPE.CANCEL,
    // 남은 회차를 모두 거둔다. 원장의 합과 잔여 횟수가 어긋나면 안 된다.
    delta: -remainingCount,
    reason,
    occurredAt: stampedAt,
    createdAt: stampedAt,
    createdBy,
    ...actorRoleOf(input),
  };

  await store.commit([
    { path: paths.passLedgerEntry(organization, passId, entryId), data: entry },
    /* 잔여를 0 으로 내리고 상태를 바꾼다. 상태만 바꾸면 원장의 합(발급 − 차감 −
       취소)과 잔여 횟수가 어긋나고, 그 어긋남은 고칠 수 없다. */
    {
      path: paths.pass(organization, passId),
      data: { status: PASS_STATUS.CANCELLED, remainingCount: 0 },
      operation: "update",
    },
  ]);
  return { passId, entryId, entry };
}

/**
 * 회원권 양도 — 남은 회차 일부를 다른 회원에게 넘긴다.
 *
 * ── 발급이 아니다 ──
 * 돈이 새로 들어오지 않는다. 원본에서 회차가 빠지고 그만큼이 받는 회원의 새
 * 회원권이 된다. 그래서 **총액이 변하지 않아야 하고, 부원장의 회당 단가도
 * 변하지 않아야 한다** -- 판정과 금액은 pass-transfer.js 가 정하고 여기서는
 * 그 결과를 쓰기만 한다.
 *
 * ── 왜 네 문서가 한 배치인가 ──
 * 원본의 잔여, 원본의 원장(어디로 갔는가), 새 회원권, 새 회원권의 발급 항목.
 * 하나라도 빠지면 회차가 증발하거나 근거 없이 생긴다. 원장은 append-only 라
 * 어느 쪽도 나중에 고칠 수 없다.
 *
 * ── 급여 분류는 언제나 1:1 신규다 ──
 * 받는 회원에게 이 회원권은 처음 받는 회원권이고, 원본의 분류(이벤트 재등록
 * 같은 것)는 **그 회원이 그때 받은 조건**이지 이 회원의 조건이 아니다.
 * handedOver 도 false 다 -- 담당 강사를 넘겨받은 것이 아니라 회원이 회원에게
 * 회차를 넘긴 것이라, 인수인계 단가(판정 2)를 태울 이유가 없다.
 *
 * @param {string} organizationId
 * @param {any} pass 원본 회원권 (id 포함)
 * @param {{
 *   toClientId: string, sessions: number, instructorId: string, createdBy: string,
 *   purchaseRound?: number, unitPrice?: number, fullRoomRate?: number,
 *   passId?: string, entryId?: string,
 * }} input
 * @param {{ store?: PassStore, newId?: () => string, now?: () => Date }} [options]
 */
export async function transferPass(organizationId, pass, input, options = {}) {
  const {
    store = createFirestorePassStore(),
    newId = () => globalThis.crypto?.randomUUID?.() || `pass-${Date.now()}`,
  } = options;
  const organization = requiredText(organizationId, "organizationId");
  const sourcePassId = requiredText(pass?.id || pass?.passId, "passId");
  const toClientId = requiredText(input?.toClientId, "toClientId");
  const instructorId = requiredText(input?.instructorId, "instructorId");
  const createdBy = requiredText(input?.createdBy, "createdBy");

  /* 막히는 이유는 코드로 나간다. 화면이 "듀엣이라 안 된다" 와 "회차가
     모자란다" 를 다른 문구로 말할 수 있어야 한다. */
  const allowed = checkTransfer({ pass, toClientId, sessions: input?.sessions });
  if (!allowed.ok) throw transferBlockedError(allowed);
  const sessions = Number(allowed.sessions);

  /* 부원장 단가가 원본과 정확히 같아지지 않으면 쓰지 않는다. 비슷한 값으로
     넘기면 그 차이가 원장에 박히고, 원장은 고칠 수 없다. */
  const priced = transferPricing({ pass, sessions });
  if (!priced.exact) throw transferBlockedError({ code: TRANSFER_BLOCK.NO_PRICE });

  const locationId = requiredText(pass?.locationId, "locationId");
  const productId = requiredText(pass?.productId, "productId");
  /* 만료일은 원본 그대로다 (확정 8번). 넘겼다고 기한이 늘어나지 않는다.

     읽히지 않는 값은 여기서 멈춘다. toDate 는 못 읽은 것을 null 이 아니라
     Invalid Date 로 돌려주므로 존재만 보면 통과한다 -- 그대로 쓰면 받는
     회원권의 만료일이 없는 채로 남고, 회원이 가장 자주 묻는 값이 빈다. */
  const expiresAt = toDate(pass?.expiresAt);
  if (!Number.isFinite(expiresAt?.getTime?.())) throw new Error("Invalid expiresAt");
  const purchaseRound = requiredInt(input?.purchaseRound ?? 1, "purchaseRound", { min: 1 });
  const baseUnitPrice = resolveUnitPrice(PAY_CATEGORY.PT_1_1_NEW, {
    unitPrice: input?.unitPrice,
    fullRoomRate: input?.fullRoomRate,
  });

  const newPassId = String(input?.passId || newId());
  const issueEntryId = String(input?.entryId || `${newPassId}_issue`);
  /* 나가는 쪽 항목은 원본의 원장에 쌓인다. 받는 회원권의 id 를 붙여 두면 같은
     원본에서 두 번 양도해도 서로 다른 자리로 간다. */
  const handoverEntryId = `${newPassId}_handover`;
  const stampedAt = await store.serverTimestamp();

  /* 새 회원권의 필드는 issuePass 가 만드는 것과 같은 집합이어야 한다 -- 규칙의
     hasAll 목록이 둘을 같이 보기 때문이다. 테스트가 두 집합을 견준다. */
  const newPass = {
    organizationId: organization,
    clientId: toClientId,
    /* 어느 회원권에서 넘어왔는가. PT 발급을 발급 대기로만 여는 스위치(flowPtGate)가 켜져도 양도는 새로 판
       것이 아니라 막지 않는다 -- 규칙이 이 값과 원본 원장의 handover 항목을 함께 본다. */
    transferredFromPassId: sourcePassId,
    clientIds: [toClientId],
    locationId,
    productId,
    category: PAY_CATEGORY.PT_1_1_NEW,
    totalSessions: sessions,
    // 서비스 회차는 넘기지 않는다 (확정 5번).
    serviceSessions: 0,
    contractPrice: priced.contractPrice,
    netContractPrice: priced.netContractPrice,
    paymentMethod: priced.paymentMethod,
    /* 복합결제면 쪼갠 비율을 그대로 들고 온다. 없으면 받는 회원권의 공급가액을
       다시 셀 수 없고, 그 강사가 나중에 부원장이 되는 날 판정이 멈춘다. */
    ...(priced.paymentBreakdown ? { paymentBreakdown: priced.paymentBreakdown } : {}),
    /* 양도는 새로 받은 돈이 아니다 -- 잔금은 원본 쪽에 남는다. */
    balance: 0,
    purchaseRound,
    remainingCount: sessions,
    expiresAt,
    handedOver: false,
    baseUnitPrice,
    /* 양도는 언제나 1:1 신규 표값이다. 발급과 같은 칸을 들고 있어야 한다
       (issuePass 의 unitPriceSource · standardUnitPrice, 2026-11-07). */
    unitPriceSource: ISSUE_UNIT_PRICE_SOURCE.TABLE,
    standardUnitPrice: baseUnitPrice,
    serviceUsed: 0,
    instructorId,
    status: PASS_STATUS.ACTIVE,
    createdAt: stampedAt,
    createdBy,
  };

  const handoverEntry = {
    organizationId: organization,
    passId: sourcePassId,
    clientId: requiredText(pass?.clientId, "clientId"),
    locationId,
    type: LEDGER_ENTRY_TYPE.HANDOVER,
    delta: -sessions,
    /* 어디로 갔는가. 이것이 없으면 회차가 줄어든 사실만 남고 그 회차가 어디로
       갔는지는 아무도 모른다 -- 회원이 물을 때 답할 것이 없다. */
    toPassId: newPassId,
    toClientId,
    instructorId: requiredText(pass?.instructorId || instructorId, "instructorId"),
    occurredAt: stampedAt,
    createdAt: stampedAt,
    createdBy,
  };

  const issueEntry = {
    organizationId: organization,
    passId: newPassId,
    clientId: toClientId,
    locationId,
    type: LEDGER_ENTRY_TYPE.ISSUE,
    delta: sessions,
    category: PAY_CATEGORY.PT_1_1_NEW,
    unitPrice: baseUnitPrice,
    instructorId,
    occurredAt: stampedAt,
    createdAt: stampedAt,
    createdBy,
  };

  await store.commit([
    /* 읽어서 빼지 않는다. 서버가 더한다 -- 같은 회원권에 차감과 양도가 겹쳐도
       한쪽이 다른 쪽을 덮어쓰지 않는다. */
    {
      path: paths.pass(organization, sourcePassId),
      operation: "decrement",
      data: { remainingCount: -sessions },
    },
    {
      path: paths.passLedgerEntry(organization, sourcePassId, handoverEntryId),
      data: handoverEntry,
    },
    { path: paths.pass(organization, newPassId), data: newPass },
    { path: paths.passLedgerEntry(organization, newPassId, issueEntryId), data: issueEntry },
  ]);

  return {
    passId: newPassId,
    issueEntryId,
    handoverEntryId,
    sessions,
    pass: newPass,
    pricing: priced,
  };
}

/* ── 회원권 수정 ──────────────────────────────────────────────────────────

   잔여 조정과 만료일 변경. 둘 다 **수업이 아니다** -- 급여에 잡히지 않고
   (PAYROLL_ENTRY_TYPES 가 허용 목록이라 애초에 질의에 안 걸린다) 회원의 수업
   이력에도 뜨지 않는다 (투영의 HISTORY_TYPES).

   원래 기록은 건드리지 않는다. 원장은 덧붙이기만 하므로 조정도 한 줄로 남고,
   무엇을 얼마나 왜 옮겼는지가 지워지지 않는다. */

/** 홀딩 최대 일수. 이보다 길면 회원권을 다시 발급하는 편이 맞다. */
export const HOLD_MAX_DAYS = 365;

/** 홀딩 사유 앞에 붙는 말. 화면과 점검이 같은 철자를 본다. */
export const HOLD_REASON_PREFIX = "홀딩";

const DAY_MS = 86400000;

/** 잔여 조정의 방향. 늘리는 것과 줄이는 것은 할 수 있는 사람이 다르다. */
export const ADJUST_DIRECTION = Object.freeze({ INCREASE: "increase", DECREASE: "decrease" });

/** @param {number} delta */
export const adjustDirectionOf = (delta) => (delta > 0 ? ADJUST_DIRECTION.INCREASE : ADJUST_DIRECTION.DECREASE);

/**
 * 이 역할이 이 방향으로 잔여를 조정할 수 있는가. **규칙과 같은 선이다.**
 *
 * 대표·총괄매니저는 둘 다. FC매니저는 줄이는 것만 (2026-11-04 대표) -- 늘리는
 * 것은 회원이 사지 않은 수업을 만드는 일이다. 한쪽만 고치면 화면은 되는데
 * 규칙이 막고, 쓰는 사람에게는 "권한이 없어요" 한 줄로 도착한다.
 *
 * @param {string} role @param {string} direction
 */
export function mayAdjustRemaining(role, direction) {
  if (isOwnerLevelRole(role)) return true;
  return role === ROLES.MANAGER && direction === ADJUST_DIRECTION.DECREASE;
}

/**
 * 조정을 못 한 것. 잔여가 모자란 것(below_zero)과 역할이 그 방향을 못 하는 것
 * (increase_owner_only · role_not_allowed)은 권한 거부와 다른 말을 해야 해서
 * 따로 둔다. 방향은 진단에 그대로 남는다.
 */
export class PassAdjustError extends Error {
  /** @param {string} code @param {{ remaining?: number, delta?: number, role?: string }} detail */
  constructor(code, detail) {
    super(`pass adjust refused (${code})`);
    this.name = "PassAdjustError";
    this.code = code;
    this.feature = "pass_adjust";
    this.remaining = detail?.remaining;
    this.delta = detail?.delta;
    this.direction = Number.isInteger(detail?.delta) ? adjustDirectionOf(detail.delta) : undefined;
    this.role = detail?.role;
  }
}

/** 만료일을 못 옮긴 것. 사유마다 화면이 할 말이 다르다. */
export class PassExpiryError extends Error {
  /** @param {string} code @param {{ previous?: Date }} detail */
  constructor(code, detail) {
    super(`pass expiry refused (${code})`);
    this.name = "PassExpiryError";
    this.code = code;
    this.feature = "pass_expiry";
    this.previous = detail?.previous;
  }
}

/**
 * 잔여 회차를 맞춘다. 대표·총괄매니저는 양쪽, FC매니저는 줄이는 것만
 * (mayAdjustRemaining · 규칙이 같은 선을 긋는다).
 *
 * 0 미만으로는 내려가지 않는다. 규칙도 막지만 여기서 먼저 막는 이유는, 규칙이
 * 막으면 화면에 "권한이 없습니다" 로 도착하기 때문이다 -- 권한 문제가 아니라
 * 숫자가 모자란 것이고, 그 둘은 할 일이 다르다.
 *
 * @param {string} organizationId
 * @param {any} pass 회원권 문서 (id, clientId, locationId, remainingCount)
 * @param {{ delta: number, reason: string, createdBy: string, actorRole?: string, occurredAt?: Date, entryId?: string }} input
 * @param {{ store?: PassStore, newId?: () => string, now?: () => Date }} [options]
 */
export async function adjustPass(organizationId, pass, input, options = {}) {
  const {
    store = createFirestorePassStore(),
    newId = () => globalThis.crypto?.randomUUID?.() || String(Date.now()),
    now = () => new Date(),
  } = options;

  const organization = requiredText(organizationId, "organizationId");
  const passId = requiredText(pass?.id || pass?.passId, "passId");
  const clientId = requiredText(pass?.clientId, "clientId");
  const locationId = requiredText(pass?.locationId, "locationId");
  const createdBy = requiredText(input?.createdBy, "createdBy");

  const delta = input?.delta;
  if (!Number.isInteger(delta)) throw new Error("Invalid delta");
  /* 0 은 조정이 아니다. 아무것도 안 바뀐 줄이 사유만 달고 쌓이면 나중에 읽는
     사람이 그것을 세게 된다. */
  if (delta === 0) throw new Error("Invalid delta");

  const remaining = remainingCountOf(pass);
  const next = remaining + delta;
  if (next < 0) throw new PassAdjustError("below_zero", { remaining, delta });

  /* 역할이 그 방향을 못 하면 규칙에 닿기 전에 막는다. 규칙이 막으면
     permission-denied 한 줄이라 "증가는 대표·총괄만" 이라는 말을 할 수 없다.
     역할을 모르면(옛 호출) 규칙에 맡긴다. */
  const role = String(input?.actorRole ?? "").trim();
  const direction = adjustDirectionOf(delta);
  if (role && !mayAdjustRemaining(role, direction)) {
    throw new PassAdjustError(
      direction === ADJUST_DIRECTION.INCREASE ? "increase_owner_only" : "role_not_allowed",
      { remaining, delta, role },
    );
  }

  /* 사유가 없으면 반년 뒤 이 줄을 보는 사람에게 남는 것이 숫자뿐이다 --
     조정과 실수를 구별할 방법이 없다. */
  const reason = requiredText(input?.reason, "reason");
  if (reason.length > LEDGER_REASON_MAX) throw new Error("Invalid reason");

  const stampedAt = await store.serverTimestamp();
  const entryId = String(input?.entryId || `${passId}_adjust_${newId()}`);
  const entry = {
    organizationId: organization,
    passId,
    clientId,
    locationId,
    type: LEDGER_ENTRY_TYPE.ADJUST,
    delta,
    reason,
    occurredAt: input?.occurredAt instanceof Date ? input.occurredAt : now(),
    createdAt: stampedAt,
    createdBy,
    ...actorRoleOf(input),
  };

  await store.commit([
    { path: paths.passLedgerEntry(organization, passId, entryId), data: entry },
    /* 읽어서 더하지 않는다. 같은 회원권에 차감과 조정이 겹쳐도 한쪽이 다른
       쪽을 덮어쓰지 않도록 서버가 더한다. */
    {
      path: paths.pass(organization, passId),
      operation: "decrement",
      data: { remainingCount: delta },
    },
  ]);
  return { passId, entryId, delta, remainingCount: next };
}

/**
 * 만료일을 옮긴다. **대표와 FC매니저** (규칙이 막는다).
 *
 * 회차는 움직이지 않는다. 어디서 어디로 옮겼는지를 원장에 남기는데, 그것이
 * 없으면 "언제부터 이 날짜였나" 를 물을 때 답할 것이 없고 회원 앱에는 새
 * 날짜만 조용히 나타난다.
 *
 * 회원 앱 반영은 저절로 된다 -- rebuildMemberViewOnPassWrite 가 passes 쓰기에
 * 붙어 있다.
 *
 * @param {string} organizationId
 * @param {any} pass
 * @param {{ expiresAt: Date, reason: string, createdBy: string, occurredAt?: Date, entryId?: string }} input
 * @param {{ store?: PassStore, newId?: () => string, now?: () => Date }} [options]
 */
export async function changePassExpiry(organizationId, pass, input, options = {}) {
  const {
    store = createFirestorePassStore(),
    newId = () => globalThis.crypto?.randomUUID?.() || String(Date.now()),
    now = () => new Date(),
  } = options;

  const organization = requiredText(organizationId, "organizationId");
  const passId = requiredText(pass?.id || pass?.passId, "passId");
  const clientId = requiredText(pass?.clientId, "clientId");
  const locationId = requiredText(pass?.locationId, "locationId");
  const createdBy = requiredText(input?.createdBy, "createdBy");

  const previous = pass?.expiresAt ? toDate(pass.expiresAt) : null;
  if (!previous || !Number.isFinite(previous.getTime())) {
    /* 옛 회원권에는 만료일이 없다. 어디서 옮겼는지를 적을 수 없으므로 이
       통로로는 손대지 않는다 -- 규칙도 previousExpiresAt 을 요구한다. */
    throw new PassExpiryError("no_previous_expiry", {});
  }
  const nextAt = input?.expiresAt instanceof Date ? input.expiresAt : toDate(input?.expiresAt);
  if (!nextAt || !Number.isFinite(nextAt.getTime())) throw new Error("Invalid expiresAt");
  // 같은 날짜로 바꾸는 것은 변경이 아니다.
  if (nextAt.getTime() === previous.getTime()) throw new PassExpiryError("unchanged", { previous });

  const reason = requiredText(input?.reason, "reason");
  if (reason.length > LEDGER_REASON_MAX) throw new Error("Invalid reason");

  const stampedAt = await store.serverTimestamp();
  const entryId = String(input?.entryId || `${passId}_expiry_${newId()}`);
  const entry = {
    organizationId: organization,
    passId,
    clientId,
    locationId,
    type: LEDGER_ENTRY_TYPE.EXPIRY,
    delta: 0,
    previousExpiresAt: previous,
    newExpiresAt: nextAt,
    reason,
    occurredAt: input?.occurredAt instanceof Date ? input.occurredAt : now(),
    createdAt: stampedAt,
    createdBy,
  };

  await store.commit([
    { path: paths.passLedgerEntry(organization, passId, entryId), data: entry },
    /* set 이 아니라 update 다. set 이면 계약 금액도 잔여도 통째로 날아간다. */
    {
      path: paths.pass(organization, passId),
      operation: "update",
      data: { expiresAt: nextAt },
    },
  ]);
  return { passId, entryId, previousExpiresAt: previous, expiresAt: nextAt };
}

/** 홀딩한 날짜. 만료일을 그만큼 뒤로 민 값이다. */
export function heldExpiry(expiresAt, days) {
  const at = expiresAt ? toDate(expiresAt) : null;
  if (!at || !Number.isFinite(at.getTime())) return null;
  const held = requiredInt(days, "days", { min: 1 });
  if (held > HOLD_MAX_DAYS) throw new Error("Invalid days");
  return new Date(at.getTime() + held * DAY_MS);
}

/** Hold writes are authorized and serialized by the server, never an expiry-only write. */
export async function holdPass(organizationId, pass, input, options = {}) {
  const manage = options.manage;
  if (typeof manage !== "function") throw Object.assign(new Error("hold_service_required"), { code: "hold_service_required" });
  const result = await manage({ organizationId, passId: pass?.id || pass?.passId,
    action: input?.action || "hold", days: input?.days, ...(input?.until ? { until: input.until } : {}), reason: input?.reason });
  return { ...result, expiresAt: new Date(result.expiresAt), holdUntil: new Date(result.holdUntil) };
}
