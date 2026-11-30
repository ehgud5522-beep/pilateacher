/* 회원 상세 › 한 달 차감 달력 (2026-11-30 대표: "강사들이 한 달에 달력으로 언제 이 사람이 수업을 진행해서
   차감됐는지 확인할 수 있는 게 필요").

   왜: 회원 상세의 "수업 기록" 은 **그 기기에서 쓴 기록**으로 만든다. 폰 · PC 를 오가며 쓴 강사에게는
   기기마다 다른 날짜가 보이고, 그것이 "차감이 덜 됐다" 로 읽혔다(양산 신수진 강사 · 김혜숙 회원, 원장에는
   11월 9회가 모두 있었다). 이 달력은 기기 기록이 아니라 **센터 회원권 원장**을 읽는다 -- 어느 기기에서
   열어도 같은 날이 찍힌다.

   차감 = type "deduct" 이고 보정(correction)으로 되돌려지지 않은 항목. 날짜는 수업 시각(occurredAt)의
   한국 날짜다 -- 밤에 몰아 입력해도 수업한 날에 찍힌다. */

const KST_MS = 9 * 3600 * 1000;
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
const text = (value) => String(value ?? '').trim();
const pad = (n) => String(n).padStart(2, '0');

function millis(value) {
  if (!value) return NaN;
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  if (value instanceof Date) return value.getTime();
  return Date.parse(value);
}

/** ms → 한국 시각의 { date: 'YYYY-MM-DD', time: 'HH:MM', month: 'YYYY-MM' } */
export function kstParts(ms) {
  const d = new Date(ms + KST_MS);
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return { date, time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`, month: date.slice(0, 7) };
}

/**
 * 원장 → 차감 목록 (보정된 것 빼고, 최근 것부터).
 * @param {Array<any>} entries loadClientPassHistory().entries
 */
export function deductionsFrom(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const corrected = new Set(list.filter((e) => text(e?.type) === 'correction').map((e) => text(e?.correctsEntryId)).filter(Boolean));
  return list
    .filter((e) => text(e?.type) === 'deduct' && !corrected.has(text(e?.id)))
    .map((e) => {
      const ms = millis(e.occurredAt || e.createdAt);
      if (!Number.isFinite(ms)) return null;
      return { id: text(e.id), lessonId: text(e.lessonId), instructorId: text(e.instructorId), count: Math.abs(Number(e.delta) || 1), ms, ...kstParts(ms) };
    })
    .filter(Boolean)
    .sort((a, b) => b.ms - a.ms);
}

/** 'YYYY-MM' 에서 n 달 옮긴 'YYYY-MM'. */
export function shiftMonth(month, n) {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + n;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/**
 * 한 달 달력. 일요일 시작, 주마다 7칸 (앞뒤 빈칸은 null).
 * @returns {{ month: string, title: string, total: number, weeks: Array<Array<null | { date: string, day: number, count: number, recorded: boolean }>>, rows: Array<any> }}
 */
export function monthCalendar(deductions, month, { recordedDates = [] } = {}) {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const rows = (deductions || []).filter((item) => item.month === month);
  const byDate = new Map();
  for (const row of rows) byDate.set(row.date, (byDate.get(row.date) || 0) + row.count);
  const recorded = new Set(recordedDates);
  const cells = Array.from({ length: first }, () => null);
  for (let day = 1; day <= days; day += 1) {
    const date = `${month}-${pad(day)}`;
    cells.push({ date, day, count: byDate.get(date) || 0, recorded: recorded.has(date) });
  }
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { month, title: `${y}년 ${m}월`, total: rows.reduce((sum, row) => sum + row.count, 0), weeks, rows };
}

/** '2026-11-24' → '11.24 (화)' */
export function dayLabel(date) {
  const [y, m, d] = date.split('-').map(Number);
  return `${m}.${pad(d)} (${WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}

export const WEEKDAYS = WEEKDAY;

/**
 * 한 달 차감을 회원별로 (2026-11-30 대표: "강사가 회원별로 눌러서 확인할 수 있게, 누가 몇 번 했는지 한눈에").
 * 강사 본인의 그 달 원장(내 급여가 읽는 것과 같은 줄)에서 만든다. 많이 한 회원부터, 같으면 이름순.
 * @returns {{ total: number, members: Array<{ clientId: string, name: string, count: number, days: Array<{ date: string, count: number }>, rows: Array<any> }> }}
 */
export function deductionsByMember(entries, month, nameOf = () => '') {
  const rows = deductionsFrom(entries).filter((row) => row.month === month);
  const source = new Map((Array.isArray(entries) ? entries : []).map((entry) => [text(entry?.id), text(entry?.clientId)]));
  const byClient = new Map();
  for (const row of rows) {
    const clientId = source.get(row.id) || '';
    if (!byClient.has(clientId)) byClient.set(clientId, { clientId, name: text(nameOf(clientId)) || '이름 없는 회원', count: 0, rows: [] });
    const member = byClient.get(clientId);
    member.count += row.count;
    member.rows.push(row);
  }
  const members = [...byClient.values()].map((member) => {
    const days = new Map();
    for (const row of member.rows) days.set(row.date, (days.get(row.date) || 0) + row.count);
    return { ...member, days: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count })) };
  }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
  return { total: rows.reduce((sum, row) => sum + row.count, 0), members };
}
