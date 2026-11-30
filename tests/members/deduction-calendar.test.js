/* 2026-11-30 대표: 양산 신수진 강사 -- 폰 · PC 의 "수업 기록" 이 서로 다른 날을 보여 차감이 덜 된 것처럼 읽혔다
   (원장에는 11월 9회가 모두 있었다). "한 달에 달력으로 언제 이 사람이 수업을 진행해서 차감됐는지". */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { dayLabel, deductionsByMember, deductionsFrom, monthCalendar, shiftMonth } from '../../src/features/members/deduction-calendar.js';

const at = (iso) => ({ toMillis: () => Date.parse(iso) });
// 김혜숙 회원 11월 원장과 같은 모양 (수업 시각 KST). 11.23 수업은 11.24 01:37 에 기록됐다.
const entries = [
  { id: 'i1', type: 'issue', delta: 10, occurredAt: at('2026-10-20T10:00:00+09:00') },
  ...['2026-11-02T17:00', '2026-11-03T16:00', '2026-11-10T16:00', '2026-11-13T12:00', '2026-11-16T16:00', '2026-11-16T17:00', '2026-11-17T16:00', '2026-11-23T17:00', '2026-11-24T16:00']
    .map((t, i) => ({ id: `d${i}`, type: 'deduct', delta: -1, instructorId: 'sin', lessonId: `l${i}`, occurredAt: at(`${t}:00+09:00`), createdAt: at('2026-11-24T01:37:00+09:00') })),
  { id: 'd9', type: 'deduct', delta: -1, instructorId: 'sin', occurredAt: at('2026-11-20T10:00:00+09:00') },
  { id: 'd9_correction', type: 'correction', delta: 1, correctsEntryId: 'd9', occurredAt: at('2026-11-21T10:00:00+09:00') },
];

test('deductions: only deduct entries, corrected ones dropped, dated by the lesson time in KST', () => {
  const list = deductionsFrom(entries);
  assert.equal(list.length, 9);
  assert.ok(!list.some((row) => row.id === 'd9'), 'a corrected deduction is not a deduction');
  assert.equal(list[0].date, '2026-11-24');
  assert.equal(list.find((row) => row.id === 'd7').date, '2026-11-23', 'recorded after midnight, still the lesson day');
  // 자정 직전 UTC 경계: KST 로 다음 날이 된다.
  assert.equal(deductionsFrom([{ id: 'x', type: 'deduct', delta: -1, occurredAt: '2026-11-30T15:30:00Z' }])[0].date, '2026-12-01');
});

test('month calendar: Sunday-first weeks, a day with two lessons counts two, days without a record on this device are marked', () => {
  const cal = monthCalendar(deductionsFrom(entries), '2026-11', { recordedDates: ['2026-11-23', '2026-11-10'] });
  assert.equal(cal.title, '2026년 11월');
  assert.equal(cal.total, 9);
  assert.equal(cal.weeks[0][0].date, '2026-11-01', '2026-11-01 is a Sunday');
  const cell = (date) => cal.weeks.flat().find((item) => item?.date === date);
  assert.equal(cell('2026-11-16').count, 2);
  assert.equal(cell('2026-11-23').recorded, true);
  assert.equal(cell('2026-11-24').recorded, false);
  assert.equal(cell('2026-11-05').count, 0);
  assert.equal(monthCalendar(deductionsFrom(entries), '2026-10').total, 0);
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(dayLabel('2026-11-24'), '11.24 (화)');
});

test('the calendar renders the month, the total and each deducted lesson; a read failure shows its code, not "none"', async () => {
  const vite = await createServer({ root: fileURLToPath(new URL('../../', import.meta.url)), configFile: false, plugins: [react()], server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, logLevel: 'silent' });
  try {
    const { default: DeductionCalendar } = await vite.ssrLoadModule('/src/features/members/DeductionCalendar.jsx');
    const html = renderToStaticMarkup(createElement(DeductionCalendar, { recordedDates: ['2026-11-23'], initialState: { loading: false, entries, names: { sin: '신수진' }, failedPassIds: [], errorCode: '', month: '2026-11' } }));
    for (const text of ['차감 달력', '2026년 11월', '9회 차감', '11.24 (화) 16:00', '11.16 (월) 17:00', '신수진']) assert.ok(html.includes(text), text);
    assert.match(html, /aria-label="11\.16 \(월\) 2회 차감"/);
    assert.ok(html.includes('이 기기에 수업 기록이 없는 날'));
    const failed = renderToStaticMarkup(createElement(DeductionCalendar, { initialState: { loading: false, entries: [], names: {}, failedPassIds: [], errorCode: 'permission-denied', month: '2026-11' } }));
    assert.ok(failed.includes('코드 permission-denied'));
    assert.ok(!failed.includes('차감된 수업이 없어요'));
  } finally { await vite.close(); }
});

test('the member detail shows the calendar for centre members, above the device-only lesson history', async () => {
  const app = await readFile(new URL('../../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /<DeductionCalendar load=\{\(\) => loadDeductions\(member\)\}/);
  assert.ok(app.indexOf('<DeductionCalendar') < app.indexOf('data-member-section="lesson-history"'));
  assert.match(app, /loadDeductions=\{organizationRoster && isRosterMember\(member\) && member\.orgClientId/);
});

/* 2026-11-30 대표: "강사가 회원별로 눌러서 확인할 수 있게, 누가 몇 번 했는지 한눈에". */
const mine = [
  ...entries.map((entry) => ({ ...entry, clientId: 'kim' })),
  { id: 'o1', type: 'deduct', delta: -1, clientId: 'kang', occurredAt: at('2026-11-05T19:00:00+09:00') },
  { id: 'o2', type: 'deduct', delta: -1, clientId: 'kang', occurredAt: at('2026-11-12T19:00:00+09:00') },
  { id: 'o3', type: 'deduct', delta: -1, clientId: 'kang', occurredAt: at('2026-10-29T19:00:00+09:00') },
];
const names = { kim: '김혜숙', kang: '강미영' };

test('by member: who and how many this month, most first, days listed; other months and corrected ones left out', () => {
  const board = deductionsByMember(mine, '2026-11', (id) => names[id]);
  assert.equal(board.total, 11);
  assert.deepEqual(board.members.map((m) => [m.name, m.count]), [['김혜숙', 9], ['강미영', 2]]);
  assert.deepEqual(board.members[0].days.find((d) => d.date === '2026-11-16'), { date: '2026-11-16', count: 2 });
  assert.equal(deductionsByMember(mine, '2026-10', (id) => names[id]).members[0].name, '강미영');
  assert.equal(deductionsByMember([{ id: 'z', type: 'deduct', delta: -1, clientId: 'gone', occurredAt: at('2026-11-02T10:00:00+09:00') }], '2026-11').members[0].name, '이름 없는 회원');
});

test('the board shows every member in one glance and opens a calendar when tapped; it sits in 내 급여 on the same ledger', async () => {
  const vite = await createServer({ root: fileURLToPath(new URL('../../', import.meta.url)), configFile: false, plugins: [react()], server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, logLevel: 'silent' });
  try {
    const { MemberDeductionBoard } = await vite.ssrLoadModule('/src/features/members/DeductionCalendar.jsx');
    const closed = renderToStaticMarkup(createElement(MemberDeductionBoard, { entries: mine, month: '2026-11', nameOf: (id) => names[id] }));
    for (const text of ['회원별 차감 · 11월', '2명 · 11회', '김혜숙', '9회', '2 · 3 · 10 · 13 · 16(2) · 17 · 23 · 24일', '강미영', '5 · 12일']) assert.ok(closed.includes(text), text);
    assert.ok(!closed.includes('<table'), 'closed rows show no calendar');
    const opened = renderToStaticMarkup(createElement(MemberDeductionBoard, { entries: mine, month: '2026-11', nameOf: (id) => names[id], initialOpen: 'kim' }));
    assert.match(opened, /aria-expanded="true"/);
    assert.match(opened, /aria-label="11\.16 \(월\) 2회 차감"/);
    const failed = renderToStaticMarkup(createElement(MemberDeductionBoard, { entries: [], month: '2026-11', error: 'permission-denied' }));
    assert.ok(failed.includes('코드 permission-denied') && !failed.includes('차감된 수업이 없어요'));
  } finally { await vite.close(); }
  const app = await readFile(new URL('../../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /<MemberDeductionBoard entries=\{pay\?\.entries \|\| \[\]\} month=\{month\} nameOf=\{clientNameOf\}/);
});
