import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App as CapacitorApp } from "@capacitor/app";
import App from "./App.jsx";
import { installBackExit } from "../../src/features/ui/back-exit.js";
import { UpdateGate } from "./update-gate.jsx";
import "./styles.css";
import "../../src/features/ui/motion.css";
import "./motion.css";

/* 아이폰 웹뷰는 터치 듣는 것이 하나도 없으면 :active(눌림 모양)를 그리지 않는다. 빈 것 하나를 걸어 둔다. */
document.addEventListener("touchstart", () => {}, { passive: true });

/* 안드로이드 뒤로가기 두 번에 종료 -- 강사 앱과 같은 것 (2026-12-05 대표, back-exit.js). */
installBackExit(CapacitorApp);

createRoot(document.getElementById("root")).render(<StrictMode><UpdateGate><App /></UpdateGate></StrictMode>);
