"use strict";

const { initializeApp, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { preparePhotoAccess, listAuthorizedPhotos, movePhotoGroup } = require("./photo-access");
const { photoAccessRejection } = require("./photo-access-diagnostics");
const { logger } = require("firebase-functions/logger");
const { defineSecret } = require("firebase-functions/params");
const { HttpsError, onCall, onRequest } = require("firebase-functions/v2/https");
exports.preparePhotoAccess = onCall({ region: "asia-northeast3", timeoutSeconds: 60 }, async (request) => {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in required");
  try { return await preparePhotoAccess(getFirestore(), getStorage().bucket(), request.auth.uid, request.data); }
  catch (error) {
    const details = photoAccessRejection(error, request.data);
    logger.warn('photo_access_rejected', details);
    throw new HttpsError("permission-denied", details.reasonCode, details);
  }
});
exports.listAuthorizedPhotos = onCall({ region: "asia-northeast3", timeoutSeconds: 60 }, async (request) => {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in required");
  return listAuthorizedPhotos(getFirestore(), request.auth.uid);
});
exports.movePhotoGroup = onCall({ region: "asia-northeast3", timeoutSeconds: 300 }, async (request) => {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in required");
  try { return await movePhotoGroup(getFirestore(), getStorage().bucket(), request.auth.uid, request.data); }
  catch (error) { throw new HttpsError("failed-precondition", error.message); }
});
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const {
  clientIdsFromLessonChange, clientIdsFromLessonNoteChange, clientIdsFromPassChange, ensureMemberView, rebuildMemberViews,
} = require("./member-view-triggers");
const { createAccountDeletionService } = require("./account-deletion");
const { createAIGatewayHandler } = require("./ai-gateway");
const { createAIRecordingOperations } = require("./ai-recording-operations");
const { applyCors, parseAllowedOrigins } = require("./cors");
const { sendError, GatewayError } = require("./errors");
const { createFirestoreIdempotencyStore } = require("./idempotency");
const { createMemberLinkService, isActiveOwner, isOwnerLevel, membershipId } = require("./member-link");
const { confirmInstructorNames, planInstructorNames } = require("./instructor-names");
const {
  clientIdsFromPassChange: clientIdsFromPassChangeForScope,
  rebuildInstructorIds,
  syncInstructorIds,
  verifyInstructorIds,
} = require("./instructor-scope-triggers");
const { planMigrationReset, runMigrationReset } = require("./migration-reset");
const {
  findServiceDeductions, planServiceSessionFix, runServiceSessionFix,
} = require("./service-session-fix");
const { isPassAdmin, runHandover, runSessionUp } = require("./pass-admin");
const { handleRuntimeConfigRequest } = require("./runtime-config-admin");
const { handleMemberPushSettings, runMemberPush } = require("./member-push");
const { manageGroupPayroll } = require("./group-payroll");
const { handleNoticeRequest } = require("./notice-admin");
const { grantMemberCancel, memberCancelLesson, memberCancelStatus } = require("./member-cancel");
const { sendMemberRequest } = require("./member-request");
const { reopenRejectedLinks } = require("./member-relink");
const { lessonConditionStatus, saveLessonCondition } = require("./lesson-condition");
const { pushToTeacher } = require("./teacher-push");
const teacherMessaging = () => require("firebase-admin/messaging").getMessaging();
const { lessonRatingStats, lessonRatingStatus, submitLessonRating } = require("./lesson-rating");
const { cancelThenNotifyTeacher, handleTeacherPushSettings } = require("./teacher-cancel-push");
const { monthlyPayFor, planAccountSwap, runAccountSwap } = require("./instructor-swap");
const { reconcileOrganization } = require("./pass-reconcile-nightly");
const { createFirestoreMemberLinkPorts } = require("./member-link-store");
const { createMemberAccountService } = require("./member-account");
const {
  createFirestoreMemberViewAdminPorts, createMemberViewAdminService,
} = require("./member-view-admin");
const { createMemberLookupService } = require("./member-lookup");
const { createClientPhoneService } = require("./client-phone-service");
const { createFirestoreClientPhonePorts } = require("./client-phone-store");
const { createClientDeleteService, createFirestoreClientDeletePorts } = require("./client-delete");
const { createFirestoreShareStatsPorts, createShareStatsService } = require("./before-after-share-stats");
const { DEFAULT_MODEL, createOpenAIProvider } = require("./openai-provider");
const { createFirestorePolicyService } = require("./policy");
const { createPhotoBackupCleanupService } = require("./photo-backup-cleanup");

if (!getApps().length) initializeApp();

const OPENAI_API_KEY = defineSecret("OPENAI_API_KEY");
const AI_EXECUTE_ROUTE = "/v1/ai/execute";
const allowedOrigins = parseAllowedOrigins(process.env.AI_ALLOWED_ORIGINS);
const firestore = getFirestore();
const policyService = createFirestorePolicyService({
  firestore,
  mode: process.env.AI_POLICY_MODE,
  consentPolicyVersion: "2026-08-23",
  minuteLimit: process.env.AI_RATE_LIMIT_PER_MINUTE || 8,
  dailyLimit: process.env.AI_RATE_LIMIT_PER_DAY || 80,
});
const idempotencyStore = createFirestoreIdempotencyStore({ firestore });
const aiRecordingOperations = createAIRecordingOperations({ firestore, logger });
const photoBackupCleanupService = createPhotoBackupCleanupService({ firestore, bucket: getStorage().bucket() });
let openAIProvider;

const accountDeletionService = createAccountDeletionService({
  async listMembershipsByUserId(uid) {
    const snapshot = await getFirestore().collection("memberships").where("userId", "==", uid).get();
    return snapshot.docs.map((membership) => ({ id: membership.id, data: membership.data() }));
  },
  async listActiveOwnersByOrganizationId(organizationId) {
    const snapshot = await getFirestore().collection("memberships").where("organizationId", "==", organizationId).get();
    return snapshot.docs.map((membership) => ({ id: membership.id, data: membership.data() }));
  },
  async listOrganizationsOwnedByUserId(uid) {
    const snapshot = await getFirestore().collection("organizations").where("ownerId", "==", uid).get();
    return snapshot.docs.map((organization) => ({ id: organization.id }));
  },
  deleteStoragePrefix(prefix) {
    return getStorage().bucket().deleteFiles({ prefix, force: true });
  },
  deleteUserTree(path) {
    const db = getFirestore();
    return db.recursiveDelete(db.doc(path));
  },
  deleteLegacyOrganization(path) {
    const db = getFirestore();
    return db.recursiveDelete(db.doc(path));
  },
  deleteMembership(path) {
    return getFirestore().doc(path).delete();
  },
  deleteAuthUser(uid) {
    return getAuth().deleteUser(uid);
  },
});

const memberLookupService = createMemberLookupService({
  findUserByEmail: (email) => getAuth().getUserByEmail(email),
  async findUsersByUids(uids) {
    const result = await getAuth().getUsers(uids.map((uid) => ({ uid })));
    return result.users.map((user) => ({ uid: user.uid, email: user.email || "" }));
  },
  async readMembership(membershipDocumentId) {
    const snapshot = await getFirestore().collection("memberships").doc(membershipDocumentId).get();
    return snapshot.exists ? snapshot.data() : null;
  },
});

const memberLinkPorts = createFirestoreMemberLinkPorts({ firestore, FieldValue });
const memberLinkService = createMemberLinkService({
  ...memberLinkPorts,
  /* 연결 직후 투영 확인 (2026-11-09). 같은 계정으로 다시 이으면 트리거가 불리지
     않아, 투영이 없던 회원이 "준비 중" 에 머물렀다. */
  ensureMemberView: async ({ organizationId, clientId, userId, at }) => ensureMemberView(firestore, {
    organizationId, clientId, userId, eventAt: at,
    buildJourney: await loadBuildJourney(), log: logger,
  }),
});

/* 회원이 자기 계정을 지우는 통로. 쓰기 모양은 연결과 같은 파일이 들고 있다 --
   갈라지면 한쪽만 고쳐진다. */
const memberAccountService = createMemberAccountService({
  readLink: memberLinkPorts.readLink,
  purgeMemberAccount: async (input) => {
    const result = await memberLinkPorts.purgeMemberAccount(input);
    await require('./before-after-notifications').eraseMemberShares(firestore, input.userId, getStorage().bucket());
    return result;
  },
  deleteAuthUser: (userId) => getAuth().deleteUser(userId),
});

/* 연락처 변경. 번호는 회원의 정체라 서버만 바꾼다 -- 규칙은 클라이언트가
   phone 을 직접 쓰지 못하게 잠그고, 여기가 유일한 문이다. */
const clientPhoneService = createClientPhoneService({
  ...createFirestoreClientPhonePorts({ firestore, FieldValue }),
  async readMembership(membershipDocumentId) {
    const snapshot = await firestore.collection("memberships").doc(membershipDocumentId).get();
    return snapshot.exists ? snapshot.data() : null;
  },
});

/* 보관된 빈 회원 삭제. 근거는 client-delete.js 머리말. */
const clientDeleteService = createClientDeleteService({
  ...createFirestoreClientDeletePorts(firestore, memberLinkPorts),
  readMembership: memberLinkPorts.readMembership,
});

/* 투영 점검·재작성. loadBuildJourney 는 아래에 선언돼 있지만 함수 선언이라
   끌어올려지고, 실제로 불리는 것은 요청이 왔을 때다. */
const memberViewAdminService = createMemberViewAdminService(
  createFirestoreMemberViewAdminPorts({ firestore, loadBuildJourney }),
);

const handler = createAIGatewayHandler({
  verifyIdToken: (token) => getAuth().verifyIdToken(token, true),
  policyService,
  idempotencyStore,
  aiRecordingOperations,
  getProvider: async () => {
    if (!openAIProvider) {
      openAIProvider = createOpenAIProvider({
        apiKey: OPENAI_API_KEY.value(),
        model: process.env.AI_MODEL || DEFAULT_MODEL,
      });
    }
    return openAIProvider;
  },
});

function requestPath(req) {
  const raw = String(req.path || req.url || "").split("?")[0];
  return raw.length > 1 && raw.endsWith("/") ? raw.slice(0, -1) : raw;
}

exports.aiGateway = onRequest({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 60,
  memory: "256MiB",
  secrets: [OPENAI_API_KEY],
  cors: false,
  invoker: "public",
}, async (req, res) => {
  try {
    if (applyCors(req, res, allowedOrigins)) return;
    if (requestPath(req) !== AI_EXECUTE_ROUTE) throw new GatewayError("invalid_request", { status: 404 });
    await handler(req, res);
  } catch (error) {
    sendError(res, error);
  }
});

function accountDeletionHttpsError(error) {
  const details = {
    code: String(error?.code || "account_deletion_failed"),
    stage: String(error?.stage || "unknown"),
    completedStages: Array.isArray(error?.completedStages) ? error.completedStages : [],
    retryable: error?.retryable === true,
  };
  if (details.code === "unauthenticated" || details.code === "reauthentication_required") {
    return new HttpsError("unauthenticated", "Please sign in again before deleting the account.", details);
  }
  if (details.code === "sole_organization_owner") {
    return new HttpsError("failed-precondition", "Assign another organization owner before deleting this account.", details);
  }
  if (["invalid_request", "confirmation_required", "client_authority_rejected", "invalid_membership_scope"].includes(details.code)) {
    return new HttpsError("invalid-argument", "The account deletion request is invalid.", details);
  }
  if (details.retryable) return new HttpsError("unavailable", "Account deletion did not finish. Please retry.", details);
  return new HttpsError("internal", "Account deletion did not finish.", details);
}

exports.deleteCurrentUserAccount = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 540,
  memory: "256MiB",
  invoker: "public",
}, async (request) => {
  try {
    return await accountDeletionService.deleteCurrentUserAccount(request);
  } catch (error) {
    logger.error("account_deletion_failed", {
      code: String(error?.code || "unknown"),
      stage: String(error?.stage || "unknown"),
      retryable: error?.retryable === true,
    });
    throw accountDeletionHttpsError(error);
  }
});

exports.purgeExpiredPhotoBackups = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 120,
  memory: "256MiB",
  invoker: "public",
}, async (request) => {
  const uid = String(request?.auth?.uid || "").trim();
  if (!uid) throw new HttpsError("unauthenticated", "Authentication is required.");
  try {
    return await photoBackupCleanupService.purgeForUser(uid);
  } catch (error) {
    logger.error("photo_backup_cleanup_failed", { code: String(error?.code || "unknown") });
    throw new HttpsError("internal", "Photo backup cleanup failed.");
  }
});

/**
 * 조회 실패를 종류별로 가른다. 대표에게는 "오타인가, 아직 가입을 안 했나,
 * 내가 이 센터의 대표가 아닌가"가 서로 다른 할 일이다.
 */
function memberLookupHttpsError(error) {
  const code = String(error?.code || "lookup_unavailable");
  const details = { code, stage: String(error?.stage || "unknown") };
  if (code === "unauthenticated") return new HttpsError("unauthenticated", "Please sign in again.", details);
  if (code === "not_owner") return new HttpsError("permission-denied", "Only the centre owner may look up a member.", details);
  if (code === "user_not_found") return new HttpsError("not-found", "No account uses that e-mail yet.", details);
  if (code === "invalid_email" || code === "invalid_request") {
    return new HttpsError("invalid-argument", "The lookup request is invalid.", details);
  }
  return new HttpsError("unavailable", "The lookup did not finish. Please retry.", details);
}

/* 이 센터 사람들의 로그인 이메일. 대표 화면이 같은 이름의 계정을 가린다 (member-lookup.js). */
exports.listCentreMemberEmails = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 30,
  memory: "256MiB",
  invoker: "public",
}, async (request) => {
  try {
    const result = await memberLookupService.listEmails(request);
    logger.info("member_emails_listed", {
      organizationId: String(request?.data?.organizationId || ""),
      asked: Array.isArray(request?.data?.userIds) ? request.data.userIds.length : 0,
      found: Object.keys(result.emails).length,
    });
    return result;
  } catch (error) {
    logger.warn("member_emails_failed", {
      feature: "member_emails", errorDomain: "firebase_auth",
      organizationId: String(request?.data?.organizationId || ""),
      errorCode: String(error?.code || "unknown"),
      stage: String(error?.stage || "unknown"),
      message: String(error?.cause?.message || error?.message || "").slice(0, 200),
    });
    throw memberLookupHttpsError(error);
  }
});

exports.lookupCentreMemberByEmail = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 30,
  memory: "256MiB",
  invoker: "public",
}, async (request) => {
  try {
    const result = await memberLookupService.lookupByEmail(request);
    /* 조회 자체를 남긴다. 이메일도 uid 도 적지 않는다 (§7) -- 어느 센터에서
       몇 번 조회했는지만으로 이 통로가 캐는 데 쓰이는지 알 수 있다. */
    logger.info("member_lookup_succeeded", {
      organizationId: String(request?.data?.organizationId || ""),
      alreadyMember: result.membership !== null,
    });
    return result;
  } catch (error) {
    logger.warn("member_lookup_failed", {
      organizationId: String(request?.data?.organizationId || ""),
      code: String(error?.code || "unknown"),
      stage: String(error?.stage || "unknown"),
    });
    throw memberLookupHttpsError(error);
  }
});

/* ── 계정 ↔ 회원 연결 ─────────────────────────────────────────────────────
   설계 10장 6번. 근거는 member-link.js 머리말에 있다. */

function memberLinkHttpsError(error) {
  const code = String(error?.code || "link_unavailable");
  const details = { code, stage: String(error?.stage || "unknown") };
  if (code === "unauthenticated") return new HttpsError("unauthenticated", "Please sign in again.", details);
  if (code === "phone_not_verified") {
    return new HttpsError("failed-precondition", "Verify your phone number first.", details);
  }
  if (code === "not_owner") return new HttpsError("permission-denied", "Only the centre owner may link a member.", details);
  if (code === "client_not_found") return new HttpsError("not-found", "That member is not on the roster.", details);
  if (code === "already_linked") return new HttpsError("already-exists", "That member is linked to another account.", details);
  if (code === "invalid_request") return new HttpsError("invalid-argument", "The link request is invalid.", details);
  return new HttpsError("unavailable", "The link did not finish. Please retry.", details);
}

const MEMBER_LINK_OPTIONS = {
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 60,
  memory: "256MiB",
  invoker: "public",
};

/** 연결 통로 하나를 감싼다. 로그에 uid·번호는 적지 않는다 (§7). */
function memberLinkCallable(stage, run) {
  return async (request) => {
    try {
      const result = await run(request);
      logger.info("member_link_succeeded", {
        feature: "member_link", stage,
        organizationId: String(request?.data?.organizationId || ""),
        status: String(result?.status || ""),
        /* 연결된 회원마다 투영 확인 결과: present · written · failed(원본 코드) … */
        views: (Array.isArray(result?.views) ? result.views : [])
          .map((item) => [item?.outcome, item?.code].filter(Boolean).join(":")),
      });
      return result;
    } catch (error) {
      logger.warn("member_link_failed", {
        feature: "member_link", stage,
        organizationId: String(request?.data?.organizationId || ""),
        errorDomain: "member_link",
        errorCode: String(error?.code || "unknown"),
        failedStage: String(error?.stage || "unknown"),
      });
      throw memberLinkHttpsError(error);
    }
  };
}

exports.linkMemberAccount = onCall(
  MEMBER_LINK_OPTIONS,
  memberLinkCallable("self", (request) => memberLinkService.linkForCaller(request)),
);

exports.linkMemberAccountByOwner = onCall(
  MEMBER_LINK_OPTIONS,
  memberLinkCallable("owner", (request) => memberLinkService.linkByOwner(request)),
);

exports.unlinkMemberAccount = onCall(
  MEMBER_LINK_OPTIONS,
  memberLinkCallable("unlink", (request) => memberLinkService.unlink(request)),
);

/* ── 계정 삭제 ────────────────────────────────────────────────────────────
   App Store 5.1.1(v). 지우는 것은 계정이고 센터 명부가 아니다 --
   근거는 member-account.js 머리말에 있다. */

exports.deleteMemberAccount = onCall(MEMBER_LINK_OPTIONS, async (request) => {
  try {
    const result = await memberAccountService.deleteForCaller(request);
    /* 로그에 uid·번호·이름은 적지 않는다 (§7). 끊은 연결 수만 센다. */
    logger.info("member_account_deleted", {
      feature: "member_account", stage: "delete",
      unlinked: Number(result?.unlinked) || 0,
    });
    return result;
  } catch (error) {
    logger.warn("member_account_delete_failed", {
      feature: "member_account", stage: "delete",
      errorDomain: "member_account",
      errorCode: String(error?.code || "unknown"),
      failedStage: String(error?.stage || "unknown"),
    });
    throw memberAccountHttpsError(error);
  }
});

/** 삭제 실패를 종류별로 가른다. 되돌릴 수 있는 것과 아닌 것이 다르다. */
function memberAccountHttpsError(error) {
  const code = String(error?.code || "delete_unavailable");
  const details = { code, stage: String(error?.stage || "unknown") };
  if (code === "unauthenticated") return new HttpsError("unauthenticated", "Please sign in again.", details);
  /* 연결은 끊겼고 계정만 남았다. 다시 로그인하면 번호로 다시 이어진다. */
  if (code === "account_not_removed") {
    return new HttpsError("internal", "The account was not fully removed. Please retry.", details);
  }
  return new HttpsError("unavailable", "The deletion did not finish. Please retry.", details);
}

exports.listPendingMemberLinks = onCall(
  MEMBER_LINK_OPTIONS,
  memberLinkCallable("pending", (request) => memberLinkService.listPending(request)),
);

/* ── 투영 점검 · 재작성 ───────────────────────────────────────────────────
   설계 11장. 대표만 부른다. 근거는 member-view-admin.js 머리말에 있다. */

function memberViewAdminHttpsError(error) {
  const code = String(error?.code || "admin_unavailable");
  const details = { code, stage: String(error?.stage || "unknown") };
  if (code === "unauthenticated") return new HttpsError("unauthenticated", "Please sign in again.", details);
  if (code === "not_owner") return new HttpsError("permission-denied", "Only the centre owner may run this.", details);
  if (code === "invalid_request") return new HttpsError("invalid-argument", "A location or a member is required.", details);
  return new HttpsError("unavailable", "The check did not finish. Please retry.", details);
}

const MEMBER_VIEW_ADMIN_OPTIONS = {
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  /* 회원을 200명까지 훑는다. 함수 안의 시간 예산(45초)이 먼저 걸려 커서를
     돌려주므로, 이 값은 그 위의 여유다. */
  timeoutSeconds: 120,
  memory: "512MiB",
  invoker: "public",
};

function memberViewAdminCallable(stage, run) {
  return async (request) => {
    try {
      const result = await run(request);
      logger.info("member_view_admin_finished", {
        feature: "member_view", stage,
        organizationId: String(request?.data?.organizationId || ""),
        checked: Number(result?.checked) || 0,
        ok: result?.ok === true,
        dryRun: result?.dryRun,
      });
      return result;
    } catch (error) {
      logger.warn("member_view_admin_failed", {
        feature: "member_view", stage,
        organizationId: String(request?.data?.organizationId || ""),
        errorDomain: "member_view_admin",
        errorCode: String(error?.code || "unknown"),
        failedStage: String(error?.stage || "unknown"),
      });
      throw memberViewAdminHttpsError(error);
    }
  };
}

exports.verifyMemberViews = onCall(
  MEMBER_VIEW_ADMIN_OPTIONS,
  memberViewAdminCallable("verify", (request) => memberViewAdminService.verify(request)),
);

exports.rebuildMemberViews = onCall(
  MEMBER_VIEW_ADMIN_OPTIONS,
  memberViewAdminCallable("rebuild", (request) => memberViewAdminService.rebuild(request)),
);

exports.cleanupExpiredPhotoBackups = onSchedule({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  schedule: "every day 03:00",
  timeZone: "Asia/Seoul",
  timeoutSeconds: 300,
  memory: "256MiB",
}, async () => {
  const result = await photoBackupCleanupService.purgeExpiredGlobal();
  logger.info("photo_backup_cleanup_completed", { purged: result.purged, remaining: result.remaining });
});

/* ── 연락처 변경 ──────────────────────────────────────────────────────────
   번호는 회원의 정체다. 회원 앱이 인증된 번호로 명부를 찾고, 엑셀 이관이
   번호로 문서 id 를 만든다 -- 그래서 바꾸는 일은 중복 검사와 이전 번호 기록,
   그리고 연결 해제가 함께 일어나야 한다. 규칙으로는 못 하므로 callable 이고,
   규칙은 클라이언트가 phone 을 직접 쓰지 못하게 잠근다. */

function clientPhoneHttpsError(error) {
  const code = String(error?.code || "phone_unavailable");
  const details = { code };
  /* 중복일 때 누구의 번호인지는 **대표·FC매니저에게만** 실린다. 판정이 이미
     걸러서 올려 보내므로 여기서는 있는 것만 전달한다 (client-phone.js 의
     duplicateAnswer). */
  if (error?.clientName) details.clientName = error.clientName;
  if (Number.isInteger(error?.limit)) details.limit = error.limit;

  if (code === "unauthenticated") return new HttpsError("unauthenticated", "Please sign in again.", details);
  if (["phone_not_allowed", "phone_not_my_client", "not_owner"].includes(code)) {
    return new HttpsError("permission-denied", "This account may not change that number.", details);
  }
  if (code === "phone_daily_limit") {
    return new HttpsError("resource-exhausted", "The daily limit was reached.", details);
  }
  if (["phone_invalid", "phone_same", "phone_duplicate", "phone_no_client", "phone_invalid_request"].includes(code)) {
    return new HttpsError("invalid-argument", "The number was refused.", details);
  }
  return new HttpsError("unavailable", "The change did not finish. Please retry.", details);
}

const CLIENT_PHONE_OPTIONS = {
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 60,
  memory: "256MiB",
  invoker: "public",
};

function clientPhoneCallable(stage, run) {
  return async (request) => {
    try {
      const result = await run(request);
      logger.info("client_phone_finished", { feature: "client_phone", stage });
      return result;
    } catch (error) {
      /* 원본 코드를 그대로 남긴다. 번호도 이름도 남기지 않는다 -- 진단에
         개인정보를 적지 않는 것이 이 저장소의 규칙이다. */
      logger.error("client_phone_failed", {
        feature: "client_phone", stage,
        errorDomain: "firestore",
        errorCode: String(error?.code || "unknown"),
        message: String(error?.cause?.message || error?.message || "").slice(0, 200),
      });
      throw clientPhoneHttpsError(error);
    }
  };
}

exports.updateClientPhone = onCall(
  CLIENT_PHONE_OPTIONS,
  clientPhoneCallable("update", (request) => clientPhoneService.update(request)),
);

/* 보관된 빈 회원 삭제 (2026-11-19). 무엇이 남아 있어서 못 지우는지(kinds)를 함께
   돌려준다 -- 화면이 "회원권이 있어요" 처럼 이유를 말해야 한다. */
function clientDeleteHttpsError(error) {
  const code = String(error?.code || "client_delete_unavailable");
  const details = { code };
  if (Array.isArray(error?.kinds)) details.kinds = error.kinds;
  if (code === "unauthenticated") return new HttpsError("unauthenticated", "Please sign in again.", details);
  if (code === "client_delete_not_allowed") return new HttpsError("permission-denied", "This account may not delete members.", details);
  if (code === "client_delete_no_client") return new HttpsError("not-found", "The member was not found.", details);
  if (["client_delete_not_archived", "client_delete_has_history"].includes(code)) {
    return new HttpsError("failed-precondition", "The member cannot be deleted.", details);
  }
  if (code === "client_delete_invalid_request") return new HttpsError("invalid-argument", "The request was refused.", details);
  return new HttpsError("unavailable", "The delete did not finish. Please retry.", details);
}

exports.deleteArchivedClient = onCall(CLIENT_PHONE_OPTIONS, async (request) => {
  try {
    const result = await clientDeleteService.remove(request);
    logger.info("client_delete_finished", { feature: "client_delete", stage: "delete", unlinked: result.unlinked });
    return result;
  } catch (error) {
    // 원본 코드를 그대로. 번호 · 이름은 남기지 않는다.
    logger.error("client_delete_failed", {
      feature: "client_delete", stage: "delete",
      errorDomain: String(error?.code || "").startsWith("client_delete_") ? "app" : "firestore",
      errorCode: String(error?.code || "unknown"),
      kinds: Array.isArray(error?.kinds) ? error.kinds : [],
      message: String(error?.cause?.message || error?.message || "").slice(0, 200),
    });
    throw clientDeleteHttpsError(error);
  }
});

/* 비포애프터 공유 현황 (2026-11-21). 대표 · 총괄만, 누가 · 어느 회원에게 · 언제 · 상태만 (before-after-share-stats.js). */
const shareStatsService = createShareStatsService({
  ...createFirestoreShareStatsPorts(firestore),
  readMembership: memberLinkPorts.readMembership,
});
function shareStatsHttpsError(error) {
  const code = String(error?.code || "share_stats_unavailable");
  const details = { code };
  if (code === "unauthenticated") return new HttpsError("unauthenticated", "Please sign in again.", details);
  if (code === "share_stats_not_allowed") return new HttpsError("permission-denied", "This account may not read share stats.", details);
  if (code === "share_stats_invalid_request") return new HttpsError("invalid-argument", "The request was refused.", details);
  return new HttpsError("unavailable", "The read did not finish. Please retry.", details);
}
exports.beforeAfterShareStats = onCall(CLIENT_PHONE_OPTIONS, async (request) => {
  try {
    const result = await shareStatsService.list(request);
    logger.info("share_stats_listed", { feature: "before_after_stats", rows: result.rows.length, truncated: result.truncated });
    return result;
  } catch (error) {
    logger.error("share_stats_failed", {
      feature: "before_after_stats", stage: String(error?.stage || "unknown"),
      errorDomain: String(error?.code || "").startsWith("share_stats_") ? "app" : "firestore",
      errorCode: String(error?.code || "unknown"),
      causeCode: String(error?.cause?.code || ""),
      message: String(error?.cause?.message || error?.message || "").slice(0, 200),
    });
    throw shareStatsHttpsError(error);
  }
});

/* 번호 철자가 깨진 회원 목록. 읽기만 한다 -- 한꺼번에 정규화하면 아예 틀린
   번호가 "정상" 이 되어 더 찾기 어려워진다 (client-phone-store.js). */
exports.listMalformedClientPhones = onCall(
  CLIENT_PHONE_OPTIONS,
  clientPhoneCallable("list_malformed", (request) => clientPhoneService.listMalformed(request)),
);

/* ── 회원용 투영 트리거 ────────────────────────────────────────────────────
   설계 10장 5번. 자세한 근거는 member-view-triggers.js 머리말에 있다.

   passes 와 clients 둘만 단다. 원장에 쓰는 다섯 함수가 전부 같은 배치에서
   passes 문서도 쓰므로, passes 트리거 하나가 원장 변화까지 잡는다.

   retry 는 끄고 간다. 망가진 문서 하나가 무한히 재시도되면 비용만 쌓이고,
   놓친 투영은 다음 쓰기나 백필이 채운다. */

/* 여정 계산은 functions/shared 에 ESM 으로 있다. 이 파일은 CommonJS 라
   require 할 수 없어 동적 import 로 읽는다 -- Node 가 모듈을 캐시하므로
   인스턴스당 한 번이다. 복사본을 두지 않는 이유는 그 사본이 언젠가 원본과
   어긋나기 때문이다. */
let journeyModule = null;
async function loadBuildJourney() {
  if (!journeyModule) journeyModule = await import("../shared/pass-journey.mjs");
  return journeyModule.buildPassJourney;
}

const MEMBER_VIEW_TRIGGER_OPTIONS = {
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  memory: "256MiB",
  timeoutSeconds: 120,
  retry: false,
};

exports.rebuildMemberViewOnPassWrite = onDocumentWritten({
  ...MEMBER_VIEW_TRIGGER_OPTIONS,
  document: "organizations/{organizationId}/passes/{passId}",
}, async (event) => {
  const clientIds = clientIdsFromPassChange(
    event.data?.before?.data() || null,
    event.data?.after?.data() || null,
  );
  if (!clientIds.length) return;
  const results = await rebuildMemberViews(firestore, {
    organizationId: event.params.organizationId,
    clientIds,
    eventAt: new Date(event.time),
    buildJourney: await loadBuildJourney(),
    log: logger,
  });
  logger.info("member_view_rebuilt", {
    feature: "member_view", stage: "pass_write",
    organizationId: event.params.organizationId,
    // 회원 id 는 남기지 않는다. 몇 건이 어떻게 끝났는지만 센다.
    counts: results.reduce((tally, item) => ({ ...tally, [item.outcome]: (tally[item.outcome] || 0) + 1 }), {}),
  });
});

exports.rebuildMemberViewOnClientWrite = onDocumentWritten({
  ...MEMBER_VIEW_TRIGGER_OPTIONS,
  document: "organizations/{organizationId}/clients/{clientId}",
}, async (event) => {
  const results = await rebuildMemberViews(firestore, {
    organizationId: event.params.organizationId,
    clientIds: [event.params.clientId],
    eventAt: new Date(event.time),
    buildJourney: await loadBuildJourney(),
    log: logger,
  });
  /* 그 번호로 막혀 있던 회원 앱 연결을 다시 묻게 한다 (2026-11-29, member-relink.js). 이름 · 번호는 남기지 않는다. */
  const after = event.data?.after?.exists ? event.data.after.data() || {} : null;
  const reopened = after
    ? await reopenRejectedLinks(firestore, { phone: after.phone, clientUserId: after.userId, at: new Date(event.time) }, { log: logger })
    : { reopened: 0 };
  logger.info("member_view_rebuilt", {
    feature: "member_view", stage: "client_write",
    organizationId: event.params.organizationId,
    counts: results.reduce((tally, item) => ({ ...tally, [item.outcome]: (tally[item.outcome] || 0) + 1 }), {}),
    reopenedLinks: reopened.reopened,
  });
});

/* 강사가 회원에게 보낼 말을 적었을 때. 이 쓰기는 회원권도 회원 문서도
   건드리지 않으므로 위의 두 트리거로는 잡히지 않는다. */
exports.rebuildMemberViewOnLessonNoteWrite = onDocumentWritten({
  ...MEMBER_VIEW_TRIGGER_OPTIONS,
  document: "organizations/{organizationId}/lessonNotes/{noteId}",
}, async (event) => {
  const clientIds = clientIdsFromLessonNoteChange(
    event.data?.before?.data() || null,
    event.data?.after?.data() || null,
  );
  if (!clientIds.length) return;
  const results = await rebuildMemberViews(firestore, {
    organizationId: event.params.organizationId,
    clientIds,
    eventAt: new Date(event.time),
    buildJourney: await loadBuildJourney(),
    log: logger,
  });
  logger.info("member_view_rebuilt", {
    feature: "member_view", stage: "lesson_note_write",
    organizationId: event.params.organizationId,
    counts: results.reduce((tally, item) => ({ ...tally, [item.outcome]: (tally[item.outcome] || 0) + 1 }), {}),
  });
});

/* 강사가 일정을 등록 · 수정 · 취소했을 때 (2026-10-30). 확정 단계 없이 곧바로
   회원 데이터에 반영한다 -- 회원 앱의 달력과 "오늘 수업" 이 이것을 그린다.
   확정(차감)도 같은 문서를 completed 로 바꾸며 여기를 지난다. */
exports.rebuildMemberViewOnLessonWrite = onDocumentWritten({
  ...MEMBER_VIEW_TRIGGER_OPTIONS,
  document: "organizations/{organizationId}/lessons/{lessonId}",
}, async (event) => {
  const clientIds = clientIdsFromLessonChange(
    event.data?.before?.data() || null,
    event.data?.after?.data() || null,
  );
  if (!clientIds.length) return;
  const results = await rebuildMemberViews(firestore, {
    organizationId: event.params.organizationId,
    clientIds,
    eventAt: new Date(event.time),
    buildJourney: await loadBuildJourney(),
    log: logger,
  });
  logger.info("member_view_rebuilt", {
    feature: "member_view", stage: "lesson_write",
    organizationId: event.params.organizationId,
    counts: results.reduce((tally, item) => ({ ...tally, [item.outcome]: (tally[item.outcome] || 0) + 1 }), {}),
  });
});

exports._test = {
  AI_EXECUTE_ROUTE,
  accountDeletionHttpsError,
  memberLinkHttpsError,
  memberLookupHttpsError,
  clientPhoneHttpsError,
  memberViewAdminHttpsError,
  requestPath,
};

/* ── 강사가 보는 회원의 범위 ──────────────────────────────────────────────
   clients.instructorIds 를 채운다. 근거는 instructor-scope-triggers.js 머리말과
   docs/instructor-scope-plan.md 에 있다.

   passes 하나만 단다. 발급·차감·인수인계·양도·종료·취소가 전부 같은 배치에서
   passes 문서를 쓰므로 이 트리거 하나가 모두를 잡는다.

   retry 는 끄고 간다. 놓친 회원은 rebuildInstructorIds 가 채운다 -- 무한히
   재시도되는 망가진 문서 하나보다 다시 돌릴 수 있는 문 하나가 낫다. */
const INSTRUCTOR_SCOPE_TRIGGER_OPTIONS = {
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  memory: "256MiB",
  timeoutSeconds: 120,
  retry: false,
};

exports.syncInstructorIdsOnPassWrite = onDocumentWritten({
  ...INSTRUCTOR_SCOPE_TRIGGER_OPTIONS,
  document: "organizations/{organizationId}/passes/{passId}",
}, async (event) => {
  const clientIds = clientIdsFromPassChangeForScope(
    event.data?.before?.data() || null,
    event.data?.after?.data() || null,
  );
  if (!clientIds.length) return;
  const results = await syncInstructorIds(firestore, {
    organizationId: event.params.organizationId,
    clientIds,
    now: new Date(event.time),
    log: logger,
  });
  logger.info("instructor_scope_synced", {
    feature: "instructor_scope", stage: "pass_write",
    organizationId: event.params.organizationId,
    // 회원 id 는 남기지 않는다. 몇 건이 어떻게 끝났는지만 센다.
    counts: results.reduce((tally, item) => ({ ...tally, [item.outcome]: (tally[item.outcome] || 0) + 1 }), {}),
  });
});

const INSTRUCTOR_SCOPE_ADMIN_OPTIONS = {
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  memory: "512MiB",
  /* 조직 전체를 훑는다. 회원 120명 규모에서는 몇 초지만, 여유를 둔다 --
     중간에 잘리면 절반만 채워진 채로 끝나고 그것이 제일 나쁜 상태다. */
  timeoutSeconds: 540,
};

/**
 * 대표만 부른다. 채우기와 검증 둘 다 조직 전체를 읽으므로, 소속만으로는
 * 열 수 없다 -- 강사가 부를 수 있으면 센터 전체 회원 수를 세는 문이 된다.
 */
function instructorScopeCallable(stage, run) {
  return async (request) => {
    const callerUid = String(request?.auth?.uid || "").trim();
    const organizationId = String(request?.data?.organizationId || "").trim();
    const dryRun = request?.data?.dryRun === true;
    if (!callerUid) throw new HttpsError("unauthenticated", "Please sign in again.");
    if (!organizationId) throw new HttpsError("invalid-argument", "organizationId is required.");

    const membership = await firestore
      .collection("memberships").doc(membershipId(organizationId, callerUid)).get();
    if (!isOwnerLevel(membership.exists ? membership.data() : null)) {
      throw new HttpsError("permission-denied", "Only an owner or area manager can run this.");
    }

    try {
      const result = await run({ organizationId, dryRun });
      /* 결과를 통째로 뿌리지 않는다. verify 가 담당 없는 회원의 **이름**을
         함께 돌려주는데, 그것은 대표 화면으로 가는 값이지 로그에 남길 값이
         아니다 (CLAUDE.md 진단 7번). 숫자만 센다. */
      logger.info("instructor_scope_admin", {
        feature: "instructor_scope", stage, organizationId,
        ...Object.fromEntries(Object.entries(result || {})
          .filter(([, value]) => typeof value === "number" || typeof value === "boolean")),
      });
      return result;
    } catch (error) {
      logger.error("instructor_scope_admin_failed", {
        feature: "instructor_scope", stage, organizationId,
        errorCode: error?.code || "unknown", message: error?.message || "",
      });
      throw new HttpsError("internal", `instructor_scope_${stage}_failed`);
    }
  };
}

/* 일회용 마이그레이션이 아니다. instructorIds 는 파생값이라 트리거가 한 번
   실패하면 강사가 회원을 잃는다 -- 언제든 다시 돌릴 수 있어야 한다. */
exports.rebuildInstructorIds = onCall(
  INSTRUCTOR_SCOPE_ADMIN_OPTIONS,
  instructorScopeCallable("rebuild", ({ organizationId, dryRun }) => (
    rebuildInstructorIds(firestore, { organizationId, dryRun, log: logger })
  )),
);

/* 고치지 않고 센다. 배포 순서에서 채우기 다음에 이것을 돌려 "운영중인데
   instructorIds 가 빈 회원이 없다" 를 확인한 뒤에야 앱을 내보낸다. */
exports.verifyInstructorIds = onCall(
  INSTRUCTOR_SCOPE_ADMIN_OPTIONS,
  instructorScopeCallable("verify", ({ organizationId }) => (
    verifyInstructorIds(firestore, { organizationId, log: logger })
  )),
);

/* ── 야간 재계산 ──────────────────────────────────────────────────────────
   회원권이 **날짜만 지나 만료되는 순간에는 아무도 쓰지 않는다.** 그래서 A 와 B
   의 회원권을 함께 쓰던 회원이 A 것만 만료되면 다음 쓰기까지 A 가 남는다.

   하루 한 번 다시 센다. 바뀐 것이 없으면 아무것도 쓰지 않으므로(syncOneClient
   의 same 검사) 평소에는 읽기만 하고 끝난다 -- 쓰기가 없으면 memberViews
   트리거도 깨어나지 않는다.

   04:00 KST 다. 수업이 없고, 자정 직후의 만료가 이미 지나간 시각이다. */
/* ── 강사 계정 교체 ──────────────────────────────────────────────────────
   대표 전용. 근거는 instructor-swap.js 머리말에 있다.

   confirm 을 보내지 않으면 미리보기다. 되돌릴 수 없는 쪽이 기본값이면 안
   된다 -- 누적 진행은 더하는 값이라 두 번 돌면 두 배가 되고, 그것은 고칠 수
   없다. 실행도 두 번 눌러 안전하게 만들어 두었지만 기본값은 그대로 읽기다. */
exports.swapInstructorAccount = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 120,
  memory: "512MiB",
  invoker: "public",
}, async (request) => {
  const callerUid = String(request?.auth?.uid || "").trim();
  const organizationId = String(request?.data?.organizationId || "").trim();
  if (!callerUid) throw new HttpsError("unauthenticated", "Please sign in again.");
  if (!organizationId) throw new HttpsError("invalid-argument", "organizationId is required.");

  const membership = await firestore
    .collection("memberships").doc(membershipId(organizationId, callerUid)).get();
  if (!isOwnerLevel(membership.exists ? membership.data() : null)) {
    throw new HttpsError("permission-denied", "Only an owner or area manager can swap an account.");
  }

  const payload = {
    organizationId,
    fromUid: String(request?.data?.fromUid || "").trim(),
    toUid: String(request?.data?.toUid || "").trim(),
    actorId: callerUid,
    /* 소속 문서에서 읽은 역할이다. 부르는 쪽이 보낸 값이 아니다 -- 보냈다면
       "나는 대표입니다" 한 줄로 아래 판정을 지나갈 수 있다. */
    actorRole: String(membership.data()?.role || ""),
  };
  const confirmed = request?.data?.confirm === true;

  try {
    const result = confirmed
      ? await runAccountSwap(firestore, payload)
      : await planAccountSwap(firestore, payload);
    /* 이번 달에 옛 uid 로 박힌 수업료. 옮기지는 않고, 세는 쪽이 합쳐 보여 줄
       금액이 얼마인지만 말한다. */
    const pay = await monthlyPayFor(firestore, {
      organizationId, instructorId: payload.fromUid, month: String(request?.data?.month || ""),
    });
    /* 건수만 남긴다. 이름도 uid 도 로그에 적지 않는다 (§7). */
    logger.info("instructor_swap", {
      feature: "instructor_swap", stage: confirmed ? "apply" : "plan", organizationId,
      passes: result?.counts?.passes || 0, clients: result?.counts?.clients || 0,
      applied: result?.applied === true,
    });
    return { ...result, pay, confirmed };
  } catch (error) {
    logger.error("instructor_swap_failed", {
      feature: "instructor_swap", stage: confirmed ? "apply" : "plan", organizationId,
      errorCode: error?.message || "unknown",
    });
    throw new HttpsError("failed-precondition", String(error?.message || "instructor_swap_failed"));
  }
});

/* ── 운영 설정 쓰기 ──────────────────────────────────────────────────────
   대표 전용. 근거는 runtime-config-admin.js 머리말에 있다.

   규칙은 runtimeConfig 의 쓰기를 닫아 두었다 -- 숫자 하나가 센터 전체의 수업
   확정을 막을 수 있어, 앱에서 실수로 눌러지는 자리를 만들지 않았다. 그 문을
   여는 대신 통로를 하나 낸다. */
exports.updateRuntimeConfig = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 60,
  invoker: "public",
}, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  const document = String(request?.data?.document || "").trim();
  /* 화면이 카드를 감추는 것은 안내이고 막는 것은 여기다. 이 설정은 조직의
     것이 아니라 앱 전체의 것이라, 어느 센터의 대표든 바꿀 수 있다는 뜻이
     되지 않도록 소속 확인을 지나게 둔다.

     **총괄매니저에게는 열지 않는다** (2026-10-10 결정). 다른 자리는 전부
     대표와 같지만 여기만은 아니다 -- settlement 최소 빌드를 올리면 **센터
     전체의 수업 확정이 막히고**, appUpdate 최소 빌드를 올리면 그 번호보다
     낮은 앱이 전부 필수 팝업에 갇힌다. 숫자 하나가 센터를 세우는 자리라
     이관 초기화와 같은 선에 둔다. */
  /* 본문은 runtime-config-admin.js 의 handleRuntimeConfigRequest 다 (2026-10-31) --
     역할마다 테스트가 그 길을 그대로 지난다. 응답과 오류 코드는 전과 같다. */
  try {
    const result = await handleRuntimeConfigRequest(firestore, {
      callerUid: request?.auth?.uid, organizationId, document, value: request?.data?.value,
    }, { membershipId, isActiveOwner, newId: () => firestore.collection("_").doc().id });
    /* 숫자만 남긴다. 이 값이 센터 전체를 막을 수 있어 누가 언제 무엇으로
       바꿨는지가 남아야 한다 (§7 -- 이름도 번호도 아니다). */
    if (document) {
      /* 누가(uid · 역할) · 언제 · 바꾸기 전 · 바꾼 값 (2026-11-07). 설정 값은 계정 id ·
         숫자 · 짧은 문구뿐이다 (이름 · 연락처는 payload 검사에서 막힌다). 같은 내용이
         runtimeConfigChanges/{changeId} 에도 남는다. */
      logger.info("runtime_config_updated", {
        feature: "runtime_config", stage: "write", organizationId, document,
        actorUid: String(request?.auth?.uid || ""), actorRole: result?.change?.actorRole || "",
        at: result?.change?.at instanceof Date ? result.change.at.toISOString() : "", correlationId: result?.change?.id || "",
        before: result?.change?.before ?? null, after: result?.change?.after ?? null,
      });
    }
    return result;
  } catch (error) {
    if (error?.httpsCode) throw new HttpsError(error.httpsCode, error.message);
    if (!error?.writeFailed) throw error;
    logger.error("runtime_config_write_failed", {
      feature: "runtime_config", stage: "write", organizationId, document,
      errorCode: error?.message || "unknown",
    });
    throw new HttpsError("failed-precondition", String(error?.message || "runtime_config_failed"));
  }
});

/* ── 공지 쓰기 · 고치기 · 지우기 ─────────────────────────────────────────
   대표 · 총괄매니저. 총괄매니저는 자기가 쓴 공지만 고치고 지운다. 근거는
   notice-admin.js 머리말에 있다. 규칙은 공지 쓰기를 닫았다 -- 이 통로 하나다.
   updateRuntimeConfig 와 따로 둔다 (그쪽은 계속 대표 전용). */
exports.manageNotice = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 30,
  invoker: "public",
}, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  const action = String(request?.data?.action || "").trim();
  try {
    const result = await handleNoticeRequest(firestore, {
      callerUid: request?.auth?.uid, organizationId, action,
      noticeId: request?.data?.noticeId, value: request?.data?.value,
    }, { membershipId, newId: () => firestore.collection("_").doc().id });
    // 제목 · 본문 · 이름은 남기지 않는다 (§7). 무엇을 했는지와 id 만.
    logger.info("notice_written", { feature: "notices", stage: action, organizationId, noticeId: result.noticeId });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      logger.warn("notice_refused", { feature: "notices", stage: action, organizationId, errorCode: error.reason || error.httpsCode });
      throw new HttpsError(error.httpsCode, error.message, { reason: error.reason || "" });
    }
    logger.error("notice_write_failed", {
      feature: "notices", stage: action, organizationId, errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
    });
    throw new HttpsError("unavailable", "notice_write_failed", { reason: "notice_write_failed" });
  }
});

/* ── 회원 앱 수업 취소 (2026-11-07, 5차 1단계) ─────────────────────────────
   회원은 일정 문서를 쓰지 못한다 -- 이 통로 하나다. 근거는 member-cancel.js 머리말.
   action: "status" (수업 상세가 열릴 때, 쓰지 않음) · "cancel".
   기능 스위치는 runtimeConfig/scheduleSync.memberCancel (처음에는 꺼짐). */
const memberCancelLog = (level, event, fields) => logger[level](event, { feature: "member_cancel", ...fields });

exports.memberCancelLesson = onCall(MEMBER_LINK_OPTIONS, async (request) => {
  const action = String(request?.data?.action || "").trim() === "cancel" ? "cancel" : "status";
  const organizationId = String(request?.data?.organizationId || "").trim();
  const lessonId = String(request?.data?.lessonId || "").trim();
  const input = {
    callerUid: request?.auth?.uid, organizationId,
    clientId: request?.data?.clientId, lessonId,
  };
  try {
    if (action === "status") return await memberCancelStatus(firestore, input, { membershipId });
    /* 취소 뒤 담당 강사 푸시 (2026-11-07). 취소는 이미 끝났다 -- 푸시가 실패해도 취소는
       성공으로 돌려준다. teacherNotice 는 회원 완료 화면이 "전달했어요" 를 말할지 정하는
       값이다. 스위치 runtimeConfig/teacherPush (기본 꺼짐). 근거는 teacher-cancel-push.js. */
    const result = await cancelThenNotifyTeacher(
      firestore,
      () => require("firebase-admin/messaging").getMessaging(),
      input,
      { membershipId, newId: () => firestore.collection("_").doc().id },
      { cancel: memberCancelLesson },
      { log: logger, stamp: () => FieldValue.serverTimestamp() },
    );
    // uid · 이름 · 번호는 남기지 않는다 (§7). 수업 id 와 결과 · 남은 횟수만.
    memberCancelLog("info", "member_cancel_done", {
      stage: "cancel", organizationId, lessonId, outcome: result.outcome,
      remaining: result.remaining, partnerKept: Boolean(result.partnerKept), correlationId: result.recordId,
      teacherNotice: result.teacherNotice, teacherNoticeCode: result.teacherNoticeCode,
      teacherInbox: result.teacherInbox, teacherInboxCode: result.teacherInboxCode,
    });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      memberCancelLog("warn", "member_cancel_refused", {
        stage: action, organizationId, lessonId, errorDomain: "member_cancel",
        errorCode: error.reason || error.httpsCode,
      });
      throw new HttpsError(error.httpsCode, error.message, { reason: error.reason || "" });
    }
    memberCancelLog("error", "member_cancel_failed", {
      stage: action, organizationId, lessonId, errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
    });
    throw new HttpsError("unavailable", "member_cancel_failed", { reason: "member_cancel_failed" });
  }
});

/* 수업 전 몸 상태 전하기 (2026-11-28 대표). action "status" · "save". 근거는 lesson-condition.js.
   부위 · 메모는 로그에 남기지 않는다 -- 건강에 관한 정보다 (§7). */
exports.memberLessonCondition = onCall(MEMBER_LINK_OPTIONS, async (request) => {
  const action = String(request?.data?.action || "").trim() === "save" ? "save" : "status";
  const organizationId = String(request?.data?.organizationId || "").trim();
  const lessonId = String(request?.data?.lessonId || "").trim();
  const log = (level, event, fields) => logger[level](event, { feature: "lesson_condition", stage: action, organizationId, lessonId, ...fields });
  const input = {
    callerUid: request?.auth?.uid, organizationId, lessonId, clientId: request?.data?.clientId,
    condition: request?.data?.condition, consent: request?.data?.consent === true,
  };
  try {
    if (action === "status") return await lessonConditionStatus(firestore, input);
    const { pushTarget, ...result } = await saveLessonCondition(firestore, input, { stamp: () => FieldValue.serverTimestamp() });
    /* 강사 폰 푸시 (2026-11-28). 저장은 이미 끝났다 -- 푸시가 실패해도 저장은 성공이다. */
    const pushed = pushTarget ? await pushToTeacher(firestore, teacherMessaging, pushTarget, { log: logger, stamp: () => FieldValue.serverTimestamp() }) : null;
    log("info", "lesson_condition_saved", { mood: result.mood, notified: result.notified, push: pushed?.push || "none", pushCode: pushed?.errorCode || "" });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      log("warn", "lesson_condition_refused", { errorDomain: "lesson_condition", errorCode: error.reason || error.httpsCode });
      throw new HttpsError(error.httpsCode, error.message, { reason: error.reason || "" });
    }
    log("error", "lesson_condition_failed", {
      errorDomain: "firestore", errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
    });
    throw new HttpsError("unavailable", "lesson_condition_failed", { reason: "lesson_condition_failed" });
  }
});

/* 회원 → 담당 강사 요청 (2026-11-28): 보니따 홈의 [비포애프터 요청] · [피드백 요청].
   담당 강사 알림함에 한 건. 같은 회원 · 같은 종류는 하루 한 번. 근거는 member-request.js. */
exports.memberRequestToTeacher = onCall(MEMBER_LINK_OPTIONS, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  const kind = String(request?.data?.kind || "").trim();
  const log = (level, event, fields) => logger[level](event, { feature: "member_request", organizationId, kind, ...fields });
  try {
    const { pushTargets = [], ...result } = await sendMemberRequest(firestore, {
      callerUid: request?.auth?.uid, organizationId, clientId: request?.data?.clientId, kind,
    }, { stamp: () => FieldValue.serverTimestamp() });
    /* 강사 폰 푸시 (2026-11-28). 알림함은 이미 썼다 -- 푸시 결과는 로그에만. */
    const pushed = await Promise.all(pushTargets.map((target) => pushToTeacher(firestore, teacherMessaging, target, { log: logger, stamp: () => FieldValue.serverTimestamp() })));
    // 회원 이름 · uid 는 남기지 않는다 (§7).
    log("info", "member_request_done", { stage: "send", status: result.status, instructors: result.instructors, push: pushed.map((item) => item.push).join(",") });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      log("warn", "member_request_refused", { stage: "send", errorDomain: "member_request", errorCode: error.reason || error.httpsCode });
      throw new HttpsError(error.httpsCode, error.message, { reason: error.reason || "" });
    }
    log("error", "member_request_failed", {
      stage: "send", errorDomain: "firestore", errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
    });
    throw new HttpsError("unavailable", "member_request_failed", { reason: "member_request_failed" });
  }
});

/* 취소 횟수 추가 부여 -- 강사 앱 회원 상세. 대표 · 총괄매니저, 그 밖에는 담당 강사만. */
exports.grantMemberCancel = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 30,
  invoker: "public",
}, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  try {
    const result = await grantMemberCancel(firestore, {
      callerUid: request?.auth?.uid, organizationId, clientId: request?.data?.clientId,
      amount: request?.data?.amount, reason: request?.data?.reason, reasonCode: request?.data?.reasonCode,
      requestId: request?.data?.requestId,
    }, { membershipId, newId: () => firestore.collection("_").doc().id });
    // 사유 문장 · 회원 이름은 남기지 않는다 (§7).
    memberCancelLog("info", "member_cancel_granted", {
      stage: "grant", organizationId, correlationId: result.grantId, remaining: result.remaining,
      duplicate: Boolean(result.duplicate), reasonCode: result.reasonCode || "", repeat: Boolean(result.repeat),
    });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      memberCancelLog("warn", "member_cancel_grant_refused", {
        stage: "grant", organizationId, errorDomain: "member_cancel", errorCode: error.reason || error.httpsCode,
        role: error.role || "",
      });
      throw new HttpsError(error.httpsCode, error.message, { reason: error.reason || "" });
    }
    memberCancelLog("error", "member_cancel_grant_failed", {
      stage: "grant", organizationId, errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
    });
    throw new HttpsError("unavailable", "member_cancel_grant_failed", { reason: "member_cancel_grant_failed" });
  }
});

/* ── 수업 후 별점 평가 (2026-11-09 대표 요청) ───────────────────────────
   회원 앱이 쓰고(action "status" · "submit"), 대표 화면이 집계를 읽는다. 규칙은 두 컬렉션을
   아무에게도 열지 않는다 -- 이 통로뿐이다. 근거는 lesson-rating.js 머리말.
   스위치는 runtimeConfig/scheduleSync.memberRating (처음에는 꺼짐). */
const lessonRatingLog = (level, event, fields) => logger[level](event, { feature: "lesson_rating", ...fields });

exports.memberLessonRating = onCall(MEMBER_LINK_OPTIONS, async (request) => {
  const action = String(request?.data?.action || "").trim() === "submit" ? "submit" : "status";
  const organizationId = String(request?.data?.organizationId || "").trim();
  const lessonId = String(request?.data?.lessonId || "").trim();
  const input = {
    callerUid: request?.auth?.uid, organizationId,
    clientId: request?.data?.clientId, lessonId, scores: request?.data?.scores,
  };
  try {
    if (action === "status") return await lessonRatingStatus(firestore, input);
    const result = await submitLessonRating(firestore, input);
    /* 점수 · uid · 이름은 남기지 않는다 (§7 · 강사 비공개). 수업 id 와 결과만. */
    lessonRatingLog("info", "lesson_rating_done", {
      stage: "submit", organizationId, lessonId, outcome: result.outcome, correlationId: result.ratingId,
    });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      lessonRatingLog("warn", "lesson_rating_refused", {
        stage: action, organizationId, lessonId, errorDomain: "lesson_rating",
        errorCode: error.reason || error.httpsCode, field: error.field || "",
      });
      throw new HttpsError(error.httpsCode, error.message, { reason: error.reason || "" });
    }
    lessonRatingLog("error", "lesson_rating_failed", {
      stage: action, organizationId, lessonId, errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
    });
    throw new HttpsError("unavailable", "lesson_rating_failed", { reason: "lesson_rating_failed" });
  }
});

exports.manageGroupPayroll = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 30,
  invoker: "public",
}, async (request) => {
  try {
    return await manageGroupPayroll(firestore, request.auth?.uid, request.data, () => FieldValue.serverTimestamp());
  } catch (error) {
    if (error?.httpsCode) throw new HttpsError(error.httpsCode, error.message, { reason: error.message });
    logger.error("group_payroll_failed", { code: error?.code || "unknown" });
    throw new HttpsError("unavailable", "group_payroll_failed");
  }
});

/* 별점 화면: 강사별 응답 수 · 항목별 평균. 대표 · 총괄은 전부, 점장은 자기 지점 강사만(본인 제외).
   월별(수업 시각 기준) 또는 누적. 개별 응답 · 회원은 돌려주지 않는다 (lesson-rating.js). */
exports.lessonRatingStats = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 30,
  invoker: "public",
}, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  try {
    const result = await lessonRatingStats(firestore, {
      callerUid: request?.auth?.uid, organizationId, month: String(request?.data?.month || "").trim(),
    }, { membershipId, isActiveOwner, isOwnerLevel });
    lessonRatingLog("info", "lesson_rating_stats_read", { stage: "stats", organizationId, instructors: result.rows.length, month: result.month, scope: result.scope });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      lessonRatingLog("warn", "lesson_rating_stats_refused", {
        stage: "stats", organizationId, errorDomain: "lesson_rating", errorCode: error.reason || error.httpsCode, role: error.role || "",
      });
      throw new HttpsError(error.httpsCode, error.message, { reason: error.reason || "" });
    }
    lessonRatingLog("error", "lesson_rating_stats_failed", {
      stage: "stats", organizationId, errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
    });
    throw new HttpsError("unavailable", "lesson_rating_stats_failed", { reason: "lesson_rating_stats_failed" });
  }
});

/* ── 점장용 재등록 레이더 (2026-11-24 대표: "점장한테 보이게, 자기 지점만") ──────────────
   점장(직함)에게 원장을 여는 대신 서버가 자기 지점의 회원 · 회원권 · 출석 시각만 골라 준다 (renewal-radar-branch.js). */
const { renewalRadarBranch } = require("./renewal-radar-branch");
exports.renewalRadarBranch = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 60,
  memory: "512MiB",
  invoker: "public",
}, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  try {
    const result = await renewalRadarBranch(firestore, { callerUid: request?.auth?.uid, organizationId });
    logger.info("renewal_radar_branch_read", {
      feature: "renewal_radar", stage: "branch", organizationId, locations: result.locationIds.length,
      clients: result.clients.length, passes: result.passes.length, ledger: result.ledger.length,
    });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      logger.warn("renewal_radar_branch_refused", { feature: "renewal_radar", stage: "branch", organizationId, errorDomain: "renewal_radar", errorCode: error.reason });
      throw new HttpsError(error.httpsCode, error.reason, { reason: error.reason });
    }
    logger.error("renewal_radar_branch_failed", {
      feature: "renewal_radar", stage: "branch", organizationId, errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), detail: String(error?.message || "").slice(0, 300),
    });
    throw new HttpsError("unavailable", "renewal_radar_branch_failed", { reason: "renewal_radar_branch_failed" });
  }
});

/* ── 세션업과 회원 간 양도 ───────────────────────────────────────────────
   대표와 FC매니저가 쓴다. 근거는 pass-admin.js 머리말에 있다.

   규칙은 그대로 둔다 -- 양도는 규칙이 대표에게만 열어 두었고, 세션업이 바꾸는
   totalSessions 는 아예 막혀 있다. 그 문을 여는 대신 통로를 하나 낸다. */
const assertPassAdmin = async (organizationId, callerUid) => {
  if (!callerUid) throw new HttpsError("unauthenticated", "Please sign in again.");
  if (!organizationId) throw new HttpsError("invalid-argument", "organizationId is required.");
  const membership = await firestore
    .collection("memberships").doc(membershipId(organizationId, callerUid)).get();
  /* 화면이 버튼을 감추는 것은 안내이고 막는 것은 여기다. 화면만 믿으면
     호출 한 번으로 지나간다. */
  const data = membership.exists ? membership.data() : null;
  if (!isPassAdmin(data)) {
    throw new HttpsError("permission-denied", "Only the owner or manager can do this.");
  }
  /* 소속 문서를 돌려준다. 세션업 기간 예외는 **대표·총괄매니저만** 열 수 있는데,
     앱이 보낸 역할을 믿으면 그것은 잠긴 문이 아니다 -- 소속 문서가 말한
     역할만 쓴다. FC매니저의 지점(passInManagerScope)도 같은 문서에서 읽는다. */
  return data;
};

exports.managePassHold = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3", timeoutSeconds: 60, invoker: "public",
}, async (request) => {
  const actorId = String(request?.auth?.uid || "");
  if (!actorId) throw new HttpsError("unauthenticated", "hold_permission_denied");
  try {
    return await require("./pass-hold").runPassHold(firestore, {
      organizationId: String(request?.data?.organizationId || ""),
      passId: String(request?.data?.passId || ""), actorId,
      action: request?.data?.action, days: request?.data?.days, until: request?.data?.until, reason: request?.data?.reason,
    });
  } catch (error) {
    const reason = String(error?.message || "hold_failed");
    logger.error("pass_hold_failed", { feature: "pass_hold", stage: "commit", errorCode: String(error?.code || reason) });
    throw new HttpsError(["hold_permission_denied", "pass_out_of_scope"].includes(reason) ? "permission-denied" : "failed-precondition", reason, { code: reason });
  }
});

exports.sessionUpPass = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 60,
  invoker: "public",
}, async (request) => {
  const callerUid = String(request?.auth?.uid || "").trim();
  const organizationId = String(request?.data?.organizationId || "").trim();
  const actorMembership = await assertPassAdmin(organizationId, callerUid);
  const actorRole = String(actorMembership?.role || "").trim();
  try {
    const expiresAt = request?.data?.expiresAt ? new Date(String(request.data.expiresAt)) : null;
    const result = await runSessionUp(firestore, {
      organizationId,
      passId: String(request?.data?.passId || "").trim(),
      actorId: callerUid,
      /* 기간 판정이 쓴다. 앱이 보낸 역할이 아니라 소속 문서의 역할이다. */
      actorRole,
      actorMembership,
      overrideReason: String(request?.data?.overrideReason || ""),
      addSessions: Number(request?.data?.addSessions),
      addPrice: Number(request?.data?.addPrice),
      addService: Number(request?.data?.addService || 0),
      paymentMethod: String(request?.data?.paymentMethod || ""),
      expiresAt: expiresAt && Number.isFinite(expiresAt.getTime()) ? expiresAt : null,
    });
    /* 이름도 금액 밖의 것도 적지 않는다 (§7). 무엇이 몇 회 늘었는지만. */
    logger.info("session_up_done", {
      feature: "session_up", stage: "done", organizationId,
      addedSessions: Number(request?.data?.addSessions) || 0,
      /* 사유는 적지 않는다 (§7) -- 예외였는지 여부만. 사유는 원장에 있다. */
      windowOverride: result?.windowOverride === true,
    });
    return result;
  } catch (error) {
    logger.error("session_up_failed", {
      feature: "session_up", stage: "done", organizationId,
      errorCode: error?.message || "unknown",
    });
    /* 막힌 이유를 그대로 올린다 -- 화면이 "왜 안 되는지" 를 말할 수 있어야 한다. */
    const reason = String(error?.message || "session_up_failed");
    throw new HttpsError(reason === "pass_out_of_scope" ? "permission-denied" : "failed-precondition", reason);
  }
});

exports.handoverPass = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 60,
  invoker: "public",
}, async (request) => {
  const callerUid = String(request?.auth?.uid || "").trim();
  const organizationId = String(request?.data?.organizationId || "").trim();
  const actorMembership = await assertPassAdmin(organizationId, callerUid);
  try {
    const result = await runHandover(firestore, {
      actorMembership,
      organizationId,
      passId: String(request?.data?.passId || "").trim(),
      toClientId: String(request?.data?.toClientId || "").trim(),
      sessions: Number(request?.data?.sessions),
      instructorId: String(request?.data?.instructorId || "").trim(),
      unitPrice: Number(request?.data?.unitPrice || 0),
      actorId: callerUid,
    });
    logger.info("handover_done", {
      feature: "handover", stage: "done", organizationId,
      sessions: Number(request?.data?.sessions) || 0,
    });
    return result;
  } catch (error) {
    logger.error("handover_failed", {
      feature: "handover", stage: "done", organizationId,
      errorCode: error?.message || "unknown",
    });
    const reason = String(error?.message || "handover_failed");
    throw new HttpsError(reason === "pass_out_of_scope" ? "permission-denied" : "failed-precondition", reason);
  }
});

/* ── 이관분 서비스 보정 ───────────────────────────────────────────────────
   한 번 쓰고 지울 통로다. 근거는 service-session-fix.js 머리말에 있다.

   규칙은 그대로 둔다 -- passes 의 update 가 totalSessions 를 막고 있고, 한 번
   쓰는 보정을 위해 그 문을 여는 것은 그 문이 영원히 열려 있게 되는 일이다. */
exports.fixMigratedServiceSessions = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 300,
  memory: "512MiB",
  invoker: "public",
}, async (request) => {
  const callerUid = String(request?.auth?.uid || "").trim();
  const organizationId = String(request?.data?.organizationId || "").trim();
  /* 미리보기가 기본이다. 고치려면 confirm 을 명시해야 한다. */
  const confirmed = request?.data?.confirm === true;
  if (!callerUid) throw new HttpsError("unauthenticated", "Please sign in again.");
  if (!organizationId) throw new HttpsError("invalid-argument", "organizationId is required.");

  const membership = await firestore
    .collection("memberships").doc(membershipId(organizationId, callerUid)).get();
  if (!isOwnerLevel(membership.exists ? membership.data() : null)) {
    throw new HttpsError("permission-denied", "Only an owner or area manager can run this.");
  }

  try {
    const plan = await planServiceSessionFix(firestore, { organizationId });
    /* 이관 뒤에 서비스로 나간 수업. serviceUsed 가 0 이었던 탓에 센터가 같은
       회차를 두 번 지원했을 수 있다 -- 되돌리지 않고 목록만 올린다. */
    const since = new Date("2026-10-01T00:00:00+09:00");
    const served = await findServiceDeductions(firestore, {
      organizationId, passIds: plan.rows.map((row) => row.passId), since,
    });

    if (!confirmed) {
      logger.info("service_session_fix_preview", {
        feature: "service_session_fix", stage: "preview", organizationId,
        passes: plan.rows.length, servedSince: served.length,
      });
      return { stage: "preview", rows: plan.rows, served };
    }

    const result = await runServiceSessionFix(firestore, { organizationId, actorId: callerUid });
    logger.warn("service_session_fix_done", {
      feature: "service_session_fix", stage: "done", organizationId,
      fixed: result.fixed, servedSince: served.length,
    });
    return { stage: "done", fixed: result.fixed, rows: result.rows, served };
  } catch (error) {
    logger.error("service_session_fix_failed", {
      feature: "service_session_fix", stage: confirmed ? "done" : "preview", organizationId,
      errorCode: error?.code || "unknown", message: error?.message || "",
    });
    throw new HttpsError("internal", "service_session_fix_failed");
  }
});

/* ── 강사 이름 확정 ──────────────────────────────────────────────────────
   한 번 쓰는 통로다. 근거는 shared/instructor-names.mjs 머리말에 있다.

   요약: 2026-10-10 까지 강사 앱이 열릴 때마다 로그인 계정 이름을 덮어썼고,
   그 문을 닫는 표시(displayNameBy)가 **이미 있는 소속에는 없다.** 대표가
   강사 수만큼 강사 관리에 들어가 저장해야 붙는데, 하나를 빠뜨리면 그 사람만
   계속 되돌아가고 왜 그 사람만인지는 아무도 모른다. */
exports.confirmInstructorNames = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 120,
  memory: "512MiB",
  invoker: "public",
}, async (request) => {
  const callerUid = String(request?.auth?.uid || "").trim();
  const organizationId = String(request?.data?.organizationId || "").trim();
  /* 미리보기가 기본이다. 찍으려면 confirm 을 명시해야 한다 -- 되돌리는 문이
     없는 쪽이 기본값이면 안 된다. */
  const confirmed = request?.data?.confirm === true;
  if (!callerUid) throw new HttpsError("unauthenticated", "Please sign in again.");
  if (!organizationId) throw new HttpsError("invalid-argument", "organizationId is required.");

  const membership = await firestore
    .collection("memberships").doc(membershipId(organizationId, callerUid)).get();
  /* 대표만이다. 총괄매니저에게도 열지 않는다 -- 센터 전체의 이름을 한 번에
     굳히는 일이고, 되돌리려면 한 사람씩 다시 저장하는 길밖에 없다. */
  if (!isActiveOwner(membership.exists ? membership.data() : null)) {
    throw new HttpsError("permission-denied", "Only the centre owner can confirm instructor names.");
  }

  try {
    const result = confirmed
      ? await confirmInstructorNames(firestore, { organizationId })
      : await planInstructorNames(firestore, { organizationId });
    /* 건수만 남긴다. **이름은 로그에 적지 않는다** -- 화면에는 보여야 대표가
       확정할지 정할 수 있지만, 로그에 남길 이유는 없다. */
    logger.info("instructor_names_confirm", {
      feature: "instructor_names", stage: confirmed ? "apply" : "preview", organizationId,
      targets: result.counts.targets, already: result.counts.already, noName: result.counts.noName,
    });
    return { ...result, confirmed };
  } catch (error) {
    logger.error("instructor_names_failed", {
      feature: "instructor_names", stage: confirmed ? "apply" : "preview", organizationId,
      errorCode: String(error?.code || error?.message || "unknown"),
    });
    throw new HttpsError("internal", "instructor_names_failed");
  }
});

/* ── 이관 데이터 초기화 ──────────────────────────────────────────────────
   출시 전 한 번 쓰는 통로다. 근거는 migration-reset.js 머리말에 있다.

   **규칙을 건드리지 않는다.** Admin SDK 가 규칙을 우회하므로 "아무도 원장을
   못 지운다" 는 규칙은 그대로 남고, 그 예외는 대표가 부르는 이 함수뿐이다. */
exports.resetMigratedData = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 540,
  memory: "512MiB",
  invoker: "public",
}, async (request) => {
  const callerUid = String(request?.auth?.uid || "").trim();
  const organizationId = String(request?.data?.organizationId || "").trim();
  /* 미리보기가 기본이다. 지우려면 confirm 을 명시해야 한다 -- 되돌릴 수 없는
     쪽이 기본값이면 안 된다. */
  const confirmed = request?.data?.confirm === true;
  if (!callerUid) throw new HttpsError("unauthenticated", "Please sign in again.");
  if (!organizationId) throw new HttpsError("invalid-argument", "organizationId is required.");

  const membership = await firestore
    .collection("memberships").doc(membershipId(organizationId, callerUid)).get();
  if (!isActiveOwner(membership.exists ? membership.data() : null)) {
    throw new HttpsError("permission-denied", "Only the centre owner can reset migrated data.");
  }

  try {
    if (!confirmed) {
      const plan = await planMigrationReset(firestore, { organizationId });
      logger.info("migration_reset_preview", {
        feature: "migration_reset", stage: "preview", organizationId, ...plan.counts,
      });
      /* 숫자와 막힌 회원 목록만 돌려준다. 지울 문서 경로 수천 개를 화면에
         보낼 이유가 없다. */
      return { stage: "preview", counts: plan.counts, blockedClients: plan.blockedClients };
    }
    const result = await runMigrationReset(firestore, getStorage().bucket(), {
      organizationId, actorId: callerUid,
    });
    /* 이름은 로그에 적지 않는다 (§7). 건수와 사본 경로만. */
    logger.warn("migration_reset_done", {
      feature: "migration_reset", stage: "done", organizationId,
      passes: result.passes, ledger: result.ledger, clients: result.clients,
      instructorClientTotals: result.instructorClientTotals, memberViews: result.memberViews,
      snapshotPath: result.snapshot.path,
    });
    return { stage: "done", ...result };
  } catch (error) {
    logger.error("migration_reset_failed", {
      feature: "migration_reset", stage: confirmed ? "done" : "preview", organizationId,
      errorCode: error?.code || "unknown", message: error?.message || "",
    });
    throw new HttpsError("internal", "migration_reset_failed");
  }
});

/* ── 밤마다 잔여를 견준다 ────────────────────────────────────────────────
   담당 강사 재계산과 같은 시각이다. **건수만 적고 고치지 않는다** --
   어긋난 것을 자동으로 맞추면 어느 쪽이 참인지 모른 채 한쪽을 덮어쓰게
   되고, 밤에 아무도 보지 않는 사이에 그 선택을 내리는 것이 가장 나쁘다.
   원장은 append-only 라 잘못 덮어쓴 것은 되돌릴 수도 없다.

   근거는 pass-reconcile-nightly.js 머리말에 있다. */
exports.reconcilePassesNightly = onSchedule({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  schedule: "every day 04:00",
  timeZone: "Asia/Seoul",
  memory: "512MiB",
  timeoutSeconds: 540,
}, async () => {
  const organizations = await firestore.collection("organizations").select().get();
  for (const snapshot of organizations.docs) {
    try {
      const tally = await reconcileOrganization(firestore, { organizationId: snapshot.id });
      /* 이름도 회원권 id 도 적지 않는다 (§7). 누가 어긋났는지는 대표가
         화면에서 본다. */
      logger.info("pass_reconcile_nightly", {
        feature: "pass_reconcile", stage: "nightly",
        organizationId: snapshot.id, ...tally,
      });
    } catch (error) {
      /* 한 센터가 실패해도 나머지는 돈다. */
      logger.error("pass_reconcile_nightly_failed", {
        feature: "pass_reconcile", stage: "nightly",
        organizationId: snapshot.id,
        errorCode: error?.code || "unknown", message: error?.message || "",
      });
    }
  }
});

exports.rebuildInstructorIdsNightly = onSchedule({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  schedule: "every day 04:00",
  timeZone: "Asia/Seoul",
  memory: "512MiB",
  timeoutSeconds: 540,
}, async () => {
  const organizations = await firestore.collection("organizations").select().get();
  for (const snapshot of organizations.docs) {
    try {
      const tally = await rebuildInstructorIds(firestore, {
        organizationId: snapshot.id, log: logger,
      });
      logger.info("instructor_scope_nightly", {
        feature: "instructor_scope", stage: "nightly",
        organizationId: snapshot.id, ...tally,
      });
    } catch (error) {
      /* 한 센터가 실패해도 나머지는 돈다. 센터 하나의 문제로 전부 멈추면
         다음 날까지 아무도 갱신되지 않는다. */
      logger.error("instructor_scope_nightly_failed", {
        feature: "instructor_scope", stage: "nightly",
        organizationId: snapshot.id,
        errorCode: error?.code || "unknown", message: error?.message || "",
      });
    }
  }
});

/* ── 회원 수업 알림 (2026-11-07 대표, 지시서 2차 기본 기능) ─────────────────
   1분마다 종료 10분 뒤 평가 · 시작 24시간 전 · 3시간 전 알림을 확인한다 (2026-12-09, 전에는 30분 전). 스위치(runtimeConfig/memberPush)가
   꺼져 있으면 칸만 앞으로 민다. 근거와 한계는 member-push.js 머리말에 있다.
   로그에는 개수만 남긴다 -- 이름 · 번호 · 토큰 없음 (§7). */
exports.sendMemberLessonReminders = onSchedule({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  schedule: "every 1 minutes",
  timeZone: "Asia/Seoul",
  memory: "256MiB",
  timeoutSeconds: 240,
}, async () => {
  try {
    const { getMessaging } = require("firebase-admin/messaging");
    const tally = await runMemberPush(firestore, getMessaging(), {
      log: logger, serverTimestamp: () => FieldValue.serverTimestamp(),
    });
    /* 훑은 구간(window)은 로그에 싣지 않는다 -- 개수만. */
    const counts = { ...tally };
    delete counts.window;
    if (tally.switch !== "off" || tally.planned > 0) {
      logger.info("member_push_run", { feature: "member_push", stage: "run", ...counts });
    }
  } catch (error) {
    logger.error("member_push_run_failed", {
      feature: "member_push", stage: "run", errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 300),
    });
  }
});

/* 강사 앱의 기기 토큰 (회원 취소 알림, 2026-11-07). 센터 직원만. 서버만 쓴다 --
   teacherPush 에 규칙 문을 내지 않는다. 강사 앱은 아직 이 통로를 부르지 않는다
   (네이티브 푸시 설정이 먼저다 -- teacher-cancel-push.js 머리말). */
exports.teacherPushSettings = onCall(MEMBER_LINK_OPTIONS, async (request) => {
  const action = String(request?.data?.action || "").trim();
  try {
    return await handleTeacherPushSettings(firestore, {
      callerUid: request?.auth?.uid,
      organizationId: request?.data?.organizationId,
      action,
      token: request?.data?.token,
      platform: request?.data?.platform,
      enabled: request?.data?.enabled,
    }, { membershipId });
  } catch (error) {
    logger.warn("teacher_push_settings_failed", {
      feature: "teacher_push", stage: action || "unknown", errorDomain: error?.httpsCode ? "teacher_push" : "firestore",
      errorCode: String(error?.code || error?.message || "unknown"),
    });
    if (error?.httpsCode) throw new HttpsError(error.httpsCode, String(error.code), { code: String(error.code) });
    throw new HttpsError("unavailable", "push_settings_unavailable", { code: "push_settings_unavailable" });
  }
});

/* 보니따 앱 설치 현황 (member-app-status.js). 대표 · 총괄만. 회원 id 와 "어디서 · 언제" 만 돌려준다. */
exports.memberAppStatus = onCall(MEMBER_LINK_OPTIONS, async (request) => {
  try {
    const { createMemberAppStatusService } = require("./member-app-status");
    const result = await createMemberAppStatusService({ firestore }).list(request);
    logger.info("member_app_status_listed", { feature: "member_app_status", stage: "list", organizationId: String(request?.data?.organizationId || ""), members: result.members.length });
    return result;
  } catch (error) {
    logger.warn("member_app_status_failed", {
      feature: "member_app_status", stage: "list", errorDomain: "member_app_status",
      errorCode: String(error?.code || error?.message || "unknown"),
    });
    if (error?.httpsCode) throw new HttpsError(error.httpsCode, String(error.code), { code: String(error.code) });
    throw new HttpsError("unavailable", "member_app_status_unavailable", { code: "member_app_status_unavailable" });
  }
});

/* 회원 앱의 알림 설정 · 기기 토큰. 회원 계정만 (memberLinks 가 있는 계정). 토큰과
   설정은 서버만 쓴다 -- 회원 앱에 Firestore 쓰기 문을 새로 내지 않는다. */
exports.memberPushSettings = onCall(MEMBER_LINK_OPTIONS, async (request) => {
  const action = String(request?.data?.action || "").trim();
  try {
    return await handleMemberPushSettings(firestore, {
      callerUid: request?.auth?.uid,
      action,
      token: request?.data?.token,
      platform: request?.data?.platform,
      prefs: request?.data?.prefs,
      seenPlatform: request?.data?.seenPlatform,
      appVersion: request?.data?.appVersion,
    });
  } catch (error) {
    logger.warn("member_push_settings_failed", {
      feature: "member_push", stage: action || "unknown", errorDomain: "member_push",
      errorCode: String(error?.code || error?.message || "unknown"),
    });
    if (error?.httpsCode) throw new HttpsError(error.httpsCode, String(error.code), { code: String(error.code) });
    throw new HttpsError("unavailable", "push_settings_unavailable", { code: "push_settings_unavailable" });
  }
});


// Phase 2: denied by default; no runtime flag or member data is provisioned by deployment.
exports.beforeAfterSharing = onCall({ region: "asia-northeast3", timeoutSeconds: 120, memory: "512MiB" }, async (request) => {
  const bearer = request.rawRequest.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!request.auth?.uid || !bearer) throw new HttpsError("unauthenticated", "share/sign-in-required");
  try { await getAuth().verifyIdToken(bearer, true); }
  catch { throw new HttpsError("unauthenticated", "share/sign-in-required"); }
  request.rawRequest.res?.setHeader("Cache-Control", "private, no-store, max-age=0");
  try {
    const { createSharingService } = require("./before-after-sharing");
    return await createSharingService({ db: firestore, bucket: getStorage().bucket() }).handle(request.auth.uid, request.data);
  } catch (error) {
    const details = require("./share-diagnostics").shareDiagnostic(error, request.data);
    logger.warn("before_after_share_failed", details);
    throw new HttpsError(error.httpsCode || "unavailable", details.reasonCode, { reasonCode: details.reasonCode, stage: details.stage, errorCode: details.errorCode });
  }
});
/* 급여명세서 알림 (2026-12-05 대표 "확정 뒤 강사에게 급여명세서 보내기 · 강사가 모두 맞음 or 정정 요청").
   보내면 강사 알림함 + 푸시, 정정 요청이면 대표 · 총괄 알림함. 못 보내도 명세서는 그대로 (payslip-notify.js). */
exports.notifyPayslip = onDocumentWritten({ document: "organizations/{organizationId}/payslips/{payslipId}", region: "asia-northeast3" }, async (event) => {
  const { createPayslipNotifier } = require("./payslip-notify");
  const notifier = createPayslipNotifier({
    firestore, isOwnerLevel,
    push: (target) => pushToTeacher(firestore, teacherMessaging, target, { log: logger, stamp: () => FieldValue.serverTimestamp() }),
    log: (level, name, fields) => logger[level]?.(name, fields),
  });
  const result = await notifier.handle({
    organizationId: event.params.organizationId, payslipId: event.params.payslipId,
    before: event.data?.before?.exists ? event.data.before.data() : null,
    after: event.data?.after?.exists ? event.data.after.data() : null,
  });
  if (result.kind !== "none") logger.info("payslip_notified", { feature: "payslip", organizationId: event.params.organizationId, correlationId: String(event.params.payslipId).slice(-8), ...result });
});
exports.notifyBeforeAfterShare = onDocumentWritten({ document: "beforeAfterShares/{shareId}", region: "asia-northeast3" }, async (event) => {
  const { notifyShare } = require("./before-after-notifications");
  const { getMessaging } = require("firebase-admin/messaging");
  await notifyShare({ db: firestore, bucket: getStorage().bucket(), messaging: getMessaging() }, event.params.shareId);
});
exports.eraseDeletedMemberShares = onDocumentWritten({ document: "memberLinks/{uid}", region: "asia-northeast3" }, async (event) => {
  if (event.data?.before.exists && !event.data?.after.exists) {
    const { eraseMemberShares } = require("./before-after-notifications");
    await eraseMemberShares(firestore, event.params.uid, getStorage().bucket());
  }
});

/* ── AI 회원 요약 (설계 문서 2단계, 2026-11-16) ─────────────────────────────
   서버 기록(lessonRecords)이 새로 생기면 그 회원 요약을 고쳐 쓴다. 화면은 저장된 요약만 읽는다 --
   화면을 열 때 AI 를 부르지 않는다. 스위치 runtimeConfig/scheduleSync.memberSummary (처음에는 꺼짐),
   회원 동의는 보지 않는다(2026-12-08 대표). 근거는 member-summary.js 머리말. */
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { createMemberSummaryService } = require("./member-summary");
const memberSummaryLog = (level, event, fields) => logger[level](event, fields);
const memberSummaryService = createMemberSummaryService({
  firestore,
  getProvider: () => {
    if (!openAIProvider) {
      openAIProvider = createOpenAIProvider({ apiKey: OPENAI_API_KEY.value(), model: process.env.AI_MODEL || DEFAULT_MODEL });
    }
    return openAIProvider;
  },
  log: memberSummaryLog,
});

exports.refreshMemberSummaryOnRecord = onDocumentCreated({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  document: "organizations/{organizationId}/lessonRecords/{recordId}",
  secrets: [OPENAI_API_KEY],
  timeoutSeconds: 120,
  memory: "256MiB",
  retry: false,
}, async (event) => {
  const data = event.data?.data() || {};
  try {
    await memberSummaryService.refresh({
      organizationId: event.params.organizationId, clientId: String(data.clientId || ""),
      triggerUid: String(data.createdBy || ""), reason: "record",
    });
  } catch (error) {
    memberSummaryLog("error", "member_summary_trigger_failed", {
      feature: "member_summary", stage: "trigger", organizationId: event.params.organizationId, errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
    });
  }
});

exports.sweepMemberSummaries = onSchedule({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  schedule: "every 15 minutes",
  timeZone: "Asia/Seoul",
  secrets: [OPENAI_API_KEY],
  timeoutSeconds: 300,
  memory: "256MiB",
}, async () => {
  const results = await memberSummaryService.sweep();
  if (results.length) memberSummaryLog("info", "member_summary_sweep", { feature: "member_summary", stage: "sweep", count: results.length });
});

/* 다시 만들기 (대표 · 총괄만). clientId 하나, 또는 요약이 있는 회원 전부(최대 200). 앞 요약을 쓰지 않고 원본 기록에서 처음부터. */
exports.rebuildMemberSummary = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  secrets: [OPENAI_API_KEY],
  timeoutSeconds: 540,
  memory: "256MiB",
  invoker: "public",
}, async (request) => {
  const callerUid = request?.auth?.uid;
  const organizationId = String(request?.data?.organizationId || "").trim();
  const clientId = String(request?.data?.clientId || "").trim();
  if (!callerUid) throw new HttpsError("unauthenticated", "Please sign in again.");
  if (!organizationId || organizationId.includes("/")) throw new HttpsError("invalid-argument", "organizationId is required.", { reason: "organization_required" });
  const membership = await firestore.collection("memberships").doc(membershipId(organizationId, callerUid)).get();
  if (!membership.exists || !isOwnerLevel(membership.data())) {
    throw new HttpsError("permission-denied", "Only the owner can rebuild summaries.", { reason: "owner_only" });
  }
  let targets = [clientId];
  if (!clientId) {
    const snapshot = await firestore.collection(`organizations/${organizationId}/memberSummaries`).limit(200).get();
    targets = snapshot.docs.map((document) => document.id);
  }
  const counts = {};
  for (const target of targets) {
    const result = await memberSummaryService.refresh({ organizationId, clientId: target, reason: "rebuild", fromScratch: true });
    const key = result.code ? `${result.outcome}:${result.code}` : result.outcome;
    counts[key] = (counts[key] || 0) + 1;
  }
  memberSummaryLog("info", "member_summary_rebuilt", { feature: "member_summary", stage: "rebuild", organizationId, targets: targets.length, counts });
  return { targets: targets.length, counts };
});

/* ── 재등록 후보 기록 (설계 문서 4단계, 규칙 계산) ──────────────────────────
   renewalCandidates 에 알림 구간에 든 회원권 · 재등록 · 끊김을 남긴다. 스위치 scheduleSync.renewalAlerts 가
   전부 꺼져 있으면 돌지 않는다. 근거는 renewal-triggers.js 머리말. */
const { createRenewalService } = require("./renewal-triggers");
const renewalLog = (level, event, fields) => logger[level](event, fields);
const renewalService = createRenewalService({ firestore, log: renewalLog });
const renewalSwitchOn = async () => {
  const snapshot = await firestore.collection("runtimeConfig").doc("scheduleSync").get();
  const mode = String(snapshot.exists ? snapshot.data()?.renewalAlerts?.mode || "" : "");
  return mode === "all" || mode === "listed";
};

exports.sweepRenewalCandidatesNightly = onSchedule({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  schedule: "every day 04:30",
  timeZone: "Asia/Seoul",
  memory: "512MiB",
  timeoutSeconds: 540,
}, async () => {
  if (!(await renewalSwitchOn())) return;
  const organizations = await firestore.collection("organizations").get();
  for (const organization of organizations.docs) {
    try {
      const counts = await renewalService.sweepOrganization(organization.id);
      renewalLog("info", "renewal_candidates_swept", { feature: "renewal_alerts", stage: "nightly", organizationId: organization.id, counts });
    } catch (error) {
      renewalLog("error", "renewal_candidates_failed", {
        feature: "renewal_alerts", stage: "nightly", organizationId: organization.id, errorDomain: "firestore",
        errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
      });
    }
  }
});

/* ── 플로우 PT 발급 대기 (2026-11-24 대표) ─────────────────────────────────
   지점 업무보드의 완료된 PT 업무를 flowPtQueue 에 둔다. FC 가 플로우 원문을 확인하고 발급한 뒤 처리 표시를 누른다
   -- 앱이 발급하지 않는다 (flow-pt-queue.js). 스위치 scheduleSync.flowPtQueue (off · all), 꺼져 있으면 플로우를 부르지 않는다.
   비밀값: FLOW_API_KEY(이용 기관 관리자 키), FLOW_USER_ID(9개 보드를 다 보는 플로우 계정 아이디). */
const FLOW_API_KEY = defineSecret("FLOW_API_KEY");
const FLOW_USER_ID = defineSecret("FLOW_USER_ID");
const { createFlowPtQueueService } = require("./flow-pt-queue");
const flowPtQueueOn = async () => {
  const snapshot = await firestore.collection("runtimeConfig").doc("scheduleSync").get();
  return String(snapshot.exists ? snapshot.data()?.flowPtQueue?.mode || "" : "") === "all";
};

const flowPtQueueService = () => createFlowPtQueueService({
  firestore,
  apiKey: () => FLOW_API_KEY.value(),
  userId: () => FLOW_USER_ID.value(),
  serverTimestamp: () => FieldValue.serverTimestamp(),
  log: (level, event, fields) => logger[level](event, fields),
});

/* [새로고침] = 지금 가져오기 (2026-11-24 대표: "새로고침으로 해줘"). 예약 실행을 기다리지 않고 그 자리에서 읽고,
   몇 건 읽었는지 · 보드마다 실패 코드를 돌려준다. 대표 · 총괄 · FC. 스위치가 꺼져 있으면 부르지 않는다. */
exports.refreshFlowPtQueue = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 300,
  memory: "256MiB",
  invoker: "public",
  secrets: [FLOW_API_KEY, FLOW_USER_ID],
}, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  const uid = request?.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "unauthenticated", { reason: "unauthenticated" });
  if (!organizationId || organizationId.includes("/")) throw new HttpsError("invalid-argument", "missing_fields", { reason: "missing_fields" });
  const membership = await firestore.collection("memberships").doc(membershipId(organizationId, uid)).get();
  const data = membership.exists ? membership.data() || {} : {};
  if (String(data.status || "") !== "active" || !["owner", "area_manager", "manager"].includes(String(data.role || ""))) {
    logger.warn("flow_pt_queue_refresh_refused", { feature: "flow_pt_queue", stage: "refresh", organizationId, errorDomain: "flow_pt_queue", errorCode: "not_allowed", role: String(data.role || "none") });
    throw new HttpsError("permission-denied", "not_allowed", { reason: "not_allowed" });
  }
  if (!(await flowPtQueueOn())) throw new HttpsError("failed-precondition", "switch_off", { reason: "switch_off" });
  try {
    const counts = await flowPtQueueService().sync();
    logger.info("flow_pt_queue_synced", { feature: "flow_pt_queue", stage: "refresh", organizationId, counts });
    return counts;
  } catch (error) {
    logger.error("flow_pt_queue_refresh_failed", {
      feature: "flow_pt_queue", stage: "refresh", organizationId, errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), detail: String(error?.message || "").slice(0, 300),
    });
    throw new HttpsError("unavailable", "flow_pt_queue_refresh_failed", { reason: "flow_pt_queue_refresh_failed" });
  }
});

exports.syncFlowPtQueue = onSchedule({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  schedule: "every 10 minutes",
  timeZone: "Asia/Seoul",
  memory: "256MiB",
  timeoutSeconds: 300,
  secrets: [FLOW_API_KEY, FLOW_USER_ID],
}, async () => {
  /* 돌았다는 흔적을 늘 남긴다 -- 스위치가 꺼져 조용히 끝난 것과 아예 돌지 않은 것이 로그에서 구별돼야 한다. */
  const on = await flowPtQueueOn();
  logger.info("flow_pt_queue_tick", { feature: "flow_pt_queue", stage: "schedule", switchOn: on });
  if (!on) return;
  const counts = await flowPtQueueService().sync();
  logger.info("flow_pt_queue_synced", { feature: "flow_pt_queue", stage: "schedule", counts });
});

exports.markRenewalOnPassCreated = onDocumentCreated({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  document: "organizations/{organizationId}/passes/{passId}",
  memory: "256MiB",
  timeoutSeconds: 60,
  retry: false,
}, async (event) => {
  try {
    if (!(await renewalSwitchOn())) return;
    await renewalService.onPassCreated(event.params.organizationId, { id: event.params.passId, ...(event.data?.data() || {}) }, new Date(event.time));
  } catch (error) {
    renewalLog("error", "renewal_candidates_failed", {
      feature: "renewal_alerts", stage: "pass_created", organizationId: event.params.organizationId, errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
    });
  }
});

/* FC 회원권 발급 → 대표 · 총괄 알림함 (2026-11-21 대표: "FC 가 수강권 발급 때도 알림이 가게"). 스위치 없음 -- 대표가 켜 달라고 했다.
   FC(role manager)가 만든 회원권만, 이관 제외, 같은 회원권은 한 번. 실패해도 발급은 그대로 (functions/src/issue-notice.js). */
const { createIssueNoticeService } = require("./issue-notice");
const issueNoticeService = createIssueNoticeService({ firestore, isOwnerLevel, log: (level, event, fields) => logger[level]?.(event, fields) });
exports.notifyOwnerOnFcIssue = onDocumentCreated({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  document: "organizations/{organizationId}/passes/{passId}",
  memory: "256MiB",
  timeoutSeconds: 60,
  retry: false,
}, async (event) => {
  const result = await issueNoticeService.onPassCreated(event.params.organizationId, event.params.passId, event.data?.data() || null, new Date(event.time));
  if (result.sent) logger.info("issue_notice_sent", { feature: "issue_notice", stage: "notify_owner", organizationId: event.params.organizationId, correlationId: String(event.params.passId).slice(-8), sent: result.sent });
});

/* 다시 채우기 (대표 · 총괄). 지난 6달 동안 끝난 회원권을 한 번 채워 넣는다. 이미 있는 줄은 두지 않는다. */
exports.backfillRenewalCandidates = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  timeoutSeconds: 540,
  memory: "512MiB",
  invoker: "public",
}, async (request) => {
  const callerUid = request?.auth?.uid;
  const organizationId = String(request?.data?.organizationId || "").trim();
  if (!callerUid) throw new HttpsError("unauthenticated", "Please sign in again.");
  if (!organizationId || organizationId.includes("/")) throw new HttpsError("invalid-argument", "organizationId is required.", { reason: "organization_required" });
  const membership = await firestore.collection("memberships").doc(membershipId(organizationId, callerUid)).get();
  if (!membership.exists || !isOwnerLevel(membership.data())) {
    throw new HttpsError("permission-denied", "Only the owner can backfill.", { reason: "owner_only" });
  }
  try {
    const result = await renewalService.backfill(organizationId, { months: 6 });
    renewalLog("info", "renewal_candidates_backfilled", { feature: "renewal_alerts", stage: "backfill", organizationId, ...result });
    return result;
  } catch (error) {
    renewalLog("error", "renewal_candidates_failed", {
      feature: "renewal_alerts", stage: "backfill", organizationId, errorDomain: "firestore",
      errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200),
    });
    throw new HttpsError("unavailable", "renewal_backfill_failed", { reason: String(error?.code || "renewal_backfill_failed") });
  }
});

/* ── 재등록 상담 소재 초안 (설계 문서 5단계) ────────────────────────────────
   강사가 누를 때만 부른다. 스위치 scheduleSync.consultPoints (처음엔 꺼짐), 회원 AI 동의 필요. 결과는 저장하지
   않는다. 근거는 consult-points.js 머리말. */
/* ── 강사 개인매출 인센 확정 (2026-11-21 대표: "강사 입력 + FC · 대표 입력이 같아야 확정") ──
   확정은 이 함수만 한다 (규칙은 앱에 confirmed 를 열지 않는다). 두 쪽 줄을 직접 읽어 다시 짝짓고, 다르면 거절하며 어긋난 줄을 남긴다. */
const { createSalesConfirmService } = require("./sales-confirm");
const salesConfirmService = createSalesConfirmService({ firestore, membershipId, isOwnerLevel, log: (level, event, fields) => logger[level]?.(event, fields) });
exports.confirmSalesMonth = onCall(CLIENT_PHONE_OPTIONS, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  const instructorId = String(request?.data?.instructorId || "").trim();
  const month = String(request?.data?.month || "").trim();
  const fields = { feature: "sales_incentive", organizationId, month, correlationId: instructorId.slice(-8) };
  try {
    const result = await salesConfirmService.confirm({ callerUid: request?.auth?.uid, organizationId, instructorId, month });
    logger.info("sales_month_confirmed", { ...fields, stage: "confirm", agreed: result.counts?.agreed || 0, total: result.snapshot.total, ownersNotified: result.notified?.sent || 0, noticeErrorCode: result.notified?.errorCode || "" });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      logger.warn("sales_month_refused", { ...fields, stage: "confirm", errorDomain: "sales_confirm", errorCode: error.reason, details: error.details || {} });
      throw new HttpsError(error.httpsCode, error.reason, { reason: error.reason, ...(error.details || {}) });
    }
    logger.error("sales_month_failed", { ...fields, stage: "confirm", errorDomain: "firestore", errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200) });
    throw new HttpsError("internal", "sales_confirm_failed", { reason: "sales_confirm_failed" });
  }
});

/* ── 서버 급여 확정 (2026-11-22 외부 검토 2차) ── 원자료로 다시 계산 · 대표가 본 실수령 합계와 대조 · 회차 이력. 대표 · 총괄만. */
const { createPayCloseService } = require("./pay-close");
const { createPayCheckService, nightlyMonths } = require("./pay-check");
const payCheckService = createPayCheckService({ firestore, membershipId, isOwnerLevel });
const payCloseService = createPayCloseService({ firestore, membershipId, isOwnerLevel, payCheck: payCheckService });

/* ── 정산 점검 (2026-11-22) ── 밤 점검 · [다시 점검]. 결과는 organizations/{센터}/payChecks/{달} (대표급만 읽음). */
exports.payCheckNightly = onSchedule({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  schedule: "every day 03:00",
  timeZone: "Asia/Seoul",
  memory: "1GiB",
  timeoutSeconds: 540,
}, async () => {
  const organizations = await firestore.collection("organizations").select().get();
  const months = nightlyMonths(new Date());
  for (const snapshot of organizations.docs) {
    for (const month of months) {
      try {
        const result = await payCheckService.check(snapshot.id, month, "nightly");
        logger.info("pay_check_nightly", { feature: "pay_check", stage: "nightly", organizationId: snapshot.id, month, complete: result.complete, block: result.counts.block, warn: result.counts.warn, failures: result.failures.length });
      } catch (error) {
        /* 한 센터가 실패해도 나머지는 돈다. 문서를 못 썼으면 카드는 지난 점검 시각을 그대로 보인다. */
        logger.error("pay_check_nightly_failed", { feature: "pay_check", stage: "nightly", organizationId: snapshot.id, month, errorDomain: "firestore", errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200) });
      }
    }
  }
});
/* ── 금요일 "이번 주 확정 안 된 수업" 알림 (2026-12-05 대표) ── 강사에게 자기 것, 대표 · 총괄에게 강사별 요약. 근거는 weekly-unsettled.js. */
const { runWeeklyUnsettled } = require("./weekly-unsettled");
exports.weeklyUnsettledReminder = onSchedule({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  schedule: "every friday 18:00",
  timeZone: "Asia/Seoul",
  timeoutSeconds: 540,
}, async () => {
  const organizations = await firestore.collection("organizations").select().get();
  const now = new Date();
  for (const snapshot of organizations.docs) {
    try {
      const result = await runWeeklyUnsettled(firestore, {
        organizationId: snapshot.id, now, stamp: () => FieldValue.serverTimestamp(),
        push: (target) => pushToTeacher(firestore, teacherMessaging, target, { log: logger, stamp: () => FieldValue.serverTimestamp() }),
      });
      logger.info("weekly_unsettled_sent", { feature: "weekly_unsettled", stage: "send", organizationId: snapshot.id, instructors: result.instructors, owners: result.owners, duplicate: result.duplicate, push: result.pushed.join(",") });
    } catch (error) {
      /* 한 센터가 실패해도 나머지는 돈다. */
      logger.error("weekly_unsettled_failed", { feature: "weekly_unsettled", stage: "send", organizationId: snapshot.id, errorDomain: "firestore", errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200) });
    }
  }
});
exports.runPayCheck = onCall(CLIENT_PHONE_OPTIONS, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  const month = String(request?.data?.month || "").trim();
  const fields = { feature: "pay_check", organizationId, month };
  try {
    const result = await payCheckService.runNow({ callerUid: request?.auth?.uid, organizationId, month });
    logger.info("pay_check_manual", { ...fields, stage: "manual", complete: result.complete, block: result.counts.block, warn: result.counts.warn });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      logger.warn("pay_check_refused", { ...fields, stage: "manual", errorDomain: "pay_check", errorCode: error.reason });
      throw new HttpsError(error.httpsCode, error.reason, { reason: error.reason, ...(error.details || {}) });
    }
    logger.error("pay_check_failed", { ...fields, stage: "manual", errorDomain: "firestore", errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200) });
    throw new HttpsError("internal", "pay_check_failed", { reason: "pay_check_failed" });
  }
});
exports.closePayMonth = onCall(CLIENT_PHONE_OPTIONS, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  const month = String(request?.data?.month || "").trim();
  const fields = { feature: "pay_close", organizationId, month };
  try {
    const result = await payCloseService.close({ callerUid: request?.auth?.uid, organizationId, month, expectedNet: request?.data?.expectedNet });
    logger.info("pay_month_closed", { ...fields, stage: "close", revision: result.revision, instructors: result.instructors, net: result.totals.net });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      logger.warn("pay_month_refused", { ...fields, stage: "close", errorDomain: "pay_close", errorCode: error.reason, details: error.details || {} });
      throw new HttpsError(error.httpsCode, error.reason, { reason: error.reason, ...(error.details || {}) });
    }
    logger.error("pay_month_failed", { ...fields, stage: "close", errorDomain: "firestore", errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200) });
    throw new HttpsError("internal", "pay_close_failed", { reason: "pay_close_failed" });
  }
});

/* ── 시간표 끌어 옮기기 서버 검증 (2026-12-09 대표 지시서 v1.1) ── 권한 · 수정 번호 · 확정/출석 · 같은 회원 겹침 · 회원권(만료 · 홀딩)을
   한 트랜잭션에서 다시 보고 옮긴다. (회원, 날짜) 잠금으로 두 기기 동시 옮기기를 막는다. 일정 변경 알림은 저장 뒤 따로 (lesson-move.js 머리말). */
const { createLessonMoveService } = require("./lesson-move");
const lessonMoveService = createLessonMoveService({
  firestore, membershipId, isOwnerLevel,
  serverTimestamp: () => FieldValue.serverTimestamp(),
  deliver: async (noticeIds) => {
    const { getMessaging } = require("firebase-admin/messaging");
    const { deliverLessonMoveNotice } = require("./member-push");
    const results = [];
    for (const id of noticeIds) results.push(await deliverLessonMoveNotice(firestore, getMessaging(), id, { log: logger, serverTimestamp: () => FieldValue.serverTimestamp() }));
    return results;
  },
  log: (level, event, fields) => logger[level]?.(event, fields),
});
exports.moveScheduledLesson = onCall(CLIENT_PHONE_OPTIONS, async (request) => {
  const data = request?.data || {};
  const organizationId = String(data.organizationId || "").trim();
  const lessonId = String(data.lessonId || "").trim();
  const fields = { feature: "lesson_move", organizationId, correlationId: lessonId.slice(-8) };
  try {
    const result = await lessonMoveService.move({
      callerUid: request?.auth?.uid, organizationId, lessonId,
      date: data.date, start: data.start, baseRevision: data.baseRevision, deviceId: data.deviceId,
    });
    logger.info("lesson_moved", { ...fields, stage: "move", revision: result.revision, unchanged: result.unchanged, notices: result.notices });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      logger.warn("lesson_move_refused", { ...fields, stage: "move", errorDomain: "lesson_move", errorCode: error.reason, details: error.details || {} });
      throw new HttpsError(error.httpsCode, error.reason, { reason: error.reason, ...(error.details || {}) });
    }
    logger.error("lesson_move_failed", { ...fields, stage: "move", errorDomain: "firestore", errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200) });
    throw new HttpsError("unavailable", "lesson_move_failed", { reason: "lesson_move_failed" });
  }
});

/* ── 강사 FC 복지 수업료 확정 (2026-11-21 대표 결정) ── 지정 강사 · FC 별 한 달 8회 · 받은 FC 본인 확정 금지를 서버가 다시 보고 확정. FC 가 확정하면 대표 알림. */
const { createFcLessonConfirmService } = require("./fc-lesson-confirm");
const fcLessonConfirmService = createFcLessonConfirmService({ firestore, membershipId, isOwnerLevel, log: (level, event, fields) => logger[level]?.(event, fields) });
exports.confirmFcLessonMonth = onCall(CLIENT_PHONE_OPTIONS, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  const instructorId = String(request?.data?.instructorId || "").trim();
  const month = String(request?.data?.month || "").trim();
  const fields = { feature: "fc_lessons", organizationId, month, correlationId: instructorId.slice(-8) };
  try {
    const result = await fcLessonConfirmService.confirm({ callerUid: request?.auth?.uid, organizationId, instructorId, month });
    logger.info("fc_lessons_confirmed", { ...fields, stage: "confirm", count: result.snapshot.count, amount: result.snapshot.amount, ownersNotified: result.notified?.sent || 0 });
    return result;
  } catch (error) {
    if (error?.httpsCode) {
      logger.warn("fc_lessons_refused", { ...fields, stage: "confirm", errorDomain: "fc_lessons", errorCode: error.reason, details: error.details || {} });
      throw new HttpsError(error.httpsCode, error.reason, { reason: error.reason, ...(error.details || {}) });
    }
    logger.error("fc_lessons_failed", { ...fields, stage: "confirm", errorDomain: "firestore", errorCode: String(error?.code || "unknown"), message: String(error?.message || "").slice(0, 200) });
    throw new HttpsError("internal", "fc_confirm_failed", { reason: "fc_confirm_failed" });
  }
});

const { createConsultPointsService } = require("./consult-points");
const consultPointsService = createConsultPointsService({
  firestore, membershipId, isOwnerLevel,
  getProvider: () => {
    if (!openAIProvider) openAIProvider = createOpenAIProvider({ apiKey: OPENAI_API_KEY.value(), model: process.env.AI_MODEL || DEFAULT_MODEL });
    return openAIProvider;
  },
});
exports.consultTalkingPoints = onCall({
  region: process.env.FUNCTIONS_REGION || "asia-northeast3",
  secrets: [OPENAI_API_KEY],
  timeoutSeconds: 60,
  memory: "256MiB",
  invoker: "public",
}, async (request) => {
  const organizationId = String(request?.data?.organizationId || "").trim();
  const clientId = String(request?.data?.clientId || "").trim();
  const fields = { feature: "consult_points", organizationId, correlationId: clientId.slice(-8) };
  try {
    const result = await consultPointsService.generate({
      callerUid: request?.auth?.uid, organizationId, clientId,
      goal: String(request?.data?.goal || ""), hasBeforeAfter: request?.data?.hasBeforeAfter === true,
    });
    logger.info("consult_points_done", { ...fields, stage: "done", points: result.talkingPoints.length, dropped: result.dropped, usage: result.usage || null });
    return { talkingPoints: result.talkingPoints, dropped: result.dropped, promptVersion: result.promptVersion, reason: result.reason || "" };
  } catch (error) {
    if (error?.httpsCode) {
      logger.warn("consult_points_refused", { ...fields, stage: "authorize", errorDomain: "consult_points", errorCode: error.reason });
      throw new HttpsError(error.httpsCode, error.reason, { reason: error.reason });
    }
    const code = String(error?.code || "unknown");
    const transient = ["timeout", "provider_unavailable", "provider_incomplete"].includes(code);
    logger.error("consult_points_failed", {
      ...fields, stage: "provider", errorDomain: "openai", errorCode: code, transient,
      providerRequestId: String(error?.diagnostic?.providerRequestId || "").slice(0, 160),
    });
    throw new HttpsError(transient ? "unavailable" : "internal", code, { reason: code });
  }
});
