import { logSharingFailure } from "../features/photos/sharing-errors.js";
import { assertPhotoPaths, ensureOriginalBackup } from "../features/backup/original-backup.js";
import { photoStage } from '../features/backup/photo-errors.js';
import { deletePhotoManifest } from '../features/backup/photo-delete.js';
/* ===================================================================
   필라티쳐 — Firebase 연결
   config 는 pilateacher 프로젝트 값입니다.
   (Analytics 는 뺐습니다 - 개인정보 신고가 '수집 안 함'으로 유지됩니다)

   회원 사진 클라우드 백업은 별도 동의를 받은 경우에만 사용자 전용 경로로 업로드합니다.
   =================================================================== */

import { initializeApp } from "firebase/app";
import { Capacitor } from "@capacitor/core";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import {
  initializeAuth, browserLocalPersistence, browserSessionPersistence, browserPopupRedirectResolver,
  onAuthStateChanged, signOut,
  GoogleAuthProvider, OAuthProvider, signInWithPopup,
  EmailAuthProvider, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  reauthenticateWithCredential, reauthenticateWithPopup, revokeAccessToken,
  sendPasswordResetEmail, updateProfile,
} from "firebase/auth";
import { getFirestore, deleteDoc, doc, getDoc, getDocFromServer, updateDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { getStorage, ref as storageRef, uploadBytes, uploadBytesResumable, getMetadata, getBlob } from "firebase/storage";
import { withAuthTimeout } from "../features/auth/apple-sign-in.js";
import { signInWithCredentialSafe } from "../features/auth/credential-sign-in.js";
import { AUTH_FEATURES, AUTH_STAGES } from "../features/auth/auth-diagnostics.js";
import { setAuthInstance } from "../features/auth/auth-instance.js";
import { attachAuthFetchBridge, recordAuthInitEvent } from "../features/auth/auth-init-log.js";
import { measureAuthInitialization, recoverAuthStorage } from "../features/auth/auth-init-guard.js";
import { googleNativeSignInOptions } from "../features/auth/google-sign-in.js";
import {
  listBackups, preservePreviousBackup, pushBackup, uploadMigrationSnapshot,
} from "../data/repositories/backup-repository.js";
import { deleteHandoff, getHandoff, putHandoff } from "../data/repositories/handoff-repository.js";

const firebaseConfig = {
  apiKey: "AIzaSyABFqCur9nKHUuD_-EvvRNtxVbEhif9gjs",
  authDomain: "pilateacher.firebaseapp.com",
  projectId: "pilateacher",
  storageBucket: "pilateacher.firebasestorage.app",
  messagingSenderId: "452402660812",
  appId: "1:452402660812:web:2a17593756c4141d144969",
};

export const fbReady = !!(firebaseConfig.apiKey && firebaseConfig.projectId);
export const fbCurrentUserId = () => String(auth?.currentUser?.uid || "");

let app = null, auth = null, fs = null, functions = null, storage = null;
let authReadyPromise = Promise.resolve(false);
/* How many sign-in requests are in flight. The one-shot storage recovery
   reloads the web view, which must never happen while the teacher is looking
   at the Apple authorization sheet. */
let authRequestsInFlight = 0;
/** localStorage 에 남은 Firebase 로그인(firebase:authUser:…)을 지운다. 지운 개수. */
export function clearStoredWebLogins(storage) {
  try {
    if (!storage) return 0;
    const keys = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (typeof key === "string" && key.startsWith("firebase:authUser:")) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
    return keys.length;
  } catch (_error) { return 0; }
}
const authInitLog = (stage, details = {}) => recordAuthInitEvent(stage, {
  feature: AUTH_FEATURES.INITIALIZATION, provider: "firebase", ...details,
});
if (fbReady) {
  authInitLog(AUTH_STAGES.AUTH_INIT_STARTED);
  app = initializeApp(firebaseConfig);
  /* getAuth() is deliberately not used.
     It puts indexedDBLocalPersistence first and attaches
     browserPopupRedirectResolver, and on iOS the resolver is initialized
     proactively *inside* Auth's initialization promise - it loads the
     cross-origin auth iframe with a 30-60s timeout. Every sign-in call, Apple
     and e-mail alike, queues behind that promise, so a web view that stalls on
     either the IndexedDB cycle or that iframe produces exactly what this device
     reports: 45 seconds of silence, no HTTP request and no Firebase code.
     Native sign-in comes from the Capacitor plugin, so neither is needed here,
     and localStorage is the store this device measured as working. */
  /* 웹(PC)은 창을 닫으면 로그아웃 (2026-12-09 대표: "계속 로그인되어 있어서 다른 직원들이 보는 경우가 많음").
     sessionStorage 는 그 탭이 살아 있는 동안만 -- 새로고침은 그대로, 탭 · 창을 닫으면 끝난다.
     폰 앱은 개인 기기라 그대로 둔다. 예전에 localStorage 에 남은 로그인은 지운다 -- 남겨 두면 토큰이 기기에 계속 있다. */
  const webSession = !Capacitor.isNativePlatform();
  if (webSession) clearStoredWebLogins(globalThis.localStorage);
  auth = initializeAuth(app, { persistence: webSession ? browserSessionPersistence : browserLocalPersistence });
  authInitLog(AUTH_STAGES.AUTH_INSTANCE_CREATED);
  authInitLog(AUTH_STAGES.PERSISTENCE_CONFIGURED, { message: webSession ? "browserSessionPersistence" : "browserLocalPersistence" });
  setAuthInstance(auth);
  attachAuthFetchBridge();
  authReadyPromise = measureAuthInitialization(auth, {
    log: authInitLog,
    onTimeout: () => recoverAuthStorage({
      isBusy: () => authRequestsInFlight > 0,
      log: authInitLog,
    }),
  });
  fs = getFirestore(app);
  functions = getFunctions(app, "asia-northeast3");
  storage = getStorage(app);
}

const trackAuthRequest = async (run) => {
  authRequestsInFlight += 1;
  try { return await run(); }
  finally { authRequestsInFlight -= 1; }
};

const AUTH_REQUEST_TIMEOUT_MS = 20000;
const FIRESTORE_READ_TIMEOUT_MS = 8000;
const FIRESTORE_WRITE_TIMEOUT_MS = 12000;
export const AI_CONSENT_POLICY_VERSION = "2026-08-23";
export const AI_CONSENT_SCOPES = Object.freeze([
  "analyzeBody",
  "summarizeVoice",
  "recommendSequence",
  "generateReport",
]);

const shape = (u) => ({
  id: u.uid,
  email: u.email || "",
  name: u.displayName || "",
  photo: u.photoURL || "",
});

/* 앱(안드로이드·iOS)인지 판별 — 웹이면 false
   ⚠️ @capacitor/core 를 import 하지 않고 전역에서 읽는다.
      앱에서는 Capacitor 가 window.Capacitor 를 심어 주고,
      웹(볼트 미리보기·브라우저)에서는 없으므로 false 가 된다.
      이렇게 해야 웹 쪽 번들러가 Capacitor 패키지를 찾지 않아 에러가 안 난다. */
const isNative = () => {
  try { return Capacitor.isNativePlatform(); }
  catch (e) { return false; }
};
/* 네이티브 로그인 플러그인 — cap sync 로 앱에 심어지면 여기서 잡힌다 */
const nativeAuth = () => {
  return FirebaseAuthentication;
};
const nativePlatform = () => {
  try { return Capacitor.getPlatform(); }
  catch (e) { return "web"; }
};

const providerObject = (provider) => {
  if (provider === "google") return new GoogleAuthProvider();
  if (provider === "apple") {
    const apple = new OAuthProvider("apple.com");
    apple.addScope("email");
    apple.addScope("name");
    return apple;
  }
  throw Object.assign(new Error("Unsupported authentication provider."), { code: "auth/unsupported-provider" });
};

const requireNativeCredential = (provider, result) => {
  const idToken = result?.credential?.idToken;
  const nonce = result?.credential?.nonce;
  if (!idToken) {
    throw Object.assign(new Error("The native identity provider did not return an ID token."), {
      code: "auth/missing-id-token",
      authStage: "native_credential",
      provider,
    });
  }
  if (provider === "apple" && !nonce) {
    throw Object.assign(new Error("Apple Sign In did not return the nonce required by Firebase."), {
      code: "auth/missing-nonce",
      authStage: "native_credential",
      provider,
    });
  }
  return {
    credential: provider === "apple"
      ? new OAuthProvider("apple.com").credential({ idToken, rawNonce: nonce })
      : GoogleAuthProvider.credential(idToken),
    authorizationCode: provider === "apple" ? result?.credential?.authorizationCode || "" : "",
    firstName: result?.firstTimeDisplayName || result?.user?.displayName || "",
    firstEmail: result?.user?.email || "",
  };
};

/* ---------------- 로그인 ----------------
   앱에서는 팝업이 뜨지 않으므로 네이티브 로그인 화면을 쓴다.
   웹(브라우저)에서는 기존 팝업 방식 그대로. */
/**
 * `onStage` receives one record per step of the native sign-in so a failure can
 * be located at the stage that produced it. It never receives a token, a nonce,
 * a credential or an authorization code - only whether each was present.
 */
export async function fbSignInSocial(provider, options = {}) {
  return trackAuthRequest(() => runSignInSocial(provider, options));
}

async function runSignInSocial(provider, { onStage = () => {} } = {}) {
  if (provider !== "google" && provider !== "apple") providerObject(provider);
  const native = isNative();
  const NA = nativeAuth();
  const stage = (name, details = {}) => { try { onStage(name, { provider, ...details }); } catch (_error) {} };
  if (native) {
    if (!NA) {
      stage(AUTH_STAGES.NATIVE_PLUGIN_MISSING, { outcome: "failed", errorDomain: "capacitor_plugin", errorCode: "auth/native-plugin-unavailable" });
      throw Object.assign(new Error("Firebase Authentication native plugin is unavailable."), {
        code: "auth/native-plugin-unavailable",
        authStage: "native_configuration",
        provider,
      });
    }
    let startedAt = Date.now();
    stage(AUTH_STAGES.NATIVE_AUTHORIZATION_STARTED);
    let res;
    try {
      res = await withAuthTimeout(
        () => provider === "apple"
          ? NA.signInWithApple({ skipNativeAuth: true })
          : NA.signInWithGoogle(googleNativeSignInOptions(nativePlatform())),
        { timeoutMs: 30000, provider, stage: "native_credential" },
      );
    } catch (error) {
      stage(AUTH_STAGES.NATIVE_AUTHORIZATION_FAILED, { outcome: "failed", error, elapsedMs: Date.now() - startedAt });
      throw error;
    }
    stage(AUTH_STAGES.NATIVE_AUTHORIZATION_SUCCEEDED, { elapsedMs: Date.now() - startedAt });
    stage(AUTH_STAGES.CREDENTIAL_INSPECTED, {
      hasIdToken: Boolean(res?.credential?.idToken),
      hasNonce: Boolean(res?.credential?.nonce),
      hasAuthorizationCode: Boolean(res?.credential?.authorizationCode),
    });
    let nativeCredential;
    try {
      nativeCredential = requireNativeCredential(provider, res);
    } catch (error) {
      stage(AUTH_STAGES.CREDENTIAL_REJECTED, { outcome: "failed", error });
      throw error;
    }
    stage(AUTH_STAGES.FIREBASE_CREDENTIAL_CREATED);
    startedAt = Date.now();
    stage(AUTH_STAGES.FIREBASE_SIGN_IN_STARTED);
    let signedInUser;
    try {
      signedInUser = await signInWithCredentialSafe(
        auth, nativeCredential.credential,
        (name, outcome, details) => stage(name, { outcome, ...details }),
      );
    } catch (error) {
      stage(AUTH_STAGES.FIREBASE_AUTH_FAILED, { outcome: "failed", error, elapsedMs: Date.now() - startedAt });
      throw error;
    }
    stage(AUTH_STAGES.FIREBASE_AUTH_SUCCEEDED, { outcome: "succeeded", elapsedMs: Date.now() - startedAt });
    const user = shape(signedInUser);
    return {
      ...user,
      name: user.name || nativeCredential.firstName,
      email: user.email || nativeCredential.firstEmail,
      provider,
    };
  }
  /* The resolver is passed here instead of being attached to the instance, so
     the browser popup keeps working without putting the auth iframe in the
     startup path of every device. */
  const res = await withAuthTimeout(
    () => signInWithPopup(auth, providerObject(provider), browserPopupRedirectResolver),
    { timeoutMs: AUTH_REQUEST_TIMEOUT_MS, provider, stage: "web_popup" },
  );
  return { ...shape(res.user), provider };
}

export async function fbReauthenticate(provider, password = "") {
  return trackAuthRequest(() => runReauthenticate(provider, password));
}

async function runReauthenticate(provider, password = "") {
  const user = auth?.currentUser;
  if (!user) throw Object.assign(new Error("No signed-in user."), { code: "auth/unauthenticated" });
  if (provider === "email") {
    if (!user.email || !password) throw Object.assign(new Error("Password is required."), { code: "auth/password-required" });
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
    await user.getIdToken(true);
    return { provider, authorizationCode: "" };
  }
  const native = isNative();
  const NA = nativeAuth();
  if (native) {
    if (!NA) throw Object.assign(new Error("Firebase Authentication native plugin is unavailable."), { code: "auth/native-plugin-unavailable" });
    const res = await withAuthTimeout(
      () => provider === "apple"
        ? NA.signInWithApple({ skipNativeAuth: true })
        : NA.signInWithGoogle(googleNativeSignInOptions(nativePlatform())),
      { timeoutMs: 30000, provider, stage: "native_reauthentication" },
    );
    const nativeCredential = requireNativeCredential(provider, res);
    await withAuthTimeout(
      () => reauthenticateWithCredential(user, nativeCredential.credential),
      { timeoutMs: 20000, provider, stage: "firebase_reauthentication" },
    );
    await user.getIdToken(true);
    if (provider === "apple" && !nativeCredential.authorizationCode) {
      throw Object.assign(new Error("Apple Sign In did not return an authorization code for revocation."), {
        code: "auth/missing-authorization-code",
        authStage: "provider_revocation",
        provider,
      });
    }
    return { provider, authorizationCode: nativeCredential.authorizationCode };
  }
  await reauthenticateWithPopup(user, providerObject(provider), browserPopupRedirectResolver);
  await user.getIdToken(true);
  return { provider, authorizationCode: "" };
}

/**
 * ID 토큰을 새로 받는다. **다시 로그인하지 않는다** -- 이미 로그인한 사용자의
 * 토큰만 갈아 끼운다.
 *
 * 왜 필요한가: 소속이 방금 만들어졌거나 역할이 바뀌면, 손에 든 토큰은 그
 * 전의 것이라 규칙이 permission-denied 로 돌려보낸다. 사용자에게는 "회원권이
 * 없음" 으로 보이고, 앱을 껐다 켜면 멀쩡해진다 -- 그 사이에 토큰이 바뀌기
 * 때문이다.
 *
 * 돌려주는 것은 "새로 받았는가" 다. 로그인 상태가 아니면 false 이고, 그때는
 * 부르는 쪽이 다시 시도할 이유가 없다.
 */
export async function fbRefreshIdToken() {
  const user = auth?.currentUser;
  if (!user) return false;
  try {
    await user.getIdToken(true);
    return true;
  } catch (_error) {
    /* 못 받아도 던지지 않는다. 이것은 재시도를 돕는 보조 동작이고, 여기서
       던지면 원래의 조회 실패 코드가 이 오류로 덮인다 -- 원인 확정이
       불가능해진다 (CLAUDE.md 2항). */
    return false;
  }
}

export async function fbRevokeAppleAccess(authorizationCode) {
  if (!authorizationCode) return;
  if (!auth) throw Object.assign(new Error("Firebase Authentication is unavailable."), { code: "auth/unauthenticated" });
  await withAuthTimeout(
    () => revokeAccessToken(auth, authorizationCode),
    { timeoutMs: 20000, provider: "apple", stage: "provider_revocation" },
  );
}

export async function fbDeleteCurrentUserAccount() {
  if (!functions || !auth?.currentUser) throw Object.assign(new Error("Authentication is required."), { code: "auth/unauthenticated" });
  const call = httpsCallable(functions, "deleteCurrentUserAccount");
  const response = await call({ confirmation: "delete_current_user" });
  return response?.data || null;
}

/**
 * Wraps one email request so the diagnostics can say whether the SDK answered,
 * refused, or never came back - and how long it took. No address or password is
 * passed to `onStage`.
 */
async function runEmailAuthRequest(operation, { authStage, onStage }) {
  const stage = (name, details = {}) => { try { onStage(name, { feature: AUTH_FEATURES.EMAIL_SIGN_IN, provider: "email", ...details }); } catch (_error) {} };
  const startedAt = Date.now();
  stage(AUTH_STAGES.EMAIL_REQUEST_START, { message: authStage });
  authRequestsInFlight += 1;
  try {
    const result = await withAuthTimeout(operation, { timeoutMs: AUTH_REQUEST_TIMEOUT_MS, provider: "email", stage: authStage });
    stage(AUTH_STAGES.EMAIL_AUTH_SUCCEEDED, { outcome: "succeeded", elapsedMs: Date.now() - startedAt });
    return result;
  } catch (error) {
    stage(AUTH_STAGES.EMAIL_AUTH_FAILED, { outcome: "failed", error, elapsedMs: Date.now() - startedAt, message: authStage });
    throw error;
  } finally {
    authRequestsInFlight -= 1;
  }
}

export async function fbSignUpEmail(email, pw, name, { onStage = () => {} } = {}) {
  const res = await runEmailAuthRequest(
    () => createUserWithEmailAndPassword(auth, email, pw),
    { authStage: "email_sign_up", onStage },
  );
  if (name) { try { await updateProfile(res.user, { displayName: name }); } catch (e) {} }
  return { ...shape(res.user), name: name || "", provider: "email" };
}

export async function fbSignInEmail(email, pw, { onStage = () => {} } = {}) {
  const res = await runEmailAuthRequest(
    () => signInWithEmailAndPassword(auth, email, pw),
    { authStage: "email_sign_in", onStage },
  );
  return { ...shape(res.user), provider: "email" };
}

/**
 * 비밀번호 재설정 메일. **가입 여부를 밖으로 흘리지 않는다.**
 *
 * ── 왜 늘 성공으로 끝나는가 ──
 * `auth/user-not-found` 를 그대로 올리면 이 화면이 **가입 여부 확인기**가
 * 된다 -- 아무 이메일이나 넣어 보며 "이 사람이 우리 센터를 쓰는가" 를 셀 수
 * 있다. 그래서 그 코드만 성공과 같은 자리로 접고, 부르는 쪽은 언제나 같은
 * 문구를 띄운다.
 *
 * 나머지 실패는 그대로 올린다. 네트워크가 끊겼거나 요청이 너무 잦은 것은
 * 사용자가 할 일이 다르고, 그것까지 "보냈습니다" 로 덮으면 오지 않는 메일을
 * 영영 기다리게 된다.
 *
 * ── 메일은 한국어로 ──
 * 보내기 직전에 `auth.languageCode = "ko"` 를 지정한다. 콘솔의 템플릿을
 * 바꿀 수 없을 때 이것이 유일한 손잡이이고, 없으면 영어로 나간다.
 *
 * ── 메일을 누른 뒤 ──
 * continueUrl 로 웹 로그인 화면을 준다. 주지 않으면 Firebase 의 기본
 * 완료 화면에서 끝나고 돌아올 길이 없다 -- 사용자는 거기서 앱을 손으로
 * 다시 연다.
 *
 * 네이티브 앱으로 되돌리는 것은 지금 길이 없다 (Dynamic Links 종료). 폰에서
 * 눌러도 브라우저의 로그인 화면으로 간다.
 *
 * @param {string} email
 * @param {{ continueUrl?: string }} [options]
 * @returns {Promise<{ sent: boolean }>} sent 는 **진단용이다.** 화면 문구를
 *   이것으로 가르면 안 된다 -- 가르는 순간 가입 여부가 드러난다.
 */
export async function fbSendPasswordReset(email, options = {}) {
  if (!auth) throw Object.assign(new Error("Auth is not ready."), { code: "auth-unavailable" });
  const address = String(email ?? "").trim();
  if (!address) throw Object.assign(new Error("Email is required."), { code: "invalid-email" });
  const continueUrl = String(options.continueUrl || PASSWORD_RESET_CONTINUE_URL);
  /* ── 메일을 한국어로 ────────────────────────────────────────────────
     **콘솔의 템플릿을 바꿀 수 없을 때 이것이 유일한 손잡이다.** 지정하지
     않으면 Firebase 가 프로젝트 기본 언어(영어)로 보내고, 강사는 영어
     메일을 받는다 -- 스팸으로 읽고 지우는 일이 실제로 생긴다.

     **로그인 화면과 강사 관리가 같은 함수를 지난다.** 그래서 여기 한 곳에
     둔다 -- 부르는 쪽마다 두면 한쪽만 고쳐지는 날이 오고, 그날 두 통로가
     다른 언어로 나간다.

     auth 전체에 남는 설정이라 뒤에 오는 다른 메일(인증 메일 등)도 한국어가
     된다. 이 앱의 사용자는 모두 한국어라 그것이 맞는 쪽이다. */
  auth.languageCode = "ko";
  try {
    await sendPasswordResetEmail(auth, address, { url: continueUrl, handleCodeInApp: false });
    return { sent: true };
  } catch (error) {
    /* 없는 계정은 성공과 같은 자리로 접는다. 위 머리말 참고. */
    if (error?.code === "auth/user-not-found" || error?.code === "auth/invalid-email") {
      return { sent: false };
    }
    throw error;
  }
}

/**
 * 재설정을 마친 사람이 돌아올 곳. **웹 로그인 화면이다.**
 *
 * Firebase Auth 의 승인된 도메인에 있어야 한다 -- 없으면 메일 발송 자체가
 * auth/invalid-continue-uri 로 거부된다. pilateacher.web.app 은 Hosting 의
 * 기본 도메인이라 처음부터 들어 있다.
 */
export const PASSWORD_RESET_CONTINUE_URL = "https://pilateacher.web.app/";

/** The public Web API key, so a probe can exercise the exact route the SDK uses. */
export const fbAuthApiKey = firebaseConfig.apiKey;

/** Resolves only after the single Firebase Auth instance has completed startup. */
export const fbAuthStateReady = () => authReadyPromise;

export async function fbSignOut() {
  const NA = nativeAuth();
  if (NA) { try { await NA.signOut(); } catch (e) {} }
  if (auth) await signOut(auth);
}

/* 로그인 상태가 바뀔 때마다 호출됩니다. 반환값은 해제 함수 */
export function fbOnAuth(cb) {
  if (!auth) return () => {};
  return onAuthStateChanged(auth, (u) => {
    if (!u) { cb(null); return; }
    const provider = (u.providerData && u.providerData[0] && u.providerData[0].providerId) || "";
    cb({
      ...shape(u),
      provider: provider.indexOf("google") >= 0 ? "google"
        : provider.indexOf("apple") >= 0 ? "apple" : "email",
    });
  });
}

/* ---------------- 강사 프로필 ---------------- */
export async function fbLoadProfile(uid) {
  const result = await fbLoadProfileState(uid);
  return result.profile;
}

export async function fbLoadProfileState(uid) {
  if (!fs || !uid) return { status: "missing", profile: null, error: null };
  try {
    const snap = await withAuthTimeout(
      () => getDoc(doc(fs, "users", uid)),
      { timeoutMs: FIRESTORE_READ_TIMEOUT_MS, provider: "firebase", stage: "profile_read" },
    );
    return snap.exists()
      ? { status: "found", profile: snap.data(), error: null }
      : { status: "missing", profile: null, error: null };
  } catch (error) {
    return { status: "error", profile: null, error };
  }
}

export async function fbSaveProfile(uid, profile) {
  if (!fs || !uid) return;
  await withAuthTimeout(
    () => setDoc(doc(fs, "users", uid), { ...profile, updatedAt: serverTimestamp() }, { merge: true }),
    { timeoutMs: FIRESTORE_WRITE_TIMEOUT_MS, provider: "firebase", stage: "profile_write" },
  );
}

/* ---------------- 자동 클라우드 백업 ---------------- */
const deviceTag = () => {
  try {
    const ua = navigator.userAgent || "";
    return /iPad/.test(ua) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : "기타";
  } catch (e) { return "기타"; }
};

/* 본문은 backup-repository.js 에 있다 -- 규칙 테스트가 그 코드를 그대로 돌린다.
   여기는 시간 제한과 기기 표시만 얹는다. */
export async function fbPushBackup(uid, data, options = {}) {
  if (!fs || !uid || !data) return;
  return withAuthTimeout(
    () => pushBackup(fs, uid, data, { ...options, device: deviceTag() }),
    { timeoutMs: FIRESTORE_WRITE_TIMEOUT_MS, provider: "firebase", stage: "backup_write" },
  );
}

/** 이 계정의 백업 자리들 (본문 없이). 복원 목록이 쓴다. */
export async function fbListBackups(uid) {
  if (!fs || !uid) return [];
  return withAuthTimeout(
    () => listBackups(fs, uid),
    { timeoutMs: FIRESTORE_READ_TIMEOUT_MS, provider: "firebase", stage: "backup_list" },
  );
}

/** 옮기기 전 스냅샷 (사진 원본 없이). */
export async function fbUploadMigrationSnapshot(uid, snapshot) {
  if (!storage || !uid || auth?.currentUser?.uid !== uid) {
    throw Object.assign(new Error("Snapshot upload requires the signed-in owner."), { code: "auth/unauthenticated" });
  }
  return uploadMigrationSnapshot(storage, uid, snapshot);
}

/* 회원 인계 번호 (2026-12-05) -- 번호 자리에 자료 파일 하나. 다른 폰이 번호로 받는다. */
export async function fbPutHandoff(code, text) {
  const uid = auth?.currentUser?.uid;
  if (!storage || !uid) throw Object.assign(new Error("Handoff upload requires sign-in."), { code: "auth/unauthenticated" });
  return putHandoff(storage, uid, code, text);
}
export async function fbGetHandoff(code) {
  if (!storage || !auth?.currentUser?.uid) throw Object.assign(new Error("Handoff read requires sign-in."), { code: "auth/unauthenticated" });
  return getHandoff(storage, code);
}
export async function fbDeleteHandoff(code) {
  if (!storage || !auth?.currentUser?.uid) return;
  try { await deleteHandoff(storage, code); } catch (_error) { /* 24시간 뒤에는 어차피 못 받는다. */ }
}

/** 센터 소속 기기가 덮어쓰기 전에 옛 백업을 옮겨 두는 자리. */
export const PREVIOUS_PHONE_BACKUP = "previousPhone";

export async function fbPullBackup(uid, backupId = "latest") {
  if (!fs || !uid) return null;
  try {
    const snap = await withAuthTimeout(
      () => getDoc(doc(fs, "users", uid, "backup", String(backupId || "latest"))),
      { timeoutMs: FIRESTORE_READ_TIMEOUT_MS, provider: "firebase", stage: "backup_read" },
    );
    return snap.exists() ? snap.data() : null;
  } catch (e) { return null; }
}

/**
 * 옛 백업을 `previousPhone` 으로 옮겨 둔다. **한 번만 쓴다.**
 *
 * 센터 소속 기기는 덮어쓰기 보호를 밀고 지나간다 -- 기기 회원이 적은 것이
 * 사고가 아니기 때문이다 (restore-offer.js 의 canOverwriteBackup). 그러면
 * `latest` 는 새 기기의 내용이 되고, 옛 폰의 수업기록 원문과 사진 구성은
 * 읽을 자리가 없어진다. 그 전에 한 벌을 옆으로 옮긴다.
 *
 * **이미 있으면 덮지 않는다.** 두 번째 밀어붙이기 때는 `latest` 가 이미 새
 * 기기 것이라, 덮으면 보관본이 그 내용으로 바뀐다 -- 지키려던 것이 사라진다.
 *
 * 규칙은 그대로다: `match /backup/{backupId}` 가 본인의 모든 문서를 연다.
 *
 * @returns {Promise<"saved" | "exists" | "nothing">}
 */
export async function fbPreservePreviousBackup(uid) {
  if (!fs || !uid) return "nothing";
  return withAuthTimeout(
    () => preservePreviousBackup(fs, uid, PREVIOUS_PHONE_BACKUP),
    { timeoutMs: FIRESTORE_WRITE_TIMEOUT_MS, provider: "firebase", stage: "backup_preserve" },
  );
}

const assertOwnPhotoPath = (uid, photoId) => {
  const currentUid = auth?.currentUser?.uid;
  const safeUid = String(uid || "").trim();
  const safePhotoId = String(photoId || "").trim().replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 160);
  if (!safeUid || currentUid !== safeUid || !safePhotoId) throw Object.assign(new Error("Photo backup authentication is required."), { code: "auth/unauthenticated" });
  return { safeUid, safePhotoId };
};

const firestoreSafe = (value) => JSON.parse(JSON.stringify(value ?? null));

const diagnosticDocumentId = (value) => String(value || "")
  .replace(/[^A-Za-z0-9._:-]/g, "_")
  .slice(0, 160);

export async function fbSendDiagnosticReport(uid, report) {
  const currentUid = auth?.currentUser?.uid;
  const safeUid = String(uid || "").trim();
  if (!fs || !safeUid || currentUid !== safeUid) throw Object.assign(new Error("Authentication is required."), { code: "auth/unauthenticated" });
  const reportId = diagnosticDocumentId(String(Date.now()));
  const payload = firestoreSafe(report || {});
  await withAuthTimeout(
    () => setDoc(doc(fs, "diagnostics", safeUid, "reports", reportId), {
      ...payload,
      uid: safeUid,
      uploadedAt: serverTimestamp(),
    }, { merge: false }),
    { timeoutMs: FIRESTORE_WRITE_TIMEOUT_MS, provider: "firebase", stage: "diagnostic_report_write" },
  );
  return { reportId, path: `diagnostics/${safeUid}/reports/${reportId}` };
}

const pilotMetricDate = (date = new Date()) => {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(date); }
  catch (_error) { return date.toISOString().slice(0, 10); }
};

export async function fbWritePilotMetricAttempt(details = {}) {
  const currentUid = auth?.currentUser?.uid;
  const attemptId = diagnosticDocumentId(details.requestId);
  if (!fs || !currentUid || !attemptId) return null;
  const allowedFlags = new Set(["no_speech", "low_confidence", "tail_dropped"]);
  const flags = [...new Set((details.flags || []).map((flag) => String(flag || "")).filter((flag) => allowedFlags.has(flag)))].slice(0, 3);
  const result = ["ok", "no_speech", "low_confidence", "failed"].includes(details.result) ? details.result : "failed";
  const payload = {
    schemaVersion: 1,
    uid: currentUid,
    date: pilotMetricDate(),
    result,
    flags,
    confirmed: details.confirmed === true,
    latencyMs: Math.max(0, Math.min(120000, Math.round(Number(details.latencyMs) || 0))),
    source: String(details.source || "server_audio").replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 40),
    updatedAt: serverTimestamp(),
  };
  await withAuthTimeout(
    () => setDoc(doc(fs, "pilotMetrics", currentUid, "attempts", attemptId), payload, { merge: true }),
    { timeoutMs: FIRESTORE_WRITE_TIMEOUT_MS, provider: "firebase", stage: "pilot_metric_write" },
  );
  return { attemptId };
}

export async function fbListPhotoBackups(uid) {
  if (!fs || !uid || auth?.currentUser?.uid !== uid) return [];
  const response = await withAuthTimeout(
    () => httpsCallable(functions, "listAuthorizedPhotos")({}),
    { timeoutMs: FIRESTORE_READ_TIMEOUT_MS, provider: "firebase", stage: "photo_manifest_read" },
  );
  return response.data || [];
}
export async function fbMovePhotoGroup(input) {
  if (!auth?.currentUser) throw new Error("로그인이 필요합니다.");
  return (await httpsCallable(functions, "movePhotoGroup", { timeout: 300000 })(input)).data;
}

export async function fbUploadPhotoBackup(uid, item, optimized = null, original = null) {
  if (!fs || !storage) throw Object.assign(new Error("Cloud photo backup is unavailable."), { code: "backup/unavailable" });
  const { safeUid, safePhotoId } = assertOwnPhotoPath(uid, item?.photoId);
  if ((item.references || []).length > 20) throw new Error("사진 참조가 너무 많습니다. 참조를 자르지 않고 작업을 중단했습니다.");
  assertPhotoPaths(safeUid, safePhotoId, item);
  const imagePath = `users/${safeUid}/photos/${safePhotoId}/image.jpg`;
  const thumbnailPath = `users/${safeUid}/photos/${safePhotoId}/thumb.jpg`;
  const originalPath = `users/${safeUid}/photos/${safePhotoId}/original.bin`;
  const scope = (await photoStage('prepare_access', 'firebase_functions', () => httpsCallable(functions, "preparePhotoAccess")({ photoId: safePhotoId, organizationId: item.organizationId, clientId: item.clientId }))).data;
  const originalRef = storageRef(storage, originalPath);
  const originalInfo = await photoStage('original_metadata', 'firebase_storage', () => ensureOriginalBackup({ item, original, scope, path: originalPath,
    getMetadata: () => getMetadata(originalRef),
    upload: (blob, metadata) => uploadBytesResumable(originalRef, blob, metadata),
    download: () => getBlob(originalRef) }));
  let imageBytes = Math.max(0, Number(item?.imageBytes) || 0);
  let thumbnailBytes = Math.max(0, Number(item?.thumbnailBytes) || 0);
  if (optimized?.image?.blob && optimized?.thumbnail?.blob) {
    const metadata = { contentType: "image/jpeg", cacheControl: "private,no-store,max-age=0", customMetadata: { photoId: safePhotoId, ...scope } };
    const [imageResult, thumbnailResult] = await photoStage('image_upload', 'firebase_storage', () => Promise.all([
      uploadBytes(storageRef(storage, imagePath), optimized.image.blob, metadata),
      uploadBytes(storageRef(storage, thumbnailPath), optimized.thumbnail.blob, metadata),
    ]));
    imageBytes = imageResult.metadata.size || optimized.image.blob.size;
    thumbnailBytes = thumbnailResult.metadata.size || optimized.thumbnail.blob.size;
  } else if (!item?.storagePath || !item?.thumbnailPath) {
    throw Object.assign(new Error("Local photo data is required for the first cloud upload."), { code: "backup/photo-missing" });
  }
  const payload = {
    schemaVersion: 1,
    ...scope,
    ...originalInfo,
    photoId: safePhotoId,
    memberId: String(item?.memberId || "").slice(0, 160),
    assessmentId: String(item?.assessmentId || "").slice(0, 160),
    bucketKey: String(item?.bucketKey || "").slice(0, 80),
    view: String(item?.view || "").slice(0, 40),
    date: String(item?.date || "").slice(0, 40),
    width: Math.max(0, Number(optimized?.image?.width || item?.width) || 0),
    height: Math.max(0, Number(optimized?.image?.height || item?.height) || 0),
    storagePath: item?.storagePath || imagePath,
    thumbnailPath: item?.thumbnailPath || thumbnailPath,
    imageBytes,
    thumbnailBytes,
    status: "active",
    record: firestoreSafe(item?.record || {}),
    references: firestoreSafe(Array.isArray(item?.references) ? item.references : []),
    uploadedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    deletedAt: null,
    purgeAfter: null,
  };
  await photoStage('manifest_write', 'firestore', () => withAuthTimeout(
    () => setDoc(doc(fs, "users", safeUid, "photoBackups", safePhotoId), payload, { merge: false }),
    { timeoutMs: 30000, provider: "firebase", stage: "photo_backup_write" },
  ));
  await photoStage('prepare_access', 'firebase_functions', () => httpsCallable(functions, "preparePhotoAccess")({ photoId: safePhotoId, ...scope }));
  return { ...payload, uploadedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
}

export async function fbDownloadPhotoBackup(uid, item, thumbnail = false) {
  if (!storage) throw Object.assign(new Error("Cloud photo backup is unavailable."), { code: "backup/unavailable" });
  assertOwnPhotoPath(uid, item?.photoId);
  assertPhotoPaths(uid, item.photoId, item);
  await httpsCallable(functions, "preparePhotoAccess")({ photoId: item.photoId, organizationId: item.organizationId, clientId: item.clientId });
  const path = thumbnail ? item?.thumbnailPath : item?.originalPath || item?.storagePath;
  if (!path) throw Object.assign(new Error("Cloud photo path is missing."), { code: "backup/photo-missing" });
  const blob = await withAuthTimeout(
    () => getBlob(storageRef(storage, path)),
    { timeoutMs: 30000, provider: "firebase", stage: thumbnail ? "photo_thumbnail_download" : "photo_download" },
  );
  if (!thumbnail && item.originalPath) {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())), (b) => b.toString(16).padStart(2, "0")).join("");
    if (hash !== item.originalSha256) throw new Error("원본 무결성 검증 실패");
    return new Blob([blob], { type: item.originalMimeType || "image/jpeg" });
  }
  return blob;
}

export async function fbSoftDeletePhotoBackup(uid, photoId) {
  return photoStage("delete", "firestore", async () => {
    if (!fs) throw Object.assign(new Error("backup/unavailable"), { code: "backup/unavailable" });
    const ids = assertOwnPhotoPath(uid, photoId);
    const reference = doc(fs, "users", ids.safeUid, "photoBackups", ids.safePhotoId);
    // A denied read is not proof of absence; retain that task for manual retry.
    return deletePhotoManifest(() => getDocFromServer(reference), () => withAuthTimeout(() => updateDoc(reference, {
      status: "deleted", deletedAt: serverTimestamp(),
      purgeAfter: new Date(Date.now() + 30 * 86400000), updatedAt: serverTimestamp(),
    }), { timeoutMs: FIRESTORE_WRITE_TIMEOUT_MS, provider: "firebase", stage: "photo_soft_delete" }));
  });
}

/**
 * 이메일로 강사의 uid 를 찾는다. 대표가 강사를 센터에 붙이기 전 한 걸음이다.
 *
 * Auth 는 클라이언트에서 이메일로 사용자를 조회할 수 없고, users/{uid} 는
 * 본인만 읽을 수 있다(전화번호가 함께 들어 있다). 그래서 서버가 한다 --
 * functions/src/member-lookup.js 에 왜인지가 적혀 있다.
 *
 * 실패는 코드를 그대로 올려 보낸다. 대표에게 "오타인가 · 아직 가입을 안 했나 ·
 * 내가 이 센터의 대표가 아닌가"는 서로 다른 할 일이다.
 */
export async function fbLookupCentreMemberByEmail({ organizationId, email }) {
  if (!functions || !auth?.currentUser) {
    throw Object.assign(new Error("Authentication is required."), { code: "unauthenticated" });
  }
  const call = httpsCallable(functions, "lookupCentreMemberByEmail");
  const response = await call({ organizationId, email });
  return response?.data || null;
}

/* ---------------- 회원 앱 — 연결과 투영 (대표 전용) ----------------
   전부 서버가 판정한다. 규칙은 memberLinks 를 본인에게만 열어 두므로 대표는
   이 통로로만 대기 목록을 볼 수 있고, clients.userId 는 서버만 쓴다.
   왜인지는 functions/src/member-link.js 와 member-view-admin.js 에 있다. */

const callableAsOwner = (name) => async (payload) => {
  if (!functions || !auth?.currentUser) {
    throw Object.assign(new Error("Authentication is required."), { code: "unauthenticated" });
  }
  const call = httpsCallable(functions, name);
  const response = await call(payload || {});
  return response?.data ?? null;
};

/** `ambiguous` 로 멈춘 연결 요청들. 자기 센터에 후보가 있는 줄만 돌아온다. */
export const fbListPendingMemberLinks = callableAsOwner("listPendingMemberLinks");

/** 대표가 후보 하나를 골라 잇는다. 누가 이었는지가 감사에 남는다. */
export const fbLinkMemberAccountByOwner = callableAsOwner("linkMemberAccountByOwner");

/** 잘못 이은 것을 끊는다. 투영도 그 자리에서 지워진다. */
export const fbUnlinkMemberAccount = callableAsOwner("unlinkMemberAccount");

/** 읽기 전용 점검. 어긋난 회원을 만나면 거기서 멈추고 무엇이 다른지 돌려준다. */
export const fbVerifyMemberViews = callableAsOwner("verifyMemberViews");

/** 보니따 앱 설치 현황 (대표 · 총괄). 회원 id 마다 "앱을 쓰는가 · 어디서 · 언제" 만 돌아온다. */
export const fbMemberAppStatus = callableAsOwner("memberAppStatus");

/** 강사 폰 푸시 기기 등록 (2026-11-28). 센터 직원이면 누구나 -- 서버가 소속을 본다. */
export const fbTeacherPushSettings = callableAsOwner("teacherPushSettings");

/** 투영을 다시 만든다. **`dryRun: false` 를 명시해야 실제로 쓴다.** */
export const fbRebuildMemberViews = callableAsOwner("rebuildMemberViews");

/* ---------------- 연락처 변경 ----------------
   번호는 회원의 정체다. 규칙이 clients.phone 을 잠그고 있어 이 통로가 유일한
   문이다 -- 중복 쿼리·이전 번호 기록·연결 해제가 함께 일어나야 하고, 규칙은
   셋 다 못 한다 (functions/src/client-phone.js).

   이름이 callableAsOwner 지만 대표 전용이라는 뜻은 아니다. 로그인만 확인하고
   역할은 서버가 memberships 에서 직접 읽는다 -- 앱이 보낸 역할을 믿으면 그것은
   잠긴 문이 아니다. */
export const fbUpdateClientPhone = callableAsOwner("updateClientPhone");

/* 보관된 빈 회원 삭제 (2026-11-19). 규칙은 clients 삭제를 닫아 두었고 계속 닫혀 있다 --
   예외는 이 통로 하나다. 역할 · 보관 여부 · 남은 기록은 서버가 본다 (functions/src/client-delete.js). */
export const fbDeleteArchivedClient = callableAsOwner("deleteArchivedClient");
/* 비포애프터 공유 현황 (2026-11-21). 대표 · 총괄만 -- 서버가 다시 본다. */
export const fbBeforeAfterShareStats = callableAsOwner("beforeAfterShareStats");

/** 이 센터 사람들의 로그인 이메일. 대표 · 총괄매니저만 서버가 준다 (functions/src/member-lookup.js 의 listEmails). */
export const fbListCentreMemberEmails = callableAsOwner("listCentreMemberEmails");

/** 번호 철자가 깨진 회원 목록. 읽기만 하고, 고치는 것은 대표가 하나씩 한다. */
export const fbListMalformedClientPhones = callableAsOwner("listMalformedClientPhones");

/* 담당 강사 재계산·점검. 둘 다 조직 전체를 읽으므로 대표만 부른다.
   재계산은 dryRun: true 로 먼저 세어 보고, 대표가 그 숫자를 보고 누른다 --
   되돌리는 문이 없기 때문이다. */
export const fbRebuildInstructorIds = callableAsOwner("rebuildInstructorIds");
export const fbVerifyInstructorIds = callableAsOwner("verifyInstructorIds");

/* 이관 데이터 초기화. 출시 전 한 번 쓰는 통로다 --
   functions/src/migration-reset.js 머리말에 근거가 있다.

   confirm 을 보내지 않으면 미리보기다. 되돌릴 수 없는 쪽이 기본값이면 안
   된다. */
export const fbResetMigratedData = callableAsOwner("resetMigratedData");

/* 이관분 서비스 보정. 총세션에 서비스가 섞여 들어온 회원권을 고친다 --
   functions/src/service-session-fix.js 머리말에 근거가 있다.

   여기도 confirm 없이는 미리보기다. 서버가 돌려주는 줄에는 id 만 있고 이름은
   없다 -- 이름은 화면이 자기 명부에서 붙인다 (§7). */
export const fbFixMigratedServiceSessions = callableAsOwner("fixMigratedServiceSessions");

/* ── 세션업과 회원 간 양도 ────────────────────────────────────────────────
   대표와 FC매니저가 쓴다. 근거는 functions/src/pass-admin.js 머리말에 있다.

   규칙은 그대로다 -- 양도는 규칙이 대표에게만 열어 두었고, 세션업이 바꾸는
   totalSessions 는 아예 막혀 있다. 그 문을 여는 대신 통로를 하나 냈다.

   금액은 보내지 않는다. 회차와 받는 사람만 보내고 서버가 같은 모듈로 다시
   센다 -- 앱이 보낸 금액을 그대로 박으면 그것은 잠긴 문이 아니다. */
/* 운영 설정 쓰기. 대표 전용이고 역할은 서버가 다시 읽는다 --
   functions/src/runtime-config-admin.js 머리말에 근거가 있다.

   document 를 비워 보내면 읽기만 한다. 화면이 고치기 전에 지금 값을 본다. */
export const fbUpdateRuntimeConfig = callableAsOwner("updateRuntimeConfig");

/* 회원 앱 수업 취소 횟수 추가 부여 (2026-11-07, 5차 1단계). 대표 · 총괄매니저, 그 밖에는
   담당 강사만 -- 서버가 소속 · 회원 문서로 다시 가른다. functions/src/member-cancel.js. */
export const fbGrantMemberCancel = callableAsOwner("grantMemberCancel");

export const fbManageGroupPayroll = callableAsOwner("manageGroupPayroll");

/* 수업 후 별점 평가 -- 대표 화면의 강사별 누적 응답 수 · 항목별 평균 (2026-11-09). 대표만.
   개별 응답은 서버도 돌려주지 않는다. functions/src/lesson-rating.js. */
export const fbLessonRatingStats = callableAsOwner("lessonRatingStats");
/** 점장용 재등록 레이더 재료 (2026-11-24). 서버가 맡은 지점의 회원 · 회원권 · 출석 시각만 골라 준다. { organizationId } */
export const fbRenewalRadarBranch = callableAsOwner("renewalRadarBranch");
/** 플로우 PT 발급 대기 지금 가져오기 (2026-11-24). { organizationId } → 읽은 수 · 보드마다 실패 코드. 대표 · 총괄 · FC. */
export const fbRefreshFlowPtQueue = callableAsOwner("refreshFlowPtQueue");

/** AI 회원 요약 다시 만들기 (설계 문서 2단계, 대표 · 총괄). { organizationId, clientId? } -- clientId 가 없으면 요약이 있는 회원 전부. */
export const fbRebuildMemberSummary = callableAsOwner("rebuildMemberSummary");

/** 재등록 후보 다시 채우기 (설계 문서 4단계, 대표 · 총괄). 지난 6달 동안 끝난 회원권을 한 번 넣는다. */
export const fbBackfillRenewalCandidates = callableAsOwner("backfillRenewalCandidates");

/** 재등록 상담 소재 초안 (설계 문서 5단계). 담당 강사 · 대표가 누를 때만. 결과는 저장하지 않는다. */
export const fbConsultTalkingPoints = callableAsOwner("consultTalkingPoints");
/** 강사 개인매출 인센 확정 (2026-11-21). 서버가 두 장부(강사 · 사무실)를 다시 맞춰 보고 같을 때만 확정한다. FC(맡은 지점) · 대표 · 총괄. */
export const fbConfirmSalesMonth = callableAsOwner("confirmSalesMonth");
/** 서버 급여 확정 (2026-11-22): 서버가 원자료로 다시 계산해 확정 · 회차 이력. { organizationId, month, expectedNet }. */
export const fbClosePayMonth = callableAsOwner("closePayMonth");
/** 정산 점검 [다시 점검] (2026-11-22). { organizationId, month }. */
export const fbRunPayCheck = callableAsOwner("runPayCheck");
/** 강사 FC 복지 수업료 확정 (2026-11-21). 서버가 지정 강사 · FC 별 8회 · 받은 FC 본인 확정 금지를 다시 본다. */
export const fbConfirmFcLessonMonth = callableAsOwner("confirmFcLessonMonth");

/** 시간표 끌어 옮기기 (2026-12-09 v1.1). 서버가 권한 · 수정 번호 · 확정/출석 · 같은 회원 겹침 · 회원권을 다시 보고 옮긴다. */
export const fbMoveScheduledLesson = callableAsOwner("moveScheduledLesson");

/* 공지 쓰기 · 고치기 · 지우기. 대표 · 총괄매니저 (총괄매니저는 자기 공지만) --
   역할은 서버가 다시 읽는다. functions/src/notice-admin.js 머리말에 근거가 있다. */
export const fbManageNotice = callableAsOwner("manageNotice");

/* 강사 계정 교체. 대표 전용이고 역할은 서버가 다시 읽는다 --
   functions/src/instructor-swap.js 머리말에 근거가 있다.

   confirm 을 보내지 않으면 미리보기다. 누적 진행은 더하는 값이라 두 번 돌면
   두 배가 되고, 그것은 되돌릴 수 없다. */
export const fbSwapInstructorAccount = callableAsOwner("swapInstructorAccount");

/* 강사 이름 확정. 대표 전용이고 역할은 서버가 다시 읽는다 --
   functions/shared/instructor-names.mjs 머리말에 근거가 있다.

   confirm 을 보내지 않으면 미리보기다. 찍고 나면 그 이름은 로그인 동기화가
   덮지 못하고, 되돌리려면 한 사람씩 강사 관리에서 다시 저장해야 한다. */
export const fbConfirmInstructorNames = callableAsOwner("confirmInstructorNames");

export const fbManagePassHold = callableAsOwner("managePassHold");
export const fbSessionUpPass = callableAsOwner("sessionUpPass");
export const fbHandoverPass = callableAsOwner("handoverPass");

export async function fbPurgeExpiredPhotoBackups() {
  if (!functions || !auth?.currentUser) return { purged: 0 };
  const call = httpsCallable(functions, "purgeExpiredPhotoBackups");
  const response = await call({});
  return response?.data || { purged: 0 };
}

/* ---------------- AI 처리 동의 (사진·전사·회원정보는 저장하지 않음) ---------------- */
const aiConsentMemberId = (value) => {
  const memberId = String(value || "").trim();
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(memberId)) {
    throw Object.assign(new Error("A valid member id is required."), { code: "ai/invalid-member-id" });
  }
  return memberId;
};

const normalizeAIConsentScopes = (values) => {
  const requested = Array.isArray(values) ? values : AI_CONSENT_SCOPES;
  const allowed = new Set(AI_CONSENT_SCOPES);
  const scopes = [...new Set(requested.map((value) => String(value || "").trim()).filter((value) => allowed.has(value)))];
  if (!scopes.length) throw Object.assign(new Error("At least one AI consent scope is required."), { code: "ai/invalid-consent-scope" });
  return scopes;
};

export async function fbLoadAIConsent(memberId) {
  const user = auth?.currentUser;
  if (!fs || !user) return null;
  const safeMemberId = aiConsentMemberId(memberId);
  try {
    const snap = await withAuthTimeout(
      () => getDoc(doc(fs, "users", user.uid, "aiConsents", safeMemberId)),
      { timeoutMs: FIRESTORE_READ_TIMEOUT_MS, provider: "firebase", stage: "ai_consent_read" },
    );
    return snap.exists() ? snap.data() : null;
  } catch (error) {
    if (error?.code === "ai/invalid-member-id") throw error;
    return null;
  }
}

export async function fbGrantAIConsent(memberId, scopes = AI_CONSENT_SCOPES) {
  const user = auth?.currentUser;
  if (!fs || !user) throw Object.assign(new Error("Authentication is required."), { code: "auth/unauthenticated" });
  const safeMemberId = aiConsentMemberId(memberId);
  const safeScopes = normalizeAIConsentScopes(scopes);
  await withAuthTimeout(
    () => setDoc(doc(fs, "users", user.uid, "aiConsents", safeMemberId), {
      status: "granted",
      policyVersion: AI_CONSENT_POLICY_VERSION,
      scopes: safeScopes,
      grantedAt: serverTimestamp(),
      revokedAt: null,
      updatedAt: serverTimestamp(),
    }, { merge: false }),
    { timeoutMs: FIRESTORE_WRITE_TIMEOUT_MS, provider: "firebase", stage: "ai_consent_write" },
  );
  return { status: "granted", policyVersion: AI_CONSENT_POLICY_VERSION, scopes: safeScopes };
}

export async function fbRevokeAIConsent(memberId) {
  const user = auth?.currentUser;
  if (!fs || !user) throw Object.assign(new Error("Authentication is required."), { code: "auth/unauthenticated" });
  const safeMemberId = aiConsentMemberId(memberId);
  await withAuthTimeout(
    () => setDoc(doc(fs, "users", user.uid, "aiConsents", safeMemberId), {
      status: "revoked",
      policyVersion: AI_CONSENT_POLICY_VERSION,
      scopes: [],
      revokedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }, { merge: true }),
    { timeoutMs: FIRESTORE_WRITE_TIMEOUT_MS, provider: "firebase", stage: "ai_consent_revoke" },
  );
}

export async function fbDeleteAIConsent(memberId) {
  const user = auth?.currentUser;
  if (!fs || !user) return false;
  const safeMemberId = aiConsentMemberId(memberId);
  await withAuthTimeout(
    () => deleteDoc(doc(fs, "users", user.uid, "aiConsents", safeMemberId)),
    { timeoutMs: FIRESTORE_WRITE_TIMEOUT_MS, provider: "firebase", stage: "ai_consent_delete" },
  );
  return true;
}

/**
 * 확정에 필요한 최소 빌드. 못 읽으면 null 이고, 그때는 막지 않는다.
 *
 * 차감 계산이 기기에서 돌기 때문에 필요한 문서다 -- 업데이트하지 않은 폰은
 * 옛 규칙으로 계산한 차감을 원장에 박을 수 있고, 원장은 되돌릴 수 없다.
 * 판정은 settlement-gate.js 가 하고 여기서는 읽기만 한다.
 */
/**
 * 일정 동기화 스위치 (2026-10-31). 못 읽으면 null -- 부르는 쪽이 꺼진 것으로 본다
 * (sync-switch.js). 서버가 기기 일정을 바꾸는 일이라 모르면 켜지 않는다.
 */
export async function fbLoadScheduleSyncConfig() {
  if (!fs || !auth?.currentUser) return null;
  try {
    const snap = await withAuthTimeout(
      () => getDoc(doc(fs, "runtimeConfig", "scheduleSync")),
      { timeoutMs: FIRESTORE_READ_TIMEOUT_MS, provider: "firebase", stage: "schedule_sync_config_read" },
    );
    return snap.exists() ? snap.data() || null : null;
  } catch (_error) {
    return null;
  }
}

/** 본인 일정 · 메모 동기화 스위치 (3단계). 못 읽으면 null -- 꺼진 것으로 본다. */
export async function fbLoadPrivateSyncConfig() {
  if (!fs || !auth?.currentUser) return null;
  try {
    const snap = await withAuthTimeout(
      () => getDoc(doc(fs, "runtimeConfig", "privateSync")),
      { timeoutMs: FIRESTORE_READ_TIMEOUT_MS, provider: "firebase", stage: "private_sync_config_read" },
    );
    return snap.exists() ? snap.data() || null : null;
  } catch (_error) {
    return null;
  }
}

export async function fbLoadSettlementConfig() {
  if (!fs || !auth?.currentUser) return null;
  try {
    const snap = await withAuthTimeout(
      () => getDoc(doc(fs, "runtimeConfig", "settlement")),
      { timeoutMs: FIRESTORE_READ_TIMEOUT_MS, provider: "firebase", stage: "settlement_config_read" },
    );
    if (!snap.exists()) return null;
    const data = snap.data() || {};
    const table = data.minBuilds && typeof data.minBuilds === "object" ? data.minBuilds : {};
    /* 읽는 쪽이 모양을 정한다. 콘솔에서 손으로 적는 문서라 오타가 들어올 수
       있고, 그것이 화면까지 가면 "왜 막혔는지" 를 아무도 설명할 수 없다. */
    return {
      minBuilds: {
        web: String(table.web ?? "").trim(),
        android: String(table.android ?? "").trim(),
        ios: String(table.ios ?? "").trim(),
      },
    };
  } catch (_error) {
    return null;
  }
}

/**
 * 앱 업데이트 안내 설정. **못 읽으면 null 이고, 그러면 아무것도 띄우지 않는다.**
 *
 * 판정은 features/app-update/update-gate.js 가 하고 여기서는 읽기만 한다 --
 * fbLoadSettlementConfig 와 같은 모양이다.
 */
export async function fbLoadAppUpdateConfig() {
  if (!fs || !auth?.currentUser) return null;
  try {
    const snap = await withAuthTimeout(
      () => getDoc(doc(fs, "runtimeConfig", "appUpdate")),
      { timeoutMs: FIRESTORE_READ_TIMEOUT_MS, provider: "firebase", stage: "app_update_config_read" },
    );
    return snap.exists() ? snap.data() : null;
  } catch (_error) {
    return null;
  }
}

export async function fbLoadAIRecordingStatus() {
  if (!fs || !auth?.currentUser) return { status: "normal", reasonCode: "", updatedAt: "" };
  try {
    const snap = await withAuthTimeout(
      () => getDoc(doc(fs, "runtimeConfig", "aiRecording")),
      { timeoutMs: FIRESTORE_READ_TIMEOUT_MS, provider: "firebase", stage: "ai_recording_status_read" },
    );
    if (!snap.exists()) return { status: "normal", reasonCode: "", updatedAt: "" };
    const data = snap.data() || {};
    return {
      status: ["normal", "degraded", "off"].includes(data.status) ? data.status : "normal",
      reasonCode: String(data.reasonCode || ""),
      updatedAt: typeof data.updatedAt?.toDate === "function" ? data.updatedAt.toDate().toISOString() : String(data.updatedAt || ""),
    };
  } catch (_error) {
    return null;
  }
}

export async function fbPrivatePhotoSharing(input) {
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error("share/sign-in-required");
  let response;
  const context = { appBuild: globalThis.window?.PILATEACHER_VER || import.meta.env?.VITE_APP_VERSION || 'unknown', platform: Capacitor.getPlatform() };
  try { response = await httpsCallable(functions, "beforeAfterSharing")({ ...input, ...context, schemaVersion: 3 }); }
  catch (error) { logSharingFailure(error, { ...input, ...context, bytes: input.cardBase64 ? Math.floor(input.cardBase64.length * 3 / 4) : 0 }); throw error; }
  if (auth?.currentUser?.uid !== uid) throw new Error("share/sign-in-required");
  return response.data;
}
