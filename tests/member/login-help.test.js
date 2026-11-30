/* 2026-11-30 대표: "문자가 오지 않거나 다음 화면이 넘어가지 않으면 자동으로 내가 임의로 연결할 수 있게
   연락할 수 있게 -- 카카오톡으로 문의하기". */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LOGIN_HELP_COPY, LOGIN_HELP_KAKAO_URL, LOGIN_HELP_REASON, NO_SMS_MS, SEND_STUCK_MS, loginHelpCode, loginHelpReason } from '../../member/src/login-help.js';

const t0 = Date.parse('2026-11-30T12:00:00+09:00');

test('help shows by itself: stuck sending, no SMS after a minute, or any failure', () => {
  assert.equal(loginHelpReason({ now: t0 }), null, 'nothing happening, nothing shown');
  assert.equal(loginHelpReason({ busy: 'send', busySince: t0, now: t0 + SEND_STUCK_MS - 1 }), null);
  assert.equal(loginHelpReason({ busy: 'send', busySince: t0, now: t0 + SEND_STUCK_MS }).reason, LOGIN_HELP_REASON.SEND_STUCK);
  assert.equal(loginHelpReason({ pending: true, sentAt: t0, now: t0 + NO_SMS_MS - 1 }), null);
  assert.deepEqual(loginHelpReason({ pending: true, sentAt: t0, now: t0 + NO_SMS_MS }), { reason: 'no_sms', code: 'no_sms' });
  assert.equal(loginHelpReason({ pending: true, busy: 'confirm', sentAt: t0, now: t0 + NO_SMS_MS * 2 }), null, 'not while confirming');
  assert.deepEqual(loginHelpReason({ failure: { kind: 'security_check', code: 'auth/captcha-check-failed' }, now: t0 }), { reason: 'failed', code: 'auth/captcha-check-failed' });
  assert.equal(loginHelpReason({ failure: { kind: 'unknown' }, now: t0 }).code, 'unknown', 'a failure always carries a code');
});

test('every reason has words, and the code the member sends has no phone or name', () => {
  for (const reason of Object.values(LOGIN_HELP_REASON)) assert.ok(LOGIN_HELP_COPY[reason]?.title && LOGIN_HELP_COPY[reason]?.body, reason);
  assert.equal(loginHelpCode({ code: 'no_sms' }, { appVersion: '1.1.8', platform: 'ios' }), 'no_sms · 1.1.8 · ios');
});

test('the KakaoTalk link is the same centre open chat as 의견 보내기, with nothing appended', async () => {
  const screens = await readFile(new URL('../../member/src/screens.jsx', import.meta.url), 'utf8');
  assert.match(screens, new RegExp(`FEEDBACK_KAKAO_URL = "${LOGIN_HELP_KAKAO_URL.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"`));
  assert.doesNotMatch(LOGIN_HELP_KAKAO_URL, /[?#]/);
});

test('the sign-in screen draws the help card and logs when it is shown and tapped', async () => {
  const app = await readFile(new URL('../../member/src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /const help = loginHelpReason\(\{ busy, busySince, pending: Boolean\(pending\), sentAt, now, failure \}\);/);
  assert.match(app, /data-login-help=\{help\.reason\}/);
  assert.match(app, /href=\{LOGIN_HELP_KAKAO_URL\}/);
  assert.match(app, /카카오톡으로 문의하기/);
  assert.match(app, /MEMBER_STAGE\.LOGIN_HELP_SHOWN/);
  assert.match(app, /MEMBER_STAGE\.LOGIN_HELP_OPENED/);
});
