/* 로그인 도움 (2026-11-30 대표: "문자가 오지 않거나 다음 화면이 넘어가지 않으면 자동으로 내가 임의로 연결할 수 있게
   연락할 수 있게 -- 카카오톡으로 문의하기").

   보니따 로그인은 문자 인증 하나뿐이다. 문자가 통신사에서 막히거나(해외 발신 차단 · 스팸 차단), 아이폰 보안 확인 창이
   하얗게 멈추면 회원은 할 수 있는 것이 없었다. 그때 센터 카카오톡으로 이어 주고, 화면에 문의 코드를 보여 센터가
   무엇이 막혔는지 알게 한다. 센터는 Firebase 테스트 번호 등으로 대신 연결할 수 있다(docs/handoff.md).

   언제 띄우나 -- 회원이 누르지 않아도 저절로:
   - send_stuck: "인증번호 받기" 를 누르고 SEND_STUCK_MS 동안 답이 없다 (보안 확인 창이 멈춘 경우)
   - no_sms:     인증번호를 보냈다는데 NO_SMS_MS 가 지나도 확인을 못 했다
   - failed:     보내기 · 확인이 실패했다 (사용자 취소는 오류가 아니다 -- 띄우지 않는다)

   링크에 회원 정보를 붙이지 않는다. 번호 · 이름은 회원이 채팅에서 직접 적는다. */
/* 마이페이지 "의견 보내기" 와 같은 센터 오픈채팅 (screens.jsx FEEDBACK_KAKAO_URL -- 테스트가 같은지 본다). */
export const LOGIN_HELP_KAKAO_URL = "https://open.kakao.com/o/sBfqlBTh";
export const SEND_STUCK_MS = 20_000;
export const NO_SMS_MS = 60_000;

export const LOGIN_HELP_REASON = Object.freeze({ SEND_STUCK: "send_stuck", NO_SMS: "no_sms", FAILED: "failed" });

const text = (value) => String(value ?? "").trim();

/**
 * @param {{ busy?: string|null, busySince?: number, pending?: boolean, sentAt?: number, now?: number, failure?: { kind?: string, code?: string }|null }} state
 * @returns {null | { reason: string, code: string }}
 */
export function loginHelpReason({ busy = null, busySince = 0, pending = false, sentAt = 0, now = Date.now(), failure = null } = {}) {
  if (failure && text(failure.kind) !== "cancelled") return { reason: LOGIN_HELP_REASON.FAILED, code: text(failure.code) || "unknown" };
  if (busy === "send" && busySince && now - busySince >= SEND_STUCK_MS) return { reason: LOGIN_HELP_REASON.SEND_STUCK, code: "send_stuck" };
  if (pending && !busy && sentAt && now - sentAt >= NO_SMS_MS) return { reason: LOGIN_HELP_REASON.NO_SMS, code: "no_sms" };
  return null;
}

export const LOGIN_HELP_COPY = Object.freeze({
  send_stuck: { title: "다음 화면으로 넘어가지 않나요?", body: "센터에 카카오톡으로 알려 주시면 연결을 도와드려요." },
  no_sms: { title: "인증 문자가 오지 않나요?", body: "스팸 문자함도 확인해 주세요. 그래도 없으면 센터에 카카오톡으로 알려 주시면 연결을 도와드려요." },
  failed: { title: "로그인이 안 되나요?", body: "센터에 카카오톡으로 알려 주시면 연결을 도와드려요." },
});

/** 회원이 채팅에 함께 보낼 짧은 코드. 번호 · 이름은 넣지 않는다. */
export function loginHelpCode(help, { appVersion = "", platform = "" } = {}) {
  return [text(help?.code), text(appVersion), text(platform)].filter(Boolean).join(" · ");
}
