import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { act, cloneElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import { SHEET_Z } from "../../src/features/ui/overlay-stack.js";
import react from "@vitejs/plugin-react";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));

/* ── 서버는 파일에 하나다 ────────────────────────────────────────────────
   전에는 테스트마다 Vite 개발 서버를 새로 띄웠다. 이 파일에서만 105번이고
   (issueScreens 74 + 직접 31), 매번 App.jsx 전체를 SSR 로 적재한다.

   한 프로세스가 그만큼을 버티지 못한다. 단독으로 돌리면 253개가 전부
   통과하는데 전체 스위트에서는 **한 건이 무작위로** 떨어졌다 -- 자원 한계에
   먼저 닿은 테스트가 떨어지므로 기계마다 다른 테스트가 실패했다. 2026-10-03
   Codemagic 이 `not ok 149 - tests/ui/screen-render-smoke.test.js` 로 멈춘 것이
   그것이고, 그 전에는 시간대·날짜·한글 정렬을 의심하느라 빌드 두 판을 버렸다.

   서버와 적재한 모듈만 공유한다. **화면 목록은 공유하지 않는다** -- 그것까지
   들고 있다가 253개 테스트의 React 트리가 쌓여 4GB 힙을 넘겼다. 비싼 것은
   모듈 적재이고, 화면 객체는 테스트가 끝나면 치워지게 둔다.

   닫는 것은 파일이 끝날 때 한 번이다 -- 테스트마다 닫으면 다음 테스트가 쓸
   것이 없다. */
let sharedScreens = null;

const screenCases = async () => {
  if (!sharedScreens) {
    const vite = await createServer({
      root: projectRoot,
      configFile: false,
      plugins: [react()],
      appType: "custom",
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { middlewareMode: true },
      ssr: { noExternal: ["@capgo/camera-preview"] },
      logLevel: "silent",
    });
    sharedScreens = { vite, module: await vite.ssrLoadModule("/src/App.jsx") };
  }
  return sharedScreens;
};

test.after(async () => {
  if (sharedScreens) await sharedScreens.vite.close();
  sharedScreens = null;
});

/** App.jsx 를 적재한 모듈. 한 번만 적재된다. */
const screenModule = async () => (await screenCases()).module;

/**
 * 화면 이름으로 마크업을 뽑는 함수. 서버와 모듈은 공유하고 **화면 목록은 매번
 * 새로 만든다.**
 *
 * 목록까지 들고 있으면 253개 테스트가 그린 React 트리가 파일이 끝날 때까지
 * 쌓인다 -- 처음에 그렇게 만들었다가 4GB 힙을 넘겨 터뜨렸다. 비싼 것은 모듈
 * 적재(SSR 변환)이고 그것만 한 번 하면 된다.
 */
const screenMarkup = async () => {
  const loaded = await screenModule();
  const byName = new Map(loaded.createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  return (name) => renderToStaticMarkup(byName.get(name));
};

test("saving a lesson journal keeps the feedback draft and settlement in the same sheet", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost", pretendToBeVisual: true });
  const { window } = dom;
  window.scrollTo = () => {};
  let reducedMotion = true;
  const globals = {
    window,
    document: window.document,
    localStorage: window.localStorage,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    matchMedia: (query) => ({ matches: query.includes("no-preference") ? !reducedMotion : reducedMotion }),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const restoreGlobals = () => {
    for (const [key, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  };
  Object.assign(globalThis, globals);
  let root;
  try {
    const { createRoot } = await import("react-dom/client");
    restoreGlobals();
    const { createAppScreenSmokeCases } = await screenModule();
    Object.assign(globalThis, globals);
    const { element } = createAppScreenSmokeCases().find(({ name }) => name === "일정 탭 · 소속 · 회원에게 보낼 말");
    const organization = element.props.children;
    const form = organization.props.children;
    const container = window.document.getElementById("root");
    root = createRoot(container);
    const calls = [];
    let saveSucceeds = false;
    const screen = cloneElement(element, {}, cloneElement(organization, {}, cloneElement(form, {
      draftAccountId: "smoke-account",
      onClose: () => calls.push("closed"),
      onSaveNote: async (_memberId, _type, _lessonId, body) => {
        calls.push(body);
        return saveSucceeds;
      },
      onReadMemberNote: async () => "",
      onSaveMemberNote: async (_lessonId, _clientId, body) => calls.push(body),
      onSettleLesson: async () => calls.push("settled"),
    })));
    const click = (button) => act(async () => button.click());
    const type = (textarea, value) => act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set.call(textarea, value);
      textarea.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    const find = (selector) => container.querySelector(selector);
    const draftKeys = () => Object.keys(window.localStorage).filter((key) => key.startsWith("pilateacher:manual-lesson-note:"));
    await act(async () => root.render(screen));
    await click(find("[data-direct-record]"));
    await type(find("[data-lesson-record-entry] textarea"), "강사 수업일지");
    assert.equal(draftKeys().length, 1);
    await act(async () => root.render(null));
    await act(async () => root.render(screen));
    assert.match(find("[data-direct-record]").textContent, /이어서 쓰기/);
    const sheet = find('[role="dialog"]');
    assert.ok(sheet);
    await click(find("[data-member-note-yes]"));
    const feedback = find("[data-member-note] textarea");
    await type(feedback, "회원에게 보낼 피드백");
    await click(find("[data-direct-record]"));
    const journal = find("[data-lesson-record-entry] textarea");
    assert.equal(journal.value, "강사 수업일지");
    await click(find("[data-lesson-record-entry] button"));
    assert.equal(journal.value, "강사 수업일지");
    assert.equal(find("[data-lesson-record-entry] textarea"), journal);
    assert.equal(draftKeys().length, 1);

    saveSucceeds = true;
    reducedMotion = false;
    await click(find("[data-lesson-record-entry] button"));
    assert.ok(find("[data-lesson-record-entry][data-closing]"));
    assert.equal(find('[role="dialog"]'), sheet);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 200)));
    assert.equal(find("[data-lesson-record-entry]"), null);
    assert.equal(draftKeys().length, 0);
    assert.equal(find('[role="dialog"]'), sheet);
    assert.equal(find("[data-member-note] textarea"), feedback);
    assert.equal(feedback.value, "회원에게 보낼 피드백");
    await click(find("[data-member-note-save]"));
    assert.match(find("[data-member-note]").textContent, /작성 완료/);
    const settle = [...sheet.querySelectorAll("button")].find((button) => button.textContent.startsWith("수업 확정"));
    await click(settle);
    assert.deepEqual(calls, ["강사 수업일지", "강사 수업일지", "회원에게 보낼 피드백", "settled"]);
    reducedMotion = true;
    await click(sheet.querySelector('button[aria-label="닫기"]'));
    assert.equal(calls.at(-1), "closed");
    assert.equal(find(".app-motion-overlay[data-closing]"), null);
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    restoreGlobals();
  }
});

test("duet attendance: '전체 출석' is one bulk action, a per-member choice stays with that member", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost", pretendToBeVisual: true });
  dom.window.scrollTo = () => {};
  const globals = {
    window: dom.window, document: dom.window.document,
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  let root;
  try {
    const { createRoot } = await import("react-dom/client");
    const { element } = createAppScreenSmokeCases().find(({ name }) => name === "일정 탭 · 소속 · 2:1 한 명 미표시");
    const organization = element.props.children;
    const form = organization.props.children;
    const calls = [];
    const container = dom.window.document.getElementById("root");
    root = createRoot(container);
    await act(async () => root.render(cloneElement(element, {}, cloneElement(organization, {}, cloneElement(form, {
      onStatus: (...args) => calls.push(["individual", ...args]),
      onStatusAll: (...args) => calls.push(["all", ...args]),
    })))));
    const buttons = () => [...container.querySelectorAll("button")];
    /* 2026-11-17 개편 · 11-28: 회원 한 명의 출석 · 노쇼 · 취소와 전원 버튼이 늘 펼쳐 있다 ([상태 변경] 을 누르지 않는다). */
    const all = buttons().find((button) => button.textContent.trim() === "전체 출석");
    assert.ok(all, "전체 출석");
    await act(async () => all.click());
    assert.deepEqual(calls.at(-1).slice(0, 3), ["all", calls.at(-1)[1], "done"]);
    const noshow = buttons().find((button) => button.getAttribute("data-attendance-choice") === "noshow");
    await act(async () => noshow.click());
    assert.equal(calls.at(-1)[0], "individual");
    assert.equal(calls.at(-1)[2], "noshow");
    // 한 사람의 [출석] 은 그 사람만 -- 짝이 고른 것을 덮지 않는다.
    assert.deepEqual(calls.at(-1)[4], { single: true });
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test("all primary tabs and detail surfaces render without a ReferenceError", async (t) => {
  const { createAppScreenSmokeCases } = await screenModule();
  const cases = createAppScreenSmokeCases();
  assert.deepEqual(cases.map((item) => item.name), [
    "일정 탭 · 처음 불러오는 중",
    "일정 탭",
    "일정 탭 · 하루 11건 혼합",
    "일정 탭 · 소속 · 확정 전",
    "일정 탭 · 소속 · 추가 관리",
    "일정 탭 · 소속 · 추가 관리 · 디오사 없음",
    "일정 탭 · 소속 · 디오사 관리 30분",
    "일정 탭 · 소속 · 디오사 50분 · B 없음",
    "일정 탭 · 소속 · 1:1 노쇼",
    "일정 탭 · 소속 · 2:1 둘 다 노쇼",
    "일정 탭 · 소속 · 2:1 한 명 미표시",
    "일정 등록 · 회원 고름",
    "일정 등록 · 듀엣 회원 고름",
    "일정 탭 · 소속 · 1:1 노쇼 차감",
    "일정 탭 · 소속 · 1:1 노쇼 미차감",
    "일정 탭 · 소속 · 2:1 노쇼 한 명만 고름",
    "일정 탭 · 소속 · 예상 단가",
    "일정 탭 · 소속 · 예상 단가 · 세션업 기간",
    "일정 탭 · 소속 · 예상 단가 · 서비스",
    "일정 탭 · 소속 · 확정됨",
    "일정 탭 · 소속 · 일부만 차감",
    "일정 탭 · 소속 · 차감할 회차 없음",
    "일정 탭 · 소속 · 차감 전원 실패",
    "일정 탭 · 소속 · 시작 전",
    "일정 탭 · 소속 · 시작 전 · 실패 기록",
    "일정 탭 · 소속 · 회원에게 보낼 말",
    "일정 탭 · 소속 · 회원에게 보낼 말 · 연결 안 됨",
    "일정 탭 · 소속 · 회원에게 보낼 말 · 확정됨",
    "회원 피드백 · 묻기",
    "회원 피드백 · 예 · 입력칸",
    "회원 피드백 · 아니오",
    "회원 피드백 · 작성 완료",
    "일정 탭 · 소속 · 확정됨 · 대표",
    "일정 탭 · 개인 모드 · 확정 없음",
    "회원 목록",
    "회원 목록 · 지금 회원권",
    "회원 상세",
    /* 회원권 네 장 짜리. 배포 563 이 여기서 죽었다 -- "소속" 케이스는
       passCards 를 넘기지 않아 새 카드 코드가 한 줄도 돌지 않았다. */
    "회원 상세 · 회원권 네 장",
    "회원 상세 · 만료일 순서 경고",
    "회원 상세 · 소속",
    "회원 상세 · 강사",
    "회원 상세 · AI 요약",
    "회원 상세 · AI 요약 · 동의 없음",
    "회원 상세 · AI 요약 · 아직 없음",
    "회원 상세 · 대표",
    "회원 목록 · 강사",
    "회원 목록 · 만료",
    "회원 목록 · 대표",
    "센터에 등록되지 않은 회원",
    "센터에 등록되지 않은 회원 · 강사",
    "회원 상세 · 여정",
    "체형분석 목록",
    "체형분석 상세 빈 이력",
    "비포애프터 상세 저장 이력",
    "더보기 탭",
    "더보기 탭 · 강사",
    "더보기 탭 · 개인 모드",
    "더보기 탭 · 소속 확인 실패",
    "더보기 탭 · 앱 업데이트 안내",
    "더보기 탭 · 만료일 순서 확인",
    "더보기 탭 · 일정 색상",
    "더보기 탭 · 화면 설정 · 글자 크기",
    "더보기 탭 · 알림 설정 · 켜짐",
    "더보기 탭 · 알림 설정 · 꺼짐",
    "더보기 탭 · 알림 설정 · 폰 미등록",
    "더보기 탭 · 보니따 공지 팝업",
    "듀엣 출석 확인",
    "더보기 탭 · 묶음 펼침",
    "더보기 탭 · PC",
    "더보기 탭 · PC · 화면 고름",
    "더보기 탭 · PC · 웨이프리 홍보 관리",
    "더보기 탭 · 강사 이름 확정",
    "더보기 탭 · 강사 이름 확정 · 할 것 없음",
    "더보기 탭 · 묶음 펼침 · 매니저",
    "더보기 탭 · 묶음 펼침 · 강사",
    "더보기 탭 · 묶음 펼침 · 총괄매니저",
    "더보기 탭 · 총괄매니저",
    "더보기 탭 · 백업",
    "더보기 탭 · 백업 · 크기 경고",
    "더보기 탭 · 백업 · 한도 넘음",
    "더보기 탭 · 월간 리포트",
    "더보기 탭 · 월간 리포트 · 지난달 못 읽음",
    "더보기 탭 · 월간 리포트 · 조회 실패",
    "담당 인계",
    "담당 인계 · 미확정 수업",
    "더보기 탭 · 월간 리포트 · 개인 모드",
    "더보기 탭 · 센터 정보",
    "더보기 탭 · 센터 정보 · 개인 모드",
    "더보기 탭 · 센터 정보 · 강사",
    "센터 회원 상세",
    "센터 회원 상세 · 이력 전부 펼침",
    "센터 회원 상세 · 이력 · 회원권 칩",
    "센터 회원 상세 · 이력 · 대표",
    "센터 회원 상세 · 이력 · 총괄매니저",
    "센터 회원 상세 · 이력 · FC매니저",
    "센터 회원 상세 · 다음 수업 수업료",
    "센터 회원 상세 · 이름 수정",
    "센터 회원 상세 · 앱 취소 횟수",
    "일정 탭 · 회원 취소 N건",
    "취소 횟수 추가 · 경고 · 대표",
    "취소 횟수 추가 · 경고 · 담당 강사",
    "취소 횟수 추가 · 강사 재량 다 씀",
    "수업 관리 · 회원 취소 (개인)",
    "수업 관리 · 회원 취소 (듀엣 한 명)",
    "수업 관리 · 회원 취소 확인함",
    "오늘의 한 문장 · 접힘",
    "오늘의 한 문장 · 펼침",
    "일정 탭 · 이사님 전달사항",
    "이사님 전달사항 · 대표 설정",
    "이사님 전달사항 · 비어 있음",
    "이사님 전달사항 · 저장 실패",
    "일정 탭 · 강사 알림함 띠",
    "강사 알림함 시트",
    "강사 알림함 시트 · 열지 못함",
    "운영 설정 · 회원 앱 수업 취소",
    "운영 설정 · 수업 후 별점 집계",
    "플로우 PT 발급 대기",
    "운영 설정 · 수업 후 별점 집계 · 지점별",
    "수업 별점 · 점장 · 이 달",
    "더보기 탭 · 점장",
    "운영 설정 · 수업 후 별점 집계 · 읽지 못함",
    "센터 회원 상세 · 보관 가능",
    "센터 회원 상세 · 보관 확인",
    "센터 회원 상세 · 보관됨",
    "센터 회원 상세 · 대표",
    "센터 회원 상세 · 차감 보정 확인",
    "센터 회원 상세 · 발급 취소 확인",
    "센터 회원 상세 · 연락처 수정",
    "센터 회원 상세 · 강사 · 연락처 수정",
    "센터 회원 상세 · 잔여 조정",
    "센터 회원 상세 · 만료일 변경",
    "센터 회원 상세 · 매니저",
    "센터 회원 상세 · 담당 변경",
    "전면 오버레이 겹침",
    "센터 회원 상세 · 세션업",
    "센터 회원 상세 · 세션업 · 기간 예외",
    "센터 회원 상세 · 세션업 · 기간 종료 (매니저)",
    "센터 회원 상세 · 양도",
    "센터 회원 상세 · 양도 · 동명이인",
    "센터 회원 상세 · 양도 · 듀엣 차단",
    "센터 회원 상세 · 듀엣",
    "센터 회원 상세 · 일부 이력 실패",
    "센터 회원 상세 · 조회 실패",
    "센터 회원 상세 · 회원권 없음",
    "이달 예상 급여",
    "이달 예상 급여 · 주 접힘",
    "이달 예상 급여 · 급여명세서 받음",
    "이달 예상 급여 · 빈 달",
    "이달 예상 급여 · 조회 실패",
    "예상 급여 카드",
    "예상 급여 카드 · 공제 없음",
    "예상 급여 카드 · 자료 누락",
    "예상 급여 카드 · 인센",
    "이달 예상 급여 · 수업료 외",
    "이달 예상 급여 · 명세",
    "예상 급여 카드 · 예정 포함",
    "예상 급여 카드 · 큰 글씨",
    "이달 예상 급여 · 확정 대기 · 보정",
    "이달 예상 급여 · 큰 글씨",
    "공지사항 · 대표",
    "공지사항 · 강사",
    "공지사항 · 새 공지",
    "공지 팝업 · 중요",
    "공지 팝업",
    "예상 급여 카드 · 조회 실패",
    "출석 체크",
    "출석 체크 · 확인",
    "출석 체크 · 회원권 없음",
    "출석 체크 · 조회 실패",
    "회원 목록 · 강사",
    "회원 목록 · 소속 강사",
    "회원 목록 · 소속 강사 · 전체",
    "회원 목록 · 소속 강사 · 명부 조회 실패",
    "회원 목록 · 소속 강사 · 명부 조회 실패 · 네트워크",
    "회원 목록 · 강사 · 비어 있음",
    "회원 목록 · 소속 강사 · 처음 불러오는 중",
    "회원권 발급",
    "회원권 발급 · 같은 이름 여러 회차",
    "회원권 발급 · 같은 이름 여러 회차 · 펼침",
  "회원권 발급 · 바로 적기",
    "회원권 발급 · 상품 검색",
    "회원권 발급 · 상품 관리",
    /* 복합결제 (2026-10-27). 금액 칸 넷 · 결제 합계 · 잔금이 한 화면에 선다. */
    "회원권 발급 · 복합결제",
    "회원권 발급 · 복합결제 · 잔금 직접 수정",
    "회원권 발급 · 복합결제 · 확인",
    "회원권 발급 · 기타결제",
    "회원권 발급 · 듀엣 꺼짐",
    "회원권 발급 · 듀엣",
    "회원권 발급 · 듀엣 · 상대 없음",
    "회원권 발급 · 듀엣 · 확인",
    "회원권 발급 · 듀엣 · 카테고리 어긋남",
    "회원권 발급 · 2:1 인데 듀엣 아님",
    "회원권 발급 · 듀엣 · 이미 회원권 있음",
    "회원권 발급 · 기준값과 다름",
    "회원권 발급 · 직접 단가",
    "회원권 발급 · 상품 단가",
    "회원권 발급 · 상품 단가 · 확인",
    "회원권 발급 · 서비스 기준 넘음",
    "회원권 발급 · 풀방금액 없음",
    "회원권 발급 · 확인",
    "회원권 발급 · 확인 · 현금",
    /* 강사 기준 단가 직접 입력 · 결제 수단 기본값 없음 (2026-11-07). */
    "회원권 발급 · 기준 단가 직접 입력",
    "회원권 발급 · 기준 단가 직접 입력 · 확인",
    "회원권 발급 · 결제 수단 미선택",
    "회원권 발급 · 조회 실패",
    "강사 관리",
    "강사 관리 · 계정 교체",
    "강사 관리 · 총괄매니저 지정",
    "강사 관리 · FC매니저 지점 여럿",
    "강사 관리 · FC매니저 지점 0개",
    "강사 관리 · 비밀번호 재설정",
    "강사 관리 · 비밀번호 재설정 보냄",
    "강사 관리 · 총괄매니저 지정 · 옛 앱",
    "강사 관리 · 총괄매니저 해제",
    "강사 관리 · 총괄매니저가 본 화면",
    "강사 관리 · 추가 · 동명 퇴사자",
    "강사 관리 · 수정",
    "강사 관리 · 부원장 지정",
    "강사 관리 · 본인",
    "강사 관리 · 퇴사자",
    "강사 관리 · 추가",
    "강사 관리 · 추가 · 계정 찾음",
    "강사 관리 · 추가 · 이미 소속",
    "강사 관리 · 추가 · 계정 없음",
    "강사 관리 · 조회 실패",
    "강사 관리 · 강사 없음",
    "회원 관리",
    "회원 관리 · 검색 결과 없음",
    "회원 관리 · 등록",
    "회원 관리 · 이미 있는 회원",
    "회원 관리 · 동명이인 확인",
    "회원 관리 · 지점 조회 실패",
    "회원 관리 · 지점 없음",
    "회원 관리 · 심사용 · 대표",
    "회원 관리 · 심사용 · FC매니저",
    "회원 관리 · 소속 확인 실패",
    "회원 관리 · 강사 칩 · 대표",
    "회원 관리 · 강사 칩 · 총괄매니저",
    "지점 회원 현황 · FC매니저",
    "지점 회원 현황 · 조회 실패",
    "지점 회원 현황 · 관리 지점 없음",
    "회원 관리 · 강사 칩 · FC매니저",
    "회원 관리 · 강사 칩 · 한 강사",
    "회원 관리 · 강사 칩 · 담당 미지정",
    "회원 관리 · 강사 칩 · 활성 없음 펼침",
    "회원 관리 · 강사 칩 · 검색",
    "회원 관리 · 강사 칩 · 회원권 조회 실패",
    "회원 관리 · 보관된 회원",
    "더보기 탭 · 매니저",
    "회원권 상품",
    "회원권 상품 · 폰 폭",
    "회원권 상품 · 소속 확인 실패",
    "이관 서비스 보정 · 미리보기",
    "이관 서비스 보정 · 보정할 것 없음",
    "이관 초기화 · 미리보기",
    "이관 초기화 · 끝",
    "잔여 점검 · 안 맞음",
    "잔여 점검 · 전부 맞음",
    "번호 점검",
    "번호 점검 · 이상 없음",
    "번호 점검 · 조회 실패",
    "만료 회원 · 강사",
    "만료 회원 · 조회 실패",
    "재등록 레이더",
    "재등록 레이더 · 점장",
    "재등록 레이더 · 면담 화면",
    "재등록 레이더 · PC",
    "매출 인센 · 강사",
    "매출 인센 · 강사 · 그룹 입력",
    "매출 인센 · 강사 · 예전 메모 고치기",
    "FC 복지 수업 · 강사",
    "FC 복지 수업 · FC",
    "매출 인센 · FC · PC",
    "담당 강사",
    "담당 강사 · 빠진 회원",
    "담당 강사 · 아직 안 돌았음",
    "담당 강사 · 조회 실패",
    "감사 로그",
    "감사 로그 · 전체 이력",
    "감사 로그 · 이상 없음",
    "감사 로그 · 조회 실패",
    "감사 로그 · 소속 확인 실패",
    "회원 앱",
    "회원 앱 · 대기 없음",
    "회원 앱 · 권한 없음",
    "회원 앱 · 조회 실패",
    "회원 앱 · 점검 어긋남",
    "발급 내역",
    "발급 내역 · PC",
    "발급 내역 · 취소 · 이관 제외",
    "발급 내역 · 빈 달",
    "발급 내역 · 조회 실패",
    "발급 내역 · 이름 조회 실패",
    "급여 집계",
    "급여 집계 · 강사 펼침",
    "급여 집계 · 회원별",
    "급여 집계 · 회원별 · 날짜",
    "급여 집계 · 두 지점",
    "급여 집계 · 두 지점 · PC",
    "급여 집계 · 두 지점 · 지점 조정 · PC",
    "급여 집계 · 정산 모드 · PC",
    "급여 집계 · 정산 모드 · 강사 줄",
    "급여 집계 · 계좌 · PC",
    "급여 집계 · 두 지점 · 확정 보류",
    "급여 집계 · 두 지점 · 명세서 지점별",
    "급여 집계 · 수업료 외 · PC",
    "급여 집계 · 수업료 외",
    "급여 집계 · 명세 · PC",
    "급여 집계 · 확정됨",
    "급여 집계 · 정산 점검",
    "급여 집계 · 정산 점검 미완료",
    "급여 집계 · 지급 완료 · 이력",
    "급여 집계 · 자료 누락",
    "급여 집계 · 이관 전",
    "급여 집계 · 빈 달",
    "급여 집계 · 조회 실패",
    "급여 집계 · 이름 조회 실패",
    "급여 집계 · 소속 확인 실패",
    "엑셀 이관",
    "엑셀 이관 · 올리기 전 확인",
    "엑셀 이관 · 양식 열 없음",
    "엑셀 이관 · 업로드 결과",
    "엑셀 이관 · 센터 정보 조회 실패",
    "엑셀 이관 · 소속 확인 실패",
  ]);
  for (const item of cases) {
    await t.test(item.name, () => {
      let markup = "";
      assert.doesNotThrow(() => { markup = renderToStaticMarkup(item.element); }, ReferenceError);
      assert.ok(markup.length > 0, `${item.name} rendered empty markup`);
    });
  }
});

test("the product catalog is reachable only where it should be", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  // 대표는 들어갈 수 있다.
  assert.match(markupOf("더보기 탭"), /회원권 상품/);

  // 강사와 개인 모드 사용자에게는 진입점 자체가 없다. 항목이 없으면
  // setView 로 들어갈 길도 함께 닫힌다.
  assert.doesNotMatch(markupOf("더보기 탭 · 강사"), /회원권 상품/);
  assert.doesNotMatch(markupOf("더보기 탭 · 개인 모드"), /회원권 상품/);

  // 소속을 읽지 못한 상태는 역할도 모르는 상태라, 항목을 남기면 강사에게도
  // 대표 전용 메뉴가 드러난다. 항목은 숨기고 배너 한 자리에서만 말한다.
  const unknown = markupOf("더보기 탭 · 소속 확인 실패");
  assert.doesNotMatch(unknown, /회원권 상품/);
  assert.match(unknown, /소속 정보를 불러오지 못했습니다/);
  assert.match(unknown, /다시 시도/);

  // 재시도가 성공해 대표로 확정되면 같은 화면에 항목이 돌아오고 배너는 사라진다.
  const recovered = markupOf("더보기 탭");
  assert.match(recovered, /회원권 상품/);
  assert.doesNotMatch(recovered, /소속 정보를 불러오지 못했습니다/);

  // 배너는 역할과 무관하다 -- 강사도 같은 안내를 받는다.
  assert.doesNotMatch(markupOf("더보기 탭 · 강사"), /소속 정보를 불러오지 못했습니다/);
  const locked = markupOf("회원권 상품 · 소속 확인 실패");
  assert.match(locked, /소속을 확인하지 못했습니다/);
  assert.match(locked, /다시 시도/);
  assert.doesNotMatch(locked, /추가/, "잠긴 상태에서는 추가 버튼이 없어야 한다");
});

test("the october migration is the owner's alone and never writes before it has shown what it will write", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  /* 한 번 올리면 센터 전체의 회원과 회원권이 만들어진다. 매니저·강사에게는
     진입점이 없어야 하고, 항목이 없으면 setView 로 들어갈 길도 닫힌다. */
  /* 2026-10-10 부터 "대표 설정" 묶음 안이고 이름은 "이관 데이터" 다. 그 묶음은
     접힌 채로 시작하므로 펼친 화면에서 본다 -- 접힘은 숨김이 아니다. */
  assert.match(markupOf("더보기 탭 · 묶음 펼침"), /이관 데이터/);
  assert.doesNotMatch(markupOf("더보기 탭 · 묶음 펼침 · 매니저"), /이관 데이터/);
  assert.doesNotMatch(markupOf("더보기 탭 · 묶음 펼침 · 강사"), /이관 데이터/);
  assert.doesNotMatch(markupOf("더보기 탭 · 개인 모드"), /이관 데이터/);
  assert.doesNotMatch(markupOf("더보기 탭 · 소속 확인 실패"), /이관 데이터/);

  // 소속을 읽지 못하면 다른 센터에 회원을 올릴 수 있다. 그 상태는 잠근다.
  const locked = markupOf("엑셀 이관 · 소속 확인 실패");
  assert.match(locked, /소속을 확인하지 못했습니다/);
  assert.doesNotMatch(locked, /파일 고르기/, "잠긴 상태에서는 파일을 고를 수 없어야 한다");

  /* 지점과 강사를 못 읽은 채로 올리면 모든 행이 "찾을 수 없습니다"로
     실패하고, 대표는 자기 파일을 의심하게 된다. 그 전에 말한다. */
  const unreadable = markupOf("엑셀 이관 · 센터 정보 조회 실패");
  assert.match(unreadable, /센터 정보를 불러오지 못했습니다 \(코드 permission-denied\)/);
  assert.doesNotMatch(unreadable, /파일 고르기/);

  /* 쓰기 전에 몇 행이 올라가고 몇 행이 왜 안 되는지 먼저 보여준다 -- 원장은
     append-only 라 올린 뒤에는 되돌릴 수 없다. */
  const preview = markupOf("엑셀 이관 · 올리기 전 확인");
  assert.match(preview, /올리기 전에 확인/);
  assert.match(preview, /3행 올리기/);
  assert.match(preview, /지점을 찾을 수 없습니다/);
  assert.match(preview, /4행/, "고칠 줄 번호가 보여야 한다");

  // 열 하나가 없으면 그 열을 쓰는 모든 행이 실패한다. 한 번에 말하고 막는다.
  const missing = markupOf("엑셀 이관 · 양식 열 없음");
  assert.match(missing, /양식의 열이 없습니다: 연락처 · 지점/);
  assert.match(missing, /disabled=""[^<]*>0행 올리기<\/button>/, "올릴 행이 없으면 버튼이 잠겨 있어야 한다");

  // 성공과 실패를 한 화면에서 센다. 실패한 행만 고쳐 다시 올리면 된다.
  const result = markupOf("엑셀 이관 · 업로드 결과");
  assert.match(result, /118/);
  assert.match(result, /같은 이름의 강사가 둘 이상입니다/);
  assert.match(result, /이미 올라간 행입니다/);
  assert.match(result, /다시 올려도 두 번 저장되지 않습니다/);
});

test("a deputy's pay basis is stated instead of an amount that is never used", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  /* 부원장은 카테고리도 누적도 보지 않고 계약 금액의 5:5 를 받는다. 목록에
     풀방금액을 그대로 두면 그 금액이 지급되는 것으로 읽힌다. */
  const list = markupOf("강사 관리");
  assert.match(list, /풀방금액 4\.5만원 · 회당/, "부원장이 아닌 강사는 금액 그대로");
  /* 부원장 줄만 본다 -- "4.5만원"에도 "5만원"이 들어 있어, 화면 전체에서
     찾으면 다른 강사의 금액을 보고 통과한다. */
  const deputyRow = list.slice(list.indexOf("최소연"), list.indexOf("최소연") + 400);
  assert.match(deputyRow, /계약 금액의 5:5 \(공급가액 기준\)/);
  assert.doesNotMatch(deputyRow, /만원 · 회당/, "부원장 자리에 쓰이지 않는 금액이 남으면 안 된다");

  const editing = markupOf("강사 관리 · 부원장 지정");
  assert.match(editing, /부원장은 계약 금액의 50%를 회당 단가로 받습니다/);
  /* 카드 결제는 부가세를 뺀 공급가액이 기준이다. 결제 수단 하나로 회당 단가가
     9% 움직이므로, 지정하는 자리에서 그 사실이 보여야 한다. */
  assert.match(editing, /카드 결제는 부가세를 뺀 공급가액이 기준입니다/);
  // 체크하면 금액 칸은 잠긴다. 넣어도 쓰이지 않는 숫자를 받으면 안 된다.
  assert.match(editing, /disabled=""[^>]*placeholder="4\.5"|placeholder="4\.5"[^>]*disabled=""/);
  // 적용 시점을 말한다 -- 그 강사의 앱은 소속 정보를 다시 읽을 때부터 안다.
  assert.match(editing, /소속 정보를 다시 읽는 때부터/);

  /* 본인은 지정하지 못한다. 눌러도 거부되는 칸을 열어 두면 고장으로 보인다.
     퇴사 버튼도 없다 -- 대표가 자기 소속을 회수하면 그 센터에 대표가 없어지고
     되돌릴 문이 아무 데도 없다. */
  const self = markupOf("강사 관리 · 본인");
  assert.doesNotMatch(self, /부원장/);
  assert.doesNotMatch(self, /퇴사 처리/);
});

test("a deduction says why it was worth what it was worth", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  /* 같은 카테고리인데 금액이 다른 회차가 한 화면에 함께 온다. 사유가 없으면
     강사는 계산이 틀린 것으로 읽는다. 다시 계산할 수도 없다 -- 그때의 누적
     횟수는 계속 올라가 사라진다. */
  const pay = markupOf("이달 예상 급여");
  assert.match(pay, /누적 20회 미만 — 신규 단가/);
  assert.match(pay, /서비스 — 지급 기준을 넘은 회차/);
  assert.match(pay, /부원장 5:5/);
  assert.match(pay, /기준 단가/);

  // 분쟁이 생겼을 때 여는 화면에도 같은 근거가 붙는다 -- 대표 · 총괄매니저에게만.
  // 강사 · FC매니저에게는 줄별 금액과 단가(판정 이름 포함)를 숨긴다 (2026-11-04 대표).
  assert.match(markupOf("센터 회원 상세 · 이력 · 대표"), /기준 단가/);
  assert.doesNotMatch(markupOf("센터 회원 상세"), /기준 단가/);
});

test("the payroll summary is the owner's, and says out loud what it did not count", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  /* 센터 전체의 급여는 한 사람의 것이 아니다. 항목이 없으면 setView 로 들어갈
     길도 함께 닫힌다. */
  assert.match(markupOf("더보기 탭"), /급여 집계/);
  assert.doesNotMatch(markupOf("더보기 탭 · 매니저"), /급여 집계/);
  assert.doesNotMatch(markupOf("더보기 탭 · 강사"), /급여 집계/);
  assert.doesNotMatch(markupOf("더보기 탭 · 개인 모드"), /급여 집계/);
  assert.doesNotMatch(markupOf("더보기 탭 · 소속 확인 실패"), /급여 집계/);

  const summary = markupOf("급여 집계");

  /* 대표가 이 숫자를 최종 급여로 읽으면 매달 정산이 어긋난다. 빠진 항목을
     이름으로 적는다 -- "일부 항목 제외" 같은 문구로는 읽히지 않는다. */
  /* 2026-11-21: 확정된 매출 인센 · FC 복지 수업료는 "수업료 외" 로 합산한다 -- 빠진 것은 셋만 남았다. */
  /* 2026-12-04: 간부 인센도 수업료 외로 들어온다 -- 빠진 것은 둘. */
  assert.match(summary, /회원권 수업료 · 저장한 그룹 수업료 · 확정된 매출 인센과 FC 복지 수업료 · 간부 인센\(수업료 외\)을 합산합니다\. 아래 항목은 별도 정산입니다\./);
  for (const missing of ["바우처 조정", "노쇼"]) {
    assert.match(summary, new RegExp(missing), missing);
  }
  // 합계 숫자는 뺐다 (2026-12-09 대표: "토탈은 중요하지 않음").
  assert.doesNotMatch(summary, /수업료 합계/);

  /* 합계(₩665,000 · 수업 25회 · 강사 2명) 줄은 뺐다 (2026-12-09). */
  assert.match(summary, /센터 전체 CSV/);

  /* 펼치기 전에는 아무 내역도 없다. */
  assert.doesNotMatch(summary, /1:1 재등록\(이벤트\)/);

  /* ── 펼치면 단가별이 먼저 ──────────────────────────────────────────────
     대표가 급여를 맞추는 단위는 "이 강사가 이 단가로 몇 회" 다. 카테고리별·
     판정별은 **왜 그 단가인지**를 설명하는 자리라 [상세] 안으로 들어갔다 --
     설명이 기본이면 맞추는 숫자가 그 아래로 밀린다. */
  const opened = markupOf("급여 집계 · 강사 펼침");
  const prices = ["₩55,000", "₩30,000", "₩25,000", "₩5,000"].map((label) => opened.indexOf(label));
  assert.ok(prices.every((at) => at >= 0), "펼치면 단가별 내역이 나온다");
  assert.deepEqual(prices.slice().sort((a, b) => a - b), prices, "비싼 단가가 앞이다");
  // 횟수와 금액이 단가 옆에 붙는다. 9회 × 25,000 = 225,000.
  assert.match(opened, /9회/);
  assert.match(opened, /₩225,000/);

  /* 단가 옆에 왜 그 금액인지가 짧게 붙는다. 긴 문구는 한 줄을 다 차지해서
     숫자를 밀어낸다. */
  assert.match(opened, /부원장 5:5/);
  assert.match(opened, /신규 · 누적 20회 미만/);
  assert.match(opened, /재등록 이벤트/);

  /* 카테고리별·판정별은 [상세] 안이다. 그 안에서는 확정본 단가표의 순서로
     선다 -- 금액순이면 달마다 줄 순서가 달라지고, 옛 엑셀과 맞추던 눈이 줄을
     잃는다. */
  assert.match(opened, /상세 — 카테고리별 · 판정별/);
  const details = opened.slice(opened.indexOf("상세 — 카테고리별 · 판정별"));
  const order = ["1:1 재등록(이벤트)", "1:1 재등록(정상)", "서비스"]
    .map((label) => details.indexOf(label));
  assert.ok(order.every((at) => at >= 0), "상세에 카테고리별 내역이 있다");
  assert.deepEqual(order.slice().sort((a, b) => a - b), order, "단가표 순서 그대로");
  // 한 카테고리(이벤트 13회) 안에서 단가가 둘로 갈려도 합계는 항목의 합이다.
  assert.match(details, /₩345,000/);

  /* 카테고리만 보면 "이벤트페이 13회 34만원" 이고, 그 상품의 기준 단가는 30,000
     이라 계산이 틀린 것처럼 읽힌다. 왜 섞였는지는 판정이 답한다. */
  assert.match(details, /적용된 단가 판정/);
  assert.match(details, /누적 20회 미만 — 신규 단가/);
  assert.match(details, /기준 단가/);

  /* ── 회원별 보기 ──────────────────────────────────────────────────────
     정산 문의는 회원 단위로 온다 -- "이 회원 몇 회 했죠?" 가 먼저이고 단가는
     그다음이다. */
  const byClient = markupOf("급여 집계 · 회원별");
  assert.match(byClient, /김하나/);
  assert.match(byClient, /1:1 PT 20회/, "회원권 이름이 선다");
  assert.match(byClient, /이두리/);
  assert.match(byClient, /1:1 PT 10회/);
  /* **같은 회원권인데 단가가 갈리면 줄이 나뉜다.** 한 줄로 합치면 그 줄의
     "횟수 × 단가" 가 금액과 맞지 않고, 대표가 손으로 검산하는 자리가 그것이다.
     김하나의 pass-a 는 25,000 9회 · 30,000 4회 · 서비스 5,000 2회 로 세 줄이다. */
  for (const amount of ["₩225,000", "₩120,000", "₩10,000"]) {
    assert.match(byClient, new RegExp(amount), amount);
  }

  // 회원 줄을 누르면 그 회차의 날짜가 선다.
  const withDates = markupOf("급여 집계 · 회원별 · 날짜");
  // 30,000 짜리 네 회차는 9/2 ~ 9/5 다. 시각까지 적는다 -- 같은 날 두 번도 있다.
  for (const day of ["9.2 10:00", "9.3 10:00", "9.4 10:00", "9.5 10:00"]) {
    assert.ok(withDates.includes(day), `수업 날짜 ${day} 가 보여야 한다`);
  }

  /* 내보내기는 셋이다 -- 강사 한 명 · 지점 전체 · 센터 전체. 한 장으로만
     뽑히면 강사에게 남의 급여가 함께 나간다. */
  assert.match(opened, /CSV/);
  assert.match(markupOf("급여 집계 · 두 지점"), /반송점 전체 CSV/);

  /* 이관 전에는 모든 강사-회원 쌍이 0 에서 시작해 판정 3 이 먼저 걸린다. 그래서
     이벤트페이도 2:1 재등록도 전부 25,000 이 되는데, 화면이 말하지 않으면 대표는
     계산이 고장 났다고 읽는다. 실제로 그렇게 읽혔다. */
  const beforeMigration = markupOf("급여 집계 · 이관 전");
  assert.match(beforeMigration, /이 달은 모든 수업이 신규 단가\(25,000원\)입니다/);
  assert.match(beforeMigration, /누적 20회 미만이면 상품과 무관하게 신규 단가/);
  // 무엇을 하면 풀리는지까지 말한다. 이유만 알려 주고 끝내면 기다리게 된다.
  assert.match(beforeMigration, /강사누적진행/);

  /* 단가가 이미 갈리고 있는 달에는 붙이지 않는다 -- 붙이면 틀린 말이 된다. */
  assert.doesNotMatch(opened, /이 달은 모든 수업이 신규 단가/);
  assert.doesNotMatch(markupOf("급여 집계 · 빈 달"), /이 달은 모든 수업이 신규 단가/);

  /* 한 강사가 두 지점에서 수업하면 지점 묶음에 두 번 나온다. 급여는 한 번
     주므로 지급할 금액이 어느 줄인지 화면이 말해야 한다. */
  const branches = markupOf("급여 집계 · 두 지점");
  assert.match(branches, /반송점/);
  assert.match(branches, /센텀점/);
  assert.match(branches, /강사별 합계 \(전 지점\)/);
  assert.match(branches, /입금은 지점마다 따로예요/);
  assert.doesNotMatch(markupOf("급여 집계"), /강사별 합계 \(전 지점\)/, "한 지점이면 묶지 않는다");

  /* 0원짜리 정산과 "읽지 못했다"가 같은 화면이면 대표는 그 달에 수업이 없었다고
     읽는다. */
  assert.match(markupOf("급여 집계 · 빈 달"), /이 달에 정산할 수업이 없습니다/);
  const failed = markupOf("급여 집계 · 조회 실패");
  assert.match(failed, /급여를 불러오지 못했습니다 \(코드 permission-denied\)/);
  assert.match(failed, /0원이 아니라 읽지 못한 것입니다/);
  assert.doesNotMatch(failed, /수업료 합계/);

  // 이름을 못 읽어도 금액은 보여준다. 이름 때문에 그날 정산을 못 하면 안 된다.
  const noNames = markupOf("급여 집계 · 이름 조회 실패");
  assert.match(noNames, /이름을 불러오지 못해 일부가 코드로 보입니다/);
  assert.match(noNames, /₩[1-9][\d,]*/, "강사별 금액은 그대로");

  // 다른 센터의 급여를 볼 수 있는 상태는 잠근다.
  const locked = markupOf("급여 집계 · 소속 확인 실패");
  assert.match(locked, /소속을 확인하지 못했습니다/);
  assert.doesNotMatch(locked, /CSV 내려받기/);
});

test("the audit log shows the odd ones first, and never a name it stored itself", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  // 센터 전체의 조작 이력은 한 사람의 것이 아니다. 매니저도 못 본다.
  /* 감사 로그는 "점검" 묶음 안이고, 그 묶음은 접힌 채로 시작한다. 펼친
     화면에서 본다 -- 접힘은 역할로 숨기는 것과 다른 일이다. */
  assert.match(markupOf("더보기 탭 · 묶음 펼침"), /감사 로그/);
  assert.doesNotMatch(markupOf("더보기 탭 · 묶음 펼침 · 매니저"), /감사 로그/);
  assert.doesNotMatch(markupOf("더보기 탭 · 묶음 펼침 · 강사"), /감사 로그/);
  assert.doesNotMatch(markupOf("더보기 탭 · 개인 모드"), /감사 로그/);

  const audit = markupOf("감사 로그");

  /* 전체 이력보다 목록이 먼저다. 백 줄을 눈으로 훑는 일은 아무도 하지 않고,
     3중 대조가 매달 늦어지는 이유가 그것이다. */
  for (const section of [
    "기준값 조정 발급", "바우처 결제", "장기 미차감 회원권",
    "발급 취소 · 보정", "부원장 · 단가 변경", "이관 업로드",
  ]) {
    assert.match(audit, new RegExp(section.replace(/ /g, "\\s*")), section);
  }
  assert.ok(audit.indexOf("기준값 조정 발급") < audit.indexOf("전체 이력"), "목록이 이력보다 위다");

  // 무엇이 기준과 다른지가 함께 있어야 고칠 수 있다.
  assert.match(audit, /회차 20 → 18/);
  assert.match(audit, /금액 130만원 → 110만원/);
  // 기준이 없는 이관분은 지어내지 않고 센다.
  assert.match(audit, /상품을 가리키지 않는 회원권 1건은 기준이 없어 대조하지 않았습니다/);
  assert.match(audit, /인센 10% 를 손으로 조정하는 대상입니다/);
  assert.match(audit, /잔여가 남았는데 30일 넘게 차감이 없는 건입니다/);

  /* 되돌린 건은 원장에서 읽는다 -- 감사 로그에 한 벌 더 쓰지 않는다. 원래
     기록이 남아 있다는 사실을 화면이 말해야, 대표가 "지웠다"로 읽지 않는다. */
  assert.match(audit, /원래 기록은 지워지지 않고 함께 남아 있습니다/);
  assert.match(audit, /차감 보정/);
  assert.match(audit, /발급 취소/);
  assert.match(audit, /강사가 다른 회원을 눌렀습니다/, "왜 되돌렸는지가 목록에 보인다");
  assert.match(audit, /20회 회수/);

  /* 기록에는 id 만 있고 이름은 화면이 붙인다. 이름이 보인다는 것은 join 이
     되고 있다는 뜻이고, 저장된 것이 아니라는 뜻이다. */
  assert.match(audit, /김하나/);
  assert.match(audit, /정예진/);

  const history = markupOf("감사 로그 · 전체 이력");
  // 감사 로그와 원장이 한 줄기로 합쳐진다.
  assert.match(history, /풀방금액 변경/);
  assert.match(history, /4\.5만원 → 5만원/);
  assert.match(history, /부원장/);
  assert.match(history, /이관 업로드/);
  assert.match(history, /성공 118 · 실패 2/);
  assert.match(history, /회원권 발급/);
  assert.match(history, /담당 강사 변경/);
  assert.match(history, /차감/);
  assert.match(history, /누적 20회 미만 — 신규 단가/, "왜 그 금액이었는지가 이력에도 온다");
  assert.match(history, /대표/, "누가 했는지에 역할이 붙는다");

  // 빈 목록은 좋은 소식이다. 그래서 그렇게 말해야 한다.
  const clean = markupOf("감사 로그 · 이상 없음");
  assert.ok((clean.match(/이상 없음/g) || []).length >= 4, "비어 있는 목록마다 말한다");

  /* "이상이 없다"와 "읽지 못했다"가 같은 화면이면 감사 화면은 아무것도 감사하지
     못한다. */
  const failed = markupOf("감사 로그 · 조회 실패");
  assert.match(failed, /이력을 불러오지 못했습니다 \(코드 permission-denied\)/);
  assert.match(failed, /이상이 없는 것이 아니라 읽지 못한 것입니다/);
  assert.doesNotMatch(failed, /이상 없음/);

  const locked = markupOf("감사 로그 · 소속 확인 실패");
  assert.match(locked, /소속을 확인하지 못했습니다/);
  assert.doesNotMatch(locked, /전체 이력/);
});

test("a mistake is undone by adding to the ledger, never by erasing it", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  /* 되돌리기는 대표만 한다. 강사가 스스로 되돌릴 수 있으면 기록의 의미가 없다 --
     잘못 누른 사람이 그것을 지울 수 있다는 뜻이기 때문이다. */
  const asInstructor = markupOf("센터 회원 상세");
  assert.doesNotMatch(asInstructor, />보정</);
  assert.doesNotMatch(asInstructor, /발급 취소/);

  const asOwner = markupOf("센터 회원 상세 · 대표");
  assert.match(asOwner, />보정</);
  assert.match(asOwner, /발급 취소/);

  /* 되돌려진 차감은 지우지 않는다. 취소선을 긋고 흐리게 둔다 -- 잘못 눌렀다는
     사실 자체가 사라지면 그것도 기록이 아니다. */
  assert.match(asOwner, /line-through/);
  assert.match(asOwner, /차감 보정/);
  assert.match(asOwner, /강사가 다른 회원을 눌렀습니다/, "왜 되돌렸는지가 이력에 남는다");
  assert.match(asOwner, /−₩30,000/, "급여에서 그만큼이 빠진다");

  /* 이미 차감이 있는 회원권은 취소할 수 없다. 그 수업은 실제로 일어났다.
     눌러도 거부되는 버튼을 두지 않고, 무엇을 먼저 해야 하는지 말한다. */
  assert.match(asOwner, /차감된 회차가 있어 취소할 수 없습니다/);
  assert.match(asOwner, /disabled=""[^<]*>발급 취소</);

  // 둘 다 사유를 받고 확인을 거친다.
  const correcting = markupOf("센터 회원 상세 · 차감 보정 확인");
  assert.match(correcting, /이 차감을 되돌릴까요\?/);
  assert.match(correcting, /사유 \(필수\)/);
  assert.match(correcting, /원래 기록은 지워지지 않습니다/);
  // 사유가 비어 있으면 확인이 열리지 않는다.
  assert.match(correcting, /disabled=""[^<]*>확인</);

  const cancelling = markupOf("센터 회원 상세 · 발급 취소 확인");
  assert.match(cancelling, /이 회원권을 취소할까요\?/);
  assert.match(cancelling, /남은 8회를 거두고/);
});

test("the audit screen's cancellations and corrections come from the ledger", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));

  /* 기능이 생겼으니 "취소할 방법이 없습니다"는 사라져야 한다. 그 문구가 남아
     있으면 대표가 있는 기능을 없다고 읽는다. */
  const audit = renderToStaticMarkup(byName.get("감사 로그"));
  assert.doesNotMatch(audit, /취소할 방법이 없습니다/);
  assert.match(audit, /원래 기록은 지워지지 않고 함께 남아 있습니다/);
});

test("an instructor sees the centre's members, so there is nothing to re-register", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  const mine = markupOf("회원 목록 · 소속 강사");

  /* 기본값은 "내 회원"이다. 120명에서 자기 8명을 찾게 만들면 그 화면은 쓰이지
     않고, 강사는 자기 명단을 따로 만들기 시작한다. */
  /* 픽스처에 만료 회원이 하나 늘었다 (2026-09-27, 소진 표시 확인용). */
  assert.match(mine, /내 회원 2명 · 전체 4명/);
  assert.match(mine, /김하나/, "내 회원은 보인다");
  assert.doesNotMatch(mine, /박서연/, "다른 강사의 회원은 기본값에서 빠진다");

  /* 잔여는 조직 회원권에서만 온다. 기기에 있던 9회(정규 7 + 서비스 2)가 아니라
     회원권의 8회여야 한다 -- 두 숫자가 함께 보이면 어느 것이 맞는지 아무도
     모른다. */
  assert.match(mine, /8/);
  assert.doesNotMatch(mine, /잔여 9/);

  /* 이관 직후에는 연락처가 달라 못 맞춘 같은 사람이 섞인다. 강사가 대표에게
     말할 수 있어야 하므로 수를 먼저 말한다. */
  assert.match(mine, /센터에 등록되지 않은 회원 1명/);
  assert.match(mine, /연락처가 다르게 적혀 못 맞춘 것입니다/);
  assert.match(mine, /기록과 사진은 그대로 남아 있습니다/);

  // 전체로 바꾸면 센터의 모든 회원이 보인다. 경계가 아니라 편의다.
  const all = markupOf("회원 목록 · 소속 강사 · 전체");
  assert.match(all, /내 회원 0명 · 전체 4명/);

  /* 못 읽었으면 빈 목록을 보여주지 않는다. 빈 목록은 "센터에 회원이 없다"로
     읽히고, 그 다음 행동이 바로 다시 등록이다. */
  const failed = markupOf("회원 목록 · 소속 강사 · 명부 조회 실패");
  /* 문구가 사유별로 갈렸다 (2026-10-16). 권한이면 코드가 아니라 **할 일**을
     말한다 -- 자세한 비교는 "a roster we could not read says which kind of
     failure it was" 가 한다. */
  assert.match(failed, /회원권을 불러오지 못했어요/);
  assert.match(failed, /이 기기에 저장된 목록/);
  assert.match(failed, /다시 시도/);
});

test("the schedule settles the lesson, and says what that will cost before it does", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  /* 출석 · 노쇼 · 취소는 화면 상태만 바꾼다. 확정을 눌러야 차감이 나가고, 그
     무게를 누르기 전에 말해야 한다. */
  const before = markupOf("일정 탭 · 소속 · 확정 전");
  assert.match(before, /수업 확정 · 2명 차감/);
  assert.match(before, /확정하면 회원권이 차감되고, 되돌리려면 대표 확인이 필요합니다/);
  // 확정 전에는 출석 · 노쇼 · 취소를 자유롭게 바꿀 수 있다.
  assert.doesNotMatch(before, /disabled=""[^<]*>출석</, "확정 전에는 잠기지 않는다");
  assert.match(before, /전체 출석/, "여러 명은 전원을 정한 뒤 한 번에 확정한다");

  /* 확정 후에는 버튼이 잠긴다. 상태를 바꿔도 이미 나간 차감은 따라오지 않고,
     둘이 어긋나면 어느 것이 맞는지 알 수 없다. */
  const after = markupOf("일정 탭 · 소속 · 확정됨");
  assert.match(after, /data-lesson-done/);
  assert.match(after, /확정됨 · 회원권 차감 완료/);
  assert.match(after, /회원권 1회 차감됨/);
  assert.doesNotMatch(after, /수업 확정 ·/);
  // 확정 뒤에는 출석을 바꾸는 자리가 아예 없다 (완료 화면).
  assert.doesNotMatch(after, /data-attendance-choice/, "확정 후에는 출석을 바꿀 수 없다");
  assert.doesNotMatch(after, /전체 출석/);

  /* 되돌리기는 대표만 본다. 강사가 방금 누른 것을 스스로 지울 수 있으면
     확정이라는 문턱이 의미를 잃는다. 가장 작은 링크로 둔다 (2026-11-17 지시서). */
  assert.doesNotMatch(after, /data-undo-settle/);
  assert.match(markupOf("일정 탭 · 소속 · 확정됨 · 대표"), /data-undo-settle[^>]*>처리 되돌리기/);

  /* 전원 성공 · 일부 성공 · 차감할 것 없음이 서로 다른 문구여야 한다. "0명
     차감"에도 "차감 완료"가 나오면 강사는 끝난 줄 알고 넘어가고, 그 회차는
     아무에게도 지급되지 않는다. */
  const partial = markupOf("일정 탭 · 소속 · 일부만 차감");
  assert.match(partial, /확정됨 · 일부만 차감됨/);
  assert.doesNotMatch(partial, /회원권 차감 완료/);
  /* 토스트가 "아래에서 이유를 확인해 주세요"라고 말하는 그 자리다. 카드에 없으면
     그 안내는 강사를 빈 화면으로 보내는 것이다. */
  assert.match(partial, /박서연/);
  assert.match(partial, /회원권이 없습니다\. 발급 후 출석 체크에서 차감해 주세요/);

  const nothing = markupOf("일정 탭 · 소속 · 차감할 회차 없음");
  assert.match(nothing, /확정됨 · 차감할 회차 없음/);
  assert.doesNotMatch(nothing, /회원권 차감 완료/);

  /* 한 건도 나가지 않았으면 잠그지 않는다. 두 번 차감할 것이 없으므로 다시
     시도해도 안전하고, 잠그면 카드가 굳고 큐가 조용해지는 대가만 남는다. */
  const failed = markupOf("일정 탭 · 소속 · 차감 전원 실패");
  assert.doesNotMatch(failed, /확정됨/);
  assert.match(failed, /차감이 한 건도 나가지 않았습니다/);
  assert.match(failed, /다시 확정/);
  // 원본 코드를 버리지 않는다. 없으면 무엇을 고쳐야 하는지 알 수 없다.
  assert.match(failed, /Missing baseUnitPrice/);
  assert.match(failed, /이 수업은 급여에 들어가지 않습니다/);
  // 잠기지 않았으니 출석도 그대로 바꿀 수 있어야 한다.
  assert.doesNotMatch(failed, /disabled=""[^<]*>둘 다 출석</);

  // 개인 모드에는 조직 회원권이 없다. 확정할 것이 없으므로 블록도 없다.
  const personal = markupOf("일정 탭 · 개인 모드 · 확정 없음");
  assert.doesNotMatch(personal, /수업 확정/);
  assert.doesNotMatch(personal, /대표 확인이 필요합니다/);
  assert.match(personal, /처리 되돌리기/, "개인 모드는 지금 동작 그대로다");
});

test("ErrorBoundary hides diagnostics in production and records a privacy-safe diagnostic event", async () => {
  const source = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  const start = source.indexOf("class Guard extends Component");
  const end = source.indexOf("const inputCls", start);
  const guard = source.slice(start, end);
  assert.match(guard, /!import\.meta\.env\.PROD/);
  assert.match(guard, /일시적인 문제가 발생했어요/);
  assert.match(guard, /showInternalDetails && <button[\s\S]*오류 복사/);
  assert.match(guard, /deviceLog\("ui_render_failed"/);
  assert.match(source, /"recentCard", "surface"/);
  assert.match(guard, /surface === "비포애프터" \? \{ message:/);
  assert.doesNotMatch(guard, /deviceLog\([^)]*msg/);
});

/* deviceLog 는 화이트리스트에 없는 필드를 조용히 버린다. 소속 조회가 실패해도
   errorDomain·errorCode 가 버려지면 어느 계층의 무슨 코드였는지 알 수 없다 --
   원본 코드를 잃는 것은 CLAUDE.md §2 가 금지한 그것이다. 진단이 내보내는
   필드와 화이트리스트가 어긋나면 여기서 실패한다. */
test("every field the organization lookup emits survives deviceLog", async () => {
  const { ORGANIZATION_CONTEXT_LOG_FIELDS, isDeviceLogField } = await screenModule();
  const dropped = ORGANIZATION_CONTEXT_LOG_FIELDS.filter((field) => !isDeviceLogField(field));
  assert.deepEqual(dropped, [], `deviceLog 가 버리는 필드: ${dropped.join(", ")}`);

  // 개인정보는 반대로 절대 통과하면 안 된다 (§7).
  for (const forbidden of ["userId", "email", "name", "token", "identityToken"]) {
    assert.equal(isDeviceLogField(forbidden), false, `${forbidden} 는 진단에 남으면 안 된다`);
  }

  // uid 지문은 값이 아니라 모양이므로 통과해야 한다.
  for (const allowed of ["uidLength", "uidPrefix", "uidSuffix"]) {
    assert.equal(isDeviceLogField(allowed), true, `${allowed} 가 버려지면 세션 uid 를 확정할 수 없다`);
  }

  // 리포지토리 조회 실패가 내보내는 필드(repository-read.js). 하나라도 버려지면
  // "무엇이 어디서 어떤 코드로 실패했는지"가 끊긴다.
  for (const allowed of ["feature", "stage", "path", "errorDomain", "errorCode", "message"]) {
    assert.equal(isDeviceLogField(allowed), true, `${allowed} 가 버려지면 조회 실패를 추적할 수 없다`);
  }
});

test("the member directory shows who is there and who is not", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  const list = markupOf("회원 관리");
  assert.match(list, /김하나/);
  assert.match(list, /이두리/);
  assert.match(list, /반송점/, "지점 이름이 붙어야 한다");

  // 연락처는 뒷 4자리만. 전체 번호가 목록에 늘어서면 곁에서 보는 누구에게나
  // 그대로 읽힌다.
  assert.match(list, /5678/);
  assert.doesNotMatch(list, /01012345678/, "전체 번호가 목록에 드러나면 안 된다");
  assert.doesNotMatch(list, /01099998888/);

  // 상태는 저장값이 아니라 문구로 나온다.
  assert.match(list, /종료/);
  assert.doesNotMatch(list, /ended/);

  // 검색이 빗나가는 것과 아무도 없는 것은 다른 화면이다.
  const empty = markupOf("회원 관리 · 검색 결과 없음");
  assert.match(empty, /검색 결과가 없습니다/);
  assert.doesNotMatch(empty, /등록된 회원이 없습니다/);
  assert.doesNotMatch(empty, /김하나/);
});

test("registration asks for three things and warns about a namesake", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  const add = markupOf("회원 관리 · 등록");
  for (const label of ["이름", "연락처", "지점"]) assert.match(add, new RegExp(label));
  assert.match(add, /반송점/, "지점은 고를 수 있어야 한다");
  assert.match(add, /센텀점/, "매니저도 대표처럼 지점을 고른다");
  /* 생년월일·주소는 받지 않는다 -- 종이 계약서에 있고, 서버에 둘수록 관리
     부담만 는다. 문구로 확인하면 안내문에 걸려 통과해 버리므로, 입력칸 수를
     센다. 이름과 연락처 둘뿐이고 지점은 버튼이다. */
  assert.equal((add.match(/<input/g) || []).length, 2, "등록 화면의 입력칸은 이름·연락처 둘뿐이다");

  const duplicate = markupOf("회원 관리 · 동명이인 확인");
  assert.match(duplicate, /김하나님이 이미 있습니다/);
  assert.match(duplicate, /연락처 뒷자리/);
  assert.match(duplicate, /5678/);
  assert.match(duplicate, /6666/, "같은 이름이 여럿이면 모두 보여준다");
  // 막지 않는다 -- 거부하면 사람이 이름 뒤에 1, 2 를 붙이기 시작한다.
  assert.match(duplicate, /그래도 등록/);
});

test("the member directory is reachable only where it should be", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  // 대표와 FC매니저가 들어갈 수 있다 (2026-09-23).
  assert.match(markupOf("더보기 탭"), /회원 관리/);
  assert.match(markupOf("더보기 탭 · 매니저"), /회원 관리/);
  assert.match(markupOf("더보기 탭 · 매니저"), /회원권 상품/);

  /* 나머지에게는 진입점 자체가 없다. 항목이 없으면 setView 로 들어갈 길도
     닫힌다. 규칙이 같은 경계를 지킨다 (canRegisterClient) -- 보여 주면 눌러도
     거부되는 화면만 나온다. */
  assert.doesNotMatch(markupOf("더보기 탭 · 강사"), /회원 관리/);
  assert.doesNotMatch(markupOf("더보기 탭 · 개인 모드"), /회원 관리/);
  assert.doesNotMatch(markupOf("더보기 탭 · 소속 확인 실패"), /회원 관리/);
  // 급여와 강사 관리는 여전히 대표만이다.
  assert.doesNotMatch(markupOf("더보기 탭 · 매니저"), /급여 집계/);
  assert.doesNotMatch(markupOf("더보기 탭 · 매니저"), /강사 관리/);

  // 소속을 읽지 못하면 목록을 그리지 않고 잠근다 -- 잘못된 센터에 회원이
  // 쌓이는 것이 못 보는 것보다 나쁘다.
  const locked = markupOf("회원 관리 · 소속 확인 실패");
  assert.match(locked, /소속을 확인하지 못했습니다/);
  assert.match(locked, /다시 시도/);
  assert.doesNotMatch(locked, /등록/, "잠긴 상태에서는 등록 버튼이 없어야 한다");
});

/* 조회 실패와 빈 결과가 같은 화면이면, 사용자는 무엇을 해야 할지 알 수 없고
   우리는 원인을 찾을 수 없다. memberships 도 locations 도 그래서 하루씩 걸렸다. */
test("a failed location read does not look like an empty one", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  const failed = markupOf("회원 관리 · 지점 조회 실패");
  assert.match(failed, /지점을 불러오지 못했습니다/);
  assert.match(failed, /permission-denied/, "추적 가능한 코드가 화면에 있어야 한다");
  assert.doesNotMatch(failed, /등록된 지점이 없습니다/);

  const empty = markupOf("회원 관리 · 지점 없음");
  assert.match(empty, /등록된 지점이 없습니다/);
  assert.doesNotMatch(empty, /불러오지 못했습니다/);
  assert.doesNotMatch(empty, /코드/, "없는 것은 오류가 아니므로 코드가 붙지 않는다");
});

/* 강사 관리. 대표만 보고, 대표만 바꾼다 -- 규칙도 같은 경계를 지킨다.
   풀방금액은 1:1 재등록(정상) 한 카테고리의 단가이므로, 화면이 "모든 단가"처럼
   보이면 안 된다. */
test("the instructor screen says what it changes and what it does not", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  const list = markupOf("강사 관리");
  const editing = markupOf("강사 관리 · 수정");
  // 지난달 급여가 움직이지 않는다는 약속이 화면에 있어야 한다.
  assert.match(editing, /이후 차감분부터 적용됩니다/);
  assert.match(editing, /이미 기록된 수업의 급여는 바뀌지 않습니다/);

  assert.match(list, /정예진/);
  assert.match(list, /4\.5만원/, "저장은 원 단위, 표시는 만원 단위다");
  // 직함과 지점과 상태가 한 줄에 선다 -- 대표가 목록에서 판단할 수 있어야 한다.
  assert.match(list, /팀장 · 반송점 · 재직/);

  assert.match(list, /박서연/);
  /* 미설정과 0 은 둘 다 발급을 막는 상태다. 셋인 것은 퇴사자 한 줄이 아래에
     함께 서기 때문이다 -- 목록에서 빼면 복직시킬 길이 사라진다. */
  assert.equal((list.match(/풀방금액 미설정/g) || []).length, 3, "미설정 · 0원 · 퇴사자");
  assert.match(list, /1:1 재등록\(정상\) 발급 불가/);

  // 이름이 아직 없는 강사는 uid 로 보인다 -- 안 보이는 것보다 낫다.
  assert.match(list, /u3/);

  assert.match(editing, /풀방금액 \(만원\)/);
  assert.match(editing, /1:1 재등록\(정상\) 회당 단가/);
  assert.match(editing, /value="4\.5"/);

  // 퇴사자는 아래에 따로 선다. 섞이면 지금 일하는 사람을 찾는 데 목록을 훑는다.
  assert.match(list, /김하나/);
  assert.ok(list.indexOf("김하나") > list.indexOf("정예진"), "퇴사자가 아래");
});

/* 강사를 붙이는 자리. uid 를 옮겨 적게 하지 않는 것이 요점이다 -- 28자를 카톡으로
   옮기면 오타가 나고, 틀리면 조용히 매칭되지 않는다. */
test("adding an instructor asks for the e-mail, never a uid", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  const adding = markupOf("강사 관리 · 추가");
  assert.match(adding, /가입한 이메일/);
  assert.match(adding, /강사가 앱에 먼저 로그인한 뒤/);
  // 찾기 전에는 이름·직함 칸이 없다. 붙일 대상이 없는데 채우게 하면 안 된다.
  assert.doesNotMatch(adding, /직함/);

  const found = markupOf("강사 관리 · 추가 · 계정 찾음");
  assert.match(found, /계정을 찾았습니다 · 한지우/);
  assert.match(found, /직함/);
  /* 부원장은 추가할 때 고르지 못한다. 급여 판정을 바꾸는 일이라 이력이 함께
     남아야 하고, 그 문은 수정 쪽에 있다. */
  assert.doesNotMatch(found, /부원장<\/button>/);
  assert.match(found, /부원장 지정과 풀방금액은 추가한 뒤 수정에서 정합니다/);

  /* 이미 있는 사람은 규칙이 거부한다. 왜인지 화면이 먼저 말한다 --
     permission-denied 한 줄로는 알 수 없다. */
  const already = markupOf("강사 관리 · 추가 · 이미 소속");
  assert.match(already, /이미 이 센터에 있는 계정입니다 \(재직\)/);
  assert.doesNotMatch(already, /추가<\/button>/);

  /* 오타와 미가입은 서로 다른 할 일이다. 한 문구로 뭉개면 대표가 무엇을 해야
     하는지 알 수 없다. */
  const missing = markupOf("강사 관리 · 추가 · 계정 없음");
  assert.match(missing, /그 이메일로 가입한 계정이 없습니다/);
  assert.match(missing, /강사가 앱에 먼저 로그인해야 합니다/);
});

test("retiring says what it keeps, and the retired can come back", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  /* 퇴사가 기록을 지우는 것으로 읽히면 대표가 누르지 못한다. 원장은 append-only
     이고 각 항목이 그때의 instructorId 를 들고 있어 그대로 남는다. */
  const working = markupOf("강사 관리 · 수정");
  assert.match(working, /퇴사 처리/);
  assert.match(working, /퇴사해도 이 강사가 한 수업과 급여 기록은 그대로 남습니다/);

  // 되돌릴 수 있어야 한다. 잘못 눌렀을 때 콘솔을 열게 하면 안 된다.
  const retired = markupOf("강사 관리 · 퇴사자");
  assert.match(retired, /복직 처리/);
  assert.doesNotMatch(retired, /퇴사 처리/);
});

test("a failed instructor read does not look like an empty centre", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  const failed = markupOf("강사 관리 · 조회 실패");
  assert.match(failed, /강사 목록을 불러오지 못했습니다/);
  assert.match(failed, /permission-denied/, "추적 가능한 코드가 화면에 있어야 한다");
  assert.doesNotMatch(failed, /등록된 강사가 없습니다/);

  const empty = markupOf("강사 관리 · 강사 없음");
  assert.match(empty, /등록된 강사가 없습니다/);
  assert.doesNotMatch(empty, /불러오지 못했습니다/);
  assert.doesNotMatch(empty, /코드/, "없는 것은 오류가 아니므로 코드가 붙지 않는다");
});

test("only the owner reaches the instructor admin screen", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  assert.match(markupOf("더보기 탭"), /강사 관리/);
  /* 규칙이 대표만 허용하므로 보여 주면 눌러도 거부되는 화면만 나온다. 매니저의
     운영·설정에는 이제 남는 항목이 없다 -- 회원 관리와 회원권 발급도 대표로
     좁혔다. */
  assert.doesNotMatch(markupOf("더보기 탭 · 매니저"), /강사 관리/);
  assert.doesNotMatch(markupOf("더보기 탭 · 강사"), /강사 관리/);
  assert.doesNotMatch(markupOf("더보기 탭 · 개인 모드"), /강사 관리/);
  assert.doesNotMatch(markupOf("더보기 탭 · 소속 확인 실패"), /강사 관리/);
});

/* 센터를 운영하는 일과 이 기기를 쓰는 일이 한 그룹에 섞여 목록이 길었다.
   나누되, 강사에게 빈 머리글만 남기지 않는 것이 요점이다. */
test("the centre group stands only where there is something in it", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  const owner = markupOf("더보기 탭");
  /* 2026-10-10 부터 "센터 운영" 한 묶음이 아니라 하는 일로 갈린다. 2026-11-21 "현황판 웹 배치안" 으로
     현황판 · 돈 · 관리 -- 매일 보는 현황판이 맨 위다. */
  assert.ok(owner.includes(">현황판<"));
  assert.match(owner, /내 설정/);
  assert.ok(owner.indexOf(">현황판<") < owner.indexOf("내 설정"), "운영이 위");

  /* 대표가 아니면 그 그룹에 들어갈 항목이 하나도 없다. 머리글만 남기면
     "여기 뭔가 있어야 하는데 안 보인다"가 된다. */
  // FC매니저에게는 회원·회원권과 상품이 선다 -- 발급 · 회원 관리 · 상품 (2026-09-23).
  const manager = markupOf("더보기 탭 · 매니저");
  assert.ok(manager.includes(">회원 · 발급<"), "FC매니저도 발급과 회원 관리를 한다");
  assert.equal(manager.includes(">관리<"), false, "강사 · 회원 앱 관리는 대표 · 총괄만");
  assert.match(manager, /회원권 상품/);
  /* 2026-12-05: FC 의 돈 묶음(매출 인센 확정 · FC 복지 수업 확정 · 그룹 급여 정산)은 통째로 맨 위 "FC 전용" 칸에 선다. */
  assert.match(manager, /data-role-home="FC 전용"/);
  assert.match(manager, /data-role-home-item="sales-board"/);
  assert.equal(manager.includes(">현황판<"), false, "현황판은 대표 · 총괄만");
  assert.match(manager, /그룹 급여 정산/);
  assert.doesNotMatch(manager, /급여 집계/);
  for (const name of ["더보기 탭 · 강사", "더보기 탭 · 개인 모드", "더보기 탭 · 소속 확인 실패"]) {
    const markup = markupOf(name);
    assert.equal(markup.includes(">관리<"), false, name);
    assert.equal(markup.includes(">회원 · 발급<"), false, name);
    assert.doesNotMatch(markup, /그룹 급여 정산/, name);
    assert.match(markup, /내 설정/, `${name} — 내 설정은 모두에게`);
    assert.match(markup, /화면 설정/, name);
  }

  /* 센터 정보는 내 설정 쪽이다. 이름은 "센터"지만 세 값 모두 기기에 저장되고
     이 기기의 일정과 레거시 급여 추정에만 쓰인다.

     ── 소속 센터의 강사에게는 없다 (2026-09-27) ──
     그 사람에게 이 화면은 아무것도 바꾸지 못하는 칸 셋이다. 센터명을 고쳐도
     센터가 바뀌지 않고, 그룹 단가를 고쳐도 급여가 바뀌지 않는다 -- 그쪽은
     회원권 원장이 정한다. 바꿀 수 있는 것처럼 보이는 자리가 실은 아무것도
     아닌 것이 제일 나쁘다. */
  assert.doesNotMatch(markupOf("더보기 탭 · 강사"), /센터 정보/);
  assert.match(owner, /이 기기 센터명 · 단가/);
  const legacyHub = markupOf("더보기 탭 · 개인 모드");
  assert.match(legacyHub, /센터명 · 단가/);
  // 미소속 강사에게는 다른 센터 설정이 없다. "이 기기의"는 그때만 붙는 구별이다.
  assert.doesNotMatch(legacyHub, /이 기기의 센터명/);

  const centre = markupOf("더보기 탭 · 센터 정보");
  assert.match(centre, /이 기기에만 저장되는 값입니다/);
  assert.match(centre, /회원권 상품과 강사 관리에서 정해집니다/);
  // 미소속 개인 강사에게는 지금 문구 그대로다. 그쪽에는 다른 자리가 없다.
  const personal = markupOf("더보기 탭 · 센터 정보 · 개인 모드");
  assert.match(personal, /일정과 회원 관리에 사용하는 기존 저장값입니다/);
  assert.doesNotMatch(personal, /이 기기에만 저장되는 값입니다/);
});

test("the monthly report and the payroll roll-up do not read alike", async () => {
  /* 한때 둘 다 "급여" 라는 말을 쓰면서 세는 것이 달랐고, 메뉴에서 구별되지
     않아 강사와 대표가 서로 다른 숫자를 같은 것으로 읽었다.

     이제 소속 강사의 그 화면은 금액을 말하지 않는다 -- 이름부터 "이번 달 내
     수업 활동" 이고, 급여는 급여 시트 하나로 모았다. 헷갈릴 짝이 없다. */
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  /* 대표에게 이 항목은 맨 아래 접힌 "강사 메뉴" 안에 있다 (2026-11-16). */
  const owner = markupOf("더보기 탭 · 묶음 펼침");
  assert.match(owner, /이번 달 내 수업 활동/);
  assert.match(owner, /수업 수 · 챙길 회원/);
  assert.match(owner, /지점별 최종 명세/);
  assert.match(owner, /그룹 급여 정산/);
  assert.doesNotMatch(owner, /이달 수업 · 예상 급여/);

  // 미소속 개인 강사에게는 급여 집계가 없다. 헷갈릴 짝이 없으니 문구도 그대로다.
  const personal = markupOf("더보기 탭 · 개인 모드");
  assert.match(personal, /이달 수업 · 예상 급여/);
  assert.doesNotMatch(personal, /급여 집계|그룹 급여 정산/);
});

/* 회원권 발급. 누른 뒤에 고칠 수 있는 것이 거의 없는 화면이라, 무엇이 저장될지가
   누르기 전에 보여야 한다. 단가 해석은 pay-rates 의 UNIT_PRICE_SOURCE 를 따른다. */
const issueScreens = () => screenMarkup();

/* ── 발급 화면의 상품 고르기 ─────────────────────────────────────────────

   전에는 칩 하나에 상품 이름만 적혀 있었다. "1:1 PT 1차 정상가" 를 10·20·30회로
   파는 센터에서는 **똑같아 보이는 칩이 셋** 서고, 어느 것이 몇 회짜리인지 눌러
   봐야 알았다. 고른 상품이 그 회원권의 단가와 급여카테고리를 정하므로, 잘못
   고르면 원장이 틀린 채로 쌓인다 -- append-only 라 되돌릴 수 없다. */

test("상품 고르기는 종류 → 구분 → 상품, 단계마다 버튼 몇 개 (2026-11-07 대표: 리스트가 너무 많다)", async (t) => {
  const markupOf = await issueScreens(t);

  /* 처음에는 수업 종류 버튼만 선다. 상품 이름 칩을 늘어놓지 않는다. */
  const first = markupOf("회원권 발급 · 같은 이름 여러 회차");
  assert.match(first, /① 수업 종류/);
  assert.match(first, /data-product-step="group"/);
  assert.doesNotMatch(first, /data-product-step="product"/, "종류를 고르기 전에는 상품이 없다");
  assert.doesNotMatch(first, /1:1 PT 1차 정상가/, "이름 칩을 늘어놓지 않는다");
  assert.match(first, /수업 종류부터 골라 주세요/);
  assert.match(first, /data-product-search/, "이름을 알면 찾는 칸");

  /* 종류 · 구분을 고르면 그 상품만 회차 적은 순으로. 구분이 하나뿐이면 ② 를 건너뛴다. */
  const opened = markupOf("회원권 발급 · 같은 이름 여러 회차 · 펼침");
  assert.match(opened, /data-product-step="product"/);
  assert.doesNotMatch(opened, /② 등록 구분/, "1:1 은 구분이 하나뿐이라 건너뛴다");
  const cards = ["10회 · 100만원", "20회 · 190만원", "30회 · 270만원"].map((label) => opened.indexOf(label));
  assert.ok(cards.every((at) => at >= 0), "회차와 금액이 카드에 선다");
  assert.deepEqual(cards.slice().sort((a, b) => a - b), cards, "회차가 적은 순");
  assert.doesNotMatch(opened, /24<!-- -->0만원|240만원/, "다른 종류(2:1) 상품은 섞이지 않는다");
  assert.match(opened, /1:1 PT 1차 정상가/, "카드 아래에 상품 이름");

  /* 검색은 종류와 상관없이 이름으로 바로. */
  const search = markupOf("회원권 발급 · 상품 검색");
  assert.match(search, /data-product-search-hits/);
  assert.match(search, /240만원/, "2:1 도 이름이 맞으면 나온다");
  assert.match(search, /10회 · 100만원/);
});

test("회원권은 상품 없이 횟수 · 금액을 바로 적어 발급한다 (2026-12-08 대표)", async (t) => {
  const markupOf = await issueScreens(t);
  const direct = markupOf("회원권 발급 · 바로 적기");
  assert.match(direct, /data-product-step="direct"/);
  assert.doesNotMatch(direct, /data-product-step="product"/, "상품 카드를 늘어놓지 않는다");
  for (const kind of ["일반", "깍두기", "공동구매", "이벤트", "전환", "세션업"]) assert.match(direct, new RegExp(`>${kind}<`));
  assert.match(direct, /등록된 상품에서 고르기/);
  /* 이름은 구분 · 횟수 · 종류로 짓는다 -- 깍두기라는 단어가 서비스 수업료를 가른다. */
  assert.match(direct, /data-issue-name[^>]*>1:1 신규 20회 깍두기</);
  assert.match(direct, /data-service-guide[^>]*>깍두기 회원권은 등록 횟수별 서비스 기준이 적용되지 않아요/);
  /* 계약 내용 한 카드: 수업 · 서비스 · 금액 · 만료일. */
  assert.match(direct, /data-issue-terms/);
  for (const term of ["sessions", "service", "price", "expires"]) assert.match(direct, new RegExp(`data-issue-term="${term}"`));
  assert.match(direct, /1,300,000원 · 회당 65,000원/);
  assert.match(direct, />오늘부터<[\s\S]*>3개월</);
  /* 상품 목록을 펼친 화면에서는 바로 적기로 돌아가는 길이 있다. */
  assert.match(markupOf("회원권 발급 · 같은 이름 여러 회차 · 펼침"), /횟수 · 금액 바로 적기/);
});

test("발급 화면의 [상품 관리]는 넘겨준 화면에만 선다", async (t) => {
  /* 대표·총괄만 (2026-10-27 대표 결정). 권한은 한 곳에서만 판단한다 --
     부르는 쪽이 넘겨주지 않으면 그려지지 않는다. */
  const markupOf = await issueScreens(t);

  assert.match(markupOf("회원권 발급 · 상품 관리"), /상품 관리/);
  assert.doesNotMatch(markupOf("회원권 발급"), /상품 관리/);
});

test("the issue form offers the suggested unit price and lets the issuer change it", async (t) => {
  const markupOf = await issueScreens(t);

  /* 2026-11-07 대표 결정: 지점마다 단가가 달라 표 카테고리도 기준 단가를 직접
     정할 수 있다. 칸은 비어 있고 제안값이 옆에 선다 -- 비워 두면 그 값이다. */
  const fromTable = markupOf("회원권 발급 · 기준값과 다름");
  assert.match(fromTable, /강사 기준 단가 \(원\)/);
  assert.match(fromTable, /제안 30,000원 · 단가표/);
  assert.doesNotMatch(fromTable, /단가를 바꾼 사유/, "바꾸지 않았으면 사유를 묻지 않는다");

  /* 회당 단가가 붙기 전에 만들어진 기타 상품은 제안값이 없어 반드시 적는다. */
  const manual = markupOf("회원권 발급 · 직접 단가");
  assert.match(manual, /제안 단가가 없어 직접 넣습니다/);

  /* 상품이 회당 단가를 들고 있으면 그것이 제안값이다. */
  const priced = markupOf("회원권 발급 · 상품 단가");
  assert.match(priced, /제안 28,000원 · 상품에 정해진 금액/);

  /* 원장에 박히고 나면 고칠 수 없는 숫자라 발급 직전에 한 번은 보인다. */
  const confirm = markupOf("회원권 발급 · 상품 단가 · 확인");
  assert.match(confirm, /강사 기준 단가 회당 28,000원/);
  assert.match(confirm, /상품에 정해진 금액/);

  /* 제안값과 다르게 적으면 사유 칸이 서고, 확인 화면에 원래 값과 사유가 함께 선다. */
  const overridden = markupOf("회원권 발급 · 기준 단가 직접 입력");
  assert.match(overridden, /단가를 바꾼 사유/);
  const overriddenConfirm = markupOf("회원권 발급 · 기준 단가 직접 입력 · 확인");
  assert.match(overriddenConfirm, /강사 기준 단가 회당 33,000원/);
  assert.match(overriddenConfirm, /직접 입력 \(제안 30,000원\) · 사유: 지점 단가/);
  assert.match(overriddenConfirm, /부원장 5:5 · 인수인계 · 이 강사에게 20회 미만은 차감할 때 따로 계산됩니다/);
});

test("payment method sits outside the fold and has no default", async (t) => {
  const markupOf = await issueScreens(t);
  /* 접힌 칸 안에 기본값 카드로 있을 때, 현금 계약이 카드로 박혀 부원장 단가가
     틀렸다. 이제 늘 보인다. 서비스 · 차수도 2026-11-28 부터 접지 않는다 (대표: "작게 표시가 안 나 찾기 힘듦"). */
  const blank = markupOf("회원권 발급 · 결제 수단 미선택");
  assert.match(blank, /결제 수단/);
  assert.match(blank, /현금/);
  assert.doesNotMatch(blank, /· 서비스 · 차수</, "접는 글자 버튼은 없다");
  assert.match(blank, /data-issue-service-round/);
  assert.match(blank, /aria-label="서비스"/, "서비스 칸이 처음부터 보인다");
  /* 차수 입력 칸은 없앴다 (2026-11-28 대표: "차수 칸 빼 줘") -- 번호는 저절로, 차감은 만료일 순. */
  assert.doesNotMatch(blank, /<input[^>]*placeholder="1"/, "차수 입력 칸이 없다");
  assert.match(blank, /data-issue-round[^>]*>이 회원의 \d+번째 회원권으로 저장돼요\. 회원권이 여럿이면 만료일이 이른 것부터 차감돼요\./);
  /* 등록 횟수별 서비스 (2026-11-28): 상품을 고른 화면에는 서비스 수업료 안내가 붙는다. */
  assert.match(blank, /data-service-guide[^>]*>이 상품\(깍두기 · 이벤트 · 세션업 · 전환 등\)은 등록 횟수별 서비스 기준이 적용되지 않아요/, "이벤트 상품");
  const over = markupOf("회원권 발급 · 서비스 기준 넘음");
  assert.match(over, /기준: 20회 등록 → 서비스 2회 수업료 \(첫 1회 1만원 · 나머지 회당 2만원\)\. 넣은 서비스 3회 중 1회는 수업료가 나가지 않아요\./);
  assert.match(markupOf("회원권 발급 · 듀엣"), /기준: 30회 등록 → 서비스 3회 수업료/, "듀엣도 같은 기준");
});

test("chips do not repeat the group label the product name already carries", async (t) => {
  const markupOf = await issueScreens(t);
  assert.doesNotMatch(markupOf("회원권 발급"), /1:1<\/span>(\s|<!-- -->)*1:1/);
});

test("changing a default leaves the default in sight", async (t) => {
  const markupOf = await issueScreens(t);
  const changed = markupOf("회원권 발급 · 기준값과 다름");
  // 20회 130만 상품을 22회 140만으로 고친 화면.
  assert.match(changed, /기준 20회/);
  assert.match(changed, /기준 130만/);

  // 기준값 그대로면 군더더기를 붙이지 않는다.
  const untouched = markupOf("회원권 발급 · 확인");
  assert.doesNotMatch(untouched, /기준 20회/);
});

test("a missing full-room rate is refused on the screen, before the rules", async (t) => {
  const markupOf = await issueScreens(t);
  const blocked = markupOf("회원권 발급 · 풀방금액 없음");
  /* 규칙도 막지만 permission-denied 한 줄로는 무엇을 해야 하는지 알 수 없다.
     화면이 누구의 무엇이 없는지, 어디서 고치는지 말한다. */
  assert.match(blocked, /박서연님의 풀방금액이 설정되지 않았습니다/);
  assert.match(blocked, /더보기 → 강사 관리/);

  // 표에서 오는 상품은 같은 강사여도 막히지 않는다.
  assert.doesNotMatch(markupOf("회원권 발급 · 기준값과 다름"), /풀방금액이 설정되지 않았습니다/);
});

test("the confirmation says exactly what will be written", async (t) => {
  const markupOf = await issueScreens(t);
  const confirm = markupOf("회원권 발급 · 확인");
  assert.match(confirm, /이대로 발급할까요\?/);
  assert.match(confirm, /발급한 뒤에는 대표만 취소할 수 있습니다/);

  assert.match(confirm, /김하나님 \/ 반송점/);
  assert.match(confirm, /1:1 · 1:1 20회 가을 이벤트 · 1:1 재등록\(이벤트\)/);
  // 서비스 회차도 차감되는 수업이라 총 회차에 들어간다.
  assert.match(confirm, /20회 \+ 서비스 2회 = 총 22회/);
  /* 차수는 입력하지 않고 저절로 정한다 (2026-11-28) -- 견본 회원은 이 화면에서 읽은 회원권이 없어 1차다.
     폼에 남은 purchaseRound 값("2")은 쓰이지 않는다. */
  assert.match(confirm, /130만원 · 카드 · 1차/);
  assert.match(confirm, /담당 정예진/);
});

test("the issue screen is reachable for the owner and the FC manager only", async (t) => {
  /* 발급은 그 순간 급여의 근거를 만들고, 원장은 append-only 라 고칠 수 없다.
     FC매니저에게는 2026-09-23 에 다시 열었다 -- 규칙도 같은 경계다(canIssuePass). */
  const markupOf = await issueScreens(t);
  assert.match(markupOf("더보기 탭"), /회원권 발급/);
  assert.match(markupOf("더보기 탭 · 매니저"), /회원권 발급/);
  assert.doesNotMatch(markupOf("더보기 탭 · 강사"), /회원권 발급/);
  assert.doesNotMatch(markupOf("더보기 탭 · 개인 모드"), /회원권 발급/);
  assert.doesNotMatch(markupOf("더보기 탭 · 소속 확인 실패"), /회원권 발급/);
});

test("a failed read closes the form instead of showing empty pickers", async (t) => {
  const markupOf = await issueScreens(t);
  const failed = markupOf("회원권 발급 · 조회 실패");
  /* 고를 수 없는 칸을 앞에 두면 사용자가 이유를 찾게 된다. 못 읽었다고 말하고
     추적 가능한 코드를 남긴다. */
  assert.match(failed, /발급에 필요한 정보를 불러오지 못했습니다/);
  assert.match(failed, /permission-denied/);
  assert.doesNotMatch(failed, /담당 강사/);
});

/* 출석 체크. 차감은 되돌릴 수 없으므로 무엇이 줄어드는지가 누르기 전에
   보여야 하고, 줄일 수 없는 회원권은 누를 수 없어야 한다. */
test("attendance shows what is left and what cannot be spent", async (t) => {
  const markupOf = await issueScreens(t);
  const list = markupOf("출석 체크");

  assert.match(list, /수업한 회원의 회원권에서 1회를 뺍니다/);
  assert.match(list, /잔여 8회/);
  assert.match(list, /1:1 재등록\(이벤트\)/);

  // 잔여 0 은 왜 못 누르는지 말한다.
  assert.match(list, /잔여 0회 — 차감할 수 없습니다/);
  assert.match(list, /disabled/);

  // 14일 창 안의 날짜만 고를 수 있다 (2026-11-19 7일 → 14일). 규칙이 그 밖을 막으므로 화면도 같은 범위다.
  assert.match(list, /오늘/);
  assert.match(list, /어제/);
  assert.equal((list.match(/<button[^>]*>(오늘|어제|\d+\.\d+)<\/button>/g) || []).length, 14);
});

test("attendance asks once before spending a session", async (t) => {
  const markupOf = await issueScreens(t);
  const confirm = markupOf("출석 체크 · 확인");
  assert.match(confirm, /1회 차감할까요\?/);
  assert.match(confirm, /차감은 되돌릴 수 없습니다/);
  // 무엇이 어떻게 줄어드는지 숫자로 보여준다.
  assert.match(confirm, /잔여 8회 → 7회/);
  assert.match(confirm, /2026-09-17 19:00 수업/);
});

test("no pass and a failed read are different screens", async (t) => {
  const markupOf = await issueScreens(t);
  const none = markupOf("출석 체크 · 회원권 없음");
  assert.match(none, /발급된 회원권이 없습니다/);
  assert.doesNotMatch(none, /불러오지 못했습니다/);

  const failed = markupOf("출석 체크 · 조회 실패");
  assert.match(failed, /회원권을 불러오지 못했습니다/);
  assert.match(failed, /permission-denied/);
  assert.doesNotMatch(failed, /발급된 회원권이 없습니다/);
});

test("an instructor is not offered a way to register a member", async (t) => {
  /* 소속 센터에서 회원 등록은 FC매니저와 대표의 일이다. 강사가 같은 사람을
     다시 등록하면 같은 회원이 둘이 되고 수업 기록이 갈라진다. */
  const markupOf = await issueScreens(t);
  const forInstructor = markupOf("회원 목록 · 강사");
  assert.doesNotMatch(forInstructor, /추가<\/button>/);
  assert.doesNotMatch(forInstructor, /회원 등록<\/button>/);

  // 목록이 비어 있을 때도 "등록하세요"가 아니라 어디서 등록되는지를 말한다.
  const emptyForInstructor = markupOf("회원 목록 · 강사 · 비어 있음");
  assert.match(emptyForInstructor, /회원 등록은 센터에서 합니다/);
  assert.doesNotMatch(emptyForInstructor, /회원 등록<\/button>/);

  // 개인 강사(legacy)는 자기 회원을 자기가 등록하므로 그대로 둔다.
  assert.match(markupOf("회원 목록"), /추가<\/button>/);
});

/* 강사 예상 급여. 강사가 앱을 여는 이유가 이 숫자이므로 일정 탭 맨 위에 있고,
   동시에 최종 급여가 아니라는 것이 같은 화면에 있어야 한다. */
test("the pay screen says what it counted and what it did not", async (t) => {
  const markupOf = await issueScreens(t);
  const detail = markupOf("이달 예상 급여");
  assert.match(detail, /2026년 9월/);
  assert.match(detail, /₩130,000/);
  assert.match(detail, /확정 수업료/);
  assert.match(detail, /확정 대기/);
  /* 이 문구가 없으면 강사가 이 숫자를 받을 돈으로 읽는다 -- 인센티브 · 보너스 · 세금 제외를 말한다. */
  assert.match(detail, /수업료만 계산합니다\. 매출 인센 · FC 복지 수업료는 확정된 것만 아래 수업료 외 칸에 따로 더해요\. 간부 인센은 급여 확정 뒤 명세에 들어가요\. 노쇼 · 그 밖의 보너스 · 세금은 따로 정산되고/);
  /* 단가별: 구분 · 건수 · 건당 단가 · 금액. 같은 구분이라도 단가가 다르면 줄이 갈린다. */
  assert.match(detail, /1:1 재등록\(정상\) · 1건/);
  assert.match(detail, /건당 ₩45,000/);
  assert.match(detail, /1:1 재등록\(이벤트\) · 2건/);
  assert.match(detail, /\+₩60,000/);
  assert.match(detail, /건당 ₩25,000/);
  assert.match(detail, /확정 수업료<\/span><span[^>]*>₩130,000/);
});

test("the list holds the whole month, grouped by week", async (t) => {
  /* 그 달의 전부가 주 단위로 들어간다 (잘라내지 않는다). */
  const markupOf = await issueScreens(t);
  const detail = markupOf("이달 예상 급여");
  assert.match(detail, /수업별 상세 내역/);
  assert.doesNotMatch(detail, /최근 차감/);
  assert.match(detail, /김하나/);
  assert.match(detail, /9월 16일/);
  assert.match(detail, /9월 4일/);
  assert.match(detail, /\+₩30,000/);
  assert.match(detail, /9월 14일 ~ 9월 20일/);
  assert.match(detail, /8월 31일 ~ 9월 6일/);
  // 달 이동 (월말 정산은 다음 달에 한다).
  assert.match(detail, /aria-label="이전 달"/);
});

test("a collapsed week shows its subtotal and not its rows", async (t) => {
  /* 기본은 접힘 (2026-11-08 대표). 주 머리줄과 순액만, 그 안의 줄은 안 그려진다. */
  const markupOf = await issueScreens(t);
  const folded = markupOf("이달 예상 급여 · 주 접힘");
  assert.match(folded, /8월 31일 ~ 9월 6일/, "접힌 주도 머리줄은 있다");
  assert.match(folded, /9월 14일 ~ 9월 20일/);
  assert.doesNotMatch(folded, /data-pay-row=/, "그 안의 줄은 안 그려진다");
  assert.match(folded, /aria-expanded="false"/);
});

test("an empty month is not an error", async (t) => {
  const markupOf = await issueScreens(t);
  const empty = markupOf("이달 예상 급여 · 빈 달");
  assert.match(empty, /₩0/);
  assert.match(empty, /이 달에 확정된 수업이 없습니다/);
  assert.doesNotMatch(empty, /불러오지 못했습니다/);
  // 범위 안내는 0원일 때도 있어야 한다.
  assert.match(empty, /수업료만 계산합니다/);
});

test("a failed read never shows itself as zero won", async (t) => {
  /* 강사가 0원을 보고 "이번 달 수업이 없었나" 하고 넘어가면 그 달 정산에서야
     어긋난 것을 알게 된다. 인덱스가 아직 빌드 중이면 failed-precondition 이
     돌아오는데, 그것도 이 자리에 코드로 보인다. */
  const markupOf = await issueScreens(t);
  const failed = markupOf("이달 예상 급여 · 조회 실패");
  assert.match(failed, /급여를 불러오지 못했습니다/);
  assert.match(failed, /failed-precondition/);
  assert.match(failed, /다시 시도/);
  assert.doesNotMatch(failed, /이번 달 차감된 수업이 없습니다/);

  const card = markupOf("예상 급여 카드 · 조회 실패");
  assert.match(card, /불러오지 못했습니다/);
  assert.match(card, /failed-precondition/);
  assert.doesNotMatch(card, /₩0/);
});

test("the card shows the month total and nothing else", async (t) => {
  /* 2026-11-08 대표: "이번 달 급여 검정 글씨만, 오른쪽에 자세히 보기, 칸은 최소로". */
  const markupOf = await issueScreens(t);
  const card = markupOf("예상 급여 카드");
  assert.match(card, /이번 달 급여/);
  assert.match(card, /₩130,000/);
  assert.doesNotMatch(card, /확정된 수업 기준/, "보조 문구는 첫 화면에서 뺐다");
  // 카드 전체가 버튼이고, 오른쪽 글자가 어디로 가는지 말한다.
  assert.match(card, /data-pay-more[^>]*>자세히 보기/);
  assert.doesNotMatch(card, /이번 달 급여 자세히 보기/, "오른쪽은 짧게");
  // 카드는 총액만 말한다. 자세한 것은 눌러서 본다.
  assert.doesNotMatch(card, /최근 차감/);
  assert.match(card, /min-height:48px/, "한 줄 높이");
});

test("the monthly report stopped being a second place to read your pay", async (t) => {
  /* ── 두 번 뒤집힌 테스트 ────────────────────────────────────────────
     처음에 이 화면은 기기 일정과 회원별 단가로 급여를 따로 계산했고, 이
     검사는 "무엇을 세는지 밝히는가" 를 고정했다. 밝히는 것으로는 부족해서
     (2026-09-27) 일정 탭이 읽은 원장 객체를 그대로 쓰게 했다.

     그래도 **같은 금액이 세 곳에 있었다** -- 일정 탭 카드, 급여 시트,
     그리고 여기. 셋 중 하나가 늦게 갱신되면 강사는 어느 쪽을 믿어야 할지
     알 수 없고, 그것이 애초에 고치려던 바로 그 문제다.

     금액은 급여 시트 하나로 모았다. 이 화면은 수업과 회원만 답하고, 돈은
     링크로 넘긴다. */
  const markupOf = await issueScreens(t);
  const inOrganization = markupOf("더보기 탭 · 월간 리포트");

  assert.doesNotMatch(inOrganization, /기기에 저장된 일정과 회원별 단가로 계산합니다/);
  assert.doesNotMatch(inOrganization, /137,500/, "금액은 이 화면에 없다");
  assert.doesNotMatch(inOrganization, /예상 급여<\/p>/, "금액 줄도 없다");
  assert.match(inOrganization, /이달 예상 급여 보기/, "대신 급여 화면으로 가는 길이 있다");

  // 미소속 개인 강사에게는 원장이 없다. 기존 화면 그대로다.
  const personal = markupOf("더보기 탭 · 월간 리포트 · 개인 모드");
  assert.match(personal, /완료·차감 처리된 수업과 센터\/회원별 단가를 기준으로 계산합니다/);
  assert.doesNotMatch(personal, /챙길 회원/);
});

/* 센터 회원 상세. 분쟁이 생겼을 때 여는 화면이라 "몇 회 남았나"와 "언제 무엇이
   일어났나"가 같은 곳에서 답해져야 한다. */
test("the member detail counts only sessions that can still be used", async (t) => {
  const markupOf = await issueScreens(t);
  const detail = markupOf("센터 회원 상세");

  assert.match(detail, /김하나/);
  assert.match(detail, /···5678/, "연락처는 뒷자리만");
  assert.match(detail, /반송점/);

  // 만료된 회원권(2026.7.1)의 3회는 합계에서 빠지고, 살아 있는 8회만 남는다.
  assert.match(detail, /회 남음/);
  assert.match(detail, />8</);
  assert.doesNotMatch(detail, />11</, "만료된 회차를 더하면 안 된다");
});

test("an expired pass is still listed, only marked", async (t) => {
  /* 목록에서 사라지면 회원이 "내가 산 게 어디 갔냐"고 묻게 된다. */
  const markupOf = await issueScreens(t);
  const detail = markupOf("센터 회원 상세");
  assert.match(detail, /2026\.7\.1 만료 \(지남\)/);
  assert.match(detail, /2027\.2\.1 만료/);
  // 발급 정보가 한 줄로 읽힌다.
  assert.match(detail, /20회 \+ 서비스 2회/);
  assert.match(detail, /130만원/);
  assert.match(detail, /2차/);
  assert.match(detail, /카드/);
});

test("the history reads issue, deduct and transfer differently", async (t) => {
  const markupOf = await issueScreens(t);
  const detail = markupOf("센터 회원 상세");

  // 교체는 숫자가 움직이지 않으므로 문장으로 읽혀야 건너뛰지 않는다.
  assert.match(detail, /담당 강사 변경 정예진 → 박서연/);
  assert.match(detail, /±0/);

  // 발급과 차감은 부호가 보인다. 8월 발급은 접힌 달에 있어 펼친 화면에서 본다.
  assert.match(markupOf("센터 회원 상세 · 이력 전부 펼침"), /\+22/);
  assert.match(detail, /-1/);

  // 수업일과 기록일이 다르면 기록일을 병기한다 -- 밤에 몰아 누른 건이다.
  assert.match(detail, /기록 9\.13 23:40/);
});

test("the history is newest first", async (t) => {
  const markupOf = await issueScreens(t);
  /* 카테고리 문구는 위쪽 회원권 목록에도 나오므로 이력 구간만 잘라서 본다. */
  const detail = markupOf("센터 회원 상세 · 이력 전부 펼침");
  const history = detail.slice(detail.indexOf("data-pass-history"));
  const transferAt = history.search(/담당 강사 변경/);
  const deductAt = history.search(/기록 9\.13 23:40/);
  const issueAt = history.search(/\+22/);
  assert.ok(transferAt >= 0 && deductAt >= 0 && issueAt >= 0, "세 항목이 모두 있어야 한다");
  assert.ok(transferAt < deductAt, "9.16 교체가 9.12 차감보다 위에 있어야 한다");
  assert.ok(deductAt < issueAt, "9.12 차감이 8.1 발급보다 위에 있어야 한다");
});

test("a partly unreadable history says the total may be short", async (t) => {
  /* 합계가 실제보다 적을 수 있다는 사실이 분쟁 중에 드러나야 한다. */
  const markupOf = await issueScreens(t);
  const partial = markupOf("센터 회원 상세 · 일부 이력 실패");
  assert.match(partial, /회원권 1건의 이력을 읽지 못했습니다/);
  assert.match(partial, /아래 목록이 전부가 아닐 수 있습니다/);
});

test("a failed read is not an empty client", async (t) => {
  const markupOf = await issueScreens(t);
  const failed = markupOf("센터 회원 상세 · 조회 실패");
  assert.match(failed, /회원권을 불러오지 못했습니다/);
  assert.match(failed, /permission-denied/);
  assert.match(failed, /다시 시도/);
  assert.doesNotMatch(failed, /발급된 회원권이 없습니다/);

  const none = markupOf("센터 회원 상세 · 회원권 없음");
  assert.match(none, /발급된 회원권이 없습니다/);
  assert.match(none, /아직 기록이 없습니다/);
  assert.doesNotMatch(none, /불러오지 못했습니다/);
});

test("the issue form asks for the expiry from the contract", async (t) => {
  const markupOf = await issueScreens(t);
  const add = markupOf("회원권 발급 · 기준값과 다름");
  assert.match(add, /만료일/);
  assert.match(add, /계약서에 적힌 날짜예요/);
  assert.match(add, /type="date"/);
});

test("the confirm card shows the net price when VAT is inside the contract", async (t) => {
  /* 부원장의 5:5 는 계약 금액이 아니라 공급가액을 반으로 접는다. 결제 수단
     하나로 그 강사의 회당 단가가 9% 움직이므로 누르기 전에 보여야 한다. */
  const markupOf = await issueScreens(t);
  const card = markupOf("회원권 발급 · 확인");
  // 130만 카드 → 공급가액 1,181,818.
  assert.match(card, /공급가액 1,181,818원/);
  assert.match(card, /부원장 단가는 이 금액을 기준으로 합니다/);

  /* 현금·계좌는 계약 금액이 곧 공급가액이라 줄을 붙이지 않는다. 같은 숫자를
     두 번 쓰면 무엇이 다른지 읽는 사람이 찾게 된다. */
  const cash = markupOf("회원권 발급 · 확인 · 현금");
  assert.doesNotMatch(cash, /공급가액/);
});

/* 소속 센터의 회원 상세. 강사가 못 하는 일이 화면에서 사라지고, 이용권 카드가
   조직 회원권에서 채워진다. */
test("an instructor cannot delete, hold or reprice a centre member", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  const org = markupOf("회원 상세 · 소속");

  /* 삭제하면 그 회원의 수업 기록과 사진이 함께 사라지는데, 그 데이터는 센터가
     아니라 이 기기에만 있다. 숨김은 데이터를 남긴다. */
  assert.doesNotMatch(org, /회원 삭제/);
  assert.match(org, /내 목록에서 숨기기/);
  assert.match(org, /센터 회원은 삭제할 수 없습니다/);
  assert.match(org, /수업 기록과 사진은 그대로 남습니다/);
  // 되돌리는 길을 말한다. 되돌릴 수 없는 숨김은 삭제와 다를 바가 없다.
  assert.match(org, /숨긴 회원 다시 보기/);

  // 홀딩은 센터가 정한다. 강사가 임의로 걸면 회원권 유효기간과 어긋난다.
  assert.doesNotMatch(org, /홀딩 설정/);

  /* 단가는 대표만 정한다. 게다가 이 값은 소속 모드에서 급여에 닿지 않는다 --
     급여는 회원권 기록에서 나온다. 고쳐도 아무 일이 없는 칸이었다. */
  assert.doesNotMatch(org, /단가 수정/);
  assert.doesNotMatch(org, /강사 정산 단가/);

  /* 이용권 카드의 세 칸. 회원권에 다 있는데 명부가 옮겨 오지 않아 비어 있었다 --
     잔여만 적혀 있는 옆에서. */
  /* "미등록" 으로는 보지 않는다 -- 연락처가 없는 회원에게도 나오는 말이라
     이 카드가 채워졌는지를 가리지 못한다. 채워진 값 자체를 본다. */
  assert.doesNotMatch(org, /결제 내역 없음/);
  assert.match(org, /22회/, "누적 등록 = 정규 20 + 서비스 2");
  assert.match(org, /2027\. 02\. 01/, "만료일");
  assert.match(org, /₩65,000/, "회당 = 130만 ÷ 정규 20회");
  assert.doesNotMatch(org, /이용권 없음/);

  /* 개인 모드에는 셋 다 그대로다. 그쪽에서는 payRate 가 실제로 월간 리포트
     계산에 쓰이고, 회원도 홀딩도 강사 자신의 것이다. */
  const personal = markupOf("회원 상세");
  assert.match(personal, /회원 삭제/);
  assert.match(personal, /홀딩 설정/);
  assert.match(personal, /단가 수정/);
  assert.doesNotMatch(personal, /내 목록에서 숨기기/);
});

/* 회원 상세의 회원권 칸 (2026-11-16: 여정 선 + 점 → 지금 회원권 칸 + 회원권마다 한 줄). */
test("the member detail says how many sessions are left, and each pass in one line", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  const journey = markupOf("회원 상세 · 여정");
  /* 1차 20 · 2차 30 다 씀, 3차 30+서비스 2 중 18 남음, 이관 기록 74 − 64 = 10 회. */
  assert.match(journey, /이번 회원권 · 3번째 등록/);
  assert.match(journey, /data-pass-remaining="[^"]*"><span[^>]*>18<\/span><span[^>]*>회 남음/, "남은 횟수가 크게");
  assert.doesNotMatch(journey, /data-pass-cells/, "칸 · 막대는 없다 -- 숫자만 (2026-12-06 대표)");
  assert.match(journey, /aria-label="32회 중 14회 사용, 18회 남음"/);
  assert.match(journey, /사용 14회/);
  assert.match(journey, /전체 32회/);
  assert.match(journey, /등록 이력 3번 · 지금까지 74회 수업/);
  const rows = [...journey.matchAll(/data-pass-history-row="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(rows, ["using", "done", "done", "prior"], "최근 회원권이 위, 앱 이전 기록이 맨 아래");
  assert.match(journey, /3차 · 32회 \(서비스 2\)/);
  assert.match(journey, /다 씀/);
  assert.match(journey, /앱 이전 기록/);
  assert.match(journey, /앱 이전 기록 \(담당 강사 기준\)/, "담당이 바뀐 회원은 이전 기록이 실제보다 짧다 -- 기준을 밝힌다");
  // 옛 선 + 점 그림은 없다.
  assert.doesNotMatch(journey, /누적 \d+ \/ \d+회|진행중|repeating-linear-gradient/);

  // 회원권이 하나도 없으면 빈 칸을 그리지 않는다.
  assert.doesNotMatch(markupOf("회원 상세"), /data-pass-progress/);
});

test("a lesson says what it will be worth before it is settled", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  /* 눌러 본 뒤에 아는 것과 누르기 전에 아는 것은 다르다 -- 원장은 append-only 라
     누른 뒤에는 고칠 수 없다. */
  const preview = markupOf("일정 탭 · 소속 · 예상 단가");
  assert.match(preview, /30,000원 · 기준 단가/);
  /* 회원권이 없는 것과 다 쓴 것은 고칠 방법이 다르다. 같은 자리에 그 사실을 쓴다. */
  assert.match(preview, /회원권 없음 · 발급이 필요합니다/);

  const service = markupOf("일정 탭 · 소속 · 예상 단가 · 서비스");
  assert.match(service, /10,000원/);
  // 0원도 금액이다. 빈칸으로 두면 "계산이 안 됐나" 로 읽힌다.
  assert.match(service, /0원 · 서비스 — 지급 기준을 넘은 회차/);

  /* 확정 뒤에는 예상이 아니라 결과가 있다. 이미 박힌 금액 옆에 "예상" 을 또 쓰면
     둘 중 어느 것이 실제인지 알 수 없다. */
  assert.doesNotMatch(markupOf("일정 탭 · 소속 · 확정됨"), /원 · 기준 단가/);
});

/* ── 듀엣 ─────────────────────────────────────────────────────────────────
   회원권 하나를 둘이 쓴다. 그 사실이 화면에 없으면 대표는 잔여 29회를 한 사람
   몫으로 읽고 재등록 시점을 잘못 센다. */

test("회원권 카드가 세션업 기간을 말한다 -- 강사도 본다", async (t) => {
  /* 늘릴 수 있는 사람은 대표와 FC매니저뿐이지만, 회원에게 "더 끊으시겠어요"
     를 말하는 사람은 강사다. 기간이 끝난 뒤에 알면 그 회원은 재등록으로
     가야 하고, 재등록은 단가가 다르다. */
  const markupOf = await issueScreens(t);
  const markup = markupOf("회원 상세 · 회원권 네 장");

  // 100회권은 아직 한 회도 안 썼다 → 지금 포함 7번.
  assert.match(markup, /세션업 가능 7회 남음/);
  // 50회권은 39회를 썼다 → 끝났다.
  assert.match(markup, /세션업 기간 종료/);
});

test("수업 확정 화면이 세션업 기간을 함께 말한다", async (t) => {
  /* 이 수업을 확정하면 기간이 한 칸 줄어든다. 강사가 누르기 **전에** 알아야
     대표에게 말할 수 있다 -- 지나간 뒤에는 대표·총괄만 열 수 있는 일이 된다.

     문구는 회원권 카드와 **같은 함수**가 만든다. 두 화면이 다른 숫자를
     말하면 어느 쪽을 믿어야 하는지 알 수 없다. */
  const markupOf = await issueScreens(t);
  const markup = markupOf("일정 탭 · 소속 · 예상 단가 · 세션업 기간");

  assert.match(markup, /세션업 가능 1회 남음/, "마지막 한 회");
  assert.match(markup, /세션업 기간 종료/, "이미 지난 회원권");
});

test("a shared pass says it is shared, and with whom", async (t) => {
  const markupOf = await issueScreens(t);
  const duet = markupOf("센터 회원 상세 · 듀엣");
  assert.match(duet, /듀엣/);
  assert.match(duet, /박두리 님과 함께 씁니다/);
  assert.match(duet, /수업 한 번에 1회 차감/);
});

test("the screen names the way out, because the door for it does not exist yet", async (t) => {
  /* 회원권에서 한 사람만 떼어내는 문은 아직 없다 -- 환불·정산 규칙이 먼저
     정해져야 한다. 화면이 그 길을 말해 두지 않으면 대표는 방법이 없다고 여기고
     엉뚱한 곳을 고친다. */
  const markupOf = await issueScreens(t);
  const duet = markupOf("센터 회원 상세 · 듀엣");
  assert.match(duet, /취소하고 각자에게 다시 발급/);
});

test("a 1:1 pass says nothing about duets", async (t) => {
  // 1:1 이 센터의 대부분이다. 그 줄에 듀엣 이야기가 서면 안 된다.
  const markupOf = await issueScreens(t);
  const solo = markupOf("센터 회원 상세 · 대표");
  assert.doesNotMatch(solo, /함께 씁니다/);
  assert.doesNotMatch(solo, /각자에게 다시 발급/);
});

/* ── 듀엣 발급 ────────────────────────────────────────────────────────────

   이관으로만 듀엣을 만들 수 있으면 새 계약은 앱에서 팔 수 없고, 듀엣만 다시
   종이로 돌아간다. */

test("the duet switch is off until a member is chosen, and off by default", async (t) => {
  const markupOf = await issueScreens(t);
  /* 1:1 이 대부분이라 켜져 있으면 발급할 때마다 끄는 손이 하나 더 든다. 그리고
     회원을 고르기 전에 보이면 무엇에 대한 듀엣인지 알 수 없다. */
  const fresh = markupOf("회원권 발급");
  assert.doesNotMatch(fresh, /듀엣으로 발급/);

  const chosen = markupOf("회원권 발급 · 듀엣 꺼짐");
  assert.match(chosen, /듀엣으로 발급/);
  assert.match(chosen, /회원 두 명이 한 회원권을 함께 씁니다/);
  // 꺼져 있으면 상대 칸이 없다.
  assert.doesNotMatch(chosen, /듀엣 상대/);
});

test("turning it on asks for a second member, chosen from those already registered", async (t) => {
  const markupOf = await issueScreens(t);
  const on = markupOf("회원권 발급 · 듀엣");
  assert.match(on, /듀엣 상대/);
  assert.match(on, /이두리님/, "고른 상대가 확인되어야 한다");
});

test("a partner the centre does not have sends the owner to register them first", async (t) => {
  /* 여기서 새로 만들면 연락처 없이 회원이 생기고, 그 회원은 동명이인과
     구분되지 않는다. */
  const markupOf = await issueScreens(t);
  const missing = markupOf("회원권 발급 · 듀엣 · 상대 없음");
  assert.match(missing, /찾는 회원이 없습니다/);
  assert.match(missing, /회원 관리에서 먼저 등록해 주세요/);
});

test("the confirmation says the sessions are shared, not doubled", async (t) => {
  // 대표가 각자 30회로 오해하면 계약 자체가 틀어진다.
  const markupOf = await issueScreens(t);
  const confirm = markupOf("회원권 발급 · 듀엣 · 확인");
  assert.match(confirm, /김하나님 · 이두리님/, "두 사람 이름이 요약에 있어야 한다");
  assert.match(confirm, /듀엣/);
  assert.match(confirm, /30회를 두 분이 함께 씁니다/);
  assert.match(confirm, /수업 한 번에 1회 차감/);
});

test("a 1:1 confirmation says nothing about sharing", async (t) => {
  const markupOf = await issueScreens(t);
  assert.doesNotMatch(markupOf("회원권 발급 · 확인"), /두 분이 함께 씁니다/);
});

test("a product and a duet that disagree are shown, in both directions", async (t) => {
  /* 둘이 어긋나면 급여가 틀린다. 막지는 않는다 -- 2:1 상품을 혼자 쓰는 계약도,
     1:1 상품을 둘이 쓰기로 한 계약도 실제로 있다. */
  const markupOf = await issueScreens(t);
  const duetOnSolo = markupOf("회원권 발급 · 듀엣 · 카테고리 어긋남");
  assert.match(duetOnSolo, /2:1 상품이 아닙니다/);
  assert.match(duetOnSolo, /급여가 이 상품의 카테고리로 계산됩니다/);
  // 그래도 발급 버튼은 살아 있다.
  assert.match(duetOnSolo, /발급<\/button>/);

  const soloOnDuet = markupOf("회원권 발급 · 2:1 인데 듀엣 아님");
  assert.match(soloOnDuet, /2:1 상품인데 듀엣으로 발급하지 않습니다/);
  assert.match(soloOnDuet, /회원 한 명의 회원권이 됩니다/);
  assert.match(soloOnDuet, /발급<\/button>/);
});

test("an existing usable pass is said before the button, and does not disable it", async (t) => {
  /* 재등록은 만료 전에 미리 하는 일이 잦다. 막으면 그 정당한 계약을 팔 수 없고,
     회원을 잘못 골랐으면 여기서 드러난다. */
  const markupOf = await issueScreens(t);
  const held = markupOf("회원권 발급 · 듀엣 · 이미 회원권 있음");
  assert.match(held, /이두리님에게 이미 쓸 수 있는 회원권이 있습니다/);
  assert.match(held, /잔여 4회/);
  assert.match(held, /발급<\/button>/);
});

/* ── 발급 내역 ────────────────────────────────────────────────────────────

   급여 집계와 같은 원장을 읽지만 묻는 것이 다르다 -- "무엇이 팔렸는가" 다.
   한 화면에 매출과 급여가 같이 있으면 둘 중 하나를 다른 하나로 읽는 사람이
   반드시 나온다. */

test("the issue report is the owner's, exactly like payroll", async (t) => {
  const markupOf = await issueScreens(t);
  assert.match(markupOf("더보기 탭"), /발급 내역/);
  /* FC매니저는 발급을 하지만 센터 전체의 매출은 한 사람의 것이 아니다. 자기
     실적만 보는 화면은 따로 필요하고, 아직 없다. */
  assert.doesNotMatch(markupOf("더보기 탭 · 매니저"), /발급 내역/);
  assert.doesNotMatch(markupOf("더보기 탭 · 강사"), /발급 내역/);
  assert.doesNotMatch(markupOf("더보기 탭 · 개인 모드"), /발급 내역/);
  assert.doesNotMatch(markupOf("더보기 탭 · 소속 확인 실패"), /발급 내역/);
});

test("the report shows what was sold, and never what it pays", async (t) => {
  const markupOf = await issueScreens(t);
  const report = markupOf("발급 내역");
  assert.match(report, /김하나/);
  assert.match(report, /1:1 20회 가을 이벤트/);
  assert.match(report, /20회/);
  assert.match(report, /₩1,300,000/);
  assert.match(report, /카드/);
  assert.match(report, /신규/);
  /* 단가와 급여 판정은 이 화면에 오지 않는다. "급여" 라는 낱말 자체는 화면에
     있다 -- "급여가 아니라 무엇이 팔렸는지를 봅니다" 라고 먼저 말하기 때문이다.
     그래서 낱말이 아니라 실제로 새면 안 되는 것을 본다. */
  assert.match(report, /급여가 아니라 무엇이 팔렸는지를 봅니다/);
  for (const forbidden of ["단가", "풀방", "25,000", "1,181,818", "누적 20회 미만", "부원장"]) {
    assert.doesNotMatch(report, new RegExp(forbidden), forbidden + " 가 발급 내역에 있다");
  }
});

test("the totals separate new contracts, which is what FC is measured by", async (t) => {
  const markupOf = await issueScreens(t);
  const report = markupOf("발급 내역");
  assert.match(report, /2건 · ₩2,200,000/);
  assert.match(report, /그중 신규 1건 · ₩1,300,000/);
});

test("a cancelled issue is struck through, dated, and out of the totals", async (t) => {
  const markupOf = await issueScreens(t);
  const report = markupOf("발급 내역 · 취소 · 이관 제외");
  assert.match(report, /line-through/);
  assert.match(report, /10\/5 취소/);
  assert.match(report, /취소 1건 \(합계에서 제외\)/);
  // 이관은 엑셀에서 옮겨 온 것이라 이 달의 매출이 아니다.
  assert.match(report, /이관 3건 제외/);
  assert.match(report, /이전 달 발급 취소 1건/);
});

test("an empty month says so, and a failed read says its code", async (t) => {
  /* 빈 달과 못 읽은 달은 대표가 할 일이 다르다. 한 문구로 뭉개면 안 된다. */
  const markupOf = await issueScreens(t);
  const empty = markupOf("발급 내역 · 빈 달");
  assert.match(empty, /이번 달 발급이 없습니다/);
  assert.doesNotMatch(empty, /불러오지 못했습니다/);

  const failed = markupOf("발급 내역 · 조회 실패");
  assert.match(failed, /발급 내역을 불러오지 못했습니다/);
  assert.match(failed, /permission-denied/);
  assert.match(failed, /다시 시도/);
  assert.doesNotMatch(failed, /이번 달 발급이 없습니다/);
});

test("names failing does not hide the numbers", async (t) => {
  // 이름 때문에 화면 전체를 막으면 그날 매출을 못 본다.
  const markupOf = await issueScreens(t);
  const report = markupOf("발급 내역 · 이름 조회 실패");
  assert.match(report, /이름을 불러오지 못했습니다/);
  assert.match(report, /unavailable/);
  assert.match(report, /₩1,300,000/, "숫자는 그대로 선다");
});

/* ── 회원 앱 연결 ──────────────────────────────────────────────────────────

   회원과 계정을 잇고 끊는 화면이다. 규칙이 memberLinks 를 본인에게만 열어 두므로
   대표는 서버 함수로만 대기 목록을 볼 수 있고, 그래서 이 화면이 없으면 손으로
   잇는 문은 부를 수 없는 문이 된다. */

test("the member-app screen is the owner's, exactly like payroll", async (t) => {
  const markupOf = await issueScreens(t);
  assert.match(markupOf("더보기 탭"), /회원 앱/);
  /* 남의 계정과 회원을 잇고 끊는 일이다. 급여보다 좁으면 좁았지 넓지 않다. */
  assert.doesNotMatch(markupOf("더보기 탭 · 매니저"), /회원 앱/);
  assert.doesNotMatch(markupOf("더보기 탭 · 강사"), /회원 앱/);
  assert.doesNotMatch(markupOf("더보기 탭 · 개인 모드"), /회원 앱/);
});

test("a waiting link shows both candidates by name, never auto-joined", async (t) => {
  const markupOf = await issueScreens(t);
  const screen = markupOf("회원 앱");
  assert.match(screen, /연결 대기/);
  assert.match(screen, /후보 2명/);
  // 이름이 보여야 대표가 고를 수 있다. id 만으로는 누구인지 모른다.
  assert.match(screen, /김하나/);
  assert.match(screen, /이 회원으로 잇기/);
  // 자동으로 이었다고 말하지 않는다 -- 잇지 않았다.
  assert.doesNotMatch(screen, /연결했습니다/);
});

test("no waiting links reads differently from a failed read", async (t) => {
  /* 할 일이 없는 것과 못 읽은 것은 대표가 할 일이 다르다. 한 문구로 뭉개면
     대표는 조용한 고장을 정상으로 읽는다. */
  const markupOf = await issueScreens(t);
  const empty = markupOf("회원 앱 · 대기 없음");
  assert.match(empty, /확인이 필요한 연결이 없습니다/);
  assert.doesNotMatch(empty, /불러오지 못했습니다/);

  const denied = markupOf("회원 앱 · 권한 없음");
  assert.match(denied, /대표만 볼 수 있습니다/);
  assert.match(denied, /permission-denied/);
  assert.doesNotMatch(denied, /확인이 필요한 연결이 없습니다/);

  const failed = markupOf("회원 앱 · 조회 실패");
  assert.match(failed, /연결 대기 목록을 불러오지 못했습니다/);
  assert.match(failed, /unavailable/);
  assert.match(failed, /다시 시도/);
  assert.doesNotMatch(failed, /대표만 볼 수 있습니다/);
});

test("the check says where it stopped and what was wrong, in words", async (t) => {
  const markupOf = await issueScreens(t);
  const screen = markupOf("회원 앱 · 점검 어긋남");
  assert.match(screen, /읽기만 하고/, "점검이 고치지 않는다는 것을 먼저 말한다");
  assert.match(screen, /5명 확인/);
  // 코드만 보여주면 대표가 할 일을 알 수 없다.
  assert.match(screen, /잔여 횟수가 회원권과 다릅니다/);
  assert.match(screen, /8 != 3/);
  assert.match(screen, /에서 멈췄습니다/);
});

test("the member-app screen never shows a price", async (t) => {
  /* 회원 화면의 값을 다루는 자리다. 여기에 단가가 서면 그 다음은 회원 화면이다. */
  const markupOf = await issueScreens(t);
  for (const name of ["회원 앱", "회원 앱 · 점검 어긋남"]) {
    const screen = markupOf(name);
    for (const forbidden of ["단가", "₩", "부원장", "급여"]) {
      assert.doesNotMatch(screen, new RegExp(forbidden), `${forbidden} 가 ${name} 에 있다`);
    }
  }
});

/* ── 강사가 명부에서 무엇을 보는가 ────────────────────────────────────────

   **경계가 아니다.** 규칙은 지금도 강사에게 센터 전체 명부를 열어 준다
   (`clients` list 가 owner·manager·instructor·staff). 여기서 고정하는 것은
   화면이 먼저 보여 주지 않는다는 것이고, 규칙 차단은 대타 경로를 설계한
   뒤다 (docs/handoff.md).

   그래도 이 줄들이 값어치가 있는 이유: 노출의 대부분은 악의가 아니라 그냥
   거기 있어서 일어난다. */

test("an instructor sees only the last four digits, an owner sees the number", async (t) => {
  const markupOf = await issueScreens(t);

  const instructor = markupOf("회원 상세 · 강사");
  assert.match(instructor, /···5678/, "뒤 4자리가 없다");
  // 앞자리가 붙은 어떤 모양도 나오면 안 된다.
  assert.doesNotMatch(instructor, /010-\*\*\*\*-5678/, "강사 화면에 앞자리가 있다");
  assert.doesNotMatch(instructor, /01012345678/, "강사 화면에 전체 번호가 있다");
  assert.doesNotMatch(instructor, /010-1234-5678/, "강사 화면에 전체 번호가 있다");

  /* 대표와 FC매니저는 지금과 같다. 등록·연락·정산을 하는 사람들이다. */
  const owner = markupOf("회원 상세 · 대표");
  assert.match(owner, /010-\*\*\*\*-5678/, "대표 화면이 바뀌었다");
});

test("the instructor's list has no way to browse the whole centre", async (t) => {
  const markupOf = await issueScreens(t);

  const instructor = markupOf("회원 목록 · 강사");
  /* "전체 N" 칩이 없다. 있으면 한 번 눌러 120명을 스크롤하게 된다. */
  assert.doesNotMatch(instructor, /전체 \d+<\/button>/, "강사에게 전체 보기 칩이 있다");
  assert.doesNotMatch(instructor, /01012345678/);
  assert.doesNotMatch(instructor, /01055556666/);

  // 대표에게는 그대로 있다.
  const owner = markupOf("회원 목록 · 대표");
  assert.match(owner, /내 회원 \d+/);
  assert.match(owner, /전체 \d+/);
});

/* ── 아직 시작하지 않은 수업 ──────────────────────────────────────────────

   시각으로 확정 카드를 통째로 감췄다가 되돌렸다. 감췄더니 **이미 실패한
   수업의 사유와 [다시 확정]까지 사라졌고**, 토스트는 "아래 이유를 보고 다시
   시도해 주세요" 라고 말하는데 아래에 아무것도 없었다.

   카드를 세우는 판정과 버튼을 잠그는 판정은 다른 일이다. 잠긴 버튼은 이유를
   말할 수 있지만 없는 버튼은 아무 말도 못 한다. */

test("a lesson that has not started keeps its card and locks the button", async (t) => {
  const markupOf = await issueScreens(t);
  const before = markupOf("일정 탭 · 소속 · 시작 전");

  assert.match(before, /수업 확정/, "카드가 통째로 사라졌다");
  assert.match(before, /아직 시작하지 않은 수업입니다/);
  assert.match(before, /disabled=""/, "버튼이 잠기지 않았다");
});

test("a failed lesson keeps its reason and its retry even before it starts", async (t) => {
  /* 여기가 감췄을 때 가장 크게 잃던 자리다 -- 강사는 무엇이 막았는지도,
     다시 누를 곳도 잃었다. */
  const markupOf = await issueScreens(t);
  const failed = markupOf("일정 탭 · 소속 · 시작 전 · 실패 기록");

  assert.match(failed, /차감이 한 건도 나가지 않았습니다/);
  assert.match(failed, /다시 확정/);
  // 코드가 사람 말로 바뀌어 있다.
  assert.match(failed, /아직 시작하지 않은 수업입니다/);
  assert.match(failed, /occurred_at_future/, "원본 코드가 사라졌다");
});

/* ── 회원에게 보낼 말 ────────────────────────────────────────────────────

   수업기록은 강사가 다음 수업을 준비하려고 쓰는 글이고, 이 칸은 회원을 향해
   따로 적는 한 줄이다. 두 칸이 나뉘어 있다는 것이 이 기능의 전부다. */

test("the member-facing note sits beside the lesson record, not inside it", async (t) => {
  const markupOf = await issueScreens(t);
  const sheet = markupOf("일정 탭 · 소속 · 회원에게 보낼 말");
  // 강사가 자기를 위해 쓰는 기록도 그 자리에 그대로 있다 -- 회원 피드백 선택과 상관없다.
  assert.match(sheet, /음성으로 기록하기/);
  assert.match(sheet, /직접 입력/);
  assert.match(sheet, /data-member-note/);
});

test("before the note is loaded the box says so and asks nothing", async (t) => {
  /* 못 읽은 채로 [예] → 저장하면 먼젓번에 보낸 말이 덮인다. 읽기 전에는 묻지도 열지도 않는다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("일정 탭 · 소속 · 회원에게 보낼 말");
  assert.match(sheet, /회원 피드백 불러오는 중…/);
  assert.doesNotMatch(sheet, /data-member-note-yes/);
  assert.doesNotMatch(sheet, /<textarea[^>]*placeholder="오늘 좋았던 점/);
});

test("member feedback is a choice: the question and yes / no only, the box opens on yes", async (t) => {
  const markupOf = await issueScreens(t);
  const ask = markupOf("회원 피드백 · 묻기");
  assert.match(ask, /이번 수업에 회원에게 피드백을 보내시겠어요\?/);
  assert.match(ask, /data-member-note-yes/);
  assert.match(ask, /data-member-note-no/);
  assert.doesNotMatch(ask, /<textarea/, "고르기 전에는 입력칸이 없다");

  const no = markupOf("회원 피드백 · 아니오");
  assert.doesNotMatch(no, /<textarea/, "아니오면 입력칸이 열리지 않는다");
  assert.match(no, /보내지 않아요/);

  const yes = markupOf("회원 피드백 · 예 · 입력칸");
  assert.match(yes, /<textarea/);
  assert.match(yes, /이 내용은 회원에게 보입니다/);
  assert.match(yes, /수업을 확정해 회원권이 차감되면 회원 앱에 보입니다/);
  assert.match(yes, /내용이 비어 있으면 보내지 않아요/);
  assert.match(yes, /data-member-note-save[^>]*disabled=""/, "비어 있으면 저장 버튼이 꺼진다");
});

test("a saved note shows as done with an edit button, and when the member will see it", async (t) => {
  const markupOf = await issueScreens(t);
  const saved = markupOf("회원 피드백 · 작성 완료");
  assert.match(saved, /작성 완료/);
  assert.match(saved, /data-member-note-edit/);
  assert.match(saved, /브릿지 10회/);
  assert.match(saved, /회원 앱의 수업 탭에 이 수업과 함께 보입니다/);
  assert.doesNotMatch(saved, /data-member-note-yes/, "저장된 말이 있으면 다시 묻지 않는다");
  assert.doesNotMatch(saved, /<textarea/);
});

test("a member not linked to the centre gets no note box, and the sheet says why", async (t) => {
  /* 기기 명부에만 있는 회원은 회원 앱이 없다. 칸을 열어 두면 강사는 쓰고 나서
     아무 데도 가지 않은 것을 나중에 안다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("일정 탭 · 소속 · 회원에게 보낼 말 · 연결 안 됨");
  assert.match(sheet, /센터 회원과 연결되지 않아 회원 앱으로 보낼 수 없어요/);
  assert.doesNotMatch(sheet, /이 내용은 회원에게 보입니다/);
});

test("the note is not offered where there is no member app", async (t) => {
  /* 개인 모드에는 조직 회원이 없다. 보낼 곳이 없는 칸을 그려 두면 강사는
     쓰고 나서 아무 데도 가지 않은 것을 나중에 안다. */
  const markupOf = await issueScreens(t);
  assert.doesNotMatch(markupOf("일정 탭 · 개인 모드 · 확정 없음"), /회원에게 보낼 말/);
});

/* ── 회원권 양도 ─────────────────────────────────────────────────────────

   원장은 append-only 다. 누른 뒤에는 고칠 수 없으므로, 무엇이 일어나는지를
   누르기 **전에** 화면이 말해야 한다. */

test("the transfer sheet prices the move before it happens", async (t) => {
  const markupOf = await issueScreens(t);
  const sheet = markupOf("센터 회원 상세 · 양도");

  assert.match(sheet, /회원권 양도/);
  // 서비스 회차를 뺀 유료 잔여다. 잔여 8 중 서비스 2 를 뺀 6.
  assert.match(sheet, /남은 유료 회차 6회/);
  assert.match(sheet, /서비스 회차는 넘어가지 않습니다/);
  // 1회 기준 미리보기가 이미 서 있다. 금액과 부원장 단가를 함께 적는다.
  assert.match(sheet, /계약 금액/);
  assert.match(sheet, /부원장 회당/);
  assert.match(sheet, /1:1 신규/);
  assert.match(sheet, /만료일은 원본 그대로/);
});

test("the transfer sheet says the move cannot be undone", async (t) => {
  /* 되돌릴 수 없다는 사실을 누르기 전에 말한다. 차감 보정처럼 되돌리는 문이
     양도에는 없다 -- 받는 회원의 회원권이 이미 자기 이력을 쌓기 시작한다. */
  const markupOf = await issueScreens(t);
  assert.match(markupOf("센터 회원 상세 · 양도"), /넘긴 회차는 되돌릴 수 없습니다/);
});

test("the receiving member is typed in full, never browsed", async (t) => {
  /* 명부를 스크롤하며 고르게 두면 "누가 회원인지" 가 화면에 깔린다. 강사에게
     명부를 좁혀 둔 것과 같은 선이다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("센터 회원 상세 · 양도");

  assert.match(sheet, /이름 전체 입력/);
  // 후보 이름이 미리 깔려 있으면 안 된다.
  assert.doesNotMatch(sheet, /정세인/);
  assert.doesNotMatch(sheet, /<select/);
});

test("a duet transfer is not offered at all", async (t) => {
  /* 열어 두고 거부하면 대표는 방법이 있다고 여기고 계속 누른다. */
  const markupOf = await issueScreens(t);
  const blocked = markupOf("센터 회원 상세 · 양도 · 듀엣 차단");
  assert.match(blocked, /듀엣 회원권은 양도할 수 없습니다/);
  // 미리보기도 확인 버튼의 활성도 없다.
  assert.doesNotMatch(blocked, /부원장 회당/);
  assert.match(blocked, /disabled=""/);
});

test("the owner and the manager see the handover button, the instructor does not", async (t) => {
  /* 대표만 보던 버튼이다. 2026-10 에 FC매니저도 하도록 바뀌었다 -- 운영이
     매일 하는 일이고 그때마다 대표를 불러야 하면 회원이 기다린다.

     **규칙은 그대로 대표만 연다.** 매니저도 대표도 서버 통로로만 간다
     (functions/src/pass-admin.js). 규칙을 고쳐 문을 열지 않는 이유는 그
     머리말에 있다. */
  const markupOf = await issueScreens(t);
  assert.match(markupOf("센터 회원 상세 · 대표"), />양도\(회원 간\)</);
  assert.match(markupOf("센터 회원 상세 · 매니저"), />양도\(회원 간\)</);
  assert.doesNotMatch(markupOf("센터 회원 상세"), />양도/);
});

test("the handover button never reads as the instructor change", async (t) => {
  /* 둘 다 "양도" 로 읽히면 대표가 회원에게 넘길 자리에서 강사를 바꾸거나 그
     반대를 하고, 어느 쪽도 되돌릴 수 없다. 한 글자도 겹치지 않아야 한다. */
  const markupOf = await issueScreens(t);
  const owner = markupOf("센터 회원 상세 · 대표");
  assert.match(owner, />양도\(회원 간\)</);
  // 담당 강사 변경은 이력 줄의 문구다. 버튼 문구와 겹치지 않는다.
  assert.match(owner, /담당 강사 변경/);
  assert.doesNotMatch(owner, />양도</);
});

/* ── 세션업 ─────────────────────────────────────────────────────────────

   같은 회원권을 늘린다. 새로 발급하면 회원권이 둘이 되고 차감이 갈린다. */

test("the manager sees session up, expiry and the remaining adjustment", async (t) => {
  /* 잔여 조정이 2026-10-26 에 FC매니저에게 열렸다. 만료일·세션업과 같은
     선이 됐다 -- 셋 다 운영이 매일 하는 일이고, 셋 다 사유와 이력이 함께
     남는다. */
  const markupOf = await issueScreens(t);
  const manager = markupOf("센터 회원 상세 · 매니저");
  assert.match(manager, />세션업</);
  assert.match(manager, />만료일 · 홀딩</);
  assert.match(manager, />잔여 조정</);
});

test("the manager's cancel button only shows on a freshly issued pass", async (t) => {
  /* **창이 좁다** -- 갓 발급하고 한 회차도 안 쓴 것만이다. 자기가 방금 잘못
     발급한 것을 되무르는 자리이지, 어제 판 것이나 쓰던 것을 지우는 길이 아니다.

     스모크의 회원권은 쓰던 것이라(잔여 < 총회차) 버튼이 서지 않아야 한다. */
  const markupOf = await issueScreens(t);
  const manager = markupOf("센터 회원 상세 · 매니저");
  assert.doesNotMatch(manager, />발급 취소</);
});

test("the instructor sees none of the pass buttons", async (t) => {
  const markupOf = await issueScreens(t);
  const instructor = markupOf("센터 회원 상세");
  assert.doesNotMatch(instructor, />세션업</);
  assert.doesNotMatch(instructor, />잔여 조정</);
  assert.doesNotMatch(instructor, />만료일 · 홀딩</);
});

test("the session up sheet shows before and after before the button", async (t) => {
  /* 누르기 전에 무엇이 일어나는지. 원장은 append-only 라 고칠 수 없다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("센터 회원 상세 · 세션업");

  assert.match(sheet, /세션업/);
  // 20회 + 50회 = 70회. 잔여 16 + 50 = 66.
  assert.match(sheet, /70회/);
  assert.match(sheet, /66회/);
  // 계약 130만 + 250만 = 380만, 회당 3,800,000 ÷ 70 = 54,286.
  assert.match(sheet, /3,800,000/);
  assert.match(sheet, /54,286/);
  assert.match(sheet, /세션업 확정/);
});

/* ── 세션업 기간 ─────────────────────────────────────────────────────────

   2026-10-27 대표 결정. 거의 다 쓰고 나서 늘리는 것은 사실상 재등록인데,
   세션업으로 하면 회당 금액이 옛 회차까지 합쳐 다시 나뉜다 -- 강사의 남은
   회차가 전부 그 낮아진 단가가 된다. */

test("기간이 남아 있으면 몇 회 남았는지 말한다", async (t) => {
  const markupOf = await issueScreens(t);
  const sheet = markupOf("센터 회원 상세 · 세션업");

  // 20회권(10회 이상 → 6회차까지) 을 유료 4회 썼다. 지금 포함 3회 남았다.
  assert.match(sheet, /세션업 가능 3회 남음/);
  assert.match(sheet, /유료 4회 사용/);
  assert.match(sheet, /6회차까지 가능/);
  // 기간 안이면 사유를 묻지 않는다.
  assert.doesNotMatch(sheet, /예외 사유/);
});

test("기간이 지나면 대표에게는 사유 칸이, 매니저에게는 이유가 선다", async (t) => {
  const markupOf = await issueScreens(t);

  /* 대표. 사유를 적으면 연다. **전/후 표는 사유를 적기 전에도 보인다** --
     얼마가 되는지 모르는 채로 사유를 적게 하지 않는다. */
  const owner = markupOf("센터 회원 상세 · 세션업 · 기간 예외");
  assert.match(owner, /세션업 기간 종료/);
  assert.match(owner, /예외 사유 \(필수\)/);
  assert.match(owner, /이력과 감사 기록에 남습니다/);
  assert.match(owner, /70회/, "사유 전에도 전/후 표가 선다");

  /* FC매니저. 사유 칸이 없고, 누구를 불러야 하는지가 선다 -- "할 수
     없습니다" 만 띄우면 대표를 부를 생각을 못 한다. */
  const manager = markupOf("센터 회원 상세 · 세션업 · 기간 종료 (매니저)");
  assert.match(manager, /세션업 기간 종료/);
  assert.doesNotMatch(manager, /예외 사유/);
  assert.match(manager, /대표·총괄매니저만 사유를 적고 진행할 수 있습니다/);
});

test("기간이 지난 회원권의 세션업 버튼은 사라지지 않고 잠긴다", async (t) => {
  /* 없어진 버튼은 "이 회원권은 세션업이 안 되는 종류" 로 읽히고, 그러면
     대표를 부를 생각을 못 한다. 잠긴 버튼 옆에 이유를 둔다. */
  const markupOf = await issueScreens(t);
  const manager = markupOf("센터 회원 상세 · 매니저");

  assert.match(manager, />세션업</, "버튼은 남는다");
  assert.match(manager, /disabled/, "누를 수는 없다");
  assert.match(manager, /세션업 기간이 지났습니다/);
});

test("the session up history line says what grew and who did it", async (t) => {
  /* "세션업" 만 적으면 반년 뒤 "왜 150회냐" 에 답할 것이 없다. 회당 단가가
     없는 종류라 금액도 따로 적지 않으면 ₩0 으로 읽힌다. */
  const markupOf = await issueScreens(t);
  const owner = markupOf("센터 회원 상세 · 대표");
  assert.match(owner, /세션업 20→70회/);
  assert.match(owner, /\+₩2,500,000/);
  assert.match(owner, /처리자/);
});

/* ── 연락처 수정 ─────────────────────────────────────────────────────────

   번호는 회원의 정체다. 고치는 것과 보는 것은 다른 일이라, 고치는 창에서도
   전체 번호를 보여 주지 않는다. */

test("a no-show lesson still offers the confirm button, with 1회 차감 as the default choice", async (t) => {
  /* 2026-10-04 에 대표가 본 증상: 노쇼로 표시하면 확정할 자리가 사라졌다.
     진짜 원인은 큐(needsSettlement)였지만, 화면 쪽도 함께 고정해 둔다 --
     확정 버튼이 사라지는 회귀가 나면 큐 테스트만으로는 안 잡힌다.

     2026-11-06 대표: 노쇼는 확정할 때 차감 / 미차감을 고른다.
     2026-11-17 대표 개편: 고르지 않았으면 기본 1회 차감으로 보이고, 버튼이 그 값을 말한다
     ("노쇼 처리 · 1회 차감"). [노쇼 처리] 를 누르면 차감을 먼저 적고 확정한다 -- 잠그지 않는다. */
  const markupOf = await issueScreens(t);
  const settleButton = (markup) => markup.match(/<button[^>]*data-lesson-confirm[^>]*>[\s\S]*?<\/button>/)?.[0] || "";
  for (const name of ["일정 탭 · 소속 · 1:1 노쇼", "일정 탭 · 소속 · 2:1 둘 다 노쇼"]) {
    const markup = markupOf(name);
    assert.match(settleButton(markup), /노쇼 처리 · (1회|2명) 차감/, name);
    assert.doesNotMatch(settleButton(markup), /disabled=""/, `${name}: 잠기지 않는다`);
    assert.match(markup, />1회 차감</, name);
    assert.match(markup, />차감 안 함</, name);
    assert.match(markup, /aria-pressed="true"[^>]*>1회 차감</, `${name}: 기본은 1회 차감`);
    assert.doesNotMatch(markup, /노쇼도 1회 차감됩니다/, name);
  }
  const one = markupOf("일정 탭 · 소속 · 2:1 노쇼 한 명만 고름");
  assert.match(settleButton(one), /(수업 확정|노쇼 처리) · /);
  assert.doesNotMatch(settleButton(one), /disabled=""/);

  const charged = markupOf("일정 탭 · 소속 · 1:1 노쇼 차감");
  assert.doesNotMatch(settleButton(charged), /disabled=""/);
  assert.match(charged, /출석과 같은 단가로 급여에 잡힙니다/);
  assert.match(settleButton(charged), /노쇼 처리 · 1회 차감/, "노쇼 차감은 차감에 든다");

  const waived = markupOf("일정 탭 · 소속 · 1:1 노쇼 미차감");
  assert.doesNotMatch(settleButton(waived), /disabled=""/);
  assert.match(waived, /차감과 급여 없이 노쇼로만 남습니다/);
  assert.match(settleButton(waived), /노쇼 처리 · 차감 없음/, "노쇼 미차감은 차감에 들지 않는다");
});

test("an add-on care lesson shows both rate lines and the picker", async (t) => {
  /* 한 수업에서 PT 회원권과 디오사 회원권이 함께 빠진다. 한 줄로 합치면 강사는
     둘 중 하나만 보고 그것이 이 수업의 전부라고 읽는다. */
  const markupOf = await issueScreens(t);
  const markup = markupOf("일정 탭 · 소속 · 추가 관리");

  assert.match(markup, /30,000원/, "PT 줄");
  assert.match(markup, /추가 관리 20,000원/, "디오사 줄");
  assert.match(markup, /추가 관리 \(디오사\)/, "고르는 자리");
  assert.match(markup, /관리 A\(30분\)/);
  // 반쪽 차감이 없다는 것을 누르기 전에 말한다.
  assert.match(markup, /디오사 회원권이 없으면 둘 다 빠지지 않습니다/);
});

test("a care chip the member cannot use is closed, and says which", async (t) => {
  /* 열어 두면 강사가 고르고, 그 순간 PT 까지 막힌다 -- 반쪽 차감을 하지 않기
     때문이다. 확정 화면에서야 드러나고, 왜 막혔는지는 어디에도 없다. */
  const markupOf = await issueScreens(t);
  const markup = markupOf("일정 탭 · 소속 · 추가 관리 · 디오사 없음");

  assert.match(markup, /관리 A\(30분\) · 회원권 없음/);
  assert.match(markup, /관리 B\(50분\) · 잔여 없음/);
  assert.match(markup, /disabled/, "고를 수 없는 것은 눌리지 않아야 한다");
});

test("a standalone care lesson settles on its own, at the fixed rate", async (t) => {
  /* 디오사만 끊은 회원(PT 회원권 없음)이 여기서 처음 처리된다. */
  const markupOf = await issueScreens(t);
  const markup = markupOf("일정 탭 · 소속 · 디오사 관리 30분");

  assert.match(markup, /20,000원/);
  assert.match(markup, /디오사/);
});

test("a 50-minute lesson names the pass it needed, not just 디오사", async (t) => {
  /* "디오사 회원권이 없어요" 로는 A 를 가진 회원이 왜 막혔는지 알 수 없다.
     둘은 따로 파는 회원권이고, 대표에게 보낼 말이 다르다. */
  const markupOf = await issueScreens(t);
  const markup = markupOf("일정 탭 · 소속 · 디오사 50분 · B 없음");

  assert.match(markup, /디오사 B\(50분\) 회원권이 없어요/);
});

test("the area manager runs the centre but never the app update setting", async (t) => {
  /* 다른 자리는 전부 대표와 같다. 여기만 아닌 이유는 하나다 -- settlement
     최소 빌드를 올리면 **센터 전체의 수업 확정이 막힌다.** 숫자 하나가
     센터를 세우는 자리라 이관 초기화와 같은 선에 둔다. */
  const markupOf = await issueScreens(t);
  const hub = markupOf("더보기 탭 · 묶음 펼침 · 총괄매니저");

  assert.match(hub, /급여 집계/);
  assert.match(hub, /감사 로그/);
  assert.match(hub, /강사 관리/);
  /* 접혀서 안 보이는 것과 역할로 없는 것은 다르다. 펼친 화면에서도 없다 --
     그것이 "대표만" 이다. */
  assert.doesNotMatch(hub, /앱 업데이트 · 운영 스위치/);
  /* "대표 설정" 묶음 자체는 선다 -- 이관 데이터는 총괄매니저도 올린다
     (대표만인 것은 이관 **초기화** 쪽이고, 그것은 서버의 문이다). 묶음이
     사라지는 것과 그 안의 한 줄이 없는 것은 다른 일이다. */
  assert.ok(hub.includes("대표 설정"));
  assert.match(hub, /이관 데이터/);
});

/* ── 폰 폭(390px) ──────────────────────────────────────────────────────────
   같은 화면이 폰과 PC 에서 같은 코드를 쓴다. 가로 폭을 전제한 자리는 폰에서
   읽을 수 없게 되는데, 그것은 PC 로만 보면 영영 드러나지 않는다. */

test("the pass row keeps its meta text off the button line", async (t) => {
  /* 390px 에서 버튼 다섯이 자리를 다 가져가고 만료·담당 글자가 몇 px 로 눌려
     **한 글자씩 세로로** 깨졌다 -- flex-1 은 줄어들고 shrink-0 은 안 줄어든다.

     글자 줄과 버튼 줄이 **다른 요소**여야 한다. 같은 flex 줄에 있으면 폭이
     좁아지는 순간 다시 깨진다. */
  const markupOf = await issueScreens(t);
  const detail = markupOf("센터 회원 상세 · 대표");

  const meta = detail.match(/<p[^>]*>[^<]*만료[^<]*담당[^<]*<\/p>/);
  assert.ok(meta, "만료·담당 줄이 자기 <p> 로 서야 한다");
  assert.equal(/flex-1/.test(meta[0]), false, "버튼과 폭을 나눠 쓰지 않는다");
  // 버튼 줄은 넘치면 줄바꿈한다. 390px 에 다섯이 한 줄로 들어가지 않는다.
  assert.match(detail, /flex flex-wrap items-center gap-1\.5/);
});

test("a roster we could not read says which kind of failure it was", async (t) => {
  /* ── 2026-10-16 ────────────────────────────────────────────────────
     권한과 네트워크는 **할 일이 다르다.** 앞은 다시 로그인이고 뒤는 기다리는
     일이다. 한 문구로 묶으면 둘 다 "다시 시도" 만 누르고 끝나는데, 권한 쪽은
     그것으로 풀릴 일이 아니다.

     그리고 아래 목록이 **서버가 아니라는 것**을 말해야 한다. 그러지 않으면
     거기 보이는 잔여를 센터의 숫자로 읽고, 멀쩡한 회원권을 가진 사람에게
     재등록을 권하게 된다. */
  const markupOf = await issueScreens(t);

  const denied = markupOf("회원 목록 · 소속 강사 · 명부 조회 실패");
  assert.match(denied, /회원권을 불러오지 못했어요\. 다시 로그인해 주세요/);
  assert.doesNotMatch(denied, /코드 permission-denied/, "권한은 코드가 아니라 할 일을 말한다");

  const offline = markupOf("회원 목록 · 소속 강사 · 명부 조회 실패 · 네트워크");
  assert.match(offline, /코드 unavailable/, "그 밖의 실패는 추적 가능한 코드와 함께");
  assert.doesNotMatch(offline, /다시 로그인/);

  // 둘 다 아래 목록의 출처를 밝힌다.
  for (const markup of [denied, offline]) {
    assert.match(markup, /이 기기에 저장된 목록이고, 회원권 잔여는 센터의 값이 아닙니다/);
    assert.match(markup, /다시 시도/);
  }
});

test("대표가 강사 대신 재설정 메일을 보내는 자리가 있다", async (t) => {
  /* 강사가 주소를 기억 못 하거나 오타를 내는 일이 실제로 있다. 로그인
     화면에만 두면 그때 대표가 할 수 있는 것이 없다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("강사 관리 · 비밀번호 재설정");

  assert.match(sheet, /비밀번호 재설정 메일 보내기/);
  /* 주소를 손으로 받는다는 것과, 다른 주소면 안 보낸다는 것을 함께 말한다 --
     말하지 않으면 대표는 아무 주소나 적고 갔다고 믿는다. */
  assert.match(sheet, /이 강사의 로그인 이메일/);
  assert.match(sheet, /다른 주소면 보내지 않습니다/);

  const sent = markupOf("강사 관리 · 비밀번호 재설정 보냄");
  assert.match(sent, /스팸함/);
  assert.match(sent, /브라우저에서 열리고/, "어디로 가는지 말한다");
});

test("FC매니저만 지점을 여럿 고른다", async (t) => {
  /* 한 사람이 두 지점 이상을 맡는 일이 실제로 있고, 그때 한 칸짜리 필드는
     둘 중 하나를 버리게 만든다 (2026-10-26 대표 결정).

     강사·팀장·점장은 그대로 하나다 -- 그 사람들의 동작은 바뀌지 않는다. */
  const markupOf = await issueScreens(t);

  const many = markupOf("강사 관리 · FC매니저 지점 여럿");
  assert.match(many, /지점 \(여러 곳\)/);
  assert.match(many, /맡은 지점을 모두 고르세요/);

  /* 강사를 고치는 화면은 옛 모양 그대로다. "여러 곳" 이 뜨면 한 지점짜리
     역할에까지 다중 선택이 샌 것이다. */
  const one = markupOf("강사 관리 · 총괄매니저 지정");
  assert.doesNotMatch(one, /지점 \(여러 곳\)/, "강사는 한 지점 그대로");
});

test("지점 0개인 FC매니저는 저장을 막고 이유를 말한다", async (t) => {
  /* 0개로 저장하면 그 FC매니저는 어느 회원도 못 본다 -- 화면이 통째로 빈
     목록이 되고, 그것은 "고장" 과 구별되지 않는다.

     막기만 하면 왜 안 눌리는지 알 수 없으므로 이유를 함께 띄운다. */
  const markupOf = await issueScreens(t);
  const none = markupOf("강사 관리 · FC매니저 지점 0개");

  assert.match(none, /지점을 하나 이상 고르세요/);
  assert.match(none, /고른 지점의 회원만 봅니다/);
});

test("담당 변경은 회원 상세를 여는 두 길 모두에 선다", async (t) => {
  /* 회원 탭의 회원 상세(ReferenceMemberDetail)와 더보기 → 회원 관리의 회원
     상세(ClientDetail)는 **다른 컴포넌트다.** 1.1.38 에서는 앞쪽에만 버튼이
     붙어 있었고, 대표는 더보기로 열어 보고 "버튼이 없다" 고 했다.

     한쪽만 고쳐지는 일이 또 일어나지 않게 두 길을 함께 본다. */
  const markupOf = await issueScreens(t);

  assert.match(markupOf("회원 상세 · 회원권 네 장"), /담당 변경/, "회원 탭 경로");
  assert.match(markupOf("센터 회원 상세 · 담당 변경"), /담당 변경/, "더보기 → 회원 관리 경로");

  /* 넘겨주지 않으면 그려지지 않는다 -- 권한은 한 곳에서만 판단한다. 강사가
     누를 수 있으면 그것은 급여를 옮기는 버튼이다. */
  assert.doesNotMatch(markupOf("센터 회원 상세 · 매니저"), /담당 변경/, "권한 없으면 안 보인다");
});

test("버튼을 누르면 그 시트가 맨 위에 보인다", async (t) => {
  /* 1.1.42 웹에서 회원 상세의 "담당 변경" 을 누르면 담당 변경이 회원 상세
     **뒤에서** 열렸다. 둘 다 z-50 이었고, 값이 같으면 App.jsx 에서 먼저 적힌
     쪽이 밑으로 간다 -- 하필 담당 변경이 먼저 적혀 있었다. 누른 사람에게는
     아무 일도 일어나지 않은 것으로 보였고, 회원 상세를 X 로 닫아야 나타났다.

     JSX 순서는 그대로 두고 z-index 로 뒤집었다. 그래서 이 테스트는 **먼저
     적힌 것이 위에 선다**는, 순서만 보면 틀려 보이는 상태를 고정한다 --
     누가 "순서가 거꾸로네" 하고 되돌려 놓으면 여기서 걸린다. */
  const markupOf = await issueScreens(t);
  const markup = markupOf("전면 오버레이 겹침");

  const stack = [...markup.matchAll(/data-overlay="([^"]+)"[^>]*z-index:(\d+)/g)]
    .map(([, name, z]) => ({ name, z: Number(z) }));
  assert.deepEqual(stack.map((item) => item.name),
    ["담당 변경", "회원 상세", "이달 예상 급여", "출석 체크"],
    "App.jsx 와 같은 JSX 순서여야 이 테스트가 뜻이 있다");

  const zOf = (name) => stack.find((item) => item.name === name).z;
  assert.ok(zOf("담당 변경") > zOf("회원 상세"),
    "회원 상세 위에서 누르는 것이므로 그 위에 선다");
  assert.ok(zOf("회원 상세") > zOf("출석 체크"),
    "출석 체크에서도 회원 상세를 연다 -- 그쪽도 뒤에서 열리면 안 된다");
  assert.ok(zOf("담당 변경") > SHEET_Z,
    "회원 상세가 안에서 연 시트보다도 위여야 한다");
});

test("the handover preview says the rate the new instructor will actually get", async (t) => {
  /* 인계 후 단가는 **판정 2 라 정확히 말할 수 있다** -- 누적과 무관하게 남은
     회차 전부가 신규 단가다. 그래서 이 미리보기가 값어치가 있다.

     1:1 은 25,000, 2:1 은 2:1 신규 단가(30,000). 디오사는 그 둘보다 앞이라
     자기 표값을 그대로 받는다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("담당 인계");

  assert.match(sheet, /인계 후/);
  assert.match(sheet, /₩25,000/, "1:1 은 신규 단가");
  assert.match(sheet, /남은 \d+회 전부/);

  /* 누적이 **따라가지 않는다**는 것을 말해야 한다 (2026-10-23 대표 결정).
     말하지 않으면 대표는 전처럼 합산되는 줄 알고, 새 강사의 첫 재등록
     단가가 왜 신규인지 설명하지 못한다. */
  assert.match(sheet, /함께 넘어가지 않습니다/);
  assert.match(sheet, /새 강사가 실제로 한 수업만/);
  assert.doesNotMatch(sheet, /누적 수업 횟수도 함께 넘어갑니다/, "옛 문구가 남아 있으면 안 된다");

  // 퇴사 처리는 지우는 것이 아니다. 과거 급여가 남는다는 말이 함께 있어야 한다.
  assert.match(sheet, /퇴사 처리/);
  assert.match(sheet, /지난 수업과 급여 기록은 그대로 남고/);
});

test("the handover is blocked until the taught-but-unsettled lessons are closed", async (t) => {
  /* 담당이 바뀐 뒤에 확정하면 그 회차가 **새 강사의 급여**로 들어간다 --
     수업한 사람은 전 강사인데. 원장은 append-only 라 되돌릴 수 없다.

     그리고 확정 여부는 그 강사의 폰이 들고 있다. 대표 화면에서 안 보일 수
     있다는 것까지 말해야 한다. */
  const markupOf = await issueScreens(t);
  const blocked = markupOf("담당 인계 · 미확정 수업");

  assert.match(blocked, /확정하지 않은 수업 2건/);
  assert.match(blocked, /새 강사의 급여/);
  assert.match(blocked, /이 기기가 아는 것만입니다/);
  // 넘기기 버튼이 잠긴다.
  assert.match(blocked, /disabled=""[^>]*>[^<]*장 넘기기|장 넘기기/);
});

test("the pay sheet keeps its month off the close button", async (t) => {
  /* 전체 화면 (2026-11-08): 위 한 줄에 뒤로 · 제목 · 달 이동. 금액은 그 줄에 없다 --
     좁은 폭에서 겹치지 않게, 스크롤해도 남게(sticky). */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("이달 예상 급여");
  const payrollDOM = new JSDOM(sheet).window.document;
  const overlay = payrollDOM.querySelector("[data-overlay]");
  assert.ok(overlay.classList.contains("overflow-hidden"));
  assert.ok(overlay.firstElementChild.classList.contains("h-full"));
  assert.ok(overlay.querySelector("[data-my-pay] .overflow-y-auto"));
  const header = sheet.match(/<header[\s\S]*?<\/header>/);
  assert.ok(header, "위 줄이 따로 있다");
  assert.match(header[0], /sticky top-0/);
  assert.match(header[0], /aria-label="뒤로"/);
  assert.match(header[0], /내 급여/);
  assert.match(header[0], /2026년 9월/);
  assert.doesNotMatch(header[0], /₩/, "금액은 이 줄에 없다");
});

test("the product screen becomes a list on a phone, with the same numbers", async (t) => {
  /* 표는 두 축이 보여야 값어치가 있다. 폰에서는 첫 열과 반 칸만 보이고
     나머지는 가로 스크롤 뒤에 숨는다. */
  const markupOf = await issueScreens(t);
  const phone = markupOf("회원권 상품 · 폰 폭");
  const desktop = markupOf("회원권 상품");

  assert.equal(phone.includes("<table"), false, "폰에서는 표를 내지 않는다");
  assert.match(desktop, /<table/, "PC 에서는 표 그대로");
  // 칩 하나에 횟수와 금액이 함께 선다 -- 누르면 지금의 칸 상세가 열린다.
  assert.match(phone, /20회 /);
  assert.match(phone, /사용 중|집계 중/);
});

test("the settings hub groups the centre work, and folds the dangerous half", async (t) => {
  /* 한 줄로 늘어놓으면 열두 개다. 매일 쓰는 둘과 반년에 한 번 여는 것이 같은
     크기로 서 있으면 찾는 것을 눈으로 훑어야 한다.

     점검과 대표 설정은 **접힌 채로** 시작한다 -- 지나다 누를 자리에 두지
     않는다. 접힌 묶음도 머리글과 개수는 보여야 "빈 자리" 로 읽히지 않는다. */
  const markupOf = await issueScreens(t);
  const hub = markupOf("더보기 탭");

  for (const label of [">현황판<", ">회원 · 발급<", ">돈<", ">관리<", "점검", "대표 설정"]) {
    assert.ok(hub.includes(label), `${label} 묶음 머리글이 보여야 한다`);
  }
  // 펼쳐진 묶음의 항목은 보인다.
  assert.match(hub, /회원권 발급/);
  assert.match(hub, /급여 집계/);
  // 접힌 묶음의 항목은 아직 그려지지 않는다.
  assert.equal(hub.includes("이상한 건만 모아 보기"), false, "감사 로그는 접혀 있다");
  assert.equal(hub.includes("쓰던 엑셀의 회원"), false, "이관 데이터는 접혀 있다");
  assert.match(hub, /aria-expanded="false"/);
});

/* ── 대표 · 총괄매니저의 더보기는 대표 일이 위다 (2026-11-16 대표) ─────────
   "대표가 안 쓰는 강사 항목이 맨 위라 어수선하다." 대표 일 → 점검 → 접힌
   강사 메뉴 순서로 서고, 강사 · FC매니저 · 개인 모드는 **그대로**다. */
const orderOf = (markup, needles) => needles.map((needle) => {
  const at = markup.indexOf(needle);
  assert.ok(at >= 0, `${needle} 이(가) 보여야 한다`);
  return at;
});
const assertInOrder = (markup, needles, label) => {
  const at = orderOf(markup, needles);
  for (let index = 1; index < at.length; index += 1) {
    assert.ok(at[index - 1] < at[index], `${label}: ${needles[index - 1]} 이(가) ${needles[index]} 보다 위`);
  }
};

test("owner-level hub puts owner work first, then 점검, then the folded instructor menu", async (t) => {
  const markupOf = await issueScreens(t);
  for (const [folded, open] of [["더보기 탭", "더보기 탭 · 묶음 펼침"], ["더보기 탭 · 총괄매니저", "더보기 탭 · 묶음 펼침 · 총괄매니저"]]) {
    const hub = markupOf(folded);
    // 강사 메뉴는 접힌 채로 시작한다 -- 머리글과 설명만 보이고 항목은 그려지지 않는다.
    assert.match(hub, /강사 메뉴 · 강사 화면에 보이는 항목/, folded);
    assert.match(hub, /강사 계정에서 보이는 항목입니다/, folded);
    for (const hidden of ["수업 · 상담 · 휴무", "회원별 수업", "이번 달 내 수업 활동", "비포애프터 설정", "일정 색상", "사용법 다시 보기", "AI 수업기록 예시", "오늘의 지식"]) {
      assert.equal(hub.includes(hidden), false, `${folded}: ${hidden} 은(는) 접혀 있다`);
    }
    // 로그아웃은 접힌 묶음 안에 묻히지 않는다.
    assert.match(hub, /사진 · 로그아웃/, folded);
    const roleLabel = folded === "더보기 탭" ? "대표 전용" : "총괄매니저 전용";
    /* 2026-12-05 대표 "각 역할 로그인하면 더보기에 바로 보이게": 맨 위 전용 칸 → 그 밖의 묶음. 전용 칸의 항목은 아래에 다시 서지 않는다. */
    const top = [`data-role-home="${roleLabel}"`, "재등록 레이더", "강사 기록 현황", "회원권 발급", "회원 관리", "매출 인센 확정", "간부 인센", "급여 집계", "강사 관리"];
    for (const once of ["곧 끝나는 회원", "장부 대조 · 확정", "지점별 최종 명세"]) {
      assert.equal(hub.split(once).length - 1, 1, `${folded}: ${once} 은(는) 한 번만`);
    }
    assertInOrder(hub, [...top, ">현황판<", "만료 회원", ">회원 · 발급<", "PT 발급 대기", ">돈<", "FC 복지 수업 확정", "그룹 급여 정산", "공지사항", "화면 설정", "사진 · 로그아웃", "앱 정보", ">점검<", "강사 메뉴 · 강사 화면에 보이는 항목"], folded);

    const expanded = markupOf(open);
    assertInOrder(expanded, [
      ...top, ">현황판<", "만료 회원", "대표 설정", "내 설정", "화면 설정", "데이터 이관 · 백업", "사진 · 로그아웃",
      "감사 로그", "강사 메뉴 · 강사 화면에 보이는 항목",
      "수업 · 상담 · 휴무", "회원별 수업", "이번 달 내 수업 활동", "비포애프터 설정", "일정 색상", "사용법 다시 보기", "AI 수업기록 예시", "오늘의 지식",
    ], open);
  }
});

/* 2026-12-05 대표 "직원들이 순서 헷갈림 -- FC · 총괄 화면 우선, 강사도 보기 편하게".
   FC: 회원 · 발급 → 돈 → 내 수업 → 내 인센 · 복지.  강사: 내 수업 → 내 인센 · 복지. */
test("instructor, FC manager and personal hubs put each role's daily work first", async (t) => {
  /* 2026-12-05 대표 "강사 · FC · 총괄 입장에서 다시". 일정 등록 · 기록은 아래 탭과 같은 곳이라 바로가기로 내린다. */
  const markupOf = await issueScreens(t);
  const shortcuts = ["수업 · 상담 · 휴무", "회원별 수업"];
  const help = ["사용법 다시 보기", "AI 수업기록 예시", "접근권한 안내", "사진 · 로그아웃", "앱 정보"];
  const instructor = markupOf("더보기 탭 · 강사");
  assertInOrder(instructor, ['data-role-home="강사 전용"', "이번 달 내 수업 활동", "이번 달 매출 인센", "만료 회원", "담당이면 횟수 넣기",
    ">바로가기<", "공지사항", ...shortcuts, "오늘의 지식",
    ">내 설정<", "알림 설정", "비포애프터 설정", "일정 색상", "화면 설정", "데이터 이관 · 백업", "데이터 상태", ">도움말 · 계정<", ...help], "강사");
  const manager = markupOf("더보기 탭 · 매니저");
  assertInOrder(manager, ['data-role-home="FC 전용"', "PT 발급 대기", "회원권 발급", "회원 관리", "만료 회원", "매출 인센 확정", "FC 복지 수업 확정", "그룹 급여 정산", "내 매출 · 제출",
    ">회원 · 발급<", "지점 회원 현황", "회원권 상품",
    ">바로가기<", "공지사항", ...shortcuts, "이번 달 내 수업 활동", ">내 설정<", ">도움말 · 계정<", ...help], "FC매니저");
  /* FC 에게 "FC 복지 수업" 이 둘(내 것 · 확정) 서면 헷갈린다 -- 확정 쪽 하나만. */
  assert.equal(manager.includes("담당이면 횟수 넣기"), false);
  assert.equal(markupOf("더보기 탭").includes("담당이면 횟수 넣기"), false, "대표도 확정 쪽만");
  assert.equal(instructor.includes(">우리 지점<"), false, "점장 · 부원장이 아니면 우리 지점 묶음이 없다");
  const branchManager = markupOf("더보기 탭 · 점장");
  assertInOrder(branchManager, ['data-role-home="강사 전용"', "이번 달 내 수업 활동", "재등록 레이더", "수업 별점", ">바로가기<", ">내 설정<"], "점장");
  assert.equal(branchManager.includes(">우리 지점<"), false, "점장 항목도 전용 칸에 들어가 빈 묶음은 사라진다");
  assert.equal(markupOf("더보기 탭 · 개인 모드").includes("data-role-home"), false, "개인 모드에는 전용 칸이 없다");
  assertInOrder(markupOf("더보기 탭 · 개인 모드"), [">이번 달<", "월간 리포트", ">바로가기<", ...shortcuts, ">내 설정<", "비포애프터 설정", "센터명 · 단가", "일정 색상", ...help], "개인 모드");
  for (const name of ["더보기 탭 · 강사", "더보기 탭 · 매니저", "더보기 탭 · 개인 모드"]) {
    assert.equal(markupOf(name).includes("강사 메뉴"), false, `${name}: 강사 메뉴 묶음은 대표 배치에만`);
  }
});

test("a role that sees none of a group never sees its heading", async (t) => {
  /* 빈 머리글만 남기면 "여기 뭔가 있어야 하는데 안 보인다" 가 되고, 그것은
     권한이 없다는 말보다 나쁘다. */
  const markupOf = await issueScreens(t);
  const instructor = markupOf("더보기 탭 · 강사");

  assert.equal(instructor.includes(">현황판<"), false);
  assert.equal(instructor.includes(">돈<"), false);
  assert.equal(instructor.includes(">관리<"), false);
  assert.equal(instructor.includes("대표 설정"), false);
  assert.equal(instructor.includes("점검"), false);
});

test("confirming instructor names says what will freeze, before it freezes", async (t) => {
  /* 되돌리는 문이 없다 -- 되돌리려면 한 사람씩 강사 관리에서 다시 저장해야
     한다. 그러니 **무엇이 굳는지**가 누르기 전에 보여야 하고, 이미 되돌아간
     이름("e asy")이 섞여 있으면 그것이 굳는다는 말도 같은 화면에 있어야 한다. */
  const markupOf = await issueScreens(t);
  const card = markupOf("더보기 탭 · 강사 이름 확정");

  assert.match(card, /강사 이름 확정/);
  assert.match(card, /지금 적혀 있는 이름을 그대로 확정합니다/);
  assert.match(card, /이름을 바꾸지 않습니다/);
  assert.match(card, /그 이름이 굳습니다/);
  // 미리보기 버튼이 먼저다. 목록 없이 확정을 누를 수 없다.
  assert.match(card, /누가 확정되는지 보기/);
});

test("a centre with nothing left to confirm says so instead of looking broken", async (t) => {
  const markupOf = await issueScreens(t);
  const card = markupOf("더보기 탭 · 강사 이름 확정 · 할 것 없음");
  assert.match(card, /확정할 것이 없습니다/);
});

test("confirmed pay and planned pay are two numbers, never one", async (t) => {
  /* 앞은 원장에 박혀 되돌릴 수 없고, 뒤는 회원권이 모자라면 한 푼도 나가지
     않는다. 합치면 강사는 둘을 구분할 수 없고, 월말에 대표의 집계와 다른
     숫자를 들고 묻는다. */
  const markupOf = await issueScreens(t);
  const card = markupOf("예상 급여 카드 · 예정 포함");

  /* 2026-11-08 대표: 확정 대기는 "자세히 보기" 를 눌러서 본다. 카드는 확정 금액 하나뿐 --
     합치지도 않는다 (₩130,000 그대로, 대기 ₩90,000 을 더한 ₩220,000 이 아니다). */
  assert.match(card, /₩130,000/);
  assert.doesNotMatch(card, /₩220,000/);
  assert.doesNotMatch(card, /확정 대기/);
  assert.doesNotMatch(card, /회원권이 없어 빠지지 않는 수업/);
  // 옮겨 간 자리: 내 급여 화면 맨 위 요약에 확정 대기 건수 · 금액이 따로 있다.
  const detail = markupOf("이달 예상 급여 · 확정 대기 · 보정");
  assert.match(detail, /data-pay-summary/);
  assert.match(detail, /확정 대기/);
  assert.match(detail, /data-pay-pending/);
});

test("a notice popup has two buttons, and an important one cannot be put off", async (t) => {
  /* [확인했습니다(다시 표시하지 않기)] 는 그 기기에 적고, [나중에 다시보기] 는 이번만
     넘긴다. 중요 공지에는 [나중에 다시보기] 가 없다 -- 확인 전까지 닫을 수 없다.
     **어느 쪽이 어느 쪽인지 화면이 말해야** 누르는 사람이 고를 수 있다. */
  const markupOf = await issueScreens(t);
  const important = markupOf("공지 팝업 · 중요");
  const normal = markupOf("공지 팝업");

  assert.match(important, /다음 주 월요일 휴무/);
  assert.match(important, /확인했습니다\(다시 표시하지 않기\)/);
  assert.equal(important.includes("나중에 다시보기"), false, "중요 공지는 미룰 수 없다");
  assert.match(important, /중요 공지는 확인해야 닫힙니다/);
  assert.match(important, /2건 중 1건/);
  assert.match(important, /대표 · 2026\.10\.11 09:30/, "작성자 · 올린 시각");
  assert.equal(important.includes("<a "), false, "본문의 주소를 링크로 만들지 않는다");
  assert.equal(important.includes("<img"), false);
  assert.equal(important.includes("아래로 끌어 닫기"), false, "끌어서 닫는 길을 두지 않는다");

  assert.match(normal, /확인했습니다\(다시 표시하지 않기\)/);
  assert.match(normal, /나중에 다시보기/);
  assert.match(normal, /다음에 앱을 열 때 다시 보여드립니다/);
});

test("the notice list is one screen, with writing bolted on for the owner level", async (t) => {
  /* 둘로 나누면 "내가 쓴 공지가 강사에게 어떻게 보이나" 를 확인할 자리가 없어진다. */
  const markupOf = await issueScreens(t);
  const owner = markupOf("공지사항 · 대표");
  const instructor = markupOf("공지사항 · 강사");

  assert.match(owner, /새 공지/);
  assert.match(owner, /다음 주 월요일 휴무/);
  assert.match(owner, /총괄 · 2026\.10\.05 18:00/, "작성자 이름과 올린 시각");
  assert.match(owner, /수정/);
  assert.match(owner, /삭제/, "대표는 남이 쓴 공지도 지운다");
  // 기간이 끝난 공지는 쓰는 사람에게 "기간 끝남" 으로 남는다.
  assert.match(owner, /기간 끝남/);

  assert.match(instructor, /다음 주 월요일 휴무/);
  assert.equal(instructor.includes("지난 공지"), false, "표시 종료일이 지나면 숨긴다");
  assert.equal(instructor.includes("새 공지"), false, "강사는 쓰지 않는다");
  assert.equal(instructor.includes(">삭제<"), false);
  assert.match(instructor, /다시 표시하지 않기를 누른 공지도 여기서 읽을 수 있습니다/);
  assert.equal(instructor.includes("<a "), false, "본문은 글자 그대로");
});

test("the notice form: everyone by default, branches to pick, the end date and no image or link", async (t) => {
  /* 빈 목록을 "아무도 아님" 으로 읽으면 공지를 쓰고 아무에게도 안 보이는
     일이 생기고, 쓴 사람은 그것을 알 길이 없다. */
  const markupOf = await issueScreens(t);
  const form = markupOf("공지사항 · 새 공지");

  assert.match(form, /지점을 고르지 않으면 전체 강사입니다/);
  assert.match(form, /전체 강사/);
  assert.match(form, /표시 종료일/);
  assert.match(form, /중요 공지는 꼭 정해 주세요/);
  assert.match(form, /확인했습니다\] 를 누르기 전까지 닫을 수 없습니다/);
  assert.equal(form.includes("이미지"), false, "이미지 칸이 없다");
  assert.equal(form.includes("링크"), false, "링크 칸이 없다");
});

test("the app update card starts empty and says so", async (t) => {
  /* 1.1.33 이 스토어에 올라갈 때까지 비어 있는 것이 정상이다. 빈 설정이 곧
     "아무것도 띄우지 않음" 이라는 말이 화면에 있어야, 대표가 켜지 않은 것과
     고장 난 것을 가른다. */
  const markupOf = await issueScreens(t);
  const card = markupOf("더보기 탭 · 앱 업데이트 안내");

  assert.match(card, /앱 업데이트 안내/);
  assert.match(card, /비워 두면 아무것도 띄우지 않습니다/);
  assert.match(card, /Android 최신 빌드/);
  assert.match(card, /iOS 최소 빌드/);
  // 확정 차단은 같은 화면에 있되, 무엇이 걸리는지 먼저 말한다.
  assert.match(card, /수업 확정 자체가 막힙니다/);
  assert.match(card, /웹 칸을 잘못 올리면 대표 화면에서도 확정이 막힙니다/);
  assert.match(card, /기준이 없습니다/);
});

test("a pass whose later round expires first says so on the card", async (t) => {
  /* 2026-10-09 부터 차감이 차수 순이다. 1차에 잔여가 남아 있는 동안 2차는
     쓰이지 않는데, 그 2차가 먼저 만료되면 회원이 돈을 낸 회차가 손도 못 대 보고
     사라진다. 자동으로 피하지 않으므로 -- 순서를 뒤집으면 예측이 깨지고 그것이
     차수 순으로 바꾼 이유였다 -- 화면이 먼저 말하는 것이 유일한 안전장치다. */
  const markupOf = await issueScreens(t);
  const detail = markupOf("회원 상세 · 만료일 순서 경고");

  assert.match(detail, /2차가 1차보다 먼저 만료돼요/);
  assert.match(detail, /만료일을 확인해 주세요/);
});

test("the centre-wide expiry order screen names what it is for", async (t) => {
  /* 대표가 한 화면에서 어긋난 회원을 보고 만료일을 옮긴다. 회원권이 왜
     차수 순으로 빠지는지가 같은 화면에 없으면, 경고만 보고 무엇을 고칠지
     모른다. */
  const markupOf = await issueScreens(t);
  const screen = markupOf("더보기 탭 · 만료일 순서 확인");

  assert.match(screen, /만료일 순서 확인 필요/);
  assert.match(screen, /차수가 빠른 것부터/);
  assert.match(screen, /쓰이지 못한 채 사라집니다/);
});

test("appointing an area manager says what opens and what stays with the owner", async (t) => {
  /* 대표와 같은 권한이다. 되돌리는 것이 쉽지 않으므로 무엇을 넘기는지가
     누르기 전에 화면에 있어야 한다 -- "같은 권한" 한 마디로는 알 수 없다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("강사 관리 · 총괄매니저 지정");

  assert.match(sheet, /총괄매니저로 지정/);
  assert.match(sheet, /전 지점을 보고 처리합니다/);
  // 대표에게 남는 넷이 같은 화면에 있어야 한다.
  assert.match(sheet, /대표만 할 수 있는 것은 넷입니다/);
  assert.match(sheet, /총괄매니저 지정·해제/);
  assert.match(sheet, /이관 초기화/);
  // 기본 지점은 편의일 뿐 경계가 아니다. 그렇게 읽히면 안 된다.
  assert.match(sheet, /다른 지점도 전부 볼 수 있습니다/);
});

test("an old app cannot show the area manager screens, and the sheet says so first", async (t) => {
  /* 1.1.32 이하는 area_manager 라는 글자를 모른다. 규칙은 다 열어 주는데
     화면이 어느 역할 목록에도 넣지 않아서, 로그인은 되고 더보기가 거의 빈다 --
     거부가 아니라 "없음" 으로 도착하므로 그 사람은 고장인지 권한인지 모른다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("강사 관리 · 총괄매니저 지정 · 옛 앱");

  assert.match(sheet, /빌드 64/);
  assert.match(sheet, /빌드 65 이상/);
  assert.match(sheet, /더보기가 거의 비어 보입니다/);
});

test("releasing an area manager is not a dismissal", async (t) => {
  /* 퇴사와 섞이면 대표는 그 사람의 담당 회원과 급여가 어떻게 되는지부터
     다시 묻는다. 계정 교체 화면이 "퇴사가 아닙니다" 를 먼저 말하는 것과
     같은 자리다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("강사 관리 · 총괄매니저 해제");

  assert.match(sheet, /강사로 되돌리기/);
  assert.match(sheet, /퇴사가 아닙니다/);
  assert.doesNotMatch(sheet, /총괄매니저로 지정<\/button>/);
});

test("the owner can make an instructor an FC manager and back, nobody else sees it", async (t) => {
  /* 2026-12-17: 전에는 FC매니저를 강사 추가 때만 고를 수 있었다. */
  const markupOf = await issueScreens(t);
  assert.match(markupOf("강사 관리 · 수정"), /data-fc-role="manager"[^>]*>FC매니저로 지정<\/button>/);
  assert.match(markupOf("강사 관리 · FC매니저 지점 여럿"), /data-fc-role="instructor"[^>]*>FC매니저 → 강사로 되돌리기<\/button>/);
  assert.doesNotMatch(markupOf("강사 관리 · 총괄매니저가 본 화면"), /data-fc-role=/);
  assert.doesNotMatch(markupOf("강사 관리 · 총괄매니저 해제"), /data-fc-role=/);
});

test("releasing an area manager can go back to FC manager, not only instructor", async (t) => {
  /* 2026-12-17: FC매니저 → 총괄 → 해제 하니 강사로 떨어졌고, 앱에는 강사를
     FC매니저로 올리는 문이 없어 되돌릴 수 없었다. 해제할 때 고르게 한다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("강사 관리 · 총괄매니저 해제");

  assert.match(sheet, /data-role-revert="instructor"/);
  assert.match(sheet, /data-role-revert="manager"[^>]*>FC매니저로 되돌리기<\/button>/);
});

test("an area manager never sees the button that would make another one", async (t) => {
  /* 열리면 대표가 모르는 사이에 그 자리가 늘고, 되돌리는 문은 없다.
     규칙도 막지만 눌러도 거부되는 버튼은 고장으로 보인다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("강사 관리 · 총괄매니저가 본 화면");

  assert.doesNotMatch(sheet, /총괄매니저로 지정/);
  assert.doesNotMatch(sheet, /강사로 되돌리기/);
  // 나머지 강사 관리는 그대로 할 수 있다.
  assert.match(sheet, /퇴사 처리/);
});

test("the account swap says what moves and what does not", async (t) => {
  /* 2026-10 에 대표가 퇴사 + 추가로 했다가 그 사람의 그 달 수업료가 두 uid 로
     흩어졌다. 퇴사와 다른 일이라는 것, 그리고 원장은 옮기지 않는다는 것이
     누르기 전에 화면에 있어야 한다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("강사 관리 · 계정 교체");

  assert.match(sheet, /계정 교체/);
  assert.match(sheet, /퇴사가 아닙니다/);
  // 옮겨지는 것이 숫자로 선다. 누적은 더하는 값이라 되돌릴 수 없다.
  assert.match(sheet, /회원권 담당/);
  assert.match(sheet, /184회/);
  assert.match(sheet, /앞으로의 일정/);
  assert.match(sheet, /지난 수업 기록\(원장\)은 옮기지 않습니다/);
  // 합쳐 보일 금액을 미리 말한다.
  assert.match(sheet, /630,000/);
});

test("adding an instructor warns when someone who left has the same name", async (t) => {
  /* 막지는 않는다 -- 동명이인은 실제로 있고, 둘을 가릴 수 있는 것은 대표뿐이다.
     길만 알려 준다. */
  const markupOf = await issueScreens(t);
  const add = markupOf("강사 관리 · 추가 · 동명 퇴사자");

  assert.match(add, /같은 이름의/);
  assert.match(add, /로그인 계정만 바꾸는 것이라면/);
  assert.match(add, /\[계정 교체\]/);
});

test("the backup screen offers the previous phone's records", async (t) => {
  /* 2026-10-04 에 시작 화면의 "이 계정의 기록을 불러올까요?" 를 센터 소속
     강사에게는 띄우지 않기로 했다 -- 그 기기가 비어 있는 것은 사고가 아니다.

     대신 이 버튼이 유일한 길이 됐다. 없으면 폰을 바꾼 강사가 옛 수업기록을
     되살릴 방법이 아예 없다. */
  const markupOf = await issueScreens(t);
  const backup = markupOf("더보기 탭 · 백업");
  assert.match(backup, /이전 폰 기록 불러오기/);
  // 무엇이 되살아나고 무엇이 영향을 안 받는지 그 자리에서 말한다.
  assert.match(backup, /수업기록 원문/);
  assert.match(backup, /센터 서버에 있어 영향이 없습니다/);
});

test("the phone edit sheet never shows the whole current number", async (t) => {
  /* 강사에게 명부는 뒤 4자리로 가려져 있다. 수정 창에서 전체를 보여 주면
     그 창이 곧 번호를 보는 길이 된다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("센터 회원 상세 · 연락처 수정");

  assert.match(sheet, /연락처 수정/);
  assert.match(sheet, /새 연락처/);
  // 가운데를 가린 모양만 보인다.
  assert.doesNotMatch(sheet, /01012345678/);
  assert.doesNotMatch(sheet, /010-1234-5678/);
});

test("the phone edit sheet says the app login will break", async (t) => {
  /* 번호가 바뀐 계정은 더 이상 그 회원이 아니다. 누르기 전에 말한다. */
  const markupOf = await issueScreens(t);
  const sheet = markupOf("센터 회원 상세 · 연락처 수정");
  assert.match(sheet, /새 번호로 다시 로그인/);
  // 회원 id 가 그대로라는 것도 말한다 -- 대표가 가장 걱정하는 자리다.
  assert.match(sheet, /회원 번호\(ID\)는 바뀌지 않습니다/);
});

test("the instructor sees the edit button for their own member", async (t) => {
  /* 번호가 틀려 있으면 수업이 끝난 자리에서 바로 고치는 편이 낫다. 서버가
     담당인지 다시 본다. */
  const markupOf = await issueScreens(t);
  assert.match(markupOf("센터 회원 상세 · 강사 · 연락처 수정"), />연락처 수정</);
});

test("the edit button is absent where nothing can save it", async (t) => {
  // onChangePhone 이 없으면 누를 곳을 만들지 않는다.
  const markupOf = await issueScreens(t);
  assert.doesNotMatch(markupOf("센터 회원 상세 · 대표"), />연락처 수정</);
});

test("the owner sees who changed whose number, with the digits masked", async (t) => {
  /* 강사도 바꿀 수 있게 된 뒤로 대표가 따로 봐야 하는 줄이다 -- 번호는
     회원의 정체라, 누가 남의 번호를 건드렸는지가 묻히면 안 된다. */
  const markupOf = await issueScreens(t);
  const audit = markupOf("감사 로그");

  assert.match(audit, /연락처 변경/);
  assert.match(audit, /이두리/);
  // 가운데를 가린다. 전체 번호는 감사 화면에도 늘어놓지 않는다.
  assert.match(audit, /010····4444 → 010····8888/);
  assert.doesNotMatch(audit, /01033334444/);
  assert.doesNotMatch(audit, /01099998888/);
  // 누가 바꿨는지 -- 강사가 바꾼 줄을 알아볼 수 있어야 한다.
  assert.match(audit, /강사/);
});

/* ── 번호 점검 ───────────────────────────────────────────────────────────

   이 번호로는 회원 앱에 로그인해도 명부에서 찾지 못한다. 한꺼번에
   정규화하지 않는 이유는 아예 틀린 번호가 섞여 있기 때문이다 -- 고치면 그것이
   "정상" 이 되어 더 찾기 어려워진다. */

test("the phone check shows the stored spelling, untouched", async (t) => {
  const markupOf = await issueScreens(t);
  const screen = markupOf("번호 점검");

  assert.match(screen, /번호 점검/);
  // 저장된 그대로다. 대표가 고쳐야 할 것이 바로 이 철자다.
  assert.match(screen, /010-1234-5678/);
  assert.match(screen, /02-1234-5678/);
  assert.match(screen, /연락처 수정/);
  // 연결된 회원은 번호를 바꾸면 로그인이 끊긴다. 미리 말한다.
  assert.match(screen, /앱 연결됨/);
});

test("nothing wrong and could not read are different screens", async (t) => {
  /* 한 문구로 뭉개면 고장을 정상으로 읽는다. */
  const markupOf = await issueScreens(t);
  assert.match(markupOf("번호 점검 · 이상 없음"), /깨진 번호가 없습니다/);

  const failed = markupOf("번호 점검 · 조회 실패");
  assert.match(failed, /불러오지 못했습니다/);
  assert.match(failed, /코드 permission-denied/);
  assert.doesNotMatch(failed, /깨진 번호가 없습니다/);
});

test("the centre settings screen does not open for an instructor", async (t) => {
  /* 강사에게 이 화면은 아무것도 바꾸지 못하는 칸 셋이다. 센터명을 고쳐도
     센터가 바뀌지 않고, 그룹 단가를 고쳐도 급여가 바뀌지 않는다 -- 그쪽은
     회원권 원장이 정한다. 바꿀 수 있는 것처럼 보이는 자리가 실은 아무것도
     아닌 것이 제일 나쁘다.

     메뉴에서 빼는 것만으로는 부족하다. 뒤로 가기나 저장된 화면 상태로 이
     자리에 다시 닿을 수 있다. */
  const markupOf = await issueScreens(t);
  const instructor = markupOf("더보기 탭 · 센터 정보 · 강사");
  assert.doesNotMatch(instructor, /센터 기본 정보/);

  const owner = markupOf("더보기 탭 · 센터 정보");
  assert.match(owner, /센터 기본 정보/);

  /* 미소속 개인 강사에게는 그대로 보인다. 그 사람에게는 이 세 값이 유일한
     설정이고, 월간 리포트가 실제로 그것으로 계산한다. */
  const legacy = markupOf("더보기 탭 · 센터 정보 · 개인 모드");
  assert.match(legacy, /센터 기본 정보/);
});

test("this month's activity answers what the instructor did, from two named sources", async (t) => {
  /* 한 화면에 두 출처가 있다. 회원권과 돈에 닿는 것은 서버 원장이고,
     출석·노쇼·취소와 기록·사진은 이 기기다 -- 원장에는 차감만 남아서 취소한
     수업은 서버에 아예 적히지 않는다.

     **말없이 섞으면 숫자가 어긋났을 때 어느 쪽을 의심할지 아무도 모른다.**
     그래서 화면이 출처를 말하는지까지 함께 고정한다. */
  const markupOf = await issueScreens(t);
  const report = markupOf("더보기 탭 · 월간 리포트");

  // 수업 수와 지난달 대비. 급여 집계와 같은 원장에서 센다.
  assert.match(report, /4건/);
  assert.match(report, /지난달 3건 · \+1/);
  assert.match(report, /급여 집계와 .*같은 출처/s);

  // 출석 둘 · 노쇼 하나 · 취소 하나. 아직 예약인 한 건은 비율에서 빠진다.
  assert.match(report, /50%/, "출석 2 / 찍힌 4 (노쇼와 취소도 분모다)");
  assert.match(report, /아직 예약 상태인 1건은 비율에서 빼고 셉니다/);
  assert.match(report, /이 기기의 일정.*에서 셉니다/s);

  // 챙길 회원. 이름만으로는 무엇을 해야 할지 알 수 없어 이유가 함께 간다.
  assert.match(report, /챙길 회원/);
  assert.match(report, /잔여 5회 이하/);
  assert.match(report, /14일 안 만료/);
  assert.match(report, /21일 넘게 수업 없음/);

  /* 종료는 끝이 아니라 재등록을 말할 시점이다. 끝난 수만 보여주면 그것이
     좋은 소식인지 나쁜 소식인지 알 수 없다. */
  assert.match(report, /1장 · 재등록 1명/);
  assert.match(report, /김하나 · 재등록/);

  // 기록 두 건 중 한 건, 사진 한 장(두 목록에 있어도 한 장이다).
  assert.match(report, /50%/);
  assert.match(report, /1장/);
});

test("what we could not read is never drawn as a zero", async (t) => {
  /* 0 은 "그런 일이 없었다" 로 읽힌다. 지난달을 못 읽고 0건으로 두면 이번
     달 전부가 "증가" 로 보이고, 강사는 자기가 두 배로 일했다고 읽는다. */
  const markupOf = await issueScreens(t);
  const partial = markupOf("더보기 탭 · 월간 리포트 · 지난달 못 읽음");

  assert.match(partial, /지난달을 불러오지 못했습니다 \(코드 unavailable\)/);
  assert.doesNotMatch(partial, /지난달 0건/);
  // 나머지는 그대로 선다 -- 증감 한 줄 때문에 화면 전체를 닫지 않는다.
  assert.match(partial, /챙길 회원/);

  /* 이번 달 원장을 통째로 못 읽은 경우. 0건을 보고 넘어가면 그 달 정산에서야
     안다. */
  const failed = markupOf("더보기 탭 · 월간 리포트 · 조회 실패");
  assert.match(failed, /코드 permission-denied/);
  /* 회원 쪽 셋은 전부 센터 원장에서 나온다. 0명 · 0장으로 그리면 "이번 달엔
     아무 일도 없었다" 로 읽히고, 강사는 그 달 정산에서야 아니었다는 것을 안다. */
  assert.doesNotMatch(failed, /챙길 회원<\/h2>/);
  assert.doesNotMatch(failed, /0장 · 재등록 0명/);
  assert.doesNotMatch(failed, /0명<\/p>/);
  assert.match(failed, /수업한 회원 · 챙길 회원 · 종료시킨 회원권을 셀 수 없습니다/);
  // 기기에 있는 것은 그대로 보인다 -- 한 줄 때문에 화면 전체를 닫지 않는다.
  assert.match(failed, /이 기기의 일정/);
});

test("the expiry report says how many are still inside the 30-day window", async (t) => {
  /* 재등록 창이 30일이라, 달 중간에는 이번 달 만료의 대부분이 아직 정해지지
     않았다. 그것을 "안 돌아옴" 으로 세면 매달 초마다 재등록률이 떨어진 것처럼
     보인다. 지난달은 정해져 있다. */
  const markupOf = await issueScreens(t);
  const report = markupOf("만료 회원 · 강사");
  assert.match(report, /2명 중 1명이 다시 등록했습니다/);
  assert.match(report, /돌아온/);
  assert.match(report, /안돌아온/);
  assert.match(report, /재등록/);
  assert.doesNotMatch(report, /아직 30일/, "지난달은 이미 정해졌다");

  const failed = markupOf("만료 회원 · 조회 실패");
  assert.match(failed, /코드 permission-denied/);
  assert.doesNotMatch(failed, /만료된 회원이 없습니다/, "못 읽은 것을 없는 것으로 보이면 안 된다");
});

test("재등록 레이더 · 점장: 우리 지점 · 읽는 법 · 면담 · 기록률 · 비포애프터 없음 (2026-11-24)", async () => {
  const markup = await screenMarkup();
  const radar = markup("재등록 레이더 · 점장");
  assert.match(radar, /우리 지점 재등록 레이더/);
  assert.match(radar, /맡은 지점 회원만 보여요/);
  assert.match(radar, /data-radar-guide="open"/);
  /* 쉬운 말 (2026-11-24 대표: "이해하기 쉬운 단어로") */
  assert.match(radar, /이번 주 상담 \(빨간 표시\)/);
  assert.match(radar, /이번 주 수업 안에 재등록 이야기를/);
  assert.match(radar, /남은 수업 N회/);
  assert.match(radar, /지금처럼 다니면 N회 못 쓰고 끝남/);
  assert.match(radar, /강사 면담할 때/);
  assert.match(radar, /곧 끝나는 회원 1명/);
  assert.match(radar, /면담 화면 띄우기/, "펼친 강사 카드에서 면담 화면을 띄운다");
  assert.doesNotMatch(radar, />급함</, "급함 · 잔여 · 만료 같은 말 대신 쉬운 말");
  /* 면담 화면: 이야기할 순서대로 네 묶음 · 묶음마다 물어볼 말 */
  const interview = markup("재등록 레이더 · 면담 화면");
  assert.match(interview, /data-radar-interview=/);
  assert.match(interview, /선생님/);
  assert.match(interview, /data-radar-interview-section="this_week"/);
  assert.match(interview, /data-radar-interview-section="coming_less"/);
  assert.match(interview, /data-radar-interview-section="left_over"/);
  assert.match(interview, /data-radar-interview-section="no_note"/);
  assert.match(interview, /이렇게 물어보세요/);
  assert.match(interview, /강사를 평가하는 점수가 아니에요/);
  assert.match(interview, /닫기/);
  assert.doesNotMatch(radar, /기록률/, "점장 화면에는 강사 기록률이 없다");
  assert.doesNotMatch(radar, /비포애프터 공유 현황을 읽지 못해/, "숨긴 신호를 실패로 말하지 않는다");
  assert.doesNotMatch(radar, /확인 중… 오는 대로/);
});

test("재등록 레이더: 급한 회원 · 신호 · 못 읽은 신호는 빼고 코드로 말한다 (2026-11-21)", async (t) => {
  const markupOf = await issueScreens(t);
  const radar = markupOf("재등록 레이더");
  assert.match(radar, /강사가 따로 할 일은 없어요/, "강사 일을 늘리지 않는다는 것을 화면이 말한다");
  assert.match(radar, /data-summary-tile="radar_urgent"><p[^>]*>이번 주 상담<\/p><p[^>]*>1명</, "요약 줄의 이번 주 상담 칸");
  assert.match(radar, /data-radar-signal="pace_drop"/);
  assert.match(radar, /data-radar-signal="no_attendance_8w"/);
  assert.match(radar, /비포애프터 공유 현황을 읽지 못해 그 신호는 빠졌어요 \(코드 permission-denied\)/);
  assert.doesNotMatch(radar, /data-radar-signal="before_after_/, "못 읽은 비포애프터를 \"안 보냄\" 으로 칠하지 않는다");
  assert.match(radar, /끝난 회원 2명 중 1명 다시 등록/, "표본이 적으면 퍼센트를 내지 않는다");
  /* 지점별로 (2026-11-21 대표): 반송 칩이 먼저 고르고, 지점 없는 박서연은 "지점 없음" 칩 뒤에 있다 */
  assert.match(radar, /data-branch-tab="bansong"/);
  assert.match(radar, /지점 없음/);
  assert.doesNotMatch(radar, /박세나/, "고르지 않은 지점의 회원은 그리지 않는다");
});

test("PC 에서는 메뉴 | 화면 두 칸, 현황판은 강사 표 + 오른쪽 상세 (2026-11-21 현황판 웹 배치안 1단계)", async (t) => {
  const markupOf = await issueScreens(t);
  const hub = markupOf("더보기 탭 · PC");
  assert.match(hub, /data-wide-centre/);
  assert.match(hub, /data-wide-nav-item="renewal-radar"/);
  assert.match(hub, /data-wide-hub-card="renewal-radar"/, "첫 화면은 현황판 바로가기");
  /* 2026-12-05 대표 "PC 버전으로는 역할별로 안 나눠져 있음": PC 첫 화면도 맨 위가 역할 전용 칸, 왼쪽 메뉴 맨 위도 같은 묶음. */
  assert.match(hub, /data-wide-hub-section="대표 전용"/);
  assert.match(hub, /data-wide-hub-section="현황판"/, "전용 칸에 없는 현황판 화면은 그 아래");
  assert.ok(hub.indexOf('data-wide-hub-section="대표 전용"') < hub.indexOf('data-wide-hub-section="현황판"'));
  const nav = hub.slice(hub.indexOf("data-wide-nav"), hub.indexOf("data-wide-hub>"));
  assert.ok(nav.indexOf(">대표 전용<") >= 0 && nav.indexOf(">대표 전용<") < nav.indexOf(">현황판<"), "왼쪽 메뉴 맨 위도 대표 전용");
  assert.equal(nav.split('data-wide-nav-item="payroll"').length - 1, 1, "급여 집계는 메뉴에 한 번만");
  const picked = markupOf("더보기 탭 · PC · 화면 고름");
  assert.match(picked, /data-wide-nav-item="payroll"[^>]*aria-current="page"|aria-current="page"[^>]*data-wide-nav-item="payroll"/, "고른 화면이 메뉴에 표시된다");
  assert.match(picked, /data-wide-nav-item="renewal-radar"/, "화면을 골라도 메뉴가 남는다");
  // 폰 배치(SSR 기본)는 그대로 한 칸
  assert.doesNotMatch(markupOf("더보기 탭"), /data-wide-centre/);

  const radar = markupOf("재등록 레이더 · PC");
  assert.match(radar, /data-instructor-table/);
  assert.match(radar, /data-aggregate-detail/);
  assert.match(radar, /data-radar-detail="u1"/);
  assert.match(radar, /data-radar-signal="pace_drop"/, "상세 칸에 회원 신호");
  assert.match(radar, /data-summary-tile="radar_urgent"/);
  assert.doesNotMatch(radar, /data-radar-row=/, "PC 에서는 카드 대신 표");
  assert.match(markupOf("재등록 레이더"), /data-radar-row="u1"/, "폰은 카드 그대로");
});

test("돈 화면도 PC 에서는 지점 칩 · 표 · 오른쪽 상세 (2026-11-21 현황판 웹 배치안 2단계)", async (t) => {
  const markupOf = await issueScreens(t);
  const pay = markupOf("급여 집계 · 두 지점 · PC");
  assert.match(pay, /data-payroll-wide/);
  assert.match(pay, /data-branch-tab="all"/, "전 지점 합계가 첫 칩");
  assert.match(pay, /data-branch-tab="centum"/);
  assert.match(pay, /data-instructor-table/);
  assert.match(pay, /data-payroll-detail=/, "고른 강사의 단가별 · 회원별이 오른쪽에");
  assert.match(pay, /센터 전체 CSV/);
  assert.doesNotMatch(markupOf("급여 집계 · 두 지점"), /data-payroll-wide/, "폰은 그대로");
  const issue = markupOf("발급 내역 · PC");
  assert.match(issue, /data-issue-wide/);
  assert.match(issue, /data-issue-detail=/);
  assert.match(issue, /CSV 내려받기/);
  assert.doesNotMatch(markupOf("발급 내역"), /data-issue-wide/, "폰은 그대로");
});

test("매출 인센: 강사는 응원 · 후보 · 어긋난 줄, FC 는 두 장부 대조 · 확정 잠김 · 대표 알림 문구 (2026-11-21)", async (t) => {
  const markupOf = await issueScreens(t);
  const mine = markupOf("매출 인센 · 강사");
  assert.match(mine, /data-sales-cheer="cheer_first"/);
  assert.match(mine, /data-sales-status="submitted"/);
  assert.match(mine, /두 장부가 달라 아직 확정되지 않았어요/);
  assert.match(mine, /data-sales-suggestions/, "넣지 않은 이두리 결제가 후보로");
  assert.match(mine, /이두리/);
  assert.match(mine, /두 장부 다름/, "어긋난 그룹 줄 표시");
  assert.doesNotMatch(mine, /data-sales-entry="o1"/, "강사 화면에 사무실 장부 없음");
  const board = markupOf("매출 인센 · FC · PC");
  assert.match(board, /data-sales-pair="agreed"/);
  assert.match(board, /data-sales-pair="differs"/);
  assert.match(board, /다른 칸: 금액/);
  assert.match(board, /두 장부가 같아야 확정할 수 있어요/);
  assert.match(board, /확정하면 대표님에게 알림이 갑니다/);
  assert.match(board, /data-instructor-table/);
  /* 2026-11-21 대표: 그룹은 개인 매출 인센과 다른 칸, FC 복지 수업료는 따로 */
  assert.match(mine, /data-sales-section="personal"/);
  assert.match(mine, /data-sales-section="group"/);
  assert.match(mine, /data-summary-tile="sales_group"/);
  /* 2026-12-05 대표: FC 복지 수업은 매출 인센과 따로 -- 매출 인센 화면에는 없다. */
  assert.doesNotMatch(mine, /data-fc-lessons/);
  assert.doesNotMatch(board, /data-fc-board="u1"/);
  const fcMine = markupOf("FC 복지 수업 · 강사");
  const fcBoard = markupOf("FC 복지 수업 · FC");
  assert.match(fcMine, /data-fc-lessons/);
  /* 2026-11-21 대표: FC 는 모두 앱에 있지 않다 -- 지점마다 강사 한 명, 횟수만 */
  assert.match(fcMine, /진행 3회 · 캔슬 1회 · 90,000원/);
  assert.match(fcMine, /남은 4회/);
  assert.match(fcMine, /data-fc-stepper="진행"/);
  assert.doesNotMatch(fcMine, /수업을 받은 FC/, "누구에게 했는지는 받지 않는다");
  assert.match(board, /data-sales-section="group"/);
  assert.match(fcBoard, /data-fc-board="u1"/);
  /* 2026-11-21 대표: 제출 뒤에도 고치고, 무엇을 제출했는지 보인다 */
  /* 2026-11-21 대표: 개인 · 그룹 반반 두 칸, OT 10% 받는지 안 받는지 줄마다 글로 */
  assert.match(mine, /data-sales-columns/);
  assert.match(mine, /OT 10% 안 받음/);
  assert.match(mine, /\+ 그룹 회원 매출 추가/);
  assert.doesNotMatch(mine, /OT 인센 \(\+10%\)/, "체크 하나로는 애매하다 -- 두 버튼으로");
  assert.match(mine, /data-sales-submitted="changed"/);
  assert.match(mine, /제출한 내용 · 11월 10일 09:30/);
  assert.match(mine, /제출 뒤 고침/);
  assert.match(mine, /고친 줄 1개/);
  assert.match(board, /data-sales-board-submitted="changed"/);
  assert.match(board, /강사 제출 11월 10일 09:30/);
  assert.match(fcBoard, /FC 수업료 확정 · 90,000원/);
  assert.doesNotMatch(fcBoard, /data-fc-designation/, "지정 강사 편집은 대표 · 총괄만 -- 이 견본은 FC");
});

test("the member tab separates ongoing from expired, and says why it ended", async (t) => {
  /* 만료 회원은 사라지지 않는다 -- 담당 강사에게 계속 보이고 재등록 상담의
     대상이다. 다만 같은 목록에 섞이면 "오늘 수업할 사람" 을 찾는 데 매번
     지나쳐야 한다.

     "소진" 과 "기간 만료" 를 가르는 것은 상담에서 할 말이 다르기 때문이다 --
     "다 쓰셨어요" 와 "기간이 지났어요" 는 같은 만료가 아니다. */
  const markupOf = await issueScreens(t);
  const list = markupOf("회원 목록 · 대표");
  assert.match(list, /운영중/);
  assert.match(list, /만료/);
  /* 기본은 운영중이다. 전체를 먼저 보여 주면 목록이 길고, 그 길이의 대부분이
     지금 할 일이 아니다. */
  assert.doesNotMatch(list, /최다 쓴/, "만료 회원은 기본 화면에 없다");

  const expired = markupOf("회원 목록 · 만료");
  assert.match(expired, /최다 쓴/);
  assert.match(expired, /소진/, "왜 끝났는지 말한다");
  assert.doesNotMatch(expired, /김하나/, "운영중 회원은 만료 칩에 없다");
});

test("the owner is the only one told a member is missing from the centre", async (t) => {
  /* 강사 쪽 문구는 unlinkedNotice 의 단위 테스트가 고정한다 (화면 픽스처의
     강사 목록에는 못 맞춘 줄이 없다). 여기서는 대표 화면이 그 문장을 계속
     쓰는지만 본다 -- 대표에게는 전체가 내려오므로 그때는 참이다. */
  const markupOf = await issueScreens(t);
  const owner = markupOf("회원 목록 · 대표");
  assert.match(owner, /센터에 등록되지 않은 회원/);
  assert.doesNotMatch(owner, /내 담당 명부에 없는 회원/);
});

test("the instructor-scope screen separates three states that all end in one button", async (t) => {
  /* 정상 · 빠진 회원 있음 · 아직 안 돌았음. 셋 다 "재계산" 으로 끝나지만
     대표가 읽는 뜻이 다르다. 한 문구로 뭉개면 처음 켠 날과 트리거가 실패한
     날을 구별할 수 없다. */
  const markupOf = await issueScreens(t);

  const ok = markupOf("담당 강사");
  assert.match(ok, /모든 운영중 회원에게 담당 강사가 있습니다/);
  assert.match(ok, /강사별 담당 회원/);

  const missing = markupOf("담당 강사 · 빠진 회원");
  /* 강사 앱 버전. 낡은 앱 한 명이라도 있으면 "켜도 된다" 고 말하지 않는다 --
     그 사람의 회원 목록이 잠금 아래서 통째로 멈춘다. */
  assert.match(missing, /강사 앱 버전/);
  assert.match(missing, /낡은 앱 1명/);
  assert.doesNotMatch(missing, /규칙을 켜도 됩니다/);
  assert.match(missing, /앱을 연 적 없음/, "안 연 사람도 줄이 서야 한다");
  assert.match(missing, /운영중인 회원 2명에게 담당 강사가 없습니다/);
  /* 숫자만으로는 누가 빠졌는지 알 수 없다. 이름이 함께 서야 대표가 "이 사람은
     회원권을 내줘야 한다" 를 판단할 수 있다. */
  assert.match(missing, /담당 없는 운영중 회원/);
  assert.match(missing, /가회원/);
  assert.match(missing, /나회원/);
  assert.match(missing, /강사 화면에 보이지 않습니다/);
  // 미리보기가 떠 있으면 실행 버튼이 함께 있어야 한다. 세어만 보고 끝나면 안 된다.
  assert.match(missing, /106명 중 2명의 담당 강사가 바뀝니다/);
  assert.match(missing, /실행/);

  const notFilled = markupOf("담당 강사 · 아직 안 돌았음");
  assert.match(notFilled, /아직 한 번도 계산되지 않았습니다/);
  assert.doesNotMatch(notFilled, /모든 운영중 회원에게/);

  const failed = markupOf("담당 강사 · 조회 실패");
  assert.match(failed, /점검하지 못했습니다/);
  assert.match(failed, /코드 permission-denied/);
  assert.doesNotMatch(failed, /모든 운영중 회원에게/, "못 읽은 것을 정상으로 보이면 안 된다");
});
/* ── 심사용 회원 ─────────────────────────────────────────────────────────

   스토어 심사관이 로그인해서 볼 가짜 회원이다. 한 군데라도 새면 가짜가 진짜
   숫자에 섞이고, 그 숫자로 강사 급여가 나간다. */

test("the review demo member shows only to the owner, with a badge", async (t) => {
  /* 대표는 그 회원이 거기 있다는 것을 알아야 한다. 안 보이면 왜 숫자가
     안 맞는지 물을 곳이 없다. */
  const markupOf = await issueScreens(t);
  const owner = markupOf("회원 관리 · 심사용 · 대표");
  assert.match(owner, /심사용 회원/);
  assert.match(owner, />심사용</, "배지가 없다");
});

test("nobody else sees the review demo member at all", async (t) => {
  const markupOf = await issueScreens(t);
  const manager = markupOf("회원 관리 · 심사용 · FC매니저");
  assert.doesNotMatch(manager, /심사용 회원/);
  // 실제 회원은 그대로 보인다 -- 목록이 통째로 사라진 것이 아니다.
  assert.match(manager, /김하나/);
});

test("the location chip does not count the review demo member", async (t) => {
  /* 보이는 문제가 아니라 세는 문제다. 대표에게도 뺀다. */
  const markupOf = await issueScreens(t);
  const owner = markupOf("회원 관리 · 심사용 · 대표");
  const manager = markupOf("회원 관리 · 심사용 · FC매니저");
  const counts = (markup) => (markup.match(/반송점[^<]*<\/span><span[^>]*>(\d+)/) || [])[1];
  assert.equal(counts(owner), counts(manager), "대표 화면의 인원수가 다르다");
});

test("이관 초기화는 지울 숫자와 남길 회원을 먼저 보여준다", async () => {
  const markupOf = await screenMarkup();

  const preview = markupOf("이관 초기화 · 미리보기");
  /* 숫자를 보고 누른다. 되돌릴 수 없으므로 "몇 건" 이 버튼에 적혀 있어야 한다. */
  assert.match(preview, /212건/);
  assert.match(preview, /1843건/);
  assert.match(preview, /되돌릴 수 없습니다/);
  assert.match(preview, /확인했습니다 · 212건 초기화/);
  /* 앱에서 발급한 회원권이 몇 장 남는지 함께 말한다 -- 0 이면 "전부 지워진다"
     를 알고 누른다. */
  assert.match(preview, /남는 회원권/);

  /* 지우지 않는 회원과 그 이유. 접두만 보고 지우면 그 사람의 신원은 사라지고
     수업 기록은 남는다. */
  assert.match(preview, /지우지 않는 회원 2명/);
  assert.match(preview, /김하나/);
  assert.match(preview, /회원 앱 연결됨/);
  assert.match(preview, /앱에서 발급한 회원권 있음/);
  assert.match(preview, /앱에서 번호 변경됨/);

  const done = markupOf("이관 초기화 · 끝");
  assert.match(done, /회원권 212건 · 원장 1843건/);
  assert.match(done, /migration-reset/, "사본 경로를 보여준다");
  /* 강사 안내 문구. 기기 화면은 저절로 비지 않는다. */
  assert.match(done, /강사에게 보낼 안내/);
  assert.match(done, /앱을 완전히 닫고 다시 열어 주세요/);
});

test("센터 소속이면 기기 이용권 수정 버튼을 내지 않는다", async () => {
  /* 이 카드의 잔여·만료일은 센터 회원권에서 온다. 여기서 고치면 기기에만
     쓰이고 다음 로스터 계산이 센터 값으로 덮는다 -- "저장했습니다" 를 보고
     화면은 그대로인, 아무 일도 일어나지 않는 버튼이다. */
  const markupOf = await screenMarkup();

  for (const name of ["회원 상세 · 소속", "회원 상세 · 강사", "회원 상세 · 대표"]) {
    const markup = markupOf(name);
    assert.doesNotMatch(markup, />이용권 수정</, name);
    assert.match(markup, /잔여와 만료일은 센터 회원권에서 옵니다/, name);
  }

  /* 개인 모드는 그대로다. 센터가 없으면 이 카드가 유일한 자리다. */
  const personal = markupOf("회원 상세");
  assert.match(personal, />이용권 수정</);
});

test("잔여 점검은 안 맞는 것만 보여주고, 많으면 우리를 먼저 의심하게 한다", async () => {
  const markupOf = await screenMarkup();

  const off = markupOf("잔여 점검 · 안 맞음");
  assert.match(off, /잔여 점검/);
  /* 안 맞는 것과 확인 불가를 갈라 센다 -- 못 읽은 것을 "안 맞는다" 로
     보고하면 있지도 않은 장부 오류를 찾아 나선다. */
  assert.match(off, /안 맞음 1건/);
  assert.match(off, /확인 불가 1건/);
  assert.match(off, /김하나/);
  assert.match(off, /원장 없음/);
  /* 자동으로 고치지 않는다는 것을 말한다. */
  assert.match(off, /자동으로 고치지 않습니다/);
  // 맞는 회원권은 목록에 없다.
  assert.doesNotMatch(off, /p3/);

  const clean = markupOf("잔여 점검 · 전부 맞음");
  assert.match(clean, /모두 원장과 맞습니다/);
  assert.doesNotMatch(clean, /자동으로 고치지 않습니다/);
});

/* ── 회원권 수정 ─────────────────────────────────────────────────────── */

test("회원권 수정 화면은 바뀔 값을 미리 보여주고 강사에게는 없다", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));

  /* 되돌릴 수 없는 버튼 앞에서 결과를 숨기지 않는다. */
  const adjust = markupOf("센터 회원 상세 · 잔여 조정");
  assert.match(adjust, /잔여 회차 조정/);
  assert.match(adjust, /지금 \d+회/);
  /* 수업이 아니라는 것을 말한다 -- 급여에 잡히는 줄 알면 대표가 안 누른다. */
  assert.match(adjust, /급여에 잡히지 않고/);
  assert.match(adjust, /사유/);

  const expiry = markupOf("센터 회원 상세 · 만료일 변경");
  assert.match(expiry, /만료일 변경/);
  assert.match(expiry, /홀딩/);
  assert.match(expiry, /잔여 횟수와 남은 기간이 그대로 보관됩니다/);
  assert.match(expiry, /연장이 아닙니다/, "홀딩은 멈춤이다 (2026-11-24 대표)");
  /* 회원 앱에 반영된다는 사실을 말한다. 모르면 따로 연락해야 하는 줄 안다. */
  assert.match(expiry, /회원 앱에도 반영됩니다/);

  /* 강사 화면에는 버튼이 아예 없다. 규칙도 막지만, 눌러도 거부되는 버튼을
     두지 않는다. */
  const instructorView = markupOf("센터 회원 상세");
  assert.doesNotMatch(instructorView, /잔여 조정/);
});

test("이관 서비스 보정은 바뀔 값을 전후로 보여준다", async () => {
  /* 숫자만 바뀌는 일이라 "무엇이 바뀌었더라" 를 나중에 물을 수 없다. */
  const markupOf = await screenMarkup();
  const preview = markupOf("이관 서비스 보정 · 미리보기");

  assert.match(preview, /대상 1건/);
  // 서버는 id 만 보낸다 (§7). 이름은 화면이 명부에서 붙인다.
  assert.match(preview, /김하나/);
  assert.equal(preview.includes("csv_01011112222"), false, "회원 id 가 화면에 샜다");
  // 전 -> 후가 한 줄에 선다.
  assert.match(preview, /43/);
  assert.match(preview, /40/);
  assert.match(preview, /남은횟수는 바꾸지 않습니다/);
  // 10/1 이후 서비스로 확정된 수업은 보고만 한다.
  assert.match(preview, /서비스로 확정된 수업 1건/);
  assert.match(preview, /되돌리지 않습니다/);
  assert.match(preview, /확인했습니다 · 1건 보정/);

  const clean = markupOf("이관 서비스 보정 · 보정할 것 없음");
  assert.match(clean, /보정할 것 없음/);
  assert.equal(clean.includes("확인했습니다"), false, "고칠 것이 없으면 확정 버튼을 내지 않는다");
});

test("grant warning: configured base count, three reasons, before/after preview, instructor cap of one", async () => {
  const markup = await screenMarkup();
  const owner = markup("취소 횟수 추가 · 경고 · 대표");
  assert.match(owner, /data-member-cancel-grant-dialog/);
  assert.match(owner, /취소 횟수를 추가하시겠습니까\?/);
  assert.match(owner, /기본 제공 횟수는 월 3회이며, 추가 부여는 예외적인 상황에서만 허용됩니다\./);
  for (const label of ["건강 및 부상 등 불가피한 사유", "센터 또는 강사 일정 변경", "기타 특별 사유"]) assert.ok(owner.includes(label), label);
  assert.match(owner, /data-member-cancel-grant-preview/);
  assert.match(owner, /남은 취소 <b[^>]*>0<!-- -->회 → <!-- -->1<!-- -->회<\/b>|남은 취소 <b[^>]*>0회 → 1회<\/b>/);
  assert.match(owner, /1<!-- -->회 부여|1회 부여/);
  assert.match(owner, /<select/, "대표는 횟수를 고른다");
  assert.doesNotMatch(owner, /사유 복사/, "복사 버튼은 없다");
  assert.doesNotMatch(owner, /대표님 권한/, "대표에게는 재량 안내가 없다");

  const teacher = markup("취소 횟수 추가 · 경고 · 담당 강사");
  assert.match(teacher, /추가 1회까지만 줄 수 있고, 그 이상은 대표님 권한이에요 — 대표님에게 직접 요청해 주세요/);
  assert.doesNotMatch(teacher, /<select/, "강사는 1회 고정");

  const capped = markup("취소 횟수 추가 · 강사 재량 다 씀");
  assert.match(capped, /data-member-cancel-grant-capped/);
  assert.match(capped, /대표님에게 직접 요청해 주세요/);
  assert.doesNotMatch(capped, />취소 횟수 추가</, "버튼 대신 안내");
});

test("member-cancelled lesson stays on the schedule: banner, confirm button, '회원 취소' badge, freed slot", async () => {
  const markup = await screenMarkup();
  const solo = markup("수업 관리 · 회원 취소 (개인)");
  assert.match(solo, /data-member-cancel-banner/);
  assert.match(solo, /회원이 앱에서 직접 취소했어요/);
  assert.match(solo, /이 시간은 비어 있어요\. 다른 회원 수업을 넣을 수 있어요/);
  assert.match(solo, /data-member-cancel-ack/);
  assert.match(solo, /data-member-cancel-badge/);
  assert.match(solo, />회원 취소</);

  const duet = markup("수업 관리 · 회원 취소 (듀엣 한 명)");
  assert.match(duet, /회원 1명이 앱에서 직접 취소했어요 · 수업은 남은 회원과 그대로 진행돼요/);
  assert.doesNotMatch(duet, /이 시간은 비어 있어요/, "듀엣은 수업이 그대로라 빈 시간이 아니다");

  const acked = markup("수업 관리 · 회원 취소 확인함");
  assert.match(acked, />확인함</);
  assert.doesNotMatch(acked, /data-member-cancel-ack/, "확인한 뒤에는 버튼이 없다");
  assert.match(acked, /data-member-cancel-banner/, "확인해도 일정 · 표시는 남는다");
});

test("daily sentence: one line under the week, tap to see today's small step, close for today", async () => {
  const markup = await screenMarkup();
  const folded = markup("오늘의 한 문장 · 접힘");
  assert.match(folded, /data-daily-sentence="pride"/, "월요일은 자부심");
  /* 2026-11-08 대표: "오늘의 한 문장" 이라는 말은 뺀다. 문장 하나만, 나타날 때 움직인다. */
  assert.doesNotMatch(folded, /오늘의 한 문장/);
  assert.doesNotMatch(folded, /강사의 자부심/, "종류 라벨도 없다 -- 칸을 줄인다");
  assert.match(folded, /pt-sentence-in/, "글자가 올라오며 나타난다");
  assert.match(folded, /pt-sentence-glow/);
  assert.match(folded, /aria-expanded="false"/);
  assert.doesNotMatch(folded, /오늘의 작은 실천/, "접혀 있을 때는 한 줄뿐");
  const opened = markup("오늘의 한 문장 · 펼침");
  assert.match(opened, /오늘의 작은 실천/);
  assert.match(opened, /data-daily-sentence-hide/);
  assert.match(opened, /오늘은 닫기/);
  assert.match(markup("일정 탭"), /data-daily-sentence=/, "일정 탭에 들어 있다");
});

test("member card shows only the pass in use: 'N회 중 M회 사용', one bar, 15px text", async () => {
  const markup = await screenMarkup();
  const cards = markup("회원 목록 · 지금 회원권");
  assert.match(cards, /이번 회원권 · 5<!-- -->번째 등록|이번 회원권 · 5번째 등록/);
  assert.match(cards, /20회 중 12회 사용/);
  /* 미리 끊은 다음 회원권은 합치지 않고 따로 (2026-11-08). */
  assert.ok(cards.includes("다음 회원권 · 20회 대기"), "다음 회원권 대기");
  assert.equal((cards.match(/data-pass-waiting/g) || []).length, 1);
  assert.ok(!cards.includes("40회 중"), "지금 것과 대기를 합치지 않는다");
  assert.match(cards, /1:1 20회 · 2:1 8회/);
  assert.ok(!cards.includes("누적 "), "카드에 누적 여정 문구는 없다");
  assert.doesNotMatch(cards, /진행중/);
  assert.doesNotMatch(cards, /가장 빠른 만료/);
  assert.equal((cards.match(/data-pass-usage/g) || []).length, 2, "다 쓴 회원(진행 중 회원권 없음)은 줄이 없다");
});

test("instructor inbox: unread strip on the schedule tab, rows with a read dot, the failure code", async () => {
  const markup = await screenMarkup();
  const strip = markup("일정 탭 · 강사 알림함 띠");
  assert.match(strip, /data-inbox-strip/);
  assert.match(strip, /새 알림 1건/);
  /* 2026-12-05 대표 "맨 위에 스크롤처럼, 실시간 알람 느낌": 띠는 시간표 위, 알림 한 줄이 돌아간다. */
  assert.match(strip, /data-inbox-ticker-line[^>]*>\[회원 수업 취소\] · 11\/8/);
  const at = strip.indexOf("data-inbox-strip");
  assert.ok(strip.indexOf("일정 표시 설정") < at, "띠는 머리줄 아래");
  assert.ok(at < strip.indexOf("일정 색상"), "띠는 시간표 · 일정 색상 줄보다 위");
  assert.doesNotMatch(markup("일정 탭"), /data-inbox-strip/, "알림함이 없는 강사에게는 띠가 없다");

  const sheet = markup("강사 알림함 시트");
  assert.match(sheet, /data-inbox-item="rec-1"/);
  assert.match(sheet, /data-inbox-item="rec-2"/);
  assert.ok(sheet.includes("11/8(일) 10:00 수업이 회원 요청으로 취소되었어요"));
  assert.match(sheet, /일정 보기/);

  const failed = markup("강사 알림함 시트 · 열지 못함");
  assert.match(failed, /data-inbox-error/);
  assert.match(failed, /코드 permission-denied/);
  assert.doesNotMatch(failed, /새 알림이 없어요/, "열지 못한 것을 '없음' 으로 말하지 않는다");
});

test("member app cancellation: the count on the first screen, the grant button, the owner's switch", async () => {
  const markup = await screenMarkup();
  const schedule = markup("일정 탭 · 회원 취소 N건");
  assert.match(schedule, /data-member-cancel-count/);
  assert.match(schedule, /회원 취소 \d+건/);
  assert.doesNotMatch(markup("일정 탭"), /data-member-cancel-count/, "기능이 꺼진 강사에게는 없다");

  const detail = markup("센터 회원 상세 · 앱 취소 횟수");
  assert.match(detail, /data-member-cancel-grant/);
  assert.match(detail, /취소 횟수 추가/, "대표에게는 버튼이 보인다");
  /* 설정이 없으면 버튼 대신 대표에게만 어디서 켜는지 한 줄 (2026-11-07). */
  const off = markup("센터 회원 상세 · 대표");
  assert.doesNotMatch(off, /취소 횟수 추가/, "설정이 없으면 버튼이 없다");
  assert.match(off, /data-member-cancel-grant-off/);
  assert.match(off, /대표 설정 → 앱 업데이트 · 운영 스위치 → &quot;회원 앱 수업 취소&quot;/);

  const admin = markup("운영 설정 · 회원 앱 수업 취소");
  assert.match(admin, /data-member-cancel-admin/);
  assert.match(admin, /강사별 취소 횟수 추가 부여/);
});

test("lesson ratings: the owner sees per-instructor counts and averages only, failures carry a code", async () => {
  const markup = await screenMarkup();
  const stats = markup("운영 설정 · 수업 후 별점 집계");
  assert.match(stats, /data-lesson-rating-stats/);
  assert.match(stats, /담당 강사 본인에게는 공개되지 않고/);
  assert.match(stats, /지금까지 누적/);
  assert.match(stats, /정예진/);
  assert.match(stats, /누적 12건/);
  assert.match(stats, /★ 4\.6/);
  assert.match(stats, /이름 모름/, "이름을 모르는 강사");
  assert.match(stats, /—/, "응답 없는 항목은 평균 대신 줄표");
  /* 지점별 (2026-11-24): 지점 칩 → 고른 지점 강사만, 카드는 하나만 펼친다. 접힌 카드에도 대표 별점 한 줄. */
  const byBranch = markup("운영 설정 · 수업 후 별점 집계 · 지점별");
  assert.match(byBranch, /data-branch-tabs/);
  assert.match(byBranch, /가지점/);
  assert.match(byBranch, /나지점/);
  assert.doesNotMatch(byBranch, /가강사/, "다른 지점 강사는 칩을 바꿔야 보인다");
  assert.match(byBranch, /나강사/);
  assert.match(byBranch, /다강사/);
  assert.match(byBranch, /★ 4.9/, "몸 컨디션은 대표 별점에서 뺀다");
  assert.match(byBranch, /★ 4.0/);
  assert.equal((byBranch.match(/data-rating-open="true"/g) || []).length, 1, "펼친 카드는 하나");
  assert.match(byBranch, /몸 컨디션 · 참고 지표/, "펼친 카드에는 항목별");
  /* 플로우 PT 발급 대기 (2026-11-24 대표): 지점 칩 → 고른 지점의 대기, FC 가 플로우 원문을 확인하고 처리 표시. 앱은 발급하지 않는다. */
  const flow = markup("플로우 PT 발급 대기");
  assert.match(flow, /data-flow-pt-queue/);
  assert.match(flow, /data-branch-tabs/);
  assert.doesNotMatch(flow, /가회원 잔금/, "다른 지점은 칩을 바꿔야 보인다");
  assert.match(flow, /나회원 신규/);
  /* 쉬운 말 · 크게 (2026-11-24 대표): 발급하러 가기 · 이미 발급 완료 · 날짜와 등록 시간 · 횟수와 금액 */
  assert.match(flow, /발급하러 가기/);
  assert.match(flow, /이미 발급 완료/);
  assert.match(flow, /해당 없음/);
  assert.match(flow, /플로우에서 보기/);
  assert.match(flow, /data-flow-pt-when[^>]*>11\/24 \(화\) 13:05</, "날짜 · 요일 · 시각 크게");
  assert.match(flow, /data-flow-pt-big[^>]*>40회 · 30\.25만원</, "횟수 · 금액 크게");
  /* 잔금 분납은 따로 묶는다 -- 새로 발급할 일이 아니라 확인만 */
  assert.match(flow, /data-flow-pt-balances/);
  assert.match(flow, /잔금 결제 1건/);
  assert.match(flow, /첫 결제\(계약금\) 때 회원권을 전체 횟수 · 전체 금액으로 한 번 발급/);
  assert.match(flow, /data-flow-pt-refund/, "환불이라는 말이 있으면 경고");
  assert.match(flow, /data-flow-pt-balance/, "잔금 글 표시");
  assert.match(flow, /data-flow-pt-trial/, "PT 체험 표시");
  /* 2026-11-28 대표: "계약금 받고 성공 → 발급, 실패는 상담 실패 -- 다시 성공으로 바꿀 수 있음". 잔금 글 · 실패로 바뀐 글은
     발급으로 잇지 못한다 (규칙 flowPtPostOpen 과 같은 선) -- 발급 버튼은 대기 중인 보통 글(라회원 · 바회원)에만. */
  assert.equal((flow.match(/data-flow-pt-issue/g) || []).length, 2, "발급하러 가기는 잔금 · 실패 글에 없다");
  assert.match(flow, /잔금 확인함/, "잔금 글은 확인만");
  assert.match(flow, /data-flow-pt-left-list/);
  assert.match(flow, /플로우에서 실패로 바뀐 것 1건/);
  assert.match(flow, /data-flow-pt-left="true"/, "실패 표시");
  assert.match(flow, /data-flow-pt-resucceeded/, "다시 성공 표시");
  assert.match(flow, /data-branch-tab="loc-b"[^>]*>[\s\S]*?2건/, "지점 칩 숫자는 발급할 수 있는 대기만");
  /* 3단계 (2026-11-28): 발급 뒤 플로우 내용이 바뀐 것 · 잔금 받음 (회원권 잔금 칸 줄이기). */
  assert.match(flow, /data-flow-pt-changed/);
  assert.match(flow, /발급 뒤 플로우 내용이 바뀐 것 1건/);
  assert.match(flow, /다회원 재등록 · 횟수 · 금액 바뀜/);
  assert.match(flow, /잔금 받음 처리/);
  assert.match(flow, /회원권 없이 확인함/);
  assert.match(flow, /data-flow-pt-balance-panel/);
  assert.match(flow, /data-flow-pt-balance-pass="bp1"/, "글 이름(나회원)이 들어간 회원권이 먼저 뜬다");
  assert.doesNotMatch(flow, /data-flow-pt-balance-pass="bp2"/, "이름이 안 맞는 회원권은 찾기 전에는 안 뜬다");
  assert.match(flow, /잔금 500,000원/);
  assert.match(flow, /잔금 줄이기/);
  assert.match(flow, /처리한 것 1건/);
  assert.match(flow, /되돌리기/);
  /* [새로고침] = 지금 가져오기 (2026-11-24): 몇 건 읽었는지 · 보드마다 실패 이유와 원본 코드. */
  assert.match(flow, /방금 플로우에서 읽었어요 · 보드 8곳 · 성공 업무 120건 · PT 3건 \(새로 2건\)/);
  assert.match(flow, /플로우가 API 키를 거절했어요[^<]*\(코드 UNAUTHORIZED_ERROR\)/);
  const failed = markup("운영 설정 · 수업 후 별점 집계 · 읽지 못함");
  assert.match(failed, /평가 집계를 읽지 못했어요 \(코드 not_owner\)/);
});

/* 2026-11-16 대표: "별점 항목을 따로 빼고, 점장이 자기 지점 강사들 몇 점 받는지 · 한 달 단위로". */
test("lesson ratings: its own menu, monthly, and the branch manager sees only the branch, never self", async () => {
  const markup = await screenMarkup();
  const manager = markup("수업 별점 · 점장 · 이 달");
  assert.match(manager, /우리 지점 강사 별점/);
  assert.match(manager, /2026년 11월/);
  assert.match(manager, /aria-label="이전 달"/);
  assert.match(manager, /이 달 4건/);
  assert.match(manager, /본인 점수는 보이지 않습니다/);
  assert.match(markup("더보기 탭"), /수업 별점/, "대표 더보기에 따로 선다");
  assert.match(markup("더보기 탭 · 점장"), /수업 별점/, "점장 더보기에도");
  assert.match(markup("더보기 탭 · 점장"), /우리 지점 별점/);
  assert.doesNotMatch(markup("더보기 탭 · 강사"), /수업 별점/, "일반 강사에게는 없다");
});

test("owner message: one line at the top of the schedule tab, the owner writes it in owner settings", async () => {
  const markup = await screenMarkup();
  const tab = markup("일정 탭 · 이사님 전달사항");
  assert.match(tab, /data-owner-message/);
  assert.match(tab, /이사님 전달사항/);
  assert.match(tab, /이번 주 금요일 저녁 7시 전체 회의 있어요/);
  assert.ok(tab.indexOf("data-owner-message") < tab.indexOf("data-daily-sentence="), "한 문장보다 위");
  assert.ok(tab.indexOf("data-pay-card") < tab.indexOf("data-owner-message"), "급여 한 줄이 맨 위");
  assert.doesNotMatch(tab, /확정 대기/, "확정 대기는 일정 탭 첫 화면에 없다");
  assert.doesNotMatch(markup("일정 탭"), /data-owner-message/, "비어 있으면 아무것도 안 보인다");

  const admin = markup("이사님 전달사항 · 대표 설정");
  assert.match(admin, /data-owner-message-input/);
  assert.match(admin, /강사 화면 미리보기/);
  assert.match(admin, /data-owner-message-delete/);
  assert.match(admin, /이사님\(대표 계정\)만 바꿀 수 있습니다/);
  const empty = markup("이사님 전달사항 · 비어 있음");
  assert.doesNotMatch(empty, /data-owner-message-delete/, "지울 것이 없으면 지우기 버튼도 없다");
  const failed = markup("이사님 전달사항 · 저장 실패");
  assert.match(failed, /data-owner-message-error/);
  assert.match(failed, /코드 notice_owner_message_owner_only/, "실패는 원본 코드와 함께");
});

test("branch overview hides stale balances on query failure and refuses a manager without a branch", async () => {
  const markup = await screenMarkup();
  assert.match(markup("지점 회원 현황 · FC매니저"), /강사별 회원 한눈에/);
  const failed = markup("지점 회원 현황 · 조회 실패");
  assert.match(failed, /permission-denied/);
  assert.doesNotMatch(failed, /class="bo-row"/);
  const missing = markup("지점 회원 현황 · 관리 지점 없음");
  assert.match(missing, /관리 지점이 지정되지 않았습니다/);
  assert.doesNotMatch(missing, /class="bo-row"/);
});


test("schedule colors are reachable directly from the instructor schedule tab", async (t) => {
  const markupOf = await issueScreens(t);
  assert.equal((markupOf("일정 탭 · 이사님 전달사항").match(/일정 색상/g)||[]).length, 1, "병합 후에도 일정 색상 버튼은 하나만 표시한다");
});

/* 2026-11-21 대표: "급여 집계에 잘 포함돼서 나오는지, 강사가 이해하기 쉬워야 하고 한눈에 잘 보여야 함" */
test("수업료 외: 확정된 매출 인센 · FC 수업료가 강사 급여와 대표 집계에 같은 숫자로 · 확정 전은 금액 없이", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));
  assert.match(markupOf("예상 급여 카드 · 인센"), /\+ 인센 ₩400,000/);
  assert.doesNotMatch(markupOf("예상 급여 카드"), /\+ 인센/, "인센이 없으면 카드는 그대로");
  const mine = markupOf("이달 예상 급여 · 수업료 외");
  assert.match(mine, /data-pay-extras-section/);
  assert.match(mine, /개인 매출 인센/);
  assert.match(mine, /매출 5,000,000원 · 구간 250,000원 · OT 10% 50,000원/);
  assert.match(mine, /₩300,000/);
  assert.match(mine, /그룹 인센/);
  assert.match(mine, /FC 복지 수업료/);
  assert.match(mine, /확정 전/);
  assert.match(mine, /이번 달 받을 돈 · 확정된 것만/);
  assert.match(mine, /확정 수업료 ₩[\d,]+ \+ 수업료 외 ₩400,000 · 확정 전 1건은 확정되면 더해져요/);
  assert.ok(mine.indexOf("data-pay-summary") < mine.indexOf("data-pay-extras-section"), "수업료 요약 바로 아래");
  assert.doesNotMatch(markupOf("이달 예상 급여"), /data-pay-extras-section/, "없으면 칸도 없다");

  const pc = markupOf("급여 집계 · 수업료 외 · PC");
  /* 전 지점 합계 칸 · 합계 줄은 뺐다 (2026-12-09 대표: "토탈은 중요하지 않음"). */
  assert.doesNotMatch(pc, /data-summary-tile="payroll_gross"|data-summary-tile="payroll_net"/);
  assert.doesNotMatch(pc, /세전 ₩[\d,]+ · 세금 ₩[\d,]+ · 실수령 ₩/);
  assert.match(pc, /data-pay-close/);
  assert.match(pc, /확정 전 1/);
  assert.match(pc, /data-table-row="smoke-u9"/, "수업 없이 인센만 있어도 줄이 선다");
  assert.match(pc, /data-payroll-detail="u1"[\s\S]*data-pay-extras-section/);
  const phone = markupOf("급여 집계 · 수업료 외");
  /* 목록 줄은 실수령 (2026-12-14 대표: "최종 지급해야 하는 금액으로") -- 인센은 줄에 따로 붙이지 않고 실수령에 들어 있다. */
  assert.match(phone, /data-payroll-row-net/);
  assert.doesNotMatch(phone, /data-payroll-row-extras/);
  /* 폰 합계(세전 · 세금 · 실수령 합계)는 뺐다 (2026-12-09 대표: "토탈은 중요하지 않음"). */
  assert.doesNotMatch(phone, /data-payroll-payout/);
  assert.doesNotMatch(markupOf("급여 집계"), /실수령 합계/);
});

/* 2026-11-21 대표: "대표급만 급여 집계 최종에 추가 · 빼기", "급여는 15일에 나감, 세전 세후 금액 나눠서 강사가 한 번에" */
test("급여 명세: 조정 · 세전 → 세금 → 실수령 · 다음 달 15일 · 급여 확정 잠금", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));
  const card = markupOf("예상 급여 카드 · 인센");
  assert.match(card, /data-pay-net/);
  assert.match(card, /11월분 · 12월 15일 지급 · 실수령 ₩483,500 \(세전 ₩500,000\)/);
  assert.equal((card.match(/<button/g) || []).length, 1, "카드는 여전히 버튼 하나");
  const mine = markupOf("이달 예상 급여 · 명세");
  assert.match(mine, /data-pay-statement="closed"/);
  assert.match(mine, /11월분 · 12월 15일 지급/);
  assert.match(mine, /급여 확정/);
  assert.match(mine, /조정 · 10월 중복 지급/, "강사에게 사유가 보인다");
  assert.match(mine, /세전 합계[\s\S]*₩500,000/);
  assert.match(mine, /3\.3% \(소득세 3% · 지방세 0\.3%\)[\s\S]*−₩16,500/);
  assert.match(mine, /실수령 \(세후\)[\s\S]*₩483,500/);
  assert.doesNotMatch(mine, /data-pay-adjust-editor/, "강사는 조정을 못 넣는다");
  assert.ok(mine.indexOf("data-pay-statement") < mine.indexOf("data-pay-extras-section"), "명세가 먼저, 수업료 외 상세는 그 아래");
  assert.doesNotMatch(mine, /data-pay-grand-total/, "받을 돈 숫자는 명세 하나만");

  const owner = markupOf("급여 집계 · 명세 · PC");
  assert.match(owner, /data-pay-adjust-editor/);
  assert.match(owner, /조정 · 대타 정산 차감/);
  assert.match(owner, /₩807,450/, "u1: 465,000 + 400,000 − 30,000 = 835,000 → 세금 27,550");
  assert.match(owner, /aria-pressed="true"[^>]*>3\.3%/);
  assert.match(owner, /공제 없음/);
  const closed = markupOf("급여 집계 · 확정됨");
  assert.match(closed, /data-pay-close-bar="closed"/);
  assert.match(closed, /확정 되돌리기/);
  assert.match(closed, /₩999,999/, "확정 때 남긴 숫자 그대로");
  assert.doesNotMatch(closed, /data-pay-adjust-editor/, "확정된 달은 조정 칸이 없다");
});

/* 2026-11-22 대표: "그룹 인센은 FC 반반 매출이 없음, 수강권을 횟수로, 금액에 따옴표(쉼표) 표시, 예상 받는 금액을 크게" */
test("매출 인센 입력: 그룹은 반반 없음 · 수강권 횟수 · 금액 쉼표 · 예상 받는 금액 크게", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const html = renderToStaticMarkup(byName.get("매출 인센 · 강사 · 그룹 입력"));
  assert.match(html, /data-sales-editor/);
  assert.match(html, /value="140,000"/, "금액은 쉼표로 끊어 보인다");
  assert.match(html, /수강권 횟수/);
  assert.match(html, /aria-label="수강권 횟수"[^>]*value="10"|value="10"[^>]*aria-label="수강권 횟수"/);
  assert.doesNotMatch(html, /반반 매출/, "그룹에는 FC 반반 매출이 없다");
  assert.match(html, /data-sales-preview-amount="true"[^>]*>\+₩7,000/);
  assert.match(html, /그룹 매출 ₩140,000 × 5%/);
  assert.match(html, /data-sales-section-amount="group"[^>]*>₩45,000/, "그룹 칸 머리에 예상 그룹 인센이 크게 (90만 × 5%)");
  assert.match(html, /data-sales-section-amount="personal"/);
});

/* 2026-11-22 외부 검토 1차: 자료를 못 읽으면 확정 · 실수령을 막는다, 확정된 달은 확정 명세만, 예전 메모 횟수 */
test("급여 무결성: 자료 누락이면 확정 잠금 · 강사 실수령 대신 안내 · 확정된 달은 명세 없는 강사를 지금 숫자로 채우지 않는다", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));
  const blocked = markupOf("급여 집계 · 자료 누락");
  assert.match(blocked, /data-pay-close-blocked/);
  assert.match(blocked, /매출 인센 · FC 수업료를 읽지 못했어요 \(코드 permission-denied\)/);
  assert.match(blocked, /<button[^>]*disabled=""[^>]*data-pay-close/, "확정 버튼이 잠긴다");
  assert.doesNotMatch(blocked, /data-pay-adjust-editor/, "자료가 빠진 채로 조정도 넣지 않는다");
  const card = markupOf("예상 급여 카드 · 자료 누락");
  assert.match(card, /data-pay-net-missing/);
  assert.doesNotMatch(card, /실수령 ₩/);
  const closed = markupOf("급여 집계 · 확정됨");
  assert.match(closed, /명세 없음/, "u2 는 확정 명세가 없다 -- 지금 원장으로 채우지 않는다");
  assert.match(closed, /확정 명세가 없는 강사 1명은 합계에 넣지 않았어요/);
  const legacy = markupOf("매출 인센 · 강사 · 예전 메모 고치기");
  assert.match(legacy, /aria-label="수강권 횟수"[^>]*value="20"|value="20"[^>]*aria-label="수강권 횟수"/);
  assert.match(legacy, /기존 메모: 1:1 20회/);
  assert.doesNotMatch(legacy, /value="1120"/);
});

/* 2026-11-22 외부 검토 2차: 서버 확정 · 회차 이력 · 지급 완료 · 조정 취소 기록 · 명세 CSV · 공제 없음 표시 */
test("급여 2차: 지급 완료 · 확정 이력 · 앞 회차 명세는 쓰지 않음 · 조정 취소 기록 · 공제 없음은 지급액", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));
  const paid = markupOf("급여 집계 · 지급 완료 · 이력");
  assert.match(paid, /data-pay-close-bar="paid"/);
  assert.match(paid, /지급 완료/);
  assert.match(paid, /data-pay-close-runs/);
  assert.match(paid, /확정 이력 2회/);
  assert.match(paid, /앞 회차 되돌린 사유: 조정 추가/);
  assert.match(paid, /₩449,660/);
  assert.match(paid, /명세 없음/, "u2 명세는 1회차 것 -- 2회차 숫자로 쓰지 않는다");
  assert.match(paid, /data-pay-statement-csv/);
  assert.doesNotMatch(paid, /data-pay-mark-paid/, "이미 지급 완료");
  assert.match(markupOf("급여 집계 · 확정됨"), /data-pay-mark-paid/, "확정된 달에는 지급 완료 버튼");
  const owner = markupOf("급여 집계 · 명세 · PC");
  assert.match(owner, /data-pay-line="adjust-canceled"/);
  assert.match(owner, /취소됨 · 중복 입력/);
  assert.match(owner, /₩807,450/, "취소한 조정 −99,999 는 더하지 않는다");
  assert.doesNotMatch(owner, /정말 지우기/, "지우기는 없다 -- 취소 기록만");
  const none = markupOf("예상 급여 카드 · 공제 없음");
  assert.match(none, /11월분 · 12월 15일 지급 · 지급액 ₩500,000 \(공제는 따로\)/);
  assert.doesNotMatch(none, /실수령/);
});

/* 2026-11-22 정산 점검: 점검 시각 · 범위 · 완료 여부, 차단/확인 구분, 확인함 유지, 못 읽으면 점검 미완료, 지점 → 강사 상세 */
test("정산 점검함: 시각 · 범위 먼저, 차단 · 확인 나눔, 확인함은 따로, 동기화 꺼진 강사는 범위에, 미완료는 0건이 아니다", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const markupOf = (name) => renderToStaticMarkup(byName.get(name));
  const card = markupOf("급여 집계 · 정산 점검");
  assert.match(card, /data-pay-check="blocked"/);
  assert.match(card, /10월 정산 점검/);
  assert.match(card, /10월 3일 03:00 밤 점검 · 전 지점 · 수업 120개 · 회원권 40개/);
  assert.match(card, /차단 · 완료했는데 차감 없음 1건/);
  assert.match(card, /차단 · 남은 횟수 불일치 0건 \(확인함 1\)/);
  assert.match(card, /확인 · 지난 수업 미처리 1건/);
  assert.match(card, /이 달 서버 일정이 하나도 없는 강사 1명\(박서연\)/);
  assert.match(card, /data-pay-check-detail/);
  assert.match(card, /반송/, "지점부터");
  assert.match(card, /확인함 · 이관 때 1회 더 넣음/);
  assert.match(card, /남은 횟수 9회 · 원장 계산 8회 \(차이 \+1\)/);
  assert.match(card, /data-pay-check-ack/);
  assert.ok(card.indexOf("data-pay-check=") < card.indexOf("data-pay-close-bar"), "점검함이 급여 확정 줄보다 먼저");
  const broken = markupOf("급여 집계 · 정산 점검 미완료");
  assert.match(broken, /data-pay-check="incomplete"/);
  assert.match(broken, /점검을 다 하지 못했어요/);
  assert.match(broken, /회원권 원장 \(코드 unavailable\)/);
  assert.doesNotMatch(broken, /걸린 것이 없어요/, "못 읽었으면 이상 없음이라고 말하지 않는다");
});

test("an unconfirmed lesson shows next-week and delete without opening a fold", async (t) => {
  /* 2026-11-28 대표: "삭제 버튼이 안 보인다", "다음 주 같은 시간 등록 버튼이 사라졌다".
     11-17 개편으로 둘 다 [수업 후] 탭의 접힌 [추가 관리] 안에 있었다 -- [수업 전] 에는 아예 없었다. */
  const markupOf = await issueScreens(t);
  const markup = markupOf("일정 탭 · 소속 · 확정 전");
  const actions = markup.match(/<section data-lesson-actions[\s\S]*?<\/section>/)?.[0] || "";
  assert.ok(actions, "확정 전 수업에는 접지 않은 자리가 있다");
  assert.match(actions, /다음 주 같은 시간 등록/);
  assert.match(actions, /data-lesson-delete/);
  assert.match(actions, /일정 삭제/);
  const more = markup.match(/<section data-more-section[\s\S]*?<\/section>/)?.[0] || "";
  assert.doesNotMatch(more, /일정 삭제|다음 주 같은 시간/, "접힌 칸에 같은 버튼을 두 번 두지 않는다");
});

test("a confirmed lesson keeps its delete closed to instructors", async (t) => {
  // 확정된 수업은 지금 규칙 그대로 -- 지우는 버튼 없이 되돌리는 사람을 말한다.
  const markupOf = await issueScreens(t);
  const markup = markupOf("일정 탭 · 소속 · 확정됨");
  assert.doesNotMatch(markup, /data-lesson-actions/);
  assert.doesNotMatch(markup, /data-lesson-delete/);
});

test("schedule colours show one dot per type, not a swatch wall", async (t) => {
  /* 2026-11-28 대표: "색 고르는 칸이 눈에 아프고 거슬린다". 유형 7개 x 견본 8개가 한꺼번에
     펼쳐져 있었다. 지금은 유형마다 한 줄, 누르면 그 유형만 색 점이 열린다. */
  const markupOf = await issueScreens(t);
  const markup = markupOf("더보기 탭 · 일정 색상");
  const rows = markup.match(/data-schedule-color-type="/g) || [];
  assert.equal(rows.length, 7, "유형마다 한 줄");
  assert.equal((markup.match(/role="radio"/g) || []).length, 0, "처음에는 색 점이 닫혀 있다");
  assert.equal((markup.match(/aria-expanded="false"/g) || []).length >= 7, true);
  // 약자는 그대로 함께 보인다 -- 색만으로 구분하지 않는다.
  for (const short of ["개", "듀", "그", "상", "휴"]) assert.match(markup, new RegExp(`>${short}<`));
  assert.match(markup, /기본값으로 되돌리기/);
});

test("owner edits the Bonita notice popup: image, title, end date, publish and take down", async (t) => {
  /* 2026-11-28 대표: 보니따 앱에 공지 팝업 -- 이미지 · 일주일 동안 안 보기 · 닫기. 쓰는 자리는 대표 · 총괄 더보기. */
  const markupOf = await issueScreens(t);
  const markup = markupOf("더보기 탭 · 보니따 공지 팝업");
  assert.match(markup, /data-member-notice-admin/);
  assert.match(markup, /src="data:image\/jpeg;base64,AAAA"/);
  assert.match(markup, /이미지 바꾸기/);
  assert.match(markup, /value="12월 휴무 안내"/);
  assert.match(markup, /value="2026-12-31"/);
  assert.match(markup, /고쳐서 다시 띄우기/);
  assert.match(markup, /data-member-notice-off/);
  assert.match(markup, /지금 보니따 앱에 떠 있어요/);
});

test("instructors switch member push alerts on or off in 더보기 -- on by default", async (t) => {
  /* 2026-11-28 대표: "강사가 더보기에서 알림 설정 켜기 끄기, 기본은 켜짐". */
  const markupOf = await issueScreens(t);
  const on = markupOf("더보기 탭 · 알림 설정 · 켜짐");
  assert.match(on, /role="switch"[^>]*aria-checked="true"/);
  assert.match(on, /이 계정의 폰으로 알림이 가요/);
  const off = markupOf("더보기 탭 · 알림 설정 · 꺼짐");
  assert.match(off, /role="switch"[^>]*aria-checked="false"/);
  assert.match(off, /알림함에만 쌓여요/);
  assert.match(markupOf("더보기 탭 · 알림 설정 · 폰 미등록"), /알림을 허용한 뒤 앱을 다시 열어 주세요/);
});

test("급여 집계: 지점 탭에서도 조정 · 강사별 확정 · 보류 (2026-12-02 대표)", async (t) => {
  const markupOf = await issueScreens(t);
  const branch = markupOf("급여 집계 · 두 지점 · 지점 조정 · PC");
  assert.match(branch, /data-branch-tab="centum"/);
  assert.match(branch, /data-pay-adjust-editor/, "지점 탭 상세에 조정 칸");
  assert.match(branch, /data-pay-adjust-location="센텀점"/, "넣는 조정에 그 지점이 붙는다");
  assert.match(branch, /조정 · 센텀점 · 대타 수업/, "지점에서 넣은 조정 줄에 지점 이름");
  assert.match(branch, /data-pay-review="held"/, "보류 표시");
  assert.match(branch, /보류 사유: 대타 시간 확인 중/);
  assert.match(branch, /data-pay-review-confirm/);
  assert.match(branch, /data-pay-review-cell="held"/, "표에 정산 칸");
  assert.match(branch, /data-pay-review-counts/);
  const phone = markupOf("급여 집계 · 두 지점 · 확정 보류");
  assert.match(phone, /data-pay-adjust-location="센텀점"/, "폰의 지점 묶음에서도 조정");
  assert.match(phone, /data-payroll-row-review="held"/, "펼치기 전 줄에도 보류 칩");
});

test("급여 집계: 강사 계좌가 표와 상세에 (2026-12-02 대표)", async (t) => {
  const markupOf = await issueScreens(t);
  const pay = markupOf("급여 집계 · 계좌 · PC");
  assert.match(pay, /국민 123-4567-8901/, "표 · 상세에 계좌");
  /* 2026-12-08 대표 "깔끔하게 -- 이름만 주황, 행 색칠 · 내용 늘어놓기 없음, 내용은 눌렀을 때". u2 는 계좌 없이 특이사항만. */
  assert.match(pay, /data-pay-account-cell="note"/);
  assert.match(pay, /data-pay-name-flagged="true"/, "이름 주황");
  assert.doesNotMatch(pay, /data-row-flagged|data-pay-note-badge|data-pay-note-summary|특이사항 있는 강사/);
  assert.doesNotMatch(pay, /data-table-row="u2"[^]*?현금 지급[^]*?data-table-row/, "표 안에 내용을 늘어놓지 않는다");
  assert.match(pay, /data-pay-account="set"/);
  assert.match(pay, /data-pay-month-period/, "어느 달 급여인지 한 줄 더");
});

test("급여 집계 회원별: 회차 · 말일 잔여 · 총 횟수 한 줄 (2026-12-02 대표 -- 종이 세션 카드와 대조)", async (t) => {
  const markupOf = await issueScreens(t);
  const html = markupOf("급여 집계 · 회원별");
  assert.match(html, /data-pass-progress/);
  assert.match(html, /9월 끝 남은 \d+회 · 총 \d+회/);
});

test("급여 집계 정산 모드: 회원별 줄마다 체크 · 확인 수 (2026-12-02 대표 -- 세션지와 대조)", async (t) => {
  const markupOf = await issueScreens(t);
  const html = markupOf("급여 집계 · 정산 모드 · PC");
  assert.match(html, /data-settle-mode/);
  assert.match(html, /data-settle-check/);
  assert.match(html, /role="checkbox"/);
  assert.match(html, /확인 0 \/ \d+/);
  assert.doesNotMatch(markupOf("급여 집계 · 회원별"), /data-settle-check/, "정산 모드를 켜기 전에는 체크칸이 없다");
});

test("화면 설정에서 글자 크기를 고른다 (보통 · 크게 · 아주 크게, 2026-12-05)", async (t) => {
  const markupOf = await issueScreens(t);
  const theme = markupOf("더보기 탭 · 화면 설정 · 글자 크기");
  assert.match(theme, /data-text-scale="large"/);
  for (const label of [">보통<", ">크게<", ">아주 크게<"]) assert.ok(theme.includes(label), label);
  assert.match(theme, /aria-pressed="true"[^>]*>크게</);
});

test("긴 설명은 [자세히] 안에 접혀 있다 (2026-12-05 대표 \"글자 수 많은 건 아무도 안 읽음\")", async (t) => {
  const markupOf = await issueScreens(t);
  const fcMine = markupOf("FC 복지 수업 · 강사");
  assert.match(fcMine, /이번 달 FC 수업 담당이에요/);
  /* 네이티브 <details> -- 글은 화면에 있지만 open 이 없으면 접혀 보인다. */
  assert.match(fcMine, /<details class="pt-more" data-more-info="true"><summary[^>]*>자세히/);
  assert.doesNotMatch(fcMine, /<details[^>]* open/, "처음엔 접혀 있다");
  assert.match(fcMine, /매출 인센과 따로 정산돼요/);
});

test("급여명세서 보내기는 지점별: 지점 칩 · 고른 지점 강사만 (2026-12-09 대표)", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const html = renderToStaticMarkup(createAppScreenSmokeCases().find((item) => item.name === "급여 집계 · 두 지점 · 명세서 지점별").element);
  assert.match(html, /data-payslip-bulk-branches/);
  assert.equal((html.match(/data-payslip-bulk-branch="/g) || []).length, 2);
  assert.match(html, /급여명세서 보낼 강사 1명/);
  assert.match(html, /1명 한 번에 보내기/);
  assert.doesNotMatch(html, /data-pay-check=/, "차단 없으면 정산 점검 카드는 숨김");
});

/* 2026-12-14 대표: "급여 집계랑 토탈이랑 안 맞음", "세후금액으로 · 최종 지급해야 하는 금액으로 뜨게".
   지점 묶음의 합계 = 그 지점 강사 줄 실수령의 합, 줄마다 "실수령". 수업료만 보이던 때는 열었을 때의 실수령과 달랐다. */
test("급여 집계 · 두 지점: 지점 합계와 강사 줄이 실수령이고 서로 맞는다", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const phone = renderToStaticMarkup(byName.get("급여 집계 · 두 지점"));
  const money = (text) => Number(text.replace(/[₩,]/g, ""));
  const sections = phone.split("<section").filter((part) => /data-payroll-location-net="true"/.test(part));
  assert.ok(sections.length >= 2, "지점 묶음마다 실수령 합계");
  for (const part of sections) {
    const head = money(part.match(/data-payroll-location-net="true">(₩[\d,]+)/)[1]);
    const rows = [...part.matchAll(/(₩[\d,]+)<span class="block"[^>]*data-payroll-row-net="true">실수령/g)].map((item) => money(item[1]));
    assert.ok(rows.length >= 1);
    assert.equal(head, rows.reduce((sum, value) => sum + value, 0), "지점 합계 = 줄 실수령 합");
  }
  const pc = renderToStaticMarkup(byName.get("급여 집계 · 두 지점 · PC"));
  assert.match(pc, /실수령/);
});

/* 2026-12-15 대표: "문구 말고 이 수강권에 실제 차감되는 수업료를 자동으로 적어 놓으면". 회원권 줄에 차감과 같은 판정의 금액. */
test("센터 회원 상세: 회원권마다 다음 수업 수업료(직급 단가 포함), 누적을 모르면 줄이 없다", async () => {
  const { createAppScreenSmokeCases } = await screenModule();
  const byName = new Map(createAppScreenSmokeCases().map((item) => [item.name, item.element]));
  const withTotals = renderToStaticMarkup(byName.get("센터 회원 상세 · 다음 수업 수업료"));
  /* 이 회원권은 서비스 2회가 남아 서비스부터 쓴다 -- 차감과 같은 순서라 다음 수업은 서비스 금액이다. */
  assert.match(withTotals, /data-pass-next-rate="service_first"/);
  assert.match(withTotals, /다음 수업 수업료 <b[^>]*>₩[\d,]+<\/b>/);
  const without = renderToStaticMarkup(byName.get("센터 회원 상세 · 이력 · FC매니저"));
  assert.doesNotMatch(without, /data-pass-next-rate/);
});
