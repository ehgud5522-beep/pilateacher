/**
 * 안드로이드 뒤로가기 두 번에 종료 (2026-12-05 대표: "필라티쳐 · 보니따 앱 뒤로 누르면 앱이 안 꺼지게,
 * 이전 버튼 또 누르면 앱 종료한다는 문구 표시").
 *
 * 1. 열린 시트 · 화면이 있으면(웹뷰 히스토리가 있으면) 그것만 닫는다 -- 강사 앱의 useBackClose 가 popstate 로 닫는다.
 * 2. 첫 화면에서 한 번 누르면 아래에 "한 번 더 누르면 앱이 종료돼요" 를 2초 보여 주고 끄지 않는다.
 * 3. 그 2초 안에 또 누르면 종료.
 * 웹 · iOS 에는 하드웨어 뒤로가기가 없다 -- 부르는 쪽이 네이티브 안드로이드에서만 단다.
 */
export const BACK_EXIT_WINDOW_MS = 2000;
export const BACK_EXIT_HINT = "한 번 더 누르면 앱이 종료돼요";

/** 판정만. press(canGoBack) → "back" | "hint" | "exit". */
export function createBackExitGuard({ windowMs = BACK_EXIT_WINDOW_MS, now = () => Date.now() } = {}) {
  let armedAt = -Infinity;
  return {
    press(canGoBack = false) {
      if (canGoBack) { armedAt = -Infinity; return "back"; }
      const at = now();
      if (at - armedAt <= windowMs) { armedAt = -Infinity; return "exit"; }
      armedAt = at;
      return "hint";
    },
  };
}

/** 화면 아래 잠깐 뜨는 한 줄. React 밖에서 그려서 어느 앱에서나 같은 모양. */
export function showBackExitHint(text = BACK_EXIT_HINT, durationMs = BACK_EXIT_WINDOW_MS, doc = globalThis.document) {
  if (!doc?.body) return;
  const old = doc.getElementById("pt-back-exit-hint");
  if (old) old.remove();
  const el = doc.createElement("div");
  el.id = "pt-back-exit-hint";
  el.setAttribute("role", "status");
  el.textContent = text;
  Object.assign(el.style, {
    position: "fixed", left: "50%", bottom: "calc(88px + env(safe-area-inset-bottom, 0px))", transform: "translateX(-50%)",
    zIndex: "2147483647", padding: "10px 16px", borderRadius: "999px", background: "rgba(28,28,40,.88)", color: "#fff",
    fontSize: "15px", fontWeight: "700", whiteSpace: "nowrap", pointerEvents: "none", boxShadow: "0 4px 16px rgba(0,0,0,.18)",
  });
  doc.body.appendChild(el);
  setTimeout(() => { el.remove(); }, durationMs);
}

const isNativeAndroid = () => {
  try {
    const cap = globalThis.window?.Capacitor;
    return Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === "android");
  } catch { return false; }
};

/**
 * @param {{ addListener: Function, exitApp: Function }} app  @capacitor/app 의 App
 * @returns {() => void} 떼기
 */
export function installBackExit(app, { guard = createBackExitGuard(), hint = showBackExitHint } = {}) {
  if (!app?.addListener || !isNativeAndroid()) return () => {};
  const handle = Promise.resolve(app.addListener("backButton", ({ canGoBack } = {}) => {
    const step = guard.press(Boolean(canGoBack));
    if (step === "back") { try { globalThis.window.history.back(); } catch { /* noop */ } return; }
    if (step === "exit") { try { app.exitApp(); } catch { /* noop */ } return; }
    hint();
  })).catch(() => null);
  return () => { handle.then((listener) => listener?.remove?.()); };
}
