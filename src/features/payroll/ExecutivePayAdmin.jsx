/**
 * 간부 인센 입력 (2026-12-04 대표 결정, functions/shared/executive-pay.mjs). 대표 · 총괄만.
 *
 * 지점마다 한 달 한 장: 실매출 · 지점 목표 · 그룹재등록 · 내부 PT, 그리고 **그 지점 간부를 대표가 고른다**
 * (소속 지점으로 정하지 않는다 -- 주은은 수업은 토월, 관리는 대방이라 대방에서 부원장 인센).
 *   점장 = (그룹재등록 + 내부 PT) × 1% · 부원장 = 실매출 × 1% · 팀장 = 20만 · 메인 보너스 = 사람 · 금액 직접 추가.
 * 저장하면 급여 집계의 그 지점 명세 "간부 인센" 에 들어가고 3.3% 가 같이 잡힌다. 급여 확정된 달은 못 바꾼다 (규칙).
 */
import { useEffect, useMemo, useState } from "react";
import LoadingWorm from "../ui/LoadingWorm.jsx";
import { EXECUTIVE_BONUS_MAX_ROWS, EXECUTIVE_TEAM_LEADS_MAX, achievementOf, executiveLinesOfBranch } from "../../../functions/shared/executive-pay.mjs";
import { readExecutiveMonth, saveExecutiveMonth } from "../../data/repositories/executive-pay-repository.js";
import { readPayMonth } from "../../data/repositories/pay-statement-repository.js";
import { listMemberships } from "../../data/repositories/instructor-repository.js";
import { listLocations } from "../../data/repositories/location-repository.js";
import { currentMonth } from "../../data/repositories/payroll-repository.js";
import { initialPayMonth, rememberPayMonth } from "./pay-month.js";
import { payPeriodLabel } from "./pay-statement.js";
import { monthTitle, shiftMonthKey } from "../schedule/GroupPayrollAdmin.jsx";
import {
  amountOfInput, branchCandidates, carryDesignations, deputyCandidates, draftFromDoc, emptyExecutiveBranch, executiveCandidates, executiveSummary, inputOfAmount,
  loadExecutiveDraft, storeExecutiveDraft,
} from "./executive-pay-view.js";

const won = (value) => `${Math.round(Number(value) || 0).toLocaleString("ko-KR")}원`;
const inputClass = "min-w-0 w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-2 py-2 text-sm";
const panelClass = "space-y-3 rounded-xl border border-[var(--line)] bg-[var(--card)] p-3";
const storage = () => (typeof window !== "undefined" ? window.localStorage : null);

function AmountField({ label, value, onChange, disabled, field }) {
  return (
    <label className="block text-xs font-bold" style={{ color: "var(--ink2)" }}>
      {label}
      <input className={`${inputClass} mt-1 text-right tabular-nums`} inputMode="numeric" disabled={disabled} data-executive-field={field}
        value={inputOfAmount(value)} placeholder="0" onChange={(event) => onChange(amountOfInput(event.target.value))} />
    </label>
  );
}

function PersonSelect({ value, people, onChange, disabled, empty = "없음", field, nameOf = (id) => id, otherLabel = "다른 지점" }) {
  return (
    <select className={inputClass} value={value || ""} disabled={disabled} data-executive-field={field} onChange={(event) => onChange(event.target.value)}>
      <option value="">{empty}</option>
      {people.map((person) => <option key={person.userId} value={person.userId}>{person.displayName || person.userId}</option>)}
      {value && !people.some((person) => person.userId === value) ? <option value={value}>{nameOf(value)} ({otherLabel})</option> : null}
    </select>
  );
}

function BranchCard({ location, branch, people, deputies, nameOf, onChange, disabled }) {
  const set = (field) => (value) => onChange({ ...branch, [field]: value });
  const achievement = achievementOf(branch);
  const lines = executiveLinesOfBranch(location.id, branch);
  const total = lines.reduce((sum, line) => sum + line.amount, 0);
  const teamLeads = branch.teamLeadIds || [];
  const bonuses = branch.bonuses || [];
  const setBonus = (index, patch) => set("bonuses")(bonuses.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <section className={panelClass} data-executive-branch={location.id}>
      <div className="flex items-center justify-between">
        <p className="font-extrabold" style={{ color: "var(--ink)" }}>{location.name || location.id}</p>
        <p className="text-xs font-bold tabular-nums" style={{ color: "var(--ink2)" }} data-executive-achievement>
          {achievement == null ? "목표 없음" : `달성 ${(achievement * 100).toFixed(1)}%`}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <AmountField label="실매출" value={branch.sales} onChange={set("sales")} disabled={disabled} field="sales" />
        <AmountField label="지점 목표" value={branch.target} onChange={set("target")} disabled={disabled} field="target" />
        <AmountField label="그룹재등록" value={branch.groupRenewal} onChange={set("groupRenewal")} disabled={disabled} field="groupRenewal" />
        <AmountField label="내부 PT" value={branch.internalPt} onChange={set("internalPt")} disabled={disabled} field="internalPt" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-bold" style={{ color: "var(--ink2)" }}>점장 <span style={{ fontWeight: 400 }}>(그룹재등록+내부PT)×1%</span>
          <div className="mt-1"><PersonSelect value={branch.managerId} people={people} nameOf={nameOf} onChange={set("managerId")} disabled={disabled} field="managerId" /></div>
        </label>
        <label className="block text-xs font-bold" style={{ color: "var(--ink2)" }}>부원장 <span style={{ fontWeight: 400 }}>실매출×1% · 전 지점</span>
          <div className="mt-1"><PersonSelect value={branch.deputyId} people={deputies} nameOf={nameOf} otherLabel="부원장 표시 없음" onChange={set("deputyId")} disabled={disabled} field="deputyId" /></div>
        </label>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-bold" style={{ color: "var(--ink2)" }}>팀장 <span style={{ fontWeight: 400 }}>한 달 20만 원</span></p>
        <div className="flex flex-wrap gap-1.5">
          {teamLeads.map((teamLeadId) => (
            <button key={teamLeadId} type="button" disabled={disabled} data-executive-team-lead={teamLeadId}
              onClick={() => set("teamLeadIds")(teamLeads.filter((item) => item !== teamLeadId))}
              className="min-h-8 rounded-full px-3 text-xs font-bold disabled:opacity-50" style={{ backgroundColor: "var(--canvas)", color: "var(--ink)" }}>
              {nameOf(teamLeadId)} ✕
            </button>
          ))}
        </div>
        {teamLeads.length < EXECUTIVE_TEAM_LEADS_MAX ? (
          <PersonSelect value="" people={people.filter((person) => !teamLeads.includes(person.userId))} empty="+ 팀장 추가" disabled={disabled} field="addTeamLead"
            onChange={(value) => { if (value) set("teamLeadIds")([...teamLeads, value]); }} />
        ) : null}
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-bold" style={{ color: "var(--ink2)" }}>메인 보너스 <span style={{ fontWeight: 400 }}>사람 · 금액 직접</span></p>
        {bonuses.map((row, index) => (
          <div key={index} className="grid grid-cols-[1fr_7rem_auto] gap-1.5" data-executive-bonus={index}>
            <PersonSelect value={row.instructorId} people={people} nameOf={nameOf} empty="사람 고르기" disabled={disabled} field="bonusPerson" onChange={(value) => setBonus(index, { instructorId: value })} />
            <input className={`${inputClass} text-right tabular-nums`} inputMode="numeric" placeholder="금액" disabled={disabled} data-executive-field="bonusAmount"
              value={inputOfAmount(row.amount)} onChange={(event) => setBonus(index, { amount: amountOfInput(event.target.value) })} />
            <button type="button" disabled={disabled} aria-label="메인 보너스 줄 지우기" className="px-2 text-sm font-bold disabled:opacity-40" style={{ color: "var(--warn)" }}
              onClick={() => set("bonuses")(bonuses.filter((_, at) => at !== index))}>✕</button>
            <input className={`${inputClass} col-span-3`} placeholder="메모 (선택)" maxLength={60} disabled={disabled} data-executive-field="bonusNote"
              value={row.note || ""} onChange={(event) => setBonus(index, { note: event.target.value })} />
          </div>
        ))}
        {bonuses.length < EXECUTIVE_BONUS_MAX_ROWS ? (
          <button type="button" disabled={disabled} data-executive-add-bonus className="min-h-9 w-full rounded-lg text-xs font-bold disabled:opacity-50"
            style={{ backgroundColor: "var(--canvas)", color: "var(--ink2)" }}
            onClick={() => set("bonuses")([...bonuses, { instructorId: "", amount: 0, note: "" }])}>+ 메인 보너스 추가</button>
        ) : null}
      </div>
      <div className="space-y-0.5 border-t border-[var(--line)] pt-2 text-xs" data-executive-lines>
        {lines.length ? lines.map((line, index) => (
          <p key={index} className="flex justify-between gap-2" style={{ color: "var(--ink2)" }}>
            <span className="min-w-0 truncate">{nameOf(line.instructorId)} · {line.label} <span style={{ opacity: 0.7 }}>{line.note}</span></span>
            <span className="shrink-0 tabular-nums font-bold" style={{ color: "var(--ink)" }}>{won(line.amount)}</span>
          </p>
        )) : <p style={{ color: "var(--ink2)" }}>아직 줄이 없어요.</p>}
        <p className="flex justify-between pt-1 font-extrabold" style={{ color: "var(--ink)" }}><span>이 지점 간부 인센</span><span className="tabular-nums" data-executive-branch-total>{won(total)}</span></p>
      </div>
    </section>
  );
}

export default function ExecutivePayAdmin({ organization, locationStore, instructorStore, currentUserId = "" }) {
  const organizationId = organization?.organizationId || "";
  const [month, setMonthState] = useState(() => initialPayMonth(new Date()));
  const setMonth = (next) => { rememberPayMonth(next); setMonthState(next); };
  const [directory, setDirectory] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [record, setRecord] = useState(undefined);
  const [closed, setClosed] = useState(false);
  const [draft, setDraft] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([listLocations(organizationId, { store: locationStore }), listMemberships(organizationId, { store: instructorStore })])
      .then(([locations, members]) => { if (active) setDirectory({ locations, members }); })
      .catch(() => { if (active) setLoadError("지점과 강사 목록을 불러오지 못했습니다."); });
    return () => { active = false; };
  }, [organizationId, locationStore, instructorStore, retry]);

  useEffect(() => {
    let active = true;
    setRecord(undefined); setDraft(null); setDirty(false); setMessage(""); setClosed(false);
    Promise.all([readExecutiveMonth(organizationId, month), readPayMonth(organizationId, month).catch(() => null)])
      .then(([found, payMonth]) => {
        if (!active) return;
        setRecord(found);
        setClosed(["closed", "paid"].includes(String(payMonth?.status || "")));
        const saved = draftFromDoc(found);
        const pending = loadExecutiveDraft(storage(), organizationId, month);
        setDraft(pending ? draftFromDoc({ branches: pending }) : saved);
        setDirty(Boolean(pending));
      })
      .catch((thrown) => { if (active) { setRecord(null); setDraft({}); setLoadError(`간부 인센을 읽지 못했어요 (코드 ${String(thrown?.code || "unknown")})`); } });
    return () => { active = false; };
  }, [organizationId, month, retry]);

  const people = useMemo(() => executiveCandidates(directory?.members || []), [directory]);
  const nameOf = (userId) => (directory?.members || []).find((person) => person.userId === userId)?.displayName || userId || "(사람 없음)";
  const summary = useMemo(() => executiveSummary(draft || {}), [draft]);

  if (loadError && !directory) return <section className={panelClass}>
    <p role="alert">{loadError}</p>
    <button type="button" className={inputClass} onClick={() => { setLoadError(""); setRetry((value) => value + 1); }}>다시 시도</button>
  </section>;
  if (!directory || draft == null) return <p className="text-sm"><LoadingWorm />간부 인센을 불러오는 중…</p>;

  const locations = directory.locations.length ? directory.locations : [{ id: "all", name: "센터" }];
  const update = (locationId) => (branch) => {
    setDraft((current) => {
      const next = { ...current, [locationId]: branch };
      storeExecutiveDraft(storage(), organizationId, month, next);
      return next;
    });
    setDirty(true); setMessage("");
  };
  const carry = async () => {
    setBusy(true); setMessage("");
    try {
      const previous = await readExecutiveMonth(organizationId, shiftMonthKey(month, -1));
      if (!previous) { setMessage("지난달에 저장된 간부가 없어요."); return; }
      const next = carryDesignations(draft, previous);
      storeExecutiveDraft(storage(), organizationId, month, next);
      setDraft(next); setDirty(true);
      setMessage("지난달 점장 · 부원장 · 팀장을 불러왔어요. 숫자와 메인 보너스는 이번 달 것을 넣어 주세요.");
    } catch (thrown) { setMessage(`지난달을 읽지 못했어요 (코드 ${String(thrown?.code || "unknown")})`); }
    finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true); setMessage("");
    try {
      await saveExecutiveMonth(organizationId, month, draft, { uid: currentUserId });
      storeExecutiveDraft(storage(), organizationId, month, null);
      setDirty(false);
      setRecord({ branches: draft });
      setMessage(`저장했어요 · 간부 인센 합계 ${won(summary.total)}`);
    } catch (thrown) {
      setMessage(String(thrown?.code || "") === "permission-denied" && closed
        ? "급여가 확정된 달이라 바꿀 수 없어요. 급여 집계에서 되돌린 뒤 고쳐 주세요."
        : `저장하지 못했어요 (코드 ${String(thrown?.code || "unknown")}) -- 적은 숫자는 이 기기에 남아 있어요.`);
    } finally { setBusy(false); }
  };
  const disabled = busy || closed;

  return (
    <div className="space-y-3" data-executive-pay={month}>
      <div className={panelClass}>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="이전 달" disabled={busy} onClick={() => setMonth(shiftMonthKey(month, -1))}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-bold disabled:opacity-30" style={{ backgroundColor: "var(--canvas)", color: "var(--ink2)" }}>‹</button>
          <span className="min-w-0 flex-1 text-center tabular-nums" style={{ color: "var(--ink)" }}>
            <span className="block font-extrabold">{monthTitle(month)}</span>
            <span className="block text-xs font-bold" style={{ color: "var(--ink2)" }}>{payPeriodLabel(month)}{month === currentMonth() ? " · 이번 달 (진행 중)" : ""}</span>
          </span>
          <button type="button" aria-label="다음 달" disabled={busy || month >= currentMonth()} onClick={() => setMonth(shiftMonthKey(month, 1))}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-bold disabled:opacity-30" style={{ backgroundColor: "var(--canvas)", color: "var(--ink2)" }}>›</button>
        </div>
        <p className="text-xs">지점마다 실매출 · 목표 · 그룹재등록 · 내부 PT 를 넣고, <b>그 지점을 관리하는 간부</b>를 고르세요. 소속 지점과 달라도 돼요 -- 인센은 고른 지점 명세에 들어가고 3.3% 가 같이 빠져요.</p>
        {closed ? <p className="text-xs font-bold" style={{ color: "var(--warn)" }} data-executive-closed>급여가 확정된 달이에요 -- 바꾸려면 급여 집계에서 먼저 되돌려 주세요.</p> : null}
        {!closed && !record ? (
          <button type="button" disabled={busy} onClick={carry} className="min-h-9 w-full rounded-lg text-xs font-bold disabled:opacity-50" data-executive-carry
            style={{ backgroundColor: "var(--canvas)", color: "var(--ink2)" }}>지난달 간부(점장 · 부원장 · 팀장) 불러오기</button>
        ) : null}
        {loadError ? <p role="alert" className="text-xs" style={{ color: "var(--warn)" }}>{loadError}</p> : null}
      </div>
      {locations.map((location) => (
        <BranchCard key={location.id} location={location} branch={draft[location.id] || emptyExecutiveBranch()} people={branchCandidates(people, location.id)} deputies={deputyCandidates(people)} nameOf={nameOf}
          onChange={update(location.id)} disabled={disabled} />
      ))}
      <div className={`${panelClass} sticky bottom-2`} data-executive-summary>
        {[...summary.byPerson].length ? (
          <div className="space-y-0.5 text-xs">
            {[...summary.byPerson].map(([userId, amount]) => (
              <p key={userId} className="flex justify-between" style={{ color: "var(--ink2)" }}><span>{nameOf(userId)}</span><span className="tabular-nums">{won(amount)}</span></p>
            ))}
          </div>
        ) : null}
        <p className="flex justify-between font-extrabold" style={{ color: "var(--ink)" }}><span>간부 인센 합계 (세전)</span><span className="tabular-nums" data-executive-total>{won(summary.total)}</span></p>
        <div className="flex items-center gap-2">
          <button type="button" disabled={disabled || !dirty} onClick={save} data-executive-save
            className="h-10 flex-1 rounded-lg font-bold disabled:opacity-40" style={{ backgroundColor: "var(--brand)", color: "#fff" }}>
            {busy ? "저장 중…" : dirty ? "저장" : "저장됨"}
          </button>
        </div>
        {message ? <p className="text-xs" style={{ color: message.startsWith("저장했어요") || message.startsWith("지난달 점장") ? "var(--ink2)" : "var(--warn)" }} data-executive-message>{message}</p> : null}
        {dirty && !message ? <p className="text-xs" style={{ color: "var(--warn)" }}>저장 안 한 입력이 있어요 (이 기기에 남아 있어요).</p> : null}
      </div>
    </div>
  );
}
