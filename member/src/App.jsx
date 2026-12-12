import MemberBeforeAfter from "./before-after.jsx";
import { Spinner } from "./spinner.jsx";
import { beforeAfterSummary } from "./before-after-copy.js";
import { memberPhotoSharing } from "./firebase.js";
/**
 * 회원 앱. 문서 하나를 그리는 일이다.
 *
 * ── 흐름 ──
 *   번호 입력 → 문자 인증 → linkMemberAccount() → 결과별 화면 → 홈
 *
 * 로그인해 있으면 인증을 건너뛰고 바로 읽는다. 다만 마지막 확인이 90일을
 * 넘었으면 다시 묻는다 (확정 5번, session.js).
 *
 * 로그아웃하면 onAuthStateChanged 가 null 을 주고, 아래 App 이 로그인 화면으로
 * 돌린다. 회원 화면은 user 가 있을 때만 그려지므로 로그아웃한 채로 들어갈
 * 길이 없다.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TYPE } from "../../src/features/ui/type-scale.js";
import { BRAND_MARK } from "./brand.js";
import { classifyPhoneAuthError } from "./auth-errors.js";
import { LOGIN_HELP_COPY, LOGIN_HELP_KAKAO_URL, loginHelpCode, loginHelpReason } from "./login-help.js";
import {
  callMemberCancel, callMemberLessonCondition, callMemberRating, callMemberRequest, deleteMemberAccount, linkMemberAccount, memberPushSettings, resetRecaptcha, signOutMember, startPhoneSignIn,
  watchAuth, db,
} from "./firebase.js";
import {
  DEFAULT_PREFS, PUSH_KIND, PUSH_PERMISSION, PUSH_SUPPORT, forgetPushDevice, normalizePrefs, permissionGuide,
  platformOf, pushPlugin, registerDevice, tapTarget, conditionTarget, ratingTarget, sharedPhotoTarget,
} from "./push.js";
import { wantsAccountDeletion } from "./delete-account.js";
import { LINK_RESULT, linkResultScreen, needsLinkCall } from "./link-result.js";
import {
  MEMBER_FEATURE, MEMBER_STAGE, clearDiagnostics, readDiagnostics, recordDiagnostic,
} from "./diagnostics.js";
import { readMemberLink, readMemberNotice, readMemberViews, readWeighFreePromo } from "./member-data.js";
import { WeighFreeHomeCard, WeighFreeMyRow } from "./weighfree-promo.jsx";
import { hideWeighFreeForever, weighFreeHidden, weighFreePromoFor } from "../../functions/shared/weighfree-promo.mjs";
import { MemberNoticePopup } from "./member-extras.jsx";
import { memberNoticeLive, memberNoticeSnoozed, snoozeMemberNotice } from "../../functions/shared/member-notice.mjs";
import { recoverMemberViews } from "./view-recovery.js";
import { offlineNotice, readViewCache, writeViewCache } from "./offline-cache.js";
import {
  readCodeSentAt, resendSecondsLeft, sendButtonLabel, writeCodeSentAt,
} from "./resend.js";
import { forgetDevice, needsReverification, readVerifiedAt, writeVerifiedAt } from "./session.js";
import {
  DeleteAccountGuide, Diagnostics, Home, LinkNotice, LoadFailed, Loading, MyPage,
  NotMigrated, Preparing, Records, SlowConnection,
} from "./screens.jsx";
import { LessonSheet } from "./lesson-sheet.jsx";
import { LessonRatingCard } from "./lesson-rating.jsx";
import { addRatingSeen, readRatingSeen } from "./rating-copy.js";
import { pickRatingCandidate } from "../../functions/shared/lesson-rating.mjs";

/* 아이콘은 인라인 SVG 다. 아이콘 묶음을 하나 들이면 번들이 늘고, 이 앱이
   쓰는 것은 넷뿐이다. */
/* 홈 · 수업기록 · 마이페이지 (2026-10-30 개편). 예약 탭은 다음 단계에서 이
   자리에 들어간다 -- 지금 두면 누를 데 없는 탭이 된다. */
const BEFORE_AFTER_TAB = { key: 'beforeAfter', label: '비포애프터', path: 'M3 3h18v18H3z M3 16l6-6 5 5 3-3 4 4' };
const TABS = [
  { key: "home", label: "홈", path: "M3 10.5 12 3l9 7.5M5.5 9.5V20h13V9.5" },
  { key: "records", label: "수업기록", path: "M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 8h6M9 12h6M9 16h4" },
  { key: "mypage", label: "마이페이지", path: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" },
];

const text = (value) => String(value ?? "").trim();
/** 스토어에 올라가는 앱 이름 (member-app/capacitor.config.json 의 appName). */
const APP_NAME = "보니따필라테스";
const DEV = Boolean(import.meta.env?.DEV);

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [pendingPhotoShare, setPendingPhotoShare] = useState(null);
  const previousUid = useRef(null);
  useEffect(() => {
    const plugin = pushPlugin(); let handle = null, active = true;
    if (!plugin?.addListener) return;
    Promise.resolve(plugin.addListener('notificationActionPerformed', (event) => {
      const id = sharedPhotoTarget(event?.notification);
      if (active && id) setPendingPhotoShare({ id, at: Date.now() });
    })).then((result) => { if (active) handle = result; else result?.remove?.(); }).catch(() => {});
    return () => { active = false; handle?.remove?.(); };
  }, []);
  const [authSlow, setAuthSlow] = useState(false);

  useEffect(() => {
    recordDiagnostic({ feature: MEMBER_FEATURE.AUTH_INIT, stage: MEMBER_STAGE.STARTED });
    /* **여기가 앱이 멈췄던 자리다.** iOS 웹뷰에서 onAuthStateChanged 가 한
       번도 불리지 않으면 화면은 영영 "잠시만요…" 에 머문다. 이제는 늦으면
       늦다고 말하고, 그 사실을 기록에 남긴다. */
    const timer = setTimeout(() => {
      setAuthSlow(true);
      recordDiagnostic({
        feature: MEMBER_FEATURE.AUTH_INIT, stage: MEMBER_STAGE.AUTH_STATE_TIMEOUT,
        errorDomain: "firebase_auth", errorCode: "auth_state_never_fired",
        message: `${SLOW_AFTER_MS}ms 안에 로그인 상태가 오지 않았습니다.`,
      });
    }, SLOW_AFTER_MS);

    const stop = watchAuth((found) => {
      clearTimeout(timer);
      if (previousUid.current && !found) setPendingPhotoShare(null);
      previousUid.current = found?.uid || null;
      setUser(found);
      setAuthReady(true);
      setAuthSlow(false);
      recordDiagnostic({
        feature: MEMBER_FEATURE.AUTH_INIT, stage: MEMBER_STAGE.AUTH_STATE_FIRST,
        message: found ? "로그인 상태" : "로그인 안 됨",
      });
    });
    return () => { clearTimeout(timer); stop(); };
  }, []);

  /* 로그인해 있어도 90일이 지났으면 다시 묻는다. 폰을 잃어버렸거나 번호가
     바뀐 사람이 영영 남의 잔여를 보고 있지 않게 하는 장치다 -- 서버가 막아
     주는 것이 아니라 앱이 스스로 닫는 것이다 (session.js). */
  const stale = useMemo(() => needsReverification(readVerifiedAt()), [user]);

  if (!authReady) {
    /* 다시 시도는 통째로 다시 여는 것이다. Auth 초기화가 막힌 상태에서
       다시 부를 것이 없다 -- 막힌 것은 우리가 부르는 함수가 아니라 그
       안쪽의 약속이다. */
    return (
      <Shell>
        {authSlow
          ? <SlowConnection seconds={Math.round(SLOW_AFTER_MS / 1000)}
            onRetry={() => window.location.reload()} />
          : <Loading />}
      </Shell>
    );
  }
  /* `/delete-account` 로 왔으면 로그인 전에는 삭제 안내를, 로그인 뒤에는
     삭제 버튼이 있는 마이페이지를 먼저 연다 (플레이스토어 계정 삭제 URL). */
  const deletion = wantsAccountDeletion(window.location.pathname);
  if (!user || stale) return <SignIn signedIn={Boolean(user)} deletion={deletion} />;
  return <Member key={user.uid} userId={user.uid} pendingPhotoShare={pendingPhotoShare} initialTab={deletion ? "mypage" : "home"} />;
}

/**
 * 화면이 늦다고 말하기까지 기다리는 시간.
 *
 * 무한 스피너를 두지 않는다. 기다리는 화면은 "곧 된다" 고 말하는데, 영영
 * 안 될 수도 있다는 것을 아무도 말해 주지 않으면 회원은 앱이 고장 난 줄도
 * 모른 채 들고 있는다.
 */
const SLOW_AFTER_MS = 10000;

/** 진단 화면을 여는 횟수. 회원이 실수로 누르지 않을 만큼이면 된다. */
const DIAGNOSTIC_TAPS = 5;

function buildLabel() {
  const build = (typeof __MEMBER_BUILD__ === "undefined" ? null : __MEMBER_BUILD__) || {};
  const version = text(build.version) || "?";
  const commit = text(build.commit);
  return commit ? `v${version} · ${commit}` : `v${version}`;
}

function Shell({ children, footer, onSignOut }) {
  /* 진단은 **Shell 에 있다.** 화면이 "잠시만요…" 에서 멈춰 있을 때도 열려야
     하고, 그때가 바로 필요한 순간이다. 안쪽 화면에 두면 멈춘 동안에는
     그리지 않는다. */
  const [taps, setTaps] = useState(0);
  const [entries, setEntries] = useState(null);

  const tap = () => {
    const next = taps + 1;
    if (next < DIAGNOSTIC_TAPS) { setTaps(next); return; }
    setTaps(0);
    setEntries(readDiagnostics());
  };

  return (
    <div className="shell">
      {/* 작게 위에만. 로그아웃은 마이페이지에 있다 -- 머리줄에 서는 것은 탭이
          없는 화면(불러오기 실패 · 연결 안내 · 준비 중)뿐이다. 거기서 막힌
          사람이 다른 번호로 들어갈 길이 있어야 한다. */}
      <header className="head">
        <b className="mark">{BRAND_MARK}</b>
        {onSignOut ? (
          <button type="button" className="signout" onClick={onSignOut}>로그아웃</button>
        ) : null}
      </header>
      <main className="main">
        {entries ? (
          <Diagnostics entries={entries}
            onClose={() => setEntries(null)}
            onClear={() => { clearDiagnostics(); setEntries([]); }} />
        ) : children}
        {/* 맨 아래다. 다섯 번 누르면 진단이 열린다 -- 대표가 Mac 없이
            원인을 볼 수 있는 유일한 자리다. */}
        <p className="ver" onClick={tap}>{buildLabel()}</p>
      </main>
      {footer}
      <div id="recaptcha" />
    </div>
  );
}

/* ── 번호 인증 ───────────────────────────────────────────────────────── */

function SignIn({ signedIn, deletion = false }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(null);
  /* 무엇을 하는 중인가 -- "send" · "confirm" · null. 보내는 중에 "확인" 이
     "보내는 중…" 이라고 말하지 않게 둘을 가른다. */
  const [busy, setBusy] = useState(null);
  const [busySince, setBusySince] = useState(0);
  const [failure, setFailure] = useState(null);
  /* 요청 중 두 번 누르기를 막는 것은 state 가 아니라 ref 다. setBusy 가 화면에
     반영되기 전에 두 번째 탭이 들어오면 disabled 는 아직 false 다. */
  const inFlight = useRef(false);

  // 마지막 발송 시각. 새로고침해도 기다림이 이어지도록 기기에서 읽어 온다.
  const [sentAt, setSentAt] = useState(() => readCodeSentAt());
  const [now, setNow] = useState(() => Date.now());
  const secondsLeft = resendSecondsLeft(sentAt, now);
  const waiting = secondsLeft > 0;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);
  /* 로그인 도움 (login-help.js). 보내는 중 · 문자를 기다리는 중에는 시계를 돌려 멈춤을 알아챈다. */
  useEffect(() => {
    if (busy !== "send" && !pending) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 2000);
    return () => window.clearInterval(timer);
  }, [busy, pending]);
  const help = loginHelpReason({ busy, busySince, pending: Boolean(pending), sentAt, now, failure });
  const helpReason = help?.reason || "";
  useEffect(() => {
    if (helpReason) recordDiagnostic({ feature: MEMBER_FEATURE.PHONE_SIGN_IN, stage: MEMBER_STAGE.LOGIN_HELP_SHOWN, errorCode: help.code });
  }, [helpReason]); // 띄울 때 한 번 (이유가 바뀔 때만)

  /* 실패는 원본 코드를 남기고 종류별로 말한다 (auth-errors.js). 번호는 남기지
     않는다 -- 진단에 전화번호를 적지 않는다. */
  const fail = (stage, error) => {
    const result = classifyPhoneAuthError(error, { dev: DEV });
    const errorDomain = text(error?.errorDomain) || "firebase_auth";
    console.error("[member/phone_auth]", {
      feature: MEMBER_FEATURE.PHONE_SIGN_IN, stage, errorDomain,
      errorCode: result.code, kind: result.kind, message: text(error?.message),
    });
    recordDiagnostic({
      feature: MEMBER_FEATURE.PHONE_SIGN_IN, stage: MEMBER_STAGE.FAILED,
      errorDomain, errorCode: result.code, message: `${stage}: ${text(error?.message)}`,
    });
    /* 한 번 실패한 reCAPTCHA 로 다시 보내면 같은 이유로 진다. 걷어 두면
       다음 "인증번호 받기" 가 새로 만든다. */
    if (result.resetRecaptcha) resetRecaptcha();
    if (result.restart) { setPending(null); setCode(""); }
    if (stage === "send_code" && ["network", "server_unavailable", "rate_limited"].includes(result.kind)) {
      const at = Date.now();
      writeCodeSentAt(at); setSentAt(at); setNow(at);
    }
    setFailure(result);
  };

  const send = async () => {
    if (inFlight.current || resendSecondsLeft(sentAt, Date.now()) > 0) return;
    inFlight.current = true;
    setBusy("send");
    setBusySince(Date.now());
    setFailure(null);
    try {
      /* 다시 받기다. 앞 시도의 네이티브 리스너를 걷고, 웹이면 이미 소모된
         reCAPTCHA 토큰 대신 새것을 만든다 -- 같은 것으로 보내면 captcha
         검증에서 진다. */
      if (pending) {
        await pending.cancel?.();
        resetRecaptcha();
      }
      /* 앱에서는 문자를 앱이 직접 읽을 수 있다 (Android). 읽으면 칸을
         채워만 두고 **누르는 것은 사람이 한다** -- 저절로 넘어가면 무슨
         일이 일어났는지 본 사람이 없다. */
      const result = await startPhoneSignIn(phone, { onAutoCode: setCode });
      const at = Date.now();
      writeCodeSentAt(at);
      setSentAt(at);
      setNow(at);
      setCode("");
      setPending(result);
      recordDiagnostic({ feature: MEMBER_FEATURE.PHONE_SIGN_IN, stage: MEMBER_STAGE.CODE_SENT });
    } catch (error) {
      fail("send_code", error);
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  const confirm = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy("confirm");
    setFailure(null);
    try {
      await pending.confirm(code);
      await pending.cancel?.();
      // 확인한 시각을 남긴다. 여기서부터 90일이다.
      writeVerifiedAt(new Date());
      /* 새로고침으로 다시 들어간다. 인증 직후의 토큰에 phone_number 가 실려야
         서버가 그것을 믿을 수 있고, 새로 읽는 편이 확실하다. */
      window.location.reload();
    } catch (error) {
      fail("confirm_code", error);
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  return (
    <Shell>
      {deletion ? <div className="stack" style={{ marginBottom: 16 }}>
        <DeleteAccountGuide appName={APP_NAME} />
      </div> : null}
      <section className="card">
        <p className="serif" style={{ fontSize: TYPE.heading, lineHeight: 1.5 }}>
          {signedIn
            ? <>오랜만이에요.<br />번호를 한 번 더 확인할게요.</>
            : <>휴대폰 번호로<br />시작해요</>}
        </p>
        <p className="muted mt" style={{ fontSize: TYPE.caption }}>
          센터에 등록된 번호를 입력해 주세요.
        </p>

        {!pending ? (
          <>
            <input className="field mt" inputMode="tel" autoComplete="tel"
              placeholder="010-0000-0000" value={phone}
              onChange={(event) => setPhone(event.target.value)} />
            <button type="button" className="btn primary mt"
              disabled={Boolean(busy) || !phone || waiting}
              onClick={send}>{busy === "send" ? <Spinner inline label={sendButtonLabel({ busy: true, secondsLeft })} /> : sendButtonLabel({ busy: false, secondsLeft })}</button>
          </>
        ) : (
          <>
            <input className="field mt" inputMode="numeric" autoComplete="one-time-code"
              placeholder="인증번호 6자리" value={code}
              onChange={(event) => setCode(event.target.value)} />
            <button type="button" className="btn primary mt" disabled={Boolean(busy) || !code}
              onClick={confirm}>{busy === "confirm" ? <Spinner inline label="확인하는 중" /> : "확인"}</button>
            {/* 문자가 안 왔을 때. 60초 동안은 남은 초만 보인다. */}
            <button type="button" className="btn mt" disabled={Boolean(busy) || waiting}
              onClick={send}>
              {busy === "send" ? <Spinner inline label="보내는 중" /> : sendButtonLabel({ busy: false, secondsLeft, resend: true })}
            </button>
            {/* 번호를 잘못 넣었을 때 돌아갈 길. */}
            <button type="button" className="btn mt" disabled={Boolean(busy)}
              onClick={() => { setPending(null); setCode(""); setFailure(null); }}>
              번호 다시 입력
            </button>
          </>
        )}

        {waiting ? <p className="muted mt" role="status" style={{ fontSize: TYPE.caption }}>
          인증번호 재요청까지 {secondsLeft}초 남았어요.
          {failure?.kind === "rate_limited" ? " 서버 제한은 더 오래 지속될 수 있어요." : ""}
        </p> : null}
        {/* 코드를 함께 보여준다. 코드 없는 "오류가 발생했습니다" 는 회원도
            센터도 아무것도 할 수 없게 만든다. */}
        {failure ? (
          <p className="note mt" role="alert" style={{ fontSize: TYPE.caption }}>
            {failure.text}
          </p>
        ) : null}
      </section>
      {/* 로그인 도움 -- 문자가 안 오거나 다음 화면으로 못 넘어가면 저절로 뜬다 (login-help.js). */}
      {help ? (
        <section className="card mt" data-login-help={help.reason} aria-live="polite">
          <p style={{ fontSize: TYPE.body, fontWeight: 700 }}>{LOGIN_HELP_COPY[help.reason].title}</p>
          <p className="muted mt" style={{ fontSize: TYPE.caption }}>{LOGIN_HELP_COPY[help.reason].body}</p>
          <a className="btn primary mt" href={LOGIN_HELP_KAKAO_URL} target="_blank" rel="noopener noreferrer"
            onClick={() => recordDiagnostic({ feature: MEMBER_FEATURE.PHONE_SIGN_IN, stage: MEMBER_STAGE.LOGIN_HELP_OPENED, errorCode: help.code })}>
            카카오톡으로 문의하기 <span aria-hidden="true">→</span>
          </a>
          <p className="muted mt" style={{ fontSize: TYPE.caption }}>
            문의 코드 {loginHelpCode(help, { appVersion: typeof __MEMBER_BUILD__ === "undefined" ? "" : String(__MEMBER_BUILD__.version || ""), platform: platformOf() })} -- 이 화면을 캡처해 함께 보내 주세요.
          </p>
        </section>
      ) : null}
    </Shell>
  );
}

/** 기기 칸. 사생활 보호 모드 등에서 접근이 막히면 null -- 화면은 그래도 돈다. */
function deviceBox() {
  try { return globalThis.localStorage || null; } catch (_error) { return null; }
}

/* ── 회원 화면 ───────────────────────────────────────────────────────── */

function Member({ userId, initialTab = "home", pendingPhotoShare = null }) {
  const loadingRef = useRef(false);
  const [state, setState] = useState({ stage: "loading" });
  const [tab, setTab] = useState(initialTab);
  const [sharingEnabled, setSharingEnabled] = useState(false), [requestedShare, setRequestedShare] = useState(null);
  useEffect(() => { let active = true; setSharingEnabled(false); setRequestedShare(null); memberPhotoSharing({ action: 'capability', role: 'member' }).then((r) => { if (active) setSharingEnabled(r.enabled); }).catch(() => {}); return () => { active = false; }; }, [userId]);
  useEffect(() => { if (pendingPhotoShare?.id) { setRequestedShare(pendingPhotoShare.id); setTab('beforeAfter'); } }, [pendingPhotoShare]);
  const [place, setPlace] = useState(0);
  const [slow, setSlow] = useState(false);
  /* 홈의 "선생님이 남긴 비포애프터" 칸 (2026-11-14). 공유가 켜진 계정에서만 목록 수 · 새 기록 수만 읽는다.
     홈으로 돌아올 때마다 다시 읽는다. 실패하면 칸을 그대로 두고(0개) 오류를 띄우지 않는다 -- 비포애프터 탭이 자기 오류를 말한다. */
  const baLink = state.stage === "ready" && Array.isArray(state.places) ? state.places[Math.min(place, Math.max(0, state.places.length - 1))]?.link : null;
  const [beforeAfterSummaryState, setBeforeAfterSummaryState] = useState(null);
  /* 공지 팝업 (2026-11-28). 지점(센터)마다 문서 하나를 한 번 읽는다. 못 읽어도 화면은 그대로 -- 진단에만 남긴다.
     오프라인 사본을 보는 중에는 읽지 않는다. 닫으면 이번 실행 동안 다시 뜨지 않는다. */
  const [memberNotice, setMemberNotice] = useState(null);
  const noticeOrg = baLink?.organizationId || "";
  const noticeScope = `${text(userId)}_${noticeOrg}`;
  const noticeShownRef = useRef(new Set());
  /* 웨이프리 추천 (2026-12-12 지시서 v1.3). 센터 문서 하나를 연결될 때 읽는다. 못 읽거나 · 꺼져 있거나 ·
     이 폰(Android/iOS)의 공식 링크가 없으면 아무것도 그리지 않는다 (= 기본 꺼짐). 오프라인 사본에서는 읽지 않는다.
     X 는 이번 실행 동안만, 다시 보지 않기는 이 폰에 계정별로 -- 대표가 껐다 켜도 지우지 않는다. MY 한 줄은 그대로. */
  const [weighFreeDoc, setWeighFreeDoc] = useState(null);
  const [weighFreeClosed, setWeighFreeClosed] = useState(false);
  const [weighFreeNever, setWeighFreeNever] = useState(() => weighFreeHidden(deviceBox(), userId));
  useEffect(() => { setWeighFreeNever(weighFreeHidden(deviceBox(), userId)); }, [userId]);
  useEffect(() => {
    setWeighFreeDoc(null);
    if (!noticeOrg || state.offlineAt) return undefined;
    let active = true;
    readWeighFreePromo(db, noticeOrg).then((found) => { if (active) setWeighFreeDoc(found); }).catch((error) => {
      if (active) setWeighFreeDoc(null);
      recordDiagnostic({
        feature: MEMBER_FEATURE.WEIGHFREE_PROMO, stage: MEMBER_STAGE.WEIGHFREE_READ,
        errorDomain: "firestore", errorCode: text(error?.code) || "unknown", message: text(error?.message),
      });
    });
    return () => { active = false; };
  }, [noticeOrg, state.offlineAt]);
  const weighFree = weighFreePromoFor(state.offlineAt ? null : weighFreeDoc, platformOf());
  const weighFreeOpened = () => recordDiagnostic({ feature: MEMBER_FEATURE.WEIGHFREE_PROMO, stage: MEMBER_STAGE.WEIGHFREE_OPEN, platform: platformOf() });
  const weighFreeHomeCard = weighFree.show && !weighFreeClosed && !weighFreeNever ? (
    <WeighFreeHomeCard url={weighFree.url} onOpen={weighFreeOpened} onClose={() => setWeighFreeClosed(true)}
      onHideForever={() => { hideWeighFreeForever(deviceBox(), userId); setWeighFreeNever(true); }} />
  ) : null;
  const weighFreeMyRow = weighFree.show ? <WeighFreeMyRow url={weighFree.url} onOpen={weighFreeOpened} /> : null;
  useEffect(() => {
    if (!noticeOrg || state.offlineAt || noticeShownRef.current.has(noticeOrg)) return undefined;
    let active = true;
    readMemberNotice(db, noticeOrg).then((notice) => {
      if (!active) return;
      noticeShownRef.current.add(noticeOrg);
      const storage = typeof localStorage === "undefined" ? null : localStorage;
      if (memberNoticeLive(notice) && !memberNoticeSnoozed(storage, noticeScope, notice)) setMemberNotice(notice);
    }).catch((error) => {
      recordDiagnostic({
        feature: MEMBER_FEATURE.MEMBER_NOTICE, stage: MEMBER_STAGE.NOTICE_READ,
        errorDomain: "firestore", errorCode: text(error?.code) || "unknown", message: text(error?.message),
      });
    });
    return () => { active = false; };
  }, [noticeOrg, noticeScope, state.offlineAt]);
  useEffect(() => {
    if (!sharingEnabled || !baLink?.organizationId || !baLink?.clientId || tab !== "home") { if (!sharingEnabled) setBeforeAfterSummaryState(null); return undefined; }
    let active = true;
    memberPhotoSharing({ action: "memberList", organizationId: baLink.organizationId, clientId: baLink.clientId })
      .then((r) => { if (active) setBeforeAfterSummaryState(beforeAfterSummary(r?.shares)); })
      .catch(() => { if (active) setBeforeAfterSummaryState((old) => old || beforeAfterSummary([])); });
    return () => { active = false; };
  }, [sharingEnabled, baLink?.organizationId, baLink?.clientId, tab]);
  /* 수업 알림 (2026-11-07). 앱에서만 -- 웹은 "앱에서만" 안내로 끝난다. */
  const plugin = useMemo(() => pushPlugin(), []);
  const [push, setPush] = useState(() => ({
    support: plugin ? PUSH_SUPPORT.NATIVE : PUSH_SUPPORT.WEB,
    permission: PUSH_PERMISSION.UNKNOWN, prefs: DEFAULT_PREFS, saving: "", errorCode: "",
  }));
  const recordPush = useCallback((entry) => recordDiagnostic({ feature: MEMBER_FEATURE.PUSH, ...entry }), []);
  /* 수업 상세 (2026-11-07, 수업 취소). 취소한 수업은 서버가 회원 데이터를 다시 만들기
     전(몇 초)에도 목록에서 바로 뺀다 -- 방금 취소한 수업이 그대로 보이면 회원은
     취소가 안 된 줄 안다. */
  const [openLesson, setOpenLesson] = useState(null);
  const [requestedLesson, setRequestedLesson] = useState(null);
  const [cancelledIds, setCancelledIds] = useState(() => new Set());
  /* 수업 후 별점 평가 (2026-11-09). 보냈거나 "다음에" 를 누른 수업 id -- 다시 묻지 않는다. */
  const [ratingSeen, setRatingSeen] = useState(() => new Set(readRatingSeen(deviceBox())));
  const [requestedRating, setRequestedRating] = useState(null);
  /* keep: 보낸 직후 -- 기기에는 적되 "고마워요" 카드는 이번 화면에 그대로 둔다. */
  const markRatingSeen = useCallback((lessonId, { keep = false } = {}) => {
    const next = addRatingSeen(deviceBox(), lessonId);
    if (!keep) {
      setRatingSeen((previous) => new Set([...previous, ...next, text(lessonId)]));
      setRequestedRating(null);
    }
  }, []);

  /* quiet: 앱으로 돌아왔을 때 조용히 다시 읽는다. 화면을 "잠시만요" 로 바꾸지
     않고, 실패하면 보던 것을 그대로 둔다 -- 돌아올 때마다 깜빡이거나 오류를
     띄우면 회원은 앱이 불안하다고 읽는다. */
  const load = useCallback(async ({ quiet = false } = {}) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    if (!quiet) {
      setState({ stage: "loading" });
      setSlow(false);
    }
    try {
      recordDiagnostic({ feature: MEMBER_FEATURE.LINK, stage: MEMBER_STAGE.READ_LINK });
      let link = await readMemberLink(db, userId);
      /* 링크 문서가 없으면 아직 이어지지 않은 계정이다. 이 순간이 첫 로그인이고,
         여기서 서버가 명부에서 이 번호를 찾는다. not_found · taken 으로 남아 있으면
         다시 묻는다 -- 그사이 센터가 등록했을 수 있다 (link-result.js). */
      if (needsLinkCall(link)) {
        recordDiagnostic({ feature: MEMBER_FEATURE.LINK, stage: MEMBER_STAGE.CALL_LINK });
        const result = await linkMemberAccount();
        link = { status: text(result?.status), links: result?.links || [] };
      }
      const screen = linkResultScreen(link.status);
      if (!screen.opensHome) {
        if (!quiet) setState({ stage: "notice", screen });
        return;
      }
      recordDiagnostic({
        feature: MEMBER_FEATURE.READ_VIEW, stage: MEMBER_STAGE.READ_VIEWS,
        message: `${link.links.length}곳`,
      });
      const found = await recoverMemberViews({
        places: await readMemberViews(db, link.links),
        repair: () => linkMemberAccount({ repairOnly: true }),
        read: () => readMemberViews(db, link.links),
      });
      /* 읽은 것을 기기에 남긴다. 다음에 지하에서 열 때 이것을 그린다.
         번호는 들어가지 않는다 -- 사본은 자기 허용 목록을 따로 든다
         (offline-cache.js). */
      for (const item of found) {
        if (item.errorCode) recordDiagnostic({ feature: MEMBER_FEATURE.READ_VIEW, stage: MEMBER_STAGE.FAILED, errorDomain: "member_view", errorCode: item.errorCode });
      }
      writeViewCache(found, new Date());
      setState({ stage: "ready", status: link.status, places: found, offlineAt: null });
    } catch (error) {
      /* 못 읽었다. 그 사람이 알고 싶은 것은 방금 전까지 참이었던 숫자
         하나이고, 그것이 기기에 있다면 "불러오지 못했어요" 로 끝내는 것은
         들고 있는 답을 안 주는 것이다. 다만 **언제 본 것인지 함께**
         말한다 -- 숫자를 믿을지는 회원이 정한다. */
      recordDiagnostic({
        feature: MEMBER_FEATURE.LINK, stage: MEMBER_STAGE.FAILED,
        errorDomain: "firestore", errorCode: text(error?.code) || "unknown",
        message: error?.message,
      });
      if (quiet) return;
      const cached = readViewCache();
      if (cached) {
        recordDiagnostic({ feature: MEMBER_FEATURE.OFFLINE_CACHE, stage: MEMBER_STAGE.CACHE_HIT });
        setState({
          stage: "ready", status: "", places: cached.places, offlineAt: cached.savedAt,
        });
        return;
      }
      setState({ stage: "failed", code: text(error?.code) || "unknown" });
    } finally {
      loadingRef.current = false;
    }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  /* 열거나 돌아올 때 최신 (2026-10-30 결정). 강사가 일정 · 기록을 바꾸면 회원
     데이터는 곧바로 다시 만들어지지만, 이 앱은 한 번 읽는 방식이라 켜 둔 화면은
     모른다. 다른 앱에 갔다 돌아오면 조용히 다시 읽는다 -- 30초 안에 돌아온
     것은 건너뛴다. */
  useEffect(() => {
    let lastRead = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastRead < 30000) return;
      lastRead = Date.now();
      load({ quiet: true });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  /* 알림: 회원 화면이 열리면 한 번 -- 권한을 묻고 토큰을 넘기고 설정을 읽는다.
     묻는 것은 처음 한 번뿐이다(거절하면 OS 가 다시 묻지 않는다). 실패해도 화면은 그대로다. */
  const ready = state.stage === "ready" && !state.offlineAt;
  useEffect(() => {
    if (!ready) return undefined;
    let alive = true;
    (async () => {
      if (plugin) {
        const outcome = await registerDevice({
          plugin, platform: platformOf(), record: recordPush,
          register: ({ token, platform }) => memberPushSettings({ action: "register", token, platform }),
        });
        if (alive) setPush((current) => ({ ...current, permission: outcome.permission, errorCode: outcome.errorCode || "" }));
      }
      try {
        /* 어디서 켰는지 함께 보낸다 -- 대표의 "보니따 앱 설치 현황" 이 이것을 본다(서버가 12시간에 한 번만 적음). */
        const result = await memberPushSettings({
          action: "get", seenPlatform: platformOf() || "web",
          appVersion: typeof __MEMBER_BUILD__ === "undefined" ? "" : String(__MEMBER_BUILD__.version || ""),
        });
        if (alive) setPush((current) => ({ ...current, prefs: normalizePrefs(result?.prefs) }));
      } catch (error) {
        recordPush({ stage: "read_prefs", errorDomain: "functions", errorCode: String(error?.details?.code || error?.code || "unknown"), message: error?.message });
      }
    })();
    return () => { alive = false; };
  }, [ready, plugin, recordPush]);

  /* 수업 전 알림(하루 전 · 3시간 전)으로 들어오면 그 수업 상세를 연다. 지점이 여럿이면 그 센터의 화면으로 옮긴다.
     일정에 없으면(이미 확정 · 취소됨) 홈에 머문다. */
  const loadedPlaces = state.stage === "ready" && Array.isArray(state.places) ? state.places : [];
  const requestedPlaceIndex = requestedLesson ? loadedPlaces.findIndex((item) => item.link?.organizationId === requestedLesson.organizationId
    && (Array.isArray(item.view?.schedule) ? item.view.schedule : []).some((lesson) => text(lesson?.lessonId) === requestedLesson.lessonId)) : -1;
  useEffect(() => {
    if (!requestedLesson || state.stage !== "ready") return;
    if (requestedPlaceIndex < 0) { setRequestedLesson(null); return; }
    const view = loadedPlaces[requestedPlaceIndex]?.view;
    const lesson = (view?.schedule || []).find((item) => text(item?.lessonId) === requestedLesson.lessonId);
    setPlace(requestedPlaceIndex);
    setTab("home");
    if (lesson) setOpenLesson(lesson);
    setRequestedLesson(null);
  }, [requestedLesson, requestedPlaceIndex, state.stage]);

  /* 알림을 누르면 홈(달력)으로. 수업 하나를 여는 화면은 아직 없다. */
  useEffect(() => {
    if (!plugin?.addListener) return undefined;
    let handle = null;
    Promise.resolve(plugin.addListener("notificationActionPerformed", (event) => {
      if (sharedPhotoTarget(event?.notification)) setRequestedShare(sharedPhotoTarget(event.notification));
      setTab(tapTarget(event?.notification));
      const target = ratingTarget(event?.notification);
      setRequestedRating(target ? { ...target, openedAt: Date.now() } : null);
      /* 수업 전 알림 → 그 수업 상세(몸 상태 칸). 일정이 들어오면 아래 effect 가 연다. */
      setRequestedLesson(conditionTarget(event?.notification));
      window.scrollTo?.({ top: 0, behavior: "instant" });
    }))
      .then((value) => { handle = value; }).catch(() => {});
    return () => { handle?.remove?.(); };
  }, [plugin]);

  const savePushPref = useCallback(async (kind, on) => {
    setPush((current) => ({ ...current, saving: kind, errorCode: "", prefs: { ...current.prefs, [kind]: on } }));
    try {
      const result = await memberPushSettings({ action: "save", prefs: { [kind]: on } });
      setPush((current) => ({ ...current, saving: "", prefs: normalizePrefs(result?.prefs) }));
    } catch (error) {
      const code = String(error?.details?.code || error?.code || "unknown");
      recordPush({ stage: "save_prefs", errorDomain: "functions", errorCode: code, message: error?.message });
      /* 못 저장했으면 화면을 원래대로 -- 켜진 것처럼 보이는데 안 오는 것이 더 나쁘다. */
      setPush((current) => ({ ...current, saving: "", errorCode: code, prefs: { ...current.prefs, [kind]: !on } }));
    }
  }, [recordPush]);

  const askPushAgain = useCallback(async () => {
    if (!plugin) return;
    const outcome = await registerDevice({
      plugin, platform: platformOf(), record: recordPush,
      register: ({ token, platform }) => memberPushSettings({ action: "register", token, platform }),
    });
    setPush((current) => ({ ...current, permission: outcome.permission, errorCode: outcome.errorCode || "" }));
  }, [plugin, recordPush]);

  /* 읽기도 영영 안 끝날 수 있다. Firestore 호출에는 시간제한이 없다. */
  useEffect(() => {
    if (state.stage !== "loading") return undefined;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [state.stage]);

  /**
   * 계정을 지운다. 서버가 끝난 뒤에야 기기를 치운다 -- 순서가 반대면
   * 서버가 실패했을 때 이 폰만 비어 있고 계정은 살아 있다.
   *
   * 지운 뒤에는 화면을 되돌리지 않고 통째로 다시 연다. 지워진 계정의
   * 화면이 한 순간이라도 남아 있으면 안 된다.
   */
  const removeAccount = useCallback(async () => {
    /* 알림 토큰부터 뗀다. 계정이 지워진 뒤에는 이 통로를 부를 수 없다. */
    await forgetPushDevice({ plugin, record: recordPush, unregister: ({ token }) => memberPushSettings({ action: "unregister", token }) });
    await deleteMemberAccount();
    forgetDevice();
    await signOutMember({ quiet: true });
    window.location.reload();
  }, [plugin, recordPush]);

  /* 로그아웃 → onAuthStateChanged 가 null → App 이 로그인 화면을 그린다.
     여기서 화면을 직접 옮기지 않는다 -- 상태가 하나여야 어긋나지 않는다. */
  const signOutNow = async () => {
    if (!window.confirm("로그아웃할까요?")) return;
    try {
      /* 이 기기로 다른 사람이 들어올 수 있다 -- 알림 토큰을 먼저 떼어 낸다. 못 떼도
         로그아웃은 막지 않는다 (서버가 다음 발송 때 죽은 토큰을 지운다). */
      await forgetPushDevice({ plugin, record: recordPush, unregister: ({ token }) => memberPushSettings({ action: "unregister", token }) });
      await signOutMember();
      forgetDevice();
    } catch (error) {
      const code = text(error?.code) || "unknown";
      recordDiagnostic({
        feature: MEMBER_FEATURE.SIGN_OUT, stage: MEMBER_STAGE.FAILED,
        errorDomain: "firebase_auth", errorCode: code, message: error?.message,
      });
      window.alert(`로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요. (코드 ${code})`);
    }
  };

  useEffect(() => {
    if (!requestedRating) return;
    const index = (state.places || []).findIndex((item) => item.link.organizationId === requestedRating.organizationId && item.link.clientId === requestedRating.clientId);
    if (index >= 0) setPlace(index);
  }, [requestedRating, state.places]);

  /* 불러오지 못했거나 연결이 안 된 화면에서도 로그아웃은 보인다. 다른 번호로
     들어가야 하는 사람이 갇히지 않게. */
  if (state.stage === "loading") {
    return (
      <Shell onSignOut={signOutNow}>
        {slow
          ? <SlowConnection seconds={Math.round(SLOW_AFTER_MS / 1000)} onRetry={load} />
          : <Loading />}
      </Shell>
    );
  }
  if (state.stage === "failed") {
    return <Shell onSignOut={signOutNow}><LoadFailed code={state.code} onRetry={load} /></Shell>;
  }
  if (state.stage === "notice") {
    return <Shell onSignOut={signOutNow}><LinkNotice screen={state.screen} onRetry={load} /></Shell>;
  }

  const places = Array.isArray(state.places) ? state.places : [];
  const current = places[Math.min(place, Math.max(0, places.length - 1))] || null;

  let body;
  if (!current) body = <NotMigrated />;
  /* 복구 후에도 거절되면 준비 중으로 숨기지 않고 원본 오류를 표시한다. */
  else if (current.errorCode === "permission-denied") body = <LoadFailed code={current.errorCode} onRetry={load} />;
  else if (current.errorCode) body = <LoadFailed code={current.errorCode} onRetry={load} />;
  /* 연결은 됐는데 투영이 아직 없다 -- 트리거가 도는 몇 초다. "조회 실패" 로
     말하면 정상 상태를 고장으로 말하는 것이 된다. */
  else if (!current.view) body = <Preparing onRetry={load} />;
  else if (tab === "beforeAfter" && sharingEnabled) body = <MemberBeforeAfter key={current.link.organizationId + current.link.clientId} scope={current.link} requestedShare={requestedShare} />;
  else if (tab === "beforeAfter") body = <p>비포애프터 공유를 사용할 수 없습니다. 최신 앱과 회원 연결 상태를 확인해 주세요.</p>;
  else if (tab === "records") body = <Records view={current.view} />;
  else if (tab === "mypage") {
    /* 오프라인 사본을 보는 중에는 계정 삭제를 내지 않는다. 누르면 실패할
       뿐이고, 되돌릴 수 없는 버튼이 실패하는 것은 회원을 불안하게 한다. */
    body = <MyPage view={current.view} onSignOut={signOutNow} recommend={weighFreeMyRow}
      onDeleteAccount={state.offlineAt ? undefined : removeAccount}
      push={{
        ...push, guide: permissionGuide(platformOf()),
        onToggle: state.offlineAt ? undefined : savePushPref, onEnable: askPushAgain,
      }} />;
  }
  else {
    const schedule = Array.isArray(current.view.schedule)
      ? current.view.schedule.filter((lesson) => !cancelledIds.has(text(lesson?.lessonId)))
      : current.view.schedule;
    /* 평가 카드는 연결돼 있을 때만 -- 오프라인 사본을 보는 중에는 보낼 수 없다. 카드를 그릴지는
       서버가 정한다 (스위치가 꺼져 있으면 아무것도 그리지 않는다). */
    const requestedHere = requestedRating && requestedRating.organizationId === current.link.organizationId && requestedRating.clientId === current.link.clientId;
    /* 회원이 평가를 껐으면(마이페이지 · 카드의 "앞으로 묻지 않기") 카드를 그리지 않는다. */
    const ratingOff = push.prefs?.[PUSH_KIND.LESSON_RATING] === false;
    const rateLesson = state.offlineAt || ratingOff ? null : requestedHere ? requestedRating : pickRatingCandidate(current.view.history, { skip: ratingSeen });
    body = (
      <div className="stack">
        {rateLesson ? (
          <LessonRatingCard key={`${current.link.organizationId}/${current.link.clientId}/${text(rateLesson.lessonId)}/${requestedHere ? requestedRating.openedAt : "home"}`}
            lesson={rateLesson} place={current.link} api={callMemberRating} onSeen={markRatingSeen}
            onStopAsking={() => savePushPref(PUSH_KIND.LESSON_RATING, false)} />
        ) : null}
        <Home view={{ ...current.view, schedule }} onOpenRecords={() => setTab("records")}
          requestPlace={current.link} requestApi={state.offlineAt ? null : callMemberRequest}
          onOpenLesson={setOpenLesson}
          beforeAfter={sharingEnabled ? beforeAfterSummaryState : null} onOpenBeforeAfter={() => setTab("beforeAfter")}
          promo={weighFreeHomeCard} />
      </div>
    );
  }

  /* 회원 데이터가 없으면 어느 탭이든 "준비 중" 이라 마이페이지의 로그아웃도
     없다. 그때만 머리줄에 둔다. */
  return (
    <Shell footer={<Tabs tab={tab} onPick={setTab} sharingEnabled={sharingEnabled} />} onSignOut={current?.view ? undefined : signOutNow}>
      {/* 오래된 숫자라는 사실이 숫자 위에 있어야 한다. 아래에 두면 잔여를
          보고 화면을 닫은 사람은 읽지 않는다. */}
      {state.offlineAt ? (
        <button type="button" className="stale" onClick={load}>
          {offlineNotice(state.offlineAt)} <span aria-hidden="true">↻</span>
        </button>
      ) : null}
      {/* 여러 지점에 등록된 회원은 지점마다 잔여가 따로다 (확정 7번). */}
      {places.length > 1 ? (
        <div className="chips">
          {places.map((item, index) => (
            <button key={`${item.link.organizationId}/${item.link.clientId}`} type="button"
              className={`chip${index === place ? " on" : ""}`}
              onClick={() => setPlace(index)}>
              {text(item.view?.locationName) || "지점"}
            </button>
          ))}
        </div>
      ) : null}
      {/* 탭을 옮기면 가는 방향에서 화면이 미끄러져 들어온다 (motion.css .member-page). */}
      <div key={tab} className="app-motion-content member-page" data-dir={pageDirection(tab)}>{body}</div>
      {openLesson && current ? (
        <LessonSheet lesson={openLesson} place={current.link} offline={Boolean(state.offlineAt)}
          api={callMemberCancel} conditionApi={callMemberLessonCondition}
          onClose={() => setOpenLesson(null)}
          onCancelled={(lessonId) => {
            setCancelledIds((previous) => new Set([...previous, text(lessonId)]));
            load({ quiet: true });
          }} />
      ) : null}
      {memberNotice ? (
        <MemberNoticePopup notice={memberNotice} onClose={() => setMemberNotice(null)}
          onSnooze={() => {
            snoozeMemberNotice(typeof localStorage === "undefined" ? null : localStorage, noticeScope, memberNotice);
            setMemberNotice(null);
          }} />
      ) : null}
    </Shell>
  );
}

/* 방금 옮긴 탭이 앞 탭의 오른쪽이면 forward, 왼쪽이면 back. 처음 그릴 때와 같은 탭이면 none.
   탭 순서는 아래 Tabs 와 같다 (비포애프터가 없는 계정에서도 순서는 같다). */
const TAB_ORDER = ["home", "records", "beforeAfter", "mypage"];
let lastPageTab = "";
let lastPageDirection = "none";
export function pageDirection(tab) {
  if (lastPageTab && lastPageTab !== tab) lastPageDirection = TAB_ORDER.indexOf(tab) >= TAB_ORDER.indexOf(lastPageTab) ? "forward" : "back";
  lastPageTab = tab;
  return lastPageDirection;
}

function Tabs({ tab, onPick, sharingEnabled = false }) {
  /* 홈 · 수업기록 · 비포애프터 · 마이페이지 (2026-11-15 대표: "비포애프터가 3번째, 마이페이지가 마지막"). */
  const items = sharingEnabled ? TABS.flatMap((item) => item.key === 'mypage' ? [BEFORE_AFTER_TAB, item] : [item]) : TABS;
  return (
    <nav className="tabs" aria-label="주요 메뉴" style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)`, "--member-tab-count": items.length, "--member-tab-index": Math.max(0, items.findIndex((item) => item.key === tab)) }}>
      <span className="tab-indicator" aria-hidden="true" />
      {items.map((item) => (
        <button key={item.key} type="button"
          className={`tab app-motion-tab${tab === item.key ? " on" : ""}`}
          aria-current={tab === item.key ? "page" : undefined}
          onClick={() => onPick(item.key)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={item.path} />
          </svg>
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

export { LINK_RESULT, Member, SignIn, Tabs };
