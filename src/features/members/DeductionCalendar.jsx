import { useEffect, useMemo, useRef, useState } from 'react';
import LoadingWorm from "../ui/LoadingWorm.jsx";
import { WEEKDAYS, dayLabel, deductionsByMember, deductionsFrom, kstParts, monthCalendar, shiftMonth } from './deduction-calendar.js';
import './deduction-calendar.css';

/* 회원 상세 › 차감 달력. 센터 회원권 원장을 읽는다 (deduction-calendar.js 머리말).
   보기만 한다 -- 강사가 새로 누를 것은 달 넘기기뿐이다.
   못 읽으면 "차감 없음" 으로 보이지 않게 코드와 함께 말한다. */
export default function DeductionCalendar({ load, loadKey = '', recordedDates = [], initialState = null, viewerId = '' }) {
  /* load 는 부모가 그릴 때마다 새로 만들어진다 -- 다시 읽는 때는 회원(loadKey)이 바뀔 때뿐. */
  const loadRef = useRef(load);
  loadRef.current = load;
  const [state, setState] = useState(initialState || { loading: true, entries: [], names: {}, failedPassIds: [], errorCode: '' });
  const [month, setMonth] = useState(initialState?.month || kstParts(Date.now()).month);

  useEffect(() => {
    if (initialState || typeof loadRef.current !== 'function') return undefined;
    let alive = true;
    setState((value) => ({ ...value, loading: true, errorCode: '' }));
    Promise.resolve(loadRef.current())
      .then((found) => { if (alive) setState({ loading: false, entries: found?.entries || [], names: found?.names || {}, failedPassIds: found?.failedPassIds || [], errorCode: '' }); })
      .catch((error) => { if (alive) setState({ loading: false, entries: [], names: {}, failedPassIds: [], errorCode: String(error?.code || error?.cause?.code || 'unknown') }); });
    return () => { alive = false; };
  }, [loadKey, initialState]);

  const deductions = useMemo(() => deductionsFrom(state.entries), [state.entries]);
  const calendar = useMemo(() => monthCalendar(deductions, month, { recordedDates }), [deductions, month, recordedDates]);
  const elsewhere = calendar.weeks.flat().filter((cell) => cell?.count && !cell.recorded).length;
  const who = (id) => (id && id === viewerId ? '' : state.names?.[id] || '');

  return <section className="dcal" data-member-section="deduction-calendar" aria-label="차감 달력">
    <div className="dcal-head">
      <h2>차감 달력</h2>
      <div className="dcal-nav">
        <button type="button" aria-label="지난달" onClick={() => setMonth((value) => shiftMonth(value, -1))}>‹</button>
        <strong>{calendar.title}</strong>
        <button type="button" aria-label="다음 달" onClick={() => setMonth((value) => shiftMonth(value, 1))}>›</button>
      </div>
      <b className="dcal-total">{state.loading ? '' : `${calendar.total}회 차감`}</b>
    </div>
    {state.errorCode ? <p className="dcal-note" role="alert">차감 기록을 읽지 못했어요 (코드 {state.errorCode})</p> : null}
    {state.failedPassIds.length ? <p className="dcal-note" role="alert">회원권 {state.failedPassIds.length}개의 기록을 읽지 못해 빠진 날이 있을 수 있어요 (코드 pass_ledger_partial)</p> : null}
    <table className="dcal-grid">
      <thead><tr>{WEEKDAYS.map((day) => <th key={day} scope="col">{day}</th>)}</tr></thead>
      <tbody>{calendar.weeks.map((week, index) => <tr key={index}>{week.map((cell, i) => <td key={i}>
        {cell ? <span className={`dcal-day${cell.count ? ' is-deducted' : ''}${cell.count && !cell.recorded ? ' is-elsewhere' : ''}`}
          aria-label={cell.count ? `${dayLabel(cell.date)} ${cell.count}회 차감` : undefined}>
          {cell.day}{cell.count > 1 ? <i>{cell.count}</i> : null}
        </span> : null}
      </td>)}</tr>)}</tbody>
    </table>
    {state.loading ? <p className="dcal-note" role="status"><LoadingWorm />불러오는 중…</p>
      : calendar.rows.length ? <ul className="dcal-list">{calendar.rows.map((row) => <li key={row.id}>
        <span>{dayLabel(row.date)} {row.time}</span>
        <span>{[who(row.instructorId), row.count > 1 ? `${row.count}회` : '-1'].filter(Boolean).join(' · ')}</span>
      </li>)}</ul>
      : !state.errorCode ? <p className="dcal-note">이 달에 차감된 수업이 없어요.</p> : null}
    {elsewhere > 0 ? <p className="dcal-note">테두리만 있는 날은 차감은 됐지만 이 기기에 수업 기록이 없는 날이에요 -- 다른 기기에서 쓴 기록일 수 있어요.</p> : null}
  </section>;
}

function MonthGrid({ calendar, compact = false }) {
  return <table className={`dcal-grid${compact ? ' is-compact' : ''}`}>
    <thead><tr>{WEEKDAYS.map((day) => <th key={day} scope="col">{day}</th>)}</tr></thead>
    <tbody>{calendar.weeks.map((week, index) => <tr key={index}>{week.map((cell, i) => <td key={i}>
      {cell ? <span className={`dcal-day${cell.count ? ' is-deducted' : ''}`} aria-label={cell.count ? `${dayLabel(cell.date)} ${cell.count}회 차감` : undefined}>
        {cell.day}{cell.count > 1 ? <i>{cell.count}</i> : null}
      </span> : null}
    </td>)}</tr>)}</tbody>
  </table>;
}

/* 내 급여 › 회원별 차감. 그 달 내가 수업해서 차감된 회원을 한 줄씩: 이름 · 횟수 · 날짜. 누르면 그 회원의 달력.
   읽는 것은 내 급여와 같은 원장(본인 차감)이라 따로 읽지 않는다 -- 숫자가 급여의 회차와 어긋날 수 없다. */
export function MemberDeductionBoard({ entries = [], month, nameOf = () => '', loading = false, error = '', initialOpen = '' }) {
  const board = useMemo(() => deductionsByMember(entries, month, nameOf), [entries, month, nameOf]);
  const [open, setOpen] = useState(initialOpen);
  const [, m] = String(month).split('-').map(Number);
  return <section className="dcal" data-member-deduction-board aria-label="회원별 차감">
    <div className="dcal-head">
      <h2>회원별 차감 · {m || ''}월</h2>
      <b className="dcal-total">{loading || error ? '' : `${board.members.length}명 · ${board.total}회`}</b>
    </div>
    {error ? <p className="dcal-note" role="alert">차감 기록을 읽지 못했어요 (코드 {error})</p>
      : loading ? <p className="dcal-note" role="status"><LoadingWorm />불러오는 중…</p>
      : !board.members.length ? <p className="dcal-note">이 달에 차감된 수업이 없어요.</p>
      : <ul className="dcal-members">{board.members.map((member) => {
        const key = member.clientId || 'none';
        const isOpen = open === key;
        return <li key={key}>
          <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? '' : key)}>
            <span className="dcal-who"><strong>{member.name}</strong><b>{member.count}회</b></span>
            <span className="dcal-days">{member.days.map((day) => `${Number(day.date.slice(8))}${day.count > 1 ? `(${day.count})` : ''}`).join(' · ')}일</span>
          </button>
          {isOpen ? <MonthGrid compact calendar={monthCalendar(member.rows, month)} /> : null}
        </li>;
      })}</ul>}
  </section>;
}
