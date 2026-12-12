/**
 * 웨이프리 설치 홍보 (2026-12-12 대표 지시서 v1.3). 홈의 작은 카드 한 장 · MY 의 한 줄.
 *
 * 둘 다 누르면 **공식 스토어 설치 페이지**로 바로 간다 -- 중간 소개 화면 · 가입 · 결제 없음.
 * 보일지 말지 · 어느 주소인지는 functions/shared/weighfree-promo.mjs 가 정한다 (url 이 없으면 부르는 쪽이 그리지 않는다).
 * 웨이프리에 회원 정보를 넘기지 않는다 -- 링크에 아무것도 붙이지 않는다.
 */
import { WEIGHFREE_COPY } from "../../functions/shared/weighfree-promo.mjs";
import { useMotionClose } from "../../src/features/ui/use-motion-close.js";
import { useRef } from "react";
import weighFreeIcon from "./weighfree-icon.png";

/* 누르면 <a target=_blank> 가 스토어를 연다 (의견 보내기 링크와 같은 길). onOpen 은 진단 한 줄 -- 실패해도 링크는 간다. */
const opened = (onOpen) => () => { try { onOpen?.(); } catch (_error) { /* 진단 실패는 무시 */ } };

/**
 * 홈 홍보 카드. onClose: 이번 실행 동안 숨김. onHideForever: 다시 보지 않기.
 * @param {{ url: string, onClose: () => void, onHideForever: () => void, onOpen?: (r: any) => void }} props
 */
export function WeighFreeHomeCard({ url, onClose, onHideForever, onOpen }) {
  /* 닫을 때 평가 카드처럼 접히며 사라진다 -- 접힌 뒤에 부모에게 알린다 (움직임 줄이기면 바로). */
  const forever = useRef(false);
  const { closing, close } = useMotionClose(() => { if (forever.current) onHideForever?.(); else onClose?.(); });
  if (!url) return null;
  return (
    <div className="wfwrap" data-closing={closing ? "" : undefined} inert={closing ? "" : undefined}>
      <div className="wfwrap-clip">
        <section className="card wf-card" data-weighfree-home aria-label="웨이프리 추천">
          <button type="button" className="wf-x" aria-label={`웨이프리 추천 ${WEIGHFREE_COPY.close}`} data-weighfree-close onClick={() => close()}>×</button>
          <a className="wf-main" href={url} target="_blank" rel="noopener noreferrer" data-weighfree-link onClick={opened(onOpen)}>
            <span className="wf-eyebrow">{WEIGHFREE_COPY.eyebrow}</span>
            <span className="wf-head">
              <img className="wf-icon" src={weighFreeIcon} alt="WeighFree" width="52" height="52" decoding="async" />
              <span className="wf-title">{WEIGHFREE_COPY.titleLines.map((line) => <span key={line}>{line}</span>)}</span>
            </span>
            <span className="wf-body">{WEIGHFREE_COPY.body}</span>
            <span className="wf-cta">{WEIGHFREE_COPY.cta} <span aria-hidden="true">↗</span></span>
          </a>
          <button type="button" className="wf-never" data-weighfree-hide-forever onClick={() => { forever.current = true; close(); }}>{WEIGHFREE_COPY.hideForever}</button>
        </section>
      </div>
    </div>
  );
}

/** MY 의 한 줄. 의견 보내기 바로 위. 홈에서 다시 보지 않기를 골라도 남는다. */
export function WeighFreeMyRow({ url, onOpen }) {
  if (!url) return null;
  return (
    <a className="card wf-row" href={url} target="_blank" rel="noopener noreferrer" data-weighfree-my onClick={opened(onOpen)}>
      <img className="wf-row-icon" src={weighFreeIcon} alt="" width="40" height="40" decoding="async" />
      <span className="wf-row-text">
        <span className="wf-row-title">{WEIGHFREE_COPY.myTitle}</span>
        <span className="wf-row-sub">{WEIGHFREE_COPY.mySub}</span>
      </span>
      <span className="wf-row-arrow" aria-hidden="true">↗</span>
    </a>
  );
}
