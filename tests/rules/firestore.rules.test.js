import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, describe, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  Timestamp,
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  CLIENT_STATUS, COLLECTIONS, MEMBERSHIP_STATUS, PAY_CATEGORY, SESSION_TYPE,
} from "../../src/data/schema/constants.js";
import {
  PRICING_RULE, netContractPriceFor,
} from "../../src/data/schema/deduction-pricing.js";
import {
  CLIENT_STATUS_FOR_CREATE, createClient, createFirestoreClientStore, listClients,
} from "../../src/data/repositories/client-repository.js";
import { mergeRoster } from "../../src/features/roster/roster-bridge.js";
import { linkCandidates, linkDeviceMember } from "../../src/features/roster/unlinked-members.js";
import { createFirestorePassStore, deductPass, issuePass } from "../../src/data/repositories/pass-repository.js";
import {
  createFirestoreLessonScheduleStore, publishScheduledLessons, reopenSettledLesson,
} from "../../src/data/repositories/lesson-schedule-repository.js";
import { findCompletedLessonsAt, readMyLessons } from "../../src/data/repositories/lesson-sync-repository.js";
import {
  INITIAL_SYNC, initialSyncMode, initialUploadPlan, privateSyncAllowed, schedulePublishAllowed,
} from "../../src/features/schedule/sync-gate.js";
import {
  createFirestorePrivateItemStore, publishPrivateItems, readPrivateItems,
} from "../../src/data/repositories/private-schedule-repository.js";
import { mergePrivateItems, privateChanges, privateDocuments } from "../../src/features/schedule/private-items.js";
import { findDuplicateSettlement, settlementTime } from "../../src/features/schedule/settlement-duplicate.js";
import {
  applyPublishedRevisions, mergeFormEdit, mergeServerLessons, reapplyChanges, syncWindow,
} from "../../src/features/schedule/schedule-sync.js";
import { scheduleChanges } from "../../src/features/schedule/schedule-publish.js";
import {
  listBackups, preservePreviousBackup, pushBackup, uploadMigrationSnapshot,
} from "../../src/data/repositories/backup-repository.js";
import { buildMigrationSnapshot, describeBackups } from "../../src/features/backup/backup-safety.js";
import { deleteHandoff, getHandoff, handoffPath, putHandoff } from "../../src/data/repositories/handoff-repository.js";
import { restorePreview } from "../../src/features/backup/restore-offer.js";
import { deleteObject, getBytes, getMetadata, listAll, ref, uploadBytes } from "firebase/storage";
import { createRequire } from "node:module";
import { listNotices, visibleNotices } from "../../src/data/repositories/notice-repository.js";
import { listTeacherInbox, markTeacherInboxRead } from "../../src/data/repositories/teacher-inbox-repository.js";
import { readMemberCancelLedger } from "../../src/data/repositories/member-cancel-repository.js";

/* 서버 함수 본문(CommonJS)을 그대로 부른다 -- 공지 쓰기는 manageNotice 하나뿐이다. */
const require = createRequire(import.meta.url);
const { handleNoticeRequest } = require("../../functions/src/notice-admin.js");
const { membershipId } = require("../../functions/src/member-link.js");

const PROJECT_ID = "pilateacher-dev";
const ORG_A = "org-a";
const ORG_B = "org-b";
const PASS_A = "pass-a";
const PASS_B = "pass-b";
const PRODUCT_A = "product-a";
const PRODUCT_B = "product-b";
const SESSION_TYPES = ["pt_1_1", "pt_2_1"];
const PT_1_1_CATEGORIES = [
  "pt_1_1_new",
  "pt_1_1_repurchase_event",
  "pt_1_1_repurchase_normal",
  "service",
  "letmein",
  "etc",
];
const PT_2_1_CATEGORIES = [
  "pt_2_1_new", "pt_2_1_repurchase", "pt_2_1_repurchase_event", "service", "etc",
];
/* 디오사는 그 둘뿐이다. 서비스도 기타도 붙지 않는다 -- 관리 수업의 단가는
   고정이고, 다른 카테고리가 섞이면 그 고정이 깨진다. */
const DIOSA_CATEGORIES = ["diosa_a", "diosa_b"];
/* 저장값으로 받아들이는 전부. zeropay · voucher 는 2026-10-27 에 기타결제로
   접힌 **옛 값**이고, 고를 수는 없지만 이미 발급된 회원권이 들고 있다 --
   양도는 원본의 결제 수단을 그대로 새 문서에 쓰므로 목록에서 빼면 그 길이
   막힌다. STORED_PAYMENT_METHODS 와 같은 집합이다. */
const PAYMENT_METHODS = ["card", "cash", "transfer", "other", "mixed", "zeropay", "voucher"];
/** 복합결제는 금액이 함께 와야 통과한다. 그 금액을 붙여 주는 자리다. */
const MIXED_BREAKDOWN = { card: 500000, transfer: 0, other: 0, cash: 700000 };
/* 원장 항목의 category 가 지나는 목록. **여기 없는 카테고리는 차감이
   거부된다** -- 상품을 못 만드는 것으로 끝나지 않는다. 2026-10-10 에 셋이
   빠져 있었고(2:1 이벤트 · 디오사 A · 디오사 B), 앱은 그 카테고리로 차감을
   보내고 있었다. */
const PAY_CATEGORIES = [
  "pt_1_1_new",
  "pt_1_1_repurchase_event",
  "pt_1_1_repurchase_normal",
  "pt_2_1_new",
  "pt_2_1_repurchase",
  "pt_2_1_repurchase_event",
  "diosa_a",
  "diosa_b",
  "service",
  "letmein",
  "etc",
];
const users = {
  owner: "owner-a",
  /* 총괄매니저. 키가 곧 role 값이라 seed 가 그대로 쓴다 -- 다른 이름을 쓰면
     소속 문서의 role 과 어긋나 규칙이 영영 못 찾는 소속이 하나 생긴다. */
  area_manager: "area-manager-a",
  manager: "manager-a",
  instructor: "instructor-a",
  staff: "staff-a",
  member: "member-a",
  outsider: "owner-b",
};

let testEnv;

// 상품 블록에도 같은 이름의 헬퍼가 있지만 그 describe 안에 갇혀 있다.
const dropField = (body, field) => {
  const copy = { ...body };
  delete copy[field];
  return copy;
};

function dbFor(userId) {
  return userId ? testEnv.authenticatedContext(userId).firestore() : testEnv.unauthenticatedContext().firestore();
}
function storageFor(userId) {
  return userId ? testEnv.authenticatedContext(userId).storage() : testEnv.unauthenticatedContext().storage();
}

function productFixture(organizationId, overrides = {}) {
  const body = {
    organizationId,
    name: "1:1 20회 이벤트",
    sessionType: "pt_1_1",
    payCategory: "pt_1_1_new",
    defaultSessions: 20,
    defaultPrice: 1200000,
    status: "active",
    createdBy: users.owner,
    createdAt: serverTimestamp(),
    ...overrides,
  };
  /* 기타는 표에 단가가 없어 상품이 회당 단가를 들고 간다. 나머지 카테고리에서는
     이 필드가 있으면 거부된다. 테스트가 직접 넣은 값은 건드리지 않는다 --
     빠뜨렸을 때 거부되는지도 확인해야 하기 때문이다. */
  if (body.payCategory === "etc" && !("baseUnitPrice" in overrides)) body.baseUnitPrice = 25000;
  return body;
}

function hoursAgo(hours) {
  return Timestamp.fromMillis(Date.now() - hours * 60 * 60 * 1000);
}

/* ORG_A 에 심는 회원권 수. **목록 테스트가 이 숫자를 센다** -- 씨앗에
   회원권을 더하면 여기도 함께 올린다. 숫자를 테스트마다 박아 두면 다음에
   하나 더하는 사람이 왜 깨졌는지부터 찾게 된다. */
const ORG_A_PASS_COUNT = 3;

function passFixture(organizationId, passId, overrides = {}) {
  const body = {
    organizationId,
    passId,
    clientId: "client-member",
    locationId: "location-a",
    productId: "product-1on1-new",
    category: "pt_1_1_new",
    totalSessions: 20,
    serviceSessions: 0,
    contractPrice: 1200000,
    paymentMethod: "card",
    purchaseRound: 1,
    remainingCount: 20,
    baseUnitPrice: 25000,
    serviceUsed: 0,
    handedOver: false,
    expiresAt: Timestamp.fromDate(new Date(Date.now() + 180 * 24 * 60 * 60 * 1000)),
    instructorId: users.instructor,
    status: "active",
    createdBy: users.manager,
    createdAt: serverTimestamp(),
    ...overrides,
  };
  /* 부가세를 뺀 공급가액. 계약 금액과 결제 수단이 정하는 값이라 여기서 따라
     움직여야 한다 -- 고정된 숫자를 박아 두면 금액을 바꾼 테스트가 규칙이 아니라
     이 상수 때문에 거부된다. 일부러 망가뜨린 본문에서는 붙이지 않는다. */
  if (!("netContractPrice" in overrides)) {
    try {
      body.netContractPrice = netContractPriceFor(body.contractPrice, body.paymentMethod);
    } catch { /* 규칙이 거부하는지 보는 자리다. 이 필드는 선택이라 없어도 된다. */ }
  }
  return body;
}

function ledgerFixture(organizationId, passId, overrides = {}) {
  return {
    organizationId,
    passId,
    clientId: "client-member",
    locationId: "location-a",
    type: "deduct",
    delta: -1,
    category: "pt_1_1_new",
    unitPrice: 60000,
    lessonId: "lesson-dual",
    instructorId: users.instructor,
    occurredAt: hoursAgo(2),
    createdBy: users.instructor,
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

const seedAll = () => seed();

async function seed() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "organizations", ORG_A), {
      organizationId: ORG_A,
      name: "A",
      plan: "starter",
      subscriptionStatus: "active",
      aiUsageCount: 0,
    });
    await setDoc(doc(db, "organizations", ORG_B), {
      organizationId: ORG_B,
      name: "B",
      plan: "starter",
      subscriptionStatus: "active",
      aiUsageCount: 0,
    });
    for (const [role, userId] of Object.entries(users)) {
      const organizationId = role === "outsider" ? ORG_B : ORG_A;
      await setDoc(doc(db, "memberships", `${organizationId}_${userId}`), {
        organizationId,
        userId,
        role: role === "outsider" ? "owner" : role,
        status: "active",
      });
      await setDoc(doc(db, "users", userId), { displayName: role });
    }
    await setDoc(doc(db, "organizations", ORG_A, "clients", "client-member"), {
      organizationId: ORG_A,
      userId: users.member,
      displayName: "Member",
      // 연락처가 잠겨 있는지 보려면 잠글 값이 있어야 한다.
      phone: "01012345678",
      name: "김하나",
    });
    await setDoc(doc(db, "organizations", ORG_A, "clients", "client-other"), {
      organizationId: ORG_A,
      userId: "another-member",
      displayName: "Other",
    });
    await setDoc(doc(db, "organizations", ORG_A, "locations", "location-a"), {
      organizationId: ORG_A,
      name: "반송점",
      status: "active",
    });
    await setDoc(doc(db, "organizations", ORG_B, "locations", "location-b"), {
      organizationId: ORG_B,
      name: "다른 조직 지점",
      status: "active",
    });
    await setDoc(doc(db, "events", "event-1"), { organizationId: ORG_A, type: "fixture" });
    await setDoc(doc(db, "auditLogs", "audit-1"), { organizationId: ORG_A, action: "fixture" });
    await setDoc(doc(db, "organizations", ORG_A, "products", PRODUCT_A), productFixture(ORG_A));
    await setDoc(doc(db, "organizations", ORG_B, "products", PRODUCT_B), productFixture(ORG_B));
    await setDoc(doc(db, "organizations", ORG_A, "passes", PASS_A), passFixture(ORG_A, PASS_A));
    /* FC매니저의 취소 창을 재는 두 회원권 (2026-10-26). 하나는 **어제 발급**,
       하나는 **한 회차 쓴 것**이다 -- 창을 좁히는 조건이 둘이라 각각을 따로
       세워야 어느 쪽이 막았는지가 드러난다. */
    await setDoc(doc(db, "organizations", ORG_A, "passes", "pass-stale"),
      passFixture(ORG_A, "pass-stale", {
        createdAt: Timestamp.fromDate(new Date(Date.now() - 48 * 60 * 60 * 1000)),
      }));
    await setDoc(doc(db, "organizations", ORG_A, "passes", "pass-used"),
      passFixture(ORG_A, "pass-used", { remainingCount: 19 }));
    await setDoc(doc(db, "organizations", ORG_B, "passes", PASS_B), passFixture(ORG_B, PASS_B));
    await setDoc(
      doc(db, "organizations", ORG_A, "passes", PASS_A, "ledger", "entry-issue"),
      ledgerFixture(ORG_A, PASS_A, { type: "issue", delta: 20 }),
    );
    /* 아래는 list 규칙을 위한 것이다. 컬렉션이 비어 있으면 평가할 문서가 없어
       거부돼야 할 쿼리도 조용히 통과한다 -- locations 에서 그 구멍 때문에
       결함을 반년 놓쳤다. */
    await setDoc(doc(db, "organizations", ORG_A, "lessons", "lesson-seed"), {
      organizationId: ORG_A, lessonId: "lesson-seed", status: "scheduled",
    });
    await setDoc(doc(db, "organizations", ORG_B, "lessons", "lesson-seed-b"), {
      organizationId: ORG_B, lessonId: "lesson-seed-b", status: "scheduled",
    });
    await setDoc(doc(db, "organizations", ORG_A, "lessons", "lesson-seed", "participants", "client-member"), {
      organizationId: ORG_A, lessonId: "lesson-seed", clientId: "client-member", attendanceStatus: "booked",
    });
    await setDoc(doc(db, "organizations", ORG_A, "lessonNotes", "note-seed"), {
      organizationId: ORG_A, clientId: "client-member", lessonId: "lesson-seed",
      userId: users.member, createdBy: users.instructor,
    });
    await setDoc(doc(db, "runtimeConfig", "aiRecording"), { status: "normal", reasonCode: "", updatedAt: Timestamp.now() });
    await setDoc(doc(db, "runtimeConfig", "settlement"), { minBuilds: { web: "", android: "", ios: "" } });
    await setDoc(doc(db, "runtimeConfig", "appUpdate"), {
      android: { latestBuild: "", minimumBuild: "", message: "" },
      ios: { latestBuild: "", minimumBuild: "", message: "" },
    });
  });
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      /* RULES_UNDER_TEST: 배포 후보(운영본 + 이번 블록) 파일을 그대로 시험할 때 (2026-11-07).
         운영 규칙은 main 보다 뒤에 있어(규칙 2차 미배포) main 파일로만 돌리면 실제로
         나갈 파일을 시험하지 않은 것이 된다. 비우면 저장소 파일이다. */
      rules: await readFile(process.env.RULES_UNDER_TEST || new URL("../../firestore.foundation.rules", import.meta.url), "utf8"),
    },
    storage: {
      rules: await readFile(new URL("../../storage.rules", import.meta.url), "utf8"),
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.clearStorage();
  await seed();
});

after(async () => {
  await testEnv.cleanup();
});

describe("authentication and organization isolation", () => {
  test("unauthenticated users are denied", async () => {
    await assertFails(getDoc(doc(dbFor(null), "organizations", ORG_A)));
  });

  test("another organization is denied", async () => {
    await assertFails(getDoc(doc(dbFor(users.outsider), "organizations", ORG_A)));
  });

  test("legacy users and backup remain accessible only to the owner", async () => {
    await assertSucceeds(getDoc(doc(dbFor(users.member), "users", users.member)));
    await assertSucceeds(setDoc(doc(dbFor(users.member), "users", users.member, "backup", "latest"), { data: {} }));
    await assertFails(getDoc(doc(dbFor(users.outsider), "users", users.member)));
  });

  test("AI consent is owner-only, scope-limited, and versioned", async () => {
    const consentRef = doc(dbFor(users.member), "users", users.member, "aiConsents", "member_local_1");
    await assertSucceeds(setDoc(consentRef, {
      status: "granted",
      policyVersion: "2026-08-23",
      scopes: ["analyzeBody", "summarizeVoice", "recommendSequence", "generateReport"],
      grantedAt: Timestamp.now(),
      revokedAt: null,
      updatedAt: Timestamp.now(),
    }));
    await assertSucceeds(getDoc(consentRef));
    await assertFails(getDoc(doc(dbFor(users.outsider), "users", users.member, "aiConsents", "member_local_1")));
    await assertFails(setDoc(doc(dbFor(users.member), "users", users.member, "aiConsents", "member_local_2"), {
      status: "granted",
      policyVersion: "old-policy",
      scopes: ["analyzeBody", "exportEveryPhoto"],
      grantedAt: Timestamp.now(),
      revokedAt: null,
      updatedAt: Timestamp.now(),
    }));
  });

  test("photo backup metadata is owner-only and path constrained", async () => {
    const payload = {
      organizationId: ORG_A, clientId: "client-member", schemaVersion: 1, photoId: "photo-1", memberId: "member-1", assessmentId: "assessment-1",
      bucketKey: "front", view: "front", date: "2026-08-24", width: 1800, height: 1200,
      storagePath: `users/${users.owner}/photos/photo-1/image.jpg`,
      thumbnailPath: `users/${users.owner}/photos/photo-1/thumb.jpg`,
      imageBytes: 1200, thumbnailBytes: 120, status: "active", record: {}, references: [],
    };
    await assertSucceeds(setDoc(doc(dbFor(users.owner), "users", users.owner, "photoBackups", "photo-1"), payload));
    await assertFails(getDoc(doc(dbFor(users.outsider), "users", users.owner, "photoBackups", "photo-1")));
    await assertFails(setDoc(doc(dbFor(users.owner), "users", users.owner, "photoBackups", "photo-2"), { ...payload, photoId: "photo-2" }));
  });

  test("photo binaries allow only owner JPEG writes and deny client deletes", async () => {
    const path = `users/${users.owner}/photos/photo-1/image.jpg`;
    const ownerRef = ref(storageFor(users.owner), path);
    await assertSucceeds(uploadBytes(ownerRef, new Uint8Array([1, 2, 3]), { contentType: "image/jpeg", cacheControl: "private,no-store,max-age=0", customMetadata: { organizationId: ORG_A, clientId: "client-member" } }));
    await assertSucceeds(getMetadata(ownerRef));
    await assertFails(getMetadata(ref(storageFor(users.outsider), path)));
    await assertFails(uploadBytes(ref(storageFor(users.owner), `users/${users.owner}/photos/photo-2/image.jpg`), new Uint8Array([1]), { contentType: "image/png" }));
    await assertFails(deleteObject(ownerRef));
  });

  test("photo access is revoked for the SAME session on handover and termination; original is immutable", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "clients", "client-member"), { instructorIds: [users.instructor] }, { merge: true });
    });
    const session = testEnv.authenticatedContext(users.instructor);
    const image = ref(session.storage(), `users/${users.instructor}/photos/revocation/image.jpg`);
    const original = ref(session.storage(), `users/${users.instructor}/photos/revocation/original.bin`);
    const metadata = { contentType: "image/jpeg", cacheControl: "private,no-store,max-age=0", customMetadata: { organizationId: ORG_A, clientId: "client-member" } };
    await assertSucceeds(uploadBytes(image, new Uint8Array([1, 2]), metadata));
    await assertSucceeds(uploadBytes(original, new Uint8Array([9, 8, 7]), { ...metadata, contentType: "application/octet-stream" }));
    await assertSucceeds(getBytes(original));
    await assertFails(uploadBytes(original, new Uint8Array([0]), { ...metadata, contentType: "application/octet-stream" }));
    const record = doc(session.firestore(), "users", users.instructor, "photoBackups", "revocation");
    const payload = { photoId: "revocation", memberId: "client-member", organizationId: ORG_A, clientId: "client-member", status: "active", storagePath: image.fullPath, thumbnailPath: `users/${users.instructor}/photos/revocation/thumb.jpg`, originalPath: original.fullPath, imageBytes: 2, thumbnailBytes: 0, references: [] };
    await assertSucceeds(setDoc(record, payload));
    await assertSucceeds(getDoc(record));
    await assertFails(uploadBytes(ref(session.storage(), `users/${users.instructor}/photos/forged/image.jpg`), new Uint8Array([1]), { ...metadata, customMetadata: { organizationId: ORG_A, clientId: "client-other" } }));
    await assertFails(uploadBytes(image, new Uint8Array([1]), { ...metadata, customMetadata: {} }));
    // Derived instructorIds may still be stale: the atomic revocation marker closes that window.
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "clients", "client-member"), { photoAccessRevoked: { [users.instructor]: true } }, { merge: true });
    });
    await assertFails(getBytes(image)); await assertFails(getBytes(original)); await assertFails(getDoc(record));
    await assertFails(setDoc(record, payload));
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "clients", "client-member"), { photoAccessRevoked: { [users.instructor]: false } }, { merge: true });
      await setDoc(doc(context.firestore(), "memberships", `${ORG_A}_${users.instructor}`), { status: "inactive" }, { merge: true });
    });
    await assertFails(getBytes(image)); await assertFails(getDoc(record));
    await assertFails(getMetadata(ref(storageFor(null), image.fullPath)));
  });

  test("remote diagnostics are owner-only, append-only, and bounded", async () => {
    const reportRef = doc(dbFor(users.member), "diagnostics", users.member, "reports", "1724634000000");
    const report = {
      schemaVersion: 1,
      createdAt: "2026-08-26T00:00:00.000Z",
      app: { id: "com.pilateacher.app", version: "1.1.22", build: "37" },
      device: { platform: "android", online: true },
      logs: [{ kind: "voice", event: "failed", code: "no_speech" }],
      logCount: 1,
      uid: users.member,
      uploadedAt: Timestamp.now(),
    };
    await assertSucceeds(setDoc(reportRef, report));
    await assertSucceeds(getDoc(reportRef));
    await assertFails(getDoc(doc(dbFor(users.outsider), "diagnostics", users.member, "reports", "1724634000000")));
    await assertFails(updateDoc(reportRef, { logCount: 0 }));
    await assertFails(setDoc(doc(dbFor(users.member), "diagnostics", users.member, "reports", "bad"), { ...report, transcript: "forbidden" }));
  });

  test("pilot metric attempts contain aggregates only and stay owner-scoped", async () => {
    const metricRef = doc(dbFor(users.member), "pilotMetrics", users.member, "attempts", "audio-safe-1");
    const metric = {
      schemaVersion: 1,
      uid: users.member,
      date: "2026-08-26",
      result: "ok",
      flags: ["tail_dropped"],
      confirmed: false,
      latencyMs: 2340,
      source: "server_audio",
      updatedAt: Timestamp.now(),
    };
    await assertSucceeds(setDoc(metricRef, metric));
    await assertSucceeds(updateDoc(metricRef, { confirmed: true, updatedAt: Timestamp.now() }));
    await assertFails(getDoc(doc(dbFor(users.outsider), "pilotMetrics", users.member, "attempts", "audio-safe-1")));
    await assertFails(setDoc(doc(dbFor(users.member), "pilotMetrics", users.member, "attempts", "bad"), { ...metric, transcript: "forbidden" }));
  });
});

describe("role permissions", () => {
  test("owner can update ordinary organization fields but not billing or AI usage", async () => {
    await assertSucceeds(updateDoc(doc(dbFor(users.owner), "organizations", ORG_A), { name: "Updated" }));
    await assertFails(updateDoc(doc(dbFor(users.owner), "organizations", ORG_A), { plan: "enterprise" }));
    await assertFails(updateDoc(doc(dbFor(users.owner), "organizations", ORG_A), { subscriptionStatus: "cancelled" }));
    await assertFails(updateDoc(doc(dbFor(users.owner), "organizations", ORG_A), { aiUsageCount: 999 }));
  });

  test("manager can no longer create a location", async () => {
    /* 2026-10-26 대표 결정으로 뒤집힌 자리다. 전에는 FC매니저도 만들 수
       있었다 -- 화면은 없었지만 문은 열려 있었다.

       FC매니저의 범위가 맡은 지점으로 정해지면서, 지점을 만들 수 있다는 것은
       **자기 범위를 자기가 넓히는 길**이 된다. */
    await assertFails(setDoc(doc(dbFor(users.manager), "organizations", ORG_A, "locations", "location-a"), {
      organizationId: ORG_A,
      name: "Location",
    }));
  });

  test("the owner level still creates locations", async () => {
    /* 좁히다가 대표까지 막으면 지점을 만들 사람이 없어진다. */
    await assertSucceeds(setDoc(doc(dbFor(users.owner), "organizations", ORG_A, "locations", "location-owner"), {
      organizationId: ORG_A,
      name: "Location",
    }));
  });

  test("a manager still reads the branch list", async () => {
    /* 발급·등록 화면의 지점 칩이 이것으로 뜬다. 읽기까지 막으면 FC매니저는
       회원권을 발급할 수 없다. */
    await assertSucceeds(getDocs(
      collection(dbFor(users.manager), "organizations", ORG_A, COLLECTIONS.LOCATIONS),
    ));
  });

  /* 회원 등록 화면은 지점 목록을 list 쿼리로 읽는다 (location-repository).
     단일 문서 get 이 되는 것과 컬렉션 list 가 되는 것은 규칙에서 같은 동작이
     아니다 -- memberships 에서 같은 자리를 이미 겪었다. */
  const locationsOf = (userId, organizationId) =>
    collection(dbFor(userId), "organizations", organizationId, COLLECTIONS.LOCATIONS);

  test("a member lists the locations of their own organization", async () => {
    const snapshot = await assertSucceeds(getDocs(locationsOf(users.owner, ORG_A)));
    assert.equal(snapshot.size, 1);
    assert.equal(snapshot.docs[0].id, "location-a");
    assert.equal(snapshot.docs[0].data().name, "반송점");
  });

  test("every centre role lists locations, and the member role does not", async () => {
    /* 지점 목록은 회원 등록·발급 화면이 쓴다. 가르치고 운영하는 네 역할은
       그대로 읽는다.

       role "member" 는 2026-09-23 에 닫혔다 (isCentreStaff). 회원 앱은 지점
       이름을 투영에서 받으므로 이 목록이 필요 없고, 열어 두면 소속 문서 하나로
       센터 구조가 드러난다. */
    for (const role of ["owner", "manager", "instructor", "staff"]) {
      await assertSucceeds(getDocs(locationsOf(users[role], ORG_A)), `${role} 이 지점을 읽을 수 있어야 한다`);
    }
    await assertFails(getDocs(locationsOf(users.member, ORG_A)));
  });

  test("another organization's locations are refused", async () => {
    await assertFails(getDocs(locationsOf(users.owner, ORG_B)));
  });

  test("an unauthenticated reader gets nothing from locations", async () => {
    await assertFails(getDocs(locationsOf(null, ORG_A)));
  });

  test("a malformed location no longer poisons the whole list", async () => {
    /* 예전 read 규칙은 resource.data.organizationId 를 봤는데, list 는 쿼리가
       보장하는 것으로 평가되므로 그 조건을 만족시킬 방법이 없었다 -- 지점이
       멀쩡해도 목록 전체가 거부됐고 화면에는 "지점이 없다"로만 보였다.
       list 를 분리한 뒤에는 경로가 조직을 한정하므로 한 건이 망가져도 나머지를
       읽을 수 있다. 그 한 건을 문서로 직접 여는 것은 여전히 막힌다. */
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "locations", "location-no-org"), {
        name: "조직이 빠진 지점",
      });
    });
    const snapshot = await assertSucceeds(getDocs(locationsOf(users.owner, ORG_A)));
    assert.equal(snapshot.size, 2);
    await assertFails(getDoc(doc(dbFor(users.owner), "organizations", ORG_A, "locations", "location-no-org")));
  });

  test("instructor can create an assessment", async () => {
    await assertSucceeds(setDoc(doc(dbFor(users.instructor), "assessments", "assessment-a"), {
      organizationId: ORG_A,
      clientId: "client-member",
      createdBy: users.instructor,
    }));
  });

  test("staff can create lessons but cannot create assessments", async () => {
    await assertSucceeds(setDoc(doc(dbFor(users.staff), "organizations", ORG_A, "lessons", "lesson-a"), {
      organizationId: ORG_A,
      status: "scheduled",
      revision: 1,
    }));
    // 수정 번호 없이 만드는 옛 탭은 거절된다 (2026-10-31, 동기화 1단계).
    await assertFails(setDoc(doc(dbFor(users.staff), "organizations", ORG_A, "lessons", "lesson-old-tab"), {
      organizationId: ORG_A,
      status: "scheduled",
    }));
    await assertFails(setDoc(doc(dbFor(users.staff), "assessments", "assessment-staff"), {
      organizationId: ORG_A,
      clientId: "client-member",
    }));
  });

  test("dual-write client and lesson paths allow same-organization staff only", async () => {
    const staffDb = dbFor(users.staff);
    /* 회원 등록만 대표의 일이 됐다 -- canRegisterClient. 나머지 dual-write 경로
       (수업 · 참석자)는 가르치는 사람들에게 그대로 열려 있고, 그것이 여기서
       확인하려는 것이다. */
    await assertFails(setDoc(doc(staffDb, "organizations", ORG_A, "clients", "client-dual"), {
      organizationId: ORG_A,
      clientId: "client-dual",
      status: "active",
    }));
    await assertSucceeds(setDoc(doc(dbFor(users.owner), "organizations", ORG_A, "clients", "client-dual"), {
      organizationId: ORG_A,
      clientId: "client-dual",
      status: "active",
    }));
    /* dual-write 어댑터(운영에서 꺼짐)도 다시 켤 때는 수정 번호를 실어야 한다 --
       동기화 1단계부터 번호 없는 lessons 쓰기는 거절된다. */
    await assertSucceeds(setDoc(doc(staffDb, "organizations", ORG_A, "lessons", "lesson-dual"), {
      organizationId: ORG_A,
      lessonId: "lesson-dual",
      status: "scheduled",
      revision: 1,
    }));
    await assertSucceeds(setDoc(doc(staffDb, "organizations", ORG_A, "lessons", "lesson-dual", "participants", "client-dual"), {
      organizationId: ORG_A,
      lessonId: "lesson-dual",
      clientId: "client-dual",
      attendanceStatus: "booked",
    }));
    await assertFails(setDoc(doc(dbFor(users.outsider), "organizations", ORG_A, "clients", "client-blocked"), {
      organizationId: ORG_A,
      clientId: "client-blocked",
      status: "active",
    }));
  });

  /* 등록 화면이 쓰는 문서를 규칙이 실제로 받는지, 그리고 잘못된 문서를 실제로
     막는지 고정한다. 규칙은 고정된 집합을 요구하지 않고 "있는 필드만" 검사한다 --
     dual-write 어댑터가 더 넓은 레거시 모양을 쓰기 때문이다. 그래서 어댑터 모양이
     계속 통과하는 것도 함께 확인한다. */

  const registration = (overrides = {}) => ({
    organizationId: ORG_A,
    name: "김하나",
    phone: "01012345678",
    locationId: "bansong",
    status: "active",
    createdAt: serverTimestamp(),
    createdBy: users.owner,
    ...overrides,
  });
  const clientRef = (userId, clientId) => doc(dbFor(userId), "organizations", ORG_A, "clients", clientId);

  test("the registration screen's document is accepted", async () => {
    await assertSucceeds(setDoc(clientRef(users.owner, "client-registered"), registration()));
  });

  test("only the owner and the FC manager register a member", async () => {
    /* 강사가 같은 사람을 다시 등록하면 같은 회원이 둘이 되고 수업 기록이
       갈라진다. FC매니저는 상담·계약을 받는 사람이라 2026-09-23 에 다시 열었다
       -- canRegisterClient. 읽기와 수정은 가르치는 사람들에게 그대로 열려 있다. */
    await assertSucceeds(setDoc(
      doc(dbFor(users.manager), "organizations", ORG_A, "clients", "client-by-manager"),
      registration({ createdBy: users.manager }),
    ));
    for (const userId of [users.instructor, users.staff, users.outsider]) {
      await assertFails(setDoc(
        doc(dbFor(userId), "organizations", ORG_A, "clients", `client-by-${userId}`),
        registration({ createdBy: userId }),
      ), userId);
    }
  });

  test("a nameless or mistyped client is refused", async () => {
    const refused = {
      "빈 이름": registration({ name: "" }),
      "이름이 문자열이 아님": registration({ name: 123 }),
      "연락처가 문자열이 아님": registration({ phone: 1012345678 }),
      "지점이 문자열이 아님": registration({ locationId: 7 }),
      "없는 상태": registration({ status: "made-up" }),
    };
    for (const [label, payload] of Object.entries(refused)) {
      await assertFails(setDoc(clientRef(users.owner, "client-refused"), payload), label);
    }
  });

  test("a client-made timestamp is refused even when it looks right", async () => {
    // 시각은 호출자가 기록을 소급해 적을 수 있는 유일한 필드다.
    await assertFails(setDoc(clientRef(users.owner, "client-backdated"), registration({
      createdAt: Timestamp.fromDate(new Date("2020-01-01T00:00:00Z")),
    })));
  });

  test("nobody files a registration under someone else's name", async () => {
    await assertFails(setDoc(clientRef(users.owner, "client-forged"), registration({
      createdBy: users.instructor,
    })));
  });

  test("the legacy dual-write shape still passes the new validation", async () => {
    /* 규칙을 조인 뒤에도 이관 경로가 살아 있어야 한다. locationId 는 레거시
       회원에게 아직 지점이 없을 때 null 로 온다.

       쓰는 사람이 대표다 -- 등록을 대표로 좁힌 뒤로 이 본문도 대표만 넣을 수
       있다. 이관은 원래 대표가 누르는 화면이라 경로는 그대로다. */
    await assertSucceeds(setDoc(clientRef(users.owner, "client-legacy"), {
      organizationId: ORG_A,
      clientId: "client-legacy",
      locationId: null,
      name: "이두리",
      phone: "01099998888",
      status: CLIENT_STATUS.INACTIVE,
      instructorId: null,
      membershipBalance: { regular: 10, service: 2 },
      legacySource: { userId: users.staff, memberId: "client-legacy" },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: users.owner,
    }));
  });

  test("the statuses the rules accept cover the ones registration can make", () => {
    for (const status of CLIENT_STATUS_FOR_CREATE) {
      assert.ok(Object.values(CLIENT_STATUS).includes(status), `${status} 가 상수에 없다`);
    }
  });

  const clientsOf = (userId, organizationId) =>
    collection(dbFor(userId), "organizations", organizationId, COLLECTIONS.CLIENTS);

  test("the member directory lists the organization's clients", async () => {
    // 회원 관리 화면이 하는 연산이다. 지점 목록과 같은 자리를 지난다.
    const snapshot = await assertSucceeds(getDocs(clientsOf(users.owner, ORG_A)));
    assert.ok(snapshot.size >= 1);
  });

  test("every staff role lists the directory, an outsider does not", async () => {
    for (const role of ["owner", "manager", "instructor", "staff"]) {
      await assertSucceeds(getDocs(clientsOf(users[role], ORG_A)), `${role} 은 명부를 읽을 수 있어야 한다`);
    }
    await assertFails(getDocs(clientsOf(users.outsider, ORG_A)));
    await assertFails(getDocs(clientsOf(null, ORG_A)));
  });

  test("a plain member cannot list the directory, only their own document", async () => {
    /* get 규칙은 자기와 연결된 문서 한 건을 읽게 해 주지만, 쿼리는 "내 것만"을
       증명할 필터가 없으면 그 조건을 표현할 수 없다. 명부 열람은 직원의 일이다. */
    await assertFails(getDocs(clientsOf(users.member, ORG_A)));
    await assertSucceeds(getDoc(doc(dbFor(users.member), "organizations", ORG_A, "clients", "client-member")));
  });

  /* ── 이관이 쓰기 전에 하는 읽기 ─────────────────────────────────────────
     이관은 멱등해야 한다 -- 대표가 같은 파일을 두 번 올려도 앱에서 고친 값이
     되돌아가면 안 된다. 그래서 행마다 쓰기 전에 그 문서가 이미 있는지 읽는다.

     그 읽기는 대부분 "없는 문서" 를 향한다. 1차 업로드의 22행이 전부 새 회원이면
     22번 다 없는 문서다. 없는 문서의 get 에서 resource 는 null 이고,
     resource.data.organizationId 를 보는 조건은 그 자리에서 거부된다 --
     데이터가 아니라 규칙이 막은 것이고, 화면에는 permission-denied 한 줄로만
     돌아온다.

     이관은 1년에 한 번 누르는 기능이라 아무도 다시 눌러 보지 않는다. 여기에
     못을 박아 둔다. */

  test("staff may ask whether a client document exists, and get no for a missing one", async () => {
    const missing = (userId) => getDoc(doc(dbFor(userId), "organizations", ORG_A, "clients", "csv_01000000000"));
    for (const role of ["owner", "manager", "instructor", "staff"]) {
      const snapshot = await assertSucceeds(missing(users[role]), `${role} 이 없는 문서를 확인하지 못한다`);
      assert.equal(snapshot.exists(), false);
    }
  });

  test("asking about a document that is not there tells an outsider nothing", async () => {
    /* 명부를 훑을 수 없는 사람에게 존재 여부를 열어 주면 clientId 가 csv_{연락처}
       라서 "이 번호가 이 센터에 있는가" 를 물어보는 통로가 된다. */
    await assertFails(getDoc(doc(dbFor(users.member), "organizations", ORG_A, "clients", "csv_01000000000")));
    await assertFails(getDoc(doc(dbFor(users.outsider), "organizations", ORG_A, "clients", "csv_01000000000")));
    await assertFails(getDoc(doc(dbFor(null), "organizations", ORG_A, "clients", "csv_01000000000")));
  });

  test("the migration's own sequence runs: ask, write, ask again", async () => {
    /* 이관 한 행이 실제로 지나는 길이다. 앞의 두 테스트는 조각을 보지만, 조각이
       다 서 있어도 순서가 막히면 업로드는 실패한다 -- 22행이 그렇게 실패했다.

       두 번째 물음이 "있다" 로 돌아오는 것이 멱등성의 전부다. 여기가 막히면
       두 번째 업로드가 앱에서 고친 값을 덮어쓴다. */
    const clientId = "csv_01044445555";
    const ref = () => doc(dbFor(users.owner), "organizations", ORG_A, "clients", clientId);

    const before = await assertSucceeds(getDoc(ref()));
    assert.equal(before.exists(), false, "쓰기 전에는 없다고 답해야 한다");

    await assertSucceeds(setDoc(ref(), {
      organizationId: ORG_A,
      name: "박세명",
      phone: "01044445555",
      locationId: "location-a",
      status: "active",
      createdAt: serverTimestamp(),
      createdBy: users.owner,
    }));

    const after = await assertSucceeds(getDoc(ref()));
    assert.equal(after.exists(), true, "두 번째 업로드가 이 답으로 덮어쓰기를 멈춘다");
  });

  test("member reads only the linked client document", async () => {
    await assertSucceeds(getDoc(doc(dbFor(users.member), "organizations", ORG_A, "clients", "client-member")));
    await assertFails(getDoc(doc(dbFor(users.member), "organizations", ORG_A, "clients", "client-other")));
  });
});

describe("PT passes and their ledger", () => {
  const passRef = (userId, organizationId, passId) =>
    doc(dbFor(userId), "organizations", organizationId, "passes", passId);
  const ledgerRef = (userId, organizationId, passId, entryId) =>
    doc(dbFor(userId), "organizations", organizationId, "passes", passId, "ledger", entryId);

  test("members read passes and outsiders do not", async () => {
    await assertSucceeds(getDoc(passRef(users.instructor, ORG_A, PASS_A)));
    await assertFails(getDoc(passRef(users.outsider, ORG_A, PASS_A)));
    await assertFails(getDoc(passRef(null, ORG_A, PASS_A)));
  });

  test("only the owner and the FC manager issue a pass", async () => {
    /* 발급은 그 순간 급여의 근거를 만들고, 원장은 append-only 라 고칠 수 없다.
       FC매니저에게는 2026-09-23 에 다시 열었다 -- canIssuePass. 강사는 여전히
       자기 앞으로 회원권을 만들 수 없다. */
    await assertSucceeds(setDoc(passRef(users.owner, ORG_A, "pass-by-owner"), passFixture(ORG_A, "pass-by-owner")));
    await assertSucceeds(setDoc(passRef(users.manager, ORG_A, "pass-by-manager"), passFixture(ORG_A, "pass-by-manager")));
    for (const userId of [users.instructor, users.staff]) {
      await assertFails(setDoc(
        passRef(userId, ORG_A, `pass-by-${userId}`),
        passFixture(ORG_A, `pass-by-${userId}`),
      ), userId);
    }
  });

  test("a typed base unit price rides the same issuing door", async () => {
    /* 2026-11-07 대표 결정: 발급 화면에서 강사 기준 단가를 직접 정한다. 칸이
       셋 늘지만(unitPriceSource · standardUnitPrice · unitPriceReason) passes
       create 는 hasAll(하한)이라 규칙을 고치지 않는다. 정할 수 있는 사람은
       발급할 수 있는 사람과 같다 -- 강사 · staff 는 발급 문부터 닫혀 있다. */
    const typed = (id) => passFixture(ORG_A, id, {
      baseUnitPrice: 33000, unitPriceSource: "manual", standardUnitPrice: 30000, unitPriceReason: "지점 단가",
    });
    await assertSucceeds(setDoc(passRef(users.owner, ORG_A, "pass-typed-owner"), typed("pass-typed-owner")));
    await assertSucceeds(setDoc(passRef(users.manager, ORG_A, "pass-typed-manager"), typed("pass-typed-manager")));
    for (const userId of [users.instructor, users.staff]) {
      await assertFails(setDoc(passRef(userId, ORG_A, `pass-typed-${userId}`), typed(`pass-typed-${userId}`)), userId);
    }
  });

  test("a pass whose organizationId disagrees with its path is rejected", async () => {
    await assertFails(setDoc(
      passRef(users.owner, ORG_A, "pass-wrong-org"),
      passFixture(ORG_B, "pass-wrong-org"),
    ));
  });

  test("the owner rewrites a pass, and nobody deletes one", async () => {
    /* 출석 체크가 생기면서 잔여 한 칸을 줄이는 일은 수업하는 사람 모두에게
       열렸다 -- 아래 "checking attendance" 블록이 그 경계를 따로 고정한다.
       여기서 지키는 것은 나머지다: 회원권의 다른 모든 값은 대표의 것이고,
       조직을 옮기는 것과 지우는 것은 누구에게도 열려 있지 않다. */
    await assertSucceeds(updateDoc(passRef(users.owner, ORG_A, PASS_A), {
      organizationId: ORG_A,
      contractPrice: 990000,
    }));
    await assertFails(updateDoc(passRef(users.manager, ORG_A, PASS_A), { contractPrice: 1 }));
    await assertFails(updateDoc(passRef(users.instructor, ORG_A, PASS_A), { contractPrice: 1 }));
    await assertFails(updateDoc(passRef(users.owner, ORG_A, PASS_A), { organizationId: ORG_B }));
    await assertFails(deleteDoc(passRef(users.owner, ORG_A, PASS_A)));
  });

  test("instructors append a deduction to the ledger", async () => {
    await assertSucceeds(setDoc(
      ledgerRef(users.instructor, ORG_A, PASS_A, "entry-deduct"),
      ledgerFixture(ORG_A, PASS_A),
    ));
    await assertSucceeds(getDoc(ledgerRef(users.instructor, ORG_A, PASS_A, "entry-issue")));
    await assertFails(setDoc(
      ledgerRef(users.staff, ORG_A, PASS_A, "entry-by-staff"),
      ledgerFixture(ORG_A, PASS_A, { instructorId: users.staff, createdBy: users.staff }),
    ));
  });

  test("a ledger entry whose body disagrees with its path is rejected", async () => {
    await assertFails(setDoc(
      ledgerRef(users.instructor, ORG_A, PASS_A, "entry-wrong-pass"),
      ledgerFixture(ORG_A, PASS_B),
    ));
    await assertFails(setDoc(
      ledgerRef(users.instructor, ORG_A, PASS_A, "entry-wrong-org"),
      ledgerFixture(ORG_B, PASS_A),
    ));
  });

  test("nobody edits or removes a ledger entry", async () => {
    for (const userId of [users.owner, users.manager, users.instructor]) {
      await assertFails(updateDoc(ledgerRef(userId, ORG_A, PASS_A, "entry-issue"), { delta: 999 }));
      await assertFails(deleteDoc(ledgerRef(userId, ORG_A, PASS_A, "entry-issue")));
    }
  });

  test("one organization never reaches another organization passes", async () => {
    await assertFails(getDoc(passRef(users.owner, ORG_B, PASS_B)));
    await assertFails(setDoc(passRef(users.owner, ORG_B, "pass-crossing"), passFixture(ORG_B, "pass-crossing")));
    await assertFails(getDoc(ledgerRef(users.instructor, ORG_B, PASS_B, "entry-issue")));
    await assertFails(setDoc(
      ledgerRef(users.instructor, ORG_B, PASS_B, "entry-crossing"),
      ledgerFixture(ORG_B, PASS_B),
    ));
  });
});

describe("membership products are added and archived, never edited", () => {
  const productRef = (userId, organizationId, productId) =>
    doc(dbFor(userId), "organizations", organizationId, "products", productId);

  function withoutField(body, field) {
    const copy = { ...body };
    delete copy[field];
    return copy;
  }

  test("members read products and outsiders do not", async () => {
    await assertSucceeds(getDoc(productRef(users.instructor, ORG_A, PRODUCT_A)));
    await assertFails(getDoc(productRef(users.outsider, ORG_A, PRODUCT_A)));
    await assertFails(getDoc(productRef(null, ORG_A, PRODUCT_A)));
  });

  test("only the owner and the FC manager add a product", async () => {
    await assertSucceeds(setDoc(productRef(users.owner, ORG_A, "product-by-owner"), productFixture(ORG_A)));
    await assertSucceeds(setDoc(
      productRef(users.manager, ORG_A, "product-by-manager"),
      productFixture(ORG_A, { createdBy: users.manager }),
    ));
    for (const userId of [users.instructor, users.staff]) {
      await assertFails(setDoc(
        productRef(userId, ORG_A, `product-by-${userId}`),
        productFixture(ORG_A, { createdBy: userId }),
      ));
    }
  });

  test("a product whose organizationId disagrees with its path is rejected", async () => {
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-wrong-org"), productFixture(ORG_B)));
  });

  test("every field in the set is required", async () => {
    for (const field of [
      "organizationId", "name", "sessionType", "payCategory",
      "defaultSessions", "defaultPrice", "status", "createdAt", "createdBy",
    ]) {
      await assertFails(setDoc(
        productRef(users.owner, ORG_A, `product-missing-${field}`),
        withoutField(productFixture(ORG_A), field),
      ));
    }
  });

  test("an unlisted field is rejected", async () => {
    await assertFails(setDoc(
      productRef(users.owner, ORG_A, "product-extra"),
      productFixture(ORG_A, { unitPrice: 60000 }),
    ));
  });

  test("name has to be a non-empty string", async () => {
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-empty-name"), productFixture(ORG_A, { name: "" })));
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-int-name"), productFixture(ORG_A, { name: 20 })));
  });

  test("sessionType and payCategory come from their allowed lists", async () => {
    for (const sessionType of SESSION_TYPES) {
      await assertSucceeds(setDoc(
        productRef(users.owner, ORG_A, `product-type-${sessionType}`),
        productFixture(ORG_A, { sessionType, payCategory: "service" }),
      ));
    }
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-type-3on1"), productFixture(ORG_A, { sessionType: "pt_3_1" })));
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-pay-typo"), productFixture(ORG_A, { payCategory: "pt_1_1_New" })));
  });

  test("every pay category that fits the session type is accepted", async () => {
    for (const payCategory of PT_1_1_CATEGORIES) {
      await assertSucceeds(setDoc(
        productRef(users.owner, ORG_A, `product-1on1-${payCategory}`),
        productFixture(ORG_A, { sessionType: "pt_1_1", payCategory }),
      ));
    }
    for (const payCategory of PT_2_1_CATEGORIES) {
      await assertSucceeds(setDoc(
        productRef(users.owner, ORG_A, `product-2on1-${payCategory}`),
        productFixture(ORG_A, { sessionType: "pt_2_1", payCategory }),
      ));
    }
    for (const payCategory of DIOSA_CATEGORIES) {
      await assertSucceeds(setDoc(
        productRef(users.owner, ORG_A, `product-diosa-${payCategory}`),
        productFixture(ORG_A, { sessionType: "diosa", payCategory }),
      ));
    }
  });

  test("diosa is its own session type and takes nothing else", async () => {
    /* 디오사 상품을 만들 길이 없으면 회원권도 발급할 수 없고, 그러면 디오사만
       끊은 회원은 아무 수업도 못 받는다 -- 2026-10-10 까지 그 상태였다.

       서비스도 기타도 붙이지 않는다: 관리 수업의 단가는 고정이고(20,000 /
       35,000), 다른 카테고리가 섞이면 그 고정이 깨진다. */
    for (const payCategory of ["service", "etc", "pt_1_1_new", "letmein"]) {
      await assertFails(setDoc(
        productRef(users.owner, ORG_A, `product-diosa-bad-${payCategory}`),
        productFixture(ORG_A, { sessionType: "diosa", payCategory }),
      ), payCategory);
    }
    // 반대쪽도 막힌다. 디오사 카테고리는 PT 상품에 붙지 않는다.
    for (const sessionType of ["pt_1_1", "pt_2_1"]) {
      await assertFails(setDoc(
        productRef(users.owner, ORG_A, `product-${sessionType}-diosa`),
        productFixture(ORG_A, { sessionType, payCategory: "diosa_a" }),
      ), sessionType);
    }
  });

  test("the session types the rules take are the ones the app offers", async () => {
    /* 규칙은 import 을 할 수 없어 리터럴로 적는다. 한쪽만 늘면 화면에서는
       고를 수 있는데 저장이 거부된다. */
    assert.deepEqual(Object.values(SESSION_TYPE).sort(), ["diosa", "pt_1_1", "pt_2_1"]);
  });

  test("a pay category from the other session shape is rejected", async () => {
    for (const payCategory of ["pt_2_1_new", "pt_2_1_repurchase"]) {
      await assertFails(setDoc(
        productRef(users.owner, ORG_A, `product-1on1-bad-${payCategory}`),
        productFixture(ORG_A, { sessionType: "pt_1_1", payCategory }),
      ));
    }
    for (const payCategory of ["pt_1_1_new", "pt_1_1_repurchase_event", "pt_1_1_repurchase_normal"]) {
      await assertFails(setDoc(
        productRef(users.owner, ORG_A, `product-2on1-bad-${payCategory}`),
        productFixture(ORG_A, { sessionType: "pt_2_1", payCategory }),
      ));
    }
  });

  test("letmein is 1:1 only while service and etc attach to either shape", async () => {
    await assertSucceeds(setDoc(
      productRef(users.owner, ORG_A, "product-letmein-1on1"),
      productFixture(ORG_A, { sessionType: "pt_1_1", payCategory: "letmein" }),
    ));
    await assertFails(setDoc(
      productRef(users.owner, ORG_A, "product-letmein-2on1"),
      productFixture(ORG_A, { sessionType: "pt_2_1", payCategory: "letmein" }),
    ));
    for (const sessionType of SESSION_TYPES) {
      for (const payCategory of ["service", "etc"]) {
        await assertSucceeds(setDoc(
          productRef(users.owner, ORG_A, `product-${sessionType}-${payCategory}`),
          productFixture(ORG_A, { sessionType, payCategory }),
        ));
      }
    }
  });

  test("defaultSessions must be positive and defaultPrice non-negative", async () => {
    await assertSucceeds(setDoc(productRef(users.owner, ORG_A, "product-free"), productFixture(ORG_A, { defaultPrice: 0 })));
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-zero-sessions"), productFixture(ORG_A, { defaultSessions: 0 })));
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-string-sessions"), productFixture(ORG_A, { defaultSessions: "20" })));
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-negative-price"), productFixture(ORG_A, { defaultPrice: -1 })));
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-string-price"), productFixture(ORG_A, { defaultPrice: "1200000" })));
  });

  test("status, createdAt and createdBy are constrained at creation", async () => {
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-bad-status"), productFixture(ORG_A, { status: "draft" })));
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-backdated"), productFixture(ORG_A, { createdAt: hoursAgo(24) })));
    await assertFails(setDoc(productRef(users.owner, ORG_A, "product-forged"), productFixture(ORG_A, { createdBy: users.manager })));
  });

  test("status moves both ways and nothing else moves", async () => {
    const ownerRef = productRef(users.owner, ORG_A, PRODUCT_A);
    await assertSucceeds(updateDoc(ownerRef, { status: "archived" }));
    await assertSucceeds(updateDoc(ownerRef, { status: "active" }));
    await assertFails(updateDoc(ownerRef, { status: "draft" }));
    await assertFails(updateDoc(ownerRef, { name: "renamed" }));
    await assertFails(updateDoc(ownerRef, { defaultPrice: 990000 }));
    await assertFails(updateDoc(ownerRef, { defaultSessions: 10 }));
    await assertFails(updateDoc(ownerRef, { payCategory: "etc" }));
    await assertFails(updateDoc(ownerRef, { sessionType: "pt_2_1" }));
    await assertFails(updateDoc(ownerRef, { createdBy: users.manager }));
    await assertFails(updateDoc(ownerRef, { status: "archived", defaultPrice: 990000 }));
    await assertFails(updateDoc(ownerRef, { unitPrice: 60000 }));
  });

  /* 기타만 회당 단가를 들고 간다. 표가 단가를 정해 주지 않는 카테고리가 그
     하나이고, 다른 카테고리에도 자리를 열어 두면 단가의 답이 둘이 된다 -- 표와
     어긋난 상품으로 발급된 회원권은 원장이 append-only 라 고칠 수 없다. */
  test("an etc product must carry the rate it will be issued at", async () => {
    await assertSucceeds(setDoc(
      productRef(users.owner, ORG_A, "product-etc-priced"),
      productFixture(ORG_A, { payCategory: "etc", baseUnitPrice: 28000 }),
    ));
    // 만원으로 떨어지지 않는 값이 실제로 쓰인다. 0원 상품도 있을 수 있다.
    await assertSucceeds(setDoc(
      productRef(users.owner, ORG_A, "product-etc-free"),
      productFixture(ORG_A, { payCategory: "etc", baseUnitPrice: 0 }),
    ));
    await assertFails(setDoc(
      productRef(users.owner, ORG_A, "product-etc-unpriced"),
      withoutField(productFixture(ORG_A, { payCategory: "etc" }), "baseUnitPrice"),
    ));
    for (const bad of [-1, "25000", 25000.5, null]) {
      await assertFails(setDoc(
        productRef(users.owner, ORG_A, `product-etc-bad-${String(bad)}`),
        productFixture(ORG_A, { payCategory: "etc", baseUnitPrice: bad }),
      ), JSON.stringify(bad));
    }
  });

  test("every other category is refused a rate of its own", async () => {
    for (const payCategory of ["pt_1_1_new", "pt_1_1_repurchase_normal", "service", "letmein"]) {
      await assertFails(setDoc(
        productRef(users.owner, ORG_A, `product-priced-${payCategory}`),
        productFixture(ORG_A, { payCategory, baseUnitPrice: 25000 }),
      ), payCategory);
    }
  });

  test("the rate cannot be added, changed or dropped after the fact", async () => {
    /* 상품은 고치지 않고 종료한 뒤 새로 추가한다. 단가만 예외로 두면 이미
       발급된 회원권이 팔린 조건과 다른 숫자를 가리키게 된다. */
    const etcRef = productRef(users.owner, ORG_A, "product-etc-locked");
    await assertSucceeds(setDoc(etcRef, productFixture(ORG_A, { payCategory: "etc", baseUnitPrice: 25000 })));
    await assertSucceeds(updateDoc(etcRef, { status: "archived" }));
    await assertFails(updateDoc(etcRef, { baseUnitPrice: 30000 }));
    await assertFails(updateDoc(etcRef, { status: "active", baseUnitPrice: 30000 }));
    await assertFails(updateDoc(etcRef, { baseUnitPrice: deleteField() }));
    // 없던 상품에 나중에 붙이는 것도 막는다.
    await assertFails(updateDoc(productRef(users.owner, ORG_A, PRODUCT_A), { baseUnitPrice: 25000 }));
  });

  test("only the owner and the FC manager archive, and nobody deletes", async () => {
    await assertFails(updateDoc(productRef(users.instructor, ORG_A, PRODUCT_A), { status: "archived" }));
    await assertSucceeds(updateDoc(productRef(users.manager, ORG_A, PRODUCT_A), { status: "archived" }));
    await assertFails(deleteDoc(productRef(users.owner, ORG_A, PRODUCT_A)));
  });

  test("one organization never reaches another organization products", async () => {
    await assertFails(getDoc(productRef(users.owner, ORG_B, PRODUCT_B)));
    await assertFails(setDoc(productRef(users.owner, ORG_B, "product-crossing"), productFixture(ORG_B)));
    await assertFails(updateDoc(productRef(users.owner, ORG_B, PRODUCT_B), { status: "archived" }));
  });
});

/* ── 대표가 passes 를 쓰는 길 전수 ───────────────────────────────────────

   회원권 수정(잔여 조정·만료일 변경)을 넣기 전에 대표 갈래를 조여야 한다.
   지금은 `hasRole(["owner"])` 한 줄뿐이라 대표 계정이 remainingCount 를 -5 로
   쓰거나 만료일을 아무 날짜로 바꿔도 통과한다 -- 화면이 없을 뿐이고 문은
   열려 있다.

   조이기 전에 **지금 무엇이 지나가고 있는지**를 먼저 못 박는다. 아래 일곱은
   앱이 실제로 쓰는 배치를 그대로 옮긴 것이다. 규칙을 고친 뒤에도 이 일곱이
   그대로 통과해야 한다 -- 하나라도 깨지면 그 규칙은 틀린 것이다.

   경로는 코드에서 세었다 (paths.pass 를 쓰는 자리 전부):
     pass-repository.js  292 issuePass · 354 transferPassInstructor ·
                         650 deductPass · 944 correctDeduction ·
                         1014 cancelPass · 1158·1166 transferPass
     migration-repository.js 630 applyPassMigration */

describe("every way the owner writes a pass today", () => {
  /* 항목 본문은 ledgerFixture 를 쓰지 않고 앱이 쓰는 것을 그대로 옮긴다.
     기본값에 category·unitPrice·lessonId 가 들어 있는데 transfer·handover·
     cancel 에는 그 셋이 있으면 안 된다 -- fixture 로 덮으면 앱이 실제로
     보내는 모양과 어긋나고, 그러면 이 테스트가 지키는 것이 없어진다. */
  const common = (passId) => ({
    organizationId: ORG_A, passId, clientId: "client-member", locationId: "location-a",
    occurredAt: hoursAgo(2), createdAt: serverTimestamp(), createdBy: users.owner,
  });
  const passAt = (db, passId) => doc(db, "organizations", ORG_A, "passes", passId);
  const ledgerAt = (db, passId, entryId) =>
    doc(db, "organizations", ORG_A, "passes", passId, "ledger", entryId);

  test("1. 발급 — 회원권과 issue 항목이 한 배치다", async () => {
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(passAt(db, "pin-issue"), passFixture(ORG_A, "pin-issue"));
    batch.set(ledgerAt(db, "pin-issue", "pin-issue-entry"), {
      ...common("pin-issue"), type: "issue", delta: 20,
      category: "pt_1_1_new", unitPrice: 60000, instructorId: users.instructor,
    });
    await assertSucceeds(batch.commit());
  });

  test("2. 담당 교체 · 인수인계 — transfer 항목과 두 칸만 움직인다", async () => {
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, PASS_A, "pin-transfer-instructor"), {
      ...common(PASS_A), type: "transfer", delta: 0,
      fromInstructorId: users.instructor, toInstructorId: "instructor-b",
    });
    batch.update(passAt(db, PASS_A), { instructorId: "instructor-b", handedOver: true });
    batch.update(doc(db, "organizations", ORG_A, "clients", "client-member"), { [`photoAccessRevoked.${users.instructor}`]: true, "photoAccessRevoked.instructor-b": false });
    await assertSucceeds(batch.commit());
  });

  test("3. 차감 — 잔여가 하나 줄고 deduct 항목이 붙는다", async () => {
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, PASS_A, "pin-deduct-entry"), {
      ...common(PASS_A), type: "deduct", delta: -1,
      category: "pt_1_1_new", unitPrice: 60000,
      instructorId: users.instructor, lessonId: "lesson-seed",
    });
    batch.update(passAt(db, PASS_A), { remainingCount: increment(-1) });
    await assertSucceeds(batch.commit());
  });

  test("4. 차감 되돌리기 — 잔여가 하나 늘고 correction 항목이 붙는다", async () => {
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, PASS_A, "entry-issue_correction"), {
      ...common(PASS_A), type: "correction", delta: 1,
      category: "pt_1_1_new", unitPrice: 60000,
      correctsEntryId: "entry-issue", reason: "잘못 눌렀습니다",
      instructorId: users.instructor,
    });
    batch.update(passAt(db, PASS_A), { remainingCount: increment(1) });
    await assertSucceeds(batch.commit());
  });

  test("5. 취소 — 잔여를 0 으로 내리고 상태를 바꾼다", async () => {
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, PASS_A, `${PASS_A}_cancel`), {
      ...common(PASS_A), type: "cancel", delta: -20, reason: "환불",
    });
    batch.update(passAt(db, PASS_A), { status: "cancelled", remainingCount: 0 });
    await assertSucceeds(batch.commit());
  });

  test("6. 양도 — 원본에서 빼고 새 회원권을 만든다 (문서 넷)", async () => {
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.update(passAt(db, PASS_A), { remainingCount: increment(-5) });
    /* 받는 회원은 달라야 한다 -- 규칙이 "자기 자신에게 넘기는 것은 양도가
       아니다" 로 막는다. */
    batch.set(ledgerAt(db, PASS_A, "pin-handover-out"), {
      ...common(PASS_A), type: "handover", delta: -5,
      toPassId: "pin-transfer-new", toClientId: "client-other",
      instructorId: users.instructor,
    });
    batch.set(passAt(db, "pin-transfer-new"),
      passFixture(ORG_A, "pin-transfer-new", {
        clientId: "client-other", remainingCount: 5, totalSessions: 5,
      }));
    batch.set(ledgerAt(db, "pin-transfer-new", "pin-handover-in"), {
      ...common("pin-transfer-new"), clientId: "client-other",
      type: "issue", delta: 5,
      category: "pt_1_1_new", unitPrice: 0, instructorId: users.instructor,
    });
    await assertSucceeds(batch.commit());
  });

  test("7. 엑셀 이관 — 회원권과 issue 항목이 한 배치다", async () => {
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(passAt(db, "pin-migrated"),
      passFixture(ORG_A, "pin-migrated", { remainingCount: 7, totalSessions: 7 }));
    batch.set(ledgerAt(db, "pin-migrated", "pin-migrated_issue"), {
      ...common("pin-migrated"), type: "issue", delta: 7,
      category: "pt_1_1_new", unitPrice: 0, instructorId: users.instructor,
    });
    await assertSucceeds(batch.commit());
  });

  test("7-1. 다 쓴 회원권도 이관된다 — 남은횟수 0 (2026-10-27 결정 4)", async () => {
    /* 장유점 43줄이 permission-denied 로 멈춘 자리다. 막은 것은 회원권 문서가
       아니라 **원장의 발급 항목**이었다 -- 이관은 남은 횟수를 그대로 발급으로
       적고, 다 쓴 회원권은 그 값이 0 이다. 두 반쪽이 한 배치라 회원권까지
       함께 거부됐다.

       올리지 못하면 그 회원의 지난 계약이 앱에 아예 없는 것이 되고, 차수와
       누적이 그만큼 어긋난다. */
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(passAt(db, "pin-migrated-spent"),
      passFixture(ORG_A, "pin-migrated-spent", { remainingCount: 0, totalSessions: 20 }));
    batch.set(ledgerAt(db, "pin-migrated-spent", "pin-migrated-spent_issue"), {
      ...common("pin-migrated-spent"), type: "issue", delta: 0,
      category: "pt_1_1_new", unitPrice: 0, instructorId: users.instructor,
    });
    await assertSucceeds(batch.commit());
  });

  /* ── 역할과 무관하게 지키는 것 ─────────────────────────────────────
     대표 갈래는 hasRole(["owner"]) 한 줄이라 아무 값이나 통과했다. 화면이
     없었을 뿐 문은 열려 있었고, 그 문으로는 고칠 수 없는 상태가 만들어진다. */

  test("대표도 잔여를 음수로 쓰지 못한다", async () => {
    /* 음수가 되면 회원 앱이 "-5회 남음" 을 그리고 원장의 합과도 어긋난다.
       원장은 append-only 라 그 어긋남은 고칠 수 없다. */
    await assertFails(updateDoc(passAt(dbFor(users.owner), PASS_A), { remainingCount: -5 }));
    await assertFails(updateDoc(passAt(dbFor(users.owner), PASS_A), { remainingCount: increment(-999) }));
    // 0 은 된다 -- 취소가 그 길로 간다.
    await assertSucceeds(updateDoc(passAt(dbFor(users.owner), PASS_A), { remainingCount: 0 }));
  });

  test("잔여는 숫자가 아니면 들어가지 못한다", async () => {
    await assertFails(updateDoc(passAt(dbFor(users.owner), PASS_A), { remainingCount: "다섯" }));
    await assertFails(updateDoc(passAt(dbFor(users.owner), PASS_A), { remainingCount: 1.5 }));
  });

  test("만료일은 날짜여야 한다", async () => {
    /* 날짜가 아니면 회원 앱의 만료 표시와 운영중/만료 판정이 통째로
       무너진다 -- 둘 다 이 값 하나를 읽는다. */
    await assertFails(updateDoc(passAt(dbFor(users.owner), PASS_A), { expiresAt: "2099-01-01" }));
    await assertFails(updateDoc(passAt(dbFor(users.owner), PASS_A), { expiresAt: 0 }));
    await assertSucceeds(updateDoc(passAt(dbFor(users.owner), PASS_A), {
      expiresAt: Timestamp.fromDate(new Date(2099, 0, 1)),
    }));
  });

  test("강사는 지금도 잔여를 올리거나 만료일을 바꾸지 못한다", async () => {
    await assertFails(updateDoc(passAt(dbFor(users.instructor), PASS_A), { remainingCount: increment(1) }));
    await assertFails(updateDoc(passAt(dbFor(users.instructor), PASS_A), {
      expiresAt: Timestamp.fromDate(new Date(2099, 0, 1)),
    }));
  });
});

/* ── 잔여 조정과 만료일 변경 ─────────────────────────────────────────────

   둘 다 수업이 아니다. 하나는 숫자를 맞추는 일이고 하나는 날짜를 옮기는
   일이라, 급여에도 강사 누적에도 회원의 수업 이력에도 들어가면 안 된다.
   원장에는 남는다 -- 덧붙이기만 하는 장부라 무엇을 얼마나 왜 옮겼는지가
   지워지지 않는다. */

describe("adjusting sessions and moving the expiry date", () => {
  const common = (passId) => ({
    organizationId: ORG_A, passId, clientId: "client-member", locationId: "location-a",
    occurredAt: hoursAgo(1), createdAt: serverTimestamp(),
  });
  const passAt = (db, passId) => doc(db, "organizations", ORG_A, "passes", passId);
  const ledgerAt = (db, passId, entryId) =>
    doc(db, "organizations", ORG_A, "passes", passId, "ledger", entryId);
  const totalAt = (db, instructorId, clientId) =>
    doc(db, "organizations", ORG_A, "instructorClientTotals", `${instructorId}_${clientId}`);

  const adjust = (userId, overrides = {}) => ({
    ...common(PASS_A), type: "adjust", delta: 3,
    reason: "실제 잔여와 맞춤", createdBy: userId, ...overrides,
  });
  const expiry = (userId, overrides = {}) => ({
    ...common(PASS_A), type: "expiry", delta: 0,
    previousExpiresAt: Timestamp.fromDate(new Date(2027, 0, 31)),
    newExpiresAt: Timestamp.fromDate(new Date(2027, 2, 31)),
    reason: "홀딩 60일", createdBy: userId, ...overrides,
  });

  test("대표가 잔여를 조정한다 — 회원권과 항목이 한 배치다", async () => {
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, PASS_A, "adj-1"), adjust(users.owner));
    batch.update(passAt(db, PASS_A), { remainingCount: increment(3) });
    await assertSucceeds(batch.commit());
  });

  test("사유 없이는 조정하지 못한다", async () => {
    const db = dbFor(users.owner);
    await assertFails(setDoc(ledgerAt(db, PASS_A, "adj-noreason"), dropField(adjust(users.owner), "reason")));
    await assertFails(setDoc(ledgerAt(db, PASS_A, "adj-empty"), adjust(users.owner, { reason: "" })));
    await assertFails(setDoc(ledgerAt(db, PASS_A, "adj-long"), adjust(users.owner, { reason: "가".repeat(201) })));
  });

  test("0 은 조정이 아니다", async () => {
    /* 아무것도 안 바뀐 줄이 사유만 달고 쌓이면 나중에 읽는 사람이 그것을
       세게 된다. */
    const db = dbFor(users.owner);
    await assertFails(setDoc(ledgerAt(db, PASS_A, "adj-zero"), adjust(users.owner, { delta: 0 })));
  });

  test("조정에 단가와 카테고리를 실을 수 없다", async () => {
    /* 필수 목록을 채우자고 지어내면 급여가 그 허구를 카테고리별로 묶어 센다. */
    const db = dbFor(users.owner);
    await assertFails(setDoc(ledgerAt(db, PASS_A, "adj-price"),
      adjust(users.owner, { unitPrice: 60000, category: "pt_1_1_new" })));
    await assertFails(setDoc(ledgerAt(db, PASS_A, "adj-lesson"),
      adjust(users.owner, { lessonId: "lesson-seed" })));
  });

  test("강사·스태프·회원은 잔여를 조정하지 못한다", async () => {
    /* FC매니저는 2026-10-26 에 빠졌다 -- 아래 테스트가 그쪽을 본다. */
    for (const role of ["instructor", "staff", "member"]) {
      await assertFails(setDoc(ledgerAt(dbFor(users[role]), PASS_A, `adj-${role}`),
        adjust(users[role])), role);
    }
  });

  test("FC매니저도 잔여를 줄인다 — 사유는 그대로 필수다", async () => {
    /* 2026-10-26 대표 결정. 만료일과 같은 선이 됐다 -- 둘 다 운영이 매일
       하는 일이고, 둘 다 사유와 이력이 함께 남는다.

       **차감 보정은 열리지 않았다.** 그쪽은 이미 일어난 수업의 급여를
       되돌리는 일이라 대표·총괄 그대로다 (아래 테스트). */
    const db = dbFor(users.manager);
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, PASS_A, "adj-manager-ok"), adjust(users.manager, { delta: -3 }));
    batch.update(passAt(db, PASS_A), { remainingCount: increment(-3) });
    await assertSucceeds(batch.commit());
  });

  test("FC매니저는 잔여를 늘리지 못한다 — 원장도 회원권도", async () => {
    /* 2026-11-04 대표. 늘리는 것은 회원이 사지 않은 수업을 만드는 일이라
       대표·총괄매니저만이다. 두 반쪽이 각각 막는다 -- 한쪽만 막으면 다른
       쪽만 쓰는 옛 코드가 지나간다. */
    const db = dbFor(users.manager);
    await assertFails(setDoc(ledgerAt(db, PASS_A, "adj-manager-up"), adjust(users.manager, { delta: 3 })));
    await assertFails(updateDoc(passAt(db, PASS_A), { remainingCount: increment(3) }));
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, PASS_A, "adj-manager-up-batch"), adjust(users.manager, { delta: 3 }));
    batch.update(passAt(db, PASS_A), { remainingCount: increment(3) });
    await assertFails(batch.commit());
  });

  test("총괄매니저는 잔여를 늘린다", async () => {
    const db = dbFor(users.area_manager);
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, PASS_A, "adj-area-up"), adjust(users.area_manager, { delta: 3 }));
    batch.update(passAt(db, PASS_A), { remainingCount: increment(3) });
    await assertSucceeds(batch.commit());
  });

  test("FC매니저의 조정도 사유 없이는 거부된다", async () => {
    await assertFails(setDoc(ledgerAt(dbFor(users.manager), PASS_A, "adj-manager-noreason"),
      adjust(users.manager, { reason: "" })));
  });

  test("FC매니저는 차감 보정을 하지 못한다", async () => {
    /* 조정과 보정은 다른 일이다. 보정은 이미 일어난 수업의 급여를 되돌린다. */
    await assertFails(setDoc(ledgerAt(dbFor(users.manager), PASS_A, "corr-manager"),
      { ...adjust(users.manager), type: "correction", correctsEntryId: "no-such-entry" }));
  });

  test("조정으로도 잔여는 음수가 되지 못한다", async () => {
    /* 원장에 -999 를 적어도 회원권 쪽이 막는다. 두 반쪽이 한 배치라 하나가
       막히면 둘 다 안 나간다. */
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, PASS_A, "adj-negative"), adjust(users.owner, { delta: -999 }));
    batch.update(passAt(db, PASS_A), { remainingCount: increment(-999) });
    await assertFails(batch.commit());
  });

  test("대표와 FC매니저가 만료일을 옮긴다", async () => {
    for (const role of ["owner", "manager"]) {
      const db = dbFor(users[role]);
      const batch = writeBatch(db);
      batch.set(ledgerAt(db, PASS_A, `exp-${role}`), expiry(users[role]));
      batch.update(passAt(db, PASS_A), { expiresAt: Timestamp.fromDate(new Date(2027, 2, 31)) });
      await assertSucceeds(batch.commit(), role);
    }
  });

  test("강사는 만료일을 옮기지 못한다", async () => {
    await assertFails(setDoc(ledgerAt(dbFor(users.instructor), PASS_A, "exp-instructor"),
      expiry(users.instructor)));
  });

  test("만료일 변경은 어디서 어디로인지 남긴다", async () => {
    const db = dbFor(users.owner);
    await assertFails(setDoc(ledgerAt(db, PASS_A, "exp-nofrom"), dropField(expiry(users.owner), "previousExpiresAt")));
    await assertFails(setDoc(ledgerAt(db, PASS_A, "exp-noto"), dropField(expiry(users.owner), "newExpiresAt")));
    // 같은 날짜로 바꾸는 것은 변경이 아니다.
    const same = Timestamp.fromDate(new Date(2027, 0, 31));
    await assertFails(setDoc(ledgerAt(db, PASS_A, "exp-same"),
      expiry(users.owner, { previousExpiresAt: same, newExpiresAt: same })));
  });

  test("만료일 변경은 회차를 움직이지 않는다", async () => {
    const db = dbFor(users.owner);
    await assertFails(setDoc(ledgerAt(db, PASS_A, "exp-delta"), expiry(users.owner, { delta: -1 })));
  });

  /* ── C. 덧붙이기만 한다 ─────────────────────────────────────────── */

  test("조정과 만료일 항목도 고치거나 지울 수 없다", async () => {
    const db = dbFor(users.owner);
    await assertSucceeds(setDoc(ledgerAt(db, PASS_A, "adj-frozen"), adjust(users.owner)));
    await assertSucceeds(setDoc(ledgerAt(db, PASS_A, "exp-frozen"), expiry(users.owner)));

    for (const entryId of ["adj-frozen", "exp-frozen"]) {
      await assertFails(updateDoc(ledgerAt(dbFor(users.owner), PASS_A, entryId), { reason: "다시 씀" }), entryId);
      await assertFails(setDoc(ledgerAt(dbFor(users.owner), PASS_A, entryId), { reason: "덮어씀" }, { merge: true }), entryId);
      await assertFails(deleteDoc(ledgerAt(dbFor(users.owner), PASS_A, entryId)), entryId);
    }
  });

  /* ── B. 강사 누적은 움직이지 않는다 ──────────────────────────────── */

  test("조정은 강사 누적을 건드리지 않는다", async () => {
    /* 급여 판정 3 이 이 숫자로 신규 단가인지 기준 단가인지 가른다. 조정은
       수업이 아니므로 여기 들어가면 20회째 단가가 앞당겨지거나 밀린다.
       규칙은 같은 배치에 이 문서가 오는 것을 막지는 못한다 -- 막는 것은
       저장소이고, 여기서는 **조정 항목만으로는 아무 일도 안 일어난다**는
       것을 고정한다. */
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, PASS_A, "adj-no-total"), adjust(users.owner));
    batch.update(passAt(db, PASS_A), { remainingCount: increment(3) });
    await assertSucceeds(batch.commit());

    const total = await assertSucceeds(getDoc(totalAt(dbFor(users.owner), users.instructor, "client-member")));
    assert.equal(total.exists(), false, "조정만으로는 누적 문서가 생기지 않는다");
  });
});

describe("ledger and pass bodies are validated at write time", () => {
  const ledgerRef = (userId, entryId) =>
    doc(dbFor(userId), "organizations", ORG_A, "passes", PASS_A, "ledger", entryId);
  const passRef = (userId, passId) => doc(dbFor(userId), "organizations", ORG_A, "passes", passId);

  function withoutField(body, field) {
    const copy = { ...body };
    delete copy[field];
    return copy;
  }

  test("a well formed deduction is accepted", async () => {
    await assertSucceeds(setDoc(ledgerRef(users.instructor, "ok-deduct"), ledgerFixture(ORG_A, PASS_A)));
  });

  test("an issue entry needs no lessonId but a deduction does", async () => {
    await assertSucceeds(setDoc(
      ledgerRef(users.owner, "ok-issue"),
      withoutField(ledgerFixture(ORG_A, PASS_A, {
        type: "issue",
        delta: 20,
        instructorId: users.manager,
        createdBy: users.owner,
      }), "lessonId"),
    ));
    await assertFails(setDoc(
      ledgerRef(users.instructor, "deduct-without-lesson"),
      withoutField(ledgerFixture(ORG_A, PASS_A), "lessonId"),
    ));
  });

  test("only the owner and the FC manager append an issue entry", async () => {
    /* 발급 항목은 회원권 문서와 한 배치로 쓰인다. 회원권 쪽만 좁히면 강사가
       이미 있는 회원권에 "20회 발급" 한 줄을 덧붙일 수 있고, 회원 이력 화면이
       그것을 그대로 읽는다. 두 반쪽은 같은 문(canIssuePass)을 통과해야 한다. */
    await assertSucceeds(setDoc(
      ledgerRef(users.manager, "issue-by-manager"),
      withoutField(ledgerFixture(ORG_A, PASS_A, {
        type: "issue", delta: 20, instructorId: users.instructor, createdBy: users.manager,
      }), "lessonId"),
    ));
    for (const userId of [users.instructor, users.staff]) {
      await assertFails(setDoc(
        ledgerRef(userId, `issue-by-${userId}`),
        withoutField(ledgerFixture(ORG_A, PASS_A, {
          type: "issue", delta: 20, instructorId: userId, createdBy: userId,
        }), "lessonId"),
      ), userId);
    }
    // 차감은 가르치는 사람들에게 그대로 열려 있다.
    await assertSucceeds(setDoc(
      ledgerRef(users.instructor, "deduct-by-instructor"),
      ledgerFixture(ORG_A, PASS_A, { instructorId: users.instructor, createdBy: users.instructor }),
    ));
  });

  test("delta must be a non-zero int", async () => {
    await assertFails(setDoc(ledgerRef(users.instructor, "delta-string"), ledgerFixture(ORG_A, PASS_A, { delta: "-1" })));
    await assertFails(setDoc(ledgerRef(users.instructor, "delta-zero"), ledgerFixture(ORG_A, PASS_A, { delta: 0 })));
  });

  test("an issue entry of zero sessions is accepted (2026-10-27 결정 4)", async () => {
    /* 이관 업로드가 **남은 횟수를 그대로** 발급으로 적는다. 다 쓴 회원권은 그
       값이 0 이고, 전에는 여기서 거부되어 회원권 문서까지 같은 배치로 함께
       거부됐다 -- 장유점 43줄이 permission-denied 로 멈춘 것이 이것이다.

       0 은 아무 회차도 더하지 않으므로 "이미 있는 회원권에 20회 발급 한 줄
       덧붙이기" 와 무관하다. 음수는 그대로 막힌다. */
    await assertSucceeds(setDoc(
      ledgerRef(users.owner, "issue-zero"),
      withoutField(ledgerFixture(ORG_A, PASS_A, {
        type: "issue", delta: 0, instructorId: users.instructor, createdBy: users.owner,
      }), "lessonId"),
    ));
  });

  test("delta has to agree in sign with the entry type", async () => {
    await assertFails(setDoc(ledgerRef(users.instructor, "deduct-positive"), ledgerFixture(ORG_A, PASS_A, { delta: 1 })));
    await assertFails(setDoc(ledgerRef(users.owner, "issue-negative"), withoutField(ledgerFixture(ORG_A, PASS_A, {
      type: "issue",
      delta: -20,
      instructorId: users.manager,
      createdBy: users.owner,
    }), "lessonId")));
  });

  test("type outside the allowed list is rejected", async () => {
    await assertFails(setDoc(ledgerRef(users.instructor, "type-refund"), ledgerFixture(ORG_A, PASS_A, { type: "refund" })));
    await assertFails(setDoc(ledgerRef(users.instructor, "type-int"), ledgerFixture(ORG_A, PASS_A, { type: 1 })));
  });

  test("unitPrice must be a non-negative int", async () => {
    await assertFails(setDoc(ledgerRef(users.instructor, "price-string"), ledgerFixture(ORG_A, PASS_A, { unitPrice: "60000" })));
    await assertFails(setDoc(ledgerRef(users.instructor, "price-negative"), ledgerFixture(ORG_A, PASS_A, { unitPrice: -1 })));
  });

  test("an unlisted field anywhere in the body is rejected", async () => {
    await assertFails(setDoc(
      ledgerRef(users.instructor, "extra-field"),
      ledgerFixture(ORG_A, PASS_A, { memo: "손으로 적은 메모" }),
    ));
  });

  test("every required field is required", async () => {
    for (const field of ["locationId", "category", "unitPrice", "instructorId", "createdAt", "createdBy"]) {
      await assertFails(setDoc(
        ledgerRef(users.instructor, `missing-${field}`),
        withoutField(ledgerFixture(ORG_A, PASS_A), field),
      ));
    }
  });

  test("occurredAt is required on both entry types", async () => {
    await assertFails(setDoc(
      ledgerRef(users.instructor, "deduct-no-occurred"),
      withoutField(ledgerFixture(ORG_A, PASS_A), "occurredAt"),
    ));
    await assertFails(setDoc(
      ledgerRef(users.owner, "issue-no-occurred"),
      withoutField(withoutField(ledgerFixture(ORG_A, PASS_A, {
        type: "issue",
        delta: 20,
        instructorId: users.manager,
        createdBy: users.owner,
      }), "lessonId"), "occurredAt"),
    ));
  });

  test("occurredAt has to be a timestamp inside the backdating window", async () => {
    await assertFails(setDoc(
      ledgerRef(users.instructor, "occurred-string"),
      ledgerFixture(ORG_A, PASS_A, { occurredAt: "2026-09-13T00:00:00Z" }),
    ));
    await assertFails(setDoc(
      ledgerRef(users.instructor, "occurred-future"),
      ledgerFixture(ORG_A, PASS_A, { occurredAt: hoursAgo(-24) }),
    ));
    await assertFails(setDoc(
      ledgerRef(users.instructor, "occurred-fifteen-days"),
      ledgerFixture(ORG_A, PASS_A, { occurredAt: hoursAgo(15 * 24) }),
    ));
  });

  test("a lesson 13 days ago can still be confirmed (window is 14 days since 2026-11-19)", async () => {
    await assertSucceeds(setDoc(
      ledgerRef(users.instructor, "occurred-thirteen-days"),
      ledgerFixture(ORG_A, PASS_A, { occurredAt: hoursAgo(13 * 24) }),
    ));
  });

  test("an entry recorded later than the lesson is accepted", async () => {
    const occurredAt = hoursAgo(2 * 24);
    await assertSucceeds(setDoc(
      ledgerRef(users.instructor, "occurred-two-days"),
      ledgerFixture(ORG_A, PASS_A, { occurredAt }),
    ));
    let written;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const snapshot = await getDoc(
        doc(context.firestore(), "organizations", ORG_A, "passes", PASS_A, "ledger", "occurred-two-days"),
      );
      written = snapshot.data();
    });
    assert.equal(written.occurredAt.toMillis(), occurredAt.toMillis());
    assert.ok(written.createdAt.toMillis() > written.occurredAt.toMillis());
  });

  test("createdAt has to be the server clock, not a client timestamp", async () => {
    const lastMonth = Timestamp.fromDate(new Date("2026-08-01T00:00:00Z"));
    await assertFails(setDoc(
      ledgerRef(users.instructor, "backdated"),
      ledgerFixture(ORG_A, PASS_A, { createdAt: lastMonth }),
    ));
    await assertFails(setDoc(
      ledgerRef(users.instructor, "client-now"),
      ledgerFixture(ORG_A, PASS_A, { createdAt: Timestamp.now() }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-backdated"),
      passFixture(ORG_A, "pass-backdated", { createdAt: lastMonth }),
    ));
  });

  test("category outside the pay table is rejected", async () => {
    for (const typo of ["pt_1_1_New", "1:1 신규", "pt_11_new", "pt_1_1_repurchase", ""]) {
      await assertFails(setDoc(
        ledgerRef(users.instructor, `category-${typo || "empty"}`),
        ledgerFixture(ORG_A, PASS_A, { category: typo }),
      ));
    }
  });

  test("every pay table category is accepted", async () => {
    /* **앱이 쓰는 목록과 같아야 한다.** 규칙은 import 을 할 수 없어 리터럴로
       적는 수밖에 없고, 그래서 한쪽만 늘어난다 -- 2026-10-09 에 2:1 이벤트가,
       10-05 에 디오사 둘이 그렇게 늘었다. 셋 다 규칙이 받지 않았고, 그 회원권의
       **모든 차감이 거부됐다.** 코드가 아니라 permission-denied 한 줄로만
       돌아오므로 아무도 원인을 짚지 못한다. */
    assert.deepEqual(
      [...PAY_CATEGORIES].sort(),
      Object.values(PAY_CATEGORY).sort(),
      "firestore.foundation.rules 의 payCategories() 와 PAY_CATEGORY 가 어긋났습니다",
    );
    assert.equal(PAY_CATEGORIES.length, 11);
    for (const category of PAY_CATEGORIES) {
      await assertSucceeds(setDoc(
        ledgerRef(users.instructor, `category-ok-${category}`),
        ledgerFixture(ORG_A, PASS_A, { category }),
      ));
    }
  });

  test("createdBy has to be the authenticated uid", async () => {
    await assertFails(setDoc(
      ledgerRef(users.instructor, "createdBy-forged"),
      ledgerFixture(ORG_A, PASS_A, { createdBy: users.owner }),
    ));
  });

  test("a pass records what was actually issued, not just the product", async () => {
    await assertSucceeds(setDoc(
      passRef(users.owner, "pass-adjusted"),
      passFixture(ORG_A, "pass-adjusted", {
        totalSessions: 18,
        serviceSessions: 2,
        contractPrice: 990000,
        purchaseRound: 3,
      }),
    ));
    for (const field of ["productId", "totalSessions", "serviceSessions", "contractPrice", "paymentMethod", "purchaseRound", "instructorId", "baseUnitPrice", "remainingCount", "expiresAt", "handedOver"]) {
      await assertFails(setDoc(
        passRef(users.owner, `pass-missing-${field}`),
        withoutField(passFixture(ORG_A, `pass-missing-${field}`), field),
      ));
    }
  });

  test("the net price may be absent but never larger than the contract", async () => {
    /* 부원장의 5:5 가 이 값을 반으로 접는다. 세금이 붙어 계약보다 커질 수는
       없고, 뒤집힌 값이 들어오면 그 강사의 회당 단가가 계약보다 높아진다. */
    await assertSucceeds(setDoc(
      passRef(users.owner, "pass-net-ok"),
      passFixture(ORG_A, "pass-net-ok", { contractPrice: 1100000, netContractPrice: 1000000 }),
    ));
    // 이 필드가 생기기 전의 회원권. 없으면 차감이 결제 수단으로 다시 계산한다.
    await assertSucceeds(setDoc(
      passRef(users.owner, "pass-net-absent"),
      withoutField(passFixture(ORG_A, "pass-net-absent"), "netContractPrice"),
    ));
    await assertSucceeds(setDoc(
      passRef(users.owner, "pass-net-equal"),
      passFixture(ORG_A, "pass-net-equal", { contractPrice: 1000000, netContractPrice: 1000000 }),
    ));
    for (const bad of [1200001, -1, "1090909", 1090909.5]) {
      await assertFails(setDoc(
        passRef(users.owner, `pass-net-bad-${String(bad)}`),
        passFixture(ORG_A, `pass-net-bad-${String(bad)}`, { netContractPrice: bad }),
      ), String(bad));
    }
  });

  test("serviceSessions may be zero but never negative or fractional", async () => {
    await assertSucceeds(setDoc(
      passRef(users.owner, "pass-service-zero"),
      passFixture(ORG_A, "pass-service-zero", { serviceSessions: 0 }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-service-negative"),
      passFixture(ORG_A, "pass-service-negative", { serviceSessions: -1 }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-service-string"),
      passFixture(ORG_A, "pass-service-string", { serviceSessions: "2" }),
    ));
  });

  test("contractPrice may be zero but never negative or a string", async () => {
    await assertSucceeds(setDoc(
      passRef(users.owner, "pass-price-zero"),
      passFixture(ORG_A, "pass-price-zero", { contractPrice: 0 }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-price-negative"),
      passFixture(ORG_A, "pass-price-negative", { contractPrice: -1 }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-price-string"),
      passFixture(ORG_A, "pass-price-string", { contractPrice: "990000" }),
    ));
  });

  test("purchaseRound starts at one", async () => {
    await assertSucceeds(setDoc(
      passRef(users.owner, "pass-round-four"),
      passFixture(ORG_A, "pass-round-four", { purchaseRound: 4 }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-round-zero"),
      passFixture(ORG_A, "pass-round-zero", { purchaseRound: 0 }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-round-string"),
      passFixture(ORG_A, "pass-round-string", { purchaseRound: "1" }),
    ));
  });

  test("every payment method is accepted and nothing else is", async () => {
    assert.equal(PAYMENT_METHODS.length, 7);
    for (const paymentMethod of PAYMENT_METHODS) {
      await assertSucceeds(setDoc(
        passRef(users.owner, `pass-pay-${paymentMethod}`),
        passFixture(ORG_A, `pass-pay-${paymentMethod}`, {
          paymentMethod,
          ...(paymentMethod === "mixed" ? { paymentBreakdown: MIXED_BREAKDOWN } : {}),
        }),
      ));
    }
    for (const bogus of ["Card", "credit", "", "kakao"]) {
      await assertFails(setDoc(
        passRef(users.owner, `pass-pay-bad-${bogus || "empty"}`),
        passFixture(ORG_A, `pass-pay-bad-${bogus || "empty"}`, { paymentMethod: bogus }),
      ));
    }
  });

  test("a mixed payment without its amounts is refused", async () => {
    /* 공급가액이 카드 칸 하나로만 정해진다. 금액 없이 "복합결제" 만 들어오면
       그 회원권의 부원장 단가를 영영 셀 수 없고, 그때는 이미 팔린 뒤다. */
    await assertFails(setDoc(
      passRef(users.owner, "pass-mixed-bare"),
      passFixture(ORG_A, "pass-mixed-bare", { paymentMethod: "mixed" }),
    ));
  });

  test("the split must be four whole, non-negative amounts", async () => {
    const bad = [
      ["missing-cash", { card: 1, transfer: 0, other: 0 }],
      ["extra-key", { ...MIXED_BREAKDOWN, crypto: 1 }],
      ["negative", { ...MIXED_BREAKDOWN, card: -1 }],
      ["string", { ...MIXED_BREAKDOWN, card: "500000" }],
      ["not-a-map", 500000],
    ];
    for (const [name, paymentBreakdown] of bad) {
      await assertFails(setDoc(
        passRef(users.owner, `pass-split-${name}`),
        passFixture(ORG_A, `pass-split-${name}`, { paymentMethod: "mixed", paymentBreakdown }),
      ), name);
    }
  });

  test("the balance and the payment note are checked but never required", async () => {
    await assertSucceeds(setDoc(
      passRef(users.owner, "pass-note"),
      passFixture(ORG_A, "pass-note", {
        paymentMethod: "other", paymentNote: "평생교육바우처", balance: 0,
      }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-balance-negative"),
      passFixture(ORG_A, "pass-balance-negative", { balance: -1 }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-note-long"),
      passFixture(ORG_A, "pass-note-long", { paymentNote: "가".repeat(101) }),
    ));
  });

  test("a pass needs its product fields and a positive session count", async () => {
    await assertSucceeds(setDoc(passRef(users.owner, "pass-valid"), passFixture(ORG_A, "pass-valid")));
    await assertFails(setDoc(
      passRef(users.owner, "pass-no-product"),
      withoutField(passFixture(ORG_A, "pass-no-product"), "productId"),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-no-client"),
      withoutField(passFixture(ORG_A, "pass-no-client"), "clientId"),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-zero-sessions"),
      passFixture(ORG_A, "pass-zero-sessions", { totalSessions: 0 }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-string-sessions"),
      passFixture(ORG_A, "pass-string-sessions", { totalSessions: "20" }),
    ));
    await assertFails(setDoc(
      passRef(users.owner, "pass-int-status"),
      passFixture(ORG_A, "pass-int-status", { status: 1 }),
    ));
  });
});

/* 강사를 센터에 붙이는 문. 여기까지는 소속 문서가 콘솔이나 이관 도구로만 생겼다.

   대표가 앱에서 붙일 수 있게 열되, 그 문으로 대표를 세우거나 자기 자신을 붙일 수
   없어야 한다 -- 둘 다 되돌릴 문이 없다. */
describe("the owner attaches instructors to the centre", () => {
  const membershipRef = (userId, documentId) => doc(dbFor(userId), "memberships", documentId);
  const NEW_USER = "uid-newcomer";
  const newMembership = (overrides = {}) => ({
    organizationId: ORG_A,
    userId: NEW_USER,
    role: "instructor",
    status: "active",
    displayName: "박서연",
    title: "team_lead",
    locationId: "location-a",
    createdAt: serverTimestamp(),
    createdBy: users.owner,
    ...overrides,
  });

  test("only the owner may attach someone", async () => {
    await assertSucceeds(setDoc(membershipRef(users.owner, `${ORG_A}_${NEW_USER}`), newMembership()));
    for (const userId of [users.manager, users.instructor, users.staff, users.outsider]) {
      await assertFails(setDoc(
        membershipRef(userId, `${ORG_A}_uid-by-${userId}`),
        newMembership({ userId: `uid-by-${userId}`, createdBy: userId }),
      ), userId);
    }
  });

  test("the document id has to be the organization-user pair", async () => {
    /* 규칙의 membershipId() 와 형식이 다르면 isActiveMember 가 영영 찾지 못하는
       소속이 만들어진다 -- 붙였는데 아무것도 안 보이는 상태다. */
    for (const documentId of [NEW_USER, `${ORG_B}_${NEW_USER}`, `${ORG_A}-${NEW_USER}`, `${ORG_A}_other`]) {
      await assertFails(setDoc(membershipRef(users.owner, documentId), newMembership()), documentId);
    }
  });

  test("nobody attaches themselves, and no owner is minted here", async () => {
    /* 자기 소속을 자기가 만들 수 있으면 아무나 아무 센터의 대표가 된다. 그리고
       이 문으로 owner 를 만들 수 있으면 대표 한 사람이 아무 계정이나 자기와 같은
       자리에 올릴 수 있고, 그것을 되돌리는 문은 없다. */
    await assertFails(setDoc(
      membershipRef(users.owner, `${ORG_A}_${users.owner}`),
      newMembership({ userId: users.owner }),
    ), "자기 자신");
    await assertFails(setDoc(
      membershipRef(users.owner, `${ORG_A}_${NEW_USER}`),
      newMembership({ role: "owner" }),
    ), "대표를 앱에서 세우지 않는다");
  });

  test("a cleanup snapshot can be written once and read only by the owner", async () => {
    /* 강사 기기에서 남의 회원을 지우기 전의 사본이다. users/{uid} 밑에 두면
       강사가 남의 회원 기록을 계속 가지게 되고, 이 작업이 없애려는 것이
       그것이다 -- 그래서 조직 쪽이고 읽는 사람은 대표뿐이다. */
    const at = (userId, id) => doc(dbFor(userId), "organizations", ORG_A, "scopeSnapshots", id);
    const body = (extra = {}) => ({
      organizationId: ORG_A, userId: users.instructor,
      members: [{ id: "m-1", name: "지워질 회원" }],
      createdAt: serverTimestamp(),
      expireAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
      ...extra,
    });

    await assertSucceeds(setDoc(at(users.instructor, "snap-1"), body()));

    /* 사본은 덮어써지지 않는다. 덮어써지면 그것은 사본이 아니다. */
    await assertFails(setDoc(at(users.instructor, "snap-1"), body()), "덮어쓰기");
    await assertFails(deleteDoc(at(users.instructor, "snap-1")), "삭제");

    // 남의 이름으로 남기지 못한다. 누가 무엇을 지웠는지가 이 문서의 요점이다.
    await assertFails(setDoc(at(users.instructor, "snap-2"), body({ userId: users.manager })), "남의 이름");

    // 빈 사본은 만들지 않는다. 지울 것이 없으면 남길 것도 없다.
    await assertFails(setDoc(at(users.instructor, "snap-3"), body({ members: [] })), "빈 사본");

    // 읽는 사람은 대표뿐이다.
    await assertSucceeds(getDoc(at(users.owner, "snap-1")));
    for (const role of ["manager", "instructor", "staff"]) {
      await assertFails(getDoc(at(role, "snap-1")), role);
    }
  });

  test("an instructor reports their own app version and nothing else", async () => {
    /* 강사 전원이 새 앱을 쓰는지 대표가 볼 수 있어야 회원 범위 규칙을 켤 수
       있다. 낡은 앱은 그 규칙 아래서 통째로 멈추므로, 모르는 채 켜면 강사는
       고칠 자리에 있지 않은 고장을 만난다. */
    const mine = () => membershipRef(users.instructor, `${ORG_A}_${users.instructor}`);
    await assertSucceeds(setDoc(mine(), {
      appVersion: "1.1.29", appBuild: "62", lastSeenAt: serverTimestamp(),
    }, { merge: true }));

    /* 기기 시계를 그대로 믿으면 "방금 열었다" 를 언제든 적을 수 있고, 그러면
       이 값으로 판단하는 일이 의미를 잃는다. */
    await assertFails(setDoc(mine(), {
      appVersion: "1.1.29", appBuild: "62", lastSeenAt: new Date(2030, 0, 1),
    }, { merge: true }), "기기 시계");

    // 이 문으로 역할이나 급여가 따라 들어오면 안 된다.
    await assertFails(setDoc(mine(), {
      appVersion: "1.1.29", appBuild: "62", lastSeenAt: serverTimestamp(), role: "owner",
    }, { merge: true }), "역할");
    await assertFails(setDoc(mine(), {
      appVersion: "1.1.29", appBuild: "62", lastSeenAt: serverTimestamp(), fullRoomRate: 99999,
    }, { merge: true }), "풀방금액");

    // 남의 문서에는 못 쓴다.
    await assertFails(setDoc(
      membershipRef(users.instructor, `${ORG_A}_${users.manager}`),
      { appVersion: "1.1.29", appBuild: "62", lastSeenAt: serverTimestamp() },
      { merge: true },
    ), "남의 소속");
  });

  test("an attached membership starts active, named, and with a listed title", async () => {
    for (const overrides of [
      { status: "invited" },
      { status: "revoked" },
      { displayName: "" },
      { displayName: 7 },
      { title: "deputy_director" },
      { title: "owner" },
      { locationId: "" },
      { role: "member" },
    ]) {
      await assertFails(setDoc(
        membershipRef(users.owner, `${ORG_A}_${NEW_USER}`),
        newMembership(overrides),
      ), JSON.stringify(overrides));
    }
  });

  test("the two pay fields never come in through the attach door", async () => {
    /* 풀방금액과 부원장은 각자의 문으로만 들어온다. 그 문들은 rateHistory 와
       감사 항목을 같은 배치에 요구한다 -- 여기서 함께 받으면 이력 없이 단가가
       정해지는 길이 하나 생긴다. */
    await assertFails(setDoc(
      membershipRef(users.owner, `${ORG_A}_${NEW_USER}`),
      newMembership({ fullRoomRate: 45000 }),
    ));
    await assertFails(setDoc(
      membershipRef(users.owner, `${ORG_A}_${NEW_USER}`),
      newMembership({ isDeputyDirector: true }),
    ));
  });

  test("a client-made timestamp or a forged author is refused", async () => {
    await assertFails(setDoc(
      membershipRef(users.owner, `${ORG_A}_${NEW_USER}`),
      newMembership({ createdAt: hoursAgo(24) }),
    ));
    await assertFails(setDoc(
      membershipRef(users.owner, `${ORG_A}_${NEW_USER}`),
      newMembership({ createdBy: users.manager }),
    ));
  });

  test("the owner edits name, title and location together and nothing else", async () => {
    const ref = membershipRef(users.owner, `${ORG_A}_${users.instructor}`);
    await assertSucceeds(updateDoc(ref, {
      displayName: "정예진", title: "branch_manager", locationId: "location-b",
      displayNameBy: "owner",
    }));
    await assertSucceeds(updateDoc(ref, { displayName: "정예진2", displayNameBy: "owner" }));
    /* 표시가 붙은 뒤에는 이름만 보내도 된다 -- 결과 문서에 표시가 남아 있다. */
    await assertSucceeds(updateDoc(ref, { displayName: "정예진3" }));
    /* 아직 표시가 없는 문서에 이름만 보내는 것은 받지 않는다. 받아 두면 그
       이름을 로그인 동기화가 그대로 덮어 쓰고, 대표는 자기가 고친 것이 왜
       되돌아갔는지 알 수 없다. */
    await assertFails(updateDoc(
      membershipRef(users.owner, `${ORG_A}_${users.staff}`), { displayName: "표시 없음" },
    ));
    await assertFails(updateDoc(ref, { title: "deputy_director" }));
    await assertFails(updateDoc(ref, { locationId: "" }));
    await assertFails(updateDoc(ref, { displayName: "" }));
    // role 과 organizationId 는 어느 문으로도 움직이지 않는다.
    await assertFails(updateDoc(ref, { displayName: "정예진", role: "manager" }));
    await assertFails(updateDoc(ref, { displayName: "정예진", organizationId: ORG_B }));
    // 대표 말고는 남의 이름을 못 쓴다. 본인 문은 displayName 하나뿐이다.
    await assertFails(updateDoc(
      membershipRef(users.manager, `${ORG_A}_${users.instructor}`),
      { displayName: "남이 고침" },
    ));
    await assertFails(updateDoc(
      membershipRef(users.instructor, `${ORG_A}_${users.instructor}`),
      { displayName: "내 이름", title: "team_lead" },
    ), "본인 문은 이름 하나만 연다");
  });

  test("retiring moves the status and only between the two values", async () => {
    const ref = membershipRef(users.owner, `${ORG_A}_${users.staff}`);
    await assertSucceeds(updateDoc(ref, { status: "revoked" }));
    await assertSucceeds(updateDoc(ref, { status: "active" }));
    for (const status of ["invited", "suspended", "deleted", 1]) {
      await assertFails(updateDoc(ref, { status }), String(status));
    }
    await assertFails(updateDoc(ref, { status: "revoked", role: "member" }));
  });

  test("an owner cannot retire themselves, and nobody else can retire anyone", async () => {
    /* 대표가 자기 소속을 회수하면 그 센터에 owner 가 없어지고, 되돌릴 문이 아무
       데도 없다. */
    await assertFails(updateDoc(
      membershipRef(users.owner, `${ORG_A}_${users.owner}`),
      { status: "revoked" },
    ));
    for (const userId of [users.manager, users.instructor, users.staff]) {
      await assertFails(updateDoc(
        membershipRef(userId, `${ORG_A}_${users.staff}`),
        { status: "revoked" },
      ), userId);
    }
  });

  test("an owner of another centre reaches none of these doors", async () => {
    await assertFails(setDoc(
      membershipRef(users.outsider, `${ORG_A}_uid-crossing`),
      newMembership({ userId: "uid-crossing", createdBy: users.outsider }),
    ));
    await assertFails(updateDoc(
      membershipRef(users.outsider, `${ORG_A}_${users.instructor}`),
      { status: "revoked" },
    ));
  });

  test("a membership is never deleted, only retired", async () => {
    /* 지우면 급여 화면이 그 이름을 붙일 곳을 잃는다. 원장은 그 사람의 수업을
       그대로 들고 있는데. */
    await assertFails(deleteDoc(membershipRef(users.owner, `${ORG_A}_${users.instructor}`)));
  });
});

describe("protected and append-only data", () => {
  test("signed-in clients can read but never write the server-owned AI recording status", async () => {
    await assertSucceeds(getDoc(doc(dbFor(users.instructor), "runtimeConfig", "aiRecording")));
    await assertFails(getDoc(doc(dbFor(null), "runtimeConfig", "aiRecording")));
    await assertFails(updateDoc(doc(dbFor(users.owner), "runtimeConfig", "aiRecording"), { status: "off" }));
  });

  test("the app reads the two operational settings and can never write them", async () => {
    /* 둘 다 숫자 하나가 센터 전체의 확정을 막을 수 있다. 읽기만 연다 --
       쓰는 자리는 콘솔과 대표 전용 통로뿐이고, 실수로 눌러지는 자리를
       만들지 않는다 (aiRecording 과 같은 판단).

       settlement 는 지금까지 match 가 아예 없어 읽기가 막혀 있었고, 그래서
       settlement-gate 가 언제나 열린 채로 돌았다 -- 최소 빌드를 올려도 아무도
       막히지 않았다. 이 테스트가 그 장치가 실제로 켜졌다는 증거다. */
    for (const document of ["settlement", "appUpdate"]) {
      await assertSucceeds(getDoc(doc(dbFor(users.instructor), "runtimeConfig", document)));
      await assertFails(getDoc(doc(dbFor(null), "runtimeConfig", document)));
      // 대표도 앱에서는 못 쓴다.
      await assertFails(updateDoc(doc(dbFor(users.owner), "runtimeConfig", document), { touched: true }));
      await assertFails(setDoc(doc(dbFor(users.owner), "runtimeConfig", document), { touched: true }));
    }
  });

  test("ordinary users cannot change roles", async () => {
    await assertFails(updateDoc(doc(dbFor(users.owner), "memberships", `${ORG_A}_${users.owner}`), {
      role: "member",
    }));
  });

  test("users cannot add protected profile fields", async () => {
    await assertFails(updateDoc(doc(dbFor(users.member), "users", users.member), { role: "owner" }));
  });

  test("events and audit logs reject client creates, updates, and deletes", async () => {
    await assertFails(setDoc(doc(dbFor(users.owner), "events", "event-2"), {
      organizationId: ORG_A,
      type: "client-write",
    }));
    await assertFails(updateDoc(doc(dbFor(users.owner), "events", "event-1"), { type: "changed" }));
    await assertFails(deleteDoc(doc(dbFor(users.owner), "events", "event-1")));
    await assertFails(setDoc(doc(dbFor(users.owner), "auditLogs", "audit-2"), {
      organizationId: ORG_A,
      action: "client-write",
    }));
    await assertFails(updateDoc(doc(dbFor(users.owner), "auditLogs", "audit-1"), { action: "changed" }));
    await assertFails(deleteDoc(doc(dbFor(users.owner), "auditLogs", "audit-1")));
  });

  /* ── 누적 보정 기록 ─────────────────────────────────────────────────────
     급여 판정 3 이 보는 숫자를 손으로 고치는 일이다. 그 숫자 하나가 그 회원의
     남은 수업 단가를 전부 정하므로(20 을 넘기면 카테고리 단가), **기록 없이
     고칠 수 있으면 그 숫자는 아무 때나 움직일 수 있는 값이 된다.**

     누적 문서 자체는 규칙이 이미 ownerLevel 에게 열어 두고 있다. 여기서 닫는
     것은 그 옆에 남아야 하는 기록 쪽이다. */

  const adjustmentLog = (overrides = {}) => ({
    organizationId: ORG_A,
    actorId: users.owner,
    actorRole: "owner",
    action: "instructor_total_adjusted",
    targetId: users.instructor,
    clientId: "client-member",
    previousAmount: 25,
    amount: 22,
    reason: "service_sessions_removed",
    createdAt: serverTimestamp(),
    ...overrides,
  });
  const adjustmentRef = (userId, logId) => doc(dbFor(userId), "auditLogs", logId);

  test("the owner and the area manager record a totals adjustment", async () => {
    /* 2026-10-13 대표 결정: 보정은 ownerLevel 이다. 총괄매니저는 대표와 같은
       자리이고, 이 일은 자기 자리를 넓히는 종류가 아니다. */
    await assertSucceeds(setDoc(adjustmentRef(users.owner, "adjust-owner"), adjustmentLog()));
    await assertSucceeds(setDoc(
      adjustmentRef(users.area_manager, "adjust-area"),
      adjustmentLog({ actorId: users.area_manager, actorRole: "area_manager" }),
    ));
  });

  test("nobody below owner level records one", async () => {
    /* 강사가 자기 누적을 고친 기록을 스스로 적을 수 있으면 그 기록은 아무것도
       증명하지 못한다. */
    for (const role of ["manager", "instructor", "staff"]) {
      await assertFails(setDoc(
        adjustmentRef(users[role], `adjust-${role}`),
        adjustmentLog({ actorId: users[role], actorRole: role }),
      ), role);
    }
  });

  test("an adjustment without its before, after or reason is refused", async () => {
    /* 셋 중 하나라도 없으면 반년 뒤 그 줄은 "왜 이렇게 됐나" 에 답하지 못하고,
       그 질문이 곧 급여 분쟁이다. */
    for (const missing of ["previousAmount", "amount", "reason", "targetId", "clientId"]) {
      const body = adjustmentLog();
      delete body[missing];
      await assertFails(setDoc(adjustmentRef(users.owner, `adjust-no-${missing}`), body), missing);
    }
  });

  test("a reason outside the list is refused", async () => {
    /* 자유 문장을 받지 않는다 -- 이 컬렉션에 문장 칸을 하나 열면 언젠가 거기에
       회원 이름이 들어간다. */
    for (const bad of ["그냥요", "manual", "", "회원이 항의함"]) {
      await assertFails(setDoc(
        adjustmentRef(users.owner, `adjust-bad-reason-${bad || "empty"}`),
        adjustmentLog({ reason: bad }),
      ), bad);
    }
    for (const good of ["service_sessions_removed", "migration_overwrite", "manual_correction"]) {
      await assertSucceeds(setDoc(
        adjustmentRef(users.owner, `adjust-${good}`),
        adjustmentLog({ reason: good }),
      ), good);
    }
  });

  test("an adjustment that changes nothing is refused", async () => {
    // 같은 값을 적은 줄이 쌓이면 목록이 길어지고, 그 목록의 값어치는 변화 하나다.
    await assertFails(setDoc(
      adjustmentRef(users.owner, "adjust-noop"),
      adjustmentLog({ previousAmount: 22, amount: 22 }),
    ));
  });

  test("the other audit actions are not asked for a reason", async () => {
    /* 동작마다 말이 되는 칸이 다르다. 전부에게 사유를 요구하면 말이 안 되는
       칸을 채우게 되고, 화면이 그것을 진짜 값으로 읽는다. */
    const rateChange = (overrides = {}) => ({
      organizationId: ORG_A,
      actorId: users.owner,
      actorRole: "owner",
      action: "full_room_rate_set",
      targetId: users.instructor,
      amount: 45000,
      previousAmount: 40000,
      createdAt: serverTimestamp(),
      ...overrides,
    });
    await assertSucceeds(setDoc(doc(dbFor(users.owner), "auditLogs", "adjust-other"), rateChange()));

    /* 하지만 **사유 칸을 자유 문장으로 쓰는 길은 어느 동작에도 없다.** 이
       컬렉션의 값어치가 "자유 문장 칸이 하나도 없다" 는 것이라, 보정이 아닌
       동작에 끼워 넣는 길이 열려 있으면 그 말이 거짓이 된다. */
    await assertFails(setDoc(
      doc(dbFor(users.owner), "auditLogs", "adjust-other-free-text"),
      rateChange({ reason: "회원이 항의해서 올려 줌" }),
    ));
    // 열거값이면 다른 동작에 붙어도 해롭지 않다. 막는 것은 문장이다.
    await assertSucceeds(setDoc(
      doc(dbFor(users.owner), "auditLogs", "adjust-other-enum"),
      rateChange({ reason: "manual_correction" }),
    ));
  });

  test("a first-time total is recorded from 0 (2026-11-19 누적 넣기)", async () => {
    // 누적 문서가 없던 회원에 대표가 처음 넣는다. 전 값은 0 이다.
    await assertSucceeds(setDoc(adjustmentRef(users.owner, "adjust-create"), adjustmentLog({
      previousAmount: 0, amount: 30, reason: "migration_overwrite",
    })));
    // 0 → 0 은 기록할 것이 없다.
    await assertFails(setDoc(adjustmentRef(users.owner, "adjust-zero"), adjustmentLog({
      previousAmount: 0, amount: 0, reason: "migration_overwrite",
    })));
  });

  test("a totals document itself moves for owner level, and not below", async () => {
    /* 보정이 실제로 쓰는 문서다. 규칙은 이미 열어 두고 있었고, 이 검사는 그
       사실이 계속 참인지를 본다 -- 닫히면 보정 통로가 조용히 막힌다. */
    const totalRef = (userId) => doc(
      dbFor(userId), "organizations", ORG_A, "instructorClientTotals",
      `${users.instructor}_client-member`,
    );
    await assertSucceeds(setDoc(totalRef(users.owner), {
      organizationId: ORG_A, instructorId: users.instructor, clientId: "client-member", sessions: 22,
    }));
    await assertFails(setDoc(totalRef(users.instructor), {
      organizationId: ORG_A, instructorId: users.instructor, clientId: "client-member", sessions: 22,
    }), "강사는 자기 누적을 정할 수 없다");
    // 음수는 누구도 쓸 수 없다 -- 들어가면 그 회원의 차감이 통째로 막힌다.
    await assertFails(setDoc(totalRef(users.owner), {
      organizationId: ORG_A, instructorId: users.instructor, clientId: "client-member", sessions: -1,
    }));
  });

  test("fixture sanity check has all role identities", () => {
    assert.equal(Object.keys(users).length, 7);
  });

  /* 앱이 소속을 읽을 때 실제로 하는 연산은 list 쿼리 하나뿐이다
     (createFirestoreMembershipReader). 나머지 memberships 테스트는 전부
     setDoc/updateDoc 이라 이 경로를 한 번도 지나지 않았다. get 이 되는 것과
     where 로 목록을 긁는 것이 규칙에서 같은 동작이 아니므로 따로 고정한다.

     컬렉션 경로와 status 값은 리더와 같은 상수에서 가져온다 -- 상수가 어긋나면
     여기서 먼저 깨진다. */
  const membershipQuery = (userId, forUserId) => query(
    collection(dbFor(userId), COLLECTIONS.MEMBERSHIPS),
    where("userId", "==", forUserId),
    where("status", "==", MEMBERSHIP_STATUS.ACTIVE),
  );

  test("a member can list their own active membership with the reader's query", async () => {
    const snapshot = await assertSucceeds(getDocs(membershipQuery(users.owner, users.owner)));
    assert.equal(snapshot.size, 1, "본인 소속 문서가 정확히 한 건 나와야 한다");
    const found = snapshot.docs[0].data();
    assert.equal(found.userId, users.owner);
    assert.equal(found.organizationId, ORG_A);
    assert.equal(found.status, "active");
    assert.equal(snapshot.docs[0].id, `${ORG_A}_${users.owner}`);
  });

  test("every role can read its own membership, so no role is silently legacy", async () => {
    for (const [role, userId] of Object.entries(users)) {
      const snapshot = await assertSucceeds(getDocs(membershipQuery(userId, userId)));
      assert.equal(snapshot.size, 1, `${role} 은 자기 소속을 읽을 수 있어야 한다`);
    }
  });

  test("listing someone else's membership is refused, not silently empty", async () => {
    // 0건으로 돌아오면 앱은 legacy(개인 모드)로 확정해 버린다. 남의 소속을
    // 훔쳐보지 못하는 것과, 못 읽었다는 사실이 드러나는 것은 둘 다 필요하다.
    await assertFails(getDocs(membershipQuery(users.outsider, users.owner)));
  });

  test("listing the whole memberships collection is refused", async () => {
    await assertFails(getDocs(collection(dbFor(users.owner), COLLECTIONS.MEMBERSHIPS)));
  });

  test("a status-only list without the userId filter is refused", async () => {
    await assertFails(getDocs(query(
      collection(dbFor(users.owner), COLLECTIONS.MEMBERSHIPS),
      where("status", "==", MEMBERSHIP_STATUS.ACTIVE),
    )));
  });

  test("an unauthenticated reader gets nothing from memberships", async () => {
    await assertFails(getDocs(membershipQuery(null, users.owner)));
  });
});

/* list 는 쿼리 기준으로 평가된다. resource.data 조건을 allow read 에 쓰면
   컬렉션 쿼리가 통째로 거부되는데, 빈 컬렉션은 조용히 통과하므로 첫 문서가
   생기기 전까지 드러나지 않는다. 그래서 여기 fixture 는 전부 문서를 심는다.

   앱이 곧 list 할 컬렉션을 한자리에서 고정한다 -- 고친 것과, 이미 안전해서
   고치지 않은 것 양쪽 다. */
describe("collection queries the app will run", () => {
  const listOf = (userId, ...segments) => collection(dbFor(userId), ...segments);
  const orgList = (userId, ...segments) => listOf(userId, "organizations", ORG_A, ...segments);

  test("lessons list for any member of the organization", async () => {
    const snapshot = await assertSucceeds(getDocs(orgList(users.instructor, "lessons")));
    assert.equal(snapshot.size, 1);
    await assertFails(getDocs(listOf(users.outsider, "organizations", ORG_A, "lessons")));
    await assertFails(getDocs(listOf(null, "organizations", ORG_A, "lessons")));
  });

  /* 강사 일정 → 센터 서버 (2026-10-30, 회원 앱 개편 3단계). 앱은 확정된 수업을
     덮지 않으려고 트랜잭션 안에서 먼저 읽는다 -- 새 일정이면 **없는 문서를**
     읽는다. get 규칙이 resource.data 를 보면 없는 문서에서 거절되고, 새 일정이
     전부 permission-denied 로 끝났다 (2026-10-31, 운영에서 확인). */
  test("staff can read a lesson that does not exist yet — the schedule publish transaction", async () => {
    for (const role of ["owner", "instructor"]) {
      const db = dbFor(users[role]);
      const reference = doc(db, "organizations", ORG_A, "lessons", `lesson-new-${role}`);
      await assertSucceeds(getDoc(reference));
      await assertSucceeds(runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(reference);
        assert.equal(snapshot.exists(), false);
        transaction.set(reference, {
          organizationId: ORG_A, lessonId: `lesson-new-${role}`, status: "scheduled", revision: 1,
          clientIds: ["client-member"], clientId: "client-member",
        }, { merge: true });
      }));
    }
    await assertFails(getDoc(doc(dbFor(users.outsider), "organizations", ORG_A, "lessons", "lesson-new-outsider")));
    await assertFails(getDoc(doc(dbFor(null), "organizations", ORG_A, "lessons", "lesson-new-anon")));
    await assertFails(getDoc(doc(dbFor(users.member), "organizations", ORG_A, "lessons", "lesson-new-member")));
  });

  test("lesson participants list for any member of the organization", async () => {
    const snapshot = await assertSucceeds(getDocs(orgList(users.instructor, "lessons", "lesson-seed", "participants")));
    assert.equal(snapshot.size, 1);
    await assertFails(getDocs(listOf(users.outsider, "organizations", ORG_A, "lessons", "lesson-seed", "participants")));
  });

  test("lesson notes list for the roles that teach and run the centre", async () => {
    for (const role of ["owner", "manager", "instructor"]) {
      await assertSucceeds(getDocs(orgList(users[role], "lessonNotes")), role);
    }
    // staff 는 수업 기록을 읽지 않는다. 회원 본인도 목록으로는 못 읽는다 --
    // "나에 대한 기록만"을 쿼리가 증명할 수 없기 때문이다.
    await assertFails(getDocs(orgList(users.staff, "lessonNotes")));
    await assertFails(getDocs(orgList(users.member, "lessonNotes")));
    // 한 건씩은 여전히 읽는다.
    await assertSucceeds(getDoc(doc(dbFor(users.member), "organizations", ORG_A, "lessonNotes", "note-seed")));
  });

  /* ── 회원에게 보낼 말 ────────────────────────────────────────────────

     규칙은 처음부터 이 모양이었고 쓰는 코드만 없었다. 이제 쓰는 코드가
     생겼으니, 그 코드가 실제로 통과하는지를 규칙 엔진에 직접 묻는다 --
     "통과할 것이다" 와 "통과한다" 는 다른 말이다. */

  const memberNotePath = (user, noteId) => doc(dbFor(user), "organizations", ORG_A, "lessonNotes", noteId);

  test("an instructor can write a member-facing note", async () => {
    await assertSucceeds(setDoc(memberNotePath(users.instructor, "lesson-1_client-member"), {
      organizationId: ORG_A, clientId: "client-member", lessonId: "lesson-1",
      memberNote: "오늘 정말 잘하셨어요",
      instructorId: users.instructor, createdBy: users.instructor,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });

  test("revising the note must not resend createdAt", async () => {
    /* immutable 은 값이 아니라 건드린 필드를 본다(affectedKeys). createdAt 에
       serverTimestamp 를 다시 실으면 값이 달라져 고치기가 통째로 거부되고,
       강사에게는 "권한이 없습니다" 로만 보인다. 리포지토리가 처음인지
       고치는지를 먼저 읽는 이유가 이것이다. */
    const note = memberNotePath(users.instructor, "note-seed");
    await assertSucceeds(setDoc(note, { memberNote: "고친 말", updatedAt: serverTimestamp() }, { merge: true }));
    await assertFails(setDoc(note, { memberNote: "또 고친 말", createdAt: serverTimestamp() }, { merge: true }));
  });

  test("only the instructor who wrote it can revise it", async () => {
    // note-seed 의 createdBy 는 instructor 다.
    await assertFails(setDoc(memberNotePath(users.owner, "note-seed"), {
      memberNote: "대표가 고친 말", updatedAt: serverTimestamp(),
    }, { merge: true }));
  });

  test("the member never reads or writes the note directly", async () => {
    /* 회원 앱은 투영 두 컬렉션만 읽는다. 이 문서에는 userId 가 없으므로 회원
       본인도 열지 못하고, 강사가 적은 말은 투영을 거쳐서만 간다. */
    await assertFails(setDoc(memberNotePath(users.member, "lesson-2_client-member"), {
      organizationId: ORG_A, clientId: "client-member", lessonId: "lesson-2",
      memberNote: "회원이 쓴 말", createdBy: users.member,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });

  test("the note cannot be moved to another member after the fact", async () => {
    await assertFails(setDoc(memberNotePath(users.instructor, "note-seed"), {
      clientId: "someone-else", updatedAt: serverTimestamp(),
    }, { merge: true }));
  });

  /* ── 폰에서 났던 일 ───────────────────────────────────────────────────

     아직 시작하지 않은 수업에서 "회원에게 보낼 말" 을 처음 쓰려 했더니 열
     때와 저장할 때 모두 permission-denied 가 났다. 원인은 하나였다: 없는
     문서를 get 하면 resource 가 null 이고, resource.data 를 보는 순간 규칙이
     오류로 끝난다. 저장까지 막힌 것은 리포지토리가 쓰기 전에 먼저 읽기
     때문이다.

     아래 넷이 그 자리를 고정한다. */

  test("reading a note that has not been written yet is not a denial", async () => {
    /* 처음 쓰는 수업에는 이 문서가 없다. "없음" 과 "권한 없음" 이 같은
       얼굴이면 화면은 고칠 수 없는 것을 고치라고 말하게 된다. */
    for (const role of ["owner", "manager", "instructor"]) {
      await assertSucceeds(getDoc(memberNotePath(users[role], "lesson-none_client-member")), role);
    }
  });

  test("an outsider still cannot probe for notes that do not exist", async () => {
    /* 없는 문서라고 아무에게나 열어 주지 않는다. */
    await assertFails(getDoc(memberNotePath(users.outsider, "lesson-none_client-member")));
    await assertFails(getDoc(memberNotePath(users.member, "lesson-none_client-member")));
    await assertFails(getDoc(memberNotePath(users.staff, "lesson-none_client-member")));
  });

  test("the owner is the assigned instructor and writes the first note before the lesson", async () => {
    /* 대표 계정이 담당 강사로 잡힌 수업이다. 화면이 하는 순서 그대로 --
       먼저 읽고, 없으면 만든다. */
    await assertSucceeds(getDoc(memberNotePath(users.owner, "lesson-owner_client-member")));
    await assertSucceeds(setDoc(memberNotePath(users.owner, "lesson-owner_client-member"), {
      organizationId: ORG_A, clientId: "client-member", lessonId: "lesson-owner",
      memberNote: "시작 전에 미리 적어 둔 말",
      instructorId: users.owner, createdBy: users.owner,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });

  test("the rules never ask when the lesson starts", async () => {
    /* 화면은 "수업을 확정해 회원권이 차감되면 회원 앱에 보입니다. 지금
       저장해 두어도 됩니다" 라고 말한다. 규칙에 수업 상태 조건이 붙으면
       둘 중 하나가 거짓말이 되므로, 조건이 없다는 사실을 못 박는다. */
    await assertSucceeds(setDoc(memberNotePath(users.instructor, "lesson-future_client-member"), {
      organizationId: ORG_A, clientId: "client-member", lessonId: "lesson-future",
      memberNote: "아직 시작 전인 수업",
      instructorId: users.instructor, createdBy: users.instructor,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });

  test("a member reads their own note but not someone else's", async () => {
    /* 있는 문서에 대한 판정은 그대로다. note-seed 의 userId 는 member 다. */
    await assertSucceeds(getDoc(memberNotePath(users.member, "note-seed")));
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "lessonNotes", "note-other"), {
        organizationId: ORG_A, clientId: "client-b", lessonId: "lesson-seed",
        userId: "someone-else", createdBy: users.instructor,
      });
    });
    await assertFails(getDoc(memberNotePath(users.member, "note-other")));
  });

  test("a note is never deleted", async () => {
    /* 지우기는 빈 문자열로 저장된다. 보냈다가 거둬들인 사실은 남는 편이 낫고,
       무엇보다 규칙이 삭제를 막는다. */
    await assertFails(deleteDoc(memberNotePath(users.instructor, "note-seed")));
    await assertFails(deleteDoc(memberNotePath(users.owner, "note-seed")));
  });

  /* 아래 셋은 규칙을 고치지 않았다. read 조건에 resource.data 가 없어 처음부터
     list 가 통과한다. 고치지 않았다는 사실 자체를 고정해 둔다 -- 나중에 누가
     organizationId 조건을 "더 안전해 보여서" 덧붙이면 여기서 깨진다. */
  test("products list without a rule change", async () => {
    const snapshot = await assertSucceeds(getDocs(orgList(users.staff, COLLECTIONS.PRODUCTS)));
    assert.equal(snapshot.size, 1);
    await assertFails(getDocs(listOf(users.outsider, "organizations", ORG_A, COLLECTIONS.PRODUCTS)));
  });

  test("passes list without a rule change", async () => {
    const snapshot = await assertSucceeds(getDocs(orgList(users.instructor, COLLECTIONS.PASSES)));
    assert.equal(snapshot.size, ORG_A_PASS_COUNT);
    await assertFails(getDocs(listOf(users.outsider, "organizations", ORG_A, COLLECTIONS.PASSES)));
  });

  test("the pass ledger lists without a rule change", async () => {
    const snapshot = await assertSucceeds(getDocs(orgList(users.owner, COLLECTIONS.PASSES, PASS_A, COLLECTIONS.LEDGER)));
    assert.equal(snapshot.size, 1);
    await assertFails(getDocs(listOf(users.outsider, "organizations", ORG_A, COLLECTIONS.PASSES, PASS_A, COLLECTIONS.LEDGER)));
  });

  /* auditLogs 는 최상위라 조직이 경로가 아니라 문서 안에 있다. 규칙은 그대로
     두고, 호출부가 organizationId 로 걸러야 한다 -- memberships 와 같은 방식
     이다. 이 테스트가 그 요구를 적어 둔다. */
  test("audit logs list only when the query names the organization", async () => {
    await assertFails(getDocs(listOf(users.owner, COLLECTIONS.AUDIT_LOGS)));
    await assertSucceeds(getDocs(query(
      listOf(users.owner, COLLECTIONS.AUDIT_LOGS),
      where("organizationId", "==", ORG_A),
    )));
    // 필터가 있어도 역할은 여전히 본다.
    await assertFails(getDocs(query(
      listOf(users.instructor, COLLECTIONS.AUDIT_LOGS),
      where("organizationId", "==", ORG_A),
    )));
  });
});

/* 회원권 발급과 담당 강사 교체. 발급은 회원권과 원장 항목 두 문서를 함께
   쓰는데 규칙은 문서마다 따로 판정하므로, 여기서는 각 문서가 통과하는지를
   본다 -- 두 문서가 실제로 함께 쓰이는지는 리포지토리 테스트가 본다. */
describe("issuing a pass and moving its instructor", () => {
  const passDoc = (userId, passId) => doc(dbFor(userId), "organizations", ORG_A, COLLECTIONS.PASSES, passId);
  const ledgerDoc = (userId, passId, entryId) =>
    doc(dbFor(userId), "organizations", ORG_A, COLLECTIONS.PASSES, passId, COLLECTIONS.LEDGER, entryId);

  const transferEntry = (overrides = {}) => ({
    organizationId: ORG_A,
    passId: PASS_A,
    clientId: "client-member",
    locationId: "location-a",
    type: "transfer",
    delta: 0,
    fromInstructorId: users.instructor,
    toInstructorId: users.staff,
    occurredAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    createdBy: users.owner,
    ...overrides,
  });

  test("the pass list is readable by every member of the organization", async () => {
    const snapshot = await assertSucceeds(getDocs(
      collection(dbFor(users.instructor), "organizations", ORG_A, COLLECTIONS.PASSES),
    ));
    /* ORG_B 의 회원권이 섞이지 않는 것이 이 줄의 요점이다. */
    assert.equal(snapshot.size, ORG_A_PASS_COUNT);
    await assertFails(getDocs(collection(dbFor(users.outsider), "organizations", ORG_A, COLLECTIONS.PASSES)));
    await assertFails(getDocs(collection(dbFor(null), "organizations", ORG_A, COLLECTIONS.PASSES)));
  });

  test("a pass without an instructor is refused", async () => {
    // 담당이 없으면 차감한 회차가 누구의 급여인지 알 수 없다.
    await assertFails(setDoc(
      passDoc(users.manager, "pass-no-instructor"),
      dropField(passFixture(ORG_A, "pass-no-instructor"), "instructorId"),
    ));
    await assertFails(setDoc(
      passDoc(users.manager, "pass-blank-instructor"),
      passFixture(ORG_A, "pass-blank-instructor", { instructorId: "" }),
    ));
  });

  /* ── 듀엣: 회원권 하나에 회원 둘 ───────────────────────────────────────
     계약서가 하나이고 회원권도 하나다. clientId 는 그대로 두고 clientIds 를
     더하며, 불변식은 clientIds[0] == clientId 다 -- 아래 원장 문이 항목을
     pass.clientId 에 못 박고 있어서, 대표가 흔들리면 규칙이 가리키는 사람과
     원장이 가리키는 사람이 달라진다. */

  test("a pass may name a second member, and the anchor must come first", async () => {
    await assertSucceeds(setDoc(
      passDoc(users.owner, "pass-duet"),
      passFixture(ORG_A, "pass-duet", {
        clientId: "client-member", clientIds: ["client-member", "client-partner"],
        category: "pt_2_1_new", baseUnitPrice: 30000,
      }),
    ));
    // 1:1 도 같은 모양을 쓸 수 있다. 읽는 쪽이 갈래를 만들지 않게.
    await assertSucceeds(setDoc(
      passDoc(users.owner, "pass-solo-list"),
      passFixture(ORG_A, "pass-solo-list", { clientIds: ["client-member"] }),
    ));
    // 없어도 된다. 이관된 회원권과 이 기능 전에 발급된 것이 전부 그렇다.
    await assertSucceeds(setDoc(passDoc(users.owner, "pass-no-list"), passFixture(ORG_A, "pass-no-list")));
  });

  test("a pass refuses a list that would make the ledger point elsewhere", async () => {
    const bad = (id, overrides) => setDoc(passDoc(users.owner, id), passFixture(ORG_A, id, overrides));
    // 대표가 첫 번째가 아니다.
    await assertFails(bad("pass-wrong-anchor", { clientIds: ["client-partner", "client-member"] }));
    await assertFails(bad("pass-missing-anchor", { clientIds: ["client-partner"] }));
    // 셋은 아직 없다.
    await assertFails(bad("pass-trio", { clientIds: ["client-member", "b", "c"] }));
    await assertFails(bad("pass-empty-list", { clientIds: [] }));
    await assertFails(bad("pass-not-a-list", { clientIds: "client-member" }));
    /* 같은 사람을 두 번. 회차는 하나인데 누적이 둘 올라가서 20회 판정이 실제의
       두 배 속도로 지나간다. */
    await assertFails(bad("pass-same-twice", { clientIds: ["client-member", "client-member"] }));
  });

  test("who shares a pass is settled at issue and never edited afterwards", async () => {
    /* 나중에 바꾸면 이미 차감된 회차가 누구의 것이었는지 소급해서 달라지고,
       원장은 append-only 라 고칠 수 없다. 대표라도 막는다 -- 듀엣이 깨지면
       취소하고 다시 발급한다. */
    await assertFails(updateDoc(passDoc(users.owner, PASS_A), { clientIds: ["client-member", "client-partner"] }));
    await assertFails(updateDoc(passDoc(users.owner, PASS_A), { clientId: "client-partner" }));
    // 나머지 문은 그대로 열려 있다.
    await assertSucceeds(updateDoc(passDoc(users.owner, PASS_A), { contractPrice: 1100000 }));
  });

  test("a transfer entry records who handed over to whom", async () => {
    await assertSucceeds(setDoc(ledgerDoc(users.owner, PASS_A, "entry-transfer"), transferEntry()));
    await assertSucceeds(setDoc(
      ledgerDoc(users.manager, PASS_A, "entry-transfer-manager"),
      transferEntry({ createdBy: users.manager }),
    ));
  });

  test("an instructor cannot move a pass onto themselves", async () => {
    // 강사가 담당을 옮길 수 있으면 급여가 스스로 움직인다.
    await assertFails(setDoc(
      ledgerDoc(users.instructor, PASS_A, "entry-self-transfer"),
      transferEntry({ createdBy: users.instructor, fromInstructorId: users.staff, toInstructorId: users.instructor }),
    ));
  });

  test("a transfer carries no category and no unit price", async () => {
    /* 교체는 돈이 오가는 일이 아니라 두 필드에 넣을 참값이 없다. 자리를
       채우려고 아무 값이나 넣으면 급여를 카테고리별로 묶는 계산에 섞여 든다. */
    const extras = [{ category: "pt_1_1_new" }, { unitPrice: 25000 }, { lessonId: "lesson-seed" }];
    for (const extra of extras) {
      await assertFails(
        setDoc(ledgerDoc(users.owner, PASS_A, "entry-transfer-extra"), transferEntry(extra)),
        Object.keys(extra)[0],
      );
    }
  });

  test("a transfer that names the same instructor twice is refused", async () => {
    await assertFails(setDoc(
      ledgerDoc(users.owner, PASS_A, "entry-same"),
      transferEntry({ toInstructorId: users.instructor }),
    ));
  });

  test("a transfer must say both ends and must not move a count", async () => {
    const broken = [
      { label: "delta 1", patch: { delta: 1 } },
      { label: "delta -1", patch: { delta: -1 } },
      { label: "no from", drop: "fromInstructorId" },
      { label: "no to", drop: "toInstructorId" },
    ];
    for (const item of broken) {
      const entry = transferEntry(item.patch || {});
      if (item.drop) delete entry[item.drop];
      await assertFails(setDoc(ledgerDoc(users.owner, PASS_A, "entry-broken"), entry), item.label);
    }
  });

  test("issue and deduct still have to carry a category and a unit price", async () => {
    // transfer 를 열면서 나머지가 느슨해지지 않았는지 확인한다.
    const issue = {
      organizationId: ORG_A,
      passId: PASS_A,
      clientId: "client-member",
      locationId: "location-a",
      type: "issue",
      delta: 20,
      instructorId: users.instructor,
      occurredAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      createdBy: users.owner,
    };
    await assertFails(setDoc(ledgerDoc(users.owner, PASS_A, "entry-issue-bare"), issue));
    await assertSucceeds(setDoc(ledgerDoc(users.owner, PASS_A, "entry-issue-full"), {
      ...issue, category: "pt_1_1_new", unitPrice: 25000,
    }));
    /* 0 회차 발급은 **받는다** (2026-10-27 대표 결정 4). 이관이 남은 횟수를
       그대로 발급으로 적고, 다 쓴 회원권은 그 값이 0 이다. 아무 회차도 더하지
       않으므로 이 테스트가 지키려는 것(카테고리·단가)과 무관하다. */
    await assertSucceeds(setDoc(ledgerDoc(users.owner, PASS_A, "entry-issue-zero"), {
      ...issue, category: "pt_1_1_new", unitPrice: 25000, delta: 0,
    }));
    // 음수는 그대로 막힌다 -- 발급이 회차를 빼앗을 수는 없다.
    await assertFails(setDoc(ledgerDoc(users.owner, PASS_A, "entry-issue-negative"), {
      ...issue, category: "pt_1_1_new", unitPrice: 25000, delta: -1,
    }));
  });

  test("a manager may move the instructor and nothing else", async () => {
    /* 담당 교체는 handedOver 를 함께 올려야 한다 -- 둘 중 하나만 바뀌면 새 강사가
       인수인계 단가가 아니라 기준 단가를 받는다. */
    await assertFails(updateDoc(passDoc(users.manager, PASS_A), { instructorId: users.staff }));
    const managerDb = dbFor(users.manager);
    const change = writeBatch(managerDb);
    change.update(doc(managerDb, "organizations", ORG_A, "passes", PASS_A), { instructorId: users.staff, handedOver: true });
    change.update(doc(managerDb, "organizations", ORG_A, "clients", "client-member"), { [`photoAccessRevoked.${users.instructor}`]: true });
    await assertSucceeds(change.commit());
    // 계약 금액까지 손대는 것은 대표의 일이다.
    await assertFails(updateDoc(passDoc(users.manager, PASS_A), { contractPrice: 1 }));
    await assertFails(updateDoc(passDoc(users.manager, PASS_A), { instructorId: users.staff, handedOver: true, contractPrice: 1 }));
    // 넘겨받지 않았다고 되돌리는 것은 이 문으로 할 수 없다.
    await assertFails(updateDoc(passDoc(users.manager, PASS_A), { instructorId: users.owner, handedOver: false }));
    // 대표의 권한은 그대로다.
    await assertSucceeds(updateDoc(passDoc(users.owner, PASS_A), { contractPrice: 990000 }));
  });

  test("an instructor cannot move the instructor field", async () => {
    await assertFails(updateDoc(passDoc(users.instructor, PASS_A), { instructorId: users.staff, handedOver: true }));
    await assertFails(updateDoc(passDoc(users.staff, PASS_A), { instructorId: users.staff, handedOver: true }));
  });

  /* 발급 화면의 강사 목록. 규칙을 바꾸지 않고도 통과한다 -- 쿼리가
     organizationId 를 걸어 read 규칙의 두 번째 가지를 증명하기 때문이다. */
  const instructorsOf = (userId) => query(
    collection(dbFor(userId), COLLECTIONS.MEMBERSHIPS),
    where("organizationId", "==", ORG_A),
    where("role", "==", "instructor"),
    where("status", "==", "active"),
  );

  test("an owner lists the instructors of their organization", async () => {
    const snapshot = await assertSucceeds(getDocs(instructorsOf(users.owner)));
    assert.equal(snapshot.size, 1);
    assert.equal(snapshot.docs[0].data().userId, users.instructor);
  });

  test("a manager lists them too, an instructor does not", async () => {
    await assertSucceeds(getDocs(instructorsOf(users.manager)));
    // 발급 화면이 대표·매니저 전용이므로 여기서 막히는 것이 맞는 경계다.
    await assertFails(getDocs(instructorsOf(users.instructor)));
    await assertFails(getDocs(instructorsOf(users.outsider)));
    await assertFails(getDocs(instructorsOf(null)));
  });

  test("the organization context query still works alongside it", async () => {
    // 같은 컬렉션을 다른 모양으로 읽는다. 하나를 고치다 다른 하나가 깨지면
    // 앱이 시작하지 못한다.
    const snapshot = await assertSucceeds(getDocs(query(
      collection(dbFor(users.owner), COLLECTIONS.MEMBERSHIPS),
      where("userId", "==", users.owner),
      where("status", "==", "active"),
    )));
    assert.equal(snapshot.size, 1);
  });
});

/* 강사 풀방금액과 그 변경 이력.

   이 값은 pt_1_1_repurchase_normal 한 카테고리의 단가를 정한다. 강사가 자기
   금액을 올릴 수 있으면 급여가 스스로 움직이므로 대표만 바꾼다. 이력은
   기록용이고 급여 계산에는 쓰이지 않는다 -- 급여는 원장에 박힌 unitPrice 다. */
describe("instructor full-room rate", () => {
  const membershipDoc = (userId, ofUserId = users.instructor) =>
    doc(dbFor(userId), COLLECTIONS.MEMBERSHIPS, `${ORG_A}_${ofUserId}`);
  const historyDoc = (userId, entryId, ofUserId = users.instructor) =>
    doc(dbFor(userId), COLLECTIONS.MEMBERSHIPS, `${ORG_A}_${ofUserId}`, COLLECTIONS.RATE_HISTORY, entryId);

  const historyEntry = (overrides = {}) => ({
    organizationId: ORG_A,
    userId: users.instructor,
    previousRate: null,
    newRate: 45000,
    effectiveFrom: serverTimestamp(),
    changedBy: users.owner,
    createdAt: serverTimestamp(),
    ...overrides,
  });

  test("the owner sets a full-room rate", async () => {
    await assertSucceeds(updateDoc(membershipDoc(users.owner), { fullRoomRate: 45000 }));
    await assertSucceeds(updateDoc(membershipDoc(users.owner), { fullRoomRate: 0 }));
  });

  test("nobody else sets it, least of all the instructor themselves", async () => {
    // 강사가 자기 금액을 올릴 수 있으면 급여가 스스로 움직인다.
    await assertFails(updateDoc(membershipDoc(users.instructor), { fullRoomRate: 45000 }));
    await assertFails(updateDoc(membershipDoc(users.manager), { fullRoomRate: 45000 }));
    await assertFails(updateDoc(membershipDoc(users.staff), { fullRoomRate: 45000 }));
    await assertFails(updateDoc(membershipDoc(users.outsider), { fullRoomRate: 45000 }));
  });

  test("a rate has to be a non-negative whole number of won", async () => {
    for (const bad of [-1, 45000.5, "45000", null]) {
      await assertFails(updateDoc(membershipDoc(users.owner), { fullRoomRate: bad }), JSON.stringify(bad));
    }
  });

  test("no other field travels through this door", async () => {
    /* 이 경로로 role 이 바뀌면 대표가 실수 한 번으로 강사를 대표로 올릴 수 있다.
       status 는 자기 문이 따로 있다 (퇴사) -- 그쪽은 active ↔ revoked 만 오가고
       자기 자신에게는 쓸 수 없다. 여기서는 금액과 함께 실려 나가지 못한다. */
    for (const forbidden of [
      { role: "owner" },
      { organizationId: ORG_B },
      { userId: users.owner },
      { fullRoomRate: 45000, role: "owner" },
      { fullRoomRate: 45000, status: "revoked" },
    ]) {
      await assertFails(updateDoc(membershipDoc(users.owner), forbidden), JSON.stringify(forbidden));
    }
  });

  test("changing a role is still refused, as it always was", async () => {
    // 기존 보장이 이 변경으로 느슨해지지 않았는지.
    await assertFails(updateDoc(
      doc(dbFor(users.owner), COLLECTIONS.MEMBERSHIPS, `${ORG_A}_${users.owner}`),
      { role: "member" },
    ));
  });

  test("a half-filled membership is still refused, and none is ever deleted", async () => {
    /* 대표가 강사를 붙이는 문은 열렸지만(아래 describe 참고) 본문은 닫힌 집합이다.
       이름도 작성자도 없는 문서는 그 문으로도 들어오지 못한다 -- 이름이 없으면
       목록이 uid 로 되돌아간다. */
    await assertFails(setDoc(
      doc(dbFor(users.owner), COLLECTIONS.MEMBERSHIPS, `${ORG_A}_newcomer`),
      { organizationId: ORG_A, userId: "newcomer", role: "instructor", status: "active" },
    ));
    // 지우면 급여 화면이 그 이름을 붙일 곳을 잃는다. 퇴사는 status 로만 한다.
    await assertFails(deleteDoc(membershipDoc(users.owner)));
  });

  /* 이름은 membership 에 싣는다. users/{uid} 를 여는 대신 그렇게 하는 이유는
     규칙에서 읽기의 필드를 가릴 수 없기 때문이다 -- 이름을 얻자고 그 문서를
     열면 전화번호와 이메일이 함께 열린다. */
  test("a member writes their own name onto their membership", async () => {
    await assertSucceeds(updateDoc(membershipDoc(users.instructor), { displayName: "정예진" }));
    await assertSucceeds(updateDoc(
      doc(dbFor(users.manager), COLLECTIONS.MEMBERSHIPS, `${ORG_A}_${users.manager}`),
      { displayName: "박서연" },
    ));
  });

  test("the owner writes a name, and nobody else writes another's", async () => {
    /* 강사 관리 화면이 이름을 정한다 -- 강사가 앱을 한 번도 안 열었으면 이름을
       채울 사람이 대표뿐이고, 그때까지 목록은 uid 로 서 있다.

       **열었어도 대표가 정한 이름이 이긴다** (2026-10-10). 전에는 본인이 쓴
       것이 남았고, 로그인 동기화가 그 "본인" 이라 대표의 수정이 매번
       되돌아갔다. */
    await assertSucceeds(updateDoc(
      membershipDoc(users.owner), { displayName: "정예진", displayNameBy: "owner" },
    ));
    await assertFails(updateDoc(membershipDoc(users.manager), { displayName: "남의이름" }));
    await assertFails(updateDoc(membershipDoc(users.staff), { displayName: "남의이름" }));
    await assertFails(updateDoc(membershipDoc(users.outsider), { displayName: "남의이름" }));
  });

  test("a name has to be a non-empty string of sane length", async () => {
    for (const bad of ["", 1234, null, "가".repeat(61)]) {
      await assertFails(updateDoc(membershipDoc(users.instructor), { displayName: bad }), JSON.stringify(bad));
    }
  });

  test("the name door carries nothing else either", async () => {
    for (const forbidden of [
      { displayName: "정예진", role: "owner" },
      { displayName: "정예진", fullRoomRate: 45000 },
      { displayName: "정예진", status: "revoked" },
    ]) {
      await assertFails(updateDoc(membershipDoc(users.instructor), forbidden), JSON.stringify(forbidden));
    }
  });

  test("users documents stay shut, so no phone number leaks with a name", async () => {
    /* 이름을 읽자고 이 문서를 열면 전화번호와 이메일이 함께 열린다. 규칙은
       읽기에서 필드를 가릴 수 없으므로 문을 닫아 두고 이름만 옮겨 왔다. */
    await assertFails(getDoc(doc(dbFor(users.owner), COLLECTIONS.USERS, users.instructor)));
    await assertFails(getDoc(doc(dbFor(users.manager), COLLECTIONS.USERS, users.instructor)));
    await assertSucceeds(getDoc(doc(dbFor(users.instructor), COLLECTIONS.USERS, users.instructor)));
  });

  test("the owner writes a history entry and can read it back", async () => {
    await assertSucceeds(setDoc(historyDoc(users.owner, "entry-first"), historyEntry()));
    await assertSucceeds(getDoc(historyDoc(users.owner, "entry-first")));
    await assertSucceeds(getDocs(collection(
      dbFor(users.owner), COLLECTIONS.MEMBERSHIPS, `${ORG_A}_${users.instructor}`, COLLECTIONS.RATE_HISTORY,
    )));
  });

  test("a raise records what it came from", async () => {
    await assertSucceeds(setDoc(
      historyDoc(users.owner, "entry-raise"),
      historyEntry({ previousRate: 45000, newRate: 50000 }),
    ));
  });

  test("an entry that changes nothing is refused", async () => {
    await assertFails(setDoc(
      historyDoc(users.owner, "entry-noop"),
      historyEntry({ previousRate: 45000, newRate: 45000 }),
    ));
  });

  test("nobody but the owner writes or reads the history", async () => {
    for (const role of ["instructor", "manager", "staff", "member", "outsider"]) {
      await assertFails(setDoc(
        historyDoc(users[role], `entry-by-${role}`),
        historyEntry({ changedBy: users[role] }),
      ), role);
    }
    await assertSucceeds(setDoc(historyDoc(users.owner, "entry-readable"), historyEntry()));
    for (const role of ["instructor", "manager", "staff", "outsider"]) {
      await assertFails(getDoc(historyDoc(users[role], "entry-readable")), role);
    }
  });

  test("the history cannot be rewritten or erased", async () => {
    // 고칠 수 있으면 "언제부터 이 금액이었나"가 이력이 아니라 주장이 된다.
    await assertSucceeds(setDoc(historyDoc(users.owner, "entry-fixed"), historyEntry()));
    await assertFails(updateDoc(historyDoc(users.owner, "entry-fixed"), { newRate: 99000 }));
    await assertFails(deleteDoc(historyDoc(users.owner, "entry-fixed")));
    await assertFails(setDoc(historyDoc(users.owner, "entry-fixed"), historyEntry({ newRate: 99000 })));
  });

  test("a history entry cannot be backdated far or filed under another name", async () => {
    await assertFails(setDoc(
      historyDoc(users.owner, "entry-old"),
      historyEntry({ effectiveFrom: Timestamp.fromDate(new Date("2020-01-01T00:00:00Z")) }),
    ));
    await assertFails(setDoc(
      historyDoc(users.owner, "entry-forged"),
      historyEntry({ changedBy: users.manager }),
    ));
    await assertFails(setDoc(
      historyDoc(users.owner, "entry-client-clock"),
      historyEntry({ createdAt: Timestamp.fromDate(new Date("2020-01-01T00:00:00Z")) }),
    ));
  });

  test("a history entry that hides which instructor it is about is refused", async () => {
    const broken = [
      { label: "no userId", drop: "userId" },
      { label: "no newRate", drop: "newRate" },
      { label: "no organization", drop: "organizationId" },
      { label: "other organization", patch: { organizationId: ORG_B } },
      { label: "rate as string", patch: { newRate: "45000" } },
      { label: "negative rate", patch: { newRate: -1 } },
      { label: "stray field", patch: { note: "승급" } },
    ];
    for (const item of broken) {
      const entry = historyEntry(item.patch || {});
      if (item.drop) delete entry[item.drop];
      await assertFails(setDoc(historyDoc(users.owner, "entry-broken"), entry), item.label);
    }
  });
});

/* 출석 체크(차감). 수업을 한 사람이 한 회차를 쓴다.

   차감은 원장에 항목을 쌓고 회원권의 잔여를 하나 줄인다. 원장은 append-only 라
   잘못 쌓인 항목을 지울 수 없으므로, 규칙이 받아 주는 모양을 여기서 좁게
   고정한다. */
/* 감사 로그. 되돌릴 수 없거나 돈에 닿는 조작만 남는다.

   최상위 컬렉션이라 경로가 조직을 고정해 주지 않는다. 그래서 읽는 쪽이 반드시
   organizationId 로 좁혀야 하고, 좁히지 않으면 규칙이 평가할 것이 없어 쿼리
   전체가 거부된다 -- 이 파일 머리말의 class B. 이 컬렉션이 그 함정의 첫 실사용자다. */
describe("the audit log", () => {
  beforeEach(seedAll);

  const auditRef = (userId, logId) => doc(dbFor(userId), COLLECTIONS.AUDIT_LOGS, logId);
  const auditCollection = (userId) => collection(dbFor(userId), COLLECTIONS.AUDIT_LOGS);

  const rateEntry = (overrides = {}) => ({
    organizationId: ORG_A,
    actorId: users.owner,
    actorRole: "owner",
    action: "full_room_rate_set",
    targetId: users.instructor,
    amount: 50000,
    previousAmount: 45000,
    createdAt: serverTimestamp(),
    ...overrides,
  });

  const seedOne = async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), COLLECTIONS.AUDIT_LOGS, "audit-seed"), {
        ...rateEntry(), createdAt: hoursAgo(1),
      });
      // 남의 조직 것도 하나 둔다 -- 조직을 좁히지 않은 쿼리가 무엇을 긁는지 보려면.
      await setDoc(doc(context.firestore(), COLLECTIONS.AUDIT_LOGS, "audit-seed-b"), {
        ...rateEntry({ organizationId: ORG_B, actorId: users.outsider }), createdAt: hoursAgo(1),
      });
    });
  };

  test("a list without the organization filter is refused", async () => {
    /* 규칙이 resource.data.organizationId 를 보는데 쿼리가 그 필드를 좁히지
       않으면, Firestore 는 false 가 아니라 "Property is undefined" 로 쿼리
       전체를 거부한다. 그 거부는 화면에 빈 목록으로 도착하고, 빈 목록은 "이달
       조작이 없었다"와 구별되지 않는다.

       컬렉션이 비어 있으면 평가할 문서가 없어 조용히 통과하므로, 먼저 하나를
       심어 둔다 -- locations 에서 그 구멍 때문에 결함을 반년 놓쳤다. */
    await seedOne();
    await assertFails(getDocs(auditCollection(users.owner)));
    await assertSucceeds(getDocs(query(auditCollection(users.owner), where("organizationId", "==", ORG_A))));
  });

  test("only the owner reads it, and only their own centre's", async () => {
    await seedOne();
    const mine = (userId) => query(auditCollection(userId), where("organizationId", "==", ORG_A));
    await assertSucceeds(getDocs(mine(users.owner)));
    // 매니저도 못 본다. 센터 전체의 조작 이력은 한 사람의 것이 아니다.
    await assertFails(getDocs(mine(users.manager)));
    await assertFails(getDocs(mine(users.instructor)));
    await assertFails(getDocs(mine(users.staff)));
    await assertFails(getDocs(mine(users.outsider)));
    await assertFails(getDocs(mine(null)));
    // 조직을 좁혀도 남의 조직은 열리지 않는다.
    await assertFails(getDocs(query(auditCollection(users.owner), where("organizationId", "==", ORG_B))));
  });

  test("the owner records what only the owner can do", async () => {
    /* 동작마다 말이 되는 칸이 다르다. 말이 안 되는 칸은 빼고 쓴다 -- null 로
       채우면 규칙이 거부한다. 0 이나 null 을 진짜 값으로 읽히게 두지 않으려는
       것이고, 그것이 여기서도 그대로 확인된다. */
    await assertSucceeds(setDoc(auditRef(users.owner, "audit-rate"), rateEntry()));

    const deputy = rateEntry({ action: "deputy_director_set", enabled: true });
    delete deputy.amount;
    delete deputy.previousAmount;
    await assertSucceeds(setDoc(auditRef(users.owner, "audit-deputy"), deputy));

    const migration = rateEntry({
      action: "migration_uploaded", stage: "clients", succeeded: 118, failed: 2,
    });
    delete migration.amount;
    delete migration.previousAmount;
    delete migration.targetId;
    await assertSucceeds(setDoc(auditRef(users.owner, "audit-migration"), migration));

    // null 은 "값이 없다"가 아니라 잘못된 값이다.
    await assertFails(setDoc(auditRef(users.owner, "audit-null"), rateEntry({ amount: null })));
  });

  test("nobody else records anything", async () => {
    for (const role of ["manager", "instructor", "staff", "outsider"]) {
      await assertFails(setDoc(auditRef(users[role], `audit-by-${role}`), rateEntry({
        actorId: users[role], actorRole: role,
      })), role);
    }
  });

  /* ── 회원권 상품 (2026-10-27 대표) ──────────────────────────────────────
     상품을 만들고 내리는 것은 FC매니저도 한다 (canManageProducts). 기록을
     대표에게만 열어 두면 FC매니저의 쓰기가 통째로 거부되고 -- 조작과 기록이
     한 배치라 상품까지 못 만든다 -- 그러면 기록을 빼는 쪽으로 고치게 된다.
     조작할 수 있는 사람이 기록도 남긴다. */

  const productEntry = (overrides = {}) => {
    const entry = rateEntry({ action: "product_added", targetId: "product-1", ...overrides });
    delete entry.amount;
    delete entry.previousAmount;
    return entry;
  };

  test("상품을 만들고 내린 기록은 FC매니저도 남긴다", async () => {
    for (const action of ["product_added", "product_archived"]) {
      await assertSucceeds(setDoc(
        auditRef(users.owner, `audit-${action}-owner`),
        productEntry({ action }),
      ), `owner ${action}`);
      await assertSucceeds(setDoc(
        auditRef(users.manager, `audit-${action}-manager`),
        productEntry({ action, actorId: users.manager, actorRole: "manager" }),
      ), `manager ${action}`);
    }

    // 방향이 함께 간다. 내린 것과 되살린 것이 한 동작에 두 방향이다.
    await assertSucceeds(setDoc(
      auditRef(users.manager, "audit-product-restored"),
      productEntry({
        action: "product_archived", enabled: false,
        actorId: users.manager, actorRole: "manager",
      }),
    ));
  });

  test("상품 기록이 넓어져도 나머지 문은 그대로다", async () => {
    /* 상품 둘만 넓혔다. 같은 FC매니저가 풀방금액이나 부원장 지정을 적을 수
       있으면 그것은 다른 문을 연 것이다. */
    for (const action of ["full_room_rate_set", "deputy_director_set", "migration_uploaded"]) {
      await assertFails(setDoc(
        auditRef(users.manager, `audit-${action}-manager`),
        productEntry({ action, actorId: users.manager, actorRole: "manager" }),
      ), action);
    }
    // 상품을 만들 수 없는 사람은 그 기록도 못 남긴다 (canManageProducts).
    for (const role of ["instructor", "staff", "outsider"]) {
      await assertFails(setDoc(
        auditRef(users[role], `audit-product-${role}`),
        productEntry({ actorId: users[role], actorRole: role }),
      ), role);
    }
  });

  test("an entry cannot be filed under someone else's name or role", async () => {
    /* 거짓말한 행위자나 역할이 남으면 이 기록은 없는 것보다 해롭다 -- 있는
       그대로라고 믿고 읽게 된다. */
    await assertFails(setDoc(auditRef(users.owner, "audit-forged-actor"), rateEntry({
      actorId: users.manager,
    })));
    await assertFails(setDoc(auditRef(users.owner, "audit-forged-role"), rateEntry({
      actorRole: "instructor",
    })));
  });

  test("a made-up action and a backdated time are both refused", async () => {
    await assertFails(setDoc(auditRef(users.owner, "audit-made-up"), rateEntry({
      action: "pass_cancelled",
    })));
    // 발급·교체·차감은 원장에 남는다. 여기에 두 벌째를 만들지 않는다.
    await assertFails(setDoc(auditRef(users.owner, "audit-duplicate"), rateEntry({
      action: "pass_deducted",
    })));
    await assertFails(setDoc(auditRef(users.owner, "audit-backdated"), rateEntry({
      createdAt: hoursAgo(24),
    })));
  });

  test("there is no field a member's name could travel in", async () => {
    /* 이름은 개명과 오타 수정으로 바뀌는데 이 컬렉션은 고칠 수 없고, 삭제
       요청이 왔을 때 지울 수도 없다. 칸 자체를 두지 않는다. */
    for (const extra of [{ clientName: "김하나" }, { summary: "김하나님 회원권" }, { note: "메모" }]) {
      await assertFails(
        setDoc(auditRef(users.owner, "audit-with-name"), rateEntry(extra)),
        Object.keys(extra)[0],
      );
    }
  });

  test("an audit entry is never edited or removed", async () => {
    await seedOne();
    await assertFails(updateDoc(auditRef(users.owner, "audit-seed"), { amount: 1 }));
    await assertFails(deleteDoc(auditRef(users.owner, "audit-seed")));
  });
});

/* 부원장은 카테고리도 누적도 인수인계도 보지 않고 계약 금액의 5:5 를 받는다.
   급여 판정에서 가장 강한 플래그라, 누가 그것을 켤 수 있는가가 곧 누가 자기
   급여를 두 배로 만들 수 있는가다. */
describe("who may name a deputy director", () => {
  beforeEach(seedAll);

  const membershipDocOf = (userId, subjectId) =>
    doc(dbFor(userId), COLLECTIONS.MEMBERSHIPS, `${ORG_A}_${subjectId}`);

  test("the owner names someone else a deputy", async () => {
    await assertSucceeds(updateDoc(membershipDocOf(users.owner, users.instructor), { isDeputyDirector: true }));
    await assertSucceeds(updateDoc(membershipDocOf(users.owner, users.instructor), { isDeputyDirector: false }));
  });

  test("nobody names themselves a deputy, not even the owner", async () => {
    /* 대표가 직접 수업을 하는 센터가 있다. 스스로 켤 수 있으면 아무도 확인하지
       않는 인상이 된다. 풀방금액에는 이 조건이 없다 -- 그것은 대표가 관리하는
       숫자이고, 이것은 승진이다. */
    await assertFails(updateDoc(membershipDocOf(users.owner, users.owner), { isDeputyDirector: true }));
    await assertFails(updateDoc(membershipDocOf(users.instructor, users.instructor), { isDeputyDirector: true }));
  });

  test("a manager does not name a deputy", async () => {
    await assertFails(updateDoc(membershipDocOf(users.manager, users.instructor), { isDeputyDirector: true }));
    await assertFails(updateDoc(membershipDocOf(users.staff, users.instructor), { isDeputyDirector: true }));
    await assertFails(updateDoc(membershipDocOf(users.outsider, users.instructor), { isDeputyDirector: true }));
  });

  test("the flag is a yes or a no, and travels alone", async () => {
    await assertFails(updateDoc(membershipDocOf(users.owner, users.instructor), { isDeputyDirector: "true" }));
    // 한 문은 한 필드만 지나간다. 역할이나 소속이 같이 실려 오면 안 된다.
    await assertFails(updateDoc(membershipDocOf(users.owner, users.instructor), {
      isDeputyDirector: true, role: "owner",
    }));
    await assertFails(updateDoc(membershipDocOf(users.owner, users.instructor), {
      isDeputyDirector: true, fullRoomRate: 90000,
    }));
  });

  test("the deputy start month goes through the same door (2026-12-04)", async () => {
    /* "12월부터 부원장" -- 그 전 달 수업은 일반 강사 단가 (functions/shared/deputy-director.mjs). */
    await assertSucceeds(updateDoc(membershipDocOf(users.owner, users.instructor), { isDeputyDirector: true, deputyDirectorFrom: "2026-12" }));
    await assertSucceeds(updateDoc(membershipDocOf(users.owner, users.instructor), { deputyDirectorFrom: "2027-01" }));
    await assertSucceeds(updateDoc(membershipDocOf(users.owner, users.instructor), { deputyDirectorFrom: "" }));
    await assertFails(updateDoc(membershipDocOf(users.owner, users.instructor), { deputyDirectorFrom: "2026-13" }));
    await assertFails(updateDoc(membershipDocOf(users.owner, users.instructor), { deputyDirectorFrom: 202612 }));
    await assertFails(updateDoc(membershipDocOf(users.owner, users.instructor), { deputyDirectorFrom: "2026-12", fullRoomRate: 90000 }));
    await assertFails(updateDoc(membershipDocOf(users.instructor, users.instructor), { deputyDirectorFrom: "2026-12" }));
    await assertFails(updateDoc(membershipDocOf(users.manager, users.instructor), { deputyDirectorFrom: "2026-12" }));
  });

  test("the change lands in the same history as a rate change", async () => {
    /* 별도 컬렉션을 만들지 않은 이유는 규칙 파일의 rateHistory 주석에 있다 --
       두 기록이 답하는 질문이 같고, 나누면 한쪽만 보고 "그때 단가가 안 바뀌었다"
       고 답하게 된다. */
    const historyDocOf = (userId, entryId) => doc(
      dbFor(userId), COLLECTIONS.MEMBERSHIPS, `${ORG_A}_${users.instructor}`, "rateHistory", entryId,
    );
    const deputyEntry = (overrides = {}) => ({
      organizationId: ORG_A,
      userId: users.instructor,
      previousDeputyDirector: null,
      newDeputyDirector: true,
      effectiveFrom: serverTimestamp(),
      changedBy: users.owner,
      createdAt: serverTimestamp(),
      ...overrides,
    });

    await assertSucceeds(setDoc(historyDocOf(users.owner, "deputy-1"), deputyEntry()));

    // 한 항목이 두 종류의 변경을 동시에 말하면 무엇이 바뀐 것인지 알 수 없다.
    await assertFails(setDoc(historyDocOf(users.owner, "deputy-mixed"), deputyEntry({ newRate: 45000 })));
    await assertFails(setDoc(historyDocOf(users.owner, "deputy-mixed-2"), deputyEntry({ previousRate: 45000 })));

    // 바뀌지 않는 변경은 이력만 늘리고 "그때 무슨 일이 있었나"를 흐린다.
    await assertFails(setDoc(historyDocOf(users.owner, "deputy-noop"), deputyEntry({
      previousDeputyDirector: true,
    })));
    await assertFails(setDoc(historyDocOf(users.owner, "deputy-string"), deputyEntry({
      newDeputyDirector: "true",
    })));
    // 이력도 대표만 쌓는다.
    await assertFails(setDoc(historyDocOf(users.instructor, "deputy-self"), deputyEntry({
      changedBy: users.instructor,
    })));
  });

  test("a rate entry may say which month it applies from (2026-12-04)", async () => {
    /* 박문형: 11월 안에 올린 금액을 "지난달부터" 3.0 으로 되돌린다 (functions/shared/group-rate.mjs). */
    const historyDocOf = (userId, entryId) => doc(
      dbFor(userId), COLLECTIONS.MEMBERSHIPS, `${ORG_A}_${users.instructor}`, "rateHistory", entryId,
    );
    const rateEntry = (overrides = {}) => ({
      organizationId: ORG_A, userId: users.instructor, previousRate: 31000, newRate: 30000,
      effectiveFrom: serverTimestamp(), changedBy: users.owner, createdAt: serverTimestamp(), ...overrides,
    });
    await assertSucceeds(setDoc(historyDocOf(users.owner, "rate-month"), rateEntry({ effectiveMonth: "2026-11" })));
    await assertFails(setDoc(historyDocOf(users.owner, "rate-month-bad"), rateEntry({ effectiveMonth: "11월" })));
    await assertFails(setDoc(historyDocOf(users.owner, "rate-month-num"), rateEntry({ effectiveMonth: 202611 })));
    // 부원장 기록에는 붙지 않는다.
    await assertFails(setDoc(historyDocOf(users.owner, "deputy-month"), {
      organizationId: ORG_A, userId: users.instructor, previousDeputyDirector: null, newDeputyDirector: true,
      effectiveMonth: "2026-11", effectiveFrom: serverTimestamp(), changedBy: users.owner, createdAt: serverTimestamp(),
    }));
  });
});

describe("checking attendance against a pass", () => {
  const passDocOf = (userId, organizationId, passId) =>
    doc(dbFor(userId), "organizations", organizationId, COLLECTIONS.PASSES, passId);
  const ledgerDocOf = (userId, organizationId, passId, entryId) =>
    doc(dbFor(userId), "organizations", organizationId, COLLECTIONS.PASSES, passId, COLLECTIONS.LEDGER, entryId);

  const deductEntry = (overrides = {}) => ({
    organizationId: ORG_A,
    passId: PASS_A,
    clientId: "client-member",
    locationId: "location-a",
    type: "deduct",
    delta: -1,
    category: "pt_1_1_new",
    unitPrice: 25000,
    lessonId: "lesson-seed",
    instructorId: users.instructor,
    occurredAt: hoursAgo(2),
    createdAt: serverTimestamp(),
    createdBy: users.instructor,
    ...overrides,
  });

  test("an instructor appends a deduction", async () => {
    await assertSucceeds(setDoc(ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-deduct"), deductEntry()));
  });

  test("a deduction has to point at a lesson", async () => {
    /* 원장은 append-only 다. lessonId 없이 쌓인 항목은 나중에 채울 수 없고,
       "이 급여가 어느 수업에서 나왔나"를 영영 답할 수 없다. */
    const entry = deductEntry();
    delete entry.lessonId;
    await assertFails(setDoc(ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-no-lesson"), entry));
  });

  test("a deduction cannot add sessions", async () => {
    for (const delta of [1, 0]) {
      await assertFails(
        setDoc(ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-wrong-delta"), deductEntry({ delta })),
        String(delta),
      );
    }
  });

  test("a deduction carries the price it was taught at", async () => {
    for (const missing of ["category", "unitPrice", "instructorId"]) {
      const entry = deductEntry();
      delete entry[missing];
      await assertFails(setDoc(ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-bare"), entry), missing);
    }
  });

  test("nobody deducts from another organization's pass", async () => {
    await assertFails(setDoc(
      ledgerDocOf(users.outsider, ORG_B, PASS_B, "entry-crossing"),
      deductEntry({ organizationId: ORG_B, passId: PASS_B }),
    ));
    // 같은 사람이 남의 조직 경로로 자기 조직 본문을 밀어 넣는 것도 막힌다.
    await assertFails(setDoc(
      ledgerDocOf(users.instructor, ORG_B, PASS_B, "entry-smuggled"),
      deductEntry({ passId: PASS_B }),
    ));
  });

  test("a deduction cannot be filed under someone else's name", async () => {
    await assertFails(setDoc(
      ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-forged"),
      deductEntry({ createdBy: users.owner }),
    ));
  });

  test("a lesson older than the backdating window is refused", async () => {
    // 강사가 그날 밤에 몰아 누르는 것은 허용하고, 지난달 소급은 막는다.
    await assertFails(setDoc(
      ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-old"),
      deductEntry({ occurredAt: Timestamp.fromDate(new Date(Date.now() - 15 * 24 * 60 * 60 * 1000)) }), // 창 14일 (2026-11-19)
    ));
  });

  test("whoever teaches may spend one session", async () => {
    for (const role of ["owner", "manager", "instructor"]) {
      await assertSucceeds(
        updateDoc(passDocOf(users[role], ORG_A, PASS_A), { remainingCount: 19 }),
        role,
      );
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await updateDoc(doc(context.firestore(), "organizations", ORG_A, "passes", PASS_A), { remainingCount: 20 });
      });
    }
  });

  test("the remaining count never travels back upwards", async () => {
    /* 여기서 늘릴 수 있으면 누구든 회원이 사지 않은 수업을 스스로 줄 수 있고,
       그것을 반증할 원장은 append-only 라 고칠 수 없다. */
    for (const bad of [21, 20, 18, -1, "19"]) {
      await assertFails(
        updateDoc(passDocOf(users.instructor, ORG_A, PASS_A), { remainingCount: bad }),
        String(bad),
      );
    }
  });

  test("an atomic decrement is seen by the rule as one step down", async () => {
    // increment(-1) 은 잠금 없이 줄인다. 규칙이 계산된 값을 보는지 확인한다.
    await assertSucceeds(updateDoc(passDocOf(users.instructor, ORG_A, PASS_A), { remainingCount: increment(-1) }));
    await assertFails(updateDoc(passDocOf(users.instructor, ORG_A, PASS_A), { remainingCount: increment(-2) }));
    await assertFails(updateDoc(passDocOf(users.instructor, ORG_A, PASS_A), { remainingCount: increment(1) }));
  });

  test("attendance touches the remaining count and the service counter, nothing else", async () => {
    await assertFails(updateDoc(passDocOf(users.instructor, ORG_A, PASS_A), {
      remainingCount: 19, contractPrice: 1,
    }));
    await assertFails(updateDoc(passDocOf(users.instructor, ORG_A, PASS_A), {
      remainingCount: 19, instructorId: users.staff,
    }));
  });

  test("a service session moves its counter in the same write as the deduction", async () => {
    /* 센터가 급여를 주는 서비스는 회원권당 1회분뿐이고, 이 숫자가 다음 서비스
       회차의 단가를 가른다. 차감과 갈라져 저장되면 한 번 더 급여가 나간다. */
    await assertSucceeds(updateDoc(passDocOf(users.instructor, ORG_A, PASS_A), {
      remainingCount: increment(-1), serviceUsed: increment(1),
    }));
  });

  test("the service counter only ever goes up by one, and never alone", async () => {
    const refused = [
      { label: "두 칸", data: { remainingCount: increment(-1), serviceUsed: increment(2) } },
      { label: "되돌리기", data: { remainingCount: increment(-1), serviceUsed: increment(-1) } },
      { label: "문자열", data: { remainingCount: increment(-1), serviceUsed: "1" } },
      // 차감 없이 카운터만 올리면 그 회원권의 남은 서비스 1회분이 조용히 사라진다.
      { label: "차감 없이", data: { serviceUsed: increment(1) } },
    ];
    for (const item of refused) {
      await assertFails(updateDoc(passDocOf(users.instructor, ORG_A, PASS_A), item.data), item.label);
    }
  });

  test("a pass from before the counter existed still spends its first service session", async () => {
    /* 이 필드가 없는 회원권이 이미 있다. 없던 자리에서 올리면 1 이어야 하고,
       그러지 않으면 옛 회원권의 출석 체크가 통째로 거부된다. */
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const reference = doc(context.firestore(), "organizations", ORG_A, "passes", "pass-before-counter");
      await setDoc(reference, passFixture(ORG_A, "pass-before-counter"));
      await updateDoc(reference, { serviceUsed: deleteField() });
    });
    await assertSucceeds(updateDoc(passDocOf(users.instructor, ORG_A, "pass-before-counter"), {
      remainingCount: increment(-1), serviceUsed: increment(1),
    }));
  });

  test("only the owner undoes a deduction, and only once", async () => {
    /* 강사와 매니저가 스스로 되돌릴 수 있으면 기록의 의미가 없다 -- 잘못 누른
       사람이 그것을 지울 수 있다는 뜻이기 때문이다. */
    const correctionOf = (userId, entryId) => ledgerDocOf(users[userId], ORG_A, PASS_A, `${entryId}_correction`);
    const correction = (overrides = {}) => ({
      organizationId: ORG_A,
      passId: PASS_A,
      clientId: "client-member",
      locationId: "location-a",
      type: "correction",
      delta: 1,
      category: "pt_1_1_new",
      unitPrice: 25000,
      correctsEntryId: "entry-issue",
      reason: "강사가 다른 회원을 눌렀습니다",
      instructorId: users.instructor,
      occurredAt: hoursAgo(1),
      createdAt: serverTimestamp(),
      createdBy: users.owner,
      ...overrides,
    });

    await assertSucceeds(setDoc(correctionOf("owner", "entry-issue"), correction()));
    // 같은 자리로 두 번째가 오고, 원장의 update 금지가 막는다.
    await assertFails(setDoc(correctionOf("owner", "entry-issue"), correction()));

    for (const role of ["manager", "instructor", "staff"]) {
      await assertFails(setDoc(correctionOf(role, `entry-by-${role}`), correction({
        correctsEntryId: `entry-by-${role}`, createdBy: users[role],
      })), role);
    }
  });

  test("a correction has to point at what it undoes, and say why", async () => {
    const correction = (overrides = {}) => ({
      organizationId: ORG_A,
      passId: PASS_A,
      clientId: "client-member",
      locationId: "location-a",
      type: "correction",
      delta: 1,
      category: "pt_1_1_new",
      unitPrice: 25000,
      correctsEntryId: "entry-target",
      reason: "잘못 눌렀습니다",
      instructorId: users.instructor,
      occurredAt: hoursAgo(1),
      createdAt: serverTimestamp(),
      createdBy: users.owner,
      ...overrides,
    });
    const at = (entryId) => ledgerDocOf(users.owner, ORG_A, PASS_A, entryId);

    // 문서 id 가 대상을 가리켜야 한다. 그 규칙이 두 번 보정을 막는 장치다.
    await assertFails(setDoc(at("somewhere-else"), correction()));
    // 정확히 한 회차만 되돌린다.
    await assertFails(setDoc(at("entry-target_correction"), correction({ delta: 2 })));
    await assertFails(setDoc(at("entry-target_correction"), correction({ delta: -1 })));
    // 사유가 없으면 반년 뒤 되돌린 것 자체가 실수인지 알 수 없다.
    const noReason = correction();
    delete noReason.reason;
    await assertFails(setDoc(at("entry-target_correction"), noReason));
    await assertFails(setDoc(at("entry-target_correction"), correction({ reason: "" })));
    await assertFails(setDoc(at("entry-target_correction"), correction({ reason: "가".repeat(201) })));
    // 단가와 카테고리가 있어야 급여에서 그 회차가 정확히 상쇄된다.
    const noPrice = correction();
    delete noPrice.unitPrice;
    await assertFails(setDoc(at("entry-target_correction"), noPrice));

    await assertSucceeds(setDoc(at("entry-target_correction"), correction()));
  });

  test("a cancellation collects exactly what the pass had left", async () => {
    /* 남은 회차는 회원권이 들고 있다. caller 에게 물으면 숫자를 지어낼 수 있고,
       그러면 원장의 합과 잔여 횟수가 어긋난다 -- 그 어긋남은 고칠 수 없다. */
    const cancel = (overrides = {}) => ({
      organizationId: ORG_A,
      passId: PASS_A,
      clientId: "client-member",
      locationId: "location-a",
      type: "cancel",
      delta: -20,
      reason: "잘못 발급했습니다",
      occurredAt: hoursAgo(1),
      createdAt: serverTimestamp(),
      createdBy: users.owner,
      ...overrides,
    });
    const at = (userId, entryId) => ledgerDocOf(users[userId], ORG_A, PASS_A, entryId);

    await assertFails(setDoc(at("owner", "c-wrong"), cancel({ delta: -19 })));
    await assertFails(setDoc(at("owner", "c-positive"), cancel({ delta: 20 })));
    // 취소는 돈이 오가지 않는다. 지어낸 단가가 급여에 묶여 들어가면 안 된다.
    await assertFails(setDoc(at("owner", "c-priced"), cancel({ category: "pt_1_1_new", unitPrice: 25000 })));
    await assertFails(setDoc(at("instructor", "c-by-instructor"), cancel({ createdBy: users.instructor })));

    await assertSucceeds(setDoc(at("owner", "c-ok"), cancel()));
  });

  /* ── FC매니저의 취소 창 (2026-10-26 대표 결정) ─────────────────────────
     **갓 발급하고 한 회차도 안 쓴 것만.** 자기가 방금 잘못 발급한 것을
     되무르는 자리다 -- 어제 판 것이나 쓰던 것을 지우는 길이 아니다.

     조건이 둘이라 각각을 따로 재야 한다. 하나로 묶어 "거부된다" 만 보면,
     나중에 한쪽이 느슨해져도 다른 쪽이 가려 준다. */
  test("FC매니저는 갓 발급하고 안 쓴 회원권만 취소한다", async () => {
    const cancelOf = (passId, delta) => ({
      organizationId: ORG_A, passId, clientId: "client-member", locationId: "location-a",
      type: "cancel", delta, reason: "잘못 발급했습니다",
      occurredAt: hoursAgo(1), createdAt: serverTimestamp(), createdBy: users.manager,
    });
    const at = (passId, entryId) => ledgerDocOf(users.manager, ORG_A, passId, entryId);

    // 어제 발급 -- 창 밖이다.
    await assertFails(setDoc(at("pass-stale", "mc-stale"), cancelOf("pass-stale", -20)));
    // 한 회차 썼다 -- 잔여가 총회차와 다르다.
    await assertFails(setDoc(at("pass-used", "mc-used"), cancelOf("pass-used", -19)));
    // 갓 발급하고 안 썼다 -- 통과한다.
    await assertSucceeds(setDoc(at(PASS_A, "mc-fresh"), cancelOf(PASS_A, -20)));
  });

  test("FC매니저의 취소도 사유가 없으면 거부된다", async () => {
    await assertFails(setDoc(ledgerDocOf(users.manager, ORG_A, PASS_A, "mc-noreason"), {
      organizationId: ORG_A, passId: PASS_A, clientId: "client-member", locationId: "location-a",
      type: "cancel", delta: -20, reason: "",
      occurredAt: hoursAgo(1), createdAt: serverTimestamp(), createdBy: users.manager,
    }));
  });

  test("the phone number cannot be changed from the app, by anyone", async () => {
    /* 번호는 회원의 정체다. 바꾸는 일에는 중복 쿼리와 이전 번호 기록과 연결
       해제가 함께 따라오고, 규칙은 셋 다 못 한다 -- 그래서 문은 callable
       하나이고 여기는 잠긴다. */
    const at = (userId) => doc(dbFor(users[userId]), "organizations", ORG_A, "clients", "client-member");

    for (const role of ["owner", "manager", "instructor", "staff"]) {
      await assertFails(setDoc(at(role), { phone: "01099998888" }, { merge: true }), role);
      await assertFails(setDoc(at(role), { previousPhones: ["01012345678"] }, { merge: true }), role);
    }

    /* 같은 번호를 다시 보내는 것은 통과한다. 기기 명부가 옛 철자를 들고
       있어도 다른 칸을 고치는 일이 막히지 않아야 한다. */
    await assertSucceeds(setDoc(at("instructor"), {
      phone: "01012345678", name: "김하나 (수정)",
    }, { merge: true }));

    // 번호를 빼고 다른 칸만 고치는 것도 통과한다. 강사가 메모를 고치는 길이다.
    await assertSucceeds(setDoc(at("instructor"), { name: "김하나" }, { merge: true }));
  });

  test("the review-demo flag cannot be set from the app", async () => {
    /* 이 표시 하나로 그 회원이 급여·발급 내역·매출에서 전부 빠진다. 앱에서
       켤 수 있으면 **실적을 숨기는 버튼**이 된다 -- 켜는 것은 콘솔에서
       대표가 직접 한다. */
    const at = (userId) => doc(dbFor(users[userId]), "organizations", ORG_A, "clients", "client-member");
    for (const role of ["owner", "manager", "instructor", "staff"]) {
      await assertFails(setDoc(at(role), { reviewDemo: true }, { merge: true }), role);
      await assertFails(setDoc(at(role), { reviewDemo: false }, { merge: true }), role);
    }
  });

  test("the instructor list on a client cannot be written from the app", async () => {
    /* 이 배열이 곧 "누가 이 회원을 볼 수 있는가" 다. 앱에서 쓸 수 있으면
       강사가 자기 uid 를 적어 넣어 센터 전체를 여는 한 줄이 된다.
       채우는 것은 트리거(Admin SDK)뿐이다. */
    const at = (userId) => doc(dbFor(users[userId]), "organizations", ORG_A, "clients", "client-member");
    for (const role of ["owner", "manager", "instructor", "staff"]) {
      await assertFails(setDoc(at(role), { instructorIds: [users[role]] }, { merge: true }), role);
      await assertFails(setDoc(at(role), { instructorIds: [] }, { merge: true }), role);
    }

    // 다른 칸만 고치는 것은 그대로 통과한다. 강사가 메모를 고치는 길이다.
    await assertSucceeds(setDoc(at("instructor"), { name: "김하나" }, { merge: true }));
  });
  test("a new client cannot be born as a review demo", async () => {
    // 만들 때 열어 두면 고칠 때 막는 것이 무의미하다.
    const born = (extra) => setDoc(
      doc(dbFor(users.owner), "organizations", ORG_A, "clients", "client-new"),
      {
        organizationId: ORG_A, name: "새 회원", phone: "01077778888",
        locationId: "location-a", status: "active",
        createdAt: serverTimestamp(), createdBy: users.owner, ...extra,
      },
    );
    await assertFails(born({ reviewDemo: true }));
    await assertFails(born({ previousPhones: ["01011112222"] }));
    // 담당 강사 목록도 만들 때 넣을 수 없다. 여기를 열면 위의 immutable 이 무의미하다.
    await assertFails(born({ instructorIds: [users.instructor] }));
    await assertSucceeds(born({}));
  });

  test("a differently spelled but identical number goes through", async () => {
    /* 스토어에 나가 있는 앱(AAB 57)은 수정 때 phone 을 함께 보내고, 기기
       명부의 철자는 저장된 값과 다를 수 있다. 값으로 막으면 그 수정이 통째로
       거부되는데, 코디네이터가 그 실패를 삼켜 강사에게는 저장된 것으로
       보인다 -- 그래서 숫자로 막는다.

       진짜 변경은 그대로 막힌다. 바꾸는 길은 callable 하나뿐이다. */
    const at = (userId) => doc(dbFor(users[userId]), "organizations", ORG_A, "clients", "client-member");

    // 저장된 값은 01012345678 이다. 하이픈을 섞어 보내도 같은 번호다.
    await assertSucceeds(setDoc(at("instructor"), {
      phone: "010-1234-5678", name: "김하나 (하이픈)",
    }, { merge: true }));
    await assertSucceeds(setDoc(at("instructor"), {
      phone: "010 1234 5678", name: "김하나 (공백)",
    }, { merge: true }));

    /* 저장값 쪽이 하이픈이어도 마찬가지다 -- 정규화 구멍으로 이미 그렇게
       저장된 회원이 있다. 방금 하이픈으로 덮였으니 이제 숫자만으로 보내 본다. */
    await assertSucceeds(setDoc(at("instructor"), {
      phone: "01012345678", name: "김하나",
    }, { merge: true }));

    // 숫자가 다르면 그대로 거부다.
    await assertFails(setDoc(at("instructor"), { phone: "01099998888" }, { merge: true }));
    await assertFails(setDoc(at("owner"), { phone: "010-9999-8888" }, { merge: true }));
    // 자릿수만 달라도 다른 번호다.
    await assertFails(setDoc(at("owner"), { phone: "0101234567" }, { merge: true }));
  });

  test("a handover says where the sessions went, and only the owner may send them", async () => {
    /* 회원권 양도. 회차가 나가는 항목이지만 차감이 아니다 -- 수업이 일어나지
       않았으므로 급여가 나가지 않고, 그래서 단가와 카테고리에 넣을 참값이
       없다. 어디로 갔는지가 없으면 회차가 줄어든 사실만 남는다. */
    const handover = (overrides = {}) => ({
      organizationId: ORG_A,
      passId: PASS_A,
      clientId: "client-member",
      locationId: "location-a",
      type: "handover",
      delta: -5,
      toPassId: "pass-new",
      toClientId: "client-other",
      instructorId: users.instructor,
      occurredAt: hoursAgo(1),
      createdAt: serverTimestamp(),
      createdBy: users.owner,
      ...overrides,
    });
    const at = (userId, entryId) => ledgerDocOf(users[userId], ORG_A, PASS_A, entryId);

    // 어디로 갔는지가 반드시 있어야 한다.
    const noTarget = handover();
    delete noTarget.toPassId;
    await assertFails(setDoc(at("owner", "h-no-target"), noTarget));
    const noClient = handover();
    delete noClient.toClientId;
    await assertFails(setDoc(at("owner", "h-no-client"), noClient));
    await assertFails(setDoc(at("owner", "h-empty-target"), handover({ toPassId: "" })));

    // 자기 자신에게 넘기는 것은 양도가 아니다.
    await assertFails(setDoc(at("owner", "h-self"), handover({ toClientId: "client-member" })));
    await assertFails(setDoc(at("owner", "h-same-pass"), handover({ toPassId: PASS_A })));

    // 남은 회차보다 많이 나갈 수 없고, 양수일 수도 없다.
    await assertFails(setDoc(at("owner", "h-too-many"), handover({ delta: -21 })));
    await assertFails(setDoc(at("owner", "h-positive"), handover({ delta: 5 })));
    await assertFails(setDoc(at("owner", "h-zero"), handover({ delta: 0 })));

    // 돈이 오가지 않는다. 지어낸 단가가 급여에 묶여 들어가면 안 된다.
    await assertFails(setDoc(at("owner", "h-priced"), handover({ category: "pt_1_1_new", unitPrice: 25000 })));
    await assertFails(setDoc(at("owner", "h-lesson"), handover({ lessonId: "lesson-1" })));
    await assertFails(setDoc(at("owner", "h-reason"), handover({ reason: "그냥" })));

    /* 회원 사이에 돈이 오가는 일이라 대표만 한다 -- 차감 보정·취소와 같은
       선이다. 매니저가 회차를 옮길 수 있으면 급여가 스스로 움직인다. */
    await assertFails(setDoc(at("manager", "h-by-manager"), handover({ createdBy: users.manager })));
    await assertFails(setDoc(at("instructor", "h-by-instructor"), handover({ createdBy: users.instructor })));

    await assertSucceeds(setDoc(at("owner", "h-ok"), handover()));
  });

  test("an ordinary entry has no room for a reason it does not need", async () => {
    // 자유 문장은 열어 둔 만큼 들어온다. 되돌리는 항목에만 칸이 있다.
    await assertFails(setDoc(
      ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-with-reason"),
      deductEntry({ reason: "그냥" }),
    ));
    await assertFails(setDoc(
      ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-with-target"),
      deductEntry({ correctsEntryId: "entry-issue" }),
    ));
  });

  test("a correction is no more editable than what it corrects", async () => {
    await assertSucceeds(setDoc(
      ledgerDocOf(users.owner, ORG_A, PASS_A, "entry-fix_correction"),
      {
        organizationId: ORG_A, passId: PASS_A, clientId: "client-member", locationId: "location-a",
        type: "correction", delta: 1, category: "pt_1_1_new", unitPrice: 25000,
        correctsEntryId: "entry-fix", reason: "잘못 눌렀습니다", instructorId: users.instructor,
        occurredAt: hoursAgo(1), createdAt: serverTimestamp(), createdBy: users.owner,
      },
    ));
    for (const role of ["owner", "manager", "instructor"]) {
      await assertFails(updateDoc(ledgerDocOf(users[role], ORG_A, PASS_A, "entry-fix_correction"), { delta: 9 }));
      await assertFails(deleteDoc(ledgerDocOf(users[role], ORG_A, PASS_A, "entry-fix_correction")));
    }
  });

  /* ── 옛 빌드 차단 (꺼져 있다) ───────────────────────────────────────────
     차감 단가도 누적 증가도 전부 기기에서 돈다. 규칙은 금액이 맞는지 따질 수
     없으므로, 업데이트하지 않은 폰은 **옛 규칙으로 계산한 차감을 그대로
     원장에 박는다** -- 원장은 append-only 다.

     장치는 들어왔지만 `minimumLedgerBuild()` 가 0 이라 **아무도 막히지
     않는다.** 강사 전원이 새 빌드를 받은 것을 확인한 뒤 그 숫자를 올린다.

     여기서는 꺼져 있다는 것만 못 박는다. 켠 상태의 동작은 규칙 파일을 고쳐야
     확인할 수 있고, 그 확인은 켜는 날 그 PR 에서 한다. */

  test("the build gate is off, so every current build still writes", async () => {
    /* 켜진 채로 들어가면 그 순간 센터 전체의 수업 확정이 멈춘다 -- 화면에는
       permission-denied 한 줄뿐이라 아무도 원인을 짚지 못한다. 2026-10-12 에
       그 모양을 한 번 겪었다. */
    const source = await readFile(new URL("../../firestore.foundation.rules", import.meta.url), "utf8");
    assert.match(source, /function minimumLedgerBuild\(\) \{\s*return 0;/,
      "최소 빌드는 0(꺼짐)으로 들어간다");

    // 앱 버전을 한 번도 안 적은 강사도 지금은 차감할 수 있다.
    await assertSucceeds(setDoc(
      ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-no-build"),
      deductEntry(),
    ));
  });

  test("the gate hangs on the field the app already writes", async () => {
    /* 새 칸을 만들지 않는다. memberships 가 빌드 62 부터 appBuild 를 들고
       있고, 원장 규칙은 **그 문서를 이미 읽는다** (actorRole 대조) -- 문서
       읽기가 늘지 않는다는 뜻이다.

       숫자로 비교한다. 문자열로 두면 "9" > "10" 이다. */
    const source = await readFile(new URL("../../firestore.foundation.rules", import.meta.url), "utf8");
    assert.match(source, /appBuild.*matches\("\^\[0-9\]\+\$"\)/s, "숫자인지 먼저 본다");
    assert.match(source, /int\(membership\(organizationId\)\.data\.appBuild\)/, "숫자로 비교한다");
    /* 차감에만 건다. 발급·양도·보정까지 막으면 켜는 날 센터가 통째로 멈춘다. */
    assert.match(source, /request\.resource\.data\.type != "deduct" \|\| appBuildAllowed/);
  });

  test("a deduction says which rule decided its price", async () => {
    /* 나중에 다시 계산할 수 없다 -- 그때의 누적 횟수는 계속 올라가 사라지고,
       부원장 지정과 서비스 사용 수도 그 뒤로 움직인다. */
    await assertSucceeds(setDoc(
      ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-with-rule"),
      deductEntry({ rule: "new_to_instructor" }),
    ));
    // 판정 엔진이 돌려줄 수 없는 값은 들어가지 않는다.
    await assertFails(setDoc(
      ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-made-up-rule"),
      deductEntry({ rule: "because_i_said_so" }),
    ));
    // 이 필드가 생기기 전 항목에는 없다. 없는 것은 거부하지 않는다.
    await assertSucceeds(setDoc(
      ledgerDocOf(users.instructor, ORG_A, PASS_A, "entry-without-rule"),
      deductEntry(),
    ));
  });

  test("every rule the pricing engine can return is accepted", async () => {
    /* **이 목록은 차감을 막는 목록이다.** 규칙이 rule 값을 리터럴로 들고
       있는데 import 을 할 수 없어서, 판정을 늘릴 때 한쪽만 늘어난다.

       2026-10-12 에 그 일이 났다. 목록은 2026-10-04 에 그때 있던 다섯으로
       적힌 뒤 한 번도 안 늘었고, 그 뒤로 판정이 넷 늘었다 -- service_first ·
       diosa_fixed · duet_event_fixed · senior_title_event. **점장·팀장은
       1:1 재등록(이벤트) 수업을 한 건도 확정할 수 없었다** (그 조합만
       senior_title_event 가 이긴다). 화면에는 permission-denied 한 줄로만
       도착해서, 같은 회원권을 일반 강사가 하면 되는 이유를 아무도 짚지
       못했다. payCategories() 와 똑같은 모양의 사고다 (2026-10-10).

       그래서 **목록을 베껴 적지 않고 PRICING_RULE 로 직접 돈다.** 여기 적은
       literal 은 규칙 파일과 함께 썩을 수 있지만, 앱 상수는 그럴 수 없다. */
    const values = Object.values(PRICING_RULE);
    /* 2026-11-28: service_paid (등록 횟수별 서비스) 가 늘어 10. */
    assert.equal(values.length, 10, "판정이 늘었으면 규칙 목록도 늘려야 한다");
    for (const rule of values) {
      await assertSucceeds(setDoc(
        ledgerDocOf(users.instructor, ORG_A, PASS_A, `entry-rule-${rule}`),
        deductEntry({ rule }),
      ), rule);
    }
  });

  test("the four combinations that were refused on 2026-10-12 go through", async () => {
    /* 값 하나씩이 아니라 **실제로 올라가는 조합**으로 다시 본다. 규칙은
       category 와 rule 을 따로 보므로, 둘 다 맞아야 수업이 확정된다.

       아래 넷이 그날 거부된 전부다. 앞의 셋은 강사를 가리지 않았고, 마지막
       하나만 직급을 탔다 -- 그래서 "일반 강사는 되는데 점장은 안 된다" 로
       보였다. */
    const cases = [
      // 서비스 회차. 회원권마다 첫 한 번은 센터가 낸다 -- 그 한 건이 막혔다.
      { name: "서비스 첫 회차", category: "service", rule: PRICING_RULE.SERVICE_FIRST, unitPrice: 20000 },
      // 디오사 관리 수업 A·B. 표값 고정이라 누가 해도 같은 판정이다.
      { name: "디오사 A", category: "diosa_a", rule: PRICING_RULE.DIOSA_FIXED, unitPrice: 20000 },
      // 2:1 재등록(이벤트). 역시 표값 고정이다.
      { name: "2:1 이벤트", category: "pt_2_1_repurchase_event", rule: PRICING_RULE.DUET_EVENT_FIXED, unitPrice: 32000 },
      /* 점장·팀장의 1:1 재등록(이벤트) 31,000. **이 조합만 직급을 탄다** --
         같은 회원권을 일반 강사가 하면 base_category 로 떨어져 통과했고,
         그것이 "일반 강사는 정상" 의 정체다. */
      { name: "점장·팀장 1:1 재등록(이벤트)", category: "pt_1_1_repurchase_event", rule: PRICING_RULE.SENIOR_TITLE_EVENT, unitPrice: 31000 },
    ];
    for (const item of cases) {
      await assertSucceeds(setDoc(
        ledgerDocOf(users.instructor, ORG_A, PASS_A, `entry-combo-${item.rule}-${item.category}`),
        deductEntry({ category: item.category, rule: item.rule, unitPrice: item.unitPrice }),
      ), item.name);
    }
  });

  test("staff and outsiders do not spend sessions", async () => {
    // 데스크 직원은 수업을 하지 않는다.
    await assertFails(updateDoc(passDocOf(users.staff, ORG_A, PASS_A), { remainingCount: 19 }));
    await assertFails(updateDoc(passDocOf(users.outsider, ORG_A, PASS_A), { remainingCount: 19 }));
  });

  test("the lesson a deduction points at can be created by whoever taught it", async () => {
    /* 확정의 배치 그대로 -- 수업 문서와 참석 문서가 한 배치다 (스토어 1.1.43 모양).
       2026-10-31 부터 "완료" 수업 문서는 혼자서는 만들 수 없다: 실제 차감 없이 완료로
       바꾸는 길이 되기 때문이다. */
    const db = dbFor(users.instructor);
    const lessonBody = {
      organizationId: ORG_A, lessonId: "lesson-attendance", clientId: "client-member",
      locationId: "location-a", instructorId: users.instructor,
      startsAt: hoursAgo(2), status: "completed",
      createdAt: serverTimestamp(), createdBy: users.instructor,
    };
    await assertFails(setDoc(doc(db, "organizations", ORG_A, COLLECTIONS.LESSONS, "lesson-attendance"), lessonBody));
    const batch = writeBatch(db);
    batch.set(doc(db, "organizations", ORG_A, COLLECTIONS.LESSONS, "lesson-attendance"), lessonBody);
    batch.set(doc(db, "organizations", ORG_A, COLLECTIONS.LESSONS, "lesson-attendance", COLLECTIONS.PARTICIPANTS, "client-member"), {
      organizationId: ORG_A, lessonId: "lesson-attendance",
      clientId: "client-member", attendanceStatus: "attended",
    });
    await assertSucceeds(batch.commit());
  });

  test("a pass is issued with the base its deductions will start from", async () => {
    /* 판정 4 가 읽을 값이다. 없으면 차감 시점에 표를 다시 보게 되고, 그 사이
       바뀐 단가가 지난 회원권에 소급된다. 실제 단가가 아니라는 것은
       deduction-pricing.js 가 말한다 -- 앞의 세 판정이 먼저 걸리면 쓰이지 않는다. */
    await assertFails(setDoc(
      passDocOf(users.owner, ORG_A, "pass-no-price"),
      dropField(passFixture(ORG_A, "pass-no-price"), "baseUnitPrice"),
    ));
    await assertFails(setDoc(
      passDocOf(users.owner, ORG_A, "pass-string-price"),
      passFixture(ORG_A, "pass-string-price", { baseUnitPrice: "25000" }),
    ));
    await assertSucceeds(setDoc(
      passDocOf(users.owner, ORG_A, "pass-priced"),
      passFixture(ORG_A, "pass-priced"),
    ));
  });
});

/* 강사 급여 화면은 원장을 collectionGroup 으로 가로질러 읽는다. 회원권마다
   하위 컬렉션이라 회원권을 하나씩 도는 방식은 센터 규모만큼 읽기가 늘어난다.

   그룹 쿼리는 중첩 경로의 규칙에 닿지 않으므로 match /{path=**}/ledger 가
   따로 있다. 그 문이 중첩 규칙보다 넓어지지 않았는지를 여기서 고정한다. */
describe("reading the ledger across passes", () => {
  const ledgerGroup = (userId) => collectionGroup(dbFor(userId), COLLECTIONS.LEDGER);
  const myDeductions = (userId, organizationId, instructorId) => query(
    ledgerGroup(userId),
    where("organizationId", "==", organizationId),
    where("instructorId", "==", instructorId),
    where("type", "==", "deduct"),
  );

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(
        doc(db, "organizations", ORG_A, "passes", PASS_A, "ledger", "entry-mine"),
        ledgerFixture(ORG_A, PASS_A, { instructorId: users.instructor }),
      );
      await setDoc(
        doc(db, "organizations", ORG_A, "passes", PASS_A, "ledger", "entry-theirs"),
        ledgerFixture(ORG_A, PASS_A, { instructorId: users.manager }),
      );
    });
  });

  test("an instructor reads their own month across every pass", async () => {
    const snapshot = await assertSucceeds(getDocs(myDeductions(users.instructor, ORG_A, users.instructor)));
    assert.ok(snapshot.size >= 1);
    for (const entry of snapshot.docs) {
      assert.equal(entry.data().instructorId, users.instructor);
    }
  });

  test("an instructor who swapped accounts reads the old account's month too", async () => {
    /* 2026-11-19 장유점: 계정을 교체한 강사의 내 급여가 permission-denied 로 통째로 막혔다.
       옛 uid 는 교체 함수만 소속 문서에 적는다. */
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.instructor}`), { previousUids: ["instructor-old-uid"] }, { merge: true });
      await setDoc(
        doc(db, "organizations", ORG_A, "passes", PASS_A, "ledger", "entry-old-account"),
        ledgerFixture(ORG_A, PASS_A, { instructorId: "instructor-old-uid" }),
      );
    });
    const snapshot = await assertSucceeds(getDocs(myDeductions(users.instructor, ORG_A, "instructor-old-uid")));
    assert.equal(snapshot.size, 1);
    // 옛 uid 가 열렸다고 남의 것까지 열리지는 않는다.
    await assertFails(getDocs(myDeductions(users.instructor, ORG_A, users.manager)));
    // 옛 uid 를 소속 문서에 갖지 않은 강사에게는 그대로 닫혀 있다.
    await assertFails(getDocs(myDeductions(users.staff, ORG_A, "instructor-old-uid")));
  });

  test("an instructor cannot write previousUids onto their own membership", async () => {
    await assertFails(updateDoc(doc(dbFor(users.instructor), "memberships", `${ORG_A}_${users.instructor}`), {
      previousUids: [users.manager],
    }));
  });

  test("an instructor cannot read another instructor's month", async () => {
    // 본인 것만 본다는 것을 화면이 아니라 서버가 지킨다.
    await assertFails(getDocs(myDeductions(users.instructor, ORG_A, users.manager)));
  });

  test("an unfiltered group query is refused", async () => {
    /* organizationId 를 걸지 않으면 규칙이 평가할 것이 없어 쿼리 전체가 거부된다 --
       규칙 파일 머리말의 B 항목이 그 이야기다. */
    await assertFails(getDocs(ledgerGroup(users.instructor)));
    await assertFails(getDocs(query(ledgerGroup(users.instructor), where("type", "==", "deduct"))));
  });

  test("an owner and a manager read the whole organization", async () => {
    // 전 지점 급여 화면이 나중에 이 문으로 들어온다.
    for (const role of ["owner", "manager"]) {
      const snapshot = await assertSucceeds(getDocs(query(
        ledgerGroup(users[role]),
        where("organizationId", "==", ORG_A),
      )), role);
      assert.ok(snapshot.size >= 2, role);
    }
  });

  test("the owner reads the whole centre's month without naming an instructor", async () => {
    /* 월말 정산은 강사를 지정하지 않는다. 그룹 규칙은 "본인 항목이거나
       대표·매니저"인데, 앞 절의 resource.data.instructorId 는 쿼리가 그 필드를
       좁히지 않으면 평가할 것이 없다 -- 이 파일 머리말의 list 함정이다.

       대표의 쿼리가 실제로 통과하는지를 여기서 고정한다. 거부되면 정산 화면이
       빈 목록으로 보이고, 그 빈 목록은 "이달 수업이 없다"와 구별되지 않는다. */
    const monthly = (userId) => query(
      ledgerGroup(userId),
      where("organizationId", "==", ORG_A),
      where("type", "==", "deduct"),
      where("occurredAt", ">=", hoursAgo(24 * 30)),
      where("occurredAt", "<", hoursAgo(-1)),
    );
    await assertSucceeds(getDocs(monthly(users.owner)));
    await assertSucceeds(getDocs(monthly(users.manager)));

    /* 강사는 남의 급여를 보지 못한다. 자기 것을 볼 때는 instructorId 를 함께
       좁혀야 하고, 그것이 곧 "내 것만"의 증명이다. */
    await assertFails(getDocs(monthly(users.instructor)));
    await assertFails(getDocs(monthly(users.staff)));
    await assertFails(getDocs(monthly(users.outsider)));
    await assertSucceeds(getDocs(query(
      monthly(users.instructor),
      where("instructorId", "==", users.instructor),
    )));
  });

  test("another organization's ledger stays out of reach", async () => {
    await assertFails(getDocs(query(ledgerGroup(users.instructor), where("organizationId", "==", ORG_B))));
    await assertFails(getDocs(query(ledgerGroup(users.outsider), where("organizationId", "==", ORG_A))));
    await assertFails(getDocs(query(ledgerGroup(null), where("organizationId", "==", ORG_A))));
  });

  test("the group door writes nothing", async () => {
    // 원장은 append-only 이고, 그 입구는 회원권 경로 하나뿐이다.
    await assertFails(updateDoc(
      doc(dbFor(users.instructor), "organizations", ORG_A, COLLECTIONS.PASSES, PASS_A, COLLECTIONS.LEDGER, "entry-mine"),
      { unitPrice: 99000 },
    ));
    await assertFails(deleteDoc(
      doc(dbFor(users.owner), "organizations", ORG_A, COLLECTIONS.PASSES, PASS_A, COLLECTIONS.LEDGER, "entry-mine"),
    ));
  });

  test("reading one entry through its pass still works", async () => {
    // 그룹 규칙을 더하면서 기존 경로가 좁아지지 않았는지.
    await assertSucceeds(getDoc(
      doc(dbFor(users.staff), "organizations", ORG_A, COLLECTIONS.PASSES, PASS_A, COLLECTIONS.LEDGER, "entry-theirs"),
    ));
  });
});

/* 만료일과, 원장 항목이 누구의 것인지. 둘 다 이번에 더한 필드다. */
describe("what a pass and its ledger must say", () => {
  const passDocOf = (userId, passId) =>
    doc(dbFor(userId), "organizations", ORG_A, COLLECTIONS.PASSES, passId);
  const ledgerDocOf = (userId, passId, entryId) =>
    doc(dbFor(userId), "organizations", ORG_A, COLLECTIONS.PASSES, passId, COLLECTIONS.LEDGER, entryId);

  test("a pass has to carry the expiry from the contract", async () => {
    // 회원이 가장 자주 묻는 값이고 회원 앱에도 들어간다.
    await assertFails(setDoc(
      passDocOf(users.owner, "pass-no-expiry"),
      dropField(passFixture(ORG_A, "pass-no-expiry"), "expiresAt"),
    ));
    for (const bad of ["2027-03-31", 1790000000, null]) {
      await assertFails(setDoc(
        passDocOf(users.owner, "pass-bad-expiry"),
        passFixture(ORG_A, "pass-bad-expiry", { expiresAt: bad }),
      ), JSON.stringify(bad));
    }
    await assertSucceeds(setDoc(
      passDocOf(users.owner, "pass-with-expiry"),
      passFixture(ORG_A, "pass-with-expiry"),
    ));
  });

  test("a ledger entry names the client, checked against its own pass", async () => {
    /* 원장은 append-only 다. 여기 잘못 적힌 이름은 영영 고칠 수 없으므로
       호출자를 믿지 않고 회원권에서 확인한다. */
    await assertSucceeds(setDoc(
      ledgerDocOf(users.instructor, PASS_A, "entry-named"),
      ledgerFixture(ORG_A, PASS_A),
    ));
    await assertFails(setDoc(
      ledgerDocOf(users.instructor, PASS_A, "entry-wrong-client"),
      ledgerFixture(ORG_A, PASS_A, { clientId: "client-other" }),
    ));
    await assertFails(setDoc(
      ledgerDocOf(users.instructor, PASS_A, "entry-no-client"),
      dropField(ledgerFixture(ORG_A, PASS_A), "clientId"),
    ));
  });

  test("an issue and a transfer name the client too", async () => {
    await assertSucceeds(setDoc(ledgerDocOf(users.owner, PASS_A, "entry-issue-named"), {
      ...ledgerFixture(ORG_A, PASS_A, { type: "issue", delta: 20, createdBy: users.owner }),
    }));
    await assertFails(setDoc(ledgerDocOf(users.owner, PASS_A, "entry-transfer-unnamed"), {
      organizationId: ORG_A, passId: PASS_A, locationId: "location-a",
      type: "transfer", delta: 0,
      fromInstructorId: users.instructor, toInstructorId: users.staff,
      occurredAt: serverTimestamp(), createdAt: serverTimestamp(), createdBy: users.owner,
    }));
  });
});

/* 강사-회원 누적. 급여 판정이 "이 강사에게 이 회원 누적 20회 미만이면 신규
   단가"를 묻는 근거이고, 원장으로는 셀 수 없어 따로 쌓는 숫자다.

   여기서 임의의 값을 쓸 수 있으면 누구든 자기 단가를 내릴 수도 올릴 수도
   있고, 그것을 반증할 원장은 append-only 라 고칠 수 없다. */
describe("counting what an instructor has taught a client", () => {
  const PAIR = `${users.instructor}_client-member`;
  const totalDoc = (userId, pairId = PAIR) =>
    doc(dbFor(userId), "organizations", ORG_A, COLLECTIONS.INSTRUCTOR_CLIENT_TOTALS, pairId);
  const total = (overrides = {}) => ({
    organizationId: ORG_A,
    instructorId: users.instructor,
    clientId: "client-member",
    sessions: 1,
    ...overrides,
  });
  const seed = async (sessions) => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(), "organizations", ORG_A, "instructorClientTotals", PAIR),
        total({ sessions }),
      );
    });
  };

  test("the first lesson of a pair creates the count at one", async () => {
    for (const role of ["owner", "manager", "instructor"]) {
      await assertSucceeds(setDoc(totalDoc(users[role]), total()), role);
      await testEnv.clearFirestore();
      await seedAll();
    }
  });

  test("a first count of anything but one is refused", async () => {
    // 처음부터 큰 값을 넣을 수 있으면 신규 단가 구간을 건너뛸 수 있다.
    for (const sessions of [0, 2, 19, 99]) {
      await assertFails(setDoc(totalDoc(users.instructor), total({ sessions })), String(sessions));
    }
  });

  test("the owner may seed any count, for the october migration", async () => {
    // 엑셀에서 옮겨 온 누적을 심는다. 그 값을 아는 사람은 대표다.
    await assertSucceeds(setDoc(totalDoc(users.owner), total({ sessions: 99 })));
    await assertSucceeds(updateDoc(totalDoc(users.owner), { sessions: 7 }));
  });

  test("a count only ever climbs by one", async () => {
    await seed(19);
    await assertSucceeds(updateDoc(totalDoc(users.instructor), { sessions: 20 }));
    await seed(19);
    for (const bad of [21, 19, 18, 0, "20"]) {
      await assertFails(updateDoc(totalDoc(users.instructor), { sessions: bad }), String(bad));
    }
  });

  test("an atomic increment is seen by the rule as one step", async () => {
    await seed(19);
    await assertSucceeds(updateDoc(totalDoc(users.instructor), { sessions: increment(1) }));
    await seed(19);
    await assertFails(updateDoc(totalDoc(users.instructor), { sessions: increment(2) }));
    await assertFails(updateDoc(totalDoc(users.instructor), { sessions: increment(-1) }));
  });

  test("nothing else about the pair may change", async () => {
    await seed(5);
    for (const forbidden of [
      { instructorId: users.manager },
      { clientId: "client-other" },
      { organizationId: ORG_B },
      { sessions: 6, instructorId: users.manager },
    ]) {
      await assertFails(updateDoc(totalDoc(users.instructor), forbidden), JSON.stringify(forbidden));
    }
  });

  test("the document id has to be the pair it claims to be", async () => {
    // 한 쌍에 두 문서가 생기면 어느 쪽이 진짜 누적인지 알 수 없다.
    await assertFails(setDoc(totalDoc(users.instructor, "made-up-id"), total()));
    await assertFails(setDoc(
      totalDoc(users.instructor, `${users.manager}_client-member`),
      total(),
    ));
  });

  test("staff and outsiders do not touch the count", async () => {
    await assertFails(setDoc(totalDoc(users.staff), total()));
    await assertFails(setDoc(totalDoc(users.outsider), total()));
    await seed(5);
    await assertFails(updateDoc(totalDoc(users.staff), { sessions: 6 }));
    await assertFails(updateDoc(totalDoc(users.outsider), { sessions: 6 }));
  });

  test("the count is readable by the organization and nobody else", async () => {
    await seed(5);
    await assertSucceeds(getDoc(totalDoc(users.instructor)));
    await assertSucceeds(getDoc(totalDoc(users.staff)));
    await assertFails(getDoc(totalDoc(users.outsider)));
    await assertFails(getDoc(totalDoc(null)));
  });

  test("a count is never deleted", async () => {
    await seed(5);
    await assertFails(deleteDoc(totalDoc(users.owner)));
  });
});

/* 10월 이관이 실제로 쓰는 모양 그대로. 이 묶음이 통과하지 못하면 대표의 첫
   업로드가 통째로 거부되고, 그 사실은 이관 당일에야 드러난다.

   특히 회원권과 그 발급 항목은 한 배치로 나간다. 원장 규칙은 항목의 clientId 를
   상위 회원권에서 읽어 대조하는데, 그 회원권이 같은 배치 안에서 막 만들어진다.
   규칙의 get() 이 같은 배치의 쓰기를 보는지 아닌지는 문서가 아니라 여기가
   답한다. */
describe("the october migration writes what the rules accept", () => {
  beforeEach(seedAll);

  const CSV_CLIENT = "csv_01012345678";
  const CSV_PASS = `csv_${CSV_CLIENT}_2`;

  const migratedClient = () => ({
    organizationId: ORG_A,
    name: "김하나",
    phone: "01012345678",
    locationId: "location-a",
    status: CLIENT_STATUS.ACTIVE,
    createdBy: users.owner,
    createdAt: serverTimestamp(),
  });

  const migratedPass = () => passFixture(ORG_A, CSV_PASS, {
    clientId: CSV_CLIENT,
    purchaseRound: 2,
    // 9월 말 기준으로 남은 회차. 이미 진행한 회차는 옛 엑셀에 남는다.
    remainingCount: 8,
    serviceSessions: 2,
    category: "pt_1_1_repurchase_event",
    baseUnitPrice: 30000,
    createdBy: users.owner,
  });

  const migratedIssueEntry = () => ({
    organizationId: ORG_A,
    passId: CSV_PASS,
    clientId: CSV_CLIENT,
    locationId: "location-a",
    type: "issue",
    delta: 8,
    category: "pt_1_1_repurchase_event",
    // 이관 항목은 지난 급여를 만들지 않는다. 계산은 앞으로의 차감부터다.
    unitPrice: 0,
    instructorId: users.instructor,
    occurredAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    createdBy: users.owner,
  });

  const migratedTotal = () => ({
    organizationId: ORG_A,
    instructorId: users.instructor,
    clientId: CSV_CLIENT,
    sessions: 35,
  });

  test("the owner creates a client out of a spreadsheet row", async () => {
    const db = dbFor(users.owner);
    await assertSucceeds(setDoc(doc(db, "organizations", ORG_A, "clients", CSV_CLIENT), migratedClient()));
  });

  test("the rules do not make the second upload safe — the repository has to", async () => {
    /* 같은 id 로 다시 쓰는 것은 create 가 아니라 update 다. 대표는 자기 센터의
       회원을 고칠 수 있는 사람이므로 규칙은 이것을 통과시킨다. 통과한다는 사실을
       여기에 못박아 둔다 -- migration-repository 가 쓰기 전에 있는지 확인하는
       이유가 이것이고, 누군가 그 확인을 "규칙이 막아 준다"며 지우면 두 번째
       업로드가 앱에서 고친 이름을 되돌린다. */
    const db = dbFor(users.owner);
    await assertSucceeds(setDoc(doc(db, "organizations", ORG_A, "clients", CSV_CLIENT), migratedClient()));
    await assertSucceeds(setDoc(doc(db, "organizations", ORG_A, "clients", CSV_CLIENT), migratedClient()));
  });

  test("a pass, its issue entry and the instructor's running total go up together", async () => {
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.set(doc(db, "organizations", ORG_A, "passes", CSV_PASS), migratedPass());
    batch.set(
      doc(db, "organizations", ORG_A, "passes", CSV_PASS, "ledger", `${CSV_PASS}_issue`),
      migratedIssueEntry(),
    );
    batch.set(
      doc(db, "organizations", ORG_A, "instructorClientTotals", `${users.instructor}_${CSV_CLIENT}`),
      migratedTotal(),
    );
    await assertSucceeds(batch.commit());
  });

  test("only the owner seeds a running total that did not start at one", async () => {
    /* 누적 횟수가 급여 단가를 가른다. 매니저가 심을 수 있으면 그 숫자를
       올려 기준 단가를 앞당길 수 있다. */
    const totalFor = (userId) => doc(
      dbFor(userId), "organizations", ORG_A, "instructorClientTotals", `${users.instructor}_${CSV_CLIENT}`,
    );
    await assertFails(setDoc(totalFor(users.manager), migratedTotal()));
    await assertSucceeds(setDoc(totalFor(users.owner), migratedTotal()));
  });
});

/* ── 회원용 조회 앱이 읽는 두 곳 ──────────────────────────────────────────

   회원은 원본을 읽지 않는다. 투영(memberViews)과 자기 링크(memberLinks) 둘만
   읽는다 -- docs/member-app-design.md 5장.

   쓰기는 어느 쪽도 열지 않는다. 그 둘을 쓰는 것은 서버(Admin SDK)뿐이고,
   Admin SDK 는 규칙을 지나지 않는다.

   ── 이 describe 가 쓰는 회원은 소속 문서가 없다 ──
   위쪽 fixture 의 users.member 는 role "member" 로 memberships 문서를 갖고
   있다. 실제 회원 앱 사용자는 그것을 갖지 않는다 (설계 4장) -- 그 차이가
   결정적이라 여기서는 소속 없는 사용자를 따로 만든다. 왜 결정적인지는 아래
   "소속 문서 하나가 원장을 연다" 가 보여준다. */

const APP_MEMBER = "app-member-a";
const APP_MEMBER_CLIENT = "client-app-member";

describe("what the member app may read", () => {
  const viewRef = (userId, clientId = APP_MEMBER_CLIENT) =>
    doc(dbFor(userId), "organizations", ORG_A, "memberViews", clientId);
  const viewsOf = (userId) =>
    collection(dbFor(userId), "organizations", ORG_A, "memberViews");
  const linkRef = (userId, documentId = userId) =>
    doc(dbFor(userId), "memberLinks", documentId);

  const projection = (overrides = {}) => ({
    organizationId: ORG_A,
    clientId: APP_MEMBER_CLIENT,
    userId: APP_MEMBER,
    name: "회원",
    locationName: "반송점",
    clientStatus: "active",
    remainingTotal: 8,
    nextExpiresAt: Timestamp.fromDate(new Date(2027, 0, 31)),
    passes: [],
    history: [],
    journey: null,
    updatedAt: serverTimestamp(),
    ...overrides,
  });

  const link = (overrides = {}) => ({
    userId: APP_MEMBER,
    phone: "01012345678",
    organizationId: ORG_A,
    clientId: APP_MEMBER_CLIENT,
    status: "linked",
    ...overrides,
  });

  beforeEach(async () => {
    /* 규칙을 지나지 않는 쓰기로 심는다 -- 실제로도 Admin SDK 가 쓴다.
       이 사용자에게 memberships 문서를 만들지 않는 것이 핵심이다. */
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "organizations", ORG_A, "clients", APP_MEMBER_CLIENT), {
        organizationId: ORG_A, userId: APP_MEMBER, name: "회원", phone: "01012345678", status: "active",
      });
      await setDoc(doc(db, "organizations", ORG_A, "memberViews", APP_MEMBER_CLIENT), projection());
      await setDoc(doc(db, "organizations", ORG_A, "memberViews", "client-other"), projection({
        clientId: "client-other", userId: "another-member",
      }));
      await setDoc(doc(db, "memberLinks", APP_MEMBER), link());
      await setDoc(doc(db, "memberLinks", "another-member"), link({ userId: "another-member" }));
    });
  });

  /* 1 */
  test("a member reads their own projection", async () => {
    const snapshot = await assertSucceeds(getDoc(viewRef(APP_MEMBER)));
    assert.equal(snapshot.data().remainingTotal, 8);
  });

  /* 2 */
  test("a member cannot read somebody else's projection", async () => {
    await assertFails(getDoc(viewRef(APP_MEMBER, "client-other")));
  });

  /* 3 */
  test("nobody lists the projections, not even the owner", async () => {
    /* 회원은 자기 clientId 를 memberLinks 에서 알고 그 문서 하나만 읽는다.
       목록을 열면 "내 것만" 을 증명할 필터를 요구하게 되고, 그 필터를 빼먹은
       질의 하나가 센터 전체를 넘긴다. */
    for (const userId of [APP_MEMBER, users.owner, users.manager, users.instructor, users.staff]) {
      await assertFails(getDocs(viewsOf(userId)), `${userId} 가 투영 목록을 훑는다`);
    }
  });

  /* 4 */
  test("a member reads their own link and nobody else's", async () => {
    const snapshot = await assertSucceeds(getDoc(linkRef(APP_MEMBER)));
    assert.equal(snapshot.data().clientId, APP_MEMBER_CLIENT);
    await assertFails(getDoc(linkRef(APP_MEMBER, "another-member")));
  });

  /* 5 */
  test("a member cannot read passes — the unit prices live there", async () => {
    await assertFails(getDoc(doc(dbFor(APP_MEMBER), "organizations", ORG_A, "passes", PASS_A)));
    await assertFails(getDocs(collection(dbFor(APP_MEMBER), "organizations", ORG_A, "passes")));
  });

  /* 6 */
  test("a member cannot read the ledger — every entry carries a price and a rule", async () => {
    await assertFails(getDoc(doc(
      dbFor(APP_MEMBER), "organizations", ORG_A, "passes", PASS_A, "ledger", "entry-issue",
    )));
    await assertFails(getDocs(collection(
      dbFor(APP_MEMBER), "organizations", ORG_A, "passes", PASS_A, "ledger",
    )));
  });

  /* 7 */
  test("a member cannot read the instructor's lesson notes", async () => {
    await assertFails(getDocs(collection(dbFor(APP_MEMBER), "organizations", ORG_A, "lessonNotes")));
  });

  /* 8 */
  test("a member cannot list the client directory", async () => {
    // 연락처가 들어 있다. 투영에는 이름만 실린다.
    await assertFails(getDocs(collection(dbFor(APP_MEMBER), "organizations", ORG_A, "clients")));
  });

  /* 9 */
  test("nobody writes a projection — not the owner, not anyone", async () => {
    /* 이 문서를 쓰는 것은 서버 트리거(Admin SDK)뿐이다. 앱 쪽에 쓰기를 한 칸이라도
       열면 그 경로로 들어온 값이 허용 목록을 거치지 않고, 그러면 이 문서가
       개인정보의 관문이라는 말이 거짓이 된다. */
    for (const userId of [users.owner, users.manager, users.instructor, users.staff, APP_MEMBER]) {
      await assertFails(setDoc(
        doc(dbFor(userId), "organizations", ORG_A, "memberViews", `view-by-${userId}`),
        projection({ clientId: `client-${userId}` }),
      ), `${userId} 가 투영을 만든다`);
      await assertFails(updateDoc(viewRef(userId), { remainingTotal: 999 }), `${userId} 가 투영을 고친다`);
      await assertFails(deleteDoc(viewRef(userId)), `${userId} 가 투영을 지운다`);
    }
  });

  /* 10 */
  test("nobody writes a link either — connecting is the server's job", async () => {
    for (const userId of [users.owner, users.manager, APP_MEMBER]) {
      await assertFails(setDoc(linkRef(userId, `link-by-${userId}`), link({ userId })), `${userId} 가 링크를 만든다`);
      await assertFails(updateDoc(linkRef(userId, APP_MEMBER), { clientId: "client-other" }), `${userId} 가 링크를 고친다`);
      await assertFails(deleteDoc(linkRef(userId, APP_MEMBER)), `${userId} 가 링크를 지운다`);
    }
  });

  /* 11 */
  test("a member cannot write to the sources the projection is built from", async () => {
    await assertFails(updateDoc(
      doc(dbFor(APP_MEMBER), "organizations", ORG_A, "clients", APP_MEMBER_CLIENT),
      { userId: "another-member" },
    ));
    await assertFails(updateDoc(
      doc(dbFor(APP_MEMBER), "organizations", ORG_A, "passes", PASS_A),
      { remainingCount: 99 },
    ));
  });

  /* 12 */
  test("a member cannot reach the centre's own records", async () => {
    await assertFails(getDocs(query(
      collection(dbFor(APP_MEMBER), "auditLogs"), where("organizationId", "==", ORG_A),
    )));
    await assertFails(getDocs(query(
      collection(dbFor(APP_MEMBER), "memberships"), where("organizationId", "==", ORG_A),
    )));
    await assertFails(getDocs(collection(
      dbFor(APP_MEMBER), "organizations", ORG_A, "instructorClientTotals",
    )));
  });

  /* 13 */
  test("signed out, all of it is closed", async () => {
    await assertFails(getDoc(viewRef(null)));
    await assertFails(getDoc(linkRef(null, APP_MEMBER)));
    await assertFails(getDocs(viewsOf(null)));
    await assertFails(setDoc(
      doc(dbFor(null), "organizations", ORG_A, "memberViews", "view-by-nobody"),
      projection(),
    ));
  });

  /* 14 — 회귀 */
  test("the existing doors are untouched", async () => {
    /* 회원 문을 내다가 강사 문을 막아도 아무도 모른다. 새 블록만 더했다는 것을
       여기서 한 번 더 확인한다. */
    await assertSucceeds(getDoc(doc(dbFor(users.instructor), "organizations", ORG_A, "passes", PASS_A)));
    await assertSucceeds(getDocs(collection(dbFor(users.owner), "organizations", ORG_A, "clients")));
    await assertSucceeds(getDoc(doc(dbFor(users.member), "organizations", ORG_A, "clients", "client-member")));
  });

  /* 15 — 약속이 아니라 규칙이다 */
  test("the member role reads no centre data, membership document or not", () => {
    /* 전에는 이것이 뚫려 있었다. passes·ledger·products 의 read 가
       isActiveMember 만 보고 역할을 보지 않아서, role "member" 라도 소속 문서
       하나만 있으면 센터의 회원권과 원장을 전부 읽었다 -- 단가와 급여 판정까지.

       투영 설계는 "회원에게 memberships 를 만들지 않는다" 로 그것을 피하고
       있었는데, 그것은 규칙이 아니라 약속이었다. 이제 isCentreStaff 가 규칙으로
       막는다.

       users.member 는 role "member" 로 활성 소속 문서를 갖고 있다. 그래도 아무
       것도 읽지 못해야 한다. */
    const centreReads = [
      ["passes", () => getDoc(doc(dbFor(users.member), "organizations", ORG_A, "passes", PASS_A))],
      ["ledger", () => getDoc(doc(dbFor(users.member), "organizations", ORG_A, "passes", PASS_A, "ledger", "entry-issue"))],
      ["products", () => getDoc(doc(dbFor(users.member), "organizations", ORG_A, "products", PRODUCT_A))],
      ["organizations", () => getDoc(doc(dbFor(users.member), "organizations", ORG_A))],
      ["locations", () => getDocs(collection(dbFor(users.member), "organizations", ORG_A, "locations"))],
      ["lessons", () => getDocs(collection(dbFor(users.member), "organizations", ORG_A, "lessons"))],
      ["instructorClientTotals", () => getDocs(collection(dbFor(users.member), "organizations", ORG_A, "instructorClientTotals"))],
      ["clients 목록", () => getDocs(collection(dbFor(users.member), "organizations", ORG_A, "clients"))],
    ];
    return Promise.all(centreReads.map(([label, read]) => assertFails(read(), label)));
  });

  /* 16 */
  test("the member still reads the one client document that is theirs", () => {
    /* 좁히면서 이 문까지 닫으면 안 된다. clients get 의 본인 분기는 그대로
       열려 있어야 한다 -- 규칙 함수 isOwnClientDocument 가 기다리는 자리다. */
    return assertSucceeds(getDoc(doc(dbFor(users.member), "organizations", ORG_A, "clients", "client-member")));
  });
});

/* ── 총괄매니저 ────────────────────────────────────────────────────────────
   2026-10-10 결정: **지점 경계 없이 대표와 같은 권한.**

   그래서 이 블록이 지키는 것은 "무엇을 할 수 있나" 가 아니라 **무엇을 못 하나**
   다. 할 수 있는 쪽은 대표와 같은 조건을 지나므로 이미 다른 블록이 고정하고
   있고, 여기서는 대표와 같아졌다는 사실만 한 번 확인한다.

   못 하는 넷은 공통점 하나로 묶인다 -- **자기 자리를 자기가 넓히는 길**이거나
   되돌릴 수 없다. 하나라도 열리면 대표가 모르는 사이에 그 자리가 늘고, 그것을
   되돌리는 문은 아무 데도 없다. */
describe("the area manager stands where the owner stands, minus four doors", () => {
  beforeEach(seedAll);

  const asArea = () => dbFor(users.area_manager);
  const membershipRef = (userId, documentId) => doc(dbFor(userId), "memberships", documentId);
  /* 잔여 조정 항목. 단가·카테고리·수업 id 는 싣지 않는다 -- 수업이 아니므로
     급여에 잡히면 안 되고, 규칙이 그것을 거부한다. */
  const adjustFixture = (overrides = {}) => ({
    organizationId: ORG_A, passId: PASS_A, clientId: "client-member", locationId: "location-a",
    type: "adjust", delta: 2, reason: "엑셀 이관에서 두 회차가 빠졌습니다",
    occurredAt: hoursAgo(1), createdAt: serverTimestamp(), ...overrides,
  });

  /* ── 대표와 같아진 자리 ────────────────────────────────────────────── */

  test("the centre opens to them at all — this is the one that breaks everything", async () => {
    /* isCentreStaff 에 빠뜨리면 로그인은 되는데 **회원도 회원권도 한 건도
       안 온다.** 역할을 더할 때 제일 먼저 틀리는 자리이고, 화면에는 "권한
       없음" 이 아니라 빈 목록으로 도착한다. */
    await assertSucceeds(getDocs(collection(asArea(), "organizations", ORG_A, "clients")));
    await assertSucceeds(getDocs(collection(asArea(), "organizations", ORG_A, "passes")));
    await assertSucceeds(getDoc(doc(asArea(), "organizations", ORG_A)));
    await assertSucceeds(getDocs(collection(asArea(), "organizations", ORG_A, "locations")));
    await assertSucceeds(getDocs(collection(asArea(), "organizations", ORG_A, "products")));
  });

  test("they read the centre-wide ledger the payroll screen reads", async () => {
    // 급여 집계가 이 질의 하나다. 막히면 화면이 통째로 빈다.
    await assertSucceeds(getDocs(query(
      collectionGroup(asArea(), "ledger"),
      where("organizationId", "==", ORG_A),
    )));
  });

  test("they read the audit log, which was the owner's alone", async () => {
    await assertSucceeds(getDocs(query(
      collection(asArea(), "auditLogs"),
      where("organizationId", "==", ORG_A),
    )));
  });

  test("they issue a pass and register a member", async () => {
    await assertSucceeds(setDoc(
      doc(asArea(), "organizations", ORG_A, "passes", "pass-by-area"),
      passFixture(ORG_A, "pass-by-area", { createdBy: users.area_manager }),
    ));
    await assertSucceeds(setDoc(doc(asArea(), "organizations", ORG_A, "clients", "client-by-area"), {
      organizationId: ORG_A,
      name: "정세인",
      phone: "01044445555",
      locationId: "location-a",
      status: "active",
      createdAt: serverTimestamp(),
      createdBy: users.area_manager,
    }));
  });

  test("they adjust a remaining count, which only the owner could", async () => {
    await assertSucceeds(setDoc(
      doc(asArea(), "organizations", ORG_A, "passes", PASS_A, "ledger", "entry-adjust-area"),
      adjustFixture({ createdBy: users.area_manager }),
    ));
  });

  test("they set an instructor's full-room rate, with its history entry", async () => {
    await assertSucceeds(updateDoc(
      membershipRef(users.area_manager, `${ORG_A}_${users.instructor}`),
      { fullRoomRate: 50000 },
    ));
    await assertSucceeds(setDoc(
      doc(asArea(), "memberships", `${ORG_A}_${users.instructor}`, "rateHistory", "rate-by-area"),
      {
        organizationId: ORG_A,
        userId: users.instructor,
        previousRate: null,
        newRate: 50000,
        effectiveFrom: serverTimestamp(),
        changedBy: users.area_manager,
        createdAt: serverTimestamp(),
      },
    ));
  });

  test("they attach an instructor and revoke one", async () => {
    await assertSucceeds(setDoc(membershipRef(users.area_manager, `${ORG_A}_uid-hired-by-area`), {
      organizationId: ORG_A,
      userId: "uid-hired-by-area",
      role: "instructor",
      status: "active",
      displayName: "박서연",
      createdAt: serverTimestamp(),
      createdBy: users.area_manager,
    }));
    await assertSucceeds(updateDoc(
      membershipRef(users.area_manager, `${ORG_A}_${users.instructor}`),
      { status: "revoked" },
    ));
  });

  test("a ledger entry may carry the role that pressed the button", async () => {
    /* createdBy 는 uid 뿐이라, 반년 뒤 그 줄을 보는 사람은 누른 사람이 그때
       무엇이었는지 알 수 없다 -- 소속 문서는 지금 상태만 들고 있다. */
    await assertSucceeds(setDoc(
      doc(asArea(), "organizations", ORG_A, "passes", PASS_A, "ledger", "entry-adjust-role"),
      adjustFixture({ createdBy: users.area_manager, actorRole: "area_manager" }),
    ));
  });

  test("a ledger entry cannot claim a role its writer does not have", async () => {
    // 거짓 역할이 남으면 기록이 없는 것보다 해롭다. auditLogs 와 같은 판단이다.
    await assertFails(setDoc(
      doc(asArea(), "organizations", ORG_A, "passes", PASS_A, "ledger", "entry-adjust-lying"),
      adjustFixture({ createdBy: users.area_manager, actorRole: "owner" }),
    ));
  });

  /* ── 닫혀 있는 넷 ──────────────────────────────────────────────────── */

  test("they cannot appoint another area manager", async () => {
    // 1번 문. 열리면 대표가 모르는 사이에 그 자리가 늘고, 되돌리는 문은 없다.
    await assertFails(setDoc(membershipRef(users.area_manager, `${ORG_A}_uid-second-area`), {
      organizationId: ORG_A,
      userId: "uid-second-area",
      role: "area_manager",
      status: "active",
      displayName: "정예진",
      createdAt: serverTimestamp(),
      createdBy: users.area_manager,
    }));
    // 이미 있는 강사를 올리는 길도 막힌다.
    await assertFails(updateDoc(
      membershipRef(users.area_manager, `${ORG_A}_${users.instructor}`),
      { role: "area_manager" },
    ));
  });

  test("they cannot strip another area manager, or themselves", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "memberships", `${ORG_A}_uid-other-area`), {
        organizationId: ORG_A, userId: "uid-other-area", role: "area_manager",
        status: "active", displayName: "최소연",
      });
    });
    const other = `${ORG_A}_uid-other-area`;
    await assertFails(updateDoc(membershipRef(users.area_manager, other), { role: "instructor" }));
    await assertFails(updateDoc(membershipRef(users.area_manager, other), { status: "revoked" }));
    await assertFails(updateDoc(membershipRef(users.area_manager, other), { fullRoomRate: 90000 }));
    // 자기 자신도 아니다. 자기 자리를 자기가 움직이는 길은 어느 쪽으로도 없다.
    await assertFails(updateDoc(
      membershipRef(users.area_manager, `${ORG_A}_${users.area_manager}`),
      { role: "instructor" },
    ));
  });

  test("they cannot touch the owner's membership", async () => {
    /* 2번 문. 대표의 단가·직함·퇴사 어느 것도 아니다 -- 대표를 내릴 수 있으면
       센터에 대표가 없는 상태를 만들 수 있고, 그것을 되돌릴 문은 없다. */
    const ownerDoc = `${ORG_A}_${users.owner}`;
    await assertFails(updateDoc(membershipRef(users.area_manager, ownerDoc), { fullRoomRate: 90000 }));
    await assertFails(updateDoc(membershipRef(users.area_manager, ownerDoc), { status: "revoked" }));
    await assertFails(updateDoc(membershipRef(users.area_manager, ownerDoc), { title: "branch_manager" }));
    await assertFails(updateDoc(membershipRef(users.area_manager, ownerDoc), { isDeputyDirector: true }));
  });

  test("they cannot read the owner's rate history", async () => {
    await assertFails(getDocs(collection(
      asArea(), "memberships", `${ORG_A}_${users.owner}`, "rateHistory",
    )));
  });

  test("they cannot make anyone the owner", async () => {
    /* 3번 문. 규칙이 앱에서 owner 를 세우지 못하게 이미 막아 두었고, 총괄매니저
       에게 열면서 그 선이 뒤로 뚫리면 안 된다. 대표도 못 한다. */
    for (const userId of [users.area_manager, users.owner]) {
      await assertFails(setDoc(membershipRef(userId, `${ORG_A}_uid-new-owner-${userId}`), {
        organizationId: ORG_A,
        userId: `uid-new-owner-${userId}`,
        role: "owner",
        status: "active",
        displayName: "새 대표",
        createdAt: serverTimestamp(),
        createdBy: userId,
      }));
    }
  });

  /* ── 대표만 할 수 있는 것은 대표가 할 수 있어야 한다 ───────────────── */

  test("the owner still writes a membership that has no role field", async () => {
    /* 퇴사·단가·직함 문이 2026-10-10 에 mayManageMembership 으로 바뀌었다.
       그 함수는 **대상의 role 을 읽는다** -- 없는 칸을 읽으면 규칙은 거짓이
       아니라 오류로 끝나고, 그것은 거부다.

       대표 갈래가 먼저 끊어 주므로 (role == "owner" || ...) 대표의 쓰기는
       그대로다. 콘솔이나 옛 이관 도구로 만들어진 소속에 role 이 없을 수
       있어, 그 경우를 못으로 박아 둔다. */
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "memberships", `${ORG_A}_uid-roleless`), {
        organizationId: ORG_A, userId: "uid-roleless", status: "active", displayName: "옛 소속",
      });
    });
    const target = `${ORG_A}_uid-roleless`;
    await assertSucceeds(updateDoc(membershipRef(users.owner, target), { fullRoomRate: 45000 }));
    await assertSucceeds(updateDoc(membershipRef(users.owner, target), { status: "revoked" }));
  });

  test("the owner appoints and releases an area manager, with a default location", async () => {
    const target = `${ORG_A}_${users.instructor}`;
    await assertSucceeds(updateDoc(membershipRef(users.owner, target), {
      role: "area_manager", locationId: "location-a",
    }));
    await assertSucceeds(updateDoc(membershipRef(users.owner, target), { role: "instructor" }));
  });

  test("the role door moves only into and out of area manager", async () => {
    /* 이 문으로 다른 역할 변경까지 열면, 규칙이 지금까지 받지 않던 승격이
       조용히 하나 생긴다. */
    const target = `${ORG_A}_${users.instructor}`;
    await assertFails(updateDoc(membershipRef(users.owner, target), { role: "staff" }));
    await assertFails(updateDoc(membershipRef(users.owner, target), { role: "owner" }));
    // 역할 문으로 다른 칸을 끼워 넣지 못한다.
    await assertFails(updateDoc(membershipRef(users.owner, target), {
      role: "area_manager", fullRoomRate: 90000,
    }));
  });

  test("the owner moves an instructor to FC manager with branches, and back", async () => {
    /* 2026-12-17: FC매니저를 강사 추가 때만 고를 수 있어, 총괄 해제로 강사가 된
       사람을 되돌릴 문이 없었다. 같은 대표 전용 문으로 연다. */
    const target = `${ORG_A}_${users.instructor}`;
    await assertSucceeds(updateDoc(membershipRef(users.owner, target), {
      role: "manager", locationId: "location-a", locationIds: ["location-a"],
    }));
    await assertSucceeds(updateDoc(membershipRef(users.owner, target), { role: "instructor" }));
  });

  test("only the owner moves someone between instructor and FC manager", async () => {
    const target = `${ORG_A}_${users.instructor}`;
    for (const userId of [users.area_manager, users.manager, users.instructor]) {
      await assertFails(updateDoc(membershipRef(userId, target), {
        role: "manager", locationIds: ["location-a"],
      }), `${userId} 는 FC매니저를 세우지 못한다`);
    }
  });

  test("the owner cannot change their own role through that door", async () => {
    await assertFails(updateDoc(
      membershipRef(users.owner, `${ORG_A}_${users.owner}`),
      { role: "area_manager" },
    ));
  });

  test("the owner creates an area manager directly", async () => {
    await assertSucceeds(setDoc(membershipRef(users.owner, `${ORG_A}_uid-area-by-owner`), {
      organizationId: ORG_A,
      userId: "uid-area-by-owner",
      role: "area_manager",
      status: "active",
      displayName: "정예진",
      locationId: "location-a",
      createdAt: serverTimestamp(),
      createdBy: users.owner,
    }));
  });

  /* ── 아래 역할은 올라오지 않는다 ───────────────────────────────────── */

  test("an FC manager and an instructor gain nothing from this change", async () => {
    /* FC매니저는 지시대로 지금 범위 그대로다. 역할을 하나 더하면서 옆줄이
       함께 넓어지는 일이 제일 조용히 일어난다. */
    for (const userId of [users.manager, users.instructor, users.staff]) {
      await assertFails(getDocs(query(
        collection(dbFor(userId), "auditLogs"),
        where("organizationId", "==", ORG_A),
      )), `${userId} 는 감사 로그를 못 읽는다`);
      await assertFails(updateDoc(
        membershipRef(userId, `${ORG_A}_${users.instructor}`),
        { fullRoomRate: 70000 },
      ), `${userId} 는 단가를 못 쓴다`);
      await assertFails(setDoc(membershipRef(userId, `${ORG_A}_uid-hired-by-${userId}`), {
        organizationId: ORG_A,
        userId: `uid-hired-by-${userId}`,
        role: "instructor",
        status: "active",
        displayName: "박서연",
        createdAt: serverTimestamp(),
        createdBy: userId,
      }), `${userId} 는 강사를 못 붙인다`);
    }
  });

  test("an area manager of another centre reaches nothing here", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "memberships", `${ORG_B}_uid-area-b`), {
        organizationId: ORG_B, userId: "uid-area-b", role: "area_manager",
        status: "active", displayName: "다른 센터",
      });
    });
    const outside = dbFor("uid-area-b");
    await assertFails(getDocs(collection(outside, "organizations", ORG_A, "clients")));
    await assertFails(updateDoc(
      doc(outside, "memberships", `${ORG_A}_${users.instructor}`),
      { fullRoomRate: 70000 },
    ));
  });

  test("a revoked area manager is nobody", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "memberships", `${ORG_A}_${users.area_manager}`), {
        organizationId: ORG_A, userId: users.area_manager, role: "area_manager",
        status: "revoked", displayName: "나간 총괄매니저",
      });
    });
    await assertFails(getDocs(collection(asArea(), "organizations", ORG_A, "clients")));
  });
});

/* ── 대표가 정한 이름은 되돌아가지 않는다 ─────────────────────────────────
   강사 앱은 열릴 때마다 로그인 계정 이름을 자기 소속 문서에 적어 왔다. 그래서
   대표가 강사 관리에서 고친 이름이 그 강사가 앱을 **한 번 여는 순간** 구글
   계정 이름으로 되돌아갔고, 급여 집계도 그 이름으로 섰다 -- 2026-10-10 에
   "e asy" 로 보고된 것이 이것이다.

   앱만 고치면 모자란다. 업데이트하지 않은 기기가 계속 되돌리므로 문을 여기서
   닫는다. */
describe("the name the centre calls someone does not revert on the next login", () => {
  beforeEach(seedAll);

  const ref = (userId, documentId) => doc(dbFor(userId), COLLECTIONS.MEMBERSHIPS, documentId);
  const own = `${ORG_A}_${users.instructor}`;

  const ownerNames = async (displayName) => assertSucceeds(updateDoc(
    ref(users.owner, own), { displayName, displayNameBy: "owner" },
  ));

  test("the login sync cannot overwrite a name the owner set", async () => {
    await ownerNames("최형인");
    // 옛 앱이 보내는 그 쓰기다. 업데이트하지 않은 기기도 여기서 막힌다.
    await assertFails(updateDoc(ref(users.instructor, own), { displayName: "e asy" }));
  });

  test("until the owner names them, the login sync still fills the blank", async () => {
    /* 막아야 하는 것은 **덮어쓰기**이지 채우기가 아니다. 아무도 이름을 정하지
       않았으면 목록이 uid 로 서 있고, 그것을 메우는 길은 이것뿐이다. */
    await assertSucceeds(updateDoc(ref(users.instructor, own), { displayName: "정예진" }));
  });

  test("the owner can still rename afterwards, as often as they like", async () => {
    await ownerNames("최형인");
    await ownerNames("최형인2");
  });

  test("the marker cannot be cleared by the person it constrains", async () => {
    /* 지울 수 있으면 막는 것이 아니다 -- 지우고 쓰면 된다. 본인 문은
       displayName 한 칸뿐이라 이 칸에 닿지 못한다. */
    await ownerNames("최형인");
    await assertFails(updateDoc(ref(users.instructor, own), { displayNameBy: "" }));
    await assertFails(updateDoc(ref(users.instructor, own), {
      displayName: "e asy", displayNameBy: "",
    }));
  });

  test("nobody else writes the marker onto someone else", async () => {
    for (const userId of [users.manager, users.staff, users.outsider]) {
      await assertFails(updateDoc(ref(userId, own), {
        displayName: "남이 고침", displayNameBy: "owner",
      }), userId);
    }
  });

  test("a newly attached instructor keeps the name the owner typed", async () => {
    /* 추가 화면이 이름을 받는다. 표시 없이 만들면 그 강사가 앱을 **처음 여는
       순간** 로그인 계정 이름으로 덮어써지고, 이름을 적는 일 자체가 무의미해진다. */
    await assertSucceeds(setDoc(ref(users.owner, `${ORG_A}_uid-fresh`), {
      organizationId: ORG_A, userId: "uid-fresh", role: "instructor", status: "active",
      displayName: "최형인", displayNameBy: "owner",
      createdAt: serverTimestamp(), createdBy: users.owner,
    }));
    await assertFails(updateDoc(
      doc(dbFor("uid-fresh"), COLLECTIONS.MEMBERSHIPS, `${ORG_A}_uid-fresh`),
      { displayName: "e asy" },
    ));
  });

  test("the marker only ever says owner", async () => {
    // 다른 값을 받아 두면 그 칸이 무엇을 뜻하는지 아무도 모르게 된다.
    await assertFails(setDoc(ref(users.owner, `${ORG_A}_uid-odd`), {
      organizationId: ORG_A, userId: "uid-odd", role: "instructor", status: "active",
      displayName: "최형인", displayNameBy: "self",
      createdAt: serverTimestamp(), createdBy: users.owner,
    }));
  });

  test("an area manager names an instructor the same way the owner does", async () => {
    // 대표와 같은 자리다. 이름을 정하는 것도 같다.
    await assertSucceeds(updateDoc(
      ref(users.area_manager, own), { displayName: "최형인", displayNameBy: "owner" },
    ));
    await assertFails(updateDoc(ref(users.instructor, own), { displayName: "e asy" }));
  });
});

/* ── 공지사항 (2026-10-31 개편) ───────────────────────────────────────────
   쓰기 · 고치기 · 지우기는 서버 함수 manageNotice 하나 -- 앱 코드 그대로
   (functions/src/notice-admin.js 를 규칙을 건너뛰는 Admin 자리에서 돌린다).
   앱은 공지 문서를 직접 쓰지 못한다. 센터 직원만 읽는다. 대상(지점)은 화면이
   거른다 (visibleNotices). 확인은 기기에만 -- 옛 앱의 읽음 기록 규칙은 그대로 둔다. */
describe("notices are written through manageNotice and read by the centre", () => {
  beforeEach(seedAll);

  const noticesAt = (userId, noticeId = "n-1") =>
    doc(dbFor(userId), "organizations", ORG_A, "notices", noticeId);
  const readsAt = (userId, noticeId, readId) =>
    doc(dbFor(userId), "organizations", ORG_A, "notices", noticeId, "reads", readId);

  const notice = (userId, overrides = {}) => ({
    organizationId: ORG_A,
    title: "다음 주 월요일 휴무",
    body: "9월 15일은 센터 전체가 쉽니다.\n문의는 대표에게 주세요.",
    status: "active",
    createdAt: serverTimestamp(),
    createdBy: userId,
    ...overrides,
  });

  const seedNotice = async (overrides = {}, noticeId = "n-1", organizationId = ORG_A) => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", organizationId, "notices", noticeId), {
        organizationId, title: "공지", body: "본문", status: "active",
        createdBy: users.owner, ...overrides,
      });
    });
  };

  /* manageNotice 그대로. Admin SDK 처럼 규칙을 건너뛰는 자리에서 돈다 -- 누가 무엇을
     할 수 있는지는 함수 본문이 가른다. */
  let counter = 0;
  const manage = async (callerUid, action, extra = {}) => {
    let result;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      result = await handleNoticeRequest(
        context.firestore(), { callerUid, organizationId: ORG_A, action, ...extra },
        { membershipId, newId: () => `n-made-${(counter += 1)}` },
      );
    });
    return result;
  };
  const stored = async (noticeId) => {
    let data = null;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const snapshot = await getDoc(doc(context.firestore(), "organizations", ORG_A, "notices", noticeId));
      data = snapshot.exists() ? snapshot.data() : null;
    });
    return data;
  };
  const value = (overrides = {}) => ({ title: "휴무", body: "월요일은 쉽니다.", ...overrides });

  /* ── 쓰는 사람 ───────────────────────────────────────────────────────── */

  test("대표 · 총괄매니저는 manageNotice 로 쓴다", async () => {
    const owner = await manage(users.owner, "create", { value: value() });
    const area = await manage(users.area_manager, "create", { value: value({ locationIds: ["location-a"] }) });
    assert.equal((await stored(owner.noticeId)).createdBy, users.owner);
    assert.deepEqual((await stored(area.noticeId)).locationIds, ["location-a"]);
    // 쓴 공지를 센터 직원이 읽는다 -- 앱의 읽기 그대로.
    const store = { list: async (path) => (await getDocs(collection(dbFor(users.instructor), path))).docs.map((d) => ({ id: d.id, ...d.data() })) };
    const listed = await listNotices(ORG_A, { store });
    assert.deepEqual(listed.map((item) => item.id).sort(), [area.noticeId, owner.noticeId].sort());
  });

  test("총괄매니저가 남의 공지를 고치거나 지우면 거절, 대표는 된다", async () => {
    const owners = await manage(users.owner, "create", { value: value() });
    await assert.rejects(manage(users.area_manager, "update", { noticeId: owners.noticeId, value: value({ title: "덮기" }) }),
      (error) => error.httpsCode === "permission-denied" && error.reason === "notice_not_author");
    await assert.rejects(manage(users.area_manager, "delete", { noticeId: owners.noticeId }), (error) => error.reason === "notice_not_author");
    assert.equal((await stored(owners.noticeId)).title, "휴무");
    const mine = await manage(users.area_manager, "create", { value: value() });
    await manage(users.area_manager, "update", { noticeId: mine.noticeId, value: value({ title: "고침" }) });
    assert.equal((await stored(mine.noticeId)).title, "고침");
    await manage(users.owner, "delete", { noticeId: mine.noticeId });
    assert.equal(await stored(mine.noticeId), null);
  });

  test("FC매니저 · 매니저 · 강사 · 회원 · 비로그인은 쓰기 거절 — 함수에서도, 문서 직접 쓰기도", async () => {
    for (const userId of [users.manager, users.staff, users.instructor, users.member, users.outsider]) {
      await assert.rejects(manage(userId, "create", { value: value() }), (error) => error.httpsCode === "permission-denied", userId);
    }
    await assert.rejects(manage("", "create", { value: value() }), (error) => error.httpsCode === "unauthenticated");
    /* 앱이 문서를 직접 쓰는 길은 닫혔다 -- 대표 · 총괄매니저도. */
    for (const userId of [users.owner, users.area_manager, users.manager, users.staff, users.instructor, users.member, users.outsider, null]) {
      await assertFails(setDoc(noticesAt(userId, `n-by-${userId}`), notice(userId)), String(userId));
    }
    await seedNotice();
    for (const userId of [users.owner, users.area_manager, users.instructor]) {
      await assertFails(updateDoc(noticesAt(userId), { title: "고침", updatedAt: serverTimestamp(), updatedBy: userId }), userId);
      await assertFails(deleteDoc(noticesAt(userId)), userId);
    }
  });

  /* ── 읽는 사람 ───────────────────────────────────────────────────────── */

  test("센터 직원은 읽는다; 회원 · 로그인만 한 사람 · 다른 센터는 읽지 못한다", async () => {
    await seedNotice();
    for (const userId of [users.owner, users.area_manager, users.manager, users.instructor, users.staff]) {
      await assertSucceeds(getDocs(collection(dbFor(userId), "organizations", ORG_A, "notices")), userId);
      await assertSucceeds(getDoc(noticesAt(userId)), userId);
    }
    for (const userId of [users.member, users.outsider, "signed-in-only", null]) {
      await assertFails(getDocs(collection(dbFor(userId), "organizations", ORG_A, "notices")), String(userId));
      await assertFails(getDoc(noticesAt(userId)), String(userId));
    }
  });

  test("지점을 고른 공지는 그 지점 직원에게만 보인다 · 다른 센터 공지는 읽을 수 없다", async () => {
    await manage(users.owner, "create", { value: value({ title: "반송점만", locationIds: ["location-a"] }) });
    await manage(users.owner, "create", { value: value({ title: "전체" }) });
    await seedNotice({ organizationId: ORG_B, title: "다른 센터" }, "n-b", ORG_B);
    const store = { list: async (path) => (await getDocs(collection(dbFor(users.instructor), path))).docs.map((d) => ({ id: d.id, ...d.data() })) };
    const notices = await listNotices(ORG_A, { store });
    const today = "2026-10-31";
    const titles = (who) => visibleNotices({ notices, today, who }).map((item) => item.title).sort();
    assert.deepEqual(titles({ locationId: "location-a" }), ["반송점만", "전체"]);
    assert.deepEqual(titles({ locationId: "location-c" }), ["전체"], "다른 지점 직원에게는 안 보인다");
    assert.deepEqual(titles({ locationId: "", locationIds: ["location-c", "location-a"] }), ["반송점만", "전체"], "맡은 지점 중 하나면 보인다");
    await assertFails(getDocs(collection(dbFor(users.instructor), "organizations", ORG_B, "notices")), "다른 센터 공지");
    await assertFails(getDoc(doc(dbFor(users.instructor), "organizations", ORG_B, "notices", "n-b")));
  });

  /* ── 읽음 ────────────────────────────────────────────────────────────── */
  /* 옛 앱(1.1.43 까지)이 쓰는 읽음 기록 규칙은 그대로 둔다. 새 앱은 쓰지도 읽지도 않는다. */

  const readBody = (userId) => ({
    organizationId: ORG_A, noticeId: "n-1", userId, readAt: serverTimestamp(),
  });

  test("a reader marks their own notice read", async () => {
    await seedNotice();
    await assertSucceeds(setDoc(
      readsAt(users.instructor, "n-1", `n-1_${users.instructor}`), readBody(users.instructor),
    ));
  });

  test("nobody marks it read for somebody else", async () => {
    /* 이 한 줄이 거짓이면 "읽음 N명" 이 거짓이고, 그 숫자가 이 기능의 전부다. */
    await seedNotice();
    await assertFails(setDoc(
      readsAt(users.owner, "n-1", `n-1_${users.instructor}`), readBody(users.instructor),
    ));
    // 문서 id 만 자기 것으로 맞춘 경우도 막힌다 -- 본문의 userId 가 어긋난다.
    await assertFails(setDoc(
      readsAt(users.owner, "n-1", `n-1_${users.owner}`), readBody(users.instructor),
    ));
  });

  test("one person cannot be two reads", async () => {
    // 문서 id 가 곧 공지-사람 쌍이다. 둘이 되면 "읽음 N명" 이 사람 수가 아니다.
    await seedNotice();
    await assertFails(setDoc(
      readsAt(users.instructor, "n-1", "n-1-again"), readBody(users.instructor),
    ));
  });

  test("a read is never taken back", async () => {
    /* 읽은 것을 안 읽은 것으로 되돌리는 일은 없고, 있으면 그것은 집계를
       흔드는 길이다. */
    await seedNotice();
    const ref = readsAt(users.instructor, "n-1", `n-1_${users.instructor}`);
    await assertSucceeds(setDoc(ref, readBody(users.instructor)));
    await assertFails(updateDoc(ref, { readAt: serverTimestamp() }));
    await assertFails(deleteDoc(ref));
  });

  test("only the owner level reads the whole list of who has read", async () => {
    /* 누가 안 읽었는지는 대표가 보는 것이다. 강사끼리 서로의 읽음을 훑을
       이유가 없다. */
    await seedNotice();
    for (const userId of [users.owner, users.area_manager]) {
      await assertSucceeds(getDocs(collection(
        dbFor(userId), "organizations", ORG_A, "notices", "n-1", "reads",
      )), userId);
    }
    for (const userId of [users.manager, users.instructor, users.staff]) {
      await assertFails(getDocs(collection(
        dbFor(userId), "organizations", ORG_A, "notices", "n-1", "reads",
      )), userId);
    }
  });

});

/* ── 강사 일정 → 센터 서버: 앱 코드 그대로 (2026-10-31) ──────────────────────
   3단계(#96)의 쓰기 경로를 **앱 함수 그대로** 에뮬레이터 규칙에 통과시킨다.
   #96 은 가짜 저장소로만 시험했고, 그래서 새 일정의 트랜잭션 읽기를 규칙이
   막는 것을 운영에서야 봤다 (#98). 본문을 손으로 옮기면 같은 일이 또 난다 --
   앱이 실제로 보내는 모양이 아니라 내가 옮긴 모양을 시험하게 된다.

   경로: 등록 · 수정 · 삭제(cancelled) · 되돌리기 · 그대로(쓰지 않음) ·
   확정(deductPass 가 같은 문서를 set) · 확정 뒤 다시 저장(쓰지 않음). */
describe("schedule publish — the app's own write paths through the rules", () => {
  const MEMBERS = [{ id: "m-1", name: "회원", orgClientId: "client-member", orgLocationId: "location-a" }];
  /* 어제 수업. 확정은 앞날의 수업을 받지 않는다 (occurred_at_future). */
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const DAY = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`;
  const entry = (extra = {}) => ({
    id: "sched-1", date: DAY, start: "19:00", end: "19:50", type: "개인레슨",
    attendees: [{ memberId: "m-1", status: "booked" }], ...extra,
  });
  /* App.jsx publishSchedule 과 같이: 이번 저장에 새로 들어온 것만 되살릴 수 있다. */
  const publish = (userId, before, after) => {
    const beforeIds = new Set(before.map((item) => item.id));
    return publishScheduledLessons(
      ORG_A,
      scheduleChanges({ before, after, members: MEMBERS, organizationId: ORG_A, instructorId: users.instructor })
        .map((document) => ({ ...document, allowRevive: !beforeIds.has(document.lessonId) })),
      { store: createFirestoreLessonScheduleStore({ firestore: dbFor(userId) }), createdBy: userId, deviceId: "pc-test" },
    );
  };
  const stored = async (lessonId) => {
    let data = null;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const snapshot = await getDoc(doc(context.firestore(), "organizations", ORG_A, "lessons", lessonId));
      data = snapshot.exists() ? snapshot.data() : null;
    });
    return data;
  };
  const outcomes = (results) => results.map((item) => `${item.outcome}${item.errorCode ? `:${item.errorCode}` : ""}`);

  for (const role of ["owner", "instructor"]) {
    test(`${role}: 등록 → 수정 → 삭제 → 되돌리기 → 그대로`, async () => {
      assert.deepEqual(outcomes(await publish(users[role], [], [entry()])), ["written"], "등록");
      assert.equal((await stored("sched-1")).status, "scheduled");

      const moved = entry({ start: "20:00", end: "20:50" });
      assert.deepEqual(outcomes(await publish(users[role], [entry()], [moved])), ["written"], "수정");
      assert.equal((await stored("sched-1")).startsAt.toDate().getHours(), 20);

      assert.deepEqual(outcomes(await publish(users[role], [moved], [])), ["written"], "삭제");
      assert.equal((await stored("sched-1")).status, "cancelled");

      assert.deepEqual(outcomes(await publish(users[role], [], [moved])), ["written"], "되돌리기");
      assert.equal((await stored("sched-1")).status, "scheduled");

      assert.deepEqual(outcomes(await publish(users[role], [], [moved])), ["unchanged"], "같으면 쓰지 않는다");
    });
  }

  test("출석 취소 — 모두 취소하면 cancelled, 회원은 남긴다", async () => {
    await publish(users.instructor, [], [entry()]);
    const cancelled = entry({ attendees: [{ memberId: "m-1", status: "cancel" }] });
    assert.deepEqual(outcomes(await publish(users.instructor, [entry()], [cancelled])), ["written"]);
    const data = await stored("sched-1");
    assert.equal(data.status, "cancelled");
    assert.deepEqual(data.clientIds, ["client-member"]);
  });

  test("확정 — deductPass 가 예정 문서를 completed 로 덮고, 그 뒤 일정 저장은 쓰지 않는다", async () => {
    await publish(users.instructor, [], [entry()]);
    let pass = null;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const snapshot = await getDoc(doc(context.firestore(), "organizations", ORG_A, "passes", PASS_A));
      pass = { id: snapshot.id, ...snapshot.data() };
    });
    await assertSucceeds(deductPass(ORG_A, pass, {
      instructorId: users.instructor,
      createdBy: users.instructor,
      occurredAt: new Date(`${DAY}T19:00:00`),
      isDeputyDirector: false,
      lessonId: "sched-1",
      attendanceByClientId: { "client-member": "attended" },
    }, { store: createFirestorePassStore({ firestore: dbFor(users.instructor) }) }));
    assert.equal((await stored("sched-1")).status, "completed");

    // 확정 뒤 강사가 일정을 다시 저장해도 완료가 예정으로 되돌아가지 않는다.
    const moved = entry({ start: "21:00", end: "21:50" });
    assert.deepEqual(outcomes(await publish(users.instructor, [entry()], [moved])), ["settled"]);
    assert.deepEqual(outcomes(await publish(users.instructor, [moved], [])), ["settled"], "삭제도");
    assert.equal((await stored("sched-1")).status, "completed");
  });

  test("다른 센터 · 회원 · 비로그인은 일정을 쓰지도 읽지도 못한다", async () => {
    for (const userId of [users.outsider, users.member, null]) {
      const results = await publish(userId, [], [entry({ id: `sched-${userId}` })]);
      assert.deepEqual(outcomes(results), ["failed:permission-denied"], String(userId));
    }
  });
});

/* ── 백업 안전망: 앱 코드 그대로 (2026-10-31, 서버 기준 동기화 0단계) ──────────
   backup-repository.js 의 함수를 에뮬레이터 규칙에 그대로 통과시킨다.
   기기별 자리 · 크기 · 옮기기 전 스냅샷(사진 원본 없음) · 이전 폰 보관본. */
describe("cloud backup safety net — the app code through the rules", () => {
  const ME = users.instructor;
  const backupData = (sessions, extra = {}) => ({
    members: [{ id: "m1", name: "회원", notes: [{ id: "n1", body: "기록" }] }],
    schedule: Array.from({ length: sessions }, (_, index) => ({ id: `s${index}`, date: "2026-11-03" })),
    settings: { center: "센터" },
    ...extra,
  });
  const read = async (uid, id) => {
    let value = null;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const snapshot = await getDoc(doc(context.firestore(), "users", uid, "backup", id));
      value = snapshot.exists() ? snapshot.data() : null;
    });
    return value;
  };

  test("A1-2 처음 백업(없는 문서) · 같은 기기 다시 — latest 와 기기 자리에 함께", async () => {
    const first = await assertSucceeds(pushBackup(dbFor(ME), ME, backupData(3), { deviceId: "pcdevice01", appBuild: "143" }));
    assert.equal(first.deviceBackupId, "device_pcdevice01");
    assert.equal((await read(ME, "latest")).counts.sessions, 3);
    const own = await read(ME, "device_pcdevice01");
    assert.equal(own.counts.sessions, 3);
    assert.equal(own.appBuild, "143");
    await assertSucceeds(pushBackup(dbFor(ME), ME, backupData(4), { deviceId: "pcdevice01", appBuild: "143" }));
    assert.equal((await read(ME, "device_pcdevice01")).counts.sessions, 4);
  });

  test("A3 PC 와 폰이 번갈아 백업해도 서로의 자리를 덮지 않는다", async () => {
    const pc = { deviceId: "pcdevice01", appBuild: "143" };
    const phone = { deviceId: "phonedev02", appBuild: "140" };
    await pushBackup(dbFor(ME), ME, backupData(40), pc);
    // 폰의 첫 백업: 자기 자리가 없어 latest(PC, 40건)와 견준다 -- 지금처럼 막힌다.
    // 센터 소속이면 앱이 옛 것을 보관본으로 옮긴 뒤 밀어붙인다 (App.jsx queueCloud).
    await assert.rejects(pushBackup(dbFor(ME), ME, backupData(3), phone), (error) => error.code === "backup/overwrite-blocked");
    await assertSucceeds(pushBackup(dbFor(ME), ME, backupData(3), { ...phone, allowDestructiveOverwrite: true }));
    // 그 뒤로는 각자 자기 자리와 견준다 -- 번갈아 써도 막히지 않는다.
    await assertSucceeds(pushBackup(dbFor(ME), ME, backupData(41), pc));
    const again = await assertSucceeds(pushBackup(dbFor(ME), ME, backupData(3), phone));
    assert.equal(again.latestWritten, false, "PC 의 더 큰 latest 를 폰이 줄여서 덮지 않는다");
    assert.equal((await read(ME, "device_pcdevice01")).counts.sessions, 41, "PC 것이 남는다");
    assert.equal((await read(ME, "device_phonedev02")).counts.sessions, 3);
    assert.equal((await read(ME, "latest")).counts.sessions, 41);
  });

  test("A5-6 목록은 본인만 · 본문 없이 · 다른 계정 · 비로그인은 읽지도 쓰지도 못한다 · 지우기 없음", async () => {
    await pushBackup(dbFor(ME), ME, backupData(2), { deviceId: "pcdevice01" });
    const listed = await assertSucceeds(listBackups(dbFor(ME), ME));
    assert.deepEqual(listed.map((item) => item.id).sort(), ["device_pcdevice01", "latest"]);
    assert.equal("data" in listed[0], false, "목록에는 본문이 없다");
    await assertFails(listBackups(dbFor(users.outsider), ME));
    await assertFails(listBackups(dbFor(null), ME));
    await assertFails(pushBackup(dbFor(users.outsider), ME, backupData(1), { deviceId: "intruder01" }));
    await assertFails(deleteDoc(doc(dbFor(ME), "users", ME, "backup", "device_pcdevice01")));
  });

  test("A7 크기 — 경고선은 쓰고 알린다, 한도를 넘으면 쓰지 않고 backup/too-large", async () => {
    const note = "가".repeat(1000); // 3KB
    const notes = (count) => Array.from({ length: count }, (_, i) => ({ id: `n${i}`, body: note }));
    const warn = await assertSucceeds(pushBackup(dbFor(ME), ME,
      backupData(1, { members: [{ id: "m1", notes: notes(280) }] }), { deviceId: "pcdevice01" }));
    assert.equal(warn.size, "warn");
    await assert.rejects(
      pushBackup(dbFor(ME), ME, backupData(1, { members: [{ id: "m1", notes: notes(400) }] }), { deviceId: "pcdevice02" }),
      (error) => error.code === "backup/too-large" && error.bytes > 1_000_000,
    );
    assert.equal(await read(ME, "device_pcdevice02"), null, "아무것도 쓰지 않았다");
  });

  test("A8 이전 폰 보관본 — 한 번만 옮기고 다시는 덮지 않는다 (회귀)", async () => {
    await pushBackup(dbFor(ME), ME, backupData(26), { deviceId: "oldphone01" });
    assert.equal(await assertSucceeds(preservePreviousBackup(dbFor(ME), ME)), "saved");
    await pushBackup(dbFor(ME), ME, backupData(1), { deviceId: "newphone02", allowDestructiveOverwrite: true });
    assert.equal(await preservePreviousBackup(dbFor(ME), ME), "exists");
    assert.equal((await read(ME, "previousPhone")).counts.sessions, 26);
    await assertFails(preservePreviousBackup(dbFor(users.outsider), ME));
  });

  test("A9 앱을 지우고 다시 깔아도 옛 폰 자리는 남아 [이전 폰 기록 불러오기] 로 되살린다 (2026-12-05 1.1.67 재설치)", async () => {
    // 옛 아이폰: 11월 일정 60건을 쓰며 자동 백업. 그보다 전에 폰을 바꾼 적이 있어 이전 폰 보관본이 이미 있다(옛 것).
    await pushBackup(dbFor(ME), ME, backupData(5), { deviceId: "firstphone1" });
    await preservePreviousBackup(dbFor(ME), ME);
    await pushBackup(dbFor(ME), ME, backupData(60), { deviceId: "oldiphone01", allowDestructiveOverwrite: true });
    // 지우고 다시 깔면 기기 id 가 새로 생긴다. 빈 기기의 첫 백업은 막히고, 센터 소속 앱은 보관 뒤 밀어붙인다.
    await assert.rejects(pushBackup(dbFor(ME), ME, backupData(2), { deviceId: "reinstall02" }), (error) => error.code === "backup/overwrite-blocked");
    assert.equal(await preservePreviousBackup(dbFor(ME), ME), "exists", "보관본은 이미 있어 그대로 (옛 것)");
    await assertSucceeds(pushBackup(dbFor(ME), ME, backupData(2), { deviceId: "reinstall02", allowDestructiveOverwrite: true }));
    assert.equal((await read(ME, "latest")).counts.sessions, 2, "공용 latest 는 새 폰 것");
    assert.equal((await read(ME, "previousPhone")).counts.sessions, 5, "보관본은 더 옛날 것");
    // 그래도 옛 아이폰 자리는 그대로 -- 복원 목록에 일정 수와 함께 나온다.
    const choices = describeBackups(await listBackups(dbFor(ME), ME), { deviceId: "reinstall02" }).filter((item) => !item.own);
    const old = choices.find((item) => item.id === "device_oldiphone01");
    assert.ok(old, "옛 아이폰 자리가 목록에 있다");
    assert.equal(old.sessions, 60);
    assert.ok(choices.length > 1, "둘 이상이라 고르는 창이 뜬다 (일정 수 · 시각이 보인다)");
    const cloud = await read(ME, "device_oldiphone01");
    const preview = restorePreview({ local: backupData(2), cloud: cloud.data });
    assert.deepEqual(preview.sessions, { before: 2, after: 60 }, "불러오기 전 창: 일정 2건 → 60건");
  });

  test("B1 스냅샷 — 본인이 올리고 읽는다, 사진 원본은 들어 있지 않다", async () => {
    const pixel = `data:image/jpeg;base64,${"A".repeat(4000)}`;
    const snapshot = buildMigrationSnapshot({
      data: backupData(2, { members: [{ id: "m1", avatar: pixel }] }),
      photos: { m1: { front: [{ id: "p1", photoId: "p1", blobId: "blob-p1", src: pixel, view: "front" }] } },
      deviceId: "pcdevice01", appBuild: "143", at: new Date("2026-10-31T01:00:00Z"),
    });
    const { path } = await assertSucceeds(uploadMigrationSnapshot(storageFor(ME), ME, snapshot));
    const meta = await assertSucceeds(getMetadata(ref(storageFor(ME), path)));
    assert.equal(meta.contentType, "application/json");
    const stored = new TextDecoder().decode(await assertSucceeds(getBytes(ref(storageFor(ME), path))));
    assert.doesNotMatch(stored, /data:image/, "올라간 파일에 그림 원본이 없다");
    const parsed = JSON.parse(stored);
    assert.equal(parsed.photoManifest[0].blobId, "blob-p1", "사진은 목록(참조)만");
    assert.equal(parsed.photoManifest[0].record.src, undefined);
  });

  test("B2 스냅샷은 한 번 쓰면 덮지도 지우지도 못한다", async () => {
    const snapshot = buildMigrationSnapshot({ data: backupData(1), deviceId: "pcdevice01", at: new Date("2026-10-31T02:00:00Z") });
    const { path } = await uploadMigrationSnapshot(storageFor(ME), ME, snapshot);
    await assertFails(uploadMigrationSnapshot(storageFor(ME), ME, snapshot));
    await assertFails(deleteObject(ref(storageFor(ME), path)));
  });

  test("B3 다른 계정 · 비로그인은 스냅샷을 읽지도 쓰지도 못한다", async () => {
    const snapshot = buildMigrationSnapshot({ data: backupData(1), deviceId: "pcdevice01", at: new Date("2026-10-31T03:00:00Z") });
    const { path } = await uploadMigrationSnapshot(storageFor(ME), ME, snapshot);
    await assertFails(getMetadata(ref(storageFor(users.outsider), path)));
    await assertFails(getBytes(ref(storageFor(null), path)));
    const other = buildMigrationSnapshot({ data: backupData(1), deviceId: "intruder01", at: new Date("2026-10-31T03:00:00Z") });
    await assertFails(uploadMigrationSnapshot(storageFor(users.outsider), ME, other));
    await assertFails(uploadMigrationSnapshot(storageFor(null), ME, other));
  });

  test("B4 한도 밖 — 20MB 초과 · JSON 이 아닌 것 · 정해진 이름 밖은 거절", async () => {
    const at = (name) => ref(storageFor(ME), `users/${ME}/snapshots/${name}`);
    await assertFails(uploadBytes(at("big_1/db.json"), new Uint8Array(20 * 1024 * 1024 + 1), { contentType: "application/json" }));
    await assertFails(uploadBytes(at("type_1/db.json"), new Uint8Array([123, 125]), { contentType: "image/jpeg" }));
    await assertFails(uploadBytes(at("name_1/photo.jpg"), new Uint8Array([123, 125]), { contentType: "application/json" }));
    await assertFails(uploadBytes(at("bad.id/db.json"), new Uint8Array([123, 125]), { contentType: "application/json" }));
    await assertSucceeds(uploadBytes(at("ok_1/db.json"), new Uint8Array([123, 125]), { contentType: "application/json" }));
  });
});

/* ── 회원 인계 번호 (2026-12-05 대표 "내 자료 넘기기 해 봤는데 안 됐음") ──
   전에는 번호가 보낸 폰 안에만 있어 다른 폰에서 늘 "찾지 못했습니다" 였다. 이제 Storage 에 올리고 번호로 받는다. */
describe("회원 인계 번호 -- 다른 폰이 번호로 받는다", () => {
  const ME = users.instructor;
  const pack = (n) => JSON.stringify({ app: "pilateacher", kind: "handoff", ver: 2, from: "보내는 강사", members: Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `회원${i}` })), schedule: [] });

  test("H1 보낸 계정과 다른 계정(다른 폰)이 번호로 받고, 적용한 뒤 지운다", async () => {
    await assertSucceeds(putHandoff(storageFor(ME), ME, "ABCD2345", pack(3)));
    const text = await assertSucceeds(getHandoff(storageFor(users.outsider), "ABCD2345"));
    assert.equal(JSON.parse(text).members.length, 3, "다른 계정이 회원 3명을 받는다");
    await assertSucceeds(deleteHandoff(storageFor(users.outsider), "ABCD2345"));
    assert.equal(await getHandoff(storageFor(ME), "ABCD2345"), null, "지운 뒤에는 없다");
  });

  test("H2 비로그인은 받지도 올리지도 못하고, 목록은 아무도 못 본다", async () => {
    await putHandoff(storageFor(ME), ME, "WXYZ6789", pack(1));
    await assertFails(getBytes(ref(storageFor(null), handoffPath("WXYZ6789"))));
    await assertFails(putHandoff(storageFor(null), "anon", "QRST2345", pack(1)));
    await assertFails(listAll(ref(storageFor(ME), "handoffs")));
    await assertFails(listAll(ref(storageFor(ME), "handoffs/WXYZ6789")));
  });

  test("H3 같은 번호는 덮지 못하고, 남의 이름 · 이상한 번호 · JSON 아닌 것은 거절", async () => {
    await putHandoff(storageFor(ME), ME, "HJKL2345", pack(1));
    await assertFails(putHandoff(storageFor(users.outsider), users.outsider, "HJKL2345", pack(9)));
    await assertFails(putHandoff(storageFor(users.outsider), ME, "MNPQ2345", pack(1)), "올린 사람 칸을 남으로 못 적는다");
    await assertFails(uploadBytes(ref(storageFor(ME), "handoffs/abcd0001/pack.json"), new TextEncoder().encode("{}"), { contentType: "application/json", customMetadata: { from: ME } }));
    await assertFails(uploadBytes(ref(storageFor(ME), "handoffs/RSTU2345/pack.json"), new Uint8Array([1]), { contentType: "image/jpeg", customMetadata: { from: ME } }));
  });
});

/* ── PC 두 대: 다른 PC 가 지운 일정을 되살리지 않는다 (2026-10-31) ──────────────
   센터에는 PC 가 두 대인 곳이 많다. PC-A 가 지운 일정을 PC-B 가 아직 들고 있으면
   PC-B 를 열 때 "처음 맞추기" 가 그것을 예정으로 다시 썼다. 앱 코드 그대로 본다. */
describe("schedule publish — two PCs, no reviving what another PC cancelled", () => {
  const MEMBERS = [{ id: "m-1", name: "회원", orgClientId: "client-member", orgLocationId: "location-a" }];
  const entry = (extra = {}) => ({
    id: "pc-1", date: "2099-11-03", start: "19:00", end: "19:50", type: "개인레슨",
    attendees: [{ memberId: "m-1", status: "booked" }], ...extra,
  });
  const ME = users.instructor;
  /* App.jsx publishSchedule 과 같은 순서: 바뀐 것 → allowRevive (이번 저장에 새로 들어온
     것, 처음 맞추기는 없음) → 기기 id 와 함께 쓴다. */
  const publish = (deviceId, before, after, { initial = false } = {}) => {
    const beforeIds = new Set(before.map((item) => item.id));
    const documents = scheduleChanges({ before, after, members: MEMBERS, organizationId: ORG_A, instructorId: ME })
      .map((document) => ({ ...document, allowRevive: !initial && !beforeIds.has(document.lessonId) }));
    return publishScheduledLessons(ORG_A, documents, {
      store: createFirestoreLessonScheduleStore({ firestore: dbFor(ME) }), createdBy: ME, deviceId,
    });
  };
  const status = async (lessonId) => {
    let value = null;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const snapshot = await getDoc(doc(context.firestore(), "organizations", ORG_A, "lessons", lessonId));
      value = snapshot.exists() ? snapshot.data() : null;
    });
    return value;
  };
  const outcomes = (results) => results.map((item) => item.outcome);

  test("PC-A 가 지운 일정을 PC-B 의 처음 맞추기가 되살리지 않는다", async () => {
    await publish("pc-a", [], [entry()]);
    assert.deepEqual(outcomes(await publish("pc-a", [entry()], [])), ["written"], "PC-A 삭제");
    // PC-B 는 아직 그 일정을 들고 있다. 앱을 열면 오늘 이후 일정을 맞춘다.
    assert.deepEqual(outcomes(await publish("pc-b", [], [entry()], { initial: true })), ["cancelled_elsewhere"]);
    assert.equal((await status("pc-1")).status, "cancelled");
    // PC-B 에서 그 일정을 고쳐 저장해도 되살리지 않는다.
    assert.deepEqual(outcomes(await publish("pc-b", [entry()], [entry({ start: "20:00", end: "20:50" })])), ["cancelled_elsewhere"]);
    assert.equal((await status("pc-1")).status, "cancelled");
  });

  test("PC-A 의 출석 전원 취소도 PC-B 가 되살리지 않는다", async () => {
    await publish("pc-a", [], [entry()]);
    await publish("pc-a", [entry()], [entry({ attendees: [{ memberId: "m-1", status: "cancel" }] })]);
    assert.deepEqual(outcomes(await publish("pc-b", [], [entry()], { initial: true })), ["cancelled_elsewhere"]);
  });

  test("내가 지운 것을 내가 되돌리면 되살아난다 — 되돌리기 · 내 출석 취소 되돌리기", async () => {
    await publish("pc-a", [], [entry()]);
    await publish("pc-a", [entry()], []);
    assert.deepEqual(outcomes(await publish("pc-a", [], [entry()])), ["written"], "되돌리기");
    assert.equal((await status("pc-1")).status, "scheduled");
    const cancelled = entry({ attendees: [{ memberId: "m-1", status: "cancel" }] });
    await publish("pc-a", [entry()], [cancelled]);
    assert.deepEqual(outcomes(await publish("pc-a", [cancelled], [entry()])), ["written"], "같은 기기의 출석 취소 되돌리기");
    assert.equal((await status("pc-1")).status, "scheduled");
  });

  test("다른 PC 의 취소를 [다시 살리기] 로 되살릴 수는 있다 — 사람이 누른 것이다", async () => {
    await publish("pc-a", [], [entry()]);
    await publish("pc-a", [entry()], []);
    // 서버 번호를 모르는 채로는 되살리지 않는다 -- 그사이 PC-A 가 지웠다 (충돌).
    assert.deepEqual(outcomes(await publish("pc-b", [], [entry()])), ["conflict"]);
    // [다시 살리기] 는 서버 번호(2)를 들고 다시 쓴다 (App.jsx reapplyMine).
    const results = await publish("pc-b", [], [entry({ syncRevision: (await status("pc-1")).revision })]);
    assert.deepEqual(outcomes(results), ["written"]);
    assert.equal((await status("pc-1")).status, "scheduled");
    assert.equal((await status("pc-1")).updatedDevice, "pc-b");
  });
});

/* ── 서버 기준 동기화 1 · 2단계: 앱 코드 그대로 (2026-10-31) ────────────────────
   PC 두 대(pc-a · pc-b)가 같은 강사 계정으로 일정을 고친다. 보내기는
   publishScheduledLessons, 받기는 readMyLessons → mergeServerLessons, 확정은
   deductPass, 되돌리기는 reopenSettledLesson -- 앱이 부르는 함수 그대로다. */
describe("schedule sync — two PCs through the rules, the app code as is", () => {
  const ME = users.instructor;
  const MEMBERS = [{ id: "m-1", name: "회원", orgClientId: "client-member", orgLocationId: "location-a" }];
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const DAY = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`;
  const entry = (extra = {}) => ({
    id: "sync-1", date: DAY, start: "19:00", end: "19:50", type: "개인레슨", room: "1번룸",
    attendees: [{ memberId: "m-1", status: "booked" }], ...extra,
  });
  /* 기기 하나. 일정을 들고 있고, 보낸 결과의 번호를 적고(applyPublishedRevisions),
     서버를 읽어 합친다(mergeServerLessons) -- App.jsx 의 publishSchedule · 실시간 반영과 같다. */
  const device = (deviceId, userId = ME) => {
    let schedule = [];
    const store = createFirestoreLessonScheduleStore({ firestore: dbFor(userId) });
    return {
      get schedule() { return schedule; },
      set schedule(next) { schedule = next; },
      async save(after) {
        const before = schedule;
        const beforeIds = new Set(before.map((item) => item.id));
        const documents = scheduleChanges({ before, after, members: MEMBERS, organizationId: ORG_A, instructorId: ME })
          .map((document) => ({ ...document, allowRevive: !beforeIds.has(document.lessonId) }));
        schedule = after;
        const results = await publishScheduledLessons(ORG_A, documents, { store, createdBy: userId, deviceId });
        schedule = applyPublishedRevisions(schedule, results);
        return results.map((result) => result.outcome);
      },
      async pull() {
        const { from, to } = syncWindow(new Date());
        const docs = await readMyLessons({ firestore: dbFor(userId), organizationId: ORG_A, instructorId: ME, from, to });
        const merged = mergeServerLessons({ schedule, docs, rosterMembers: MEMBERS, staffName: "강사" });
        schedule = merged.schedule;
        return merged;
      },
      find(id = "sync-1") { return schedule.find((item) => item.id === id); },
    };
  };
  const server = async (id = "sync-1") => {
    let value = null;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const snapshot = await getDoc(doc(context.firestore(), "organizations", ORG_A, "lessons", id));
      value = snapshot.exists() ? snapshot.data() : null;
    });
    return value;
  };
  const lessonRef = (userId, id = "sync-1") => doc(dbFor(userId), "organizations", ORG_A, "lessons", id);

  test("T1 수정 번호 — 만들기 1, 고치기 2, 번호가 틀린 쓰기는 앱이 멈추고 규칙도 거절한다", async () => {
    const pcA = device("pc-a");
    assert.deepEqual(await pcA.save([entry()]), ["written"]);
    assert.equal((await server()).revision, 1);
    assert.equal(pcA.find().syncRevision, 1, "보낸 번호를 기기에 적는다");
    assert.deepEqual(await pcA.save([entry({ start: "20:00", end: "20:50", syncRevision: 1 })]), ["written"]);
    assert.equal((await server()).revision, 2);
    // 앱을 거치지 않고 번호를 건너뛰거나 되돌리는 쓰기는 규칙이 거절한다.
    await assertFails(setDoc(lessonRef(ME), { revision: 5, room: "x" }, { merge: true }));
    await assertFails(setDoc(lessonRef(ME), { revision: 2, room: "x" }, { merge: true }));
    await assertSucceeds(setDoc(lessonRef(ME), { revision: 3, room: "x" }, { merge: true }));
  });

  test("T2 옛 버전 쓰기 — 번호 없이 덮는 3단계 코드 모양은 거절, 번호 없던 옛 문서는 첫 쓰기 1로", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "lessons", "old-1"), {
        organizationId: ORG_A, lessonId: "old-1", status: "scheduled", clientIds: ["client-member"], instructorId: ME,
        startsAt: new Date(), lessonType: "1:1",
      });
    });
    // 옛 탭(3단계): 트랜잭션 안에서 읽고 번호 없이 merge 로 쓴다.
    const oldTab = dbFor(ME);
    await assertFails(runTransaction(oldTab, async (transaction) => {
      const reference = doc(oldTab, "organizations", ORG_A, "lessons", "old-1");
      await transaction.get(reference);
      transaction.set(reference, { organizationId: ORG_A, status: "scheduled", room: "옛탭" }, { merge: true });
    }));
    await assertFails(setDoc(lessonRef(ME, "old-new"), { organizationId: ORG_A, status: "scheduled", clientIds: ["client-member"] }));
    // 새 코드는 번호 없던 문서에 1 을 쓴다.
    const pcA = device("pc-a");
    pcA.schedule = [];
    assert.deepEqual(await pcA.save([entry({ id: "old-1" })]), ["written"]);
    assert.equal((await server("old-1")).revision, 1);
  });

  test("T3 PC 두 대가 같은 일정을 고침 — 늦은 쪽은 충돌, 받아서 다시 적용하면 두 수정이 다 남는다", async () => {
    const pcA = device("pc-a");
    const pcB = device("pc-b");
    await pcA.save([entry()]);
    await pcB.pull();
    assert.equal(pcB.find().syncRevision, 1, "PC-B 가 PC-A 의 일정을 받았다");
    const beforeA = pcA.find();
    // PC-B 가 방을 먼저 바꾼다.
    assert.deepEqual(await pcB.save([{ ...pcB.find(), room: "3번룸" }]), ["written"]);
    // PC-A 는 그걸 모르고 시간을 바꾼다 → 충돌, 쓰지 않는다.
    const mine = { ...beforeA, start: "21:00", end: "21:50" };
    assert.deepEqual(await pcA.save([mine]), ["conflict"]);
    assert.equal((await server()).room, "3번룸");
    assert.equal((await server()).revision, 2);
    // 실시간 반영으로 서버 것을 받고, [내 수정 다시 적용] -- 내가 바꾼 칸만 얹는다.
    await pcA.pull();
    assert.equal(pcA.find().room, "3번룸");
    const reapplied = reapplyChanges(pcA.find(), beforeA, mine);
    assert.deepEqual(await pcA.save([reapplied]), ["written"]);
    const stored = await server();
    assert.equal(stored.revision, 3);
    assert.equal(stored.room, "3번룸", "PC-B 의 수정");
    assert.equal(stored.startsAt.toDate().getHours(), 21, "PC-A 의 수정");
  });

  test("T4 삭제 대 수정 — 먼저 저장한 쪽이 이긴다, 되살리기는 사람이 누를 때만", async () => {
    // A 가 지우고 B 가 고친다.
    const pcA = device("pc-a");
    const pcB = device("pc-b");
    await pcA.save([entry()]);
    await pcB.pull();
    assert.deepEqual(await pcA.save([]), ["written"], "PC-A 삭제");
    assert.equal((await server()).status, "cancelled");
    assert.ok((await server()).deletedAt, "지운 것과 출석 전원 취소를 가른다");
    assert.deepEqual(await pcB.save([{ ...pcB.find(), room: "5번룸" }]), ["cancelled_elsewhere"]);
    const pulled = await pcB.pull();
    assert.deepEqual(pulled.removedIds, ["sync-1"], "PC-B 화면에서도 사라진다");
    // [다시 살리기] -- 서버 번호를 들고 다시 넣는다.
    assert.deepEqual(await pcB.save([entry({ syncRevision: (await server()).revision })]), ["written"]);
    assert.equal((await server()).status, "scheduled");

    // B 가 고친 뒤 A 가 지운다 → A 의 삭제는 충돌, 일정이 돌아온다.
    await pcA.pull();
    await pcB.save([{ ...pcB.find(), room: "6번룸" }]);
    assert.deepEqual(await pcA.save([]), ["conflict"]);
    assert.equal((await server()).status, "scheduled");
    await pcA.pull();
    assert.equal(pcA.find().room, "6번룸", "PC-A 에 고친 일정이 돌아온다");
  });

  test("T5 확정 잠금 — 확정은 예정 문서에 합쳐 쓰고, 다른 PC 의 수정은 막히며, 되돌리기는 대표만", async () => {
    const pcA = device("pc-a");
    const pcB = device("pc-b");
    await pcA.save([entry()]);
    await pcB.pull();
    let pass = null;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const snapshot = await getDoc(doc(context.firestore(), "organizations", ORG_A, "passes", PASS_A));
      pass = { id: snapshot.id, ...snapshot.data() };
    });
    await assertSucceeds(deductPass(ORG_A, pass, {
      instructorId: ME, createdBy: ME, occurredAt: new Date(`${DAY}T19:00:00`), isDeputyDirector: false,
      lessonId: "sync-1", attendanceByClientId: { "client-member": "attended" },
    }, { store: createFirestorePassStore({ firestore: dbFor(ME) }) }));
    const settled = await server();
    assert.equal(settled.status, "completed");
    assert.equal(settled.revision, 1, "확정은 번호를 바꾸지 않는다");
    assert.equal(settled.room, "1번룸", "합쳐 썼다 -- 일정 칸이 남아 확정을 되돌리면 다시 그린다");
    // PC-B 는 받아서 잠근다. 고쳐도 쓰이지 않는다.
    await pcB.pull();
    assert.ok(pcB.find().settledElsewhereAt, "다른 기기에서 확정됨");
    assert.deepEqual(await pcB.save([{ ...pcB.find(), room: "9번룸" }]), ["settled"]);
    // 일정 쓰기로 완료를 되돌리는 직접 쓰기는 거절된다 -- 강사도, 번호를 맞춰도.
    await assertFails(setDoc(lessonRef(ME), { status: "scheduled", revision: 2 }, { merge: true }));
    await assertFails(reopenSettledLesson(ORG_A, "sync-1", { firestore: dbFor(users.instructor) }));
    await assertFails(reopenSettledLesson(ORG_A, "sync-1", { firestore: dbFor(users.manager) }));
    // 대표가 확정을 되돌리면 예정으로, 번호 +1. PC-B 의 잠금이 풀린다.
    const reopened = await assertSucceeds(reopenSettledLesson(ORG_A, "sync-1", { firestore: dbFor(users.owner), updatedBy: users.owner }));
    assert.deepEqual(reopened, { outcome: "reopened", revision: 2 });
    const unlocked = await pcB.pull();
    assert.equal(unlocked.summary.unlocked, 1);
    assert.equal(pcB.find().settledElsewhereAt, undefined);
  });

  test("T6 두 PC 가 같은 수업을 확정 — 두 번째 차감은 거절된다", async () => {
    const pcA = device("pc-a");
    await pcA.save([entry()]);
    let pass = null;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const snapshot = await getDoc(doc(context.firestore(), "organizations", ORG_A, "passes", PASS_A));
      pass = { id: snapshot.id, ...snapshot.data() };
    });
    const settle = (userId) => deductPass(ORG_A, pass, {
      instructorId: ME, createdBy: userId, occurredAt: new Date(`${DAY}T19:00:00`), isDeputyDirector: false,
      lessonId: "sync-1", attendanceByClientId: { "client-member": "attended" },
    }, { store: createFirestorePassStore({ firestore: dbFor(userId) }) });
    await assertSucceeds(settle(ME));
    await assertFails(settle(ME), "같은 원장 항목(sync-1_deduct)을 다시 만들 수 없다");
  });

  test("T7 내 수업 일정 읽기 — 강사 본인은 된다, 다른 센터 · 회원 · 비로그인은 안 된다", async () => {
    await device("pc-a").save([entry()]);
    const { from, to } = syncWindow(new Date());
    const read = (userId) => readMyLessons({ firestore: dbFor(userId), organizationId: ORG_A, instructorId: ME, from, to });
    const mine = await assertSucceeds(read(ME));
    assert.deepEqual(mine.map((item) => item.id), ["sync-1"]);
    await assertFails(read(users.outsider));
    await assertFails(read(users.member));
    await assertFails(read(null));
  });
});

describe("schedule sync switch — runtimeConfig/scheduleSync", () => {
  test("로그인한 사람은 읽고, 앱에서는 아무도 쓰지 못한다 (대표 전용 통로뿐)", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "runtimeConfig", "scheduleSync"), { mode: "listed", userIds: [users.owner] });
    });
    await assertSucceeds(getDoc(doc(dbFor(users.instructor), "runtimeConfig", "scheduleSync")));
    await assertFails(getDoc(doc(dbFor(null), "runtimeConfig", "scheduleSync")));
    for (const userId of [users.owner, users.instructor]) {
      await assertFails(setDoc(doc(dbFor(userId), "runtimeConfig", "scheduleSync"), { mode: "all", userIds: [] }));
    }
  });
});

/* ── 회원 등록: 앱 코드 그대로 (2026-10-31) ─────────────────────────────────
   센터 계정의 회원 등록은 더보기 → 센터 회원 관리 한 곳이다. 등록 직후 명부를
   다시 읽으면 회원 탭 · 수업 등록의 회원 선택에 그 회원이 서는지, 다른 PC 가 먼저
   올린 같은 회원은 막히는지, 기기에만 있던 회원을 올리면 기록이 따라가는지 본다. */
describe("member registration — the app code through the rules", () => {
  const storeFor = (userId) => createFirestoreClientStore({ firestore: dbFor(userId) });
  const register = (userId, input, existingClients = []) => createClient(ORG_A, {
    locationId: "location-a", createdBy: userId, existingClients, ...input,
  }, { store: storeFor(userId), checkServer: true, newId: () => `reg-${String(input.phone).replace(/-/g, "")}` });
  /* App.jsx 와 같은 순서: 명부를 다시 읽어 기기 회원과 합친다. 수업 등록의 회원
     선택은 이 명부(rosterDb.members)에서 운영 중인 회원을 고른다. */
  const rosterAfterReload = async (userId, deviceMembers = []) => mergeRoster({
    clients: await listClients(ORG_A, { store: storeFor(userId) }),
    members: deviceMembers, passes: [], hideUnlinked: true,
  });

  test("대표가 등록하면 다시 읽은 명부 · 수업 등록 회원 선택에 바로 선다", async () => {
    await assertSucceeds(register(users.owner, { name: "새회원", phone: "010-7000-0001" }));
    const roster = await rosterAfterReload(users.owner);
    const added = roster.roster.find((member) => member.name === "새회원");
    assert.ok(added, "회원 탭 명부에 있다");
    assert.equal(added.status, "active", "수업 등록의 회원 선택은 운영 중인 회원을 고른다");
    assert.equal(added.orgClientId, "reg-01070000001", "서버 문서의 id 로 선다");
  });

  test("다른 PC 가 먼저 올린 같은 회원은 만들지 않는다 — 화면의 명부가 옛것이어도", async () => {
    await register(users.owner, { name: "중복회원", phone: "01070000002" });
    // PC-B 는 명부를 열어 둔 뒤라 그 회원을 모른다 (existingClients 비어 있음).
    await assert.rejects(
      register(users.manager, { name: "중복회원", phone: "010-7000-0002" }, []),
      (error) => error.code === "duplicate_phone" && error.sameName === true && error.existingClientId === "reg-01070000002",
    );
    await assert.rejects(
      register(users.manager, { name: "다른이름", phone: "01070000002" }, []),
      (error) => error.code === "duplicate_phone" && error.sameName === false,
    );
    const same = (await listClients(ORG_A, { store: storeFor(users.owner) })).filter((client) => client.phone === "01070000002");
    assert.equal(same.length, 1, "한 명뿐이다");
  });

  test("강사는 센터 명부에 등록하지 못한다 (규칙) — 기기 회원은 잇기만 한다", async () => {
    await assertFails(register(users.instructor, { name: "강사등록", phone: "01070000003" }));
  });

  test("기기에만 있던 회원을 올리면 연락처로 이어져 기록이 따라간다 — 지우지 않는다", async () => {
    const device = [{ id: "device-1", name: "기기회원", phone: "010-7000-0004", notes: [{ id: "n1", body: "기록" }] }];
    const before = await rosterAfterReload(users.owner, device);
    assert.deepEqual(before.unlinkedLocal.map((member) => member.id), ["device-1"], "센터에 등록되지 않은 회원 1명");
    assert.equal(before.roster.some((member) => member.id === "device-1"), false, "목록에는 없다");
    await assertSucceeds(register(users.owner, { name: "기기회원", phone: device[0].phone }));
    const after = await rosterAfterReload(users.owner, device);
    const linked = after.roster.find((member) => member.id === "device-1");
    assert.ok(linked, "같은 id 로 명부에 선다");
    assert.equal(linked.notes[0].body, "기록", "수업기록이 따라간다");
    assert.equal(after.unlinkedLocal.length, 0);
  });

  test("기기 회원을 기존 센터 회원과 이으면 그 회원으로 선다", async () => {
    await register(users.owner, { name: "센터회원", phone: "01070000005" });
    const device = [{ id: "device-2", name: "센터회원(기기)", phone: "", notes: [{ id: "n2", body: "기록2" }] }];
    const before = await rosterAfterReload(users.owner, device);
    const candidate = linkCandidates(before.roster).find((member) => member.name === "센터회원");
    assert.ok(candidate, "아직 이어지지 않은 센터 회원이 후보다");
    const { outcome, members } = linkDeviceMember(device, "device-2", candidate);
    assert.equal(outcome, "linked");
    const after = await rosterAfterReload(users.owner, members);
    assert.equal(after.roster.find((member) => member.id === "device-2")?.notes[0].body, "기록2");
  });
});

/* ── 스토어 폰 앱(1.1.43)의 확정은 규칙 2차 뒤에도 된다 (2026-10-31) ─────────────
   1.1.43 이 lessons 에 쓰는 길은 확정(deductPass) 하나다. 일정 문서를 번호 없이
   통째로 덮는다(batch.set, merge 없음). 그 배치에는 원장 · 회원권도 함께 들어
   있어, lessons 쓰기가 막히면 차감 전체가 실패한다. release/1-1-43 의 모양 그대로. */
describe("store app 1.1.43 settlement — still allowed after the revision rule", () => {
  const ME = users.instructor;
  const storeAppLesson = (lessonId) => ({
    organizationId: ORG_A, lessonId, clientId: "client-member", clientIds: ["client-member"],
    locationId: "location-a", instructorId: ME, startsAt: new Date(), status: "completed",
    createdAt: serverTimestamp(), createdBy: ME,
  });
  const seed = async (lessonId, data) => testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "organizations", ORG_A, "lessons", lessonId), data);
  });

  /* 1.1.43 의 확정 배치에서 lessons 에 닿는 두 줄: 수업 문서(통째로 덮기) + 참석 문서. */
  const storeAppBatch = (lessonId, body = storeAppLesson(lessonId)) => {
    const db = dbFor(ME);
    const batch = writeBatch(db);
    batch.set(doc(db, "organizations", ORG_A, "lessons", lessonId), body);
    batch.set(doc(db, "organizations", ORG_A, "lessons", lessonId, "participants", "client-member"), {
      organizationId: ORG_A, lessonId, clientId: "client-member", attendanceStatus: "attended",
    });
    return batch.commit();
  };

  test("새 문서 · 번호 없는 문서 · 웹이 번호를 붙인 예정 문서 — 모두 덮어 확정한다", async () => {
    await assertSucceeds(storeAppBatch("store-new"));
    await seed("store-old", { organizationId: ORG_A, status: "scheduled", clientIds: ["client-member"] });
    await assertSucceeds(storeAppBatch("store-old"));
    await seed("store-rev", { organizationId: ORG_A, status: "scheduled", clientIds: ["client-member"], revision: 4 });
    await assertSucceeds(storeAppBatch("store-rev"));
  });

  test("완료로 바꾸는 다른 길은 막힌다 — 같은 배치에 실제 확정이 없으면", async () => {
    const ref = (id) => doc(dbFor(ME), "organizations", ORG_A, "lessons", id);
    await seed("bypass", { organizationId: ORG_A, status: "scheduled", clientIds: ["client-member"], revision: 4 });
    // R1 번호를 그대로 두고 완료만 합쳐 쓰기 (새 코드 모양, 원장 없음)
    await assertFails(setDoc(ref("bypass"), { status: "completed" }, { merge: true }));
    // R2 회원권을 가리키지만 같은 배치에 원장 항목이 없다
    await assertFails(setDoc(ref("bypass"), { status: "completed", settledPassId: PASS_A }, { merge: true }));
    // R3 이미 있던 원장 항목을 가리킨다 (새로 생긴 차감이 아니다)
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "passes", PASS_A, "ledger", "bypass_deduct"), ledgerFixture(ORG_A, PASS_A, { lessonId: "bypass" }));
    });
    await assertFails(setDoc(ref("bypass"), { status: "completed", settledPassId: PASS_A }, { merge: true }));
    // R4 1.1.43 모양이지만 같은 배치에 참석 문서가 없다
    await assertFails(setDoc(ref("bypass"), storeAppLesson("bypass")));
    // R5 1.1.43 모양에 다른 칸을 얹었다
    await assertFails(storeAppBatch("bypass", { ...storeAppLesson("bypass"), room: "x" }));
    // R6 이미 참석 문서가 있는 수업(이미 확정됐던)을 1.1.43 모양으로 다시 완료로
    await seed("bypass-again", { organizationId: ORG_A, status: "scheduled", clientIds: ["client-member"], revision: 2 });
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "lessons", "bypass-again", "participants", "client-member"), {
        organizationId: ORG_A, lessonId: "bypass-again", clientId: "client-member", attendanceStatus: "attended",
      });
    });
    await assertFails(setDoc(ref("bypass-again"), storeAppLesson("bypass-again")));
    assert.equal((await (async () => { let v; await testEnv.withSecurityRulesDisabled(async (c) => { v = (await getDoc(doc(c.firestore(), "organizations", ORG_A, "lessons", "bypass"))).data(); }); return v; })()).status, "scheduled");
  });

  test("그래도 번호 없는 예정 쓰기(옛 탭)와 번호를 바꾸는 확정은 거절된다", async () => {
    await seed("store-guard", { organizationId: ORG_A, status: "scheduled", clientIds: ["client-member"], revision: 4 });
    const ref = doc(dbFor(ME), "organizations", ORG_A, "lessons", "store-guard");
    await assertFails(setDoc(ref, { organizationId: ORG_A, status: "scheduled", clientIds: ["client-member"] }));
    await assertFails(setDoc(ref, { ...storeAppLesson("store-guard"), revision: 9 }));
  });
});

describe("schedule sheet on two PCs — opened before the other PC's change arrived", () => {
  const ME = users.instructor;
  const MEMBERS = [{ id: "m-1", name: "회원", orgClientId: "client-member", orgLocationId: "location-a" }];
  const entry = (extra = {}) => ({
    id: "form-1", date: "2099-11-03", start: "19:00", end: "19:50", type: "개인레슨", room: "1번룸",
    attendees: [{ memberId: "m-1", status: "booked" }], ...extra,
  });
  const publish = (deviceId, before, after) => {
    const beforeIds = new Set(before.map((item) => item.id));
    return publishScheduledLessons(ORG_A, scheduleChanges({ before, after, members: MEMBERS, organizationId: ORG_A, instructorId: ME })
      .map((document) => ({ ...document, allowRevive: !beforeIds.has(document.lessonId) })),
    { store: createFirestoreLessonScheduleStore({ firestore: dbFor(ME) }), createdBy: ME, deviceId });
  };
  const pull = async (schedule) => {
    const { from, to } = { from: new Date(2099, 10, 1), to: new Date(2099, 11, 1) };
    const docs = await readMyLessons({ firestore: dbFor(ME), organizationId: ORG_A, instructorId: ME, from, to });
    return mergeServerLessons({ schedule, docs, rosterMembers: MEMBERS }).schedule;
  };

  test("PC-B 의 시트 저장이 거짓 충돌 없이 써지고, PC-A 가 그사이 바꾼 방을 지킨다", async () => {
    let pcA = [entry()];
    pcA = applyPublishedRevisions(pcA, await publish("pc-a", [], pcA));
    let pcB = await pull([]);
    const opened = pcB[0];                                     // PC-B 가 시트를 연다
    const roomChanged = [{ ...pcA[0], room: "3번룸" }];          // PC-A 가 방을 바꾼다
    pcA = applyPublishedRevisions(roomChanged, await publish("pc-a", pcA, roomChanged));
    pcB = await pull(pcB);                                     // 실시간 반영
    // 시트는 번호 없이, 열 때의 방으로 한 벌을 만든다. 바꾼 것은 시간뿐 (App.jsx ScheduleForm.submit).
    const { syncRevision: _dropped, ...formFields } = opened;
    const edited = { ...formFields, start: "21:00", end: "21:50" };
    // 고치기 전(시트 값을 통째로 바꿔 끼움)은 번호가 빠져 거짓 충돌이었다.
    assert.deepEqual((await publish("pc-b", pcB, [edited])).map((result) => result.outcome), ["conflict"]);
    const saved = [mergeFormEdit(pcB[0], opened, edited)];      // App.jsx saveSchedule
    const outcomes = (await publish("pc-b", pcB, saved)).map((result) => result.outcome);
    assert.deepEqual(outcomes, ["written"], "거짓 충돌이 없다");
    let stored;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      stored = (await getDoc(doc(context.firestore(), "organizations", ORG_A, "lessons", "form-1"))).data();
    });
    assert.equal(stored.room, "3번룸", "PC-A 의 수정을 지켰다");
    assert.equal(stored.startsAt.toDate().getHours(), 21, "PC-B 의 수정");
  });
});

/* ── 폰 출시 전 안전 수정 (2026-10-31): 앱 코드 그대로 ─────────────────────────
   폰은 스위치 하나로 보내기 · 받기를 함께 (sync-gate.js), 켠 계정의 첫 실행은 받은 뒤
   중복을 빼고 올리기, 확정 직전 중복 방지 (settlement-duplicate.js). */
describe("phone sync gate and settlement duplicate guard — the app code through the rules", () => {
  const ME = users.instructor;
  const MEMBERS = [{ id: "m-1", name: "회원", orgClientId: "client-member", orgLocationId: "location-a" }];
  const entry = (id, extra = {}) => ({
    id, date: "2099-11-03", start: "19:00", end: "19:50", type: "개인레슨",
    attendees: [{ memberId: "m-1", status: "booked" }], ...extra,
  });
  const store = () => createFirestoreLessonScheduleStore({ firestore: dbFor(ME) });
  const lessonsOnServer = async () => {
    let ids = [];
    await testEnv.withSecurityRulesDisabled(async (context) => {
      ids = (await getDocs(collection(context.firestore(), "organizations", ORG_A, "lessons"))).docs.map((d) => d.id).sort();
    });
    return ids.filter((id) => id !== "lesson-seed");
  };
  /* App.jsx publishSchedule 의 앞부분 그대로: 보내도 되는가 → 바뀐 것 → 보내기. */
  const phoneSave = async (syncOn, before, after) => {
    if (!schedulePublishAllowed({ native: true, syncOn })) return [];
    const documents = scheduleChanges({ before, after, members: MEMBERS, organizationId: ORG_A, instructorId: ME });
    return publishScheduledLessons(ORG_A, documents, { store: store(), createdBy: ME, deviceId: "phone-1" });
  };

  test("폰 · 스위치 꺼짐: 등록 · 수정 · 삭제 · 앱을 열 때 맞추기 모두 서버에 아무것도 쓰지 않는다", async () => {
    const before = await lessonsOnServer();
    await phoneSave(false, [], [entry("phone-1")]);
    await phoneSave(false, [entry("phone-1")], [entry("phone-1", { start: "20:00", end: "20:50" })]);
    await phoneSave(false, [entry("phone-1")], []);
    assert.equal(initialSyncMode({ native: true, syncOn: false, configLoaded: true }), INITIAL_SYNC.SKIP);
    assert.equal(initialSyncMode({ native: true, syncOn: false, configLoaded: false }), INITIAL_SYNC.WAIT, "스위치를 읽기 전에도 쓰지 않는다");
    assert.deepEqual(await lessonsOnServer(), before, "서버의 일정 문서가 하나도 늘지 않았다");
  });

  test("폰 · 스위치 켠 첫 실행: 받은 뒤 PC 의 같은 수업과 겹치는 것은 올리지 않고 나머지만 올린다", async () => {
    // PC 가 먼저 넣은 수업 (웹은 늘 보낸다).
    await publishScheduledLessons(ORG_A, scheduleChanges({ before: [], after: [entry("pc-1")], members: MEMBERS, organizationId: ORG_A, instructorId: ME }),
      { store: store(), createdBy: ME, deviceId: "pc-1" });
    // 폰에는 같은 수업이 따로(phone-twin), 그리고 폰에만 있는 수업(phone-only).
    const phoneSchedule = [entry("phone-twin"), entry("phone-only", { start: "21:00", end: "21:50" })];
    assert.equal(initialSyncMode({ native: true, syncOn: true, configLoaded: true }), INITIAL_SYNC.AFTER_PULL);
    const docs = await readMyLessons({ firestore: dbFor(ME), organizationId: ORG_A, instructorId: ME, from: new Date(2099, 10, 1), to: new Date(2099, 11, 1) });
    const merged = mergeServerLessons({ schedule: phoneSchedule, docs, rosterMembers: MEMBERS });
    assert.deepEqual(merged.duplicates, [{ serverId: "pc-1", localId: "phone-twin" }], "중복 의심으로 보여 준다");
    const plan = initialUploadPlan({ upcoming: merged.schedule, duplicates: merged.duplicates });
    await phoneSave(true, [], plan.upload);
    assert.deepEqual(await lessonsOnServer(), ["pc-1", "phone-only"], "겹친 수업은 올라가지 않았다 -- 회원 앱에 두 번 보이지 않는다");
    assert.ok(merged.schedule.some((item) => item.id === "phone-twin"), "폰의 것도 지우지 않았다");
  });

  test("확정 직전 중복 방지: PC 에서 확정된 같은 수업이 있으면 폰의 다른 수업은 확정하지 않는다", async () => {
    const yesterday = new Date(Date.now() - 86400000);
    const DAY = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`;
    let pass = null;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const snapshot = await getDoc(doc(context.firestore(), "organizations", ORG_A, "passes", PASS_A));
      pass = { id: snapshot.id, ...snapshot.data() };
    });
    const pcLesson = { id: "dup-pc", date: DAY, start: "19:00", attendees: [{ memberId: "m-1", status: "done" }] };
    await assertSucceeds(deductPass(ORG_A, pass, {
      instructorId: ME, createdBy: ME, occurredAt: settlementTime(pcLesson), isDeputyDirector: false,
      lessonId: "dup-pc", attendanceByClientId: { "client-member": "attended" },
    }, { store: createFirestorePassStore({ firestore: dbFor(ME) }) }));
    const phoneLesson = { ...pcLesson, id: "dup-phone" };
    // App.jsx settleLesson 그대로: 서버에서 같은 시각 · 이 회원의 확정된 수업 → 판정.
    const serverLessons = await assertSucceeds(findCompletedLessonsAt({
      firestore: dbFor(ME), organizationId: ORG_A, clientIds: ["client-member"], startsAt: settlementTime(phoneLesson),
    }));
    assert.deepEqual(findDuplicateSettlement({ lesson: phoneLesson, schedule: [], serverLessons, clientIds: ["client-member"], instructorId: ME }),
      { source: "server", lessonId: "dup-pc" });
    // 같은 수업의 두 번째 차감(듀엣의 다른 회원권)은 막지 않는다.
    assert.equal(findDuplicateSettlement({ lesson: pcLesson, schedule: [], serverLessons, clientIds: ["client-member"], instructorId: ME }), null);
    // 다른 강사가 같은 시각에 확정한 수업은 막지 않는다.
    assert.equal(findDuplicateSettlement({ lesson: phoneLesson, schedule: [], serverLessons, clientIds: ["client-member"], instructorId: "other-teacher" }), null);
    // 같은 시각의 다른 회원은 서버에서 찾지도 않는다.
    const otherMember = await findCompletedLessonsAt({ firestore: dbFor(ME), organizationId: ORG_A, clientIds: ["client-other"], startsAt: settlementTime(phoneLesson) });
    assert.deepEqual(otherMember, []);
  });

  test("확정 직전 확인 읽기는 센터 직원만 — 다른 센터 · 회원 · 비로그인은 거절", async () => {
    const read = (userId) => findCompletedLessonsAt({ firestore: dbFor(userId), organizationId: ORG_A, clientIds: ["client-member"], startsAt: new Date(2026, 9, 30, 19, 0) });
    await assertSucceeds(read(ME));
    await assertFails(read(users.outsider));
    await assertFails(read(users.member));
    await assertFails(read(null));
  });
});

/* ── 본인 전용 일정 (2026-10-31, 동기화 3단계): 앱 코드 그대로 ──────────────────
   users/{uid}/scheduleItems -- 그 계정 본인만. private-items.js 가 문서를 만들고
   private-schedule-repository.js 가 쓰고 읽는다. */
describe("private schedule items — only the owner of the account, the app code as is", () => {
  const ME = users.instructor;
  const SCHEDULE = [
    { id: "p-1", personal: true, title: "상담", date: "2099-11-03", start: "10:00", end: "10:30", memo: "허리 통증 상담" },
    { id: "g-1", type: "그룹", date: "2099-11-03", start: "11:00", end: "11:50", groupCount: 4, attendees: [], memo: "코어 집중" },
    { id: "L-1", type: "개인레슨", date: "2099-11-03", start: "19:00", end: "19:50", memo: "어깨 주의", attendees: [{ memberId: "m-1" }] },
  ];
  const itemRef = (userId, itemId, owner = ME) => doc(dbFor(userId), "users", owner, "scheduleItems", itemId);
  const stored = async (owner = ME) => {
    let docs = [];
    await testEnv.withSecurityRulesDisabled(async (context) => {
      docs = (await getDocs(collection(context.firestore(), "users", owner, "scheduleItems"))).docs.map((d) => ({ id: d.id, ...d.data() }));
    });
    return docs;
  };
  /* App 이 할 일 그대로: 스위치 → 바뀐 것 → 쓰기 → 번호 적기. */
  const save = async (deviceId, syncOn, before, after, userId = ME) => {
    if (!privateSyncAllowed({ syncOn })) return [];
    const documents = privateChanges({ before: privateDocuments(before), after: privateDocuments(after) });
    return publishPrivateItems(userId, documents, { store: createFirestorePrivateItemStore({ firestore: dbFor(userId) }), deviceId });
  };
  const empty = { schedule: [] };
  const full = { schedule: SCHEDULE };

  test("스위치가 꺼지면 웹 · 폰 모두 서버에 아무것도 쓰지 않는다 — 문서 0건", async () => {
    await save("pc-a", false, empty, full);
    await save("phone", false, empty, full);
    assert.equal((await stored()).length, 0);
  });

  test("본인은 쓰고 읽는다 — 개인 일정 · 그룹 수업 두 종류, 번호 1부터, 메모 없이", async () => {
    const results = await save("pc-a", true, empty, full);
    assert.deepEqual(results.map((result) => result.outcome), ["written", "written"]);
    const docs = await stored();
    assert.deepEqual(docs.map((item) => item.kind).sort(), ["group", "personal"]);
    assert.ok(docs.every((item) => item.revision === 1));
    assert.ok(docs.every((item) => !("memo" in item)), "개인 일정 · 그룹 수업의 메모는 서버에 없다");
    const { from, to } = { from: "2099-10-01", to: "2099-12-31" };
    const read = await assertSucceeds(readPrivateItems({ firestore: dbFor(ME), uid: ME, from, to }));
    assert.equal(read.length, 2);
  });

  test("본인이라도 제외한 것은 서버가 거절한다 — 수업 메모 · 상담 메모 · 회원 목표 · 일정 메모", async () => {
    const write = (itemId, data) => setDoc(itemRef(ME, itemId), { itemId, revision: 1, ...data });
    await assertFails(write("memo_L-1", { kind: "lessonMemo", lessonId: "L-1", date: "2099-11-03", memo: "어깨 주의" }), "수업 메모");
    await assertFails(write("note_n-1", { kind: "consultNote", noteId: "n-1", clientId: "client-member", body: "허리 통증" }), "상담 메모");
    await assertFails(write("goal_client-member", { kind: "memberGoal", clientId: "client-member", goal: "자세" }), "회원 목표");
    for (const [field, value] of [["goal", "자세"], ["focus", ["허리"]], ["goalWeight", 54], ["goalFat", 24], ["body", "상담"], ["clientId", "client-member"]]) {
      await assertFails(write("sch_x", { kind: "personal", title: "상담", [field]: value }), `개인 일정에 ${field} 칸`);
    }
    await assertFails(write("sch_x", { kind: "personal", title: "상담", memo: "허리 통증" }), "개인 일정의 메모 칸");
    await assertFails(write("sch_x", { kind: "group", groupCount: 4, memo: "코어 집중" }), "그룹 수업의 메모 칸");
    await assertSucceeds(write("sch_x", { kind: "personal", title: "상담", date: "2099-11-03", start: "10:00", end: "10:30" }));
    await assertFails(setDoc(itemRef(ME, "sch_x"), { memo: "나중에 덧붙이기", revision: 2 }, { merge: true }), "고치기로 메모를 덧붙이는 것도");
    assert.equal((await stored()).length, 1);
  });

  test("대표 · 총괄매니저 · FC매니저 · 다른 강사 · 회원 · 비로그인은 읽지도 쓰지도 못한다", async () => {
    await save("pc-a", true, empty, full);
    const strangers = [users.owner, users.area_manager, users.manager, users.staff, users.member, users.outsider, null];
    for (const userId of strangers) {
      await assertFails(getDoc(itemRef(userId, "sch_p-1")));
      await assertFails(getDocs(collection(dbFor(userId), "users", ME, "scheduleItems")));
      await assertFails(readPrivateItems({ firestore: dbFor(userId), uid: ME, from: "2099-10-01", to: "2099-12-31" }));
      await assertFails(setDoc(itemRef(userId, "sch_x"), { itemId: "sch_x", kind: "personal", title: "x", revision: 1 }));
      await assertFails(setDoc(itemRef(userId, "sch_p-1"), { title: "덮기", revision: 2 }, { merge: true }));
    }
    // 다른 강사가 자기 자리에 쓰는 것은 된다 -- 남의 자리만 막힌다.
    await assertSucceeds(setDoc(doc(dbFor(users.owner), "users", users.owner, "scheduleItems", "sch_own"), { itemId: "sch_own", kind: "personal", title: "대표 본인", revision: 1 }));
  });

  test("규칙의 모양 — 번호 1로 만들고 +1로 고친다, 지우지 못한다, 모르는 종류 · 칸은 거절", async () => {
    const ref = itemRef(ME, "sch_rule");
    await assertFails(setDoc(ref, { itemId: "sch_rule", kind: "personal", title: "x" }), "번호 없는 만들기");
    await assertSucceeds(setDoc(ref, { itemId: "sch_rule", kind: "personal", title: "x", revision: 1 }));
    await assertFails(setDoc(ref, { title: "y", revision: 1 }, { merge: true }), "번호를 올리지 않은 고치기");
    await assertFails(setDoc(ref, { title: "y", revision: 3 }, { merge: true }), "번호를 건너뛴 고치기");
    await assertSucceeds(setDoc(ref, { title: "y", revision: 2 }, { merge: true }));
    await assertFails(deleteDoc(ref));
    await assertFails(setDoc(itemRef(ME, "sch_bad"), { itemId: "sch_bad", kind: "aiRecord", revision: 1 }), "AI 수업기록 같은 다른 종류");
    await assertFails(setDoc(itemRef(ME, "sch_bad"), { itemId: "sch_bad", kind: "personal", memberName: "하나", revision: 1 }), "닫힌 칸 목록 밖");
    await assertFails(setDoc(itemRef(ME, "sch_bad"), { itemId: "다른id", kind: "personal", revision: 1 }), "문서 id 와 다른 itemId");
  });

  test("PC 두 대 — 받아서 합치고, 늦은 쪽은 충돌, 지운 것은 지운 표시로 전해진다", async () => {
    await save("pc-a", true, empty, full);
    // PC-B 는 받아서 합친다 (아직 아무것도 없는 기기).
    const docs = await readPrivateItems({ firestore: dbFor(ME), uid: ME, from: "2099-10-01", to: "2099-12-31" });
    const pcBLocal = [{ id: "L-1", type: "개인레슨", date: "2099-11-03", start: "19:00", memo: "PC-B 에만 있는 메모", attendees: [{ memberId: "m-1" }] }];
    const merged = mergePrivateItems({ schedule: pcBLocal, docs });
    assert.equal(merged.schedule.find((entry) => entry.id === "p-1")?.title, "상담");
    assert.equal(merged.schedule.find((entry) => entry.id === "p-1")?.memo, "", "메모는 따라오지 않는다");
    assert.equal(merged.schedule.find((entry) => entry.id === "g-1")?.groupCount, 4);
    assert.equal(merged.schedule.find((entry) => entry.id === "L-1")?.memo, "PC-B 에만 있는 메모", "기기 값은 그대로");
    // PC-A 가 그룹 인원을 고친 뒤, 옛 번호를 든 PC-B 의 고치기는 충돌.
    const pcAFull = { schedule: SCHEDULE.map((entry) => ({ ...entry, privateRevision: 1 })) };
    const pcANext = { schedule: pcAFull.schedule.map((entry) => (entry.id === "g-1" ? { ...entry, groupCount: 5 } : entry)) };
    assert.deepEqual((await save("pc-a", true, pcAFull, pcANext)).map((result) => result.outcome), ["written"]);
    const pcBBefore = { schedule: merged.schedule };
    const pcBAfter = { schedule: merged.schedule.map((entry) => (entry.id === "g-1" ? { ...entry, groupCount: 6 } : entry)) };
    assert.deepEqual((await save("pc-b", true, pcBBefore, pcBAfter)).map((result) => result.outcome), ["conflict"]);
    // 메모만 고치면 보낼 것이 없다.
    const memoOnly = { schedule: pcANext.schedule.map((entry) => ({ ...entry, memo: "PC-A 새 메모" })) };
    assert.deepEqual(await save("pc-a", true, pcANext, memoOnly), []);
    // PC-A 가 상담 일정을 지운다 → 지운 표시. PC-B 가 받으면 사라진다.
    const removed = { ...pcANext, schedule: pcANext.schedule.filter((entry) => entry.id !== "p-1") };
    await save("pc-a", true, pcANext, removed);
    const after = await readPrivateItems({ firestore: dbFor(ME), uid: ME, from: "2099-10-01", to: "2099-12-31" });
    assert.ok(after.find((item) => item.itemId === "sch_p-1").deletedAt, "지우지 않고 표시");
    const pcB = mergePrivateItems({ schedule: merged.schedule, docs: after });
    assert.equal(pcB.schedule.some((entry) => entry.id === "p-1"), false);
  });
});

/* ── FC매니저는 맡은 지점 안의 강사만 담당으로 (2026-11-04 대표) ─────────────
   발급과 담당 교체 둘 다. 대표 · 총괄매니저는 묻지 않는다 (타지점 지원 배정). */
describe("FC매니저의 담당 강사는 맡은 지점 안에서만", () => {
  const LOC_MINE = "loc-mine";
  const LOC_FAR = "loc-far";
  const INSTRUCTORS = {
    "inst-near": { locationId: LOC_MINE },
    "inst-far": { locationId: LOC_FAR },
    "inst-dual": { locationId: LOC_FAR, locationIds: [LOC_FAR, LOC_MINE] },
    "inst-nowhere": {},
  };
  const seedScope = async (managerScope) => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.manager}`), {
        organizationId: ORG_A, userId: users.manager, role: "manager", status: "active", ...managerScope,
      });
      for (const [userId, scope] of Object.entries(INSTRUCTORS)) {
        await setDoc(doc(db, "memberships", `${ORG_A}_${userId}`), {
          organizationId: ORG_A, userId, role: "instructor", status: "active", ...scope,
        });
      }
      /* 이 묶음은 강사의 지점만 잰다. 회원권은 FC매니저의 지점에 둔다 -- 회원권 지점은
         아래 "맡은 지점의 회원권만" 묶음이 따로 잰다 (2026-11-15). */
      await updateDoc(doc(db, "organizations", ORG_A, "passes", PASS_A), { locationId: LOC_MINE });
    });
  };
  const issue = (userId, passId, instructorId) => setDoc(
    doc(dbFor(userId), "organizations", ORG_A, "passes", passId),
    passFixture(ORG_A, passId, { instructorId, locationId: LOC_MINE }),
  );
  const handOver = async (userId, instructorId) => {
    const db = dbFor(userId), passRef = doc(db, "organizations", ORG_A, "passes", PASS_A);
    const prior = (await getDoc(passRef)).data();
    const batch = writeBatch(db);
    batch.update(passRef, { instructorId, handedOver: true });
    batch.update(doc(db, "organizations", ORG_A, "clients", "client-member"), { [`photoAccessRevoked.${prior.instructorId}`]: true, [`photoAccessRevoked.${instructorId}`]: false });
    return batch.commit();
  };

  beforeEach(async () => { await seedScope({ locationId: LOC_MINE, locationIds: [LOC_MINE] }); });

  test("발급 — 맡은 지점 강사 · 겸직 · 지점 없는 강사는 되고, 다른 지점 · 소속 없는 강사는 막힌다", async () => {
    await assertSucceeds(issue(users.manager, "fc-near", "inst-near"));
    await assertSucceeds(issue(users.manager, "fc-dual", "inst-dual"));
    await assertSucceeds(issue(users.manager, "fc-nowhere", "inst-nowhere"));
    await assertFails(issue(users.manager, "fc-far", "inst-far"));
    await assertFails(issue(users.manager, "fc-ghost", "inst-ghost"));
  });

  test("담당 교체 — 같은 선", async () => {
    await assertSucceeds(handOver(users.manager, "inst-near"));
    await assertSucceeds(handOver(users.manager, "inst-dual"));
    await assertFails(handOver(users.manager, "inst-far"));
    await assertFails(handOver(users.manager, "inst-ghost"));
  });

  test("대표 · 총괄매니저는 다른 지점 강사도 지정한다 (타지점 지원)", async () => {
    for (const userId of [users.owner, users.area_manager]) {
      await assertSucceeds(issue(userId, `top-far-${userId}`, "inst-far"), userId);
    }
    await assertSucceeds(handOver(users.owner, "inst-far"));
  });

  test("지점이 둘인 FC매니저는 둘 다 맡은 지점이다", async () => {
    await seedScope({ locationId: LOC_MINE, locationIds: [LOC_MINE, LOC_FAR] });
    await assertSucceeds(issue(users.manager, "fc-two-far", "inst-far"));
  });

  test("옛 한 칸(locationId)만 있는 FC매니저도 같은 판정", async () => {
    await seedScope({ locationId: LOC_MINE });
    await assertSucceeds(issue(users.manager, "fc-old-near", "inst-near"));
    await assertFails(issue(users.manager, "fc-old-far", "inst-far"));
  });

  test("FC매니저의 지점이 비어 있으면 막지 않는다 (앱과 같은 판단)", async () => {
    await seedScope({});
    await assertSucceeds(issue(users.manager, "fc-empty-far", "inst-far"));
  });
});

/* ── FC매니저는 맡은 지점의 회원권만 고친다 (2026-11-15 대표) ─────────────────
   발급 · 잔여 줄이기 · 만료일 · 갓 발급 취소 · 담당 교체, 그리고 그 원장 항목.
   대표 · 총괄매니저는 묻지 않는다. 차감은 수업한 사람의 일이라 여기 없다. */
describe("FC매니저는 맡은 지점의 회원권만", () => {
  const LOC_MINE = "loc-mine";
  const LOC_FAR = "loc-far";
  const passAt = (db, passId) => doc(db, "organizations", ORG_A, "passes", passId);
  const ledgerAt = (db, passId, entryId) => doc(db, "organizations", ORG_A, "passes", passId, "ledger", entryId);
  const seedScope = async (managerScope, passLocations = { "pass-mine": LOC_MINE, "pass-mine-fresh": LOC_MINE, "pass-far": LOC_FAR, "pass-far-fresh": LOC_FAR }) => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.manager}`), {
        organizationId: ORG_A, userId: users.manager, role: "manager", status: "active", ...managerScope,
      });
      for (const [passId, locationId] of Object.entries(passLocations)) {
        await setDoc(doc(db, "organizations", ORG_A, "passes", passId), passFixture(ORG_A, passId, { locationId }));
      }
    });
  };
  const entry = (passId, locationId, userId, body) => ({
    organizationId: ORG_A, passId, clientId: "client-member", locationId,
    occurredAt: hoursAgo(1), createdAt: serverTimestamp(), createdBy: userId, ...body,
  });
  const adjustDown = (userId, passId, locationId) => {
    const db = dbFor(userId);
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, passId, `adj-${userId}-${passId}`), entry(passId, locationId, userId, { type: "adjust", delta: -2, reason: "실제 잔여와 맞춤" }));
    batch.update(passAt(db, passId), { remainingCount: increment(-2) });
    return batch.commit();
  };
  const moveExpiry = async (userId, passId, locationId) => {
    const db = dbFor(userId);
    let prior = null;
    await testEnv.withSecurityRulesDisabled(async (context) => { prior = (await getDoc(passAt(context.firestore(), passId))).data(); });
    const next = Timestamp.fromDate(new Date(Date.now() + 240 * 24 * 60 * 60 * 1000));
    const batch = writeBatch(db);
    batch.set(ledgerAt(db, passId, `exp-${userId}-${passId}`), entry(passId, locationId, userId, {
      type: "expiry", delta: 0, previousExpiresAt: prior.expiresAt, newExpiresAt: next, reason: "홀딩 60일",
    }));
    batch.update(passAt(db, passId), { expiresAt: next });
    return batch.commit();
  };
  const cancelFresh = (userId, passId, locationId) => setDoc(ledgerAt(dbFor(userId), passId, `cancel-${userId}-${passId}`),
    entry(passId, locationId, userId, { type: "cancel", delta: -20, reason: "잘못 발급했습니다" }));
  const handOver = async (userId, passId) => {
    const db = dbFor(userId);
    const batch = writeBatch(db);
    // 같은 강사로 두고 넘겨받음 표시만 -- 강사 지점은 위 묶음이 잰다. 여기서는 회원권 지점만.
    batch.update(passAt(db, passId), { instructorId: users.instructor, handedOver: true });
    return batch.commit();
  };
  const issue = (userId, passId, locationId) => setDoc(passAt(dbFor(userId), passId), passFixture(ORG_A, passId, { locationId }));

  beforeEach(async () => { await seedScope({ locationId: LOC_MINE, locationIds: [LOC_MINE] }); });

  test("맡은 지점 회원권은 지금처럼 고친다", async () => {
    await assertSucceeds(adjustDown(users.manager, "pass-mine", LOC_MINE));
    await assertSucceeds(moveExpiry(users.manager, "pass-mine", LOC_MINE));
    // 취소는 갓 발급하고 안 쓴 회원권만이라 따로 세운 것으로.
    await assertSucceeds(cancelFresh(users.manager, "pass-mine-fresh", LOC_MINE));
    await assertSucceeds(issue(users.manager, "issue-mine", LOC_MINE));
  });

  test("다른 지점 회원권은 잔여 · 만료일 · 취소 · 발급 모두 막힌다 -- 원장 항목 하나만으로도", async () => {
    await assertFails(adjustDown(users.manager, "pass-far", LOC_FAR));
    await assertFails(moveExpiry(users.manager, "pass-far", LOC_FAR));
    await assertFails(cancelFresh(users.manager, "pass-far-fresh", LOC_FAR));
    await assertFails(issue(users.manager, "issue-far", LOC_FAR));
    /* 회원권 문서만 고치는 옛 코드도 막힌다. -1 은 아니다 -- 그것은 수업한 사람의 차감 모양이고
       대타 수업이 지점을 넘으므로 일부러 묻지 않는다. 조정 모양(-2)으로 잰다. */
    await assertFails(updateDoc(passAt(dbFor(users.manager), "pass-far"), { remainingCount: increment(-2) }));
    await assertFails(updateDoc(passAt(dbFor(users.manager), "pass-far"), { expiresAt: Timestamp.fromDate(new Date(2030, 0, 1)) }));
  });

  test("담당 교체도 같은 선", async () => {
    await assertSucceeds(handOver(users.manager, "pass-mine"));
    await assertFails(handOver(users.manager, "pass-far"));
  });

  test("대표 · 총괄매니저는 지점을 묻지 않는다", async () => {
    for (const userId of [users.owner, users.area_manager]) {
      await seedScope({ locationId: LOC_MINE, locationIds: [LOC_MINE] });
      await assertSucceeds(adjustDown(userId, "pass-far", LOC_FAR), userId);
      await assertSucceeds(moveExpiry(userId, "pass-far", LOC_FAR), userId);
    }
  });

  test("지점이 둘인 FC매니저 · 옛 한 칸만 있는 FC매니저", async () => {
    await seedScope({ locationId: LOC_MINE, locationIds: [LOC_MINE, LOC_FAR] });
    await assertSucceeds(adjustDown(users.manager, "pass-far", LOC_FAR));
    await seedScope({ locationId: LOC_MINE });
    await assertSucceeds(adjustDown(users.manager, "pass-mine", LOC_MINE));
    await assertFails(adjustDown(users.manager, "pass-far", LOC_FAR));
  });

  test("FC매니저 지점이 비었거나 회원권 지점이 비었으면 막지 않는다 (instructorInManagerScope 와 같은 판단)", async () => {
    await seedScope({});
    await assertSucceeds(adjustDown(users.manager, "pass-far", LOC_FAR));
    await seedScope({ locationId: LOC_MINE, locationIds: [LOC_MINE] }, { "pass-blank": "" });
    // 원장 항목은 지점이 필수라 회원권 문서 쪽 문만 잰다.
    await assertSucceeds(updateDoc(passAt(dbFor(users.manager), "pass-blank"), { remainingCount: increment(-2) }));
  });
});

/* ── 회원 이름 수정 · 보관의 감사 기록 (2026-11-04 대표) ────────────────────
   대표 · 총괄매니저 · FC매니저 (canRegisterClient). 이름은 기록에 담지 못한다. */
describe("회원 이름 수정 · 보관 기록은 회원을 등록하는 사람만, 이름 없이", () => {
  const entry = (role, action, extra = {}) => ({
    organizationId: ORG_A, actorId: users[role], actorRole: role, action,
    createdAt: serverTimestamp(), targetId: "client-member", clientId: "client-member", ...extra,
  });
  const write = (role, id, data) => setDoc(doc(dbFor(users[role]), "auditLogs", id), data);

  test("대표 · 총괄매니저 · FC매니저는 남기고, 강사 · 직원은 못 남긴다", async () => {
    for (const role of ["owner", "area_manager", "manager"]) {
      await assertSucceeds(write(role, `rename-${role}`, entry(role, "client_renamed")), role);
      await assertSucceeds(write(role, `archive-${role}`, entry(role, "client_archived", { enabled: true })), role);
    }
    for (const role of ["instructor", "staff"]) {
      await assertFails(write(role, `rename-${role}`, entry(role, "client_renamed")), role);
      await assertFails(write(role, `archive-${role}`, entry(role, "client_archived", { enabled: false })), role);
    }
  });

  test("이름 칸은 받지 않는다", async () => {
    await assertFails(write("owner", "rename-with-name", entry("owner", "client_renamed", { name: "새 이름" })));
    await assertFails(write("owner", "rename-with-prev", entry("owner", "client_renamed", { previousName: "옛 이름" })));
  });

  test("FC매니저: 회원 이름 update 와 기록을 한 배치로", async () => {
    const db = dbFor(users.manager);
    const batch = writeBatch(db);
    batch.update(doc(db, "organizations", ORG_A, "clients", "client-member"), { name: "새 이름" });
    batch.set(doc(db, "auditLogs", "rename-batch"), entry("manager", "client_renamed"));
    await assertSucceeds(batch.commit());
  });

  test("보관 필드도 같은 배치로 쓰이고, 회원 문서 삭제는 여전히 막힌다", async () => {
    const db = dbFor(users.owner);
    const batch = writeBatch(db);
    batch.update(doc(db, "organizations", ORG_A, "clients", "client-member"), {
      archived: true, archivedAt: serverTimestamp(), archivedBy: users.owner,
    });
    batch.set(doc(db, "auditLogs", "archive-batch"), entry("owner", "client_archived", { enabled: true }));
    await assertSucceeds(batch.commit());
    await assertFails(deleteDoc(doc(db, "organizations", ORG_A, "clients", "client-member")));
  });
});

/* ── 회원 수업 알림 (2026-11-07, 지시서 2차) ─────────────────────────────────
   기기 토큰 · 알림 설정(memberPush) · 보낸 기록(notificationSends) · 훑은 자리
   (notificationState) · 스위치(runtimeConfig/memberPush) 는 **서버만** 읽고 쓴다.
   회원 앱은 memberPushSettings 통로로만 간다. 규칙에 문을 내지 않았다 -- 맨 아래의
   "전부 거부" 가 막는다. 그 사실을 여기서 고정한다. */
describe("회원 수업 알림 문서는 서버만", () => {
  test("회원 · 대표 · 강사 누구도 앱에서 읽거나 쓰지 못한다", async () => {
    for (const userId of [users.member, users.owner, users.instructor]) {
      const db = dbFor(userId);
      await assertFails(getDoc(doc(db, "memberPush", userId)), `${userId} memberPush 읽기`);
      await assertFails(setDoc(doc(db, "memberPush", userId), { prefs: { lesson30h: false } }), `${userId} memberPush 쓰기`);
      await assertFails(getDoc(doc(db, "notificationSends", "L1_c1_lesson30m")), `${userId} 보낸 기록 읽기`);
      await assertFails(setDoc(doc(db, "notificationSends", "L1_c1_lesson30m"), { status: "sent" }), `${userId} 보낸 기록 쓰기`);
      await assertFails(setDoc(doc(db, "notificationState", "memberPush"), { sweptUntil: 1 }), `${userId} 훑은 자리 쓰기`);
      await assertFails(setDoc(doc(db, "runtimeConfig", "memberPush"), { mode: "all" }), `${userId} 스위치 쓰기`);
      /* 회원 취소 → 강사 푸시 (2026-11-07). 강사 토큰 · 스위치도 서버만 -- teacherPushSettings 통로. */
      await assertFails(getDoc(doc(db, "teacherPush", userId)), `${userId} teacherPush 읽기`);
      await assertFails(setDoc(doc(db, "teacherPush", userId), { tokens: {} }), `${userId} teacherPush 쓰기`);
      await assertFails(setDoc(doc(db, "runtimeConfig", "teacherPush"), { mode: "all" }), `${userId} 강사 푸시 스위치 쓰기`);
    }
  });
});

/* ── 강사 알림함 (2026-11-07) ─────────────────────────────────────────────
   users/{uid}/inbox 는 서버가 만든다. 본인은 읽고, readAt 을 서버 시각으로 한 번
   적는다. 앱 코드(teacher-inbox-repository.js)를 그대로 규칙에 통과시킨다. */
describe("강사 알림함: 본인만 읽고, 읽음은 한 번", () => {
  const seedInbox = async (uid, itemId = "rec-1", extra = {}) => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "users", uid, "inbox", itemId), {
        kind: "member_cancel", organizationId: ORG_A, lessonId: "L1", clientId: "client-a", recordId: itemId,
        title: "[회원 수업 취소]", body: "11/8(일) 10:00 수업이 회원 요청으로 취소되었어요",
        createdAt: Timestamp.fromDate(new Date("2026-11-07T00:00:00Z")), ...extra,
      });
    });
  };

  test("본인은 목록을 읽고 읽음을 한 번 적는다 — 서버 시각", async () => {
    await seedInbox(users.instructor);
    const firestore = dbFor(users.instructor);
    const items = await listTeacherInbox(users.instructor, { firestore });
    assert.equal(items.length, 1);
    assert.equal(items[0].lessonId, "L1");
    await assertSucceeds(markTeacherInboxRead(users.instructor, "rec-1", { firestore }));
    const [after] = await listTeacherInbox(users.instructor, { firestore });
    assert.ok(after.readAt, "readAt 이 남는다");
    await assertFails(markTeacherInboxRead(users.instructor, "rec-1", { firestore }), "두 번째 읽음은 거절 -- 되돌리기 · 덮기 없음");
  });

  test("남의 알림함은 대표라도 읽지 못한다", async () => {
    await seedInbox(users.instructor);
    for (const userId of [users.owner, users.member, users.outsider]) {
      await assertFails(listTeacherInbox(users.instructor, { firestore: dbFor(userId) }), `${userId} 목록`);
      await assertFails(getDoc(doc(dbFor(userId), "users", users.instructor, "inbox", "rec-1")), `${userId} 한 건`);
      await assertFails(markTeacherInboxRead(users.instructor, "rec-1", { firestore: dbFor(userId) }), `${userId} 읽음`);
    }
    await assertFails(listTeacherInbox(users.instructor, { firestore: dbFor(null) }), "로그인 안 한 사람");
  });

  test("본인도 만들기 · 지우기 · 다른 칸 고치기 · 기기 시각은 거절", async () => {
    await seedInbox(users.instructor);
    const firestore = dbFor(users.instructor);
    const ref = doc(firestore, "users", users.instructor, "inbox", "rec-1");
    await assertFails(setDoc(doc(firestore, "users", users.instructor, "inbox", "fake"), { kind: "member_cancel", createdAt: serverTimestamp() }), "만들기");
    await assertFails(deleteDoc(ref), "지우기");
    await assertFails(updateDoc(ref, { body: "바꾼 문구" }), "다른 칸");
    await assertFails(updateDoc(ref, { readAt: serverTimestamp(), lessonId: "L2" }), "읽음에 다른 칸을 얹기");
    await assertFails(updateDoc(ref, { readAt: Timestamp.fromDate(new Date("2020-01-01T00:00:00Z")) }), "기기가 정한 시각");
  });
});

/* ── 회원 앱 수업 취소 (2026-11-07, 5차 1단계) ─────────────────────────────

   취소 · 추가 부여는 서버 함수만 쓴다 (functions/src/member-cancel.js). 규칙은 세
   기록 모두의 쓰기를 닫고, 회원이 일정 문서를 직접 고치는 길도 없음을 고정한다.
   읽기: 남은 횟수 · 취소 기록은 센터 직원, 추가 부여 기록은 대표 · 총괄매니저. */
describe("member lesson cancellation records", () => {
  const ledger = (db) => doc(db, "organizations", ORG_A, "memberCancelLedger", APP_MEMBER_CLIENT);
  const record = (db) => doc(db, "organizations", ORG_A, "memberCancellations", "rec-1");
  const grant = (db) => doc(db, "organizations", ORG_A, "memberCancelGrants", "grant-1");
  const lesson = (db) => doc(db, "organizations", ORG_A, "lessons", "lesson-mc");

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "organizations", ORG_A, "clients", APP_MEMBER_CLIENT), {
        organizationId: ORG_A, userId: APP_MEMBER, name: "회원", phone: "01012345678", status: "active",
      });
      await setDoc(ledger(db), { organizationId: ORG_A, clientId: APP_MEMBER_CLIENT, buckets: { "m:2026-11": { used: 1, granted: 0 } } });
      await setDoc(record(db), { organizationId: ORG_A, clientId: APP_MEMBER_CLIENT, lessonId: "lesson-mc", instructorId: users.instructor });
      await setDoc(grant(db), { organizationId: ORG_A, clientId: APP_MEMBER_CLIENT, amount: 1, reason: "병원", grantedBy: users.instructor, month: "2026-11" });
      await setDoc(lesson(db), {
        organizationId: ORG_A, lessonId: "lesson-mc", status: "scheduled", clientIds: [APP_MEMBER_CLIENT],
        clientId: APP_MEMBER_CLIENT, instructorId: users.instructor, revision: 1,
      });
    });
  });

  test("a member cannot cancel by writing the lesson — only the server function can", async () => {
    const db = dbFor(APP_MEMBER);
    await assertFails(updateDoc(lesson(db), { status: "cancelled", revision: 2 }));
    await assertFails(updateDoc(lesson(db), { clientIds: [], revision: 2 }));
    await assertFails(getDoc(lesson(db)));
  });

  test("nobody writes the counts, the cancellation records or the grants from the app — not even the owner", async () => {
    for (const userId of [APP_MEMBER, users.owner, users.area_manager, users.manager, users.instructor, users.staff]) {
      const db = dbFor(userId);
      await assertFails(updateDoc(ledger(db), { "buckets.m:2026-11.granted": 9 }), `${userId} 횟수`);
      await assertFails(setDoc(doc(db, "organizations", ORG_A, "memberCancelLedger", "client-new"), { organizationId: ORG_A, buckets: {} }), `${userId} 새 횟수`);
      await assertFails(setDoc(doc(db, "organizations", ORG_A, "memberCancellations", "rec-2"), { organizationId: ORG_A }), `${userId} 기록`);
      await assertFails(deleteDoc(record(db)), `${userId} 기록 지우기`);
      await assertFails(setDoc(doc(db, "organizations", ORG_A, "memberCancelGrants", "grant-2"), { organizationId: ORG_A, amount: 5 }), `${userId} 부여`);
      await assertFails(updateDoc(grant(db), { amount: 9 }), `${userId} 부여 고치기`);
    }
  });

  test("staff read the count and the records; the member reads neither", async () => {
    for (const userId of [users.owner, users.area_manager, users.manager, users.instructor, users.staff]) {
      await assertSucceeds(getDoc(ledger(dbFor(userId))));
      await assertSucceeds(getDoc(record(dbFor(userId))));
      await assertSucceeds(getDocs(query(collection(dbFor(userId), "organizations", ORG_A, "memberCancellations"), where("instructorId", "==", users.instructor))));
    }
    await assertFails(getDoc(ledger(dbFor(APP_MEMBER))));
    await assertFails(getDoc(record(dbFor(APP_MEMBER))));
    await assertFails(getDoc(ledger(dbFor(users.outsider))));
    await assertFails(getDocs(collection(dbFor(users.owner), "organizations", ORG_A, "memberCancelLedger")), "횟수 목록은 훑지 않는다");
  });

  /* 2026-11-07 대표 화면: 취소 · 부여가 한 번도 없던 회원은 원장 문서가 없다. 그때도 직원은
     "없음" 을 읽어야 한다 -- 거절되면 회원 상세가 "읽지 못했어요 (코드 permission-denied)" 를 띄운다.
     앱 코드(readMemberCancelLedger)를 그대로 규칙에 통과시킨다. */
  test("staff read a member with no count yet as 'none' — not permission-denied; the member and outsiders still cannot", async () => {
    for (const userId of [users.owner, users.area_manager, users.manager, users.instructor, users.staff]) {
      const found = await readMemberCancelLedger(ORG_A, "client-never-cancelled", { firestore: dbFor(userId) });
      assert.equal(found, null, `${userId} 없는 원장은 null`);
    }
    await assertFails(getDoc(doc(dbFor(APP_MEMBER), "organizations", ORG_A, "memberCancelLedger", "client-never-cancelled")), "회원");
    await assertFails(getDoc(doc(dbFor(users.outsider), "organizations", ORG_A, "memberCancelLedger", "client-never-cancelled")), "다른 센터");
    await assertFails(getDoc(doc(dbFor(null), "organizations", ORG_A, "memberCancelLedger", "client-never-cancelled")), "로그인 안 함");
  });

  test("grant records (with the reason text) are for the owner and the area manager only", async () => {
    const month = (userId) => query(collection(dbFor(userId), "organizations", ORG_A, "memberCancelGrants"), where("month", "==", "2026-11"));
    await assertSucceeds(getDocs(month(users.owner)));
    await assertSucceeds(getDocs(month(users.area_manager)));
    for (const userId of [users.manager, users.instructor, users.staff, APP_MEMBER, users.outsider]) {
      await assertFails(getDocs(month(userId)), userId);
      await assertFails(getDoc(grant(dbFor(userId))), userId);
    }
  });
});

/* ── 수업 후 별점 평가 (2026-11-09 대표 요청) ─────────────────────────────

   "강사님에게는 공개되지 않습니다." 평가 · 강사별 집계는 서버 함수만 쓰고 읽는다
   (functions/src/lesson-rating.js). 규칙은 두 경로를 **누구에게도** 열지 않는다 --
   담당 강사 · 매니저 · 대표 · 평가한 회원 본인까지. */
describe("lesson ratings stay hidden from the app", () => {
  const rating = (db) => doc(db, "organizations", ORG_A, "lessonRatings", `lesson-r_${APP_MEMBER_CLIENT}`);
  const stats = (db) => doc(db, "organizations", ORG_A, "lessonRatingStats", users.instructor);

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(rating(db), {
        organizationId: ORG_A, clientId: APP_MEMBER_CLIENT, lessonId: "lesson-r", instructorId: users.instructor,
        scores: { body: 4, care: 5, again: 5 }, createdByUid: APP_MEMBER,
      });
      await setDoc(stats(db), {
        organizationId: ORG_A, instructorId: users.instructor, count: 1,
        items: { body: { sum: 4, count: 1 }, care: { sum: 5, count: 1 }, again: { sum: 5, count: 1 } },
      });
    });
  });

  test("nobody reads a rating or the per-instructor totals — not the instructor, not the owner, not the member", async () => {
    for (const userId of [users.instructor, users.owner, users.area_manager, users.manager, users.staff, APP_MEMBER, users.outsider, null]) {
      await assertFails(getDoc(rating(dbFor(userId))), `${userId} 평가 한 건`);
      await assertFails(getDoc(stats(dbFor(userId))), `${userId} 강사 집계`);
      await assertFails(getDocs(collection(dbFor(userId), "organizations", ORG_A, "lessonRatings")), `${userId} 평가 목록`);
      await assertFails(getDocs(query(collection(dbFor(userId), "organizations", ORG_A, "lessonRatings"), where("instructorId", "==", users.instructor))), `${userId} 강사별 평가`);
      await assertFails(getDocs(collection(dbFor(userId), "organizations", ORG_A, "lessonRatingStats")), `${userId} 집계 목록`);
    }
  });

  test("nobody writes a rating or the totals from the app — only the server function does", async () => {
    for (const userId of [APP_MEMBER, users.instructor, users.owner, users.area_manager, users.manager, users.staff]) {
      const db = dbFor(userId);
      await assertFails(setDoc(doc(db, "organizations", ORG_A, "lessonRatings", `lesson-x_${APP_MEMBER_CLIENT}`), {
        organizationId: ORG_A, clientId: APP_MEMBER_CLIENT, lessonId: "lesson-x", scores: { body: 5, care: 5, again: 5 },
      }), `${userId} 평가 쓰기`);
      await assertFails(updateDoc(rating(db), { "scores.body": 1 }), `${userId} 평가 고치기`);
      await assertFails(deleteDoc(rating(db)), `${userId} 평가 지우기`);
      await assertFails(updateDoc(stats(db), { count: 99 }), `${userId} 집계 고치기`);
      await assertFails(setDoc(doc(db, "organizations", ORG_A, "lessonRatingStats", "someone"), { count: 1 }), `${userId} 집계 만들기`);
    }
  });
});

describe("홀딩 수강권 사용 차단", () => {
  const ref = (db) => doc(db, "organizations", ORG_A, "passes", PASS_A);
  const markHold = async (from, until) => testEnv.withSecurityRulesDisabled(async (context) => {
    await updateDoc(ref(context.firestore()), { holdFrom: Timestamp.fromMillis(from), holdUntil: Timestamp.fromMillis(until) });
  });
  const ledgerRef = (db, id) => doc(db, "organizations", ORG_A, "passes", PASS_A, "ledger", id);
  const deductBatch = (userId, id, occurredAt) => {
    const db = dbFor(userId);
    const batch = writeBatch(db);
    batch.update(ref(db), { remainingCount: increment(-1) });
    batch.set(ledgerRef(db, id), ledgerFixture(ORG_A, PASS_A, { createdBy: userId, lessonId: "lesson-seed", occurredAt }));
    return batch.commit();
  };
  test("대표와 강사 모두 홀딩 기간 수업을 차감하거나, 두 회차 이상 줄이거나, 홀딩을 직접 해제할 수 없다", async () => {
    await markHold(Date.now() - 86400000, Date.now() + 86400000);
    for (const userId of [users.owner, users.manager, users.instructor]) {
      await assertFails(deductBatch(userId, `in-hold-${userId}`, hoursAgo(2)), `${userId} 홀딩 기간 수업 차감`);
      await assertFails(updateDoc(ref(dbFor(userId)), { remainingCount: increment(-2) }), `${userId} 두 회차`);
      await assertFails(updateDoc(ref(dbFor(userId)), { holdUntil: Timestamp.fromMillis(Date.now() - 1) }));
    }
  });
  test("홀딩을 걸기 전에 한 수업은 지금 홀딩 중이어도 차감한다 (2026-11-14)", async () => {
    /* 수업 3시간 전, 홀딩 1시간 전부터. 막으면 홀딩이 풀릴 때 7일 기한이 지나
       이 수업은 영영 확정할 수 없다. */
    await markHold(Date.now() - 3600000, Date.now() + 14 * 86400000);
    await assertSucceeds(deductBatch(users.owner, "before-hold", hoursAgo(3)));
  });
  test("홀딩 중 회차를 줄이는 조정은 계속 막는다 — 수업이 없어 홀딩 전이라 할 근거가 없다", async () => {
    await markHold(Date.now() - 86400000, Date.now() + 86400000);
    const adjustBatch = (id) => {
      const db = dbFor(users.manager);
      const batch = writeBatch(db);
      batch.update(ref(db), { remainingCount: increment(-1) });
      batch.set(ledgerRef(db, id), {
        organizationId: ORG_A, passId: PASS_A, clientId: "client-member", locationId: "location-a",
        type: "adjust", delta: -1, reason: "실제 잔여와 맞춤",
        occurredAt: hoursAgo(1), createdAt: serverTimestamp(), createdBy: users.manager,
      });
      return batch.commit();
    };
    await assertFails(adjustBatch("held-adjust"));
    // 대조: 홀딩이 끝나면 같은 조정이 통과한다 -- 위 거절이 홀딩 때문임을 고정한다.
    await markHold(Date.now() - 2 * 86400000, Date.now() - 86400000);
    await assertSucceeds(adjustBatch("after-hold-adjust"));
  });
  test("홀딩 중 차감 원장만 따로 쓰는 우회도 거절된다", async () => {
    await markHold(Date.now() - 86400000, Date.now() + 86400000);
    await assertFails(setDoc(doc(dbFor(users.owner), "organizations", ORG_A, "passes", PASS_A, "ledger", "held-deduct"), ledgerFixture(ORG_A, PASS_A, { createdBy: users.owner, lessonId: "lesson-seed" })));
  });
  test("홀딩 종료 후 정상 차감은 허용하고 홀딩 기간 수업의 소급 차감은 막는다", async () => {
    await markHold(Date.now() - 86400000, Date.now() - 3600000);
    const db = dbFor(users.owner);
    await assertFails(setDoc(doc(db, "organizations", ORG_A, "passes", PASS_A, "ledger", "past-held"), ledgerFixture(ORG_A, PASS_A, { createdBy: users.owner, lessonId: "lesson-seed", occurredAt: hoursAgo(2) })));
    const batch = writeBatch(db);
    batch.update(ref(db), { remainingCount: increment(-1) });
    batch.set(doc(db, "organizations", ORG_A, "passes", PASS_A, "ledger", "resumed"), ledgerFixture(ORG_A, PASS_A, { createdBy: users.owner, lessonId: "lesson-seed", occurredAt: hoursAgo(0.5) }));
    await assertSucceeds(batch.commit());
  });
});

/* ── 수업기록 서버 저장 (설계 문서 1단계, 2026-11-16) ─────────────────────────
   고치거나 지울 수 없는 줄. 쓰기는 자기 이름으로 새 줄만, 읽기는 대표 · 총괄 · 쓴 강사 · 담당 강사. */
describe("수업기록 서버 저장 -- 새 줄만 · 담당만 읽는다", () => {
  const OTHER = "instructor-b";
  const recordRef = (userId, recordId) => doc(dbFor(userId), "organizations", ORG_A, "lessonRecords", recordId);
  const body = (overrides = {}) => ({
    organizationId: ORG_A, clientId: "client-member", lessonId: "L1", lessonDate: "2026-11-15", lessonStart: "10:00",
    instructorId: users.instructor, createdBy: users.instructor, kind: "voice", body: "오늘 수업: 브릿지",
    fields: { didToday: [{ text: "브릿지", origin: "ai" }], observations: [], responses: [], nextFocus: [], uncertain: [] },
    deviceNoteId: "n1", contentHash: "abcd1234", confirmedAt: "2026-11-15T10:00:00Z", source: "app", appBuild: "1.1.53 (76)",
    createdAt: serverTimestamp(), ...overrides,
  });
  const mine = `${users.instructor}_n1_abcd1234`;
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "memberships", `${ORG_A}_${OTHER}`), { organizationId: ORG_A, userId: OTHER, role: "instructor", status: "active" });
      // 담당 강사 = instructor-a (서버 트리거가 쓰는 칸)
      await setDoc(doc(db, "organizations", ORG_A, "clients", "client-member"), { instructorIds: [users.instructor] }, { merge: true });
    });
  });

  test("강사는 자기 이름으로 새 줄을 쓰고, 고치거나 지우지 못한다", async () => {
    await assertSucceeds(setDoc(recordRef(users.instructor, mine), body()));
    await assertFails(updateDoc(recordRef(users.instructor, mine), { body: "고친 글" }));
    await assertFails(setDoc(recordRef(users.instructor, mine), body({ body: "덮어쓰기" })));
    await assertFails(deleteDoc(recordRef(users.instructor, mine)));
  });

  test("남의 이름 · 남의 ID · 모르는 칸 · 없는 회원 · 잘못된 종류는 거부", async () => {
    await assertFails(setDoc(recordRef(users.instructor, `${OTHER}_n1_x`), body()), "ID 가 남의 uid");
    await assertFails(setDoc(recordRef(users.instructor, `${users.instructor}_n2_x`), body({ createdBy: OTHER })), "createdBy");
    await assertFails(setDoc(recordRef(users.instructor, `${users.instructor}_n3_x`), body({ instructorId: OTHER })), "instructorId");
    await assertFails(setDoc(recordRef(users.instructor, `${users.instructor}_n4_x`), body({ memberName: "김지민" })), "모르는 칸");
    await assertFails(setDoc(recordRef(users.instructor, `${users.instructor}_n5_x`), body({ clientId: "no-such-client" })), "없는 회원");
    await assertFails(setDoc(recordRef(users.instructor, `${users.instructor}_n6_x`), body({ kind: "consult" })), "상담 메모는 아니다");
    await assertFails(setDoc(recordRef(users.instructor, `${users.instructor}_n7_x`), body({ body: "" })), "빈 본문");
    await assertFails(setDoc(recordRef(users.staff, `${users.staff}_n8_x`), body({ instructorId: users.staff, createdBy: users.staff })), "직원");
    await assertFails(setDoc(recordRef(users.member, `${users.member}_n9_x`), body({ instructorId: users.member, createdBy: users.member })), "회원");
  });

  test("읽기: 쓴 강사 · 담당 강사 · 대표 · 총괄은 되고, 담당 아닌 강사 · FC · 직원 · 다른 센터는 안 된다", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "lessonRecords", `${OTHER}_n1_x`), { ...body({ instructorId: OTHER, createdBy: OTHER }), createdAt: new Date() });
    });
    const theirs = `${OTHER}_n1_x`; // 대타 강사(OTHER)가 쓴 줄, 회원 담당은 instructor-a
    await assertSucceeds(getDoc(recordRef(OTHER, theirs)), "쓴 강사");
    await assertSucceeds(getDoc(recordRef(users.instructor, theirs)), "담당 강사");
    await assertSucceeds(getDoc(recordRef(users.owner, theirs)), "대표");
    await assertSucceeds(getDoc(recordRef(users.area_manager, theirs)), "총괄");
    await assertFails(getDoc(recordRef(users.manager, theirs)), "FC (결정 5)");
    await assertFails(getDoc(recordRef(users.staff, theirs)), "직원");
    await assertFails(getDoc(recordRef(users.outsider, theirs)), "다른 센터");
    await assertSucceeds(getDoc(recordRef(users.instructor, `${users.instructor}_nothing_x`)), "없는 문서 묻기는 거부가 아니다");
  });

  test("목록: 회원을 고정한 질의만 -- 담당 강사는 되고, 담당 아닌 강사는 안 된다", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "lessonRecords", mine), { ...body(), createdAt: new Date() });
    });
    const byClient = (userId) => getDocs(query(collection(dbFor(userId), "organizations", ORG_A, "lessonRecords"), where("clientId", "==", "client-member")));
    await assertSucceeds(byClient(users.instructor));
    await assertSucceeds(byClient(users.owner));
    await assertFails(byClient(OTHER));
  });
});

describe("수업기록 비교 검증 숫자 -- 강사는 자기 칸만 쓰고, 대표 · 총괄이 읽는다", () => {
  const ref = (userId, target) => doc(dbFor(userId), "organizations", ORG_A, "lessonRecordParity", target);
  const row = (userId, extra = {}) => ({ userId, device: 10, server: 9, missing: 1, waiting: 1, extra: 0, checkedAt: serverTimestamp(), appBuild: "1.1.53 (76)", ...extra });
  test("자기 칸 쓰기 · 고치기, 남의 칸 · 모르는 칸 · 회원 이름은 거부", async () => {
    await assertSucceeds(setDoc(ref(users.instructor, users.instructor), row(users.instructor)));
    await assertSucceeds(setDoc(ref(users.instructor, users.instructor), row(users.instructor, { server: 10, missing: 0, waiting: 0 })));
    await assertFails(setDoc(ref(users.instructor, users.manager), row(users.manager)));
    await assertFails(setDoc(ref(users.instructor, users.instructor), row(users.instructor, { memberName: "김지민" })));
    await assertFails(setDoc(ref(users.staff, users.staff), row(users.staff)));
    await assertFails(deleteDoc(ref(users.instructor, users.instructor)));
  });
  test("읽기: 대표 · 총괄은 전부, 강사는 자기 것만", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "lessonRecordParity", users.instructor), { ...row(users.instructor), checkedAt: new Date() });
    });
    await assertSucceeds(getDoc(ref(users.owner, users.instructor)));
    await assertSucceeds(getDoc(ref(users.area_manager, users.instructor)));
    await assertSucceeds(getDoc(ref(users.instructor, users.instructor)));
    await assertFails(getDoc(ref(users.manager, users.instructor)));
    await assertSucceeds(getDocs(collection(dbFor(users.owner), "organizations", ORG_A, "lessonRecordParity")));
    await assertFails(getDocs(collection(dbFor(users.instructor), "organizations", ORG_A, "lessonRecordParity")));
  });
});

describe("강사 기록 현황 숫자 -- 강사 폰은 자기 칸({uid}_{달})에 숫자만, 대표 · 총괄이 읽는다", () => {
  const MONTH = "2026-11";
  const ref = (userId, target) => doc(dbFor(userId), "organizations", ORG_A, "recordActivity", target);
  const row = (userId, extra = {}) => ({
    organizationId: ORG_A, userId, month: MONTH,
    attended: 40, recorded: 35, draft: 2, voice: 20, manual: 10, noComment: 5,
    checkedAt: serverTimestamp(), appBuild: "1.1.57 (80)", ...extra,
  });
  test("자기 칸 쓰기 · 고치기", async () => {
    await assertSucceeds(setDoc(ref(users.instructor, `${users.instructor}_${MONTH}`), row(users.instructor)));
    await assertSucceeds(setDoc(ref(users.instructor, `${users.instructor}_${MONTH}`), row(users.instructor, { recorded: 38 })));
    await assertSucceeds(setDoc(ref(users.owner, `${users.owner}_${MONTH}`), row(users.owner)));
  });
  test("남의 칸 · 달이 안 맞는 id · 모르는 칸 · 회원 이름 · 음수 · 직원 · 지우기는 거부", async () => {
    await assertFails(setDoc(ref(users.instructor, `${users.manager}_${MONTH}`), row(users.manager)));
    await assertFails(setDoc(ref(users.instructor, `${users.manager}_${MONTH}`), row(users.instructor)));
    await assertFails(setDoc(ref(users.instructor, `${users.instructor}_2026-10`), row(users.instructor)));
    await assertFails(setDoc(ref(users.instructor, `${users.instructor}_${MONTH}`), row(users.instructor, { memberName: "김지민" })));
    await assertFails(setDoc(ref(users.instructor, `${users.instructor}_${MONTH}`), row(users.instructor, { recorded: -1 })));
    await assertFails(setDoc(ref(users.instructor, `${users.instructor}_${MONTH}`), row(users.instructor, { recorded: 1.5 })));
    await assertFails(setDoc(ref(users.instructor, `${users.instructor}_${MONTH}`), row(users.instructor, { organizationId: "other" })));
    await assertFails(setDoc(ref(users.instructor, `${users.instructor}_11월`), row(users.instructor, { month: "11월" })));
    await assertFails(setDoc(ref(users.staff, `${users.staff}_${MONTH}`), row(users.staff)));
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "recordActivity", `${users.instructor}_${MONTH}`), { ...row(users.instructor), checkedAt: new Date() });
    });
    await assertFails(deleteDoc(ref(users.instructor, `${users.instructor}_${MONTH}`)));
  });
  test("읽기: 대표 · 총괄은 달별 전부, 강사는 자기 것만, FC매니저는 남의 것 못 읽음", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "recordActivity", `${users.instructor}_${MONTH}`), { ...row(users.instructor), checkedAt: new Date() });
    });
    const byMonth = (userId) => getDocs(query(collection(dbFor(userId), "organizations", ORG_A, "recordActivity"), where("month", "==", MONTH)));
    await assertSucceeds(byMonth(users.owner));
    await assertSucceeds(byMonth(users.area_manager));
    await assertFails(byMonth(users.instructor));
    await assertFails(byMonth(users.manager));
    await assertSucceeds(getDoc(ref(users.instructor, `${users.instructor}_${MONTH}`)));
    await assertFails(getDoc(ref(users.manager, `${users.instructor}_${MONTH}`)));
    await assertFails(getDoc(ref(users.outsider, `${users.instructor}_${MONTH}`)));
  });
  test("대표는 이 달 회원에게 보낸 말을 만든 시각으로 읽는다", async () => {
    const notes = (userId) => getDocs(query(collection(dbFor(userId), "organizations", ORG_A, "lessonNotes"),
      where("createdAt", ">=", new Date(2026, 10, 1)), where("createdAt", "<", new Date(2026, 11, 8))));
    await assertSucceeds(notes(users.owner));
    await assertFails(notes(users.outsider));
  });
});

/* ── AI 회원 요약 (설계 문서 2단계) ── 서버만 쓰고, 대표 · 총괄 + 담당 강사만 읽는다. */
describe("AI 회원 요약 -- 서버만 쓰고 담당만 읽는다", () => {
  const OTHER = "instructor-b";
  const ref = (userId, clientId = "client-member") => doc(dbFor(userId), "organizations", ORG_A, "memberSummaries", clientId);
  const summary = { organizationId: ORG_A, clientId: "client-member", status: "ready", summary: { mustRemember: [], recentTrend: [], openQuestions: [] } };
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "memberships", `${ORG_A}_${OTHER}`), { organizationId: ORG_A, userId: OTHER, role: "instructor", status: "active" });
      await setDoc(doc(db, "organizations", ORG_A, "clients", "client-member"), { instructorIds: [users.instructor] }, { merge: true });
      await setDoc(doc(db, "organizations", ORG_A, "memberSummaries", "client-member"), summary);
      await setDoc(doc(db, "organizations", ORG_A, "memberSummaries", "client-member", "versions", "1"), { summary: summary.summary });
    });
  });
  test("읽기: 담당 강사 · 대표 · 총괄은 되고, 담당 아닌 강사 · FC · 직원 · 다른 센터는 안 된다", async () => {
    await assertSucceeds(getDoc(ref(users.instructor)));
    await assertSucceeds(getDoc(ref(users.owner)));
    await assertSucceeds(getDoc(ref(users.area_manager)));
    await assertFails(getDoc(ref(OTHER)), "담당 아님");
    await assertFails(getDoc(ref(users.manager)), "FC (결정 5)");
    await assertFails(getDoc(ref(users.staff)));
    await assertFails(getDoc(ref(users.outsider)));
  });
  test("쓰기는 누구도 못 한다 -- 서버만", async () => {
    for (const userId of [users.owner, users.instructor, users.manager]) {
      await assertFails(setDoc(ref(userId), summary));
      await assertFails(updateDoc(ref(userId), { status: "failed" }));
      await assertFails(deleteDoc(ref(userId)));
    }
  });
  test("목록 · 앞 판은 대표 · 총괄만", async () => {
    await assertSucceeds(getDocs(collection(dbFor(users.owner), "organizations", ORG_A, "memberSummaries")));
    await assertFails(getDocs(collection(dbFor(users.instructor), "organizations", ORG_A, "memberSummaries")));
    await assertSucceeds(getDoc(doc(dbFor(users.owner), "organizations", ORG_A, "memberSummaries", "client-member", "versions", "1")));
    await assertFails(getDoc(doc(dbFor(users.instructor), "organizations", ORG_A, "memberSummaries", "client-member", "versions", "1")));
  });
});

/* ── 회원 단위 수업기록 서버 보관 · AI 처리 동의 (설계 결정 4) ── 서버 저장 · AI 요약이 이 칸 하나를 믿는다. */
describe("회원 동의 칸(aiConsent) -- 강사 이상이 자기 이름 · 서버 시각으로만", () => {
  const ref = (userId) => doc(dbFor(userId), "organizations", ORG_A, "clients", "client-member");
  const grant = (userId, extra = {}) => ({ aiConsent: { status: "granted", version: "2026-11-16", grantedAt: serverTimestamp(), grantedBy: userId, method: "instructor_confirmed", ...extra } });
  const revoke = (userId) => ({ aiConsent: { status: "revoked", version: "2026-11-16", revokedAt: serverTimestamp(), revokedBy: userId, method: "instructor_confirmed" } });
  test("강사 · FC · 대표는 동의 · 철회를 기록한다", async () => {
    await assertSucceeds(updateDoc(ref(users.instructor), grant(users.instructor)));
    await assertSucceeds(updateDoc(ref(users.manager), revoke(users.manager)));
    await assertSucceeds(updateDoc(ref(users.owner), grant(users.owner)));
  });
  test("직원 · 남의 이름 · 기기 시각 · 모르는 칸 · 다른 방식은 거부", async () => {
    await assertFails(updateDoc(ref(users.staff), grant(users.staff)), "직원");
    await assertFails(updateDoc(ref(users.instructor), grant(users.owner)), "남의 이름");
    await assertFails(updateDoc(ref(users.instructor), grant(users.instructor, { grantedAt: new Date() })), "기기 시각");
    await assertFails(updateDoc(ref(users.instructor), grant(users.instructor, { memberName: "김지민" })), "모르는 칸");
    await assertFails(updateDoc(ref(users.instructor), grant(users.instructor, { method: "member_app" })), "방식");
    await assertFails(updateDoc(ref(users.instructor), { aiConsent: "yes" }), "모양");
  });
  test("동의 칸을 건드리지 않는 수정은 지금처럼 된다", async () => {
    await assertSucceeds(updateDoc(ref(users.instructor), { memo: "메모 수정" }));
  });
  test("등록 때 동의 칸을 넣을 수 없다", async () => {
    await assertFails(setDoc(doc(dbFor(users.owner), "organizations", ORG_A, "clients", "new-client"), {
      organizationId: ORG_A, name: "새 회원", status: "active", ...grant(users.owner),
    }));
  });
});

/* ── 재등록 후보 (설계 문서 4단계) ── 서버만 쓰고, 대표 · 총괄 전부 · FC 맡은 지점 · 점장 자기 지점만 읽는다. */
describe("재등록 후보 -- 서버만 쓰고 지점 범위로 읽는다", () => {
  const LEAD = "branch-lead";
  const ref = (userId, id = "pass-here") => doc(dbFor(userId), "organizations", ORG_A, "renewalCandidates", id);
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "memberships", `${ORG_A}_${LEAD}`), { organizationId: ORG_A, userId: LEAD, role: "instructor", title: "branch_manager", status: "active", locationId: "loc-here" });
      await setDoc(doc(db, "organizations", ORG_A, "renewalCandidates", "pass-here"), { organizationId: ORG_A, passId: "pass-here", clientId: "c1", locationId: "loc-here", instructorId: users.instructor, status: "pending" });
      await setDoc(doc(db, "organizations", ORG_A, "renewalCandidates", "pass-there"), { organizationId: ORG_A, passId: "pass-there", clientId: "c2", locationId: "loc-there", instructorId: users.instructor, status: "pending" });
    });
  });
  test("대표 · 총괄은 전부, 점장은 자기 지점만, 일반 강사 · 직원 · 다른 센터는 못 읽는다", async () => {
    await assertSucceeds(getDoc(ref(users.owner)));
    await assertSucceeds(getDoc(ref(users.area_manager, "pass-there")));
    await assertSucceeds(getDoc(ref(LEAD)));
    await assertFails(getDoc(ref(LEAD, "pass-there")), "남의 지점");
    await assertFails(getDoc(ref(users.instructor)), "일반 강사");
    await assertFails(getDoc(ref(users.staff)));
    await assertFails(getDoc(ref(users.outsider)));
  });
  test("쓰기는 누구도 못 한다 -- 서버만", async () => {
    for (const userId of [users.owner, users.manager, LEAD]) {
      await assertFails(setDoc(ref(userId, "new"), { organizationId: ORG_A, status: "renewed" }));
      await assertFails(updateDoc(ref(userId), { status: "renewed" }));
    }
  });
});

/* ── 회원 목표 · 주의사항 서버 사본 (설계 결정 2) ── 동의한 회원만, 강사 이상이 자기 이름 · 서버 시각으로. */
describe("회원 목표 · 주의사항(careNotes) -- 동의는 보지 않는다 (2026-12-08)", () => {
  const ref = (userId) => doc(dbFor(userId), "organizations", ORG_A, "clients", "client-member");
  const notes = (userId, extra = {}) => ({ careNotes: { goal: "허리 편하게", focus: ["왼쪽 무릎"], updatedAt: serverTimestamp(), updatedBy: userId, ...extra } });
  const consentWith = async (status) => testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "organizations", ORG_A, "clients", "client-member"), { aiConsent: { status, version: "2026-11-16" } }, { merge: true });
  });
  test("동의한 회원은 강사가 자기 이름으로 쓴다", async () => {
    await consentWith("granted");
    await assertSucceeds(updateDoc(ref(users.instructor), notes(users.instructor)));
  });
  test("동의가 없거나 철회된 회원도 강사가 자기 이름으로 쓴다", async () => {
    await consentWith("revoked");
    await assertSucceeds(updateDoc(ref(users.instructor), notes(users.instructor)));
  });
  test("직원 · 남의 이름 · 기기 시각 · 모르는 칸은 거부", async () => {
    await consentWith("granted");
    await assertFails(updateDoc(ref(users.staff), notes(users.staff)), "직원");
    await assertFails(updateDoc(ref(users.instructor), notes(users.owner)), "남의 이름");
    await assertFails(updateDoc(ref(users.instructor), notes(users.instructor, { updatedAt: new Date() })), "기기 시각");
    await assertFails(updateDoc(ref(users.instructor), notes(users.instructor, { phone: "010" })), "모르는 칸");
  });
});

/* ── 강사 개인매출 인센 (2026-11-21 대표 결정 · "강사 입력 + FC · 대표 입력이 같아야 확정") ────────────
   두 장부: 강사 본인(instructor) · FC(맡은 지점) · 대표 · 총괄(office). 확정은 서버 함수만. 확정된 달은 아무도 못 고친다. */
describe("강사 개인매출 인센 -- 두 장부 · 서버 확정 · 잠금", () => {
  const MONTH = "2026-11";
  const OTHER = "instructor-b";
  const entries = (userId) => collection(dbFor(userId), "organizations", ORG_A, "salesEntries");
  const entryRef = (userId, id) => doc(dbFor(userId), "organizations", ORG_A, "salesEntries", id);
  const monthRef = (userId, instructorId = users.instructor) => doc(dbFor(userId), "organizations", ORG_A, "salesMonths", `${instructorId}_${MONTH}`);
  const roleOf = { [users.instructor]: "instructor", [users.manager]: "manager", [users.owner]: "owner", [users.area_manager]: "area_manager", [OTHER]: "instructor", [users.outsider]: "owner", [users.staff]: "staff" };
  const row = (author, extra = {}) => ({
    organizationId: ORG_A, instructorId: users.instructor, side: author === users.instructor ? "instructor" : "office", month: MONTH, paidOn: "2026-11-05",
    kind: "repurchase", amount: 1200000, share: 1, ot: false,
    clientId: "client-member", memberLabel: "", productLabel: "1:1 20회", recordId: "p1_issue", passId: "p1", refundOfMonth: "", note: "",
    createdBy: author, createdByRole: roleOf[author], createdAt: serverTimestamp(), updatedBy: author, updatedAt: serverTimestamp(), ...extra,
  });
  const seedEntry = async (id, author, extra = {}) => testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "organizations", ORG_A, "salesEntries", id), { ...row(author, extra), createdAt: new Date(), updatedAt: new Date() });
  });
  const confirmMonth = async (instructorId = users.instructor) => testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "organizations", ORG_A, "salesMonths", `${instructorId}_${MONTH}`), {
      organizationId: ORG_A, instructorId, month: MONTH, status: "confirmed", updatedBy: users.owner, updatedAt: new Date(),
      confirmedBy: users.owner, confirmedAt: new Date(),
      snapshot: { total: 1200000, otBonus: 0, bracketAmount: 0, incentive: 0, clawbackTotal: 0, payout: 0, entryCount: 1 },
    });
  });
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "memberships", `${ORG_A}_${OTHER}`), { organizationId: ORG_A, userId: OTHER, role: "instructor", status: "active" });
    });
  });

  test("강사는 자기 장부(instructor)만, FC · 대표 · 총괄은 사무실 장부(office)만 -- 바꿔 쓰면 거부", async () => {
    await assertSucceeds(addDoc(entries(users.instructor), row(users.instructor)));
    await assertSucceeds(addDoc(entries(users.manager), row(users.manager)));
    await assertSucceeds(addDoc(entries(users.owner), row(users.owner)));
    await assertSucceeds(addDoc(entries(users.area_manager), row(users.area_manager)));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { side: "office" })), "강사가 사무실 장부");
    await assertFails(addDoc(entries(users.owner), row(users.owner, { side: "instructor" })), "대표가 강사 장부");
    await assertFails(addDoc(entries(OTHER), { ...row(OTHER), side: "instructor" }), "남의 장부");
    await assertFails(addDoc(entries(users.staff), { ...row(users.staff), side: "office" }));
    await assertFails(addDoc(entries(users.outsider), row(users.outsider)));
  });

  test("지점 칸 (2026-12-04 지점마다 인센): 있어도 · 없어도(옛 앱) 된다, 글자만 · 128자 · / 안 됨", async () => {
    await assertSucceeds(addDoc(entries(users.instructor), row(users.instructor, { locationId: "towol" })));
    await assertSucceeds(addDoc(entries(users.manager), row(users.manager, { locationId: "" })));
    await assertSucceeds(addDoc(entries(users.instructor), row(users.instructor)));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { locationId: 3 })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { locationId: "a/b" })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { locationId: "x".repeat(129) })));
  });

  test("대표가 강사로 수업해도 자기 매출의 사무실 장부는 못 채운다", async () => {
    await assertSucceeds(addDoc(entries(users.owner), row(users.owner, { instructorId: users.owner, side: "instructor" })));
    await assertFails(addDoc(entries(users.owner), row(users.owner, { instructorId: users.owner, side: "office" })));
  });

  test("모양: 반반(0.5) 만 · 정수 현금가 · 달과 결제일 · 환불은 지난 달만 · 모르는 칸 · 역할 속임 거부", async () => {
    await assertSucceeds(addDoc(entries(users.instructor), row(users.instructor, { share: 0.5 })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { share: 0.3 })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { amount: 1200000.5 })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { amount: 0 })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { paidOn: "2026-10-31" })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { kind: "bonus" })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { side: "both" })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { clientId: "", memberLabel: "" })));
    await assertSucceeds(addDoc(entries(users.instructor), row(users.instructor, { kind: "refund", refundOfMonth: "2026-10" })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { kind: "refund", refundOfMonth: "2026-12" })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { refundOfMonth: "2026-10" })), "환불이 아닌 줄");
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { phone: "01012345678" })));
    await assertFails(addDoc(entries(users.instructor), row(users.instructor, { createdByRole: "owner" })), "역할을 속임");
  });

  test("읽기: 강사는 자기 장부만 (사무실 장부는 못 봄), FC · 대표 · 총괄은 두 장부 다", async () => {
    await seedEntry("mine", users.instructor);
    await seedEntry("office", users.manager);
    const ownBook = (userId) => getDocs(query(entries(userId), where("instructorId", "==", users.instructor), where("side", "==", "instructor"), where("month", "==", MONTH)));
    const bothBooks = (userId) => getDocs(query(entries(userId), where("instructorId", "==", users.instructor), where("month", "==", MONTH)));
    await assertSucceeds(ownBook(users.instructor));
    await assertFails(bothBooks(users.instructor), "사무실 장부가 섞인 질의");
    await assertFails(getDoc(entryRef(users.instructor, "office")));
    await assertSucceeds(bothBooks(users.manager));
    await assertSucceeds(bothBooks(users.owner));
    await assertFails(ownBook(OTHER), "남의 장부");
    await assertFails(bothBooks(users.outsider));
    await assertSucceeds(getDocs(query(entries(users.owner), where("month", "==", MONTH))), "대표는 달 전체");
  });

  test("FC 는 맡은 지점 강사만", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.manager}`), { locationId: "location-a" }, { merge: true });
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.instructor}`), { locationId: "location-a" }, { merge: true });
      await setDoc(doc(db, "memberships", `${ORG_A}_${OTHER}`), { locationId: "location-b" }, { merge: true });
    });
    await assertSucceeds(addDoc(entries(users.manager), row(users.manager)));
    await assertFails(addDoc(entries(users.manager), row(users.manager, { instructorId: OTHER })));
  });

  test("고치기 · 지우기: 각자 자기 장부만, 누구의 매출인지 · 어느 장부인지는 못 바꿈", async () => {
    await seedEntry("mine", users.instructor);
    await seedEntry("office", users.manager);
    await assertSucceeds(updateDoc(entryRef(users.instructor, "mine"), { amount: 1000000, updatedBy: users.instructor, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(entryRef(users.instructor, "office"), { amount: 1, updatedBy: users.instructor, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(entryRef(users.owner, "office"), { amount: 900000, updatedBy: users.owner, updatedAt: serverTimestamp() }), "FC 가 넣은 사무실 장부를 대표가 고침");
    await assertFails(updateDoc(entryRef(users.owner, "mine"), { amount: 1, updatedBy: users.owner, updatedAt: serverTimestamp() }), "강사 장부는 대표도 못 고침");
    await assertFails(updateDoc(entryRef(users.owner, "office"), { side: "instructor", updatedBy: users.owner, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(entryRef(users.owner, "office"), { instructorId: OTHER, updatedBy: users.owner, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(entryRef(users.instructor, "office")));
    await assertSucceeds(deleteDoc(entryRef(users.instructor, "mine")));
  });

  test("달 문서: 강사 제출은 되고, 확정은 앱 누구도 못 쓴다 (서버만), 되돌림은 사무실 쪽 · 사유 필수", async () => {
    const base = (userId, extra) => ({ organizationId: ORG_A, instructorId: users.instructor, month: MONTH, updatedBy: userId, updatedAt: serverTimestamp(), ...extra });
    const snapshot = { total: 1200000, otBonus: 0, bracketAmount: 0, incentive: 0, clawbackTotal: 0, payout: 0, entryCount: 1 };
    await assertSucceeds(setDoc(monthRef(users.instructor), base(users.instructor, { status: "submitted", submittedAt: serverTimestamp() })));
    await assertFails(setDoc(monthRef(users.owner), base(users.owner, { status: "confirmed", confirmedBy: users.owner, confirmedAt: serverTimestamp(), snapshot })), "대표도 앱에서 확정 못 함");
    await assertFails(setDoc(monthRef(users.manager), base(users.manager, { status: "confirmed", confirmedBy: users.manager, confirmedAt: serverTimestamp(), snapshot })));
    await confirmMonth();
    await assertFails(setDoc(monthRef(users.instructor), base(users.instructor, { status: "submitted", submittedAt: serverTimestamp() })), "확정된 달은 강사가 못 되돌림");
    await assertFails(setDoc(monthRef(users.owner), base(users.owner, { status: "reopened" })), "사유 없음");
    await assertFails(setDoc(monthRef(users.instructor), base(users.instructor, { status: "reopened", reopenReason: "다시" })), "강사는 못 되돌림");
    await assertSucceeds(setDoc(monthRef(users.owner), base(users.owner, { status: "reopened", reopenReason: "환불 누락 반영" })));
    await assertFails(deleteDoc(monthRef(users.owner)));
    await assertSucceeds(getDoc(monthRef(users.instructor)), "강사는 자기 달 상태(어긋난 줄 포함)를 본다");
  });

  test("제출한 내용 요약: 강사가 제출하며 남기고 다시 제출하면 바뀐다 · 모양이 틀리면 거부 · 되돌림은 못 싣는다", async () => {
    const base = (userId, extra) => ({ organizationId: ORG_A, instructorId: users.instructor, month: MONTH, updatedBy: userId, updatedAt: serverTimestamp(), ...extra });
    const summary = { lines: 2, total: 1200000, groupBase: 900000, payout: 104500, entryIds: ["e1", "e2"] };
    const submit = (extra) => base(users.instructor, { status: "submitted", submittedAt: serverTimestamp(), submittedSummary: { ...summary, ...extra } });
    await assertSucceeds(setDoc(monthRef(users.instructor), submit({})));
    await assertSucceeds(setDoc(monthRef(users.instructor), submit({ lines: 1, entryIds: ["e1"] })), "다시 제출");
    await assertFails(setDoc(monthRef(users.instructor), submit({ lines: 1.5 })));
    await assertFails(setDoc(monthRef(users.instructor), submit({ note: "x" })), "모르는 칸");
    await assertFails(setDoc(monthRef(users.instructor), base(users.instructor, { status: "submitted", submittedAt: serverTimestamp(), submittedSummary: { lines: 1 } })), "칸이 빠짐");
    await confirmMonth();
    await assertFails(setDoc(monthRef(users.owner), base(users.owner, { status: "reopened", reopenReason: "다시", submittedSummary: summary })), "되돌리며 요약을 꾸밀 수 없다");
  });

  /* 아직 아무도 쓰지 않은 달(문서 없음)을 읽는 것은 "없음" 이어야 한다 -- 거부되면 급여 · 매출 인센 화면이 "읽지 못했어요" 로 선다. */
  test("문서가 없는 달: 강사 본인 · FC · 대표는 읽어서 없음을 본다, 남의 달은 못 본다", async () => {
    const fcRef = (userId, instructorId = users.instructor) => doc(dbFor(userId), "organizations", ORG_A, "fcLessonMonths", `${instructorId}_${MONTH}`);
    for (const userId of [users.instructor, users.manager, users.owner]) {
      await assertSucceeds(getDoc(monthRef(userId)), `salesMonths ${userId}`);
      await assertSucceeds(getDoc(fcRef(userId)), `fcLessonMonths ${userId}`);
    }
    await assertFails(getDoc(monthRef(OTHER)), "남의 달");
    await assertFails(getDoc(fcRef(OTHER)), "남의 FC 달");
    await assertFails(getDoc(monthRef(users.outsider)), "다른 센터");
  });

  test("그룹 수강권 줄은 FC 반반(share 0.5)을 받지 않는다 -- 개인은 그대로", async () => {
    await assertFails(setDoc(entryRef(users.instructor, "g-half"), row(users.instructor, { kind: "group", clientId: "", memberLabel: "박그룹", recordId: "", passId: "", share: 0.5 })));
    await assertSucceeds(setDoc(entryRef(users.instructor, "g-full"), row(users.instructor, { kind: "group", clientId: "", memberLabel: "박그룹", recordId: "", passId: "", share: 1 })));
    await assertSucceeds(setDoc(entryRef(users.instructor, "p-half"), row(users.instructor, { share: 0.5 })));
  });

  test("확정된 달의 줄은 아무도 못 넣고 · 고치고 · 지운다", async () => {
    await seedEntry("e1", users.instructor);
    await seedEntry("e2", users.owner);
    await confirmMonth();
    await assertFails(addDoc(entries(users.instructor), row(users.instructor)));
    await assertFails(addDoc(entries(users.owner), row(users.owner)));
    await assertFails(updateDoc(entryRef(users.owner, "e2"), { amount: 1, updatedBy: users.owner, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(entryRef(users.instructor, "e1")));
    await assertSucceeds(addDoc(entries(users.instructor), row(users.instructor, { month: "2026-12", paidOn: "2026-12-01" })), "다음 달은 열려 있다");
  });
});

/* ── 강사 FC 복지 수업료 (2026-11-21 대표 결정 · 횟수만 · 지점마다 한 명) ── 지정 강사가 자기 횟수를, 지정은 대표 · 총괄, 확정은 서버만. */
describe("강사 FC 복지 수업료 -- 지점별 지정 · 횟수만 · 8회 · 서버 확정", () => {
  const MONTH = "2026-11";
  const OTHER = "instructor-b";
  const designationRef = (userId, month = MONTH) => doc(dbFor(userId), "organizations", ORG_A, "fcLessonDesignations", month);
  const monthRef = (userId, instructorId = users.instructor) => doc(dbFor(userId), "organizations", ORG_A, "fcLessonMonths", `${instructorId}_${MONTH}`);
  const counts = (userId, extra = {}) => ({
    organizationId: ORG_A, instructorId: users.instructor, month: MONTH, status: "submitted", done: 3, cancel: 1,
    submittedAt: serverTimestamp(), updatedBy: userId, updatedAt: serverTimestamp(), ...extra,
  });
  const designate = async (branches = { "location-a": users.instructor }) => testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "organizations", ORG_A, "fcLessonDesignations", MONTH), {
      organizationId: ORG_A, month: MONTH, branches, instructorIds: [...new Set(Object.values(branches))], updatedBy: users.owner, updatedAt: new Date(),
    });
  });
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "memberships", `${ORG_A}_${OTHER}`), { organizationId: ORG_A, userId: OTHER, role: "instructor", status: "active" });
    });
  });

  test("지정된 강사만 자기 횟수를 넣는다 -- 지정 안 됨 · 남의 것 · 8회 넘음 · 음수 · 소수 거부", async () => {
    await assertFails(setDoc(monthRef(users.instructor), counts(users.instructor)), "아직 지정 안 됨");
    await designate();
    await assertSucceeds(setDoc(monthRef(users.instructor), counts(users.instructor)));
    await assertSucceeds(setDoc(monthRef(users.instructor), counts(users.instructor, { done: 6, cancel: 2 })), "고치기 (확정 전)");
    await assertFails(setDoc(monthRef(users.instructor), counts(users.instructor, { done: 7, cancel: 2 })), "9회");
    await assertFails(setDoc(monthRef(users.instructor), counts(users.instructor, { done: -1 })));
    await assertFails(setDoc(monthRef(users.instructor), counts(users.instructor, { done: 1.5 })));
    await assertFails(setDoc(monthRef(OTHER, OTHER), counts(OTHER, { instructorId: OTHER })), "지정 안 된 강사");
    await assertFails(setDoc(monthRef(OTHER), counts(OTHER)), "남의 칸");
    await assertFails(setDoc(monthRef(users.instructor), counts(users.instructor, { fcUserId: users.manager })), "누구에게 했는지는 넣지 않는다");
  });

  test("일정 체크에서 온 날짜 목록 -- 8개까지 (2026-12-05, FC 가 날짜를 보고 확정)", async () => {
    await designate();
    const lessons = (n) => Array.from({ length: n }, (_, index) => ({ date: `2026-11-${String(index + 1).padStart(2, "0")}`, status: index ? "done" : "cancel" }));
    await assertSucceeds(setDoc(monthRef(users.instructor), counts(users.instructor, { lessons: lessons(4) })));
    await assertFails(setDoc(monthRef(users.instructor), counts(users.instructor, { lessons: lessons(9) })), "9개");
    await assertFails(setDoc(monthRef(users.instructor), counts(users.instructor, { lessons: "12.3 진행" })), "목록이 아님");
  });

  test("확정은 앱 누구도 못 쓴다 (서버만) · 확정된 달은 강사가 못 고침 · 되돌림은 사무실 쪽 사유 · 횟수 그대로", async () => {
    await designate();
    await assertFails(setDoc(monthRef(users.owner), counts(users.owner, { status: "confirmed", confirmedBy: users.owner, confirmedAt: serverTimestamp() })));
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "fcLessonMonths", `${users.instructor}_${MONTH}`), {
        organizationId: ORG_A, instructorId: users.instructor, month: MONTH, status: "confirmed", done: 3, cancel: 1, updatedBy: users.owner, updatedAt: new Date(),
      });
    });
    await assertFails(setDoc(monthRef(users.instructor), counts(users.instructor, { done: 4 })), "확정된 달");
    const reopen = (userId, extra) => ({ organizationId: ORG_A, instructorId: users.instructor, month: MONTH, status: "reopened", done: 3, cancel: 1, updatedBy: userId, updatedAt: serverTimestamp(), ...extra });
    await assertFails(setDoc(monthRef(users.owner), reopen(users.owner, {})), "사유 없음");
    await assertFails(setDoc(monthRef(users.owner), reopen(users.owner, { reopenReason: "다시", done: 5 })), "되돌리며 횟수를 바꿈");
    await assertFails(setDoc(monthRef(users.instructor), reopen(users.instructor, { reopenReason: "다시" })), "강사는 못 되돌림");
    await assertSucceeds(setDoc(monthRef(users.manager), reopen(users.manager, { reopenReason: "캔슬 횟수 잘못" })));
    await assertSucceeds(getDoc(monthRef(users.instructor)));
  });

  test("지정은 대표 · 총괄만, 지점 → 강사 한 명", async () => {
    const data = (userId) => ({ organizationId: ORG_A, month: MONTH, branches: { "location-a": users.instructor }, instructorIds: [users.instructor], updatedBy: userId, updatedAt: serverTimestamp() });
    await assertSucceeds(setDoc(designationRef(users.owner), data(users.owner)));
    await assertSucceeds(setDoc(designationRef(users.area_manager), data(users.area_manager)));
    await assertFails(setDoc(designationRef(users.manager), data(users.manager)), "FC 는 지정 못 함");
    await assertFails(setDoc(designationRef(users.instructor), data(users.instructor)));
    await assertFails(setDoc(designationRef(users.owner, "2026-12"), data(users.owner)), "문서 id 와 달이 다름");
    await assertSucceeds(getDoc(designationRef(users.instructor)));
  });
});

/* ── 간부 인센 (2026-12-04 대표 결정) ── 대표 · 총괄만 읽고 쓴다, 확정된 달은 못 바꾼다, 지우지 않는다. */
describe("간부 인센 -- 대표 · 총괄만 · 확정된 달 잠김", () => {
  const MONTH = "2026-12";
  const ref = (userId, month = MONTH) => doc(dbFor(userId), "organizations", ORG_A, "executivePay", month);
  const data = (userId, extra = {}) => ({
    organizationId: ORG_A, month: MONTH,
    branches: { "location-a": { sales: 30000000, target: 40000000, groupRenewal: 5000000, internalPt: 2000000, managerId: users.instructor, deputyId: "", teamLeadIds: [], bonuses: [{ instructorId: users.instructor, amount: 100000, note: "메인" }] } },
    updatedBy: userId, updatedAt: serverTimestamp(), ...extra,
  });

  test("대표 · 총괄만 쓰고 읽는다 -- FC · 강사 거부", async () => {
    await assertSucceeds(setDoc(ref(users.owner), data(users.owner)));
    await assertSucceeds(setDoc(ref(users.area_manager), data(users.area_manager)));
    await assertSucceeds(getDoc(ref(users.area_manager)));
    await assertFails(setDoc(ref(users.manager), data(users.manager)), "FC 는 못 씀");
    await assertFails(setDoc(ref(users.instructor), data(users.instructor)), "강사는 못 씀");
    await assertFails(getDoc(ref(users.instructor)), "강사는 못 읽음 (확정 뒤 자기 명세로)");
    await assertFails(getDoc(ref(users.manager)), "FC 는 못 읽음");
    await assertFails(deleteDoc(ref(users.owner)), "지우지 않는다");
  });

  test("모양 -- 문서 id 와 달 · 다른 칸 · 남의 이름 거부", async () => {
    await assertFails(setDoc(ref(users.owner, "2026-11"), data(users.owner)), "문서 id 와 달이 다름");
    await assertFails(setDoc(ref(users.owner), data(users.owner, { extra: 1 })), "모르는 칸");
    await assertFails(setDoc(ref(users.owner), data(users.owner, { updatedBy: users.area_manager })), "남의 이름");
    await assertFails(setDoc(ref(users.owner), data(users.owner, { branches: "x" })), "branches 는 map");
  });

  test("급여 확정된 달은 못 바꾼다", async () => {
    await assertSucceeds(setDoc(ref(users.owner), data(users.owner)));
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "payMonths", MONTH), { organizationId: ORG_A, month: MONTH, status: "closed", revision: 1 });
    });
    await assertFails(setDoc(ref(users.owner), data(users.owner)), "확정된 달");
    await assertSucceeds(getDoc(ref(users.owner)), "읽기는 된다");
  });
});

/* ── 강사 급여 명세 (2026-11-21 대표 승인 · 2026-11-22 외부 검토 2차) ── 조정은 대표급 · 취소 기록만, 확정은 서버만, 되돌림 · 지급 완료는 대표급. */
describe("강사 급여 명세 -- 대표급 조정 · 취소 기록 · 서버 확정 · 지급 완료 · 세금 설정", () => {
  const MONTH = "2026-11";
  const OTHER = "instructor-b";
  const adjustments = (userId) => collection(dbFor(userId), "organizations", ORG_A, "payAdjustments");
  const adjustRef = (userId, id) => doc(dbFor(userId), "organizations", ORG_A, "payAdjustments", id);
  const payMonthRef = (userId, month = MONTH) => doc(dbFor(userId), "organizations", ORG_A, "payMonths", month);
  const statementRef = (userId, instructorId = users.instructor) => doc(dbFor(userId), "organizations", ORG_A, "payStatements", `${instructorId}_${MONTH}`);
  const runRef = (userId) => doc(dbFor(userId), "organizations", ORG_A, "payCloseRuns", `${MONTH}_r1`);
  const taxRef = (userId) => doc(dbFor(userId), "organizations", ORG_A, "payrollSettings", "tax");
  const adjustment = (userId, extra = {}) => ({ organizationId: ORG_A, instructorId: users.instructor, month: MONTH, amount: -30000, reason: "중복 지급", createdBy: userId, createdAt: serverTimestamp(), ...extra });
  const cancel = (userId, extra = {}) => ({ canceledBy: userId, canceledAt: serverTimestamp(), cancelReason: "잘못 넣음", ...extra });
  const seed = async (path, data) => testEnv.withSecurityRulesDisabled(async (context) => { await setDoc(doc(context.firestore(), ...path), data); });
  const seedAdjustment = (id, extra = {}) => seed(["organizations", ORG_A, "payAdjustments", id], { ...adjustment(users.owner), createdAt: new Date(), ...extra });
  const seedMonth = (status, extra = {}) => seed(["organizations", ORG_A, "payMonths", MONTH], { organizationId: ORG_A, month: MONTH, status, revision: 1, closedBy: users.owner, closedAt: new Date(), updatedBy: users.owner, updatedAt: new Date(), ...extra });
  beforeEach(async () => {
    await seed(["memberships", `${ORG_A}_${OTHER}`], { organizationId: ORG_A, userId: OTHER, role: "instructor", status: "active" });
  });

  test("조정: 대표 · 총괄만 넣는다 · 지우기는 없다 · 취소 기록은 한 번 · 사유 · 금액은 못 바꾼다", async () => {
    await assertSucceeds(setDoc(adjustRef(users.owner, "a1"), adjustment(users.owner)));
    await assertSucceeds(setDoc(adjustRef(users.area_manager, "a2"), adjustment(users.area_manager, { amount: 40000, reason: "대타 정산 누락" })));
    await assertFails(setDoc(adjustRef(users.manager, "a3"), adjustment(users.manager)), "FC 는 못 넣는다");
    await assertFails(setDoc(adjustRef(users.instructor, "a4"), adjustment(users.instructor)), "강사는 못 넣는다");
    await assertFails(setDoc(adjustRef(users.owner, "a5"), adjustment(users.owner, { amount: 0 })));
    await assertFails(setDoc(adjustRef(users.owner, "a6"), adjustment(users.owner, { reason: "" })));
    await assertFails(deleteDoc(adjustRef(users.owner, "a1")), "지우지 않는다 -- 취소 기록으로");
    await assertFails(updateDoc(adjustRef(users.owner, "a1"), { amount: -1 }), "금액은 못 바꾼다");
    await assertFails(updateDoc(adjustRef(users.owner, "a1"), cancel(users.owner, { cancelReason: "" })), "취소 사유 필수");
    await assertFails(updateDoc(adjustRef(users.manager, "a1"), cancel(users.manager)), "FC 는 취소 못 함");
    await assertSucceeds(updateDoc(adjustRef(users.owner, "a1"), cancel(users.owner)));
    await assertFails(updateDoc(adjustRef(users.owner, "a1"), cancel(users.owner, { cancelReason: "다시" })), "이미 취소한 것은 다시 못 고친다");
  });

  test("조정 읽기: 강사는 자기 것만 (사유 포함), 남의 것 · 센터 전체 목록 · 다른 센터는 못 본다", async () => {
    await seedAdjustment("mine");
    await seedAdjustment("theirs", { instructorId: OTHER });
    await assertSucceeds(getDocs(query(adjustments(users.instructor), where("instructorId", "==", users.instructor), where("month", "==", MONTH))));
    await assertFails(getDocs(query(adjustments(users.instructor), where("month", "==", MONTH))));
    await assertFails(getDoc(adjustRef(users.instructor, "theirs")));
    await assertSucceeds(getDocs(query(adjustments(users.owner), where("month", "==", MONTH))));
    await assertFails(getDoc(adjustRef(users.outsider, "mine")));
  });

  test("급여 확정 · 명세 · 회차 이력은 앱이 못 쓴다 (서버만) · 확정 · 지급 완료된 달은 조정을 못 넣고 못 취소한다", async () => {
    const close = (userId) => ({ organizationId: ORG_A, month: MONTH, status: "closed", closedBy: userId, closedAt: serverTimestamp(), updatedBy: userId, updatedAt: serverTimestamp() });
    await assertFails(setDoc(payMonthRef(users.owner), close(users.owner)), "대표도 앱에서 확정 못 함");
    await assertFails(setDoc(statementRef(users.owner), { organizationId: ORG_A, instructorId: users.instructor, month: MONTH, net: 1 }));
    await assertFails(setDoc(runRef(users.owner), { month: MONTH }));
    await seedAdjustment("old");
    await seedMonth("closed");
    await assertFails(setDoc(adjustRef(users.owner, "late"), adjustment(users.owner)), "확정된 달에 조정");
    await assertFails(updateDoc(adjustRef(users.owner, "old"), cancel(users.owner)), "확정된 달의 조정 취소");
    await seedMonth("paid");
    await assertFails(setDoc(adjustRef(users.owner, "late2"), adjustment(users.owner)), "지급 완료된 달에 조정");
  });

  test("되돌림 · 지급 완료: 대표급만 · 되돌림은 사유 · 지급 완료는 확정된 달에서만 · 회차 · 합계는 못 건드린다", async () => {
    const reopen = (userId, extra = {}) => ({ status: "reopened", reopenReason: "조정 추가", updatedBy: userId, updatedAt: serverTimestamp(), ...extra });
    const paid = (userId) => ({ status: "paid", paidBy: userId, paidAt: serverTimestamp(), updatedBy: userId, updatedAt: serverTimestamp() });
    await seedMonth("closed");
    await assertFails(updateDoc(payMonthRef(users.manager), paid(users.manager)), "FC 는 지급 완료 못 함");
    await assertFails(updateDoc(payMonthRef(users.owner), { ...paid(users.owner), revision: 9 }), "회차는 서버만");
    await assertSucceeds(updateDoc(payMonthRef(users.owner), paid(users.owner)));
    await assertFails(updateDoc(payMonthRef(users.owner), reopen(users.owner, { reopenReason: "" })), "사유 없음");
    await assertSucceeds(updateDoc(payMonthRef(users.owner), reopen(users.owner)), "지급 완료된 달도 사유와 함께 되돌린다");
    await assertFails(updateDoc(payMonthRef(users.owner), paid(users.owner)), "되돌린 달은 지급 완료로 못 바꾼다 -- 다시 확정부터");
    await assertSucceeds(setDoc(adjustRef(users.owner, "after"), adjustment(users.owner)), "되돌린 뒤에는 다시 넣는다");
  });

  test("명세 · 이력 읽기: 강사는 자기 명세만 (없는 문서도 없음으로), 이력 · 목록은 대표급만 · 달 상태는 모두", async () => {
    await assertSucceeds(getDoc(statementRef(users.instructor)), "아직 없는 내 명세");
    await assertFails(getDoc(statementRef(users.instructor, OTHER)));
    await assertFails(getDocs(query(collection(dbFor(users.instructor), "organizations", ORG_A, "payStatements"), where("month", "==", MONTH))));
    await assertSucceeds(getDoc(runRef(users.owner)));
    await assertFails(getDoc(runRef(users.instructor)));
    await assertFails(getDoc(runRef(users.manager)));
    await seedMonth("closed");
    await assertSucceeds(getDoc(payMonthRef(users.instructor)));
    await assertFails(getDoc(payMonthRef(users.outsider)));
  });

  test("지점 조정: 지점 탭에서 넣은 조정은 locationId 를 단다 -- 빈 값 · 숫자는 거절", async () => {
    await assertSucceeds(setDoc(adjustRef(users.owner, "b1"), adjustment(users.owner, { locationId: "location-a" })));
    await assertFails(setDoc(adjustRef(users.owner, "b2"), adjustment(users.owner, { locationId: "" })), "빈 지점");
    await assertFails(setDoc(adjustRef(users.owner, "b3"), adjustment(users.owner, { locationId: 3 })), "지점이 문자가 아님");
    await assertFails(setDoc(adjustRef(users.manager, "b4"), adjustment(users.manager, { locationId: "location-a" })), "FC 는 지점 조정도 못 넣는다");
  });

  test("강사별 확정 · 보류: 대표급만 · id 는 달_강사 · 확정된 달은 못 바꾼다 · 강사는 못 본다", async () => {
    const reviewRef = (userId, id = `${MONTH}_${users.instructor}`) => doc(dbFor(userId), "organizations", ORG_A, "payReviews", id);
    const review = (userId, extra = {}) => ({ organizationId: ORG_A, month: MONTH, instructorId: users.instructor, status: "confirmed", net: 1234567, updatedBy: userId, updatedAt: serverTimestamp(), ...extra });
    await assertSucceeds(setDoc(reviewRef(users.owner), review(users.owner)));
    await assertSucceeds(setDoc(reviewRef(users.area_manager), review(users.area_manager, { status: "held", reason: "대타 확인 중" })));
    await assertSucceeds(setDoc(reviewRef(users.owner), review(users.owner, { status: "open" })), "확인 되돌리기");
    await assertFails(setDoc(reviewRef(users.manager), review(users.manager)), "FC 는 못 함");
    await assertFails(setDoc(reviewRef(users.instructor), review(users.instructor)), "강사는 못 함");
    await assertFails(setDoc(reviewRef(users.owner), review(users.owner, { status: "paid" })), "없는 상태");
    await assertFails(setDoc(reviewRef(users.owner, `${MONTH}_${OTHER}`), review(users.owner)), "id 와 강사가 다름");
    await assertFails(setDoc(reviewRef(users.owner), review(users.owner, { net: "1000" })), "실수령이 숫자가 아님");
    await assertFails(setDoc(reviewRef(users.owner), review(users.owner, { amount: 1 })), "모르는 칸");
    await assertFails(deleteDoc(reviewRef(users.owner)));
    await assertSucceeds(getDoc(reviewRef(users.owner)));
    await assertFails(getDoc(reviewRef(users.instructor)));
    await seedMonth("closed");
    await assertFails(setDoc(reviewRef(users.owner), review(users.owner)), "확정된 달");
  });

  test("급여 계좌: 대표급만 읽고 쓴다 · id 는 강사 · 계좌번호는 숫자와 - 만 · 지우기 없음 · 확정된 달과 무관", async () => {
    const accountRef = (userId, id = users.instructor) => doc(dbFor(userId), "organizations", ORG_A, "payAccounts", id);
    const account = (userId, extra = {}) => ({ organizationId: ORG_A, instructorId: users.instructor, bankName: "국민", accountNumber: "123-456-7890", holder: "", updatedBy: userId, updatedAt: serverTimestamp(), ...extra });
    await assertSucceeds(setDoc(accountRef(users.owner), account(users.owner)));
    await assertSucceeds(setDoc(accountRef(users.area_manager), account(users.area_manager, { holder: "예금주" })));
    await assertFails(setDoc(accountRef(users.manager), account(users.manager)), "FC 는 못 씀");
    await assertFails(setDoc(accountRef(users.instructor), account(users.instructor)), "강사 본인도 못 씀");
    await assertFails(setDoc(accountRef(users.owner, OTHER), account(users.owner)), "id 와 강사가 다름");
    await assertFails(setDoc(accountRef(users.owner), account(users.owner, { accountNumber: "12 34" })), "숫자와 - 만");
    await assertFails(setDoc(accountRef(users.owner), account(users.owner, { memo: "x" })), "모르는 칸");
    await assertSucceeds(setDoc(accountRef(users.owner), account(users.owner, { bankName: "", accountNumber: "", holder: "" })), "비우기");
    /* 특이사항 (2026-12-08, 예: 현금 지급) -- 계좌 없이도, 100자까지. */
    await assertSucceeds(setDoc(accountRef(users.owner), account(users.owner, { bankName: "", accountNumber: "", holder: "", note: "현금 지급" })), "특이사항만");
    await assertFails(setDoc(accountRef(users.owner), account(users.owner, { note: "가".repeat(101) })), "특이사항 100자");
    await assertFails(setDoc(accountRef(users.owner), account(users.owner, { note: 1 })), "특이사항은 글자");
    await assertFails(deleteDoc(accountRef(users.owner)));
    await assertSucceeds(getDoc(accountRef(users.owner)));
    await assertFails(getDoc(accountRef(users.instructor)), "강사는 못 본다");
    await assertFails(getDoc(accountRef(users.manager)), "FC 는 못 본다");
    await seedMonth("closed");
    await assertSucceeds(setDoc(accountRef(users.owner), account(users.owner)), "확정된 달이 있어도 계좌는 고친다");
  });

  test("급여명세서: 확정한 강사에게만 보낸다 · 다시 보내면 회차 +1 · 강사는 자기 것만 읽고 답만 (2026-12-05)", async () => {
    const slipRef = (userId, id = `${MONTH}_${users.instructor}`) => doc(dbFor(userId), "organizations", ORG_A, "payslips", id);
    const reviewRef = (userId) => doc(dbFor(userId), "organizations", ORG_A, "payReviews", `${MONTH}_${users.instructor}`);
    const slip = (userId, extra = {}) => ({
      organizationId: ORG_A, month: MONTH, instructorId: users.instructor, instructorName: "강사",
      slip: { period: "11월분", net: 1000, branches: [{ name: "", lines: [{ label: "PT 수업", amount: 1000 }], gross: 1000, tax: 0, net: 1000 }] },
      revision: 1, status: "sent", sentBy: userId, sentAt: serverTimestamp(), ...extra,
    });
    await assertFails(setDoc(slipRef(users.owner), slip(users.owner)), "확정 전에는 못 보낸다");
    await assertSucceeds(setDoc(reviewRef(users.owner), { organizationId: ORG_A, month: MONTH, instructorId: users.instructor, status: "confirmed", updatedBy: users.owner, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(slipRef(users.owner), slip(users.owner, { revision: 2 })), "처음은 1회차");
    await assertFails(setDoc(slipRef(users.manager), slip(users.manager)), "FC 는 못 보낸다");
    await assertFails(setDoc(slipRef(users.instructor), slip(users.instructor)), "강사는 못 보낸다");
    await assertSucceeds(setDoc(slipRef(users.owner), slip(users.owner)));
    await assertFails(setDoc(slipRef(users.owner, `${MONTH}_${OTHER}`), slip(users.owner)), "id 와 강사가 다름");
    await assertSucceeds(getDoc(slipRef(users.instructor)), "강사는 자기 명세서를 읽는다");
    await assertSucceeds(getDocs(query(collection(dbFor(users.instructor), "organizations", ORG_A, "payslips"), where("instructorId", "==", users.instructor))));
    await assertFails(getDocs(query(collection(dbFor(users.instructor), "organizations", ORG_A, "payslips"), where("month", "==", MONTH))), "남의 것까지 보는 목록은 안 됨");
    await assertFails(getDoc(slipRef(users.manager)), "FC 는 못 본다");
    /* 강사 답 */
    await assertFails(updateDoc(slipRef(users.instructor), { status: "correction", correctionReason: "", respondedAt: serverTimestamp() }), "정정 요청은 사유가 있어야");
    await assertFails(updateDoc(slipRef(users.instructor), { status: "agreed", correctionReason: "", respondedAt: serverTimestamp(), net: 9 }), "답 말고 다른 칸은 못 바꿈");
    await assertFails(updateDoc(slipRef(users.manager), { status: "agreed", correctionReason: "", respondedAt: serverTimestamp() }), "남의 명세서에 답 못 함");
    await assertSucceeds(updateDoc(slipRef(users.instructor), { status: "correction", correctionReason: "11/12 대타 1회 빠짐", respondedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(slipRef(users.instructor), { status: "agreed", correctionReason: "", respondedAt: serverTimestamp() }));
    /* 다시 보내기 */
    await assertFails(setDoc(slipRef(users.owner), slip(users.owner)), "다시 보낼 때 회차가 그대로면 거절");
    await assertSucceeds(setDoc(slipRef(users.owner), slip(users.owner, { revision: 2 })), "고쳐서 다시 보냄 -- 답은 지워진다");
    await assertFails(deleteDoc(slipRef(users.owner)));
  });

  test("세금 설정: 대표급만 쓰고 직원은 모두 읽는다", async () => {
    const data = (userId) => ({ organizationId: ORG_A, noTaxIds: [OTHER], updatedBy: userId, updatedAt: serverTimestamp() });
    await assertSucceeds(setDoc(taxRef(users.owner), data(users.owner)));
    await assertFails(setDoc(taxRef(users.manager), data(users.manager)));
    await assertFails(setDoc(taxRef(users.instructor), data(users.instructor)));
    await assertSucceeds(getDoc(taxRef(users.instructor)));
    await assertFails(setDoc(doc(dbFor(users.owner), "organizations", ORG_A, "payrollSettings", "other"), data(users.owner)));
  });
});

/* ── 정산 점검 (2026-11-22) ── 결과는 서버만 쓰고 대표급만 읽는다, 확인함은 대표급 · 사유 필수 · 지우지 않음. */
describe("정산 점검 -- 결과는 서버만 · 대표급만 읽음 · 확인함은 사유와 함께", () => {
  const MONTH = "2026-11";
  const checkRef = (userId) => doc(dbFor(userId), "organizations", ORG_A, "payChecks", MONTH);
  const key = "completed_no_deduct:L3";
  const ackRef = (userId, id = `${MONTH}__${key}`) => doc(dbFor(userId), "organizations", ORG_A, "payCheckAcks", id);
  const ack = (userId, extra = {}) => ({ organizationId: ORG_A, month: MONTH, key, kind: "completed_no_deduct", signature: "1|1|0", reason: "옛 앱에서 처리", ackedBy: userId, ackedAt: serverTimestamp(), ...extra });

  test("점검 결과: 앱은 못 쓰고, 대표 · 총괄만 읽는다", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => { await setDoc(doc(context.firestore(), "organizations", ORG_A, "payChecks", MONTH), { month: MONTH, items: [] }); });
    await assertFails(setDoc(checkRef(users.owner), { month: MONTH, items: [] }));
    await assertSucceeds(getDoc(checkRef(users.owner)));
    await assertSucceeds(getDoc(checkRef(users.area_manager)));
    await assertFails(getDoc(checkRef(users.manager)));
    await assertFails(getDoc(checkRef(users.instructor)));
  });

  test("확인함: 대표급만 · 사유 필수 · id 는 달__key · 다시 확인은 덮어쓰기 · 지우기 없음", async () => {
    await assertSucceeds(setDoc(ackRef(users.owner), ack(users.owner)));
    await assertSucceeds(setDoc(ackRef(users.area_manager), ack(users.area_manager, { signature: "1|2|0", reason: "듀엣 회원 추가 확인" })));
    await assertFails(setDoc(ackRef(users.manager), ack(users.manager)), "FC 는 못 함");
    await assertFails(setDoc(ackRef(users.instructor), ack(users.instructor)));
    await assertFails(setDoc(ackRef(users.owner), ack(users.owner, { reason: "" })), "사유 없음");
    await assertFails(setDoc(ackRef(users.owner, "2026-11__other"), ack(users.owner)), "id 와 key 가 다름");
    await assertFails(deleteDoc(ackRef(users.owner)));
    await assertSucceeds(getDoc(ackRef(users.owner)));
    await assertFails(getDoc(ackRef(users.instructor)));
  });

  test("확인 이력: 덧붙이기만 -- 고치기 · 지우기 없음, 대표급만", async () => {
    const logRef = (userId, id) => doc(dbFor(userId), "organizations", ORG_A, "payCheckAckLog", id);
    await assertSucceeds(setDoc(logRef(users.owner, "l1"), ack(users.owner)));
    await assertFails(setDoc(logRef(users.manager, "l2"), ack(users.manager)));
    await assertFails(updateDoc(logRef(users.owner, "l1"), { reason: "바꿈" }), "이력은 못 고친다");
    await assertFails(deleteDoc(logRef(users.owner, "l1")), "이력은 못 지운다");
    await assertSucceeds(getDoc(logRef(users.owner, "l1")));
    await assertFails(getDoc(logRef(users.instructor, "l1")));
  });
});

describe("플로우 PT 발급 대기 -- 서버가 만들고, 대표 · 총괄 · FC(맡은 지점)가 처리 칸만 고친다", () => {
  const POST = "88635315";
  const path = ["organizations", ORG_A, "flowPtQueue", POST];
  const ref = (userId) => doc(dbFor(userId), ...path);
  const row = (extra = {}) => ({
    organizationId: ORG_A, postId: POST, flowProjectId: "2955393", branchName: "삼계점", locationId: "loc-samgye",
    title: "회원 잔금", excerpt: "1:1pt 10s", mentionsRefund: false, registerName: "삼계점", registeredAt: new Date(2026, 10, 24),
    taskStatus: "COMPLETE", flowUrl: "https://flow.team/main.act?projectId=2955393&postId=88635315",
    state: "waiting", handledBy: "", handledAt: null, ...extra,
  });
  const seedRow = (extra) => testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), ...path), row(extra));
  });
  const scopeManager = (locationIds) => testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "memberships", `${ORG_A}_${users.manager}`), {
      organizationId: ORG_A, userId: users.manager, role: "manager", status: "active", locationIds,
    });
  });
  const handle = (userId, state, extra = {}) => updateDoc(ref(userId), { state, handledBy: userId, handledAt: serverTimestamp(), ...extra });

  /* 2026-11-28 3단계: 발급 뒤 플로우 내용이 바뀐 것을 봤다는 [확인함] -- 확인 칸 둘만, 회원권과 이어진 줄에도. */
  test("발급 뒤 바뀜 [확인함]: 확인 칸 둘만 · 내 이름 · 지금 시각, 바뀜 표시가 있는 줄만", async () => {
    await seedRow({ state: "issued", handledBy: users.owner, passId: "pass-linked", changedAfterIssueAt: new Date(2026, 10, 28), changedAfterIssueFields: ["sessions"] });
    await scopeManager(["loc-samgye"]);
    await assertSucceeds(updateDoc(ref(users.manager), { changeAckedAt: serverTimestamp(), changeAckedBy: users.manager }));
    await assertFails(updateDoc(ref(users.manager), { changeAckedAt: serverTimestamp(), changeAckedBy: users.owner }), "남의 이름");
    await assertFails(updateDoc(ref(users.manager), { changeAckedAt: serverTimestamp(), changeAckedBy: users.manager, changedAfterIssueAt: null }), "바뀜 표시를 지우지 못한다");
    await seedRow({ state: "issued", handledBy: users.owner });
    await assertFails(updateDoc(ref(users.manager), { changeAckedAt: serverTimestamp(), changeAckedBy: users.manager }), "바뀜 표시가 없는 줄");
  });

  /* 2026-11-28 3단계 · 대표 결정: 계약금 때 발급, 잔금은 회원권 잔금 칸. 잔금 글 하나로 회원권 하나의 잔금을 받은 만큼 줄인다. */
  test("잔금 받음: 잔금 글 처리와 회원권 잔금 줄이기가 한 배치로 서로 맞을 때만", async () => {
    const PASS = "pass-balance";
    const passPath = ["organizations", ORG_A, "passes", PASS];
    const seedPass = (balance, extra = {}) => testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), ...passPath), { ...passFixture(ORG_A, PASS, { locationId: "loc-samgye" }), balance, ...extra });
    });
    const receive = (userId, { received, newBalance, postId = POST, linkedPass = PASS, postState = "issued" }) => {
      const db = dbFor(userId);
      const batch = writeBatch(db);
      batch.update(doc(db, ...passPath), { balance: newBalance, balanceFlowPostId: postId, balanceUpdatedAt: serverTimestamp(), balanceUpdatedBy: userId });
      batch.update(doc(db, ...path), { state: postState, handledBy: userId, handledAt: serverTimestamp(), balancePassId: linkedPass, balanceReceivedWon: received });
      return batch.commit();
    };
    await scopeManager(["loc-samgye"]);
    await seedRow({ isBalance: true });
    await seedPass(500000);
    await assertFails(receive(users.manager, { received: 300000, newBalance: 250000 }), "줄어든 금액과 받은 금액이 다르면");
    await assertFails(receive(users.manager, { received: 300000, newBalance: 800000 }), "늘리지 못한다");
    await assertFails(receive(users.manager, { received: 600000, newBalance: -100000 }), "0 아래로 못 간다");
    await assertSucceeds(receive(users.manager, { received: 300000, newBalance: 200000 }));
    await assertFails(receive(users.manager, { received: 100000, newBalance: 100000 }), "처리된 잔금 글로 두 번 줄이지 못한다");

    // 잔금 글이 아니면 못 쓴다 -- 계약금 글로 잔금을 줄이지 않는다.
    await seedRow({ isBalance: false });
    await seedPass(500000);
    await assertFails(receive(users.manager, { received: 100000, newBalance: 400000 }), "잔금 글이 아닌 줄");
    // 회원권만 따로 줄이지 못한다 (글 없이).
    await assertFails(updateDoc(doc(dbFor(users.manager), ...passPath), { balance: 0, balanceFlowPostId: POST, balanceUpdatedAt: serverTimestamp(), balanceUpdatedBy: users.manager }));
    // 다른 지점 FC 는 못 한다.
    await seedRow({ isBalance: true });
    await scopeManager(["loc-other"]);
    await assertFails(receive(users.manager, { received: 100000, newBalance: 400000 }), "다른 지점 FC");
    // 대표는 된다. 강사는 못 한다.
    await assertSucceeds(receive(users.owner, { received: 500000, newBalance: 0 }));
    await seedRow({ isBalance: true });
    await seedPass(500000);
    await assertFails(receive(users.instructor, { received: 100000, newBalance: 400000 }), "강사");
  });

  test("읽기: 대표 · 총괄 · 맡은 지점 FC 는 읽고, 다른 지점 FC · 강사 · 직원 · 다른 센터는 못 읽는다", async () => {
    await seedRow();
    await assertSucceeds(getDoc(ref(users.owner)));
    await assertSucceeds(getDoc(ref(users.area_manager)));
    await scopeManager(["loc-samgye"]);
    await assertSucceeds(getDoc(ref(users.manager)));
    await assertSucceeds(getDocs(query(collection(dbFor(users.manager), "organizations", ORG_A, "flowPtQueue"), where("locationId", "in", ["loc-samgye"]))));
    /* 앱이 읽는 두 가지 (2026-11-28): 최근 45일 · 날짜와 상관없는 대기. 지점으로 좁혀야 열린다. */
    const queue = collection(dbFor(users.manager), "organizations", ORG_A, "flowPtQueue");
    await assertSucceeds(getDocs(query(queue, where("locationId", "in", ["loc-samgye"]), where("registeredAt", ">=", new Date(2026, 9, 1)))));
    await assertSucceeds(getDocs(query(queue, where("locationId", "in", ["loc-samgye"]), where("state", "==", "waiting"))));
    await assertSucceeds(getDocs(query(collection(dbFor(users.owner), "organizations", ORG_A, "flowPtQueue"), where("state", "==", "waiting"))));
    await scopeManager(["loc-other"]);
    await assertFails(getDoc(ref(users.manager)));
    await assertFails(getDoc(ref(users.instructor)));
    await assertFails(getDoc(ref(users.staff)));
    await assertFails(getDoc(ref(users.outsider)));
  });
  test("처리: 발급함 · 해당 없음 · 되돌리기는 처리 칸만, 내 이름 · 지금 시각으로", async () => {
    await seedRow();
    await assertSucceeds(handle(users.owner, "issued"));
    await assertSucceeds(handle(users.owner, "waiting"));
    await scopeManager(["loc-samgye"]);
    await assertSucceeds(handle(users.manager, "not_applicable"));
  });
  test("거부: 플로우 칸 고치기 · 모르는 상태 · 남의 이름 · 만들기 · 지우기 · 강사 · 다른 지점 FC", async () => {
    await seedRow();
    await assertFails(handle(users.owner, "issued", { title: "바꿈" }));
    await assertFails(handle(users.owner, "done"));
    await assertFails(updateDoc(ref(users.owner), { state: "issued", handledBy: users.manager, handledAt: serverTimestamp() }));
    await assertFails(updateDoc(ref(users.owner), { state: "issued", handledBy: users.owner, handledAt: new Date(2020, 0, 1) }));
    await assertFails(setDoc(doc(dbFor(users.owner), "organizations", ORG_A, "flowPtQueue", "new-post"), row({ postId: "new-post" })));
    await assertFails(deleteDoc(ref(users.owner)));
    await assertFails(handle(users.instructor, "issued"));
    await scopeManager(["loc-other"]);
    await assertFails(handle(users.manager, "issued"));
  });
});

describe("PT 발급은 발급 대기에서만 (scheduleSync.flowPtGate) -- 2026-11-24 대표 \"오늘부터 바로 막기\"", () => {
  const passRef = (db, passId) => doc(db, "organizations", ORG_A, "passes", passId);
  const ledgerRef = (db, passId) => doc(db, "organizations", ORG_A, "passes", passId, "ledger", `${passId}_issue`);
  const queueRef = (db, postId) => doc(db, "organizations", ORG_A, "flowPtQueue", postId);
  const issueEntry = (passId, category = "pt_1_1_new") => ({
    organizationId: ORG_A, passId, clientId: "client-member", locationId: "location-a", type: "issue", delta: 20,
    category, unitPrice: 60000, instructorId: users.instructor, occurredAt: serverTimestamp(), createdAt: serverTimestamp(), createdBy: users.owner,
  });
  const gate = (mode) => testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "runtimeConfig", "scheduleSync"), { flowPtGate: { mode } }, { merge: true });
  });
  const seedQueue = (postId, state = "waiting") => testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "organizations", ORG_A, "flowPtQueue", postId), {
      organizationId: ORG_A, postId, locationId: "location-a", branchName: "삼계점", title: "회원", state, handledBy: "", handledAt: null, registeredAt: new Date(),
    });
  });
  const issue = (passId, extra = {}, { queue, by = users.owner } = {}) => {
    const db = dbFor(by);
    const batch = writeBatch(db);
    batch.set(passRef(db, passId), passFixture(ORG_A, passId, { createdBy: by, ...extra }));
    batch.set(ledgerRef(db, passId), { ...issueEntry(passId, extra.category), createdBy: by });
    if (queue) batch.update(queueRef(db, queue), { state: "issued", handledBy: by, handledAt: serverTimestamp(), passId });
    return batch.commit();
  };

  test("꺼져 있으면 지금처럼 발급된다", async () => {
    await gate("off");
    await assertSucceeds(issue("gate-off"));
  });
  test("켜지면 PT · 디오사는 발급 대기 없이 막히고, 그룹 같은 다른 종류는 그대로", async () => {
    await gate("all");
    await assertFails(issue("gate-plain"));
    await assertFails(issue("gate-diosa", { category: "diosa_a" }));
    await assertSucceeds(issue("gate-etc", { category: "etc" }));
  });
  test("발급 대기에서 고르면 된다 -- 같은 배치에서 그 등록이 이 회원권과 이어진다", async () => {
    await gate("all");
    await seedQueue("99000001");
    await assertSucceeds(issue("gate-linked", { flowPostId: "99000001" }, { queue: "99000001" }));
    await seedQueue("99000002");
    await assertFails(issue("gate-unlinked", { flowPostId: "99000002" }), "등록을 이어 주지 않으면 거절");
    await seedQueue("99000003", "issued");
    await assertFails(issue("gate-used", { flowPostId: "99000003" }, { queue: "99000003" }), "이미 처리된 등록으로 두 번 발급 못 함");
  });
  test("FC매니저도 발급 대기에서 골라 발급한다 (2026-11-27 장유 · 양산 FC permission-denied)", async () => {
    await gate("all");
    await seedQueue("99000021");
    await assertSucceeds(issue("gate-linked-manager", { flowPostId: "99000021" }, { queue: "99000021", by: users.manager }));
  });
  test("FC매니저가 앱 저장 경로(issuePass)로 듀엣 PT 를 발급 대기와 이어 발급한다", async () => {
    await gate("all");
    await seedQueue("99000031");
    const input = (extra) => ({
      clientId: "client-member", clientIds: ["client-member", "client-other"], locationId: "location-a", productId: "product-duet",
      payCategory: "pt_2_1_new", productName: "듀엣", totalSessions: 20, serviceSessions: 0, contractPrice: 1200000, purchaseRound: 1,
      paymentMethod: "card", balance: 0, balanceEdited: false, paymentNote: "", instructorId: users.instructor,
      expiresAt: new Date(Date.now() + 180 * 86400000), issuerRole: "manager", createdBy: users.manager, ...extra,
    });
    await assertSucceeds(issuePass(ORG_A, input({ flowPostId: "99000031" }), { store: createFirestorePassStore({ firestore: dbFor(users.manager) }) }));
    await assertSucceeds(issuePass(ORG_A, input({ flowBypassReason: "플로우 장애" }), { store: createFirestorePassStore({ firestore: dbFor(users.manager) }) }));
  });
  test("지점이 정해진 FC매니저(양산처럼 locationId 하나)도 발급 대기 · 사유 · 그룹으로 발급한다", async () => {
    await gate("all");
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.manager}`), { locationId: "location-a" }, { merge: true });
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.instructor}`), { locationIds: ["location-a"] }, { merge: true });
    });
    await seedQueue("99000041");
    await assertSucceeds(issue("gate-scoped-linked", { flowPostId: "99000041" }, { queue: "99000041", by: users.manager }));
    await assertSucceeds(issue("gate-scoped-bypass", { flowBypassReason: "플로우 장애" }, { by: users.manager }));
    await assertSucceeds(issue("gate-scoped-etc", { category: "etc" }, { by: users.manager }));
  });
  test("지점 하나(locationId 만)인 FC매니저가 앱 저장 경로로 1:1 PT 를 등록 연결 · 사유로 발급한다 (2026-11-28 양산)", async () => {
    await gate("all");
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.manager}`), { locationId: "location-a" }, { merge: true });
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.instructor}`), { locationId: "location-a", locationIds: ["location-a"] }, { merge: true });
    });
    await seedQueue("99000051");
    const store = createFirestorePassStore({ firestore: dbFor(users.manager) });
    const input = (extra) => ({
      clientId: "client-member", locationId: "location-a", productId: "product-1on1", payCategory: "pt_1_1_new", productName: "1:1 PT",
      totalSessions: 50, serviceSessions: 0, contractPrice: 2000000, purchaseRound: 1, paymentMethod: "card", balance: 0, balanceEdited: false,
      paymentNote: "", instructorId: users.instructor, expiresAt: new Date(Date.now() + 365 * 86400000),
      fullRoomRate: 30000, issuerRole: "manager", createdBy: users.manager, ...extra,
    });
    await assertSucceeds(issuePass(ORG_A, input({ flowPostId: "99000051" }), { store }));
    await assertSucceeds(issuePass(ORG_A, input({ flowBypassReason: "플로우 장애" }), { store }));
  });
  /* ── 규칙 계산량 (2026-11-28) ──────────────────────────────────────
     Firestore 는 요청(배치 전체) 하나에 식 1000개까지만 계산하고, 넘으면 이유 없이 permission-denied 다.
     게이트가 얹힌 뒤 FC 의 복합결제 PT 발급이 전부 이 한도를 넘었다 (양산 FC, 게이트 뒤 FC 복합결제 PT 0건).
     가장 무거운 실제 조합을 여기 고정한다 -- 규칙이 다시 무거워지면 이 묶음이 먼저 실패한다.
     2026-11-28 고친 뒤 여유: 이 조합에 "1 == 1" 40개를 더 얹어도 통과, 60개면 넘는다 (고치기 전 0개에서 넘음).
     같은 날 잔금 · 실패 글 연결 금지(flowPtPostOpen)를 더한 뒤: 30개 통과 · 40개 넘음.
     한도는 문서마다 센다 -- 회원권 발급 문(passes create)이 무겁다. 그 문에 칸을 늘릴 때 이 테스트를 본다. */
  test("규칙 계산량: FC 의 가장 무거운 PT 발급 조합이 한도 안에서 통과한다", async () => {
    await gate("all");
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      // 운영 모양: FC 는 지점 둘(양산 · 좌동처럼), 강사는 겸직.
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.manager}`), { locationId: "location-a", locationIds: ["location-a", "location-z"] }, { merge: true });
      await setDoc(doc(db, "memberships", `${ORG_A}_${users.instructor}`), { locationId: "location-z", locationIds: ["location-z", "location-a"] }, { merge: true });
    });
    const store = createFirestorePassStore({ firestore: dbFor(users.manager) });
    const base = {
      clientId: "client-member", locationId: "location-a", productId: "product-1on1", payCategory: "pt_1_1_new", productName: "1:1 PT",
      totalSessions: 50, serviceSessions: 0, contractPrice: 2750000, purchaseRound: 1, paymentMethod: "card", balance: 0, balanceEdited: false,
      paymentNote: "", instructorId: users.instructor, expiresAt: new Date(Date.now() + 365 * 86400000),
      fullRoomRate: 33000, issuerRole: "manager", createdBy: users.manager,
    };
    const mixed = { paymentMethod: "mixed", paymentBreakdown: { card: 1000000, transfer: 1750000, other: 0, cash: 0 } };
    const everything = {
      serviceSessions: 2, purchaseRound: 2, balance: 100000, balanceEdited: true, manualUnitPrice: 30000, unitPriceReason: "협의",
      clientIds: ["client-member", "client-other"], payCategory: "pt_2_1_new",
    };
    await seedQueue("99000081");
    await seedQueue("99000082");
    await seedQueue("99000083");
    const cases = {
      "복합결제 · 사유": { ...base, ...mixed, flowBypassReason: "이전 등록" },
      "복합결제 · 등록 연결": { ...base, ...mixed, flowPostId: "99000081" },
      "복합결제 · 등록 연결 · 칸 전부(듀엣 · 서비스 · 차수 · 잔금 · 단가 직접)": { ...base, ...mixed, ...everything, flowPostId: "99000082" },
      "기타결제 메모 · 등록 연결 · 칸 전부": { ...base, ...everything, paymentMethod: "other", paymentNote: "바우처", flowPostId: "99000083" },
      "복합결제 · 사유 · 칸 전부": { ...base, ...mixed, ...everything, flowBypassReason: "플로우 장애" },
    };
    const outcomes = {};
    for (const [label, input] of Object.entries(cases)) {
      try { await issuePass(ORG_A, input, { store }); outcomes[label] = "ok"; }
      catch (error) { outcomes[label] = `${error?.code || ""} ${String(error?.message || "").slice(0, 120)}`; }
    }
    assert.deepEqual(outcomes, Object.fromEntries(Object.keys(cases).map((label) => [label, "ok"])));
  });
  test("FC매니저도 사유를 쓰면 발급된다", async () => {
    await gate("all");
    await assertSucceeds(issue("gate-bypass-manager", { flowBypassReason: "플로우 장애" }, { by: users.manager }));
  });
  test("잔금 글 · 플로우에서 실패로 바뀐 글로는 발급하지 못한다 -- 사유 발급은 된다 (2026-11-28)", async () => {
    await gate("all");
    const seedWith = (postId, extra) => testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "flowPtQueue", postId), {
        organizationId: ORG_A, postId, locationId: "location-a", branchName: "삼계점", title: "회원", state: "waiting", handledBy: "", handledAt: null, registeredAt: new Date(), ...extra,
      });
    });
    await seedWith("99000091", { isBalance: true });
    await assertFails(issue("gate-balance", { flowPostId: "99000091" }, { queue: "99000091" }), "잔금 글은 회원권과 잇지 못한다");
    await seedWith("99000092", { flowStatus: "left" });
    await assertFails(issue("gate-left", { flowPostId: "99000092" }, { queue: "99000092" }), "실패로 바뀐 글은 회원권과 잇지 못한다");
    await seedWith("99000093", { flowStatus: "success", isBalance: false });
    await assertSucceeds(issue("gate-resucceeded", { flowPostId: "99000093" }, { queue: "99000093" }), "다시 성공한 글은 된다");
    await assertSucceeds(issue("gate-balance-bypass", { flowBypassReason: "잔금 분납 확인" }));
  });
  test("플로우가 멈췄을 때: 사유를 쓰면 발급된다 (2자 이상)", async () => {
    await gate("all");
    await assertSucceeds(issue("gate-bypass", { flowBypassReason: "플로우 장애" }));
    await assertFails(issue("gate-bypass-short", { flowBypassReason: "x" }));
  });
  test("이관(contractedAt) · 양도(원본 원장의 handover 항목과 한 배치)는 막지 않는다", async () => {
    await gate("all");
    await assertSucceeds(issue("gate-migrated", { contractedAt: Timestamp.fromDate(new Date(2026, 0, 1)) }));
  });
  test("이미 발급 완료 · 해당 없음은 회원권 없이도 누를 수 있다 (잔금 분납)", async () => {
    await seedQueue("99000010");
    await assertSucceeds(updateDoc(queueRef(dbFor(users.owner), "99000010"), { state: "issued", handledBy: users.owner, handledAt: serverTimestamp() }));
    await seedQueue("99000011");
    await assertFails(updateDoc(queueRef(dbFor(users.owner), "99000011"), { state: "issued", handledBy: users.owner, handledAt: serverTimestamp(), passId: "no-such-pass" }), "없는 회원권과 잇지 못한다");
  });
});

/* ── 보니따 공지 팝업 (2026-11-28) ─────────────────────────────────────
   센터마다 문서 하나(popup). 대표 · 총괄이 쓰고, 이 센터에 이어진 회원과 직원이 읽는다.
   회원 앱 사용자는 소속 문서가 없다 -- memberLinks 의 links 로만 센터를 안다. */
describe("bonita member notice popup", () => {
  const NOTICE_MEMBER = "notice-member";
  const ENDED_MEMBER = "notice-member-ended";
  const OTHER_MEMBER = "notice-member-other-centre";
  const noticeRef = (userId, id = "popup", org = ORG_A) => doc(dbFor(userId), "organizations", org, "memberNotices", id);
  const body = (userId, overrides = {}) => ({
    organizationId: ORG_A, title: "12월 휴무 안내", body: "25일은 쉽니다",
    image: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==", active: true, endsOn: "2026-12-31",
    updatedAt: serverTimestamp(), updatedBy: userId, ...overrides,
  });

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "memberLinks", NOTICE_MEMBER), { userId: NOTICE_MEMBER, status: "linked", links: [{ organizationId: ORG_A, clientId: "c-1", locationId: "location-a" }] });
      await setDoc(doc(db, "memberLinks", ENDED_MEMBER), { userId: ENDED_MEMBER, status: "ended", links: [{ organizationId: ORG_A, clientId: "c-2", locationId: "location-a" }] });
      await setDoc(doc(db, "memberLinks", OTHER_MEMBER), { userId: OTHER_MEMBER, status: "multi_location", links: [{ organizationId: ORG_B, clientId: "c-3" }, { organizationId: "org-c", clientId: "c-4" }] });
      await setDoc(doc(db, "organizations", ORG_A, "memberNotices", "popup"), { ...body(users.owner), updatedAt: new Date() });
    });
  });

  test("이어진 회원 · 센터 직원은 읽고, 끊긴 회원 · 다른 센터 회원 · 소속 없는 로그인은 못 읽는다", async () => {
    await assertSucceeds(getDoc(noticeRef(NOTICE_MEMBER)));
    await assertSucceeds(getDoc(noticeRef(users.instructor)));
    await assertFails(getDoc(noticeRef(ENDED_MEMBER)), "끊긴 연결");
    await assertFails(getDoc(noticeRef(OTHER_MEMBER)), "다른 센터 회원");
    await assertFails(getDoc(noticeRef("signed-in-nobody")), "연결 없는 로그인");
    await assertFails(getDocs(collection(dbFor(NOTICE_MEMBER), "organizations", ORG_A, "memberNotices")), "목록은 닫힌다");
  });

  test("대표 · 총괄만 쓴다 -- 강사 · FC · 회원은 못 쓴다", async () => {
    await assertSucceeds(setDoc(noticeRef(users.owner), body(users.owner)));
    await assertSucceeds(setDoc(noticeRef(users.area_manager), body(users.area_manager, { active: false })));
    for (const userId of [users.manager, users.instructor, NOTICE_MEMBER]) {
      await assertFails(setDoc(noticeRef(userId), body(userId)), userId);
    }
    await assertFails(setDoc(noticeRef(users.outsider), body(users.outsider)), "다른 센터 대표");
  });

  test("문서는 popup 하나 · 칸은 정해진 것만 · 이미지는 data URL · 작성자와 시각은 본인과 서버 시각", async () => {
    const owner = users.owner;
    await assertFails(setDoc(noticeRef(owner, "second"), body(owner)), "popup 말고 다른 문서");
    await assertFails(setDoc(noticeRef(owner), { ...body(owner), extra: 1 }), "모르는 칸");
    await assertFails(setDoc(noticeRef(owner), body(owner, { image: "https://example.com/a.jpg" })), "바깥 주소 이미지");
    await assertFails(setDoc(noticeRef(owner), body(owner, { title: "", image: "" })), "빈 공지");
    await assertFails(setDoc(noticeRef(owner), body(owner, { title: "가".repeat(61) })), "제목 61자");
    await assertFails(setDoc(noticeRef(owner), body(owner, { endsOn: "12/31" })), "종료일 모양");
    await assertFails(setDoc(noticeRef(owner), body(owner, { updatedBy: users.area_manager })), "작성자 바꿔 적기");
    await assertFails(setDoc(noticeRef(owner), body(owner, { updatedAt: new Date() })), "기기 시계");
    await assertFails(setDoc(noticeRef(owner), body(owner, { organizationId: ORG_B })), "다른 센터 id");
    await assertSucceeds(setDoc(noticeRef(owner), body(owner, { title: "", body: "" })), "이미지만 있어도 된다");
    await assertSucceeds(setDoc(noticeRef(owner), body(owner, { image: "" })), "이미지 없이 제목만");
  });

  test("이미지 크기 한도 안이면 통과한다 (규칙 계산이 큰 문자열에서 막히지 않는다)", async () => {
    const big = `data:image/jpeg;base64,${"A".repeat(650000)}`;
    await assertSucceeds(setDoc(noticeRef(users.owner), body(users.owner, { image: big })));
    await assertSucceeds(getDoc(noticeRef(NOTICE_MEMBER)));
  });
});

/* ── 웨이프리 설치 홍보 (2026-12-12 지시서 v1.3) ─────────────────────────
   memberNotices/weighfree 하나. 대표 · 총괄만 쓴다. 공식 스토어 주소만 · 링크 없이 켤 수 없다. */
describe("weighfree promo setting", () => {
  const MEMBER = "wf-member";
  const ref = (userId, org = ORG_A) => doc(dbFor(userId), "organizations", org, "memberNotices", "weighfree");
  const PLAY = "https://play.google.com/store/apps/details?id=com.weighfree.app";
  const APPLE = "https://apps.apple.com/kr/app/weighfree/id1234567890";
  const body = (userId, overrides = {}) => ({
    organizationId: ORG_A, enabled: false, androidUrl: "", iosUrl: "",
    updatedAt: serverTimestamp(), updatedBy: userId, ...overrides,
  });
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "memberLinks", MEMBER), { userId: MEMBER, status: "linked", links: [{ organizationId: ORG_A, clientId: "c-1", locationId: "location-a" }] });
      await setDoc(doc(context.firestore(), "organizations", ORG_A, "memberNotices", "weighfree"), { ...body(users.owner), updatedAt: new Date() });
    });
  });

  test("이어진 회원 · 직원은 읽는다, 연결 없는 로그인은 못 읽는다", async () => {
    await assertSucceeds(getDoc(ref(MEMBER)));
    await assertSucceeds(getDoc(ref(users.instructor)));
    await assertFails(getDoc(ref("signed-in-nobody")));
  });

  test("대표 · 총괄만 쓴다 -- 지점 관리자 · 강사 · 회원 · 다른 센터 대표는 못 쓴다", async () => {
    await assertSucceeds(setDoc(ref(users.owner), body(users.owner)));
    await assertSucceeds(setDoc(ref(users.area_manager), body(users.area_manager, { enabled: true, androidUrl: PLAY })));
    for (const userId of [users.manager, users.instructor, MEMBER, users.outsider]) {
      await assertFails(setDoc(ref(userId), body(userId, { enabled: true, androidUrl: PLAY })), userId);
    }
  });

  test("공식 스토어 주소만 · 링크 없이 켜지 못함 · 칸은 정해진 것만", async () => {
    const owner = users.owner;
    await assertSucceeds(setDoc(ref(owner), body(owner)), "기본: 꺼짐 · 빈 링크");
    await assertSucceeds(setDoc(ref(owner), body(owner, { enabled: true, iosUrl: APPLE })), "iOS 만 출시");
    await assertSucceeds(setDoc(ref(owner), body(owner, { enabled: true, androidUrl: PLAY, iosUrl: APPLE })));
    await assertFails(setDoc(ref(owner), body(owner, { enabled: true })), "링크 없이 켜기");
    await assertFails(setDoc(ref(owner), body(owner, { androidUrl: "https://bit.ly/wf" })), "단축 주소");
    await assertFails(setDoc(ref(owner), body(owner, { androidUrl: "https://play.google.com/apps/testing/com.weighfree.app" })), "테스트 트랙");
    await assertFails(setDoc(ref(owner), body(owner, { androidUrl: "http://play.google.com/store/apps/details?id=com.weighfree.app" })), "http");
    await assertFails(setDoc(ref(owner), body(owner, { iosUrl: "https://testflight.apple.com/join/abc" })), "테스트플라이트");
    await assertFails(setDoc(ref(owner), body(owner, { iosUrl: PLAY })), "칸 바꿔 넣기");
    await assertFails(setDoc(ref(owner), { ...body(owner), extra: 1 }), "모르는 칸");
    await assertFails(setDoc(ref(owner), body(owner, { updatedBy: users.area_manager })), "작성자 바꿔 적기");
    await assertFails(setDoc(ref(owner), body(owner, { organizationId: ORG_B })), "다른 센터 id");
  });
});

/* ── 수업 전 몸 상태 (2026-11-28) ──────────────────────────────────────
   건강에 관한 정보다. 그 수업의 담당 강사만 읽는다 -- 대표 · FC · 다른 강사 · 회원 모두 못 읽는다.
   쓰기는 서버(memberLessonCondition)뿐. 동의 기록은 아무도 읽지 않는다. */
describe("lesson condition from the member app", () => {
  const conditionRef = (userId, id = "L1_c1") => doc(dbFor(userId), "organizations", ORG_A, "lessonConditions", id);

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "organizations", ORG_A, "lessonConditions", "L1_c1"), {
        organizationId: ORG_A, lessonId: "L1", clientId: "c1", instructorId: users.instructor,
        mood: "discomfort", areas: ["back"], memo: "삐끗", updatedAt: new Date(), expireAt: new Date(Date.now() + 86400000),
      });
      await setDoc(doc(db, "organizations", ORG_A, "memberConsents", "c1_lesson_condition"), { version: "2026-11-28", userId: "app-member" });
    });
  });

  test("담당 강사만 읽는다", async () => {
    await assertSucceeds(getDoc(conditionRef(users.instructor)));
    for (const userId of [users.owner, users.area_manager, users.manager, users.staff, users.member, users.outsider, "app-member"]) {
      await assertFails(getDoc(conditionRef(userId)), userId);
    }
  });

  test("없는 문서는 센터 직원에게 '없음' 으로 답한다 -- 권한 거부로 말하지 않는다", async () => {
    const missing = await assertSucceeds(getDoc(conditionRef(users.instructor, "L9_c9")));
    assert.equal(missing.exists(), false);
    await assertFails(getDoc(conditionRef(users.outsider, "L9_c9")), "다른 센터는 없는 문서도 못 묻는다");
  });

  test("목록 · 쓰기는 아무도 -- 서버만 쓴다. 동의 기록은 아무도 읽지 않는다", async () => {
    await assertFails(getDocs(collection(dbFor(users.instructor), "organizations", ORG_A, "lessonConditions")));
    await assertFails(setDoc(conditionRef(users.instructor), { mood: "good" }));
    await assertFails(setDoc(conditionRef(users.owner, "L2_c1"), { organizationId: ORG_A, instructorId: users.owner, mood: "good" }));
    await assertFails(deleteDoc(conditionRef(users.instructor)));
    for (const userId of [users.owner, users.instructor, "app-member"]) {
      await assertFails(getDoc(doc(dbFor(userId), "organizations", ORG_A, "memberConsents", "c1_lesson_condition")), userId);
    }
  });
});
