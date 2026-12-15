/** Half-open interval: use resumes exactly at holdUntil. No balance is consumed. */
export function holdTime(value) {
  if (!value) return NaN;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  if (typeof value === "object" && Number.isFinite(value.seconds)) return value.seconds * 1000;
  return new Date(value).getTime();
}

export function isPassHeld(pass, at = new Date()) {
  const time = holdTime(at);
  return holdTime(pass?.holdFrom) <= time && time < holdTime(pass?.holdUntil);
}

/**
 * 그 수업이 홀딩 기간 안에 있었는가. 차감을 막는 기준은 **수업 시각**이다.
 *
 * 지금 홀딩 중이어도 홀딩을 걸기 전에 한 수업은 차감한다 (2026-11-14 대표).
 * 지금 시각으로 막으면 그 수업은 홀딩 동안 확정할 수 없고, 홀딩이 풀리면
 * 7일 차감 기한이 지나 화면에서는 영영 확정할 수 없다.
 * 규칙(firestore.foundation.rules 의 ledger deduct)도 occurredAt 으로 같은 선을 긋는다.
 * 수업 시각을 읽지 못하면 지금으로 본다.
 */
export function holdBlocksLesson(pass, lessonAt, now = new Date()) {
  return isPassHeld(pass, Number.isFinite(holdTime(lessonAt)) ? lessonAt : now);
}

const fail = (code) => { throw Object.assign(new Error(code), { code }); };

const DAY_MS = 86400000;
const KST_MS = 9 * 3600000;
export const HOLD_MAX_DAYS = 365;

/** 그 시각이 속한 한국 날짜의 0시. */
export const releaseDayStart = (at) => Math.floor((at + KST_MS) / DAY_MS) * DAY_MS - KST_MS;

/**
 * "이 날까지 멈춤" (2026-11-30 대표: 회원이 원하는 날짜가 있다 -- "27년 2월까지 홀딩").
 *
 * until 은 멈추는 **마지막 날** (한국 날짜 "YYYY-MM-DD"). 오늘부터 그 날까지가
 * 홀딩이고, 다음 날 0시(한국)에 다시 쓸 수 있다. 오늘도 멈춘 날로 센다 --
 * 만료일은 그 날수만큼 뒤로 간다.
 *
 * 맞지 않으면 null. 화면과 서버가 같은 함수로 센다.
 *
 * @param {string} until @param {Date|number} now
 * @returns {{ days: number, holdUntil: Date } | null}
 */
export function holdThrough(until, now = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(until || "").trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const untilUtc = Date.UTC(y, m - 1, d);
  const check = new Date(untilUtc);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  const at = holdTime(now);
  if (!Number.isFinite(at)) return null;
  const today = Math.floor((at + KST_MS) / DAY_MS);
  const days = untilUtc / DAY_MS - today + 1;
  if (!Number.isInteger(days) || days < 1 || days > HOLD_MAX_DAYS) return null;
  return { days, holdUntil: new Date(untilUtc + DAY_MS - KST_MS) };
}

export function planPassHold(pass, input, now = new Date()) {
  const at = holdTime(now);
  const expiry = holdTime(pass?.expiresAt);
  if (pass?.status !== "active" || !(pass.remainingCount > 0)) fail("hold_pass_unusable");
  if (!Number.isFinite(expiry)) fail("no_previous_expiry");
  if (input.action === "hold" && expiry < at) fail("hold_pass_unusable");
  const reason = String(input?.reason || "").trim();
  if (!reason || reason.length > 200) fail("hold_reason_required");
  if (input.action === "release") {
    if (!isPassHeld(pass, now)) fail("hold_not_active");
    /* 해제한 날은 0시(한국)부터 다시 쓴다 (2026-12-14 지민 팀장: "오늘 홀딩 풀린 분들은 오늘 수업을 못 넣을까요"). 해제한 시각부터 풀면
       그 날 해제 전 시각의 수업(오전 수업)이 홀딩으로 막혔다 -- 규칙도 수업 시각으로 같은 선을 긋는다. 홀딩을 건 날 바로 풀면
       시작 시각(holdFrom)에서 끝나 홀딩이 없던 것과 같다. 만료일은 쓰지 않은 부분(오늘 포함)만큼 되돌린다. */
    const from = holdTime(pass.holdFrom);
    const dayStart = releaseDayStart(at);
    return {
      holdFrom: new Date(from), holdUntil: new Date(Math.max(from, dayStart)),
      /* 홀딩은 하루 단위로 늘렸으니 되돌림도 **날수**로 -- 오늘부터 남은 날(오늘 포함)만큼. 시각으로 빼면 만료가 새벽 · 오후 같은
         어중간한 시각이 되어 그 날 수업이 잘렸다 (2026-12-14, 일수로 건 옛 홀딩: 1/13 23:59 → 1/13 04:02). 건 날 바로 풀면 늘린 날수가 다 돌아간다. */
      expiresAt: new Date(expiry - Math.max(0, Math.floor((holdTime(pass.holdUntil) - dayStart) / DAY_MS)) * DAY_MS),
      reason: `홀딩 해제 · ${reason}`.slice(0, 200),
    };
  }
  if (input.action !== "hold") fail("hold_action_invalid");
  if (isPassHeld(pass, now)) fail("hold_already_active");
  /* 날짜로 받은 홀딩. 그 날 다음 0시에 풀린다. 날수(days)만 보내는 옛 앱은
     아래 길로 간다. */
  if (input.until !== undefined && input.until !== null && input.until !== "") {
    const through = holdThrough(input.until, now);
    if (!through) fail("hold_until_invalid");
    return {
      holdFrom: new Date(at), holdUntil: through.holdUntil,
      expiresAt: new Date(expiry + through.days * DAY_MS),
      reason: `홀딩 ${through.days}일 (${String(input.until).trim()}까지) · ${reason}`.slice(0, 200),
    };
  }
  const days = Number(input.days);
  if (!Number.isInteger(days) || days < 1 || days > 365) fail("hold_days_invalid");
  return {
    holdFrom: new Date(at), holdUntil: new Date(at + days * 86400000),
    expiresAt: new Date(expiry + days * 86400000), reason: `홀딩 ${days}일 · ${reason}`.slice(0, 200),
  };
}
