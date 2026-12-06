/**
 * 수업 전 브리핑 (설계 문서 3단계). 수업 관리 시트 위쪽, 출석 · 차감 위에 크게 선다.
 * 내용은 briefing-view.js 가 고른다 -- 이 파일은 그리기만.
 *
 * 2026-11-17 대표 개편: 카드 안 카드를 걷었다. 흰 바탕에 구분선 하나씩, 위에서 아래로
 * 꼭 기억할 것 → 지난 수업(회원 반응 포함) → 최근 흐름.
 * 문장을 누르면 그 근거 날짜의 기록이 바로 아래에 펼쳐진다 (시트를 떠나지 않는다).
 * 화면 문구에 "AI" 를 쓰지 않는다 -- 강사가 읽는 것은 기록이다.
 *
 * 2026-12-05 대표 "브리핑이 약함, 전에 있던 기록 불러오는 느낌. 글자 크게, 색깔로 강조, 앞에 날짜는 빼고 단어에 집중":
 * 날짜를 제목 · 문장 끝에서 뺐다(누르면 그날 기록이 펼쳐지는 것은 그대로). 문장을 · , / 로 끊어 단어 칩으로,
 * 꼭 기억할 것은 진한 색 칩, 다음에 확인할 것은 브랜드 색 칩. 글자는 한 단계 크게.
 */
import { daySpanLabel } from "../../../functions/shared/day-span.mjs";
import { useState } from "react";
import { BRAND_D, CANVAS, INK, INK2, LINE, SUB, TINT, WARN, WARN_S } from "../../design-system/theme/themes.js";
import { TYPE } from "../ui/type-scale.js";
import { sessionsOnDate } from "../lesson-record/briefing-view.js";

const shortDate = (value) => {
  const match = String(value || "").match(/^\d{4}-(\d{2})-(\d{2})/);
  return match ? `${Number(match[1])}.${Number(match[2])}` : "";
};

/** 문장 → 단어 덩어리. "골반 안정 · 호흡 길게, 무릎 통증" → 셋. 끊을 곳이 없으면 한 덩어리. */
export function briefingWords(text) {
  const parts = String(text || "").split(/\s*(?:[·,，/]|\s-\s|\n)\s*/).map((part) => part.trim()).filter(Boolean);
  return parts.length ? parts : [];
}

const TONE = {
  must: () => ({ color: "#fff", backgroundColor: BRAND_D }),
  caution: () => ({ color: WARN, backgroundColor: WARN_S }),
  next: () => ({ color: BRAND_D, backgroundColor: TINT }),
  plain: () => ({ color: INK, backgroundColor: CANVAS }),
};
/* 빈 말은 칩으로 강조하지 않는다 (2026-12-06 대표 "회원 탭 직관성"): "다음 확인 없음" 이 진한 분홍 칩으로 서서
   내용 없는 칸이 화면에서 가장 눈에 띄었다. 이런 말은 옅은 글자 한 줄로. */
const EMPTY_PHRASE = /^(?:특이사항 없음|다음 확인 없음|기록 없음|없음|-)$/;
export const isEmptyBriefingText = (text) => EMPTY_PHRASE.test(String(text || "").trim());
export function WordChips({ text, tone = "plain", size = TYPE.title }) {
  if (!String(text || "").trim() || isEmptyBriefingText(text)) {
    return <span className="inline-block pt-1" data-briefing-words="empty" style={{ fontSize: TYPE.body, fontWeight: 600, color: SUB }}>{String(text || "").trim() || "없음"}</span>;
  }
  const words = briefingWords(text);
  const style = (TONE[tone] || TONE.plain)();
  return (
    <span className="flex min-w-0 flex-wrap gap-1.5" data-briefing-words={tone}>
      {words.map((word, index) => (
        <span key={`${word}/${index}`} className="inline-block max-w-full break-words rounded-lg px-2.5 py-1" style={{ ...style, fontSize: size, lineHeight: 1.35, fontWeight: 800 }}>{word}</span>
      ))}
    </span>
  );
}

export function SourceRecords({ sessions, dates }) {
  const shown = [...new Set(dates)].flatMap((date) => sessionsOnDate(sessions, date));
  if (!shown.length) return <p data-briefing-source-missing style={{ fontSize: TYPE.caption, color: SUB }}>이 기기에서 그날 기록을 찾지 못했어요.</p>;
  return shown.map((session) => (
    <div key={session.key} data-briefing-source={session.date} className="app-motion-feedback mt-1 rounded-lg px-2.5 py-2" style={{ backgroundColor: CANVAS }}>
      <p className="font-bold tabular-nums" style={{ fontSize: TYPE.caption, color: SUB }}>{shortDate(session.date)} 기록</p>
      {[["한 것", session.today], ["관찰", session.change], ["반응", session.reaction], ["다음에 확인할 것", session.next]]
        .filter(([, value]) => value && value !== "기록 없음")
        .map(([label, value]) => <p key={label} style={{ fontSize: TYPE.caption, lineHeight: 1.5, color: INK2 }}><span className="font-bold">{label}</span> · {value}</p>)}
    </div>
  ));
}

export function Sentence({ item, id, open, onToggle, sessions, tone = "plain" }) {
  const dates = (item.sources || []).map((source) => source.date);
  const tappable = dates.length > 0;
  return (
    <li>
      <button type="button" disabled={!tappable} onClick={() => onToggle(id)} aria-expanded={tappable ? open : undefined}
        className="flex w-full min-w-0 items-start gap-1.5 text-left" style={{ color: INK }}>
        {item.origin === "caution" ? <span className="mt-1 shrink-0 rounded px-1.5 py-0.5 font-extrabold" style={{ fontSize: TYPE.caption, color: WARN, backgroundColor: WARN_S }}>주의</span> : null}
        <WordChips text={item.text} tone={item.origin === "caution" ? "caution" : tone} />
      </button>
      {open ? <SourceRecords sessions={sessions} dates={dates} /> : null}
    </li>
  );
}

function Block({ title, children, empty, testId, first = false }) {
  return (
    <section data-briefing-block={testId} className="min-w-0" style={{ padding: first ? "0 0 14px" : "14px 0", borderTop: first ? 0 : `1px solid ${LINE}` }}>
      <h3 className="mb-1.5" style={{ fontSize: TYPE.body, fontWeight: 800, color: SUB }}>{title}</h3>
      {empty ? <p data-briefing-empty style={{ fontSize: TYPE.body, color: SUB }}>기록 없음</p> : children}
    </section>
  );
}

/**
 * @param {{ view: ReturnType<typeof import("../lesson-record/briefing-view.js").selectLessonBriefing>, sessions: any[], footer?: any, fallback?: { title: string, text: string } | null }} props
 *   fallback 지난 수업 기록이 없을 때 대신 보여 줄 옛 기록 한 줄 (비포애프터 참고 · 이전 메모). 지난 수업 칸이 빈 회원도 읽을 것이 남는다.
 */
export default function LessonBriefing({ view, sessions, footer = null, fallback = null }) {
  const [open, setOpen] = useState("");
  const toggle = (id) => setOpen((current) => (current === id ? "" : id));
  if (!view) return null;
  const { mustRemember, lastLesson, recentTrend } = view;
  const progress = [
    `${recentTrend.sessionNumber}회차`,
    recentTrend.daysSinceLast === null ? "첫 출석" : recentTrend.daysSinceLast === 0 ? "같은 날 지난 수업" : `지난 수업 뒤 ${daySpanLabel(recentTrend.daysSinceLast)}`,
  ].join(" · ");
  return (
    <section data-lesson-briefing-v2 aria-label="수업 전 브리핑" className="min-w-0">
      <Block first title="꼭 기억할 것" testId="must-remember" empty={!mustRemember.items.length}>
        <ul className="space-y-1">
          {mustRemember.items.map((item, index) => <Sentence key={`m${index}`} id={`m${index}`} item={item} tone="must" open={open === `m${index}`} onToggle={toggle} sessions={sessions} />)}
        </ul>
      </Block>
      <Block title={lastLesson ? `지난 수업${lastLesson.type ? ` · ${lastLesson.type}` : ""}` : fallback?.text ? fallback.title : "지난 수업"} testId="last-lesson"
        empty={(!lastLesson || !lastLesson.rows.length) && !fallback?.text}>
        {lastLesson && lastLesson.rows.length ? (
          <div className="space-y-2.5">
            {lastLesson.rows.map((row) => (
              <div key={row.key} data-briefing-row={row.key}>
                {/* 라벨은 작게, 내용은 단어 칩으로 크게. 다음에 확인할 것은 브랜드 색 (지시서: 회원 반응은 지난 수업 안에). */}
                <p className="mb-1" style={{ fontSize: TYPE.caption, fontWeight: 700, color: row.key === "next" ? BRAND_D : SUB }}>{row.key === "today" ? "한 것" : row.key === "reaction" ? "회원 반응" : row.label}</p>
                <WordChips text={row.text} tone={row.key === "next" ? "next" : "plain"} size={row.key === "next" ? TYPE.title : TYPE.body} />
              </div>
            ))}
          </div>
        ) : <div data-briefing-fallback className="line-clamp-4 break-words"><WordChips text={fallback?.text} size={TYPE.body} /></div>}
      </Block>
      <Block title="최근 흐름" testId="recent-trend">
        <p className="tabular-nums" style={{ fontSize: TYPE.body, fontWeight: 700, color: INK2 }} data-briefing-progress>{progress}</p>
        {recentTrend.items.length || recentTrend.openQuestions.length ? (
          <>
            <ul className="mt-1 space-y-1">
              {recentTrend.items.map((item, index) => <Sentence key={`t${index}`} id={`t${index}`} item={item} open={open === `t${index}`} onToggle={toggle} sessions={sessions} />)}
            </ul>
            {recentTrend.openQuestions.length ? (
              <>
                <p className="mt-2 font-bold" style={{ fontSize: TYPE.caption, color: SUB }}>계속 확인 중</p>
                <ul className="space-y-1">
                  {recentTrend.openQuestions.map((item, index) => <Sentence key={`q${index}`} id={`q${index}`} item={item} open={open === `q${index}`} onToggle={toggle} sessions={sessions} />)}
                </ul>
              </>
            ) : null}
          </>
        ) : null}
      </Block>
      {footer}
    </section>
  );
}
