import { useEffect, useState } from "react";
import LoadingWorm from "../ui/LoadingWorm.jsx";
import { EMPTY_PENDING, hasUnsaved, loadPending, nextPending, pendingKey, storePending } from "./group-payroll-pending.js";
import { currentMonth, GROUP_EMPTY_ROOM_RATE, groupPayrollAmount } from "../../data/repositories/payroll-repository.js";
import { fullRoomRateOf, listMemberships } from "../../data/repositories/instructor-repository.js";
import { listLocations, scopedLocationIds } from "../../data/repositories/location-repository.js";
import { fbManageGroupPayroll } from "../../lib/firebase.js";
import { initialPayMonth, rememberPayMonth } from "../payroll/pay-month.js";
import { payPeriodLabel } from "../payroll/pay-statement.js";
import { groupPayrollPeople } from "./group-payroll-people.js";
import { DEPUTY_GROUP_FULL_RATE, isDeputyDirectorInMonth } from "../../data/schema/deputy-director.js";

const won = (value) => value.toLocaleString("ko-KR");
const numeric = (value) => Number(value || 0);
const validCount = (value) => /^\d{0,4}$/.test(value) && numeric(value) <= 1000;
const inputClass = "min-w-0 w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-2 py-2 text-sm";
const panelClass = "space-y-3 rounded-xl border border-[var(--line)] bg-[var(--card)] p-3";

/* 적은 횟수 · 추가한 강사는 부모(GroupPayrollAdmin)가 달 · 지점마다 들고 있다 (2026-12-04 대표: "다른 지점 갔다가 다시 대방으로 가면 적은 칸이 사라진다").
   전에는 이 편집기 안에 있어서 지점 탭을 바꾸면 편집기가 새로 그려지며 저장 전 숫자가 지워졌다. */
function GroupPayrollEditor({ organizationId, month, locationId, instructors, locations = [], busy, setBusy, draft = {}, onDraft, added = [], onAdded }) {
  const [record, setRecord] = useState(null);
  /* 다른 지점 강사 (2026-12-02 대표 "여러 지점에서 대강 뛰는 강사가 많음"): 지난달 이 지점에 저장된 강사는 저절로, 그 밖은 [추가]. */
  const [carried, setCarried] = useState([]);
  const setDraft = (update) => onDraft?.(update);
  const setAdded = (update) => onAdded?.(update);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  const request = { organizationId, month, locationId };
  useEffect(() => {
    let active = true;
    fbManageGroupPayroll({ organizationId, month, locationId, action: "list" }).then((result) => {
      if (active) setRecord(result);
    }).catch(() => {
      if (active) setError("입력 내역을 불러오지 못했습니다.");
    });
    return () => { active = false; };
  }, [organizationId, month, locationId, reload]);
  useEffect(() => {
    let active = true;
    /* 지난달 목록을 못 읽어도 이 달 입력은 된다 -- [추가] 로 고를 수 있다. */
    fbManageGroupPayroll({ organizationId, month: shiftMonthKey(month, -1), locationId, action: "list" })
      .then((result) => { if (active) setCarried((result?.rows || []).map((row) => row.instructorId)); })
      .catch(() => { if (active) setCarried([]); });
    return () => { active = false; };
  }, [organizationId, month, locationId]);

  const stored = new Map((record?.rows || []).map((row) => [row.instructorId, row]));
  const { people, addable } = groupPayrollPeople({ instructors, locationId, storedIds: [...stored.keys()], carriedIds: carried, addedIds: added });
  const nameOfLocation = (id) => locations.find((location) => location.id === id)?.name || id;
  const rows = people.map((person) => {
    const instructorId = person.userId;
    const previous = stored.get(instructorId);
    const input = draft[instructorId] || {
      fullCount: previous ? String(previous.fullCount) : "",
      emptyCount: previous ? String(previous.emptyCount) : "",
    };
    /* 그 달 말일 기준 풀방금액 (2026-12-01, functions/shared/group-rate.mjs) -- 서버가 계산해 준다. 예전 서버라 없으면 전처럼. */
    const monthRate = Number(record?.monthRates?.[instructorId]) || 0;
    /* 그 달에 부원장이면 25,000원 고정 (2026-12-04 대표 "2.5 고정") -- 서버도 같은 값을 준다(deputy-director.mjs). */
    const deputy = isDeputyDirectorInMonth(person, month);
    const fullRate = deputy ? DEPUTY_GROUP_FULL_RATE : (monthRate || previous?.fullRate || fullRoomRateOf(person) || 0);
    /* 이미 저장한 줄이 다른 금액(예: 12월 1일에 올린 금액)으로 박혀 있으면 다시 저장 대상 -- [저장] 한 번이면 그 달 금액으로 바로잡힌다. */
    const staleRate = Boolean(previous && monthRate && previous.fullCount > 0 && previous.fullRate !== monthRate);
    return {
      instructorId, input, name: person.displayName || instructorId, deputy,
      homeLabel: person.home ? "" : (scopedLocationIds(person).map(nameOfLocation).join(" · ") || "지점 없음"),
      fullRate, staleRate, storedRate: previous?.fullRate || 0,
      fullCount: numeric(input.fullCount), emptyCount: numeric(input.emptyCount),
      changed: staleRate || numeric(input.fullCount) !== (previous?.fullCount || 0)
        || numeric(input.emptyCount) !== (previous?.emptyCount || 0),
    };
  });
  const edits = rows.filter((row) => row.changed).map(({ instructorId, fullCount, emptyCount }) => (
    { instructorId, fullCount, emptyCount }
  ));
  const missingRate = rows.some((row) => row.fullCount > 0 && !row.fullRate);
  const invalid = rows.some((row) => !validCount(row.input.fullCount) || !validCount(row.input.emptyCount));
  const reset = () => {
    setRecord(null);
    setDraft({});
    setError("");
    setSaved(false);
    setReload((value) => value + 1);
  };

  const save = async (event) => {
    event.preventDefault();
    if (!record || busy || missingRate || invalid || !edits.length) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const result = await fbManageGroupPayroll({ ...request, action: "save", edits, revision: record.revision });
      setRecord(result);
      setDraft({});
      setSaved(true);
    } catch (failure) {
      const reason = failure?.details?.reason;
      setError(reason === "group_payroll_conflict"
        ? "다른 곳에서 이 지점의 내역을 수정했어요. 입력한 횟수를 확인한 뒤 최신 내역을 다시 불러와 주세요."
        : reason === "group_payroll_rate" ? "풀방 단가가 없는 강사가 있습니다. 강사 관리에서 단가를 확인해 주세요."
          : "저장하지 못했습니다. 입력값을 확인하고 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const unsavedCount = Object.keys(draft || {}).length;
  return (
    <form onSubmit={save} className={panelClass}>
      {error && <p role="alert" className="text-sm">{error}</p>}
      {/* 이 기기에 남은 저장 전 입력 (2026-12-04 저녁) -- 새로고침 뒤에도 보이지만, 저장을 눌러야 급여에 들어간다. */}
      {record && unsavedCount > 0 && !busy ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold" style={{ color: "var(--warn)" }} data-group-unsaved={unsavedCount}>
          <span>저장 안 한 입력 {unsavedCount}명 -- [저장하고 급여에 반영] 을 눌러야 급여에 들어가요</span>
          <button type="button" className="underline" style={{ color: "var(--ink2)" }} data-group-discard
            onClick={() => { setDraft({}); setAdded([]); setSaved(false); }}>입력 버리기</button>
        </p>
      ) : null}
      {(!record && error || error.startsWith("다른 곳")) && (
        <button type="button" onClick={reset} className={inputClass}>최신 내역 불러오기</button>
      )}
      {!record && !error && <p className="text-sm"><LoadingWorm />불러오는 중…</p>}
      {record && rows.length === 0 && <p className="text-sm">이 지점에 등록된 강사가 없습니다. 아래 [다른 지점 강사 추가] 로 고를 수 있어요.</p>}
      {record && rows.map((row) => (
        /* PC(웹)에서는 한 강사가 한 줄 -- 이름 · 풀방 · 빈방 · 금액 (2026-12-02 대표 "웹에서 하는 게 편함"). 폰은 전처럼 쌓는다.
           Tab 으로 풀방 → 빈방 → 다음 강사, Enter 는 저장. */
        <fieldset key={row.instructorId} disabled={busy} className="border-t border-[var(--line)] pt-2" data-group-row={row.instructorId}>
          <div className="space-y-1 md:grid md:items-end md:gap-3 md:space-y-0" style={{ gridTemplateColumns: "minmax(0, 1.3fr) minmax(0, 2fr) 9rem" }}>
          <p className="text-sm font-bold md:pb-2">{row.name}
            {row.homeLabel ? <span className="ml-1.5 rounded-full px-1.5 py-0.5 text-xs font-bold" style={{ backgroundColor: "var(--canvas)", color: "var(--ink2)" }} data-group-other-branch>다른 지점 · {row.homeLabel}</span> : null}
          </p>
          {row.staleRate ? (
            <p className="text-xs font-bold" style={{ color: "var(--warn)" }} data-group-rate-stale>
              저장된 풀방 {won(row.storedRate)}원 → {monthTitle(month)} 말일 기준 {won(row.fullRate)}원. [저장하고 급여에 반영] 을 누르면 바로잡혀요
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            {[["fullCount", "풀방", row.fullRate], ["emptyCount", "빈방", GROUP_EMPTY_ROOM_RATE]].map(([field, label, rate]) => (
              <label key={field} className="min-w-0 text-xs">
                <span>{label} · {rate ? `${won(rate)}원/회` : "단가 미설정"}{field === "fullCount" && row.deputy ? " (부원장 고정)" : ""}</span>
                <input type="text" inputMode="numeric" aria-label={`${row.name} ${label} 횟수`}
                  placeholder="0" value={row.input[field]} className={inputClass}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (!/^\d{0,4}$/.test(value)) return;
                    setSaved(false);
                    setDraft((current) => ({ ...current, [row.instructorId]: { ...row.input, [field]: value } }));
                  }} />
              </label>
            ))}
          </div>
          <p className="text-right text-sm font-bold tabular-nums md:pb-2">
            {row.fullCount > 0 && !row.fullRate ? "풀방 단가를 먼저 설정해 주세요" : `${won(groupPayrollAmount(row))}원`}
          </p>
          </div>
        </fieldset>
      ))}
      {record && addable.length > 0 && (
        <label className="block text-xs" style={{ color: "var(--ink2)" }}>
          <span className="font-bold">다른 지점 강사 추가</span> -- 이 지점에서 대강 · 그룹수업을 한 강사. 저장하면 다음 달에도 이 지점 목록에 저절로 나와요.
          <select value="" disabled={busy} aria-label="다른 지점 강사 추가" data-group-add-instructor className={`${inputClass} mt-1`}
            onChange={(event) => { const id = event.target.value; if (id) setAdded((current) => [...new Set([...current, id])]); }}>
            <option value="">강사 고르기</option>
            {addable.map((person) => (
              <option key={person.userId} value={person.userId}>{person.displayName || person.userId}{scopedLocationIds(person).length ? ` (${scopedLocationIds(person).map(nameOfLocation).join(" · ")})` : ""}</option>
            ))}
          </select>
        </label>
      )}
      {record && rows.length > 0 && <>
        {invalid && <p role="alert" className="text-sm">횟수는 0~1,000 사이로 입력해 주세요.</p>}
        <p className="text-right text-sm font-bold">지점 합계 {missingRate || invalid ? "—" : `${won(rows.reduce((total, row) => total + groupPayrollAmount(row), 0))}원`}</p>
        <button type="submit" disabled={busy || missingRate || invalid || !edits.length}
          className="h-11 w-full rounded-lg bg-[var(--brand)] text-sm font-bold text-white disabled:opacity-40">
          {busy ? "저장 중…" : "저장하고 급여에 반영"}
        </button>
        {saved && <p role="status" className="text-sm">이 달 급여 집계에 반영했습니다.</p>}
      </>}
    </form>
  );
}

/** "YYYY-MM" 에서 n 달 옮긴 달. */
export function shiftMonthKey(month, delta) {
  const [year, value] = String(month).split("-").map(Number);
  const at = new Date(year, value - 1 + delta, 1);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}`;
}
/** "2026년 11월". */
export const monthTitle = (month) => { const [year, value] = String(month).split("-").map(Number); return `${year}년 ${value}월`; };

export default function GroupPayrollAdmin({ organization, locationStore, instructorStore }) {
  const { organizationId, role } = organization;
  /* 15일까지는 지난달, 고른 달은 급여 집계와 함께 기억 (2026-12-02, pay-month.js). */
  const [month, setMonthState] = useState(() => initialPayMonth(new Date()));
  const setMonth = (next) => { rememberPayMonth(next); setMonthState(next); };
  const [locationId, setLocationId] = useState("");
  const [directory, setDirectory] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  /* 저장 전 입력 -- "달|지점" 마다 { draft, added }. 지점 · 달을 오가도 남고, 저장하면 그 칸만 비운다 (2026-12-04).
     이 기기에도 남겨 새로고침 · 다른 메뉴 · 새 버전 [새로고침] 뒤에도 다시 보인다 (같은 날 저녁, group-payroll-pending.js). */
  const [pending, setPending] = useState(() => loadPending(organizationId));
  useEffect(() => { storePending(organizationId, pending); }, [organizationId, pending]);
  const pendingOf = (key) => pending[key] || EMPTY_PENDING;
  const updatePending = (key, field) => (update) => setPending((all) => nextPending(all, key, field, update));
  const unsaved = (key) => hasUnsaved(pendingOf(key));
  useEffect(() => {
    let active = true;
    Promise.all([
      listLocations(organizationId, { store: locationStore }),
      listMemberships(organizationId, { store: instructorStore }),
    ]).then(([locations, instructors]) => {
      if (active) setDirectory({ locations, instructors });
    }).catch(() => {
      if (active) setLoadError(true);
    });
    return () => { active = false; };
  }, [organizationId, locationStore, instructorStore, retry]);

  if (loadError) return <section className={panelClass}>
    <p role="alert">지점과 강사 목록을 불러오지 못했습니다.</p>
    <button type="button" className={inputClass} onClick={() => { setLoadError(false); setRetry((value) => value + 1); }}>다시 시도</button>
  </section>;
  if (!directory) return <p className="text-sm"><LoadingWorm />지점과 강사 목록을 불러오는 중…</p>;
  const scope = scopedLocationIds(organization);
  const locations = directory.locations.filter((location) => role !== "manager" || scope.includes(location.id));
  const selected = locations.find((location) => location.id === locationId) || locations[0];
  if (!selected) return <p className="text-sm">정산을 입력할 수 있는 지점이 없습니다. 계정의 담당 지점을 확인해 주세요.</p>;

  return (
    <div className="space-y-3">
      <div className={panelClass}>
        {/* 현황판 웹 배치 2단계 (2026-11-21): 다른 집계 화면과 같은 ‹ 달 › 와 지점 칩. 전에는 달력 칸 · 고르기 칸이라
            이 화면에서만 조작이 달랐다. 아직 오지 않은 달로는 못 간다 (전과 같다). */}
        <div className="flex items-center gap-2" data-group-payroll-month={month}>
          <button type="button" aria-label="이전 달" disabled={busy} onClick={() => setMonth(shiftMonthKey(month, -1))}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-bold disabled:opacity-30" style={{ backgroundColor: "var(--canvas)", color: "var(--ink2)" }}>‹</button>
          <span className="min-w-0 flex-1 text-center tabular-nums" style={{ color: "var(--ink)" }}>
            <span className="block font-extrabold">{monthTitle(month)}</span>
            <span className="block text-xs font-bold" style={{ color: month === currentMonth() ? "var(--ink2)" : "var(--brand)" }} data-group-pay-period>
              {payPeriodLabel(month)}{month === currentMonth() ? " · 이번 달 (진행 중)" : ""}
            </span>
          </span>
          <button type="button" aria-label="다음 달" disabled={busy || month >= currentMonth()} onClick={() => setMonth(shiftMonthKey(month, 1))}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-bold disabled:opacity-30" style={{ backgroundColor: "var(--canvas)", color: "var(--ink2)" }}>›</button>
        </div>
        {locations.length > 1 ? (
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="지점" data-branch-tabs>
            {locations.map((location) => {
              const active = location.id === selected.id;
              return (
                <button key={location.id} type="button" role="tab" aria-selected={active} disabled={busy} data-branch-tab={location.id}
                  onClick={() => setLocationId(location.id)} className="min-h-9 rounded-full px-3 text-xs font-bold disabled:opacity-50"
                  style={{ backgroundColor: active ? "var(--ink)" : "var(--canvas)", color: active ? "var(--card)" : "var(--ink2)" }}>
                  {location.name || location.id}
                  {unsaved(pendingKey(month, location.id)) ? <span className="ml-1" style={{ color: active ? "var(--card)" : "var(--warn)" }} data-branch-unsaved>· 저장 안 함</span> : null}
                </button>
              );
            })}
          </div>
        ) : <p className="text-xs font-bold" style={{ color: "var(--ink2)" }}>{selected.name || selected.id}</p>}
        <p className="text-xs">강사별 해당 월의 전체 횟수를 입력해 주세요. 같은 월과 지점을 다시 저장하면 변경한 강사의 횟수가 갱신됩니다.</p>
        <p className="text-xs" data-group-rate-rule>풀방 금액은 그 달 말일 기준이에요 -- 다음 달 초에 풀방금액을 올린 뒤 넣어도 지난달 금액으로 계산돼요.</p>
      </div>
      <GroupPayrollEditor key={JSON.stringify([organizationId, month, selected.id])} organizationId={organizationId}
        month={month} locationId={selected.id} instructors={directory.instructors} locations={directory.locations} busy={busy} setBusy={setBusy}
        draft={pendingOf(pendingKey(month, selected.id)).draft} onDraft={updatePending(pendingKey(month, selected.id), "draft")}
        added={pendingOf(pendingKey(month, selected.id)).added} onAdded={updatePending(pendingKey(month, selected.id), "added")} />
    </div>
  );
}
