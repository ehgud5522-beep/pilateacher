## 2026-12-05 — 재설치 뒤 확정 · 미확정 수업 다시 받기 · 달력 확정 표시 · 금요일 "이번 주 확정 안 된 수업" 알림 (PR #357)

대표: (앱을 지우고 다시 깔았더니 11월 일정이 11월 말까지 다 사라짐) "확정되지 않은 수업도 돌아오게 하고 확정된 수업이랑 안 된 수업 구분 잘 되게 해 줘,
매주 금요일마다 알림으로 이번 주 수업 확정 안 된 수업 누구 있다고 알림해 줘".
- **확정 수업도 다시 받음** (`schedule-sync.js` `mergeServerLessons`): 서버가 completed 인데 기기에 없으면 잠근 채로 넣는다(`settledElsewhereAt`, `restoredSettled`, 출석 "done", deductFrom 없음).
  못 고치고 · 못 지우고 · 다시 확정하라고 하지 않는다. 지운 수업 · 명부에 없는 회원뿐인 수업은 넣지 않는다. 기기에 있던 확정 수업은 예전처럼 잠금만.
- **지난달 1일부터 한 번 더** (`backfillWindow`): 리스너는 14일 전~60일 뒤 그대로(앱 열 때마다 읽는 양 그대로). 첫 받기 뒤 지난달 1일 ~ 리스너 시작 전을 `readMyLessons` 로 **기기마다 한 번**
  (`localStorage pilateacher.scheduleBackfill.{uid}` = "YYYY-MM", 다시 깔면 지워져 다시 읽음). 받은 게 있으면 "지난 수업 N건을 서버에서 다시 받았어요".
  서버에 없는 수업(일정 동기화 꺼진 강사 · 동기화 전 기록)은 이걸로 못 돌아온다 -- 그때는 [이전 폰 기록 불러오기].
- **달력 표시** (`schedule-edit.js` `lessonConfirmState`, 소속 모드 주간표): 확정 = 회색 + 초록 체크(전과 같음), **끝났는데 확정 안 됨 = 주황 점선 테두리 + 주황 왼쪽 줄**(읽어 주기 "확정 안 됨").
  다시 받은 확정 수업은 "기록 필요" 점을 찍지 않는다.
- **금요일 알림** (`functions/src/weekly-unsettled.js`, `weeklyUnsettledReminder` 매주 금 18:00 KST): 이번 주(월 0시~지금) 끝났는데 서버 문서가 아직 scheduled 인 수업.
  강사 → 알림함 "[이번 주 확정 안 된 수업 N건] 12/1(화) 10:00 · …" (누르면 확정할 수업 목록) · 대표 · 총괄 → "[… 강사 N명 M건] 김OO 2건 · …".
  주마다 알림함 id 고정(create)이라 두 번 안 감. 푸시 문구에 회원 이름 없음. **폰 푸시는 runtimeConfig/teacherPush 스위치를 따른다**(꺼져 있으면 알림함만).
- 배포 순서: Functions `weeklyUnsettledReminder`(새 함수) → 웹. 폰은 다음 빌드(1.1.68)부터 확정 수업 다시 받기 · 달력 표시.
- 확인: `tests/schedule/reinstall-restore.test.js`(6) · `functions/tests/weekly-unsettled.test.js`(4). build(test:node 4188) · Functions 504 · test:rules 514 통과. 화면 직접 · 폰 · 운영 데이터 못 봄.
## 2026-12-05 — 백업: 재설치 뒤 [이전 폰 기록 불러오기] 확인 · 센터 소속은 사진 백업 저절로 켬 (PR #356)

대표: 강사가 1.1.66 이 켜지자마자 꺼져 앱을 **지우고 다시 깔았더니 11월 일정이 11월 말까지 다 사라짐** → "폰 백업 불러오기 잘 되는지 확인", "자동 백업 기본으로 켤 수 있게".
- **사라진 원인(코드로 확정, 운영 데이터 못 봄)**: 일정은 폰(웹뷰 localStorage)에 있다 -- 지우면 같이 지워진다. 서버에서 다시 받는 동기화(`schedule-sync.js` `mergeServerLessons`)는
  14일 전~60일 뒤의 **예정(scheduled) 수업만 새로 넣고, 확정(completed) 수업은 기기에 없으면 건너뛴다** (원래 "다른 기기에서 확정된 것 잠그기" 용). 11월은 거의 다 확정이라 하나도 안 돌아옴.
  차감 · 잔여 · 급여는 서버 원장이라 영향 없음.
- **불러오기 확인**: 백업은 기기마다 자리(`users/{uid}/backup/device_{id}`)가 따로라, 재설치(새 기기 id)가 옛 폰 자리를 덮지 않는다. latest 는 새 폰 것이 되고 previousPhone 은 한 번만 옮겨서 더 옛 것일 수 있다 --
  **[이전 폰 기록 불러오기] 의 고르기 창에서 "iPhone 기기 · 일정 N건 · 날짜" 가 큰 것을 고르면 된다.** 규칙 에뮬레이터 A9 로 그대로 재현해 확인(옛 폰 60건 → 목록에 60건, 미리보기 2 → 60).
  주의: 옛 폰 백업이 1MB 를 넘었으면 그 뒤로 멈춰 있었을 수 있다 · 불러오기는 통째 교체라 재설치 뒤 이 폰에서만 넣은 메모는 사라진다(서버에 간 예정 일정은 다시 받음).
- **사진 백업 기본 켬**: 기록 · 일정 백업은 원래 늘 자동이었고 꺼져 있던 것은 사진 백업(강사가 눌러야 켜짐)뿐. 센터 소속 강사는 백업이 자리 잡으면(safe) 묻지 않고 켠다
  (`shouldAutoEnablePhotoBackup`, `cloudPhotoConsentBy: "center_default"`). 개인 모드는 지금처럼 확인 창. 재설치하면 설정도 지워지므로 열 때마다 본다.
- 남은 일(대표 결정 대기): 서버에서 받을 때 확정된 수업도 잠근 채로 넣기 · 빈 기기면 지난달 1일부터 받기 -- 폰 앱 빌드가 있어야 폰에 들어감.
- 확인: `tests/backup/photo-backup-center-default.test.js`(3) · 규칙 A9 · test:rules 515 · build(test:node 4186) 통과. 배포: 웹만(폰은 다음 빌드).
## 2026-12-05 — 간부 인센: 사람 고르기는 그 지점 소속만, 부원장은 전 지점 (PR #355)

대표(화면 캡처, 대방점 메인 보너스에 다른 지점 강사까지 다 뜸): "강사 고를 때 자기 지점 강사만 나오게 해 주고 부원장은 전 지점에 다 나오게 해 줘".
- `executive-pay-view.js` `branchCandidates`: 점장 · 팀장 · 메인 보너스 = 그 지점 소속(강사 관리 locationIds, 없으면 locationId)만. 지점이 빈 사람(전 지점 총괄)은 어디에나.
- 부원장 칸 = 전 지점 사람 ("실매출×1% · 전 지점"). 이미 고른 사람이 목록에 없으면 이름 + "(다른 지점)" 으로 남김.
- 웹만. 확인: `tests/payroll/executive-pay.test.js` 1건 추가, build(test:node 4183) 통과.

## 2026-12-04 — 간부 인센: 지점마다 점장 · 부원장 · 팀장 · 메인 보너스, 대표가 지점별로 간부를 고름 (PR #353, 병합 · 규칙 · Functions · 웹 배포 완료)

- 배포(대표 "병합배포해", 12-05): #353 병합 main `e214114` → deploy-main 앞으로만 → 규칙(foundation) → Functions `closePayMonth` · `runPayCheck` · `payCheckNightly`
  (--project pilateacher --config firebase.ai-gateway.json) → 웹. 운영 `mx9tgwto-e214114`, 운영 번들에 "지난달 간부(점장 · 부원장 · 팀장) 불러오기" 확인.

대표: "다음 인센 작업 진행해 줘" → 결정:
- 지점마다 한 달 한 장, **대표 · 총괄만** 입력: 실매출 · 지점 목표 · 그룹재등록 · 내부 PT.
- 점장 = (그룹재등록 + 내부 PT) × 1% · 부원장 = 그 지점 실매출 × 1% · 팀장 = 20만 · 3.3% 뗌.
- 메인 보너스: "매번 달라져서 정하기 애매함, 우리가 추가로 넣을 수 있게만" → 사람 · 금액 · 메모를 직접 추가 (구간표 없음).
- **간부는 지점마다 대표가 고른다 (소속 지점과 무관)**: "주은은 12월부터 수업은 토월에서 주로 하고 관리를 대방에서 하기 때문에 대방 인센 받음"
  → 인센 줄은 **고른 지점 명세**에 들어가고 세금도 그 지점 명세에서.
- **바꾼 것**:
  - 계산 `functions/shared/executive-pay.mjs` (앱 · 서버 같이). 문서 `organizations/{센터}/executivePay/{YYYY-MM}` = `{ branches: { 지점: { sales, target, groupRenewal, internalPt, managerId, deputyId, teamLeadIds, bonuses[{instructorId, amount, note}] } } }`.
  - 급여: `extra-pay.mjs` 가 간부 줄(코드 `exec_*`, locationId = 고른 지점)을 확정 상태로 더함 → `pay-statement.mjs` parts.executive · 명세 "간부 인센" 줄 · CSV "간부 인센" 칸.
    서버 확정(`closePayMonth`)이 트랜잭션 안에서 그 달 문서를 읽고 `payCloseRuns.sources.executive`.
  - 화면: 더보기 › 돈 › **간부 인센** (`src/features/payroll/ExecutivePayAdmin.jsx`, 대표 · 총괄). 지점 카드마다 숫자 4칸 · 달성률 · 점장/부원장 고르기 · 팀장 추가 · 메인 보너스 줄 추가,
    계산된 줄 · 지점 합계 · 사람별 합계. 저장 전 입력은 이 기기(localStorage `executivePayDraft:{센터}:{달}`)에도 남김. 빈 달이면 "지난달 간부 불러오기"(점장 · 부원장 · 팀장만).
    고를 수 있는 사람 = 활성 강사 · FC · 총괄매니저.
  - 급여 집계 안내: "별도 정산" 목록에서 간부 인센 뺌, 강사 안내는 "간부 인센은 급여 확정 뒤 명세에 들어가요" (강사는 문서를 못 읽어서 확정 전 내 급여에는 안 보임).
  - 규칙: `executivePay/{month}` 읽기 · 쓰기 대표 · 총괄만, 칸 고정, 급여 확정(closed · paid)된 달은 못 바꿈, 지우기 없음.
- 배포 순서: 규칙(foundation) → Functions `closePayMonth` · `runPayCheck` · `payCheckNightly` (--project pilateacher --config firebase.ai-gateway.json) → 웹.
- 확인: `tests/payroll/executive-pay.test.js` (8) · 규칙 테스트 3건 · 화면 문구 테스트 수정. test:node 4182 · Functions 500 · test:rules 514 · build 통과.
  **못 본 것**: 화면 직접 눌러 보기 · 폰 · 운영 데이터.

## 2026-12-04 — 그룹 급여: 저장 전 입력을 이 기기에도 남김 -- 새로고침 · 새 버전 [새로고침] 에 사라지던 것 (PR #351, 병합 · 웹 배포 완료)

- 배포(대표 "병합·배포해"): #351 병합 main `cf76f7c` → deploy-main 앞으로만 → 웹. 운영 `mx8xpvu6-cf76f7c`.

지은매니저(웹, 저녁 8:28): "또 적어 둔 게 없어졌어요 그룹 풀빈". 대표: "개인 확정해서 다시 돌아가는 건가?" → 아니다 (그룹 급여에는 확정 잠금 · 되돌림이 없다).
- **원인(코드로 판단, 운영 데이터 못 봄)**: 저장 전 숫자는 화면 메모리에만 있었다 (#346 은 지점 탭 이동까지만). 오늘 저녁 웹을 두 번 배포했고
  (#345 · #346, #348) 열린 탭에 "새 버전이 나왔어요 [새로고침]" 이 뜬다 -- 저장 전에 새로고침하면 사라진다. 저장 버튼은 보고 있는 지점만 저장한다.
- **고친 것** (`src/features/schedule/group-payroll-pending.js` · `GroupPayrollAdmin.jsx`, 웹만): 저장 전 입력을 localStorage(`pilateacher.groupPayrollPending.{센터}`)에도 남긴다.
  숫자 칸 · 추가한 강사 id 만, 저장해서 비면 지운다, 14일 지나면 버린다. 편집기에 "저장 안 한 입력 N명 -- [저장하고 급여에 반영] 을 눌러야 급여에 들어가요 · [입력 버리기]".
- 확인: `tests/payroll/group-payroll-keep-draft.test.js` 2건 추가, test:node 4174 · build 통과. 배포: 웹만. 폰 앱은 다음 빌드.

## 2026-12-04 — 매출 인센 2단계: 매출 줄마다 지점 · 구간 인센을 지점마다 따로 (PR #350, 병합 · 규칙 · Functions · 웹 배포 완료)

- 배포(대표 "지금 병합하고 배포"): #350 병합 main `6584c80` → deploy-main 앞으로만 → 규칙(foundation) → Functions `confirmSalesMonth` · `closePayMonth` · `runPayCheck` · `payCheckNightly`
  (--project pilateacher --config firebase.ai-gateway.json) → 웹. 운영 `mx8x9k5p-6584c80`.

대표: (#345 지점별 급여 명세 뒤) "다음 거 진행해 줘 인센 관련" -- 남은 2단계, 대표 결정 "매출 줄마다 지점 고르기" (구간제라 합쳤을 때와 금액이 달라질 수 있음 -- 승인).
- **바꾼 것** (계산은 `functions/shared/sales-incentive.mjs` 결정 10 하나 -- 강사 화면 · 대조 화면 · 서버 확정이 같이 쓴다):
  - 매출 줄에 `locationId`. 입력칸에 "어느 지점 매출인가요?" 칩 (센터 지점이 둘 이상일 때만). 앱 기록 후보는 **회원권 발급 지점**, 빈 줄은 **홈 지점**(강사 관리의 첫 지점)으로 채워 둔다.
  - **빈 지점 칸 = 홈 지점** -- 예전 줄 · 옛 폰 앱 줄은 홈 지점으로 센다. 지점이 하나뿐이면 예전과 같은 숫자.
  - `monthStatementByBranch`: 구간 · OT 10% · 그룹 5% · 환수를 **지점마다 따로**. 예) 반송 420만 + 토월 420만 = 16만 + 16만 (합쳐 840만이면 64만).
    환수도 같은 지점의 지난 달 줄끼리.
  - 두 장부 대조에 "지점" 칸 -- 강사 · 사무실 지점이 다르면 "두 쪽이 다름 · 다른 칸: 지점" (빈 칸과 홈 지점은 같음).
  - 서버 확정(`confirmSalesMonth`)이 강사 소속 문서로 홈 지점을 읽고, 확정 숫자에 `snapshot.branches` (지점마다 매출 · 구간 · OT · 그룹 · 환수 · 지급).
  - 급여: `extra-pay.mjs` 가 지점마다 줄(locationId)을 내고, `branchPayStatementsOf` 가 그 지점 명세에 넣는다 (수업이 없는 지점이어도). 예전 확정(branches 없음)은 전처럼 홈.
    급여 화면 "수업료 외" 줄 이름 옆에 지점 (둘 이상일 때).
  - 강사 · 대조 화면: 지점이 둘 이상이면 "지점마다 따로" 한 칸, 줄마다 지점 이름, 미리보기는 그 줄 지점 합계로, 응원 문구는 매출이 가장 큰 지점.
  - 규칙: salesEntries 에 `locationId` (없어도 됨 -- 옛 앱, 글자 · 128자 · `/` 안 됨).
- 배포 순서: 규칙(`firestore:rules`, foundation) → Functions `confirmSalesMonth` · `closePayMonth` · `runPayCheck` · `payCheckNightly` (config firebase.ai-gateway.json) → 웹. 폰 앱은 다음 빌드
  (옛 폰 앱은 지점 칸이 없어 홈 지점으로 저장 -- 다른 지점 매출이면 웹에서 지점만 고쳐야 한다. 옛 앱 미리보기는 합친 구간으로 보인다).
- 확인: `tests/payroll/sales-incentive-branches.test.js` (7) · `functions/tests/sales-confirm.test.js` 지점 2건 · 규칙 테스트 1건.
  test:node 4172 · Functions 500 · test:rules 511 · build 통과. **못 본 것**: 화면 직접 눌러 보기 · 폰 · 운영 데이터.
- **아직 아님**: 간부 인센 (대표 결정은 #345 항목 "그 다음" 에 있음).

## 2026-12-04 — 그룹 급여: 총괄매니저도 지점 칸에 (주은 부원장, 급여 정산 때문에 잠깐 총괄) (PR #348, 병합 · Functions · 웹 배포 완료)

- 배포(대표 "병합·배포해"): #348 병합 main `e36b26a` → deploy-main 앞으로만 → Functions `manageGroupPayroll`(--project pilateacher --config firebase.ai-gateway.json) → 웹. 운영 `mx8vr7du-e36b26a`.

대표: "부원장 그룹 입력하는 칸이 안 보임" · "저장하고 토월점에 입력하는 칸이 나와야 하는데 안 나옴" · "급여 정산 위해서 잠깐 총괄로 설정해 놓은 상태" → "고쳐 줘".
- **원인(코드로 확정)**: 그룹 급여 칸은 화면(`group-payroll-people.js`) · 서버(`functions/src/group-payroll.js`) 모두 **권한 = 강사(instructor)** 만 받았다.
  주은이 총괄매니저(area_manager)라 토월점 칸에도, [다른 지점 강사 추가] 목록에도 없었고 서버도 저장을 거부(`group_payroll_instructor`)했다. 부원장 2.5만원 계산은 문제 없음.
- **고친 것**: 그룹 급여에 설 수 있는 권한 = 강사 · 총괄매니저 (`GROUP_PAYROLL_ROLES`, 화면 · 서버 같은 목록). 대표 · FC매니저는 그대로 안 됨.
  총괄매니저도 소속 지점이면 그 지점 칸에, 아니면 [추가] 목록에. 그 달 풀방 단가(부원장 2.5만원 고정 포함)도 서버가 같이 준다. 급여 확정(`pay-close.js`)은 원래 권한을 안 봐서 그대로 들어간다.
- 배포: Functions `manageGroupPayroll` (config firebase.ai-gateway.json) → 웹. 규칙 없음. 폰 앱은 다음 빌드.
- 확인: `tests/payroll/pay-account-month.test.js` · `functions/tests/group-payroll.test.js` 추가, test:node 4165 · Functions 498 · build 통과. **못 본 것**: 운영 화면 · 운영 데이터(주은 소속 지점이 토월점인지).
  주은 소속 지점이 토월점이 아니면 토월점 칸 맨 아래 [다른 지점 강사 추가] 에서 고르면 된다.

## 2026-12-04 — 급여 명세를 지점별로 (노난영 반송점 · 대원점) -- 1단계 (PR #345, 병합 · Functions · 웹 배포 완료)

- 배포(대표 "둘 다 병합·배포"): #346 · #345 병합 main `b42aaf5` → deploy-main 앞으로만 → Functions `closePayMonth`(ai-gateway 설정) → 웹. 운영 `mx8syr6e-b42aaf5`, 번들에 새 표시 확인.

대표(캡처): "노난영 강사 지점에서 합쳐서 보임 나눠서 보이게 해 주고, 그룹수업 · PT수업 · 매출인센 · 그룹매출인센 얼마 이렇게 나눠 줘" ·
"지점마다 입금해 주는 대표자가 달라서 나눠서 보여야 함". 대원점 탭(44회 1,313,000)과 반송점 탭(120회 3,413,000)에서 오른쪽 명세가 둘 다 전 지점 합계(실수령 4,786,315)였다.
- **바꾼 것** (계산은 `functions/shared/pay-statement.mjs` `branchPayStatementsOf` 하나 -- 대표 집계 · 강사 화면 · 서버 확정이 같이 쓴다):
  - 지점마다 명세 한 장: PT 수업 · 그룹 수업 · 매출 인센 · 그룹 매출 인센 · FC 수업료 · 그 지점 조정 → 세전 → **세금도 지점마다** → 실수령.
    세금을 지점마다 떼서 합쳐서 뗄 때와 원 단위가 조금 다를 수 있다 (입금이 지점마다라 이것이 맞는 숫자).
  - 지점 탭에서 강사를 고르면 그 지점 명세만 + "다른 지점 (따로 입금): …" 한 줄. 전 지점 합계에서는 지점별로 다 보이고 맨 아래 전 지점 실수령 합계.
  - 지점이 안 붙은 조정 · 수업료 외(매출 인센 · FC)는 **홈 지점 = 강사 관리의 첫 지점**에 둔다 (`homeLocationOfMembership`).
  - 서버 확정(`closePayMonth`)이 지점별 숫자를 `payStatements.branches` 에 남긴다. 예전 확정(branches 없음)은 합친 한 장으로 보인다.
  - 급여 명세 CSV: 한 줄 = 강사 · 지점 하나, 지점 · PT · 그룹 · 매출 인센 · 그룹 매출 인센 · FC 칸 추가.
  - "지급은 전 지점 합계로 한 번" 문구들을 "입금은 지점마다 따로" 로.
- **아직 아님 (2단계, 대표 결정 "매출 줄마다 지점 고르기")**: 매출 인센은 지점 구분 없이 사람 단위로 계산된다 -- 지금은 홈 지점 명세에 다 들어간다.
  매출 줄에 지점을 붙이고 지점별로 구간 계산 · 확정하는 것은 다음 PR (구간제라 합쳤을 때와 금액이 달라질 수 있음 -- 대표 승인).
- **그 다음 (간부 인센)**: 대표 결정 -- 지점마다 실매출 · 지점 목표 · 그룹재등록 · 내부 PT 입력, 점장 (그룹재등록+내부PT)×1% (점장 없는 지점 없음),
  부원장 실매출×1%, 팀장 20만, 메인 보너스는 직접 입력(나눠 받음, 달성률 100%/90%/80% → 1%/0.8%/0.6% 참고, 80% 미만 0), 간부 보너스도 3.3% 뗌. 대표 · 총괄만 입력.
- 규칙 변경 없음 (payStatements 는 서버만 씀).
- 확인: `tests/payroll/pay-statement-branches.test.js` (노난영 예 · 조정 지점 · 화면=서버 · 확정 기록 왕복 · CSV). **못 본 것**: 화면 직접 · 폰 · 운영 데이터.
  강사 본인 화면에는 그룹 수업료가 원래 없다 (원장 PT 만) -- 확정 뒤엔 확정 명세라 그룹이 보인다.

## 2026-12-04 — 그룹 급여: 지점을 오가면 저장 전에 적은 횟수가 사라지던 것 (PR #346, 병합 · 웹 배포 완료)

- 배포(대표 "둘 다 병합·배포"): #346 · #345 병합 main `b42aaf5` → deploy-main 앞으로만 → Functions `closePayMonth`(ai-gateway 설정) → 웹. 운영 `mx8syr6e-b42aaf5`, 번들에 새 표시 확인.

대표: (박문형 바로잡기 3단계 중) "이거 했다가 다른 지점 갔다가 다시 대방으로 가면 적은 칸이 사라진다고 함".
- **원인(코드로 확정)**: 그룹 급여 화면의 입력(draft) · [다른 지점 강사 추가] 목록이 지점마다 새로 그려지는 편집기 안에 있었다
  (`GroupPayrollEditor` 의 key 가 달 · 지점). 지점 탭을 바꾸면 **[저장하고 급여에 반영] 전의 숫자**가 지워졌다. 저장한 숫자는 서버에 있어 다시 보인다.
  실제로 저장을 눌렀는지는 못 봤다 -- 저장했는데도 사라졌다면 다른 원인이라 다시 볼 것.
- **고친 것** (`src/features/schedule/GroupPayrollAdmin.jsx`, 새 `group-payroll-pending.js`): 저장 전 입력을 부모가 "달|지점" 마다 들고 있다.
  지점 · 달을 오가도 남고, 저장하면 그 지점 것만 비운다. 저장 안 한 입력이 있는 지점 탭에 "· 저장 안 함". 화면을 닫거나 새로고침하면 지금처럼 사라진다.
- 확인: `tests/payroll/group-payroll-keep-draft.test.js`. 배포: 웹만.


## 2026-12-04 — 오늘 한 일 한눈에 (대표 "오늘한거 다남겨줘")

자세한 내용은 아래 각 항목. 여기는 순서 · 남은 것만.
1. **인계 · 두 계정 환경**: 팀 계정 ↔ 개인 계정 Claude 를 번갈아 써도 같은 상태에서 시작하게 SessionStart 훅(이 PC 로컬, 커밋 안 함). 아래 "팀 계정 · 개인 계정" 항목.
2. **열린 PR 점검 · 기록 PR 정리**: 병합 못 한 handoff 기록 PR 17개를 #337 하나로 합쳐 병합(#168 이 지운 ai-gateway-deploy-log "## 롤백" 제목은 되살림),
   원래 PR 17개는 닫음: #61 #69 #136 #166 #168 #185 #204 #215 #280 #303 #306 #315 #319 #321 #325 #335 #336.
   **일부러 남긴 코드 PR** (지시 때까지 그대로): #260 · #235(초안, 법률 검토 뒤) · #205 · #178 · #142 · #121 · #120 · #91(지난 출시) · #2(초안, 충돌).
3. **#338 매출 인센 다른 지점 회원 (곽소형 · 김민정)** 병합 · 웹 배포 `83432a0`. 곽소형 강사가 그 줄을 [다른 지점 · 명부에 없는 다른 회원이에요] 로 고쳐 다시 제출해야 풀림.
4. **#340 매출 대조 화면 한눈에** (같은 줄 접기 · [자세히]) 병합 · 웹 배포 `a74ede7`.
5. **#341 부원장 그룹 단가 2.5만원 고정 · 주은 12월부터 · 풀방금액 적용 달** — 따로 연 Claude 세션이 만들고, 이 세션이 확인(main 과 handoff 충돌 정리, test:node 4154 · Functions 497 · test:rules 510) 뒤 병합.
   규칙 → Functions(manageGroupPayroll · swapInstructorAccount) → 웹 배포 `4fb7049`. 두 세션이 같은 커밋을 한 번씩 배포함(내용 같음, 운영 `mx8qhbao-4fb7049`).
6. 기록 PR #339 · #342 · #343 병합.

**배울 점**
- Functions 배포는 `--config firebase.ai-gateway.json` (foundation 설정엔 functions 가 없어 "No targets" 오류). 규칙은 foundation.
- 일을 다른 세션에 넘겼으면 병합 · 배포는 **한 곳에서만** -- 이번엔 두 세션이 같은 지시를 받아 둘 다 배포했다.

**남은 것 (대표, 웹 새로고침 뒤)**
- 강사 관리 → 주은 "부원장 적용 시작 달" 2026-12 저장.
- 박문형 풀방금액 3 [지난달(11월)부터] → 3.1 [이번 달(12월)부터] → 그룹 급여 11월 대방점 [저장하고 급여에 반영].
- 곽소형 강사: 김민정 줄 고쳐 다시 제출 (#338).
- 폰 앱(강사 · 보니따)은 오늘 바뀐 것 모두 다음 빌드에 들어감 -- 빌드는 Codemagic 수동.
- 못 본 것: 세 화면 모두 직접 눌러 보기 · 폰 · 운영 데이터. 새 세션에서 SessionStart 훅이 실제로 뜨는지도 아직 못 봄.

## 2026-12-04 — 부원장 그룹 단가 2.5만원 고정 · 부원장 적용 시작 달 (주은 12월부터) · 풀방금액 적용 달 (PR #341, 병합 · 규칙 · Functions · 웹 배포 완료)

- 배포(대표 "병합해줘" · "배포해"): #341 은 main 과 handoff 충돌이 있어 양쪽 항목을 다 살려 정리한 뒤 병합(main `4fb7049`).
  `.codex-worktrees/deploy-main` 을 origin/main 으로 앞으로만 옮겨 → 규칙(`firestore:rules`, foundation) → 함수 `manageGroupPayroll` · `swapInstructorAccount`
  (config firebase.ai-gateway.json) → 웹 `npm run deploy:web`. 운영 version.json `mx8q5zwb-4fb7049` (같은 커밋을 다른 Claude 세션도 한 번 더 배포해 지금은 `mx8qhbao-4fb7049` -- 내용 같음), 운영 번들에 "부원장 그룹 단가" · "그룹 급여 적용" · "부원장 고정" 확인.
  **남은 것 (대표)**: 주은 시작 달 2026-12 저장 · 박문형 3 [지난달부터] → 3.1 [이번 달부터] → 그룹 급여 11월 [저장하고 급여에 반영]. 폰 앱은 다음 빌드.

대표: "부원장 그룹단가 입력하는 칸이 없다고 함, 만들어줘, 2.5 고정이야" · "주은은 부원장인데 12월부터 부원장으로 적용, 11월까지는 일반강사처럼 적용해야 함".
- **원인**: 그룹 급여 풀방 단가 = 강사 관리의 풀방금액(만원 단위 칸). 부원장은 1:1 이 5:5 라 그 칸이 막혀 있어 그룹 급여에서 "단가 미설정".
  "2.5" 는 그 칸의 단위 그대로 **2.5만원 = 25,000원/회** 로 판단 (빈방 25,000 은 모두 같음).
  부원장 판정은 `isDeputyDirector` 하나라 "지금 부원장" 만 알았다 -- 12월에 지정하고 11월 수업을 12월 초에 확정하면 그 회차가 5:5 로 박힌다(원장 append-only).
- **고친 것**:
  - `functions/shared/deputy-director.mjs` (새, 화면은 `src/data/schema/deputy-director.js` 로 잇는다): 소속 문서 `deputyDirectorFrom` ("YYYY-MM", 비면 처음부터 부원장 = 전과 같음).
    수업이 **일어난 달**(한국 시각)이 시작 달 전이면 일반 강사. 그룹 풀방은 부원장인 달이면 25,000 고정 (`group-rate.mjs` `groupFullRateForMonth` 의 `membership`).
  - 1:1 차감 · 수업 확정 · 미리보기 (`src/App.jsx` 세 곳) 가 `isDeputyDirectorAt(조직 컨텍스트, 수업 시각)` 을 쓴다. 컨텍스트에 `deputyDirectorFrom` 추가.
  - 강사 관리 수정 시트: 부원장을 고르면 "부원장 적용 시작 달" 칸(새로 지정하면 이번 달로 채움) + "부원장 그룹 단가 2.5만원 · 풀방 회당 (고정)". 목록 줄에도 표시.
    이미 부원장인 강사는 시작 달만 바꿀 수 있다 (`setInstructorDeputyDirectorFrom`).
  - 그룹 급여 화면: 부원장 줄은 "풀방 · 25,000원/회 (부원장 고정)". 서버(`functions/src/group-payroll.js`)도 같은 값.
  - 규칙: 부원장 문이 `deputyDirectorFrom` 도 받는다 (대표만 · 본인 안 됨 · "" 또는 YYYY-MM). 계정 교체 때도 옮긴다(`instructor-swap.mjs`).
- **주은 데이터는 안 넣었다** -- 배포 뒤 대표가 강사 관리 → 주은 → 수정 → (부원장 아니면 부원장 고르고) 시작 달 2026-12 → 저장.
  이미 부원장으로 지정돼 11월 수업이 5:5 로 확정된 회차가 있으면 그건 원장에 박혀 안 바뀐다(운영 데이터 못 봄).
  주은 앱은 다시 로그인 · 소속을 다시 읽어야 시작 달을 안다 (부원장 플래그와 같은 대가).
- 배포 순서: 규칙(`firebase deploy --only firestore:rules`) → Functions(`manageGroupPayroll`) → 웹(`npm run deploy:web`). 폰 앱은 다음 빌드
  (옛 폰 앱은 시작 달을 몰라 전처럼 "지금 부원장" 으로 차감 -- 주은이 12월 전 수업을 옛 앱으로 확정하면 5:5).
- 확인: `tests/payroll/deputy-director.test.js` · `instructor-repository` · `functions/tests/group-payroll.test.js` · 규칙 테스트 추가.
  test:node 4148 · Functions 496 · test:rules 509 · build 통과. **못 본 것**: 화면 직접 눌러 보기, 운영 데이터, 폰.
- **같은 PR 에 이어서 (대표 "만들어 줘")**: 풀방금액 바꿀 때 **그룹 급여 적용 달** -- [이번 달부터](기본, 전과 같음) / [지난달부터].
  - 계기: 박문형 3.0 → 3.1 을 **11월 안에** 올려 11월 그룹이 3.1. 3.0 으로 되돌려도 "12월에 3.1→3.0" 기록이라 11월 말일 = 3.1 로 읽혀 안 바뀌었다.
  - rateHistory 기록에 `effectiveMonth` (규칙: 금액 기록에만, YYYY-MM). `group-rate.mjs`: 적용 달 = effectiveMonth 또는 기록된 달.
    그 달 금액 = 적용 달이 그 달 이하인 기록 중 가장 나중 것의 새 금액 (그 달 뒤로 적용되는 기록이 없으면 전처럼 저장 금액 → 지금 금액).
    서버는 이제 강사 기록을 **전부** 읽는다 (전에는 그 달 뒤 것만).
  - 1:1 재등록 발급 금액은 전처럼 저장 순간부터 새 금액 (화면에 적어 둠).
  - **박문형 바로잡는 법 (배포 뒤 대표)**: 강사 관리 → 박문형 → 3 입력 → [지난달(11월)부터] → 저장 → 다시 3.1 입력 → [이번 달(12월)부터] → 저장
    → 그룹 급여 11월 대방점에 "저장된 풀방 31,000원 → 30,000원" 이 뜨면 [저장하고 급여에 반영].
  - 확인 추가: test:node 4151 · Functions 497 · test:rules 510 · build 통과.

## 2026-12-04 — 매출 인센 대조 화면(FC · 대표)을 한눈에: 같은 줄은 접고, 긴 글은 [자세히] 안으로 (PR #340, 병합 · 웹 배포 완료)

- 배포(대표 지시 "병합하고 배포해"): #340 병합 main `a74ede7` → `.codex-worktrees/deploy-main` 을 origin/main 으로 앞으로만 옮겨 `npm run deploy:web`.
  운영 version.json `mx8pgvfr-a74ede7`, 운영 번들에 `data-sales-agreed-fold` 있음 확인.

대표: "두쪽이같음 이부분에 글이너무많아서 파악이어려움 필요한정보만 보여주고 자세히눌러야 보일수있게 … 다른것도 숨길수있는글은 숨겨주고 한눈에 보기좋게".
- **바꾼 것** (`src/App.jsx` 대조 화면 `detail` · `src/features/sales/sales-board.js`, 웹만, 계산 · 확정 · 규칙은 그대로):
  - 줄 하나 = 회원 이름 + "11/24 · OT · 454,545원" (`pairBrief`) + [자세히]. 강사/사무실 줄 전체 · OT 10% 문구 · 앱 기록 · 고치는 법 · 사무실 줄 고치기/지우기는 [자세히] 안.
  - "두 쪽이 같음" 줄은 섹션마다 "두 쪽이 같음 N줄 · 펼치기" 한 줄로 접음 (`splitPairsForBoard`). 어긋난 줄은 위에 펼친 채 "다른 칸" · 두 쪽 회원이 바로 보임.
  - 강사 머리줄: "강사 합계 · 사무실 합계 · 지급 · 제출함/제출 뒤 바뀜" 한 줄, 줄 수 · 제출 때 합계 · 바뀐 내용은 [자세히].
  - 맨 위 설명 문단은 "두 장부가 같아야 확정돼요 [자세히]" 한 줄로. 그룹 제목 "· 개인 인센과 따로" 뺌.
- 확인: `tests/payroll/sales-board-compact.test.js`, build(타입 · 린트 · test:node 4144) 통과. **못 본 것**: 실제 화면을 눌러 보기, 폰.

## 2026-12-04 — 매출 인센: 다른 지점 회원 줄이 강사 명부의 같은 이름(다른 사람)에 붙던 것 (대방점 곽소형 · 김민정) (PR #338, 병합 · 웹 배포 완료)

- 배포(대표 지시 "병합하고 배포해"): #338 병합 main `83432a0` → `.codex-worktrees/deploy-main` 을 origin/main 으로 앞으로만 옮겨(로컬 main 에 따로 있던 커밋 0) `npm run deploy:web`.
  운영 version.json `mx8fkbay-83432a0`, 운영 번들에 "명부에 없는 다른 회원이에요" 있음 확인. 곽소형 강사가 그 줄을 고쳐 다시 제출해야 풀린다.

대표(캡처): "대방점 곽소형 다른지점 회원님 어긋남이 아직도 계속 남아잇음" -- 김민정 · 나한흠 담당 · 뒷자리 4315, 11-24 · OT · 454,545원,
"두 쪽이 다름 · 다른 칸: 회원 (같은 이름 · 다른 기록)". #331 로 이름만 쓴 줄은 풀렸는데 이 줄은 남음 (강사 제출 뒤 줄 하나를 지우고 새로 넣음).
- **원인(코드로 확정, 운영 데이터는 안 봄)**: 강사 화면의 명부는 자기 범위(`clientScopeFor`)뿐이다. 강사가 "김민정" 을 치면 `resolveClientChoice` 가
  그 명부의 하나뿐인 김민정 -- 강사 담당의 다른 사람 -- 에게 **저절로** clientId 를 붙였고, 칸에는 "김민정" 만 보여 강사는 몰랐다.
  사무실은 센터 전체에서 나한흠 담당 김민정을 골랐다. 둘 다 명부의 다른 기록이라 #331 규칙대로 동명이인 보호로 "다름".
  대조 화면은 제목에 사무실 쪽 회원만 보여 줘 강사가 누구를 골랐는지도 안 보였다.
- **고친 것** (`src/features/sales/sales-board.js` · `src/App.jsx`, 웹만):
  - 강사 입력칸: 붙은 회원을 "명부의 김민정 (뒷자리 1111) 회원으로 저장돼요" 로 보여 주고, **[다른 지점 · 명부에 없는 다른 회원이에요]** 를 누르면
    회원 번호를 떼고 이름만 저장 (`detachToNameOnly`). 이름만 쓴 줄은 사무실이 고른 같은 이름 줄과 같은 회원으로 짝 → "두 쪽이 같음" (#331 4번, 서버 확정도 같음).
    버튼은 강사 칸에만 (사무실은 센터 전체에서 고를 수 있음).
  - 대조 화면: 회원이 다르면 "강사 쪽 회원: … · 사무실 쪽 회원: …" 두 쪽을 다 적고 고치는 법 한 줄 (`memberSidesOf`).
- **지금 줄은 저절로 안 고쳐진다**: 배포 뒤 곽소형 강사가 그 줄을 열어 [다른 지점 · 명부에 없는 다른 회원이에요] → 저장 → 다시 제출.
  (사무실 줄을 강사 쪽 김민정으로 바꾸면 "같음" 은 되지만 다른 사람에게 붙는다 -- 하지 말 것.)
- 배포: 웹만 (`npm run deploy:web`). 규칙 · Functions 없음. 폰 앱은 다음 빌드.
- 확인: `tests/payroll/sales-cross-branch-member.test.js` (붙는 것 · 두 쪽 회원 표시 · 떼면 같음), test:node 4141 · Functions 495 · build 통과.
  **못 본 것**: 운영 데이터(실제로 강사 줄이 곽소형 담당 김민정에 붙었는지), 화면을 직접 눌러 보기, 폰.
- 남은 것: 강사가 다른 지점 회원을 명부에서 직접 고르게 하려면 강사 명부 범위(규칙 · `clientScopeFor`)를 바꿔야 한다 -- 개인정보 범위 결정이라 안 함.

## 2026-12-04 — 팀 계정 · 개인 계정 Claude 를 번갈아 쓰는 환경 (이 PC 로컬 설정만, 앱 코드 · 배포 없음)

대표: "팀계정에서 쓰다가 개인계정으로 번갈아가면서 사용할수있게 환경 세팅해줘" → "마무리하고 handoff에 남겨".
- **알아낸 것**: 이 PC 에서는 두 계정이 `~/.claude` 를 같이 쓴다 -- 메모리(`~/.claude/projects/C--Users-ehgud-Desktop-pilateacher/memory`),
  사용자 설정, 저장소 · worktree, gh · Firebase · Codemagic 로그인은 계정을 바꿔도 그대로다. 계정마다 따로인 것은 앱의 세션 목록 · 대화 기록 · 커넥터 · 사용량.
  그래서 **다른 계정의 세션은 이어 받을 수 없다** -- 이어 갈 것은 이 파일과 메모리에만 남는다.
- **원인(이번에 발견)**: 데스크톱 본체 폴더는 `codex/firebase-dual-write-v1` (origin/main 보다 1,085 커밋 뒤)에 있어 CLAUDE.md · docs/handoff.md 가
  **아예 없다**. 본체 폴더로 연 세션은 이 규칙을 모른 채 시작했다.
- **고친 것 (로컬 전용, 커밋 안 함 -- `.git/info/exclude` 로 뺌)**:
  - `.claude/settings.local.json` 의 SessionStart 훅 → `.claude/hooks/session-context.mjs`: 세션을 열 때마다 `git fetch` 뒤
    지금 브랜치 · main 과의 차이, origin/main 의 CLAUDE.md(로컬 것이 없거나 다를 때), 이 파일의 최근 제목 12개를 세션 맥락에 넣는다.
    본체 폴더의 브랜치는 바꾸지 않았다. 다른 PC 에서 같은 것이 필요하면 이 설명대로 다시 만든다.
  - 메모리 `two-claude-accounts.md`: 두 계정을 번갈아 씀, 끝날 때 · 계정 바꾸기 전 push + 여기 기록.
- **규칙(어느 계정이든 같음)**: 작업을 끝내거나 계정을 바꾸기 전에 브랜치를 push 하고 이 파일 맨 위에 기록을 남긴다 (CLAUDE.md 의 기존 규칙 그대로).
- 확인: 훅 스크립트를 직접 돌려 출력(규칙 + 제목 12개, 약 6.7KB) 확인. **못 본 것**: 새 세션에서 훅이 실제로 자동 실행되는지 -- 다음 세션 첫 화면에서 확인.
- 배포 · 병합 필요 없음 (이 기록 PR 만).

## 2026-12-02 — 급여 집계 정산 모드: 회원별 줄마다 체크 · 확인 수 · 전체 해제 (PR #334, 병합 · 웹 배포 완료)

- 배포(대표 지시): 웹 `f180922` (version.json `mx63habf-f180922`). 폰 로그인 링크는 로그인 과정이 살아 있을 때만 된다 --
  세션 재시작 뒤 옛 링크는 "Unable to verify client". 대표: 이 대화 밖의 열린 PR(#325 등 24개)은 건드리지 않음.

대표: "정산 모드 만들어서 옆에 체크 하나씩, 회원 한 명 한 명 누르고 전체 해제, 세션지와 이 화면을 비교해서 보는 것".
- 강사 상세 → 회원별 → [정산 모드]: 줄 왼쪽에 44px 체크칸(줄 펼치기 버튼과 따로), 체크한 줄은 초록 · 흐리게, "확인 N / 전체" (다 하면 "다 맞춰 봄"), [전체 해제].
- 체크는 **이 브라우저에만** (localStorage, `src/features/payroll/settle-checks.js`) -- 새로고침 · 다른 탭 · 지점 탭 ↔ 전 지점 합계는 같은 체크,
  다른 PC · 다른 사람과는 안 나눔. 키 = 센터 · 그 달 · 강사, 값 = 회원별 줄(회원 | 회원권 | 단가). 120일 지난 체크는 저장할 때 지움.
  저장이 막힌 브라우저면 "storage_blocked" 안내(새로고침하면 사라짐). 금액 · 확정과 무관.
- 웹 배포만. 확인: 브라우저에서 체크 2 → "확인 2 / 4" → 새로고침 뒤 그대로 → 전체 해제 0 / 4. 시험 `tests/payroll/settle-checks.test.js`, 견본 "급여 집계 · 정산 모드 · PC / 강사 줄".

## 2026-12-02 — 급여 집계 회원별 줄: 몇 회째 · 그 달 말일 잔여 · 총 횟수 (PR #332, 병합 · 웹 배포 완료)

- 배포(대표 지시): 웹 `b08aa5c` (version.json `mx61n61b-b08aa5c`). 폰 로그인 링크가 한 번 "Unable to verify client" -- 새 링크로 다시 해서 됨.

대표(캡처: 급여 집계 회원별 + 종이 세션 카드): "정산을 이렇게 진행 중인데 몇 회 남았는지도 한 번에 바로 보이게".
- 회원별 줄 셋째 줄(진한 색): "17~22회째 · 11월 끝 남은 8회 · 총 30회" (`src/features/payroll/pass-progress.js`).
- 남은 횟수는 **그 달 말일 기준** -- 12월 2일에 11월을 보면 지금 잔여에는 12월 수업이 빠져 카드와 안 맞는다.
  그 달이 끝난 뒤 원장(loadOrganizationLedger, 모든 종류)의 delta 를 지금 잔여(passes.remainingCount)에서 되돌린다. 진행 중인 달은 읽지 않음.
- 회차 = 총(정규 + 서비스) − 말일 잔여, 첫 회차 = 그 − 그 달 횟수 + 1. 앞뒤가 안 맞으면(이관 · 잔여 조정) 회차는 빼고 잔여만.
  못 읽으면 "지금 남은 N회" + 화면 위에 코드와 함께 안내. 금액은 영향 없음.
- 웹 배포만 필요(규칙 · Functions 없음). 시험 `tests/payroll/pass-progress.test.js`, 화면 견본 "급여 집계 · 회원별".

## 2026-12-02 — 매출 인센: 이름만 쓴 줄 ↔ 명부에서 고른 줄이 짝을 못 짓던 것 (곽소형 · 김민정) (PR #331, 병합 · Functions · 웹 배포 완료)

- 배포(대표 지시): `functions:confirmSalesMonth` → 웹 `139160b` (version.json `mx60fbqq-139160b`). 같은 증상 김선자(11-11 · 전환 · 1,300,000원)도 이것으로 풀린다.

대표(캡처): 곽소형 강사 장부 김민정 -- 강사 "2026-11-24 · OT · 454,545원 · OT 10% 안 받음" 과 사무실 같은 줄이 "강사만 넣음" + "FC · 대표만 넣음" 으로 갈림, 어긋남 2.
- **원인**: 짝은 회원(clientId, 없으면 쓴 이름) · 구분 · 환불 달로 찾는다. 사무실은 명부에서 골랐고(앱 기록 "양도 · 이관" 이 붙음 = clientId 있음),
  강사는 담당 목록에 없는 회원이라 이름을 쳐 넣었다(clientId 없음). 화면 이름에 "· 담당 · 뒷자리" 꼬리표가 없었으니 명부의 김민정은 한 명 -- 동명이인 아님.
  그래서 결제일 · 구분 · 금액이 같아도 영영 짝이 안 됐다. 사무실 줄을 고쳐도 소용없었음.
- **고침** (`functions/shared/sales-incentive.mjs` `pairSalesEntries(entries, { nameOf })` 4번): 짝이 없으면 **회원 이름이 같은** 줄(구분 · 환불 달 같음)과 짝짓는다.
  한쪽이 이름만이면 같은 회원(→ 나머지 같으면 "두 쪽이 같음"). 둘 다 명부의 다른 기록이면 짝은 짓되 "회원 (같은 이름 · 다른 기록)" 다름 -- 11-30 김민서 건처럼 동명이인일 수 있어서.
  화면(sales-board `salesBoardRows` nameOfClient) · 서버 확정(`confirmSalesMonth` 가 줄이 가리키는 clients 이름을 트랜잭션에서 읽음) 둘 다.
- **Functions 배포(`confirmSalesMonth`)와 웹 배포가 같이 있어야** 화면이 "같음" 이고 확정도 된다. 웹만 나가면 화면은 같음인데 확정 누르면 sides_differ.
- 남은 것: 강사가 담당 목록에 없는 회원을 왜 못 고르는지(양도 · 이관 회원의 instructorIds) 는 안 봄.
- 시험: `tests/payroll/sales-namesake.test.js`, `functions/tests/sales-confirm.test.js`.

## 2026-12-02 — 그룹 급여에 다른 지점 강사 · 강사 급여 계좌 · 급여 화면이 지난달부터 (PR #330, 병합 · 규칙 · Functions · 웹 배포 완료)

- **배포 (대표 지시)**: 규칙(운영본과 비교 -- 차이는 payAccounts 16줄뿐) → `functions:manageGroupPayroll` (config firebase.ai-gateway.json) → 웹 `bcaf0b1`
  (version.json `mx5z81mc-bcaf0b1`). 폰 로그인으로 배포하고 logout. 폰 앱은 다음 빌드.
- 대표 결정: 하루 대강 강사도 지금처럼 가입 → 등록 → 퇴사 처리. "급여만 받는 강사(계정 없음)" 는 만들지 않음.

대표(카톡 지은매니저 캡처): "노난영 강사가 반송 · 대원 두 군데서 수업하는데 그룹수업 입력칸이 반송점밖에 없음, 여러 군데서 대강 뛰는 강사가 많음",
"강사별로 어느 계좌에 이체해야 하는지 은행명 · 계좌번호를 급여 집계에", "급여 집계 · 그룹수업에 들어갈 때마다 12월이 떠서 헷갈림, 11월을 계속 봐야 함".

- **그룹 급여 -- 다른 지점 강사**: 강사 소속(회원 보기 · 일정 범위)은 그대로 하나. 그룹 급여 칸만 지점을 넘는다 (`src/features/schedule/group-payroll-people.js`).
  지점 칸 = 소속 강사 → 이 달 저장된 강사 → **지난달 이 지점에 저장된 강사(저절로)** → [다른 지점 강사 추가]로 고른 강사. 다른 지점 강사에는 "다른 지점 · 반송점" 꼬리표.
  한 달 안 쓰면 다음 달엔 안 나온다. 서버 `manageGroupPayroll`: 같은 센터 활성 강사면 저장 허용(전에는 소속 지점만), 그 달 금액(monthRates)은 센터 활성 강사 전부.
  **Functions 배포가 있어야 저장된다** -- 웹만 나가면 다른 지점 강사 저장이 `group_payroll_instructor` 로 거절.
- **급여 계좌**: `payAccounts/{강사 uid}` (은행 · 계좌번호(숫자와 -) · 예금주, 대표급만 읽고 씀, 지우기 대신 빈칸). 급여 집계 상세 맨 위 "이체 계좌" [계좌 적기/고치기],
  전 지점 합계 표에 "계좌" 칸, 명세 CSV 끝에 은행 · 계좌번호 · 예금주. 계좌번호는 진단 로그에 남기지 않음. **규칙 배포 필요**.
- **처음 여는 달** (`src/features/payroll/pay-month.js`): 15일까지는 지난달, 16일부터 이번 달. 화면에서 고른 달은 앱을 켜 둔 동안(sessionStorage) 급여 집계 ↔ 그룹수업이 함께 기억.
  달 아래 "11월분 · 12월 15일 지급" 줄 -- 이번 달이면 "(진행 중)".
- 확인: 규칙 에뮬레이터(계좌 시험 통과, Storage 3개는 전부터 실패), test:node, functions test, typecheck, 화면 견본 "급여 집계 · 계좌 · PC",
  그룹 급여는 서버를 흉내 내 브라우저로 그려 봄(12/2 → 11월, 지난달 노난영 저절로, 위진영 추가). 실계정 못 봄.
- **PC 웹 (대표 "웹에서 하는 게 편함")**: 그룹 급여 칸은 md(768px) 이상에서 강사 한 줄(이름 · 풀방 · 빈방 · 금액), Tab 으로 다음 칸 · Enter 저장. 폰은 그대로.
  고른 달은 localStorage 에 하루 -- 다른 탭 · 새로고침에도 같은 달, 다음 날은 날짜 규칙. 계좌 옆 [번호 복사](웹 뱅킹에 붙여 넣기, 막히면 clipboard_blocked).
- **두 지점에 다 나오는가** (대표 "같은 강사라도 다른 지점에서 수업하면 급여 집계에 두 지점에 다 나와야 함"): 계산은 이미 그렇게 한다 --
  개인 수업은 회원권의 지점, 그룹 수업은 입력한 지점으로 나뉘고(summarizeOrganizationPay), 지급은 전 지점 합계 한 줄. 안 나왔던 것은 그룹 수를 대원점에 넣을 칸이 없어서였다.
  시험 `tests/payroll/group-payroll.test.js` 로 고정.
- 배포 순서: 규칙 → Functions(`manageGroupPayroll`) → 웹.

## 2026-12-02 — 급여 집계: 지점 탭에서도 조정 · 강사별 확정 / 보류 버튼 (PR #329, 병합 · 규칙 · 웹 배포 완료)

대표: "급여조정이 지점별로 안 되고 전 지점 강사에서만 됨 -- 지점별로 나와서 조정해야 함. 확정된 강사는 확정 버튼, 보류 버튼도".

- **지점 조정**: PC 지점 탭 · 폰 지점 묶음에서 강사를 열면 명세 + "○○점 조정" 칸이 나온다. 거기서 넣은 조정은 `payAdjustments.locationId` 를 단다.
  급여는 사람에게 한 번 나가므로 명세 합계(세전 · 실수령)는 전 지점 그대로 -- 지점은 꼬리표("조정 · 센텀점 · 사유"). 지점 표에 "지점 조정" 칸.
  전 지점 합계에서 넣으면 예전처럼 지점 없음. 서버 확정(closePayMonth)은 손대지 않음(조정 금액을 그대로 더함).
- **강사별 확정 · 보류**: 새 컬렉션 `payReviews/{YYYY-MM}_{강사}` (대표급만 · 확정된 달은 잠김). 상세 위 [확정] [보류(사유 선택)] [풀기].
  확정 때 실수령을 남겨, 그 뒤 숫자가 바뀌면 "확정 뒤 바뀜". 표에 "정산" 칸, 확정 줄에 "확정 N · 보류 N · 미확인 N".
  **달 전체 [급여 확정]을 막지는 않는다** -- 보류 · 미확인이 있으면 누르기 전에 경고만. 보류 강사를 이번 달 지급에서 빼는 것은 안 함(서버 확정 로직 변경 필요 -- 원하면 따로).
- 코드: `src/features/payroll/pay-review.js`, 저장소 `listPayReviews` · `savePayReview`, App.jsx `PayReviewBar` · PayrollSummary.
- **배포 (대표 지시)**: 웹 `97a5b91` (version.json `mx5w1pp1-97a5b91`) → 규칙 (ruleset 5d3315ba…). 규칙 배포 전 운영 규칙과 main 을 비교 -- 차이는 이 PR 뿐이었다.
  클라우드 세션에서 `firebase login --no-localhost`(대표가 폰으로 로그인) 로 배포하고 끝나서 logout. 세션 네트워크는 대표가 전체 허용으로 바꿈.
- (배포 전 메모) 규칙 배포가 있어야 동작한다 (`firestore.foundation.rules`: payAdjustments 에 locationId 허용, payReviews 신설). 웹만 나가면 지점 조정 · 확정/보류 저장이 permission-denied 로 실패(화면에 코드).
- 확인: 규칙 에뮬레이터(새 시험 2개 통과, Storage 시험 4개는 이 컨테이너에서 변경 전에도 실패), test:node, eslint, typecheck, 화면 견본 2개(PC 1366 · 폰 390, 가로 넘침 0). 실계정 못 봄.

## 2026-12-01 — 강사 iOS 1.1.66 이 iOS 27 폰에서 켜자마자 꺼짐 → 1.1.67 (Xcode 26.6 고정)

충돌 기록(.ips): `EXC_BREAKPOINT` at `_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption_block_invoke`, 메인 스레드,
`DTAppStoreToolsBuild 27B52`. Codemagic `xcode: latest` 가 27.2(27B52)로 바뀐 뒤 빌드한 1.1.66 은 iOS 27 SDK 로 링크됐고,
iOS 27 은 UIScene 생명주기를 쓰지 않는 앱을 시작할 때 멈춘다. 이 앱(강사 · 보니따)은 SceneDelegate · UIApplicationSceneManifest 가 없다.
"데이터 있는 강사만" 은 우연 -- iOS 27 폰이면 다 꺼진다. 우리 코드 변경과는 무관했다 (수업기록 이관 · 푸시 의심은 틀렸음).

- release/1-1-67 (강사 1.1.67 · versionCode 90 · 보니따 1.1.10): 1.1.66 그대로 + codemagic iOS 두 워크플로 `xcode: 26.6`.
- main 에도 같은 고정 + `tests/meta/codemagic-xcode-pin.test.js` (SceneManifest 없이 27 이상이면 실패).
- 남은 일: SceneDelegate 도입(Capacitor 8 안내대로) 후 실기기 확인 → 그때 고정을 푼다. 보니따 1.1.9 iOS 도 27 SDK 면 같은 문제.

## 2026-12-01 — 그룹 급여 풀방금액은 그 달 말일 기준 (PR, 병합 · 배포)

대표: 풀방금액이 오른 강사의 11월 그룹 수를 12월 1일에 넣으면 12월(새) 금액이 박혔다. 그룹 급여는 수를 처음 저장하는
순간의 `fullRoomRate` 를 줄에 박고, 다시 저장해도 그 금액을 유지했다.

- `functions/shared/group-rate.mjs`: 그 달이 끝난 뒤(다음 달 1일 0시 KST) 처음 바뀐 `rateHistory` 기록이 있으면 그 "바뀌기 전" 금액이
  그 달 금액. 기록이 없으면 전처럼 (저장된 금액 → 지금 금액). 부원장 기록(newRate 없음)은 건너뛴다.
- 서버 `manageGroupPayroll`: 저장할 때 이 금액을 쓰고, 지점 조회(list)에 `monthRates` 를 함께 준다.
- 화면 `GroupPayrollAdmin`: 그 달 금액을 보여 주고, 다른 금액으로 박힌 줄은 경고 + 다시 저장 대상 -- FC 가 [저장하고 급여에 반영] 한 번이면 바로잡힘.
- 11월에 이미 급여 확정했다면 대표가 확정 되돌리기 → FC 저장 → 다시 확정.
- **서버 함수 배포가 있어야 동작한다** (`manageGroupPayroll`). 웹만 나가면 화면은 예전처럼 보인다(monthRates 없음 → 전 방식).
- 테스트 `tests/payroll/group-rate-by-month.test.js`, `functions/tests/group-payroll.test.js`.

## 2026-11-30 — 매출 인센 동명이인: FC 가 고른 김민서가 강사 김민서와 다른 사람이 되던 것 (PR, 병합 · 배포)

양산 FC: 김지나 강사 김민서 줄이 결제일 · 구분 · 금액 · OT 가 다 같은데 "강사만 넣음" · "FC 만 넣음" 으로 갈렸다.
두 장부는 이름이 아니라 clientId 로 짝을 맞춘다. 강사는 담당 회원만 보지만 FC 는 센터 전체 명부(김민서 3명)를 보고,
입력칸은 이름이 같으면 목록의 첫 사람으로 붙였다 -- 셋이 모두 "김민서" 로만 보여 고를 수도 없었다.

- `sales-board.js` `clientChoicesFor` · `resolveClientChoice`: 같은 이름이 둘 이상이면 "김민서 · 김지나 담당 · 뒷자리 4444" 로 따로 보이고,
  그 강사 담당 회원을 앞에 둔다. 이름만 쓰면 담당 회원이 하나일 때만 그 사람, 아니면 저장을 막고 "같은 이름 N명 -- 목록에서 골라 주세요".
- FC 대조 줄의 회원 이름에도 같은 꼬리표가 붙는다 -- 두 쪽 김민서가 다른 사람이면 화면에서 보인다.
- 이미 넣은 사무실 줄은 저절로 안 고쳐진다. FC 가 [사무실 줄 고치기] 에서 회원을 다시 고르면 "두 쪽이 같음".
- 테스트 `tests/payroll/sales-namesake.test.js`.

## 2026-11-30 — release/1-1-66 (강사 1.1.66 · versionCode 89 · 보니따 1.1.9) — Codemagic · 스토어는 대표

- 대표: "1.1.66 으로 다시". release/1-1-65(만들기만 하고 Codemagic 안 누름) + main 29b8f2c(#322 보니따 카카오톡 문의 · #323 FC 장부 직접 입력 ·
  #324 매출 인센 입력칸). 커밋 24ed610. **1.1.65 는 건너뛴다** -- 1.1.66 이 전부 담는다
- **이 빌드가 꼭 필요한 이유**: 수업기록 동의 조건 제거(#318)가 웹에만 있어, 지금 폰(1.1.64)에서 쓴 기록은 서버로 안 올라간다 --
  신수진 강사 "폰에서는 PC 것도 다 보이는데 PC 에서는 PC 것만". 새 앱이 깔리면 이관 v2 가 폰에만 있던 지난 기록도 올린다
- 확인: test:android-release · build · build:member · cap sync android/ios · validate_release_source.py · gradlew assembleDebug. 실기기 못 봄.
  cap sync 가 바꾼 생성 파일 3개(node_modules 연결 경로)는 되돌림
- Codemagic(대표): ios-testflight · instructor-android-production · member-ios-testflight · member-android, 브랜치 release/1-1-66

## 2026-11-30 — 강사 매출 인센 입력칸: 폰에서 누르면 화면이 확대되던 것 (PR, 병합 · 배포)

- 대표: "강사가 매출 인센 입력하는 칸이 불편하다, PC 로 하는 게 편하다고 함 -- 실제로 불편한지 확인" (월말)
- **실측(375px, 화면 견본 '매출 인센 · 강사 · 예전 메모 고치기')**: 입력칸 글자 13px(TYPE.caption) · 높이 40px, 구분 칩 36px, 체크박스 13px.
  index.html viewport 에 maximum-scale 이 없어 **아이폰은 16px 미만 칸을 누르면 화면을 저절로 확대**하고 그대로 남는다 -- 실제로 불편한 것이 맞다.
  "실제로 받은 금액 (현금가)" 가 두 줄로 접혀 결제일 칸과 높이가 어긋났다. 가로 넘침은 없었음
- 고침(SalesEntryEditor 하나): 칸 TYPE.title(17px) · 44px, 칩 · OT · 저장/취소 44px 이상, 체크박스 20px, "받은 금액 (현금가)" 로 줄여 한 줄
- 다시 잼: 16px 미만 칸 0 · 44px 미만 버튼 0 · 가로 넘침 0. 실기기 못 봄
- **남은 것**: 앱의 다른 입력칸도 대부분 13px 이다(같은 확대가 일어남) -- 이번엔 매출 인센만. 전체를 바꾸려면 index.css 에서 input 최소 16px 이 한 번에 되지만 화면이 많이 바뀌어 따로 확인 필요

## 2026-11-30 — FC 매출 인센 장부: "앱 기록에서 넣기" 없앰, 강사와 같은 칸에 직접 입력 (PR, 병합 · 배포 전)

- 대표(캡처 2장): "FC 가 매출 인센 입력하는 장부에서 앱에서 가지고 오면 안 되고, 강사가 입력한 걸 FC 도 똑같이 입력하게끔"
- 예전: FC 사무실 장부에 "앱 기록에서 사무실 장부로 넣기" 목록 → [넣기] 를 누르면 회원 · 결제일 · 금액이 채워진 칸("앱 발급 기록에서 가져옴").
  두 장부를 따로 쳐서 서로 확인하는 것이 목적인데 앱이 채워 주면 그 확인이 사라진다
- 고침(SalesBoardScreen 상세): 그 목록 · [넣기] 를 뺌. FC 도 강사와 같은 버튼 "+ 개인 매출 추가" · "+ 그룹 회원 매출 추가" → 같은 빈 입력칸(SalesEntryEditor).
  각 줄 아래 "앱 기록: …" 참고 한 줄은 그대로. **강사 쪽 "앱이 찾은 이번 달 내 담당 결제" 안내는 그대로**(대표 말은 FC 쪽).
  이미 앱 기록에서 넣은 사무실 줄은 그대로 남는다(고치기 · 지우기 가능)
- 확인: test:node · eslint src · typecheck · 화면 견본(매출 인센 · FC · PC). 실계정 못 봄
- 반영: 강사 웹 배포로 PC 바로, 폰은 다음 빌드
## 2026-11-30 — 보니따 로그인: 문자가 안 오거나 멈추면 "카카오톡으로 문의하기" 가 저절로 (PR, 병합 · 배포 전)

- 대표: "문자가 오지 않거나 다음 화면이 넘어가지 않으면 자동으로 내가 임의로 연결할 수 있게 연락할 수 있게 -- 카카오톡으로 문의하기"
- 계기: 아이폰 회원 -- 인증 누르면 보안 확인 창(firebaseapp.com/__/auth/handler)이 하얗게 멈춤, 그 뒤 "인증 문자가 계속 안 옴". 보니따는 문자 인증뿐이라 회원이 할 것이 없었다
- 고침(`member/src/login-help.js`, 로그인 화면 SignIn): 아래면 로그인 카드 밑에 도움 카드가 저절로 뜬다 --
  보내기를 누르고 20초 답 없음(send_stuck) · 보냈는데 60초 지나도 확인 못 함(no_sms) · 보내기/확인 실패(failed, 원본 코드).
  [카카오톡으로 문의하기] = 마이페이지 "의견 보내기" 와 같은 센터 오픈채팅(open.kakao.com/o/sBfqlBTh, 테스트가 같은지 봄), 링크에 회원 정보 없음.
  "문의 코드 no_sms · 1.1.8 · ios -- 이 화면을 캡처해 함께 보내 주세요". 진단 `login_help_shown` · `login_help_opened`
- **센터가 받은 뒤 대신 연결하는 법**: Firebase 콘솔 → Authentication → 로그인 방법 → 전화 → 테스트용 전화번호에 그 번호 + 6자리 → 회원이 그 6자리 입력 →
  로그인되면 지운다(지워도 그 폰 로그인 유지). 아이폰 보안 확인 창이 멈추는 경우엔 이것으로도 안 될 수 있다(확인 못 함)
- 확인: test:node · typecheck · eslint member · build:member. 화면은 못 봄 -- 개발 서버가 운영 로그인 서버에 붙어 있어 보내기를 눌러 보지 않음
- 반영: 회원 웹 배포로 웹 바로, 보니따 앱은 다음 빌드(release/1-1-65 에 합치면 보니따 1.1.8)

## 2026-11-30 — release/1-1-65 (강사 1.1.65 · versionCode 88 · 보니따 1.1.8) — Codemagic · 스토어는 대표

- 대표: "병합 웹배포해 주고 앱 빌드까지". release/1-1-64 + main c784c84 (#313 보니따 지운 회원 재연결 · #315 설치 현황 캡처용 · #318 차감 달력 ·
  회원별 차감 · 수업기록 동의 조건 제거 · #320 갤럭시 내 급여 스크롤). 커밋 33186cb. 네이티브 설정 · 플러그인 1.1.64 와 같음
- 확인: test:android-release · build · build:member · cap sync android/ios · `gradlew assembleDebug` · `validate_release_source.py` 통과. 실기기 못 봄
- **Codemagic 은 시작하지 않음** -- 워크플로가 모두 스토어로 바로 올린다(ios-testflight · instructor-android-production(Play production 초안) ·
  member-ios-testflight · member-android). 브랜치 `release/1-1-65` 로 대표가 누른다
- 이 PC 에서 cap sync 하면 `android/capacitor.settings.gradle` · `capacitor.build.gradle` · `ios/App/CapApp-SPM/Package.swift` 에 node_modules
  연결 경로가 박힌다 -- 커밋하지 말고 되돌릴 것(이번에도 되돌림). 워크트리마다 `android/local.properties`(sdk.dir) 가 필요하다

## 2026-11-30 — 갤럭시: 내 급여 화면이 가운데를 밀면 안 내려감 (PR #320, 병합 · 강사 웹 배포 완료)

- 금요보고방(삼계 김지현 강사): "이번 달 급여 → 자세히 보기 → 급여 계산 내역 밑으로 스크롤이 안 내려감, 아이폰은 됨". 장유 팀장: "화면 가장자리를 밀면 됨"
- **원인(실측)**: 운영 화면이 내 급여(InstructorPayDetail)를 fill 없는 AppOverlay 에 담았다 -- 바깥 겹이 overflow-y-auto 로 스크롤하고,
  안쪽 `.pt-scroll` 은 높이가 내용만큼(1557/1557) 늘어나 스스로는 못 움직이는데 `overscroll-behavior: contain` 이라 움직임을 바깥으로 넘기지도 않음.
  안드로이드 크롬 웹뷰는 거기서 멈추고 아이폰은 넘긴다. 가장자리는 안쪽 상자 밖 여백이라 됐다. 미리보기(smoke) 쪽만 11-13(319aa80)에 fill 이 붙었고 운영 줄은 빠져 있었다
- 고침: 운영 줄에 `fill` (안쪽이 직접 스크롤, 1483/700 확인). 안전망: fill 없는 AppOverlay 에 `app-overlay-flow` → 그 안의 `.pt-scroll` 은 overscroll auto
- **전체 점검**: 화면 견본 309개(createAppScreenSmokeCases)를 390×760 으로 그려 "넘기지 않는 스크롤 상자가 다른 스크롤 상자 안에 있는 곳" 을 쟀다 -- 0곳.
  fill 없는 다른 오버레이(담당 변경 · 센터 회원 상세 · 출석 체크)는 안에 스크롤 상자가 없음. 견본에 없는 조합은 이 방법으로 못 잡는다
- 실제 갤럭시 터치로는 못 봄(이 PC 브라우저는 마우스 휠). test:node · eslint · typecheck
- 반영: 11-30 대표 지시로 #320 병합(main c784c84) · `npm run deploy:web` 완료. 폰 앱은 release/1-1-65

## 2026-11-30 — 회원 상세에 "차감 달력" (PR #318, 병합 · 강사 웹 배포 완료)

- 계기: 양산 신수진 강사 -- 김혜숙 회원의 "수업 기록" 이 폰(11.23 · 11.10 · 11.03 · 11.02 · 10.26)과 PC(11.24 · 11.17 · 11.16×2 · 11.13)에서
  겹치는 날 없이 달라 "차감이 덜 됐다" 로 읽힘. 대표 화면의 원장에는 11월 9회가 모두 있었다 = **차감은 정상, 기록이 기기마다 나뉨**
- 원인(코드로 확인, 운영 데이터는 못 읽음): 회원 상세 "수업 기록" 은 그 기기의 member.notes 로 만든다. 다른 기기 기록이 보이려면
  `lessonRecordServer`(저장) · `lessonRecordServerRead`(읽기) 스위치에 더해 **회원 단위 동의(memberDataConsentGranted)** 가 있어야
  서버로 올라간다(App.jsx createRecordStore consentFor, 이관도 consentOf). 대표 말로는 스위치 둘 다 켜짐 → 남은 후보는 그 회원의 동의 꺼짐,
  또는 강사 폰 앱이 서버 읽기 이전 빌드. **확정 못 함** -- 다음에 그 회원 상세의 동의 표시와 강사 폰 버전을 볼 것
- 고침: 회원 상세(센터 회원)에 **차감 달력**(`src/features/members/DeductionCalendar.jsx`, 계산 `deduction-calendar.js`). 기기 기록이 아니라
  센터 회원권 원장(loadClientPassHistory, 규칙 ledger read = isCentreStaff)을 읽어 어느 기기에서 열어도 같다. deduct 이고 보정되지 않은 것만,
  날짜는 수업 시각(occurredAt) KST. 일요일 시작 · 달 넘기기 · "N회 차감" · 그 달 차감 목록. 차감됐지만 이 기기에 기록이 없는 날은 테두리만.
  못 읽으면 코드와 함께(진단 `deduction_calendar_failed` / `_partial`). "수업 기록" 위에 둔다. 강사 입력 없음
- 확인: test:node · eslint · typecheck. 화면은 견본(김혜숙 11월 원장 모양)으로 그려 봄. 실계정 못 봄
- **같은 PR 둘째 커밋 -- 수업기록 서버 저장에서 회원 동의 조건 뺌** (대표 11-30: "다 최신버전이고 수업기록 일치할 수 있게, 회원동의는 필요없이 그냥 진행").
  스위치 둘은 켜져 있고 폰도 최신이라 남은 원인은 동의. 빼는 곳: 실시간 저장(createRecordStore consentFor) · 이관 · 6시간 비교(consentOf).
  이관 상태 키를 `pilateacher_lesson_record_migration_v2_` 로 올려 **동의 없어 건너뛴 지난 기록을 한 번 더 올린다**(기록ID 가 내용 지문이라 중복 없음).
  각 기기가 그 강사 계정으로 앱을 열면 자기 기기의 기록을 올리고, 다른 기기는 회원 상세를 열 때(5분 간격) 받아 본다.
  **동의가 그대로 필요한 곳**: AI 요약 · 상담 소재 · 음성 AI 정리(서버가 OpenAI 로 보냄), 목표 · 주의사항 서버 사본. 규칙은 원래 동의를 보지 않아 규칙 배포 없음.
  동의 문구(MEMBER_DATA_CONSENT_SECTIONS)의 "수업기록 서버 보관" 설명은 그대로 -- 개인정보 처리방침과 맞는지는 대표가 확인할 것
- **셋째 커밋 -- 내 급여 › 회원별 차감** (대표: "강사가 회원별로 눌러서 확인, 누가 몇 번 했는지 한눈에"). 일정 탭 급여 카드 → 내 급여 화면,
  요약 아래. 그 달 내가 수업해 차감된 회원을 많은 순으로 한 줄씩(이름 · N회 · 날짜 "2 · 3 · 16(2)일"), 누르면 그 회원의 달력이 펼쳐짐.
  내 급여가 이미 읽는 원장(본인 차감, 보정 반영)을 그대로 써서 따로 읽지 않는다 = 급여 회차와 어긋날 수 없음. `MemberDeductionBoard` · `deductionsByMember`
- 반영: 11-30 대표 지시로 #318 병합(main 83e81b9) · `npm run deploy:web` 완료. 폰은 다음 빌드. 규칙 · Functions 배포 없음

## 2026-11-30 — 보니따 설치 현황: "캡처용 한 장" 보기 (PR #316, 병합 · 강사 웹 배포 완료)

- 대표: "보니따 앱 설치현황 → 연결 안함 에 누구 강사, 그 아래에 회원 리스트를 한번에 캡쳐해서 보일 수 있게" -- 단톡방에 스크린샷 한 장으로 공유
- 고침(`MemberAppStatus.jsx`): 보기 칸에 **캡처용 한 장** 을 추가(지점 · 강사별 / 캡처용 한 장 / 전체 목록). 접고 펴는 것 없이 지점 → 강사 이름 + 인원수
  → 그 아래 회원 이름을 줄바꿈으로 촘촘히. 머리 줄에 "보니따 앱 연결 안 함 회원 · 11.30 기준 · 모든 지점 · N명" 을 적어 사진만 봐도 알게
- 기존 "지점 · 강사별"(강사 카드 펼침)은 그대로 기본. 위의 숫자 칸(연결 안 함 등) · 지점 선택 · 이름 검색이 캡처용에도 그대로 걸린다
- 담당 강사가 둘인 회원은 두 강사 아래에 다 나온다(기존 묶음 규칙 그대로)
- 확인: test:node · 바뀐 파일 eslint. 화면은 견본 데이터(46명)로 그려 봄 -- 실데이터 · 로그인 화면은 못 봄.
  `npm run lint` 전체는 main 에 원래 있던 다른 테스트 파일 오류 35건으로 실패(이번 변경과 무관)
- 반영: 11-30 대표 지시로 #316 병합(main 6e0ace9) · `npm run deploy:web` 완료(pilateacher.web.app). 폰은 다음 빌드

## 2026-11-30 — 홀딩은 "이 날까지" 로 (#314 병합 · Functions · 강사 웹 배포됨, 앱은 다음 빌드)

- 대표(장유 카톡 캡처): 홀딩 요청은 회원이 원하는 날짜가 있다 -- "27년 2월까지", "27년 6월 30일까지". 날수 칸(N일 동안)으로는 받기 어렵다
- 고침: 만료일 변경 → 홀딩 에서 **끝나는 날**을 달력으로 고른다. 오늘부터 그 날까지 멈추고 **다음 날 0시(한국)** 에 다시 이용. 오늘도 멈춘 날로
  세어 그 날수만큼 만료일이 뒤로 간다(연장 아님 그대로). 오늘 ~ 1년 안만 고를 수 있음(HOLD_MAX_DAYS 365 그대로)
- 계산은 `functions/shared/pass-hold.mjs` `holdThrough` 하나 -- 화면과 서버가 같이 씀. 서버 `planPassHold` 가 `until` 을 받으면 그 날로,
  없으면 예전 days 길. 앱은 둘 다 보낸다 → **Functions 배포 전에도** 옛 서버가 days 로 처리(풀리는 시각이 최대 하루 안쪽 늦을 뿐). 새 오류 코드 `hold_until_invalid`
- 미래 날짜에 시작하는 홀딩(시작일 지정)은 안 함 -- 늘 오늘부터
- 확인: test:node · Functions 테스트 · eslint. 화면은 로그인이 필요해 직접 못 봄
- 배포(11-30 대표 지시): Functions managePassHold ✓ · 강사 웹 ✓ (2793665, 운영 번들에 새 문구 확인). 앱은 다음 빌드에 실림

## 2026-11-29 — 보니따 로그인 막힘: 지운 회원 쪽에 이어져 있던 계정이 영영 rejected (PR, 병합 · 배포 전)

- 장유 팀장 카톡 → 대표 "이유 확인해 줘": 회원이 보니따에 로그인이 안 되고 "연결하지 못했어요"류 화면, "필라티쳐에서 삭제된 회원 · 앞전에 수정 요청 했던 분"
- 서버 로그: linkMemberAccount 가 11-25 이후 한 번도 불리지 않음 -- 앱이 연결을 다시 묻지도 않고 멈춤
- **원인**: 11-19 같은 회원이 두 벌(client-delete.js 머리말의 그 회원) -- 보니따 계정은 빈 보관 회원에 이어져 있었고, 그것을 지우고 번호를
  쓰는 쪽 회원으로 옮겼다. 지울 때 removeLink 가 memberLinks 를 **rejected** 로 남겼는데, 보니따는 not_found · taken 만 다시 묻고 rejected 는
  다시 묻지 않는다(link-result.js RECHECK) → "연결하지 못했어요 (코드 rejected)" + [다시 시도] 를 맴돔. client-delete 주석의 "다시 로그인하면
  쓰는 쪽 회원을 찾는다" 는 사실이 아니었다. 회원권(10회)은 쓰는 쪽 회원에 그대로
- 고침:
  - 보니따 `RECHECK` 에 rejected (새 보니따 빌드부터)
  - 서버 `eligibleAfterUnlink`: 다시 물을 때 **대표가 직접 끊은(unlink) 회원 문서만** 빼고 잇는다. 이 뒤로는 연결 문서 `ownerUnlinkedClientIds`,
    그 전 것은 감사 기록(member_link_removed · targetId = 이 계정 · actorRole ≠ member). 지운 회원은 명부에 없고 번호를 바꾼 회원은 이 번호로 안 잡힘
  - **깔린 보니따(1.1.7)도 풀리게** `member-relink.js` `reopenRejectedLinks`: 회원 문서가 써질 때(rebuildMemberViewOnClientWrite) 그 번호의
    rejected 연결을 not_found 로 → 깔린 앱이 열 때 다시 묻는다(not_found 는 원래 다시 묻는 상태)
- **이 회원을 지금 푸는 법(배포 뒤)**: 대표 · FC 가 그 회원 정보를 한 번 저장(아무 칸이나) → 회원이 보니따를 다시 열면 이어짐
- 확인: test:node 4080 · Functions 491 · eslint. 실계정 못 봄
- 배포: Functions linkMemberAccount · unlinkMemberAccount · rebuildMemberViewOnClientWrite → 회원 웹 → 보니따 다음 빌드

## 2026-11-29 — 강제 업데이트: 강사 96 / 254 · 보니따 23 / 28 (대표 지시)

- 강사 앱: 대표가 더보기 → 앱 업데이트 · 운영 스위치에서 최신 = 최소 = 확정 차단 = **Android 96 · iOS 254** 로 저장(웹 칸 비움)
- 보니따: Play 1.1.7 = versionCode **23** (프로덕션 100%), iOS 1.1.7 = 빌드 **28**(TestFlight "제출 준비 완료" -- App Store 출시 전).
  Remote Config `member_android_min/latest_build` 21 → 23, `member_ios_min/latest_build` 26 → 28, `member_force_update_enabled` true 그대로.
  CLI 로 게시 -- 템플릿 버전 3(2026-11-29 11:03). 되돌리기: `npx firebase remoteconfig:rollback -v 2 --project pilateacher`
- iOS 는 App Store 에 1.1.7 이 나오기 전까지 막지 않는다(app-update.js: 스토어 버전 이름이 같으면 store_has_no_update). App Store 심사 제출은 대표
- 앱은 Remote Config 를 10분 간격으로 읽는다 -- 다음에 열 때부터 적용

## 2026-11-28 — #311 · #312 병합 · 배포 · release/1-1-64 (대표 지시)

- **#311** 강사 더보기 → 알림 설정(기본 켜짐) 병합 `f3b27ab`, **#312** 더보기 첫 진입 렉(레이더 미리 읽기 하나씩 · 쉬며) 병합 `7a0faa1`
- Functions: teacherPushSettings(set · enabled) · memberRequestToTeacher · memberLessonCondition · memberCancelLesson(끈 강사 존중) → 강사 웹 1221.
  회원 웹은 바뀐 것 없음
- **release/1-1-64** `9b1e566` = main 7a0faa1 + 버전(강사 1.1.64 · versionCode 87 · 보니따 1.1.7). src · functions · member 가 main 과 같음.
  Codemagic 4개 · 스토어는 대표. 1.1.63 은 건너뛰어도 됨(1.1.64 가 다 담음)
- 더보기 렉: PC 는 지금 바로, 폰은 1.1.64 부터. 다시 말하면 더보기 → 진단 `renewal_radar_loaded` ms 로 확인

## 2026-11-28 — #310 병합 · 회원 웹 배포 · 강사 안드로이드 푸시가 안 옴 (조사 중)

- #310(보니따 로딩 동그라미 · 몸 상태 보낸 뒤 창 닫힘) 병합 `54fc10e` → 회원 웹 배포. 강사 웹은 바뀐 것 없음. 보니따 앱은 다음 빌드부터
- 대표: "안드로이드 푸시 알림이 안 오는데 스위치는 켰음". 서버 로그:
  - memberLessonCondition 15:59 KST 불편한 곳 2건 -- `push: off` (그 시각 스위치 꺼짐이거나 listed 에 그 강사가 없음)
  - **teacherPushSettings 가 11-07 이후 한 번도 불리지 않음** -- 강사 기기 등록이 없다 → 스위치를 켜도 no_device
  - 요청 두 종류는 오늘 04:02 · 04:05 에 이미 한 번씩 -- 같은 날 다시 누르면 duplicate(푸시 없음)
- 대표에게 확인 요청: 강사 폰 앱 버전 1.1.63 인지(Play 반영 전이면 등록 코드 없음), 알림 허용, 더보기 → 진단의 `teacher_push_register` 줄

## 2026-11-28 — #308 · #309 병합 · 배포, release/1-1-63 (대표 지시)

- **#308** (강사 알림함을 모든 강사에게 · 새 알림 토스트 · 요청 문구) 병합 `d1bfcc4` → Functions `memberRequestToTeacher` → 강사 웹 1207 → 회원 웹.
  release/1-1-62 에도 합침(865f138)
- **#309** (강사 폰 푸시) 병합 `23a1eeb` → Functions `memberRequestToTeacher` · `memberLessonCondition` → 강사 웹 1213(대표 설정 "강사 푸시 알림" 스위치) → 회원 웹
- 대표가 애플 App ID Push 켬 + Firebase 강사 iOS 앱에 APNs 키(개발 · 프로덕션) 올림 → iOS 도 1.1.63 에 넣음
- **앱 빌드 `release/1-1-63`**(061c31f, main 23a1eeb 포함): 강사 1.1.63 · versionCode 86 · 보니따 1.1.6. iOS · 안드로이드 includePlugins 에 messaging(12개).
  로컬: build · cap sync android · gradlew assembleDebug · validate_release_source.py 통과. **1.1.62 는 건너뛰어도 된다**
- **남은 것(대표)**: Codemagic `release/1-1-63` 4개(강사 iOS · 안드로이드, 보니따 iOS · 안드로이드) · 스토어 업로드 · 깔린 뒤 "강사 푸시 알림" 스위치 켜기
  (고른 계정만으로 먼저 시험 가능). 강사 iOS 서명이 깨지면 Codemagic iOS 프로필 새로 가져오기
- 실기기 푸시 수신은 아직 아무도 못 봄 -- 1.1.63 깔린 강사 폰으로 보니따에서 [오늘 수업 내용 요청하기] 눌러 확인할 것
  (서버 로그 `member_request_done` 의 push 값: sent · off · no_device · failed)

## 2026-11-28 — #307 병합 · 배포 · release/1-1-62 에 합침 (대표 "순서대로 배포 병합해 주고 앱 빌드까지")

- **병합** #307 → main `a158423`. main 에서 규칙 505 · Functions 478 다시 통과
- **배포 순서대로**: 색인(lessonConditions.expireAt TTL, `--only firestore:indexes --config firebase.foundation.json`) →
  규칙(`--only firestore:rules`, memberNotices · lessonConditions · memberConsents) →
  Functions 9개(`--config firebase.ai-gateway.json`): memberRequestToTeacher · memberLessonCondition(새로), sendMemberLessonReminders(30분 전 문구),
  rebuildMemberViews · verifyMemberViews · rebuildMemberViewOn{Pass,Client,LessonNote,Lesson}Write → 강사 웹(빌드 1205) → 회원 웹(pilateacher-member.web.app)
- 강사 웹 첫 시도는 빌드가 끝난 뒤 Windows libuv 종료 오류(`UV_HANDLE_CLOSING`, 3221226505)로 멈춤 -- 코드 문제 아님, 다시 돌려 배포됨
- **못 한 것: 투영 일괄 다시 만들기(`rebuildMemberViews`)** -- 대표 계정 callable 이고 화면 버튼이 없다(`fbRebuildMemberViews` 는 어디에도 안 이어짐).
  그래서 디오사 30/50분 칸(diosaGrade)은 그 회원의 회원권 · 회원 · 수업이 바뀔 때(차감 · 발급 등) 트리거가 다시 만들면서 채워진다. 그 전까지는 "디오사 프로그램"
- **앱 빌드 브랜치 `release/1-1-62`** 에 main a158423 합침(d580112) + **보니따 VIP 1.1.6**(c2c415c). 강사 1.1.62 · versionCode 85 그대로.
  test:android-release 11 · build · build:member 통과. 네이티브 설정 · 의존성 변화 없음
- **Codemagic 시작 · 스토어 업로드는 대표**: 강사(iOS TestFlight · Android) · 보니따(member-ios-testflight · member-android) 모두 `release/1-1-62`.
  로컬 AAB 는 만들지 않음 -- 스토어 번호는 Codemagic 이 Play 최대값 위로 잡아 왔고, 정책 파일의 lastPublishedVersionCode(55)는 오래돼 겹침을 못 막음.
  1.1.62 를 이미 Codemagic 으로 시작했다면 다시 시작해야 #307 강사 화면(공지 쓰는 화면 · 수업 전 몸 상태)이 들어감
- 깔린 보니따 1.1.5 는 1.1.6 이 깔리기 전까지 새 화면이 안 보임(30분 전 알림 문구는 서버라 바로 바뀜 -- 옛 앱은 눌러도 홈으로)

## 2026-11-28 — release/1-1-62 (빌드 시작 · 스토어 업로드는 대표) -- 뒤에 #307 합침, 아래 배포 기록 참고

- 대표: "1.1.62 빌드 만들기". release/1-1-61 + main b2d6325(#272 ~ #305) + 버전: 강사 1.1.62 · versionCode 85 · iOS MARKETING_VERSION 1.1.62 ·
  허용 브랜치 추가 (7c17d67). 병합 충돌 0. 네이티브 설정 · 의존성 변화 없음 -- 웹 코드만 (capacitor.config 의 includePlugins 는 릴리스 쪽 그대로)
- 들어간 것: 11-22 이후 앱 화면 변경 전부 -- PT 발급 플로우 칸(#291, 게이트 켜기 전 필요) · 발급 막힘 이유(#293) · 출석 버튼 늘 펼침(#296) ·
  발급 대기 1~3단계 화면(#297 · #298 · #300) · **서비스 수업료 새 금액(#302, 폰 확정도 이 빌드부터)** · 차수 칸 없앰(#304) · 일정 삭제 · 다음 주 등록 · 일정 색상(#305)
- test:android-release 11 · npm run build(typecheck · 테스트 포함) 0 fail
- Codemagic 시작 · 스토어 업로드 · 게시 뒤 `lastPublishedVersionCode` 갱신은 대표. 깔린 뒤 settlement 최소 빌드를 올릴지도 대표 결정(#302 금액 섞임)

## 2026-11-28 — 더보기 처음 들어갈 때 렉: 레이더 미리 읽기를 하나씩 · 쉬며 (PR, 병합 · 배포 전)

- 대표: "더보기 들어가면 렉 · 버벅임이 심해짐" → 폰 · PC 둘 다, **앱을 켜고 처음 들어갈 때**
- 확인: 더보기 첫 화면 그리기는 5~20ms 로 오늘 아침과 같음(SSR 측정, 견본 데이터). 들어갈 때 하는 무거운 일은 대표 · 총괄의 재등록 레이더
  미리 읽기 하나 -- 일곱 가지(회원 1,097 · 회원권 1,387 · 8주 차감 · 45일 일지 · 후보 589 · 강사 · 지점) + 비포애프터 집계를 **한꺼번에** 읽어
  수천 건을 한 번에 푼다. #294 로 "앱 연 뒤 한 번" 이 됐지만 그 한 번이 더보기 첫 진입과 겹쳤다(오늘은 배포가 잦아 웹을 자주 새로 염)
- 고침(`startRadarLoad` · `prefetchRenewalRadar`): 미리 읽기는 더보기가 열리고 1.5초 뒤 한가할 때 시작, **하나씩 · 사이사이 requestIdleCallback**(gentle).
  그 사이 레이더 화면을 열면 남은 것은 쉬지 않고(hurry). 화면이 직접 부를 때는 예전처럼 한꺼번에. 읽는 것 · 결과는 같음.
  걸린 시간을 진단에 `renewal_radar_loaded {stage: prefetch|screen, ms}` 로 남김
- 실기기 · 실데이터로는 못 봄 -- 대표가 다시 렉을 말하면 더보기 → 진단의 이 줄로 확인
- 반영: 강사 웹 배포로 PC 바로, 폰은 release/1-1-64 에 합침

## 2026-11-28 — 강사 더보기 → 알림 설정 (켜기 · 끄기, 기본 켜짐) · release/1-1-64 (PR, 병합 · 배포 전)

- 대표: 안드로이드 푸시가 이제 옴. "권한 설정을 강사가 더보기에서 알림 설정 켜기 끄기로, 기본은 켜는 걸로, 64 브랜치로 새로"
- 서버: `teacherPushSettings` 에 action "set" {enabled} → `teacherPush/{uid}.enabled`. get 이 {devices, enabled} 를 돌려줌. 칸이 없으면 켜짐(기본).
  끈 강사에게는 `pushToTeacher` 가 `muted`, 회원 취소 푸시(teacher-cancel-push)는 `off · teacher_muted`. 알림함 · 앱 안 토스트는 그대로
- 강사 앱: 더보기 → 내 설정 → **알림 설정**(센터 소속이면 누구나). 스위치 하나 "회원 알림 받기" + 상태 한 줄(꺼짐 · 웹 · 폰 등록됨 · 폰 미등록 안내).
  계정마다(폰마다 아님). 폰 OS 권한은 바꾸지 않고 안내만
- 확인: test:node 4077 · Functions 485 · typecheck · eslint · 화면 테스트 3. 실기기 못 봄
- 배포(대표 지시 뒤): Functions teacherPushSettings · memberRequestToTeacher · memberLessonCondition · memberCancelLesson → 강사 웹 → 앱 1.1.64
- **release/1-1-64** (c03a47b): release/1-1-63 + main 54fc10e(#310) + 이 브랜치(병합 전). 강사 1.1.64 · versionCode 87 · 보니따 1.1.7. 플러그인 12개 그대로.
  test:android-release · build · build:member 통과. Codemagic · 스토어는 대표. 서버(이 PR)가 배포돼야 끄기가 실제로 먹힌다
- 대표 "더보기 들어가면 렉 · 버벅임이 심해짐": 더보기 첫 화면 그리기는 5~20ms 로 오늘 아침(b2d6325)과 같음(SSR 측정) -- 오늘 코드가 그리기를
  무겁게 한 것은 아님. 의심: 대표 계정의 재등록 레이더 미리 읽기(prefetchRenewalRadar, #294 이후 앱 연 뒤 한 번) 같은 들어갈 때의 읽기. 기기 · 계정 · 처음만/매번 확인 대기

## 2026-11-28 — 보니따: 기다리는 곳은 모두 로딩 동그라미 · 몸 상태 보낸 뒤 창 저절로 닫힘 (PR, 병합 · 배포 전)

- 대표: "내 몸 상태 전하기 -- 로딩은 동그라미가 돌아가는 버퍼링으로, 보내고 난 뒤 자동으로 창 꺼지게 부드럽게",
  "전체적으로 로딩 동그라미 느낌으로 기다려야 하는 것들 다 바꿔 줘"
- `member/src/spinner.jsx` `Spinner` -- 도는 링(0.8초), 글자는 화면 읽기 프로그램에만(.sr-only). 버튼 안은 작게(inline), 화면은 크게.
  동작 줄이기 기기는 돌지 않고 천천히 숨 쉼(기다린다는 것은 보이게)
- 바꾼 자리 11곳: 첫 화면 잠시만요 · 회원권 준비 중 · 비포애프터 확인(둘) · 몸 상태 칸 준비 · 전송 · 별점 보내기 · 수업 취소 확인 · 취소하기 ·
  선생님께 요청 · 인증번호 보내기 · 다시 보내기 · 인증 확인 · 계정 지우기 · 업데이트 열기
- 몸 상태: 보내면 초록 체크가 그려지며 "선생님께 전했어요" → 1.2초 뒤(`CONDITION_CLOSE_DELAY_MS`) 수업 창이 아래로 미끄러지며 닫힘(useMotionClose)
- 확인: test:node 4073 · typecheck · eslint · 보니따 빌드. 실기기 못 봄. 회원 웹 배포로 바로, 보니따 앱은 다음 빌드(1.1.6 다음)부터

## 2026-11-28 — 강사 폰 푸시 (회원 요청 · 수업 전 몸 상태) · release/1-1-63 (PR, 병합 · 배포 전)

- 대표: "강사에게 푸시 알림으로 -- 앱에서 눈에 잘 안 띔" → "가"(진행), "새로운 빌드로 1-1-63"
- 서버 `functions/src/teacher-push.js` `pushToTeacher`: 알림함에 쓴 **뒤** 한 번. 스위치 `runtimeConfig/teacherPush`(off · all · listed),
  토큰 `teacherPush/{uid}`, 한 번만 `notificationSends/teacher_{inboxId}_{uid}`, 죽은 토큰 지움, 던지지 않음. 안드로이드 채널 `teacher_alerts`.
  memberRequestToTeacher(담당 강사마다) · memberLessonCondition(불편한 곳)이 부름. 문구에 이름 · 부위 · 메모 없음. 회원 취소 푸시는 예전 그대로(teacher-cancel-push.js)
- 강사 앱 `src/features/notifications/teacher-push-client.js`: 폰 앱 · 센터 소속이면 열 때 한 번 권한 묻고 토큰을 `teacherPushSettings` 로.
  보니따 `registerDevice` 를 그대로 쓰고 채널만 다름(`channel` 인자 추가, 보니따는 기본값 그대로). **플러그인이 안 실린 빌드는 묻지 않음**(isPluginAvailable)
- 운영 스위치: 더보기 → 대표 설정 → **"강사 푸시 알림"** (끔 · 전체 · 고른 계정만). 기본 꺼짐 -- 켜는 것은 대표
- **1.1.63 = 안드로이드만 푸시**. 릴리스 includePlugins 에 `@capacitor-firebase/messaging` 을 더함(1.1.47 에 강사 앱에서 뺐던 것).
  **iOS 는 이번에 안 넣음** -- aps-environment entitlement 를 넣으면 애플 App ID(com.pilateacher.app)에 Push 기능이 켜져 있지 않을 때
  Codemagic 프로필 생성 · 서명이 깨진다. iOS 는 대표가 ① Apple Developer → Identifiers → com.pilateacher.app → Push Notifications 켜기
  ② Firebase 콘솔 → 프로젝트 설정 → 클라우드 메시징 → 강사 iOS 앱에 APNs 키 올리기(보니따와 같은 키 가능) 뒤 다음 빌드에서
  (entitlement · AppDelegate 토큰 전달 · iOS includePlugins). iOS 강사는 그동안 앱 안 토스트 · 진한 알림 띠로 봄
- 확인: test:node 4067 · Functions 482 · typecheck · eslint(새 오류 0). 실기기 푸시 수신 못 봄
- 배포(대표 지시 뒤): Functions `memberRequestToTeacher` · `memberLessonCondition` → 강사 웹(스위치 화면) → 강사 앱 1.1.63 → 스위치 켜기
- **release/1-1-63** (4e77a1b): release/1-1-62(보니따 1.1.6 포함) + 이 브랜치(병합 전) · 강사 1.1.63 · versionCode 86. `android.includePlugins` 로 안드로이드에만
  messaging(12개), iOS 11개 그대로. 로컬에서 build · cap sync android · `gradlew assembleDebug` 통과(Java 는 Android Studio jbr, sdk.dir 은 local.properties).
  Codemagic 시작 · 스토어 업로드는 대표. **1.1.62 는 건너뛰어도 된다** -- 1.1.63 이 1.1.62 를 전부 담는다
- **같은 날 iOS 도 넣음**: 대표가 애플 App ID(com.pilateacher.app) Push 켬 + Firebase 강사 iOS 앱에 APNs 키 Q57DQF8W85(개발 · 프로덕션, 팀 7ADRYNV3B4).
  App.entitlements aps-environment(development -- 배포 서명에서 production 으로 바뀜, 보니따와 같음) · AppDelegate APNs 토큰 전달 ·
  `TEACHER_PUSH_PLATFORMS` 에 ios. release/1-1-63(4c25ca1)은 최상위 includePlugins 에 messaging(iOS · 안드로이드 12개), validate_release_source.py 통과.
  **iOS 서명이 Codemagic 에서 깨지면**: Push 를 켜기 전에 만든 프로필이 무효가 된 것 -- Codemagic 팀 설정 → 코드 서명 → iOS 프로필을 새로 가져오기

## 2026-11-28 — 강사 알림함을 모든 강사에게 · 요청 문구 · 새 알림 띄우기 (PR, 병합 · 배포 전)

- 대표: "피드백 요청하기가 강사 앱에서 알림이 안 옴", "오늘 수업 내용 요청하기 · 최근 비포애프터 요청하기로", "강사에게 푸시로 -- 앱에서 눈에 잘 안 띔"
- 서버 기록: 04:02 피드백 · 04:05 비포애프터 요청 둘 다 `status: sent, instructors: 1` -- 알림함 문서는 만들어졌다
- **원인**: 강사 앱 `inboxOn` 이 회원 앱 취소 시범 강사(`memberCancelEnabledFor`) · 대표 · 총괄만 알림함을 들었다. 일반 강사에게는 요청 · 몸 상태
  알림이 서버에 있어도 안 보였다 → 센터 소속이면 모두 듣는다(규칙은 본인 것만, 그대로)
- 새 알림이 오면 어느 탭이든 토스트 "🔔 [오늘 수업 내용 요청] 김하나 회원 · 일정 탭에서 보기"(처음 읽은 목록은 안 띄움). 일정 탭 알림 띠는
  안 읽은 것이 있으면 진한 색(오류는 예전 옅은 띠)
- 문구: 보니따 버튼 "오늘 수업 내용 요청하기" · "최근 비포애프터 요청하기", 강사 알림 "[오늘 수업 내용 요청]" · "[최근 비포애프터 요청]".
  kind 값(member_request_feedback · …_before_after)은 그대로
- **강사 폰 푸시는 아직 아님**: 서버 등록 통로(teacherPushSettings · teacherPush/{uid})는 있으나 강사 앱이 기기 토큰을 등록하지 않고,
  iOS 는 aps-environment · AppDelegate 전달이 없고, 애플 App ID 푸시 기능 · Firebase APNs 키가 필요(대표 콘솔). 대표 결정 대기
- 반영: 강사 웹 배포로 PC 는 바로, 폰은 강사 앱 다음 빌드(release/1-1-62 에 합치면 1.1.62). 보니따 문구는 회원 웹 · 보니따 1.1.6, 서버 문구는 Functions

## 2026-11-28 — 보니따: 수업 전 몸 상태를 담당 강사에게 · 오늘 작업 움직임 다듬기 (#307 에 더함, PR · 배포 전)

- 대표: "보니따에 이번 주 수업 컨디션 미리 강사에게 전달하기 -- 강사님에게 내 몸 상태를 미리 전달해 주세요. 어디에 넣으면 좋을지,
  수업 30분 전 알림?" → 추천안 승인. 결정: **1. 추천대로 2. 수업 뒤 30일 보관 3. 동의 문구 넣고 바로 켬**
- 보니따: 수업 상세(오늘 수업 카드를 누르면 열림, 취소보다 위)에 **"오늘 내 몸 상태 전하기"** -- 😊 좋아요 · 😮‍💨 피곤해요 · 🤕 불편한 곳 있어요
  (목 · 어깨 · 허리 · 골반 · 무릎 · 발목 · 기타) + 한 줄(100자). 이번 주 예정 수업 어디서든, 수업 시작 전까지 고칠 수 있음.
  처음 한 번 동의(담당 선생님께만 · 30일 뒤 자동 삭제 · 안 해도 수업은 그대로) 체크해야 보냄. `member/src/lesson-condition.jsx`
- **수업 30분 전 알림** 문구 → "30분 뒤 수업이에요. 오늘 몸 상태를 강사에게 미리 전해 주세요." (`님` 은 문구 테스트가 막아서 "선생님께" 대신 "강사에게"),
  data.open = "condition" → 누르면 그 수업 상세가 열림(`conditionTarget`). 옛 보니따는 홈으로 감(그대로)
- 서버 `memberLessonCondition`(lesson-condition.js): status/save. 본인 확인은 수업 취소와 같음(clients.userId + 수업 clientIds).
  `lessonConditions/{lessonId}_{clientId}` (instructorId · expireAt = 수업 + 30일), 동의 `memberConsents/{clientId}_lesson_condition`(판 2026-11-28).
  "불편한 곳" 이면 담당 강사 알림함 `cond_…` 한 건(**부위 · 메모 없음** -- 알림함은 안 지워져서), 누르면 그 수업이 열림. 로그에 부위 · 메모 없음
- **30일 삭제 = Firestore TTL** (`firestore.foundation.indexes.json` fieldOverrides lessonConditions.expireAt ttl). TTL 은 만료 뒤 보통 24시간 안에 지움
- 강사 앱: 수업 관리 [수업 전] 브리핑 맨 위 "회원이 전한 오늘 몸 상태: 허리 불편 · 메모"(불편이면 주황). 규칙이 **그 수업의 담당 강사만** 읽게 함 --
  대표 · FC 도 못 읽음(permission-denied 면 아무것도 안 그림). 없는 문서는 직원에게 "없음" 으로 답함
- 움직임(대표 "오늘 작업한 것들 움직임이 자연스럽고 한눈에"): 몸 상태 칩 누름 · 색 바뀜 · 부위 줄 떠오름, 수업기록 달 넘기는 방향으로 미끄러짐,
  공지 팝업 커지며 떠오르고 닫힐 때 줄며 사라짐, 요청 버튼 눌림 · 결과 떠오름, 강사 앱 몸 상태 · 다음 주/삭제 자리 · 일정 색 점 줄 떠오름 ·
  고른 점 커짐. 동작 줄이기 기기에서는 멈춤(기존 motion.css 규칙 안)
- 확인: Functions 478 · 규칙 505 · 보니따 321 · typecheck · eslint · 빌드. 실기기 · 실계정 못 봄. **법률 검토 전에 켰다(대표 결정 3)** -- 처리방침(#235)에 몸 상태 항목 추가 필요
- 배포: #307 순서에 더해 **색인 배포(TTL)** · Functions `memberLessonCondition` · `sendMemberLessonReminders`(문구)

## 2026-11-28 — 보니따: 공지 팝업 · 선생님께 요청 · 수업기록 한 달씩 · 디오사 30/50분 · 오늘 수업 표시 (PR · 배포 전)

- 대표(캡처 3장): "보니따 일정이 안 맞음, 오늘 수업 현황에 계속 떠 있음", "오늘 수업 이모티콘이 이상함", "수강권 현황에 디오사 a, b 분리돼 있는지",
  "회원앱 공지 팝업 -- 매끄럽게, 일주일 동안 안 보기 · 닫기, 이미지", "비포애프터 · 피드백 요청 버튼 작게 + 해당 강사에게 알림",
  "수업기록은 한 달 단위로만, 전 달 것은 숨김"
- **오늘 수업 03:00 김강사**: 강사 앱 일정은 그 계정 강사의 수업만 보이고, 보니따는 그 회원의 모든 강사 수업을 보인다. 김강사 = 심사용 강사 계정(2123줄).
  03:00 KST = 미국 서부 오전 10시 -- 11-17(완료) · 11-28(예정) 모두 애플 심사관이 심사 중 만든 수업으로 **추정**(운영 데이터는 못 읽음, 확인 필요).
  예정으로 남은 것은 아무도 확정 · 삭제하지 않아서. 정리하려면 심사용 계정으로 그 수업을 지움
- 고침(보니따 화면 `member/src`):
  - 시각이 지난 예정 수업은 "예정" 대신 **"출석 확인 전"** (`lessonStateLabel`). 결석으로 단정하지 않음
  - 수업 아이콘: 사람 모양 선 → 달력 하나
  - 디오사: lessonType 은 diosa 그대로 두고 **`diosaGrade` 칸(a/b)** 추가(투영 passes · history, 오프라인 사본) → "디오사 프로그램 30분 · 50분".
    새 lessonType 을 만들지 않은 이유: 깔린 보니따 1.1.5 가 모르는 유형을 "필라테스 수업" 으로 부른다
  - **수업기록 한 달씩**: 이번 달로 열고 ‹ › 로 넘김. 지난달 기록은 넘겨야 보임. 예전 맨 아래 "N번의 수업이 더 있어요" 줄은 뺌
  - **선생님께 요청**: 홈 비포애프터 칸 아래 작은 알약 [피드백 요청] [비포애프터 요청](비포애프터 공유 꺼진 계정은 피드백만).
    서버 `memberRequestToTeacher`(member-request.js): memberLinks + clients.userId 로 본인 확인 → **담당 강사(clients.instructorIds) 알림함**
    `users/{uid}/inbox` 에 "[피드백 요청]" / "[비포애프터 요청]" (회원 이름 · 글 없음, 강사 앱이 clientId 로 이름 찾음). 같은 종류는 서울 날짜로 하루 한 번
    (`memberRequests/{kind}_{clientId}_{YYYYMMDD}` create, 알림과 한 배치). 강사 앱 알림함에 그대로 섬(수업 없는 알림 = 읽음만). **폰 푸시는 아님** --
    강사 앱이 아직 기기 토큰을 등록하지 않는다(teacher-cancel-push.js 머리말)
  - **공지 팝업**: `organizations/{센터}/memberNotices/popup` 문서 하나. 대표 · 총괄이 강사 웹 **더보기 → 관리 → 보니따 공지 팝업**에서 이미지(긴 변 1080 JPEG 로
    줄여 data URL, 70만 자 이하) · 제목 · 내용 · 종료일 · [보니따 앱에 띄우기] / [내리기]. 보니따는 앱을 열 때 한 번 읽어 가운데 카드로 부드럽게 띄움.
    [일주일 동안 안 보기](기기 · 계정 · 센터별, 글을 고치면 다시 뜸) · [닫기](이번 실행 동안). 판정 `functions/shared/member-notice.mjs`
  - 규칙: memberNotices -- 읽기 = 센터 직원 또는 `linkedMemberOf`(memberLinks status linked/multi_location 이고 links 앞 세 칸 중 이 센터),
    쓰기 = ownerLevel, 칸 · 길이 · data URL 모양 · updatedAt = 서버 시각 · updatedBy = 본인. 규칙 테스트 4개(65만 자 이미지 포함) 통과
- 확인: test:node 4057 · Functions 473 · 규칙 502 · typecheck · eslint(바꾼 파일 새 오류 0) · 보니따 빌드. **실기기 · 실계정 화면은 못 봄**
- **배포 순서**: 규칙 → Functions(`memberRequestToTeacher` 새로, 투영 함수 `rebuildMemberView*` · `rebuildMemberViews` · `verifyMemberViews`) →
  `rebuildMemberViews` 로 투영 다시 만들기(디오사 등급 칸) → 강사 웹(공지 쓰는 화면) → 회원 웹(`deploy:member`).
  **깔린 보니따(1.1.5)는 화면이 번들이라 새 보니따 빌드 전까지 이 변화가 하나도 안 보인다** (회원 웹은 바로)

## 2026-11-28 — 수업 관리: 일정 삭제 · 다음 주 같은 시간 등록을 접지 않음 · 일정 색상 단순화 (PR · 배포 전)

- 대표: "등록한 수업 일정 삭제 버튼이 안 보인다", "일정 색상 칸이 눈에 아프고 거슬린다", "다음 주 같은 시간 등록 버튼이 사라진 것 같다"
- 원인(두 버튼 같은 원인): 11-17 수업 관리 개편(40d37da)에서 [다음 주 같은 시간 등록](#210) · [일정 삭제] 가 **[수업 후] 탭의
  접힌 [추가 관리] 안**으로 들어갔다. [수업 전] 탭에는 아예 없고, [수업 후] 에서도 펼쳐야 보였다. 지시서는 다음 주 등록을
  **확정 완료 화면**에 크게 두라고 했고 그것은 그대로 있다 -- 확정 전에 접힌 것은 지시서에 없던 부작용으로 보고 꺼냄.
  1.1.61(11-22)에도 이미 들어간 변경이라 웹 · 폰 차이는 아님
- 고침: 확정 전 수업은 두 탭 모두 확정 바 바로 위 `data-lesson-actions` 에 [다음 주 같은 시간 등록] · [일정 삭제](빨간 글자, 44px).
  [추가 관리] 안에는 확정 뒤에만 삭제 자리(조직 모드 확정 = 막힘 안내, 대표만 되돌림 -- 규칙 그대로)
- 일정 색상: 유형 7 x 견본 8 벽 → 유형마다 한 줄(약자 칩 · 이름 · 색 이름 · 색 점 하나), 누르면 그 유형만 동그란 색 점 8개가 열리고
  고르면 닫힘(한 번에 하나, radiogroup). 약자 표시는 그대로. 일정 탭 시트와 더보기 → 일정 색상이 같은 컴포넌트
- 화면 테스트: "일정 탭 · 소속 · 확정 전" 에 onRepeatNextWeek, 새 케이스 "더보기 탭 · 일정 색상", 테스트 3개
- 확인: test:node 4041 · typecheck · eslint(바꾼 파일 0, `npm run lint` 의 35개는 손대지 않은 tests 파일의 기존 오류). 실제 화면은 못 봄.
  웹 배포로 반영, 폰 앱은 다음 빌드부터

## 2026-11-28 — 발급 화면 차수 칸 없앰 (PR · 배포 전)

- 대표: "차수 계산이 이제 꼭 필요한가? 만료일 기준으로만 하면 될 것 같은데" → 확인: 차감할 회원권은 이미 **만료일 순**(10-22 확정,
  `nextByPurchaseRound`), 차수는 만료일이 같을 때만 보는 두 번째 기준. 대표: "차수 칸 빼 줘"
- 고침: 발급 화면의 차수 입력 칸 · 자동 채움 effect 제거. 저장은 `suggestedRound`(그 회원의 N번째, nextPurchaseRound) 그대로 --
  규칙이 purchaseRound int >= 1 을 요구하고, 같은 날 들어온 이관 회원권의 이력 순서를 이 번호가 정한다(pass-journey).
  화면에는 "이 회원의 N번째 회원권으로 저장돼요. 회원권이 여럿이면 만료일이 이른 것부터 차감돼요." 한 줄, 확인 화면에 N차
- 차감 순서는 그대로: 만료일 → 차수 → 발급 시각
- 확인: test:node 4039 · typecheck · eslint. 웹 배포로 반영, 폰 앱은 다음 빌드부터
- 남은 것: 더보기 "만료일 순서 확인" 화면 문구가 아직 "차수가 빠른 것부터" 라고 말한다 (10-22 이후 맞지 않음)

## 2026-11-28 — 배포 기록 (대표 "병합·배포 해 줘" 네 번) · 앱 빌드 확인

- **05:30 KST 쯤** · #292 · #293 · #294 병합(8268a5c · 0ef44ef · e56bc67). 규칙 테스트 495 뒤 규칙 배포 -- ruleset
  `b7c57d93-8caa-4e6c-8bfe-5b961b974ad3`(게시본 = main). 웹 -- 진입 번들 `index-dsaB5ds5.js`(e56bc67)
- **06:30 ~ 06:55 KST** · #296 · #297 · #298 병합(2a364b3 · 357bd26 · 7738a9d). 규칙 496 · Functions 467 뒤
  색인 flowPtQueue (locationId, state) READY → 규칙 ruleset `cb473797-de7e-4a7e-a3f3-752cda8a1260` → Functions `syncFlowPtQueue` ·
  `refreshFlowPtQueue` (**설정은 `firebase.ai-gateway.json`** -- foundation 에는 functions 가 없다) → 웹 `index-D9wg1ck_.js`(7738a9d).
  06:49 첫 동기화에서 숨겨졌던 3건(88473879 · 88258296 · 84145912) 대기로 (대기 30 → 33)
- **07:10 KST 쯤** · #300 병합(c2fac53). 규칙 498 · Functions 468 뒤 규칙 ruleset `86839f20-e6f0-4061-b9e1-8062f163aa06`(게시본 = main) →
  Functions 같은 둘 → 웹 `index-C2_Pyfj7.js`(c2fac53)
- **07:45 KST 쯤** · #302 병합(3d6723c). 규칙 498 뒤 **규칙 먼저** -- ruleset `0c89c6fd-8d29-40ce-adff-915b537db4e4`(게시본 = main,
  rule 목록에 service_paid) → 웹 `index-CzJedSjH.js`(3d6723c). 새 서비스 수업료는 웹 확정부터, 폰 앱은 1.1.62 뒤
- **"PT 발급은 발급 대기에서만" 스위치는 아직 꺼짐** -- 켜는 것은 대표 결정
- **앱 빌드(대표 "최근 일주일 병합한 것 앱 빌드에 다 들어갔나")**: 가장 최근 빌드 브랜치 `release/1-1-61`(versionCode 84)은 11-22 아침
  main `110b800`(#271)에서 만들었다. 그 뒤 병합 26건(#272 ~ #300)은 **어느 앱 빌드에도 없다** -- 그중 문서만 2건(#274 · #276),
  서버 · 규칙만 4건(#272 · #282 · #287 · #292, 앱 빌드와 무관하게 이미 적용), **앱 화면을 바꾼 20건은 다음 스토어 빌드(1.1.62)가 필요**:
  #273 #275 #277 #278 #279 #281 #283 #284 #285 #286 #288 #289 #290 #291 #293 #294 #296 #297 #298 #300 (+ 그 뒤 #302 서비스 수업료 · 서비스/차수 칸).
  특히 #291(PT 발급 화면의 플로우 칸)이 없어서 게이트를 켜면 폰에서 PT 발급이 막힌다

## 2026-11-28 — 등록 횟수별 서비스 수업료 · 발급 화면 서비스 · 차수 칸 늘 펼침 (#302 병합 3d6723c · 규칙 · 웹 배포 완료)

- 대표가 단톡 공지(11월부터 시행 "서비스 횟수 지급 기준 재안내")를 붙임 + "차수 · 서비스 칸이 작아 찾기 힘듦"
- 대표 결정 (같은 날 질문 4개):
  - 서비스 수업료 **첫 1회 1만원, 나머지 회당 2만원** -- 신규 · 재등록 같음. **디오사A 는 회당 1만원**, 디오사B 는 일반과 같음
  - 수업료가 나가는 서비스 수 = 기준표 **20회→2 · 30→3 · 40→4 · 50→5**. 넘는 회차는 0원
  - 깍두기 · 이벤트(카테고리 *_repurchase_event) · 세션업 · 전환 · 공동구매(상품 이름으로 가림) · 표에 없는 횟수는 **예전처럼 첫 1회만**
  - **소급 없음** -- 이날 차감부터. 서비스 횟수는 **자동으로 채우지 않음** -- 발급 화면이 수업료 나가는 개수와 넘는 회차를 알려 줌
- 코드: `functions/shared/deduction-pricing.mjs` `SERVICE_PAY_SESSIONS` · `paidServiceSessionsFor` · 판정 `service_paid`(2만 · 디오사A 1만).
  확정(pass-repository deductPass)과 미리보기(lesson-rate-preview)가 같은 값(passCategory · paidServiceSessions)을 넘긴다.
  paidServiceSessions 를 안 넘기는 옛 호출은 예전 그대로(첫 1회만)
- 규칙: 원장 rule 목록에 `service_paid` (빠지면 2회째 서비스 차감이 전부 거절 -- 2026-10-12 사고와 같은 모양). 규칙 테스트가 판정 10개를 센다
- 표시: "서비스 — 첫 회" · "서비스 — 등록 횟수별 지급" · "서비스 — 지급 기준을 넘은 회차"
- 발급 화면: [· 서비스 · 차수] 접기 없앰, 서비스 칸 아래 "기준: 20회 등록 → 서비스 2회 수업료 (첫 1회 1만원 · 나머지 회당 2만원). 넣은 서비스
  3회 중 1회는 수업료가 나가지 않아요." / 제외 상품 · 표에 없는 횟수 안내
- 확인: test:node 4039 · Functions 468 · 규칙 498 · typecheck · eslint
- **배포 순서: 규칙 먼저 → 웹** (웹이 먼저 나가면 웹에서 확정한 2회째 서비스가 rule 목록에 걸려 거절된다)
- **주의: 차감 금액은 확정하는 기기에서 정해진다.** 폰 앱(1.1.61)은 새 앱 빌드 전까지 예전 금액(2회째 서비스 0원)을 원장에 박는다 --
  "이날부터" 는 웹 확정만 바로, 폰은 1.1.62 가 깔린 뒤. 섞이는 기간을 없애려면 1.1.62 뒤 settlement 최소 빌드를 올린다(대표 결정)

## 2026-11-28 — PT 발급 대기 3단계: 같은 회원 최근 발급 경고 · 발급 뒤 플로우 내용 바뀜 · 잔금 받음 (#300 병합 c2fac53 · 배포 완료)

- 대표: "3단계 해 줘" (계약금 받으면 성공 → 발급, 잔금은 발급 화면 잔금 칸)
- **최근 발급 경고** `src/features/passes/recent-issue.js`: 고른 회원(듀엣이면 둘)이 60일 안에 PT · 디오사 회원권을 받았으면 날짜 · 상품 ·
  횟수 · 플로우 연결 여부를 발급 입력 · 확인 화면에. 막지 않음(재등록 정상). 취소 · 이관 · 그룹은 안 셈. 발급 화면이 이미 읽은 회원권으로
- **발급 뒤 바뀜**: 서버가 발급(issued)된 줄의 상품 · 횟수 · 금액이 바뀌면 `changedAfterIssueAt` · `changedAfterIssueFields`
  (처음 채워진 칸은 아님, counts.changedAfterIssue). 화면 위 "발급 뒤 플로우 내용이 바뀐 것 N건" + [확인함]
  (`changeAckedAt/By`, 규칙: 확인 칸 둘만 · 바뀜 표시가 있는 줄만 · 회원권과 이어진 줄에도). 회원권은 고치지 않음 -- 대표에게 알림
- **잔금 받음**: 잔금 글 [잔금 받음 처리] → 잔금 남은 회원권(맡은 지점, 글 제목의 이름과 맞는 것부터 · 이름 검색) 고르기 + 받은 금액(원,
  글 금액이 기본) → 트랜잭션 하나로 회원권 `balance` 줄이기(`balanceFlowPostId · balanceUpdatedAt/By`) + 잔금 글 issued
  (`balancePassId · balanceReceivedWon`). 규칙 두 문: 회원권은 잔금 칸만 · 줄이기만 · 0 이상 · 그 글이 이 회원권과 금액을 가리킬 때,
  글은 잔금 글 · 대기에서만 · 회원권이 이 글을 가리키고 줄어든 금액 = 받은 금액. 같은 잔금 글로 두 번 못 줄임. [회원권 없이 확인함]은 그대로
- 잔금은 매출 집계에 안 쓰임(발급 내역은 결제 수단별 금액으로 따로) -- 줄여도 지난 매출 숫자는 그대로
- 확인: test:node 4035 · Functions 468 · 규칙 498 · typecheck · eslint. 실제 화면 · 실제 잔금 저장은 못 봄
- **배포 순서**: 규칙 → Functions(syncFlowPtQueue · refreshFlowPtQueue) → 웹. 색인 추가 없음

## 2026-11-28 — PT 발급 대기: 플로우에서 실패로 바뀌면 빼고, 다시 성공하면 대기로 · 잔금 글은 발급 연결 금지 (#298 병합 7738a9d · 배포 완료)

- 대표 결정: **계약금 받으면 성공 → 회원권 발급**(잔금은 발급 화면 잔금 칸), **실패 = 상담 실패**, 다시 연락해 성공으로 바꿀 수 있음.
  "중복으로 안 되게, 실패했다가 다시 성공했을 때도"
- 서버(`functions/src/flow-pt-queue.js`):
  - 보드를 **끝까지 읽은** 회차에서 성공 목록에 없는 대기 · 해당 없음 줄은 missCount +1, **두 번 연속**이면 `flowStatus: "left"` · leftAt.
    쪽 수 한도로 끊긴 보드는 판단하지 않음. 발급된 줄은 건드리지 않음. PT 판정 전의 성공 업무 전부로 비교(등록상품을 고쳐 PT 가
    아니게 된 것은 실패가 아님). counts.left
  - 다시 성공 목록에 나오면 `flowStatus: success` · missCount 0 · resucceededAt. 회원권과 안 이어진 '해당 없음'은 대기로 되돌림,
    회원권과 이어진 줄 · [이미 발급 완료]는 그대로. counts.resucceeded
  - `FLOW_PT_FLOW_STATUS` · `FLOW_PT_LEFT_AFTER_MISSES` (shared/flow-pt-queue.mjs, 앱 저장소에도 같은 값)
- 규칙: `flowPtPostOpen` -- 대기 · 잔금 아님 · left 아님일 때만 회원권과 이음. 계산 여유 "1 == 1" 30개 통과 · 40개 넘음 (전 40/60)
- 화면: 실패로 바뀐 것은 대기에서 빼 "플로우에서 실패로 바뀐 것 N건"(발급 버튼 없음, 해당 없음만), 잔금 글은 [발급하러 가기] 없이
  [잔금 확인함], 다시 성공은 2주간 "다시 성공" 표시, 지점 칩 숫자는 발급할 수 있는 대기만, 발급 화면의 플로우 등록 고르기에서도 뺌
- 확인: Functions 467 · test:node 4033 · 규칙 496 · typecheck · eslint
- **#297(1단계) 위에 있다 -- #297 먼저 병합**. 배포: 색인 → 규칙 → Functions(syncFlowPtQueue · refreshFlowPtQueue) → 웹
- 남은 것(3단계): 같은 회원 최근 플로우 발급 경고 · 발급 뒤 업무 내용(횟수 · 금액)이 바뀌면 표시 · 잔금 확인 시 회원권 잔금 칸 정리

## 2026-11-28 — PT 발급 대기: 옛 글을 지금 성공으로 옮기면 10분 뒤 숨던 것 (#297 병합 357bd26 · 배포 완료)

- 대표: "예전 상담 글을 성공으로만 바꾸면 안 가져와지나? 날짜를 오늘로 바꿔야 뜨나" → 계약금 받으면 성공 + 회원권 발급, 실패 = 상담 실패
  (다시 연락해 성공으로 바꿀 수 있음)
- 원인: 새로 만들 때 registeredAt 에 플로우의 **실제 등록 시각**을 넣는데, 다음 동기화가 그 값으로 기준선(11-24 19:20 전)을 판단해
  대기를 숨겼다. 운영 3건(양산 11-19 글 · 율하 11-16 · 율하 08-28, 모두 잔금 글)이 만들어진 정확히 10분 뒤 baseline. 또 앱 목록은
  registeredAt 45일 안만 읽어, 두 달 전 글은 대기여도 안 보였다
- 고침: 서버는 숨길지를 처음 가져온 시각(createdAt)으로 판단(없는 옛 문서만 registeredAt). 기준선 뒤에 가져왔는데 숨겨진 것 · 손대지 않은
  것은 다음 동기화에서 대기로 되살림(counts.restored) -- 운영 3건이 배포 뒤 10분 안에 돌아온다. 앱은 최근 45일 + **대기는 날짜와
  상관없이** 두 번 읽어 합침. 색인 (locationId, state) 추가
- 확인: Functions 465 · test:node 4033 · 규칙 495(FC 지점 대기 조회) · typecheck
- **배포 순서**: 색인(`--only firestore:indexes`) → Functions(syncFlowPtQueue · refreshFlowPtQueue) → 웹
- 2단계(다음 PR): 성공 → 실패 감지(대기에서 빼기) · 다시 성공하면 대기 복귀 · 잔금 글과 실패한 글은 회원권과 못 잇게

## 2026-11-28 — 수업 관리: 출석 · 노쇼 · 취소 버튼을 늘 펼쳐 둔다 (#296 병합 2a364b3 · 웹 배포 완료)

- 대표가 반송 최형인 점장 캡처를 붙임: 수업 후 "출석" 칸 오른쪽의 작은 [상태 변경] 글자를 눌러야 노쇼 · 취소가 나와 찾지 못함
- 고침: [상태 변경] / [접기] 토글을 없애고 출석 · 노쇼 · 취소(와 듀엣의 전원 버튼)를 처음부터 보이게. 확정이 끝난 수업에서는 지금처럼 숨김
  (`statusOpen = !settledLesson`). 노쇼 차감 여부 칸은 노쇼를 고르면 펼쳐지는 그대로
- 확인: test:node 4033 통과(새 1: 세 버튼이 inert 칸 밖에 있고 토글 글자가 없다) · typecheck. tests/ui/lesson-manage-confirm.test.js 의
  eslint no-unused-vars 2건은 main 에도 있던 것
- 웹 배포로 반영, 폰 앱은 다음 스토어 빌드부터
- 같은 날 질문(코드 변경 없음): 최형인 점장은 Apple 로그인 계정이라 비밀번호가 없다 -- 웹 로그인 화면에서도 [Apple로 시작하기]를 누르면
  같은 계정으로 들어간다 (Firebase Apple 공급자 켜짐 · 웹 서비스 ID 있음 · pilateacher.web.app 허용 도메인, 2026-11-28 확인)

## 2026-11-28 — 웹 더보기 렉: 재등록 레이더 미리 읽기를 앱 연 뒤 한 번만 (#294 병합 e56bc67 · 웹 배포 완료)

- 대표: "웹으로 더보기 들어갈 때 렉, 플로우 연결 이후에 이렇게 된 것 같음"
- 확인: 플로우 작업(#281~#293)은 더보기 첫 화면에 조회 · 계산을 더하지 않았다 (발급 대기는 발급 화면 · 대기 화면에서만 읽음).
  더보기를 열 때 도는 것은 대표 · 총괄의 **재등록 레이더 미리 읽기**(11-21) 하나 -- 5분이 지났으면 더보기를 열 때마다
  회원 1,097 · 회원권 1,387 · 8주 차감 · 45일 일지 · 재등록 후보 589 등을 다시 읽었다 (운영 숫자 2026-11-28)
- 고침: `prefetchRenewalRadar` 가 이미 읽었거나 읽는 중이면 아무것도 안 함 -- 앱을 연 뒤 처음 한 번만. 레이더 화면을 열면 지난 결과를
  바로 보여 주고 뒤에서 새로 읽는 것은 그대로(startRadarLoad)
- **확정 아님**: 운영 웹에서 실제로 재 보지 못했다(로그인 필요). 고친 뒤에도 느리면 더보기의 "느린 누름" 진단(ui_tap_slow,
  tapDelayMs · renderMs)을 보거나 PC 브라우저 개발자 도구 성능 기록으로 다음 원인을 찾는다
- 확인: test:node · typecheck · eslint
## 2026-11-28 — 회원권 발급이 막히면 이유를 말한다 (#293 병합 0ef44ef · 웹 배포 완료)

- 계기: FC PT 발급이 나흘 동안 `permission-denied` 한 줄로만 막혔고(원인은 규칙 식 1000개 한도, #292), 운영 데이터를 하나씩 지워
  가며 찾아야 했다. 대표: "남은 것 PR 작업해 줘"
- `src/features/membership/pass-issue-preflight.js`:
  - 저장 전 점검 -- 맡은 지점 밖의 회원(`pass_location_out_of_scope`, 규칙 passInManagerScope 와 같은 선), 고른 플로우 등록을
    다시 읽어 대기가 아니면(`flow_post_not_waiting:<state>` / 없으면 `flow_post_missing`) 목록에서 빼고 이유를 말함
    (`readFlowPtQueueItem`, 못 읽으면 막지 않고 규칙에 맡김 + 진단)
  - 저장 거절 문구를 종류별로 (권한 · 로그인 · 연결 · 서버 · 입력 · 분류 실패), 원본 코드 그대로
  - 참조 코드 `passIssueRef` -- 역할/게이트/PT/플로우(linked · bypass · none)/결제 수단/듀엣. 권한 거절 · 분류 실패 문구 끝에 붙고
    진단(`ref`)에도 남는다. FC 화면 캡처 한 장으로 어느 갈래가 막혔는지 읽힌다. 이름 · 금액 · 사유 글자는 없음
- 확인: test:node 4032 통과(새 4) · typecheck · eslint. 화면 확인은 못 함(조직 데이터 · FC 계정이 있는 기기 필요)
- 웹 배포만으로 반영, 폰 앱은 다음 스토어 빌드부터. #292 와 같은 handoff 맨 위를 고쳐 병합 순서에 따라 충돌 하나 날 수 있음

## 2026-11-28 — FC PT 발급 permission-denied: 규칙 식 1000개 한도 (#292 병합 8268a5c · 규칙 배포 완료 · 게이트 스위치는 아직 꺼짐)

- 대표: "FC 들이 수강권 발급이 막혔다" (11-24 밤 "PT 발급은 발급 대기에서만" 게이트 #291 을 켠 뒤). 양산 안나리 FC 가 PC 웹에서
  등록 연결 · 플로우 없이 발급 · 기존 발급 모두 permission-denied
- **원인**: Firestore 는 문서 하나의 규칙에 식 1000개까지만 계산하고 넘으면 이유 없이 거절한다. 회원권 발급(passes create)이 한도
  바로 밑이었고 게이트가 얹히자 **FC + PT(pt_/diosa_) + 복합결제**(또는 등록 연결 + 기타결제 메모 · 듀엣 · 서비스 · 잔금 · 단가 직접 겹침)가
  넘었다. 대표 계정 · 게이트 꺼짐 · etc 상품은 통과. 운영: 게이트 뒤 FC 복합결제 PT 0건(그 전 한 달 29건), 안나리 FC 는 게이트 뒤
  PT 0건 -- "1:1 PT 깍두기 10회" 를 etc 상품으로 만들어 우회했다
- 한도는 **문서마다** 센다 (원장 규칙에 식 60개를 얹어도 회원권 쪽 영향 없음). 에뮬레이터도 같은 메시지로 재현된다
- **2026-11-28 05:00 KST 쯤 대표 지시로 스위치 끔** -- `runtimeConfig/scheduleSync.flowPtGate.mode = off`, 이력
  `runtimeConfigChanges/flowPtGate_off_20261128`. FC 발급은 지금 전부 된다(게이트 없음)
- **고침(이 PR, 규칙만)**: 같은 것을 여러 번 만들던 것을 한 번으로 -- hasRole/isActiveMember 의 소속 경로(3번 → 1번),
  scopedLocationsOf 를 let 으로, 발급의 FC 범위 둘을 issuerInManagerScope 하나로(소속 문서 · 지점 목록 한 번), 복합결제 금액
  paymentBreakdownWellFormed, 게이트 함수들 let. 뜻은 그대로(규칙 테스트 495 통과). 여유: 가장 무거운 조합에 "1 == 1" 40개를
  더 얹어도 통과, 60개면 넘음 (고치기 전 0개에서 넘음). 회원권 문을 함수로 통째 옮기는 것은 효과가 없어 되돌렸다
- 테스트: "규칙 계산량" (FC · 지점 둘 · 겸직 강사 · 복합결제/기타 메모 × 사유/등록 연결/칸 전부), FC 등록 연결 · 사유 · 지점 하나 FC
- **배포(대표 지시 뒤)**: 규칙 → 운영 스위치에서 "PT 발급은 발급 대기에서만" 다시 켜기. 폰 앱(1.1.60)은 플로우 칸이 없어 켜면 PT 를
  못 낸다 -- 웹으로 안내 또는 다음 스토어 빌드 뒤에 켤 것
- 같이 확인한 것: 곽순덕 회원 등록은 11-24 기준선 전 글이라 대기에 안 뜸(설계대로, 사유 발급). 장유 11/26 듀엣 등록은
  FC 가 사유 발급 뒤 [이미 발급 완료]. 안나리1(QxLRlb)은 대표가 "예전 계정 아님, 안나리로" -- 안나리1 은 쓰인 적 없음(정리는 대표)
- 남은 것: 발급 화면이 permission-denied 하나로만 말한다 -- 게이트 · 범위 · 대기 상태를 발급 전에 앱이 먼저 따져 종류별로 말하게

## 2026-11-24 밤 — PT 발급은 발급 대기에서만 켬 (#291, 병합 · 규칙 · Functions · 웹 배포, 스위치 전체)

- 대표: "오늘부터 바로 막기". 스위치 `scheduleSync.flowPtGate` = all (운영 스위치 화면에서 켬)
- PT(pt_…) · 디오사(diosa_…) 회원권은 (1) 발급 대기 등록을 골라(flowPostId, 같은 배치로 그 등록 waiting → issued + passId)
  또는 (2) 사유(flowBypassReason, 대표 · 총괄 · FC매니저)로만 발급. 이관(contractedAt · csv_) · 양도(transferredFromPassId +
  원본 원장 handover 항목)는 제외. 규칙 passes create 가 같은 선 (규칙 테스트 489)
- [이미 발급 완료] · [해당 없음]은 회원권 없이도 가능 (잔금 분납). 연결된 등록은 다시 못 바꿈
- **주의**: 폰 앱은 발급 화면의 플로우 칸이 다음 스토어 빌드부터 -- 그 전에 옛 폰 앱으로 PT 를 발급하면 규칙에 막힌다
  (permission-denied). 웹에서 발급하도록 안내 필요. 끄려면 운영 스위치에서 "끔"
- 실제 발급 화면에서 PT 상품을 골라 플로우 칸이 뜨는지는 아직 사람이 확인하지 않았다

## 2026-11-24 저녁 — 플로우 PT 발급 대기 실제로 동작 (#282~#290, 모두 병합 · 배포)

- **읽는 주소 확정**: 관리자용 `GET /v1/posts/projects/{id}?userId=` 는 9개 보드 모두 200 · 0건(종류 다 · 글 번호 지정해도).
  대표가 찾은 **개인용 `GET /user/posts/projects/{id}/tasks/filter`** 로 바꿈 (#289). 키 = 대표 "내 API 키"(FLOW_API_KEY v4),
  userId 없음(FLOW_USER_ID 는 이 주소에서 안 씀). filterRecords = 상태 칸 12 EQUAL 보드 성공 번호
- **보드 표** (functions/shared/flow-pt-queue.mjs FLOW_PT_BOARDS): 9개 보드 projectId · 지점 이름 · 성공 단계 번호. 플로우는 상태를
  보드마다 다른 단계 번호로 준다(성공 · 환불 둘 다 COMPLETE 분류)
- **PT 판정**: 업무 칸 값(등록상품 · 구분)을 줄마다 -- pt · 피티 · 1:1 · 2:1 · 듀엣 · 디오사 · 패키지, 그룹(N:1 · 그룹) · 세션업 ·
  결제변경 · 매출취소 제외, PT 체험 포함. 업무 이름은 업무명 칸(content 가 비어 옴)
- **기준선**: 업무 조회에 날짜가 없어 첫 실행에 8월부터 750건이 떴다 → 11/24 19:20 전 처음 본 업무는 baseline(숨김), 오늘 글은 남김.
  이후 새로 성공이 되는 업무만 뜬다. 지금 대기: 반송 2 · 율하 1 · 장유 1 + 잔금 1
- **카드**: 날짜 · 요일 · 시각, "N회 · 금액만원" 크게, [발급하러 가기] [이미 발급 완료] [해당 없음] [플로우에서 보기].
  잔금 분납은 "잔금 결제 N건" 으로 따로 접음 (회원권은 첫 결제 때 한 번 발급, 남은 금액은 발급 화면 잔금 칸)
- **확인 못 한 것**: 실제 등록 시각(상세 `GET /user/posts/{postId}`)은 새로 띄울 업무부터 -- 응답 모양 미확인. 오늘 이미 만든 4건은
  "가져온 때 19:09" 로 보인다. 칸(columns) 모양은 두 가지를 받게 해 두었고 실제 결과로 맞는 것 확인
- **남은 것**: "PT 발급은 발급 대기에서만" 막는 작업은 로컬 브랜치 `feat/flow-pt-gate` (wip 커밋, PR 아님) -- 발급 대기가
  며칠 잘 도는 것을 본 뒤에. 이 브랜치는 #281 시점 코드라 #289 이후와 다시 맞춰야 한다

## 2026-11-24 — 플로우 PT 발급 대기 (#281, 병합 · 배포 완료, 스위치는 아직 꺼짐)

- 대표: "플로우에 등록상품이 PT 라고 적힌 것만 발급 대기 화면으로 -- FC 가 플로우에 내용을 확인한 후에 발급"
- 서버 `syncFlowPtQueue`(10분마다, 스위치 `scheduleSync.flowPtQueue` off · all) → 9개 지점 업무보드 `GET https://api.flow.team/v1/posts/projects/{id}`
  → 업무 상태 COMPLETE + 제목 · 본문에 PT → `organizations/{센터}/flowPtQueue/{postId}`. 지점은 보드 이름 ↔ 앱 지점 이름
- **플로우 API 한계**: 칸 값(구분 · 등록상품 · 금액 · 결제)과 보드 고유 상태(성공 · 환불)가 응답에 없다 → 판정은 FC 가 원문에서, 앱은 발급 안 함
- 화면: 더보기 → PT 발급 대기 (대표 · 총괄 · FC). 규칙: 읽기 + 처리 칸(state · handledBy · handledAt)만
- 비밀값 FLOW_API_KEY · FLOW_USER_ID 대표가 등록(각 versions/1). 키 값은 아무도 보지 않음
- 배포(대표 지시): 색인 · 규칙 · Functions(syncFlowPtQueue 신규, updateRuntimeConfig) · 웹 -- main 5e458f9, deploy-main
- **남은 것**: 운영 스위치 켜기 → 첫 실행 로그(`flow_pt_queue_synced` / `flow_pt_queue_fetch_failed` 의 errorCode)로 실제 API 응답 확인,
  [플로우에서 확인] 링크(main.act?projectId&postId)가 원문을 여는지 확인 -- 둘 다 아직 확인 못 함

## 2026-11-24 — 브리핑 날 수를 "약 3주" · "약 4달 반" 으로 (#279, 병합 · 웹 배포 완료)

- 대표: 브리핑 아래 "지난 수업 뒤 19일" · "만료 135일 전" 이 직관적이지 않음 -- "몇 달 · 일주일 · 이주일 이렇게"
- `functions/shared/day-span.mjs` `daySpanLabel` 하나로 브리핑 · 재등록 한 줄("만료까지 약 4달 반") · 재등록 레이더가 같은 말
- 2026-11-24 병합(#279 231e79d, 대표 지시) · 웹 배포(deploy-main). 앱은 다음 스토어 빌드부터

## 2026-11-24 — 제안만: 강사 매출 먼저 → FC 수강권 발급 (만들지 않음, 대표 결정 대기)

- 대표: "플로우에 강사 매출이 먼저 올라오고 난 후에 FC가 수강권 발급" → 대표 선택: **앱 안에서 순서 강제**
- 제안: 강사가 매출 인센에 회원 · 종류 · 횟수 · 금액(발급 대기) → FC 발급 화면 "발급 기다리는 강사 매출" 골라 발급 → 매출 줄이 새 회원권에 자동 연결
- 대표가 정할 것: 매출 없이 발급(막기 / 사유 쓰면 허용 -- 추천), 명부에 없는 신규 회원, 세션업 포함 여부. 1단계 보여주기만 → 2단계 강제 추천
- 플로우 연동: 앱 → 플로우 글 올리기(서버 함수)는 가능, 플로우 → 앱 읽기는 권하지 않음. 플로우 오픈 API · 키 여부 미확인 -- 대표가 확인하기로

## 2026-11-24 — 수업 별점 지점별 · 홀딩 문구 "멈춤" (병합 · 웹 배포 완료)

- 수업 별점(#277): 대표 "수업 별점 내용도 지점별로". 지점 칩 → 강사 카드 하나씩(접힘: 대표 별점 · 응답 수, 펼침: 항목별).
  지점은 소속 명부(locationId · locationIds)로 붙인다 -- 별점 서버 함수는 강사 id 만 준다. 명부를 못 읽으면 칩 없이 한 줄 + 코드
- 홀딩(#278): 대표 "홀딩이면 기간이 늘어나는 게 아니라 멈추는 건데 연장되고 있음" → 대표 확인 결과 **표시 문제**("표시가 연장처럼 보임").
  계산은 이미 멈춤(홀딩 동안 예약 · 차감 중지, 멈춘 날수만큼 만료일을 뒤로 = 남은 기간 보관). 문구만 "기간 멈춤" 으로. 서버 · 규칙 · 계산 변경 없음
- 2026-11-24 병합(#277 3472fe3 · #278 5611954, 대표 지시) · 웹 배포(deploy-main). 앱은 다음 스토어 빌드부터

## 2026-11-24 — 강사 기록 현황: 확인 안 한 AI 기록도 기록률에 센다 (병합 · 웹 배포 완료)

- 대표 질문: "강사들 수업일지 기록 현황 · 활용을 볼 수 있나" → 이미 있음: 대표 · 총괄 더보기 → **강사 기록 현황** (지점 칩 → 강사 카드, 달 넘김)
- 데이터: 강사 폰(1.1.57+)이 `organizations/{센터}/recordActivity/{uid}_{YYYY-MM}` 에 숫자만 올림 (출석 · 기록 · 미확인 AI · 음성 · 직접 · 특이없음).
  기록 원문은 `lessonRecords` 에만, lessonRecordServer 스위치가 켜진 계정만. 7일 추세는 폰 보고(달 단위)로는 못 냄
- 문제: #273 으로 AI 확인이 선택이 됐는데 기록률은 확인한 AI 기록만 셈 → 음성 쓰고 확인 안 하는 강사가 "부족"
- 고침(#275): `instructorRecordBoard` 가 recorded + draft 로 기록률. 기기 보고 · 규칙은 그대로라 이미 올라온 보고에도 웹 배포만으로 반영
- 서버 숫자는 이 PC 에 Admin 자격(ADC · 서비스 키)이 없어 직접 뽑지 못함 -- 필요하면 `gcloud auth application-default login` 뒤 읽기 전용 스크립트로
- 2026-11-24 병합(#275, 904a7e6, 대표 지시) · 웹 배포 완료(deploy-main 워크트리). 앱 빌드 필요 없음

## 2026-11-24 — "확인할 수업" 에서 AI 기록 확인을 뺐다 (병합 · 웹 배포 완료)

- 대표가 강혜림 선생님 카톡을 붙임: 수업확정도 하고 기록도 했는데 "기록 확인" 카드 5건이 남음. 원인은 수업확정이 아니라 AI 정리 기록을 [확인] 하지 않은 것
  (lessonRecord.stage ≠ confirmed_record). 확인 창은 "확인은 선택입니다" 라고 말하는데 큐는 할 일로 셌다
- 대표 지시: "모든 강사들한테 이런 문제 안 생기게 목록에서 다 빼줘"
- 고침: `member-detail-selectors.js` 의 `selectPendingLessonSessions` 가 "confirmation" 사유를 더 이상 만들지 않음 → 확인할 수업 큐 · 회원 상세
  "확인할 수업 기록 N건" · 기록 저장 후 반영 화면의 남은 건수 모두 같이 줄어듦. 남는 것: 출석 미처리 · 기록 없음 · 기기에만 있는 초안(local_draft) · 미확정(settlement)
- AI 기록 확인 자체는 그대로 가능(회원 상세 수업 기록 줄의 [수업 기록 확인]). 데이터는 바꾸지 않음
- 확인: test:node 4021 통과 · eslint. 화면 확인은 못 함(조직 데이터가 있는 기기 필요)
- 2026-11-24 병합(#273, b7d5dfb, 대표 지시) · 웹 배포 완료(1.1.42 · b7d5dfb, deploy-main 워크트리). 앱(iOS · Android) 반영은 다음 스토어 빌드부터

## 2026-11-22 — 정산 점검 첫 실행: 회원권 원장 색인 없음(코드 9) · 검산 불가 1,853건 (병합 · 배포 전, 색인 배포 필요)

- 같은 날 배포: #270 (규칙 · payCheckNightly · runPayCheck · closePayMonth · 웹)
- 대표가 첫 점검 화면을 붙임: "점검 미완료 · 회원권 원장(코드 9) · 남은 횟수 검산 불가 300건 (전체 1,853건)" -- "아직 안 써서 검산이 안 되는 거 아닌가?"
- 원인: `collectionGroup("ledger").where("organizationId", "==", …)` 한 줄짜리 컬렉션 그룹 쿼리는 단일 필드 색인(COLLECTION_GROUP)이 따로 있어야 한다 → 없어서
  FAILED_PRECONDITION(9). 원장을 못 읽은 채로 회원권 1,340개가 전부 "원장 없음" 으로 계산돼 쏟아졌다.
  **같은 읽기를 closePayMonth 트랜잭션도 한다 -- 색인 배포 전에는 급여 확정도 실패한다.** reconcilePassesNightly 도 같은 쿼리(아마 그동안 실패 로그)
- 고침: `firestore.foundation.indexes.json` fieldOverrides 에 ledger.organizationId (COLLECTION ASC/DESC/CONTAINS 유지 + COLLECTION_GROUP ASC).
  회원권 · 원장을 못 읽으면 잔여 검산을 건너뜀(`scope.balanceSkipped`). 원장이 하나도 없는 옛 회원권은 항목 대신 개수(`scope.noLedgerPasses`)
- 확인: build 4018 · Functions 449. **배포(지시 뒤)**: 색인(`--only firestore:indexes`, 만들어지는 데 몇 분) → Functions(payCheckNightly · runPayCheck · closePayMonth) → 웹

## 2026-11-22 — 정산 점검함 1단계: 밤 점검 · 대표 점검함 · 확인함 · 확정 직전 재점검 · 확정 대조 기록 (병합 · 배포 전)

- 같은 날 배포: #269 (규칙 · confirmSalesMonth · closePayMonth · 웹)
- 대표가 외부 제안("정산 점검함")을 붙여 의견 요청 → 지금 코드와 대조해 절반은 구조상 이미 막혀 있다고 보고(급여 = 차감 원장, 같은 수업 두 번
  차감 불가, 원장 덧붙이기만) → 대표가 수정 의견(차단/확인 구분 · 확정 직전 재점검 · 확인함 1단계 · 점검 시각 · 미완료 표시)을 붙임 → 1단계 진행
- 판정 `functions/shared/pay-check.mjs`: 지난 수업 미처리(어제까지, 확인) · 완료인데 차감 없음(차단) · 듀엣 차감 부족(확인) ·
  남은 횟수 불일치(이 달 쓴 회원권이면 차단, 아니면 확인) · 중복 차감(같은 강사 · 회원 · 시각, 다른 수업, 확인). 항목은 고정 key + 내용 signature
- 서버 `functions/src/pay-check.js`: `payCheckNightly`(매일 03:00 KST, 이번 달 + 15일까지는 지난달) · `runPayCheck`(다시 점검) →
  `organizations/{센터}/payChecks/{달}` 덮어쓰기(쌓이지 않음). 읽기 실패는 failures(원본 코드) · complete=false
- `closePayMonth` 가 확정 직전 그 달을 다시 점검: 미완료면 `check_incomplete`, 확인 안 한 차단이 있으면 `check_blocked`. 경고는 막지 않음.
  확정 회차에 `reconciliation`(차감 · 보정 건수 · 원장 금액 · 그룹 금액 · 명세 수업료 합 · matched, 다르면 `reconcile_mismatch` 거절) · `check` 요약
- 확인함 `payCheckAcks/{달}__{key}`: 대표급 · 사유 필수 · signature 가 같을 때만 확인 유지(바뀌면 다시 뜸) · 지우기 없음
- 화면: 급여 집계 맨 위 "N월 정산 점검" 카드(점검 시각 · 밤/직접/확정 직전 · 전 지점 · 수업/회원권 수 · 차단/확인 건수 · 동기화 꺼진 강사 ·
  [내용 확인](지점 → 강사, 항목마다 확인함) · [다시 점검]). 미완료면 "점검을 다 하지 못했어요" + 못 읽은 자료
- 한계: 일정 동기화가 꺼진 강사는 서버에 예정 수업이 없어 미처리를 못 봄(카드에 이름으로 표시). 노쇼 미차감 등 정상 예외는 확인함으로
- **검토 반영(같은 날, 6건)**: ① 차단은 자르기 전 전체로 셈 · 차단 항목은 문서에 전부(1500 넘으면 점검 미완료), 확인 항목만 300건
  ② 검산 불가(원장 없음 · 숫자 못 읽음) `balance_unknown` -- 이 달 쓴 회원권이면 차단 ③ 확정 트랜잭션 안에서 원장 · 수업 · 그룹 급여를 다시 읽고
  재점검 때 지문(`sourceFingerprint`)과 다르면 `check_stale` 거절 ④ signature 에 회원 · 강사 · 회원권 · 원장 항목 id 까지
  ⑤ 범위 = 강사 명부(활성 강사 + 이 달 차감한 사람) 중 이 달 서버 일정이 없는 사람(동기화 스위치는 "받기" 만이라 안 씀) ⑥ 확인 이력 `payCheckAckLog` 덧붙이기만
- **검토 3회차(2건)**: ① 확정 트랜잭션이 회원권 잔여 · 회원권 원장 전부 · 수업 강사/시각/정산 회원권/지점까지 다시 읽어 지문 비교 +
  그 자료로 점검을 다시 돌려 확인 안 한 차단이 있으면 거절(재현: 점검 뒤 잔여 8 → 7 이면 check_stale) ② 확인함 기준값은 고정 길이
  `signatureOf`(길이 + FNV + djb2), 규칙 64자 -- 원장 110건 회원권도 확인함을 남길 수 있음
- 확인: build 4017 · Functions 449 · 규칙 480. **배포(지시 뒤)**: 규칙 → Functions(payCheckNightly · runPayCheck · closePayMonth) → 웹
- 2단계(남음): 확정 명세 vs 원자료 차이 감지 → 대표 승인 정정 · 이월 조정. 3단계: 단가 재검산 · 결제 대조 · 보니따 회원 확인

## 2026-11-22 — 급여 무결성 2차: 서버 급여 확정 · 회차 이력 · 조정 취소 기록 · 지급 완료 · 명세 CSV · 공제 없음 표시 (#269 에 함께)

- 대표: "2차까지 다 마무리하고 해 줘"
- **서버 급여 확정** `closePayMonth`(functions/src/pay-close.js): 원장(한국 시각 달) · 그룹 급여 · 심사용 회원 · 계정 합치기 · 확정 인센 · FC ·
  조정 · 세금을 서버가 직접 읽어 다시 계산(`functions/shared/pay-close.mjs`, 화면 계산과 같은지 tests/payroll/pay-close.test.js).
  대표가 본 실수령 합계와 다르면 `totals_changed` 거절. 조정 · 인센 · 세금 · 달 상태는 트랜잭션 안에서 다시 읽음
- **회차**: 확정마다 revision +1, `payCloseRuns/{달}_r{n}` 에 그 회차 명세 전부 · 앞 회차 되돌린 사유. 화면은 지금 회차 명세만(`statementOfRevision`)
- **규칙**: payMonths 생성 · closed 는 서버만, 앱은 되돌림(closed/paid → reopened, 사유) · 지급 완료(closed → paid)만, 회차 · 합계 못 건드림.
  payStatements · payCloseRuns 쓰기 금지(서버만). payAdjustments 삭제 금지 → 취소 기록(canceledBy · canceledAt · cancelReason) 한 번만. 확정 · 지급 완료 달은 잠금
- **화면**: 확정 줄에 명세 CSV(세전 · 소득세 · 지방세 · 실수령, 수식 막음) · 지급 완료로 표시 · 확정 이력. 조정 [취소] + 사유, 취소한 줄은 그어서 남김.
  공제 없음 = "지급액 (공제 전 · 공제는 따로)", 카드 "지급액 ₩ (공제는 따로)"
- 계산 모듈 이동: `src/features/payroll/pay-statement.js` · `src/features/sales/extra-pay.js` → functions/shared/*.mjs (원래 경로는 다시 내보내기)
- 확인: build 4005 · Functions 443 · 규칙 477. **배포 순서**: 규칙 → Functions(confirmSalesMonth · closePayMonth) → 웹
- 남은 것(3차): App.jsx 에서 급여 · 매출 화면 분리, GitHub 자동 검사

## 2026-11-22 — 급여 무결성 1차 (외부 검토 반영, 병합 · 배포 전, 규칙 · Functions · 웹)

- 대표가 외부 검토를 붙여 주며 "확인해 줘" → P1 6건 모두 코드로 사실 확인(환수는 직접 재현) → "1차부터 진행"
- **급여 확정 잠금**: 매출 인센 · 조정/세금/확정 기록 · 명부를 하나라도 못 읽으면 확정 버튼 잠금 + 이유 + [다시 읽기], 조정 칸도 잠금
- **확정된 달은 확정 명세만**: 명세가 없거나 못 읽으면 지금 원장으로 다시 계산하지 않음(대표 표 "명세 없음", 합계 제외 안내 · 강사 안내 문구).
  확정 명세에 있는 강사 · 조정만 있는 강사도 목록에, "조정할 강사 추가" 로 수업 없는 강사 고르기
- **강사 실수령**: 자료 일부를 못 읽으면 실수령 대신 "일부 자료를 읽지 못해 …(코드)"
- **여러 달 환불 환수**: 그 사이 달 환불을 먼저 깎음(`monthStatement`), 읽을 달 = `refundRangeMonths`(환불 달 ~ 지난달). 9월 500만 → 10월 · 11월 100만 = 9만 + 16만
- **서버 매출 확정 트랜잭션**: 읽기 · 대조 · 확정을 `runTransaction` 하나로, 그룹 반반 줄이 있으면 `group_half_share` 거절
- **계정 바꾼 강사 인센 합산**(`extrasByInstructor` 덮어쓰기 → 더하기), **그룹 반반 규칙에서도 거절**(salesEntries `share == 1`)
- 수강권 "1:1 20회" → 20(`sessionCountOf`) · 기존 메모 표시, 사무실 · 강사 환불 미리보기가 지난달 줄을 읽음, CSV 글자 칸 수식 막기(`'`)
- 확인: build 3999 · 규칙 476 · Functions 441. **배포 순서(지시 뒤)**: 규칙 → Functions(confirmSalesMonth) → 웹
- 2차(남음): 서버가 다시 계산하는 급여 확정 · 확정 회차 이력 · 조정 취소 기록 · 지급 완료 · 명세 CSV · 공제 없음 직원 표시

## 2026-11-22 — 금액 입력 쉼표 기본 · 그룹 반반 없음 · 수강권 횟수 · 예상 받는 금액 크게 (병합 · 배포 전, 웹만)

- 같은 날 배포: #266 · #267 (규칙 · confirmSalesMonth · 웹), 앱 빌드 브랜치 `release/1-1-60` (1.1.60 · versionCode 83)
- 대표: "그룹 인센은 FC 반반 매출이 없음", "수강권을 횟수로", "금액에 따옴표(쉼표) 표시 기본, 헷갈림", "예상 받는 금액을 크게 포인트로"
- `commaDigits` (App.jsx): 금액 칸 12곳이 1,400,000 처럼 보인다 -- 저장 값은 숫자만, onChange 가 이미 숫자 아닌 글자를 걷어 냄.
  만원 단위 소수 칸(계약가 만원 · 대리 단가)은 소수점 때문에 그대로
- 매출 인센 입력: 그룹 칸은 반반 체크 없음(`share_not_for_group`), 수강권은 "횟수" 숫자 칸(저장 "20회"),
  입력 중 "이 매출로 예상 받는 금액 +₩" 크게(`entryPreview` -- 넣기 전 · 후 지급 예정 차이, 구간 못 넘으면 다음 구간까지),
  칸 머리에 개인(구간 + OT) · 그룹(5%) 예상 인센 크게
- 그룹 반반 금지는 화면만 -- 서버 · 규칙은 그대로(이미 넣은 그룹 반반 줄이 있으면 고칠 때 막힘)

## 2026-11-22 — 급여 명세: 대표급 조정 · 급여 확정 · 15일 지급 · 세전 → 3.3% → 실수령 (#267 에 함께, 병합 · 배포 전)

- 대표: "강사 급여가 3만 원 4만 원 차이 날 수 있어 대표급만 급여 집계 최종에 추가 · 빼기", "확정 매달 급여는 15일에 나감,
  세전 세후 금액 나눠서 강사가 한 번에" → 제안(조정 · 확정 · 3.3% 기본 + 강사별 공제 없음 · 사유는 강사에게 보임) "추천대로 진행"
- 계산 `src/features/payroll/pay-statement.js`: 세전 = 수업료 + 수업료 외(확정) + 조정, 소득세 3% 10원 미만 버림 · 지방세는 소득세의 10%
  10원 미만 버림, 급여일 = 다음 달 15일. 저장소 `pay-statement-repository.js`
- Firestore(규칙 배포 필요): `payAdjustments`(대표 · 총괄만 쓰기 · 고치기 없음 · 강사는 자기 것 읽기) · `payMonths/{달}`(closed/reopened 사유) ·
  `payStatements/{강사}_{달}`(확정 때 batch, 강사는 자기 것) · `payrollSettings/tax.noTaxIds`. 확정된 달은 조정 · 명세 잠금. 규칙 테스트 475 통과
- 강사: 카드 "11월분 · 12월 15일 지급 · 실수령 ₩ (세전 ₩)", 내 급여에 명세 판(조정 사유 포함). 확정된 달은 남긴 숫자
- 대표 급여 집계: 위에 "N월분 급여 확정" 줄(세전 · 세금 · 실수령 합), PC 표 수업료 · 수업료 외 · 조정 · 세전 · 세금 · 실수령,
  상세에 조정 넣기(+/− · 사유) · 지우기(두 번) · 세금 3.3%/공제 없음
- 남은 것: 급여 CSV 에 명세 열 없음, 4대보험 직원 공제(공제 없음으로만 처리)

## 2026-11-21 — 급여에 "수업료 외" (확정된 매출 인센 · FC 복지 수업료) + 달 문서 읽기 규칙 버그 (병합 · 배포 전)

- 대표: "급여 집계에 잘 포함돼서 나오는지, 강사가 이해하기 쉬워야 하고 한눈에 잘 보여야 함"
- 계산 `src/features/sales/extra-pay.js`: salesMonths · fcLessonMonths 의 **확정 snapshot 만** 합계에. 확정 전은 금액 없이 "확정 전"
- 강사: 일정 탭 카드 "이번 달 급여 ₩X **+ 인센 ₩Y**", 내 급여 화면 수업료 요약 아래 "수업료 외" 칸(개인 · 그룹 · 환수 · FC) +
  "이번 달 받을 돈 · 확정된 것만" 한 숫자. 수업료 숫자 자체(pay.total)는 그대로 -- 강사/대표 일치 테스트 유지
- 대표 급여 집계: 별도 정산 목록에서 개인매출 · OT · FC 수업료 빠짐(간부 인센 · 바우처 · 노쇼만 남음). PC 타일 수업료 · 수업료 외 ·
  지급 합계, 표에 수업료 외 · 지급 합계 열, 상세에 같은 칸. 폰은 줄에 "+ 인센", 아래 지급 합계. 인센은 사람에 붙어 "전 지점 합계"에서만
- 수업 없이 인센만 있는 강사도 줄이 선다. CSV 에는 아직 수업료 외 없음
- **규칙 버그 같이 고침 (규칙 배포 필요)**: salesMonths · fcLessonMonths 를 문서가 아직 없는 달에 강사 · FC 가 읽으면 `resource.data` Null value error 로
  거부됐다 -- 이번 달 아무것도 안 넣은 강사의 매출 인센 화면이 "읽지 못했어요 (permission-denied)". id 에서 강사를 읽게(`salesMonthOwnerId`). 규칙 테스트 470 통과
- **배포 순서(지시 뒤)**: 규칙 → 웹
- 이전 PR: #266 그룹 인센 5% (Functions confirmSalesMonth + 웹 배포 필요, 병합 전)

## 2026-11-21 — 매출 인센 강사 화면: 개인 · 그룹 반반 두 칸, OT 10% 받음/안 받음 (병합 · 배포 전, 웹만)

- 같은 날 배포: #262 · #263 · #264 (규칙 · Functions confirmFcLessonMonth · 웹), 앱 빌드 브랜치 `release/1-1-59` (1.1.59 · versionCode 82) 푸시
- 대표: "그룹 인센 칸도 크게 반반 나누면 -- 하나에 다 들어가 있게 말고", "OT 10% 금액을 받는지 안 받는지 명확하게, 체크 하나로는 애매함"
- 강사 화면이 개인 매출 인센 칸 · 그룹 인센 칸 두 장(PC 반반, 폰 위아래). 칸마다 자기 합계 · 목록 · 입력 · [+ 추가], 구분 칩도 칸별
- OT 10%: 체크 → [받음 +금액] [안 받음] 두 버튼, 새 줄은 비워 두고 꼭 고르게(`ot_choice_required`). 줄마다 "OT 10% 받음 +12만 원 / 안 받음"
  (FC · 대표 대조 화면의 줄 글도 같은 `entryLine`). 저장 값 · 규칙 · 계산은 그대로
- **배포(지시 뒤)**: 웹만

## 2026-11-21 — 매출 인센: 강사가 제출한 내용 보기 · 제출 뒤 고친 줄 표시 (병합 · 배포 전, 규칙 배포 필요)

- 대표: "강사가 제출 이후에도 다시 수정하거나 어떤 내용을 제출했는지 확인이 돼야 함"
- 고치기는 원래 확정 전까지 됐다(규칙 `salesMonthOpen`). 빠진 것은 "무엇을 제출했나" -- 제출할 때 `salesMonths.submittedSummary`
  (줄 수 · 개인 합계 · 그룹 매출 · 지급 예정 · 줄 id) 를 남기고, 지금 장부와 비교해 제출 뒤 고친 줄 · 새 줄 · 지운 줄을 가린다
- 강사 화면: "제출한 내용 · 11월 10일 09:30" 카드 + 줄마다 "제출 뒤 고침/추가" + 바뀌었으면 [다시 제출] 안내
- FC · 대표 화면: 강사 상세에 "강사 제출 시각 · 그때 합계 · 제출 뒤 바뀜" 한 줄, 강사 줄 옆 같은 표시
- 금액 판정 · 확정에는 쓰지 않는다(표시용). 요약이 없는 예전 제출은 시각으로만 가리고 지운 줄은 모른다
- **배포 순서(지시 뒤)**: 규칙 → 웹. 서버 함수 변경 없음

## 2026-11-21 — FC 복지 수업료: 지점마다 강사 한 명 · 횟수만 (병합 · 배포 전, 규칙 · 함수 배포 필요)

- 대표: "FC는 모두 다 있는 게 아니라서 선택이 불가 -- 각 지점당 한 명만 대표가 정하면 강사가 FC 수업 진행한 걸로 입력, 횟수만"
- #262 의 한 줄씩(FC 고르기 · 날짜) 모델을 걷어냈다. `fcLessons` 컬렉션은 쓰지 않는다(규칙에서 뺐음, 배포 전이라 데이터 없음)
- `fcLessonDesignations/{달}.branches` = {지점: 강사}, 대표 · 총괄만. `fcLessonMonths/{강사}_{달}` 에 진행 · 캔슬 횟수, 지정 강사 본인만
- **가정(대표 확인 필요)**: 8회 상한은 지정 강사 한 달 합계(진행 + 캔슬). FC 를 구분하지 않으므로
- 확정은 서버 `confirmFcLessonMonth` (지정 · 0회 · 8회 · 자기 수업료 · 지점 범위 다시 확인) → 대표 · 총괄 알림함
- **배포 순서(지시 뒤)**: 규칙 → Functions(confirmFcLessonMonth) → 웹. main 의 #262 도 아직 배포 전

## 2026-11-21 — #262 강사 FC 복지 수업료 · 그룹 인센 칸 분리 (PR 만 · 병합 · 배포 전) · 1.1.59 보류

- 1.1.59 빌드 브랜치를 만들던 중 대표가 멈추고 새 요청 → 로컬 브랜치 지우고(올린 것 없음) #262 먼저. **#262 배포 뒤 1.1.59 다시 만들 것** (대표 "이번 것까지 넣고 빌드")
- 대표: "그룹이랑 개인매출인센이랑 다른 칸" · "강사 FC 복지 수업료, 진행 25,000 / 캔슬 15,000, 한 달에 FC 가 받을 수 있는 횟수 총 8회, 따로 입력하는 칸, 한 달에 지정한 강사만"
  + 질문 답: 강사 입력 + FC · 대표 · 총괄 확정 / FC 1명당 진행 + 캔슬 8회 / 대표 · 총괄이 달마다 지정
- **#262** (`feat/fc-welfare-lessons`): functions/shared/fc-lessons.mjs · functions/src/fc-lesson-confirm.js(`confirmFcLessonMonth`) · src/data/repositories/fc-lesson-repository.js ·
  src/features/sales/fc-lesson-view.js. 규칙 fcLessons · fcLessonDesignations(instructorIds + fcUserIds · fcNames -- 강사는 memberships 를 못 읽음) · fcLessonMonths
- 그룹 칸: 요약 개인 인센(구간 + OT) / 그룹 인센 따로, 줄 · 짝도 두 칸
- 테스트: test:rules 470 · functions 440 · build 3969. **배포 순서: 규칙 → 함수 confirmFcLessonMonth → 웹 → 앱 1.1.59**

## 2026-11-21 — #261 매출 인센 2단계 화면 + FC 회원권 발급 알림 · 병합 · 규칙 · 함수 · 웹 배포

- **대표 "병합하고 배포"** → #261 병합(c20e745) → deploy-main test:rules 465 → **규칙 배포**(firestore:rules, foundation) → functions 436 → **함수 confirmSalesMonth · notifyOwnerOnFcIssue 새로 만듦**(비로그인 401 확인) → **웹 배포**(3962 통과, 운영 번들 index-D3Q5lIWd.js 에 새 문구 확인). **앱 빌드는 지시 대기** -- 강사 폰 · 대표 폰 알림함은 새 빌드부터. 실계정 화면 · 실제 확정 · 알림 도착 미확인
- 대표: "2단계 시작하고 FC 가 수강권 발급 때도 알림이 가게"
- **FC 발급 알림**: 트리거 `notifyOwnerOnFcIssue`(functions/src/issue-notice.js, 문구 shared/issue-notice.mjs) -- passes 생성 · 만든 사람 role manager 만 ·
  이관 제외 · 대표 · 총괄 inbox `issue_{회원권}`. 서비스 회차 · 단가 직접 입력 · 잔금이면 제목에 "확인". 실패해도 발급 그대로(issue_notice_failed)
- **화면**: 강사 `MySalesScreen`(업무 → 이번 달 매출 인센) · FC/대표 `SalesBoardScreen`(돈 → 매출 인센). 판정 src/features/sales/sales-board.js,
  저장소 listSalesLedger(이 달 issue · sessionup · handover). 지우기 두 번, 확정 버튼은 두 장부가 같을 때만, FC 에게 "확정하면 대표님에게 알림이 갑니다"
- **알림함 변경**: 대표 · 총괄도 inbox 를 듣는다(전에는 회원 앱 취소 켠 강사만) -- 띠는 일정 탭 위. 수업 없는 알림은 읽음만(NOT_SYNCED 안 띄움)
- 테스트: test:rules 465 · functions 436 · build 3964 · typecheck. 견본 폰 · PC 로 확인. **실계정 · 알림 도착 · 확정 미확인**
- **배포 순서: 규칙 → 함수(confirmSalesMonth · notifyOwnerOnFcIssue) → 웹 → 앱**. 대표 지시 대기
- 남은 것: 확정된 인센을 급여 집계에 별도 칸으로(3단계) · 대표 폰 푸시(teacherPush) · 지난달 엑셀과 한 달 나란히 시범

## 2026-11-21 — #261 갱신: FC 단독 확정 + 대표 알림 · 그룹 인센 개별 확정 (PR 만)

- 대표 결정: "FC 단독 확정 + 대표에게 알림, 대표님에게 알림 간다고 하면 될 듯" · "그룹 인센은 개별, 개인 매출에 포함 안 됨"
- confirmSalesMonth 확정 → 대표 · 총괄(본인 제외) `users/{uid}/inbox` 에 kind `sales_confirmed` 한 줄(누가 · 강사 · 월 · 지급액 내역 · 매출, 회원 이름 없음).
  알림 실패해도 확정 유지 + 진단 `sales_confirm_notice_failed`. 버튼 옆 문구 `CONFIRM_NOTICE_HINT` "확정하면 대표님에게 알림이 갑니다"
- 앱 알림함(teacher-inbox.js 의 inboxRow)은 title · body 를 그대로 그리므로 새 kind 도 보인다 -- 다만 지금 알림함 화면이 대표 계정에도
  뜨는지는 2단계에서 확인할 것. 폰 푸시는 붙이지 않음(teacherPush 스위치 · 앱 빌드 필요)
- 발급 이상 신호 알림(서비스 회차 · 할인 · 표값 다른 단가 등)은 제안만 -- 대표가 고르지 않음, 만들지 않음
- 테스트: 서버 9 · 단위 16 / functions 432 · build 3953 (규칙 변경 없음, test:rules 465 는 앞 커밋 기준)

## 2026-11-21 — #261 갱신: 두 장부가 같아야 확정 · 서버 확정 · 그룹 인센 0.5% (PR 만)

- 대표: "강사 입력 + FC · 대표 입력이 같아야 확정이 되는 구조" → 줄에 side(instructor | office). 강사 본인은 사무실 장부 못 채움.
  확정은 서버 함수 `confirmSalesMonth`(functions/src/sales-confirm.js)만 -- 두 장부를 다시 짝짓고(pairSalesEntries) 같을 때만, 다르면 sides_differ +
  salesMonths.lastCheck(어긋난 줄 id). 자기 매출 확정 금지(own_sales). 규칙: 앱은 confirmed 못 씀, 강사는 자기 장부만 읽음
- 대표: "그룹 인센도 현금가 0.5%, 두 쪽 일치하면 지급" + "회원은 그룹이라서 필라티쳐에는 조회가 안됨" → kind group · group_refund,
  개인 구간 합계에 안 듦(**대표 확인 대기**), OT 없음, 이름 글자 입력(띄어쓰기 · 회원 · 님 무시하고 짝), 앱 기록 대조 없이 두 장부 대조(group_manual)
- 테스트: 단위 15 · 서버 7 · 규칙 8 / test:rules 465 · functions 430 · build 3952. **배포: 규칙 + 함수 필요, 화면(2단계)과 함께 권장**
- 대표 질문 "FC 에게 급여를 온전히 맡기려면 · 수강권을 실수로 더 줄까 걱정 · 대표 알림 → 확정 버튼은?" → 제안: FC 검토 완료 → 대표 알림함(users/{uid}/inbox,
  서버가 씀, 이미 있음) → 대표 지급 확정 + 발급 이상 신호 알림(서비스 회차 · 할인 · 표값 다른 단가 · 기간 예외 · 발급 직후 취소 · 같은 날 두 장). **대표 결정 대기**

## 2026-11-21 — #261 강사 개인매출 인센 1단계 (계산 · 대조 · 저장소 · 규칙, PR 만 · 화면 없음)

- 대표 결정 (기획안 https://claude.ai/artifact/A6Y72EhG13oSxANcm4Xsu5 v2 에 반영): 1 구간 **정액**("400인데 490이여도 400인센") · 2 OT 도 합계 + 10% ·
  3 FC · 대표도 입력 · 4 강사가 낸 매출만, FC 대신 상담은 **반반** · 5 확정 FC · 대표 · 총괄 · 6 **받은 돈만**(잔금은 받은 달에) ·
  7 환불 줄, 지난달 결제 환불은 다음 달 환수 알림 · 8 다음 구간 응원 문구
- **#261** (`feat/sales-incentive-core`): `functions/shared/sales-incentive.mjs`(구간 · OT · 반반 · 환불 · 환수 · cheerLine · 받은 현금가 · 대조 matchEntry · suggestionsFor),
  `src/data/repositories/sales-repository.js`, 규칙 salesEntries · salesMonths(확정 snapshot, 확정 달 잠금, 되돌림 사유). 단위 12 · 규칙 7 · test:rules 464 · build 3949
- 세션업은 원장 `sessionup`(addedPrice · paymentMethod) -- 발급 내역에 줄로 안 나와 대조에 따로 넣음. 양도 회원권은 회원권에 표시 없음 → 같은 배치 `handover.toPassId`
- **배포 대기**: 규칙 배포 필요하지만 화면이 없어 지금은 쓸 사람 없음. 2단계와 함께 규칙 → 웹 → 앱 권장
- **다음(2단계)**: 강사 입력 화면(내 급여 아래, 후보 · 반반 · OT · 환불 줄 · 응원 문구 · 제출) + 대표/FC 확정 화면(현황판 → 돈 → 매출 인센, 대조) · 급여 집계 별도 칸

## 2026-11-21 — #260 발급 내역 최신순 (PR 만) · 강사 매출 인센 기획안

- 대표: "발급내역 이름별로 누가 어떻게 최신이 맨위로" → **#260** (`feat/issue-latest-first`): 발급자 안의 줄은 새것부터, 발급자는 최근에 판 사람부터.
  CSV 는 오래된 것부터 그대로. build 3938 통과. 병합 · 배포 전
- 대표: 엑셀(개인 결제 매출 입력 · 개인매출 인센 기준표) 사진 + "강사 매출 인센 집계 화면, 인센은 강사가 직접 입력, OT 인센이면 매출 10% 추가,
  기준은 무조건 현금가, 기존 규칙과 달라지는지 대표 입장에서 더블체크 · FC 고려해서 생각해줘"
  → 기획안 https://claude.ai/artifact/A6Y72EhG13oSxANcm4Xsu5 (원본 docs/proposals/sales-incentive.html, 커밋 안 함). 코드 안 고침
- 조사 결과: 인센은 지금 앱 밖(급여 집계의 PAYROLL_EXCLUDED "개인매출 인센 · OT 인센 … 별도 정산"). 현금가 = 회원권의 netContractPrice
  (카드 · 이체 · 기타 ÷1.1, 현금 그대로, 복합은 나눠서). 세션업은 같은 회원권에 회차 · 금액(addedPrice)을 더하는 원장 기록이라 **발급 내역에 줄로 안 나옴**.
  "판 강사" 기록은 없음(발급자 = FC, 담당 강사만). OT 표시 근거 없음
- 기획 요지: 앱이 내 담당 회원의 이달 발급 · 세션업을 먼저 채움 → 강사는 확인 · 구분 · OT 만 → 제출 → 대표 대조(matched · amount_mismatch · no_record ·
  double_claim · cancelled_pass · not_a_sale · ot_unverified · unclaimed) → 확정 잠금 → 급여 집계에 별도 칸
- **대표 결정 7개 대기**: 구간표 정액/비율(450만 → 16만/18만) · OT 결제도 구간 합계에 포함 · 앱이 먼저 채움 · FC 발급분도 강사 인센 · 확정은 대표 · 총괄 ·
  잔금 처리 · 확정 뒤 취소는 다음 달에서 차감. 구현은 규칙 배포 + 폰 앱 빌드 필요

## 2026-11-21 — #258 누름 반응 · #259 현황판 웹 배치 2단계 · 병합 · 웹 배포

- **대표 "병합하고 웹 배포"** → #258 병합(39f18ae) → #259 에 main 합침(충돌 0, 3937 통과) → 병합(bb33967) → deploy-main `npm run deploy:web`(3935 통과), 운영 번들 index-Cxgb_2nV.js 에 ui_tap_slow · 급여 PC · 발급 PC · 그룹 급여 달 칸, CSS 에 touch-action 확인. 규칙 · 함수 없음. 폰은 다음 앱 빌드 때. **다음: 대표 기기 진단의 ui_tap_slow 로 0.5초 원인 확정**
- 대표: "2단계 진행해주고 눌렀을 때 뭔가 반응이 0.5초 느림" + "강사 쪽에서 변경될 게 있나?" → 2단계는 강사 화면 변화 없음
  (급여 · 발급은 대표 · 총괄, 그룹 급여 정산은 FC 도 봄). 강사에게 보이는 것은 #255 권장 문구뿐(폰 1.1.58)
- **#258** (`perf/tap-latency`): 견본 화면을 브라우저에 띄워 재니 메뉴 전환 0.01~0.02초 -- 화면 코드는 빠름, 실기기 원인 **미확정**.
  `touch-action: manipulation`(두 번 누르기 확대 대기 차단) · 버튼 :active 흐려짐 · 레이더 미리 읽기 requestIdleCallback ·
  진단 `ui_tap_slow`(feature ui_latency, tapDelayMs/renderMs 따로, 200ms 이상, 글자 대신 data 열쇠). **배포 뒤 진단 숫자로 원인 확정할 것**
- 실계정 없이 띄우는 법: 개발 서버도 로그인 화면이 뜬다(설정이 박혀 있음). 견본 화면(createAppScreenSmokeCases)을 임시 html 로 띄워 쟀다 -- 임시 파일은 지움
- **#259** (`feat/aggregate-stage2`): 급여 집계 PC(요약 4칸 · 지점 칩 "전 지점 합계" 먼저 · 강사 표 · 오른쪽 상세 = PayrollInstructorRow 그대로),
  발급 내역 PC(지점 칩 · 발급자 표 · 오른쪽 발급 목록), 그룹 급여 정산 달력 칸 → ‹ 달 ›, 고르기 칸 → 지점 칩. 폰 급여 · 발급은 그대로
- build: #258 3934 · #259 3933 통과. PC 견본 확인, 실계정 · 그룹 급여 정산 화면 미확인. 둘 다 main 기준, 따로 병합 가능
- **다음(3단계)**: 별점 · 만료 회원 · 앱 설치 현황 · 감사 로그 기간 · 문구 통일, 강사 한 장

## 2026-11-21 — #256 · #257 레이더 바로 뜨게 · 현황판 웹 배치 1단계 · 병합 · 웹 배포

- **대표 "병합하고 웹 배포"** → #256 병합(f7c2901) → #257 대상 main 으로 바꿔 병합(3d85431) → deploy-main `npm run deploy:web`(3928 통과), 운영 번들 index-BmS9hGwE.js 에 새 문구 확인. 규칙 · 함수 없음. 폰은 다음 앱 빌드 때 (release/1-1-58 에는 없음). 실계정 화면 미확인
- 대표 "추천대로 1단계" (제안 페이지 https://claude.ai/artifact/MFYw7pnRXq3HTYs17NvG3D 의 결정 4개 추천안 승인).
  **#257 은 #256(perf/radar-instant) 기준** -- #256 먼저 병합
- 메뉴(대표 · 총괄): 현황판(레이더 · 기록 현황 · 비포애프터 공유 · 별점 · 만료 회원 · 앱 설치) · 돈(급여 · 발급 · 그룹 급여) · 관리 · 점검 · 대표 설정.
  기록 현황 / 비포애프터 공유 메뉴 분리(`before-after-board`). 강사 · FC 업무 묶음 그대로
- PC(1024px 이상, `useWideViewport`, SSR 기본은 좁은 쪽): 더보기가 메뉴 | 화면 두 칸 (`wideShell`, 견본은 `wideLayout`)
- 현황판 틀: `SummaryTiles` · `BranchTabs` · `InstructorTable`(정렬 `features/records/aggregate-table.js`) · `AggregateSplit`(오른쪽 상세) -- 세 화면 적용, 폰은 카드 그대로
- build 3930 통과, typecheck 0. PC 견본 1280 너비로 확인, 실계정 미확인
- **다음(2단계)**: 급여 집계 · 발급 내역을 표로, 그룹 급여 정산의 달력 칸 · 고르기 칸을 공용 기간 · 지점 칩으로

## 2026-11-21 — #256 레이더 바로 뜨게 · 지점별 · 웹 취합 화면 배치 제안 (PR 만 · 병합 · 배포 전)

- 대표: "읽는 중이 왜 이렇게 오래 걸려? 누르면 바로 뜨게" -- 원인: 레이더가 열 때마다 회원 · 회원권 · 두 달치 원장 전부를 새로 읽고 여덟 가지를 다 받은 뒤 그림.
  비포애프터 집계 함수는 서버 기록상 0.2초(처음 깨어날 때 3초)라 주범 아님
- **#256** (`perf/radar-instant`, 웹만): 센터 운영 메뉴가 열리면 미리 읽기(운영 앱만, `prefetchRadar`, 5분) · 지난 결과 메모리 기억 · 회원 · 회원권 · 차감이 오면 바로 그림 ·
  원장 대신 차감 · 되돌림만. 모르는 신호는 신호로 안 침(`record_rate_pending`). 실계정 속도 미확인
- 대표: "항상 취합하는 거 나올 땐 지점별로 강사 하나씩" → 같은 PR 에 레이더 · 강사 기록 현황 · 비포애프터 공유 현황 지점 칩 + 강사 하나씩.
  공용 `features/records/branch-groups.js`. 메모리 branch-first-aggregates
- 대표: "급여 집계나 여러 취합 화면 웹 기준으로 깔끔하게 -- 구조 · 배치 제안부터" → 제안 페이지 https://claude.ai/artifact/MFYw7pnRXq3HTYs17NvG3D
  (원본 docs/proposals/aggregate-web-layout.html, 커밋 안 함). PC 메뉴 | 화면 | 상세 세 칸, 모든 현황판 같은 다섯 줄(도구 줄 · 요약 · 지점 · 강사 표 · 상세),
  메뉴 재묶음(현황판 · 돈 · 관리 · 점검 · 대표 설정), 3단계. **대표 결정 4개 대기** (묶음 이름 · 기록/비포애프터 나누기 · 오른쪽 칸 · 강사 한 장)
- 조사 메모: 취합 화면 11개, 달 고르기 5종, 표는 담당 강사의 서비스 보정 표 하나뿐, 센터 운영은 PC 에서도 한 칸(최대 1,280px)

## 2026-11-21 — release/1-1-58 (빌드 · 업로드는 대표)

- 대표: "앱빌드하게 해줘". release/1-1-57 + main ecbde01(#254 · #255) + 버전: 강사 1.1.58 · versionCode 81 · iOS MARKETING_VERSION 1.1.58 · 허용 브랜치 추가 (3501508). 병합 충돌 0
- 들어간 것: **권장 문구(#255, 수업 후 탭 일지 칸 위 -- 수업기록 3번에 1번 · 비포애프터 한 달에 한 장)** · 재등록 레이더(#254, 대표 화면)
- test:android-release 11 · build 3918 0 fail, typecheck 0. 네이티브 설정 · 의존성 변화 없음 (웹 코드만)
- Codemagic 시작 · 스토어 업로드는 대표. 1.1.57 을 아직 안 올렸으면 1.1.58 만 올리면 된다 (81 이라 겹치지 않음)

## 2026-11-21 — #254 재등록 레이더 · #255 권장 문구 · 병합 · 웹 배포

- 대표가 붙여 넣은 기획 둘(재등록 레이더 · 재등록 상담 준비 카드) → 조사 뒤 추천안 승인("추천대로 진행"). 결정 넷:
  레이더 1차는 서버에 있는 신호만 / 회원별 수업기록 공백은 서버 저장 켤 때 / 상담 카드는 법률 검토 → 서버 저장 뒤 / 재등록률은 대표 · 총괄 · 점장만
- **대표 원칙 (같은 날)**: "강사들이 추가로 뭘 하지 않아도 그냥 하다 보면 알려주는 느낌. 강사 일이 많아지면 안 됨. 수업일지를 꼼꼼히 적을수록 AI 가 할 말이 많아지게."
  → 강사용 새 화면 · 새 입력 금지, 이미 보는 자리에 얹는다. 메모리 no-extra-instructor-work
- **#254 재등록 레이더** (`feat/renewal-radar`, 웹만): 더보기 → 센터 운영 → 회원 · 회원권 → 재등록 레이더 (대표 · 총괄). 판정 `features/records/renewal-radar.js`
  - 대상: 잔여 3회 이하 · 만료 14일 안 · 다 못 씀 (`renewal-forecast.mjs` 재사용). 신호: 출석 줄어듦(4주 대비 절반 이하) · 14일 넘게 출석 없음 ·
    비포애프터 60일 넘음/받은 적 없음(앱 연결 회원만) · 30일 보낸 말 없음. 강사 줄: 기록률(폰 보고, 10일까지 지난달) · 재등록률(90일, 5명 미만이면 명수)
  - 못 읽은 신호는 빼고 코드로 말함. 재등록 결과가 비면 `renewal_candidates_empty` 안내 → **대표가 재등록 알림 스위치 켜고 [지난 6달 채우기]**
  - 점장 · 강사용 레이더는 안 만듦 (강사는 브리핑 한 줄만). 견본 화면 폰 너비로 확인, 실계정 미확인
- **#255 권장 문구** (`feat/record-nudges`, 웹 + 앱 빌드): 수업 관리 수업 후 탭 · 완료 화면, 일지 칸 위에 저절로. 판정 `features/records/record-nudges.js`
  - 수업기록 3번에 1번: 앞 출석 2번이 기록 없이 지나갔고 이번도 없으면 (`record_every_3`). 기기 일정 · 기록만
  - 비포애프터 한 달에 한 장: 첫 출석 30일 이상 + 이 강사가 보낸 카드 없음/30일 지남 (`before_after_never_sent` · `before_after_monthly`).
    `teacherList` 회원마다 10분에 한 번, 공유 꺼짐이면 안 뜸, 실패는 진단 `before_after_nudge_read_failed` 만
  - 문구가 뜬 화면 · 실기기 미확인
- **대표 "병합하고 웹 배포"** → #254 병합(2b8bd68) → #255 에 main 합침(App.jsx import 한 줄 충돌, 둘 다 남김, 3918 통과) → 병합(ecbde01) → deploy-main 에서 `npm run deploy:web`(3916 통과), 운영 번들 index-CCF0_4i2.js 에 새 문구 셋 확인. 규칙 · 함수 없음. **#255 는 폰 앱 다음 빌드에 들어가야 강사 폰에 뜬다** (release/1-1-57 에는 없음). #255 Vercel 미리보기는 병합 때 아직 배포 중이었음
- 둘 다 main 기준이라 따로 병합 가능. 테스트: #254 3913 · #255 3907 통과 0 실패, typecheck 통과
- **남은 것**: 상담 준비 카드(처음 vs 지금, 강사 문장을 골라 오고 서버가 원본 대조, 브리핑에 저절로 · 기록 많을수록 풍성) -- 법률 검토 → 서버 저장 뒤.
  회원별 기록 공백 신호도 그때

## 2026-11-21 — release/1-1-57 (빌드 · 업로드는 대표)

- release/1-1-56 + main 90f70a7(#249 ~ #253) + 버전: 강사 1.1.57 · versionCode 80 · iOS MARKETING_VERSION 1.1.57 · 허용 브랜치 추가 (14bc9de)
- 들어간 것: 누적 넣기(#249) · 동기화 14일 · 상태 표시(#250 · #251) · **수업기록 숫자 보고(#252, 폰 앱만)** · 비포애프터 현황(#253, 웹 전용)
- test:android-release 11 · test:node 3900 0 fail, typecheck 0, vite build 통과. 1.1.56 을 이미 올렸더라도 80 이라 겹치지 않음

## 2026-11-21 — #253 비포애프터 공유 현황 · 병합 · 함수 · 웹 배포

- 대표: "비포애프터도 회원별로 잘 보내고 있는지". 강사 기록 현황 화면 아래 칸. 판정 `features/records/before-after-board.js`
- 서버 `beforeAfterShareStats` (대표 · 총괄만) -- 카드마다 강사 · 회원 id · 상태 · 시각 · 열람만, 사진 · 코멘트 · 회원 계정 · 이름 없음
- 담당 회원 = 보관 아님 + instructorIds + 쓸 수 있는 회원권. 앱 미연결은 "안 보냄" 과 따로. 보낸 뒤 거둔 카드도 보낸 것
- **배포 순서: 함수(beforeAfterShareStats) → 웹**. 앱 빌드 · 규칙 불필요. functions 423 · test:node 3900 0 fail. 화면은 아직 안 봄
- 대표 지시로 병합 90f70a7 → 함수 beforeAfterShareStats 새로 만듦(asia-northeast3) → 웹 배포(index-DVQkoUg5.js, 3900 pass)

## 2026-11-21 — #252 강사 기록 현황 · 병합 · 규칙 · 웹 배포

- 대표: "강사들 회원관리 기록 남기는지, 누가 안 하고 누가 잘하는지 대표 화면에서". 더보기 → 센터 운영 → **강사 기록 현황** (대표 · 총괄)
- 수업기록 원문은 폰에만 있다(서버 저장 스위치 꺼짐). 그래서 폰 앱이 **숫자만** `recordActivity/{uid}_{YYYY-MM}` 에 올린다
  (이 달 · 지난달, 출석 done 회원 1명 = 1건, 확정 기록 / AI 초안 / 없음). 웹은 안 올린다. 판정 `features/records/record-activity.js`
- 회원에게 보낸 말: 서버 원장 차감(보정 · 심사용 제외)과 lessonNotes 를 수업 · 회원으로 맞춤 -- 앱 빌드 없이 바로 보인다
- 1.1.57 의 탭 ~ 앱이 숫자를 올리기 전까지 줄에 "폰 앱이 아직 알려주지 않음 (no_device_report)". release/1-1-56 에는 없다
- **배포 순서: 규칙(recordActivity) → 웹 → 앱 1.1.57**. 규칙 테스트 0 fail, test:node 0 fail. 화면은 브라우저에서 아직 안 봄
- 처음 Vercel 이 실패: 저장소(src/data)가 features 모듈을 불러와 typecheck 범위로 record-store.js 등이 끌려 들어옴 →
  저장소에 값 두 개를 따로 두고 테스트로 같은지 고정 (9a745b3)
- 대표 지시로 병합 09e86ab → 규칙 배포 → 웹 배포(번들 index-CWTMY-kG.js, 테스트 3897 pass). **남은 것: 앱 1.1.57 빌드(수업기록 칸)**
- 대표 추가 질문: 비포애프터도 회원별로 보내는지 -- beforeAfterShares 는 서버 전용(규칙 read false)이라 대표용 callable 이 필요

## 2026-11-20 — #250 · #251 일정 동기화 범위 14일 · 상태 표시 · 병합 · 웹 배포

- 율하 보현 점장 · 현지 부원장 웹에 수업 0. 확인한 것: 일정 동기화 스위치 "전체", 김보현 폰 1.1.55(247) 최신, 같은 계정,
  PC 시간 정상(11/20 16:56), 데이터 상태의 로그인 · Firebase 정상. **원인 미확정** -- 앱이 받기 상태를 화면에 안 보여 줬다
- #250: `SYNC_WINDOW.pastDays` 7 → 14 (확정 기간과 같게, 테스트가 두 숫자를 견준다)
- #251: `sync-status-view.js` -- 꺼짐 · 준비 중 · 받는 중 · 받지 못함(원본 코드) · 받음 0건(`server_empty`) ·
  명부에서 못 찾은 회원(`unmatched_clients`) · 받음 N건. 일정 탭 빈 화면에 늘, 수업 있으면 오류 · 경고만 맨 위, 데이터 상태에 칸
- 배포: main 1962b5d → 웹(테스트 3892). **다음 할 일: 보현 점장 웹의 그 한 줄을 받아 원인 확정**
- 앞서 "스위치가 꺼졌다" · "PC 시간" 두 추측은 틀렸다 (스위치 전체, 시간 정상)

## 2026-11-20 — #249 누적 넣기 · 병합 · 웹 배포 / 폰 일정이 웹에 안 보이는 이유

- #249 병합(27014d1) → 웹 배포, 운영 번들 index-Cq8Fo6SZ.js (CDN 캐시 때문에 잠깐 옛 번들이 보였다). 누적 문서가 없는 강사 줄에
  "누적 넣기" -- `adjustInstructorTotal(createIfMissing)`, 규칙 변경 없음. release/1-1-56 에는 없다
- 율하 보현 점장: 앱 수업을 웹에서 확정하려니 "등록된 수업이 없다". 원인(코드): 폰 일정은 **일정 동기화 스위치
  (runtimeConfig/scheduleSync)가 켜진 계정만** 서버로 보내고(`schedulePublishAllowed`), 웹도 켜진 계정만 받는다. 켜져 있어도
  받는 범위가 지난 7일(`SYNC_WINDOW.pastDays`)이라 11/12 는 안 온다. **앞서 "웹에서 확정하라" 고 한 안내는 틀렸다.**
  대안: 웹 **출석 체크**(강사도 됨, instructorId = 로그인한 강사, 날짜 칩 14개)로 11/12 차감. 그 뒤 폰에서 같은 수업을 또
  확정하지 않게 할 것. 스위치 상태는 브라우저 창이 숨겨져 확인 못 함

## 2026-11-20 — 앱 빌드 브랜치 `release/1-1-56` (대표: "지금까지 수정한걸로 앱빌드할게")

- `release/1-1-56` = release/1-1-55 + main 7fe1d29(#240 ~ #248) + 버전(강사 1.1.56 · versionCode 79 · 허용 브랜치). 보니따 그대로.
  커밋 719d854. 병합 충돌 0, `test:android-release` 11 · build(테스트 3885) 통과
- 폰에 들어가는 것: 듀엣 짝 "이번 회원권" 칸(#240), 급여 기준 누적 칸(#241 · #242), 보관 회원 삭제 · 연락처 실패 사유(#243),
  강사 관리 이메일(#244), "계정 교체됨"(#247), **확정 기간 14일(#248)** -- 폰은 이 빌드부터 14일
- Codemagic 빌드 · 스토어 업로드는 대표. 1.1.55 를 아직 안 올렸으면 1.1.56 만 올리면 된다
- 율하 11/12 김민정 · 성승현(듀엣, 김보현): 서버 이력에 11/12 차감 없음(11/2 · 5 · 9 · 16 · 19 만) -- 확정이 저장 안 됨.
  실패 이유는 화면이 없어 미확정. 웹에서 11/26 저녁까지 확정 가능

## 2026-11-20 — #248 수업 확정 기간 7일 → 14일 · 병합 · 규칙 · 웹 배포

- 율하 김혜은 11/6 수업이 `occurred_at_too_old` -- 규칙이 대표에게도 7일을 적용해 늦은 확정 길이 없었다. 대표 "기간을 14일로"
- 규칙 원장 `occurredAt` 창 14d · 앱 `DEDUCT_BACKDATE_LIMIT_DAYS = 14`(확정 검사 · 큐 마감 · 출석 체크 날짜 칩 14개) · 거절 문구 14일
- 배포: 병합 7fe1d29 → 규칙(452 통과) → 웹(운영 번들 index-C74vae9B.js 일치). **폰 앱은 새 빌드 전까지 7일** -- 앱이 서버에
  보내기 전에 7일을 먼저 검사한다. 김혜은 11/6 건은 14일 마감이 11/20 이라 웹에서만 확정 가능
- 11/12 김민정 · 성승현 "확정 눌렀는데 대기": 원인 미확정. 누른 직후 화면(문구 · 코드)을 받기로 함. "대기" 는 기기 일정에
  `orgSettledAt` 이 없다는 뜻 -- 확정이 저장되지 않았다

## 2026-11-19 — #247 "swapped" 상태 문구 · 병합 · 웹 배포 / 안혜원 급여 조사

- 대표 "병합하고 웹 배포" → #247 병합(2f1ae1b), 웹 배포, 운영 번들 index-B5nVbAvY.js 일치. `MEMBERSHIP_STATUS_LABELS` 에
  `swapped: "계정 교체됨"` (교체 함수가 적는 값이 빠져 강사 관리에 영어로 보였다)
- 안혜원(좌동) 조사, 대표 웹 화면 보기만: 계정 3개(현재 hyewon006400 · 교체된 jgandhw74 · "안혜원 (삭제된 옛 계정)").
  대표 급여 집계 11월 91회 · ₩2,500,000(30,000×45 + 25,000×46)으로 한 줄. 강사 앱 영상(18:17)은 ₩2,060,000 --
  **44만 원 차이 원인 미확정**. 강사 앱 "자세히 보기" 캡처를 받기로 함. 데이터 직접 읽기는 이 PC 에 Admin 자격이 없고,
  브라우저에서 SDK 를 따로 띄우는 것은 권한 확인이 막았다

## 2026-11-19 — #243 ~ #246 병합 · 규칙 · 함수 · 웹 배포

- 대표 "모두다 병합및 배포" → #243 · #244 · #245 병합. 웹 배포를 막은 테스트 줄바꿈 수정 #246 은 "병합하고 웹배표" 로 따로 지시
- **#243 보관된 빈 회원 삭제**: 정미혜 회원 두 벌 -- 보관된 쪽이 맞는 번호(4915)를 들고 있어 번호 변경이 `phone_duplicate`.
  화면은 `functions/invalid-argument` 만 보였다(겉 code 를 details.code 보다 먼저 읽음 → `serverCodeOf`).
  callable `deleteArchivedClient`: 대표 · 총괄만, `archived === true` 이고 회원권(clientId · clientIds) · lessons · lessonRecords ·
  lessonNotes · memberCancellations · memberSummaries 가 0 일 때만. 회원 앱 연결은 끊고, `clientDeletions` 에 사본(규칙 catch-all 로 닫힘).
  **정미혜 정리는 대표가 할 일**: 보관된 쪽 삭제 → 쓰는 쪽 번호를 010-4915-5730 으로
- **#244 강사 관리 이메일**: callable `listCentreMemberEmails`(대표 · 총괄, 이 센터 소속 uid 만, 100개). 목록 · 수정 · 계정 교체 고르기 ·
  강사 추가(같은 이름 경고를 재직자까지)에 로그인 이메일
- **#245 교체 강사 내 급여 permission-denied** (장유점 이예진 강사): 급여 화면이 `previousUids` 원장도 읽는데 원장 그룹 규칙이
  본인 uid 만 열어 둠 → **교체한 강사 전부** 막혀 있었다. 규칙에 `previousUidsOf` 추가. 이예진 강사가 교체 계정인지는 데이터로 미확인
- **#246**: #243 배선 테스트 정규식이 `\n` 만 받아 CRLF 체크아웃(deploy-main)의 prebuild 에서 실패 → `\r?\n`.
  **교훈: 배선 테스트 정규식의 줄바꿈은 `\s*` 나 `\r?\n`**
- 배포: 규칙(`firestore:rules`, 451 통과) → 함수 `deleteArchivedClient` · `listCentreMemberEmails` 생성(`firebase.ai-gateway.json`) →
  웹(main 503bad3, 운영 번들 index-DUKzEc-z.js 일치). 실제 화면 · 실기기 전부 미확인. 폰 앱에는 #240 ~ #246 화면 변경이 다음 빌드에
  (급여 규칙은 앱 빌드 없이 적용)

## 2026-11-18 — #242 "급여 기준 누적" 칸이 실제 화면에서 안 보이던 것 · 병합 · 웹 배포

- 대표 스크린샷(황혜린): 회원권과 이력 사이에 칸이 없음. 더보기 → 회원 상세(ClientDetail)는 passStore 를 넘기지 않는데 #241 칸은
  넘겨받은 저장소에 read 가 있을 때만 그렸다 (스모크는 넘겨서 못 잡음) → 없으면 createFirestorePassStore() 사용
- #242 병합(dc6b2ad) → 배포 성공, 운영 번들 index-DY1OzdE9.js. 실제 화면 미확인
- **교훈:** 새 칸이 기본값 없는 prop 에 기대면, 운영 호출부가 그 prop 을 넘기는지 먼저 본다

## 2026-11-18 — #241 급여 기준 누적 고치기 · 병합 · 웹 배포 (대표: "병합하고 배포해줘")

- 대표: 율하 · 김진희 · 황혜린은 이미 20회 이상 수업했는데 "20회 미만 신규 단가"로 차감됨 → 강사-회원 누적(instructorClientTotals)이 앱 이전 수업을 덜 담고 있음
- 고치는 통로 `adjustInstructorTotal`(누적 + 감사 한 배치, expectedSessions, 사유 열거값)과 규칙은 이미 있었고 화면만 없었다 →
  센터 회원 상세(대표 · 총괄매니저)에 "급여 기준 누적" 칸 + [누적 고치기]. 듀엣은 짝 누적도 함께 (판정은 둘 중 적은 쪽). 규칙 변경 없음
- #241 병합(3a62e08) → `npm run deploy:web` 성공, 운영 번들 index-BzvyvOVz.js 에 새 문구 확인
- **남은 것:** 세 회원의 실제 횟수 입력은 대표가 화면에서 (운영 데이터 직접 수정 안 함). 이미 신규 단가로 확정된 지난 급여는 그대로 -- 차액 처리는 대표 결정. 실제 화면 미확인

## 2026-11-18 — #240 2:1 짝 회원 카드 "이번 회원권" 막대 · 병합 · 웹 배포 (대표: "병합웹배포해줘")

- 현장 제보: 양홍순 · 강태임 듀엣인데 강태임 카드에만 "이번 회원권 · 4번째 등록 · 70회 중 15회 사용" 막대가 보임
- 원인: `journeyForClient` 가 회원권을 `clientId` 로만 골랐다. 2:1 은 한 사람 이름으로 발급되고 짝은 `clientIds` 에 붙는다.
  회원권 카드(`passCardsForClient`)는 이미 `passBelongsTo` 라 상세 화면은 맞았다 → 같은 기준으로 바꿈. 테스트 `tests/membership/duet-partner-journey.test.js`
- #240 병합(4cb571d) → `npm run deploy:web` 성공, 운영 번들 index-BWH9uU3P.js = 새 빌드. 실제 계정 화면은 미확인. 앱(폰)은 다음 빌드에 들어간다 (release/1-1-55 에는 없음)
- **남은 것:** 카드의 "다음 예약" 은 보는 사람 기기의 일정에서만 찾는다 -- 매니저 · 대표가 보면 다른 강사 담당 회원은 예약이 있어도 "없음". 손대지 않음

## 2026-11-17 — #239 병합 · 웹 배포 · 앱 빌드 브랜치 `release/1-1-55` (대표: "병합웹배포하고 앱빌드바로해줘")

- #239 병합(a747093) → `npm run deploy:web` 성공, 운영 번들 index-BIfII89z.js 에 새 등록 · AI 카드 · 수업 관리 문구 확인
- `release/1-1-55` = release/1-1-54 + main a747093(#237 ~ #239) + 버전(강사 1.1.55 · versionCode 78 · 허용 브랜치). 보니따 그대로.
  충돌 3 파일은 main 쪽으로 -- release 에만 있던 34311c8(옛 듀엣 출석 버튼 하나로)은 #237 이 바꾼 옛 화면 수정이라 웹과 앱을 같게 둠
- 3,870 + 안드로이드 릴리스 검사 11 통과. 네이티브 · 의존성 변화 없음. codemagic.yaml 자동 시작이 꺼져 있어 **Codemagic 시작 · 스토어 업로드는 대표**
- 1.1.54 를 아직 올리지 않았다면 1.1.55 만 올리면 된다 (1.1.54 내용이 모두 들어 있다)

## 2026-11-17 — #239 일정 등록 개편 · 회원 상세 AI 요약 카드 (병합됨)

- 제안 페이지(https://claude.ai/artifact/X1B3mZ53G2EG8xHimPDzge) 네 가지 그대로 대표 승인. 브랜치 `feat/register-member-ai`
- 등록: 회원 → 날짜·시간·길이 한 줄 → 유형(개인·듀엣·그룹 + 관리 30·50, 상담·휴무는 링크) → 기구 접힘 → 아래 고정 버튼.
  새 일정만 회원권으로 유형 채움(2:1 → 듀엣+짝, 관리권만 → 관리). 시 → 분 이어 고르기. 지난 수업 시간은 버튼으로만
- 회원 상세: "AI 요약" 카드(꼭 기억할 것 · 최근 흐름 · 계속 확인 중, 근거 날짜 · 기록 N건 · 업데이트 날짜). 동의 카드 · 상담 소재 버튼을
  카드 안으로. 보이는 조건 = 동의 카드와 같음 → 스위치 꺼진 지금은 변화 없음. 색 토큰 aiInk · aiSurface · aiLine 추가
- 중복 정리 4건(동의 문구 · 상담 소재 버튼 · AI 표시 · 새 일정 부제 날짜). 모션은 transform · opacity, 펼치기만 grid-rows + contain
- `npm run build` 3,870 통과. 실기기 미확인

## 2026-11-17 — #237 수업 관리 화면 개편 (대표 지시서 + 목업) · 병합 · 웹 배포됨

- 대표 지시 "Pr병합배포바로해줘" → #237 병합(47e4464). 첫 배포가 lint:runtime 에서 멈춤 -- 설정에 없는 규칙
  `react-hooks/exhaustive-deps` 를 가리키는 eslint 주석 한 줄. #238 로 고침, 대표 "병합하고웹배포" → 병합(ae23b35) · `npm run deploy:web` 성공.
  운영 번들 index-De1P4w5C.js 에 새 화면 문구 확인. **교훈: PR 전에 vite build 가 아니라 `npm run build`(린트 포함)를 돌린다**
- #237 의 Vercel 미리보기 실패는 로그(로그인 필요)를 못 봄. Firebase 미리보기 · deploy 검사는 통과
- 앱(폰)에는 아직 없다 -- 다음 앱 빌드에 들어간다. release/1-1-54 에는 없음

- 브랜치 `feat/lesson-manage-redesign`(작업 폴더 `.codex-worktrees/lesson-manage`). 기능은 그대로, 배치 · 기본값만:
  회원 요약 카드 → [수업 전 | 수업 후] 탭 → 하단 고정 버튼. 완료 화면(다음 주 같은 시간 등록 · 나중에 할게요 · 작은 처리 되돌리기)
- **동작이 바뀌는 곳 둘** (지시서대로, 대표 확인 필요): 출석이 기본값(안 고른 회원은 확정할 때 출석으로 적힘),
  노쇼는 기본 1회 차감(전에는 고르기 전까지 확정 잠김 -- 11-06 결정). 출석 화면 · 처리 큐 쪽 안전망은 그대로
  → **대표 확인 "지시서대로해줘" (11-17)**: 둘 다 지시서대로 간다
- 확정 순서: 안 고른 사람 → 노쇼 차감 → 저장 뒤 확정 (`lesson-manage-view.js` 의 nextConfirmStep, 6초 넘게 멈추면 `confirm_*_stalled`)
- 브리핑은 이제 스위치와 상관없이 세 덩어리. 회원 요약(서버 · AI)만 lessonBriefingV2 가 켜진 계정에 얹힘
- 잔여 · 만료는 이번에 빠질 회원권에서 읽는다. 회원 카드 잔여는 관리권까지 합친 값이라 다르면 "전체 합계" 도 적음 ("잔여 160회" 의 유력한 원인)
- **남은 불일치**: 재등록 알림 줄의 만료 = 쓸 수 있는 회원권 중 가장 늦은 것, 회원 카드 만료 = 다음에 쓰일(가장 이른) 것. 안 바꿈 -- 서버 알림 기준도 함께 바뀐다
- 테스트 3,855 통과. 폰 크기 미리보기로 확인, **실기기 · 실계정 미확인**

## 2026-11-16 밤 — 앱 빌드 브랜치 `release/1-1-54` (대표: "지금바로 시작해줘")

- release/1-1-53 + main 3af0df6(#215 ~ #236) 합침(충돌 0) + 버전: 강사 1.1.54 · versionCode 77 · 허용 브랜치 추가. 보니따 그대로
- 강사 테스트 3843 통과. 1.1.53 이후 네이티브 설정 · 의존성 변화 없음 (웹 코드만)
- Codemagic 시작 · 스토어 업로드는 대표. 새 기능은 전부 스위치 꺼진 채 들어간다
- 동의 방식은 대표 결정으로 "강사가 안내하고 기록" 그대로. 문구 · 처리방침(#235)은 동의 받기 시작 전에 확정

## 2026-11-16 밤 — #236 AI 로 보내는 기록 번호를 임시 번호로 (병합 · Functions 4개 재배포됨)

- 서버 기록ID(강사계정_기기기록_지문)가 근거용으로 OpenAI 에 가던 것을 r1, r2 … 로 바꿔 보내고 서버에서 되돌림
- main `3af0df6`, Functions 411 통과 뒤 refreshMemberSummaryOnRecord · sweepMemberSummaries · rebuildMemberSummary ·
  consultTalkingPoints 재배포 성공. 스위치가 꺼져 있어 운영에서 계정 번호가 실제로 나간 적은 없다
- 남는 것: 강사가 쓴 본문 속 신상 정보(다른 사람 이름 · 직장)는 기계로 다 못 막음 -- 강사 안내로 보완

## 2026-11-16 저녁 — 권한 규칙 · 서버 함수 배포됨 (대표 지시 "규칙서버함수도배포")

- main `f1ec2b4`, deploy-main 에서 `npm run test:rules` 449 통과 뒤 규칙 배포 (10:38:30Z 릴리스)
- Functions 9개 성공: aiGateway · updateRuntimeConfig (update), 회원 요약 3 · 재등록 3 · consultTalkingPoints (create). 직후 오류 로그 없음.
  docs/ai-gateway-deploy-log.md 에 기록
- 이제 운영 스위치 화면에서 새 스위치(수업기록 서버 저장 · 서버 읽기 · AI 회원 요약 · 새 브리핑 · 재등록 알림 · 상담 소재)를 저장할 수 있다.
  **전부 꺼진 채.** 켜는 순서는 대표 확인 뒤: 동의 문구 법률 검토 → 서버 저장(시범 1~2명) → 비교 일치 → 읽기 → 요약 판정 → 브리핑 → 상담 소재.
  재등록 알림은 일찍 켜도 됨 -- 켠 뒤 [지난 6달 채우기]
- 밤 정리(sweepRenewalCandidatesNightly 04:30 · sweepMemberSummaries 15분)는 스위치가 꺼져 있으면 아무것도 안 한다
- 폰 앱은 새 빌드(1.1.54) 전까지 이번 기능 없음

## 2026-11-16 저녁 — #222 ~ #234 병합 · 강사 웹 배포됨 (대표 지시 "병합및 웹배포 다진행해줘")

- #222 ~ #233 을 차례로 merge commit 으로 병합 (쌓인 PR 은 main 으로 다시 겨눈 뒤). #233 = 회원 목표 · 주의사항 서버 사본
  (clients.careNotes, 동의한 회원만) + 재등록 알림 줄의 [상담 소재]
- 병합 뒤 deploy-main(Windows CRLF 체크아웃)에서 테스트 1건이 LF 를 가정해 실패 → #234 로 테스트만 고쳐 병합
- `npm run deploy:web` (main f1ec2b4) 성공, 운영 주소가 새 묶음(index-DWtVK_l6.js)을 내보내는 것 확인. 앱 3843 통과
- **배포하지 않은 것**: 권한 규칙(lessonRecords · lessonRecordParity · memberSummaries · clients.aiConsent/careNotes · renewalCandidates),
  Functions(aiGateway · updateRuntimeConfig · 요약 3 · 재등록 3 · consultTalkingPoints). 그 전까지 운영 스위치 화면의 새 카드는
  "읽지 못했어요 (코드)" 로, 새 스위치는 저장이 안 된다. 스위치가 전부 꺼져 있어 강사 화면은 그대로. 폰 앱은 새 빌드가 필요
- #235 처리방침 개정안 (Draft) -- **법률 검토 뒤 병합**
- 하주은 강사 "잔여 0" 제보: 서버 회원권은 정상(사용 중 18장 · 잔여 671). 오늘 배포 영향 아님(제보 시점엔 배포 없음).
  앱이 회원권을 못 읽은 것으로 보임 -- 폰 진단 화면 대기

## 2026-11-16 — 설계 3~5단계: 브리핑 개편 · 재등록 알림 · 상담 소재 (#230 · #231 · #232, PR 만 · 병합 · 배포 전)

#229 위에 차례로 쌓음 (#230 → #231 → #232). 전부 스위치(scheduleSync)로 꺼진 채.
- #230 수업 전 브리핑 `lessonBriefingV2`: 시트 위 세 덩어리, 지난 수업은 연 수업보다 앞선 기록만, 같은 문장 한 번. 스크린샷은
  `docs/screenshots/lesson-briefing-v2/`. 실제 앱 시트 화면은 아직 못 봄
- #231 재등록 알림 `renewalAlerts` (규칙 계산, AI 아님): `functions/shared/renewal-forecast.mjs` 를 앱 · 서버가 같이 씀.
  서버 `renewalCandidates` (밤 04:30 · 새 회원권 트리거 · 대표 [지난 6달 채우기]). 운영 데이터 재등록률 대조는 배포 뒤
- #232 상담 소재 `consultPoints` (AI, 누를 때만): callable `consultTalkingPoints`, 효과 보장 · 가격 말 서버가 버림.
  설계와 다른 점: 게이트웨이 대신 callable, 목표는 서버 저장 안 하고 누를 때 보냄
- 강사용 안내 문서: https://claude.ai/artifact/4smYVvnNK8UaeV3Ji4q6HA (공유는 대표가)

남은 것: 동의 문구 법률 검토 → 처리방침 · 버전 올림, 회원 목표 서버 저장(결정 2), 실제 OpenAI 결과 시범 판정(요약 · 상담 소재),
배포 순서(규칙 → Functions → 웹) 지시 대기.

## 2026-11-16 — 수업기록 서버 저장 · AI 회원 요약 · 회원 동의 (#222 ~ #229, PR 만 · 병합 · 배포 전)

설계 문서: https://claude.ai/artifact/FmYAG8gfqADfrF4GSmCRmG (대표 "다진행해줘" 로 결정 1~6 추천안 승인).
PR 은 앞 PR 위에 차례로 쌓았다 -- **#222 은 main 기준, #223 → #224 → … → #229 는 앞 PR 브랜치 기준**. 병합도 그 순서.

- #222 AI 로 회원 이름이 가던 두 곳 막음 (STT 힌트 · 음성 경로 이름 지우기). 배포: aiGateway
- #223 저장 계층 한 곳으로 (1-1, 동작 없음)
- #224 기기 · 서버 동시 저장, 스위치 `scheduleSync.lessonRecordServer`, 보낼 줄(outbox) -- 서버가 받기 전엔 안 지움
- #225 기존 확정 기록 이관 (상담 · 인바디 제외)
- #226 비교 검증 (6시간, 차이는 다시 보냄) + 대표 카드
- #227 서버 기록 읽기, 스위치 `lessonRecordServerRead`. 서버 기록은 화면에만, 고치기 대상 아님
- #228 AI 회원 요약 (2단계): 트리거 `refreshMemberSummaryOnRecord` · 15분 `sweepMemberSummaries` · `rebuildMemberSummary`,
  스위치 `memberSummary`, 대표 "AI 회원 요약 점검" 카드. 문장마다 근거, 서버가 진단 말 · 좌우 · 기구 이름 검사
- #229 회원 단위 동의 `clients.aiConsent` (결정 4). 동의 없는 회원은 서버로 안 보냄. **문구는 초안 -- 법률 검토 필요**
  (`docs/member-data-consent-draft.md`), 처리방침(`public/privacy.html`)은 아직 안 바꿈. #224 의 빈 명부 붙잡기 버그도 여기서 고침

배포할 것(지시 시): 규칙(lessonRecords · lessonRecordParity · memberSummaries · clients.aiConsent),
Functions(aiGateway · updateRuntimeConfig · 요약 3개), 웹. 스위치는 전부 꺼진 채로 나간다.
켜는 순서: 동의 문구 확정 → 서버 저장(강사 1~2명) → 비교 '일치' 확인 → 서버 읽기 → AI 요약(시범 회원 20명 대표 판정).

남은 단계: 3 브리핑 개편 · 4 재등록 알림 · 5 상담 소재 · 끝나면 직원용 변경 요약 시트.

## 2026-11-16 — 수업 별점 메뉴 따로 · 월별 · 누적 · 점장은 자기 지점 강사만 (#221 병합 · Functions · 강사 웹 · 보니따 웹 배포됨)

- **배포 (대표 지시 "모두 진행해줘")**: 병합 main `a42ab49` → deploy-main fast-forward → Functions `lessonRatingStats` 갱신(`--config firebase.ai-gateway.json`,
  서버 테스트 379 통과, 비로그인 → 401 확인) → `npm run deploy:web`(3793 통과, 운영 `mwis7r4d-a42ab49`) → 보니따 웹 자동 배포 성공(run 43805515210).
  운영 보니따 번들에 새 문구 "담당 선생님에게는 공개되지 않아요 · 센터 관리자만…" 있고 옛 문구 없음 확인. 규칙 변경 없음. 설치형 앱 · 실제 점장 계정 미확인

- 대표: "별점 항목을 따로 빼고 점장이 자기 지점 강사들 몇 점 받는지 · 한 달 단위로 누적". 추천안 채택: 점장 본인 점수 제외 + 회원 문구 사실대로
- 서버 `lessonRatingStats`: month `YYYY-MM`(수업 시각 · KST, 개별 문서 모아 셈) / `all`(누적) / 없으면 이번 달. 대표 · 총괄 전부(전에는 대표만),
  점장(역할 instructor + 직함 branch_manager) 지점 겹치는 강사만 · 본인 제외, 그 밖 `not_allowed`. 개별 응답 · 회원은 안 돌려줌
- 앱: 더보기 "수업 별점" (대표 · 총괄 = 강사 · 급여, 점장 = 업무). 운영 스위치 화면에서 집계 뺌
- 회원 문구: "담당 선생님에게는 공개되지 않아요 · 센터 관리자만 더 좋은 수업을 위해 확인해요" (점장도 강사라 옛 문구는 거짓)
- **배포 순서(지시 뒤)**: Functions `lessonRatingStats` → 강사 웹 → 보니따 웹 자동(`functions/shared/lesson-rating.mjs` 는 배포 경로에 있음).
  옛 서버 + 새 화면이면 월 무시 · 총괄/점장 `not_owner`. 설치형 앱은 새 빌드부터
- 확인: Functions 379 · 앱 3793 / 0 실패 · 보니따 빌드. 미리보기 lesson-ratings(화면만). 실기기 · 점장 계정 미확인

## 2026-11-16 — "기록" 화면의 기록이 수업과 안 이어져 계속 미기록 (#220 병합 · 강사 웹 배포됨)

- **배포 (대표 지시 "병합하고 운영배포")**: 미리보기 record-link 확인 → 병합 main `b7d3047` → deploy-main fast-forward → `npm run deploy:web`.
  배포 전 3790 통과 / 0 실패, 운영 `version.json` = `mwiqy8os-b7d3047`. 설치형 앱은 다음 빌드부터(release/1-1-53 에는 없음)

- 제보: 하주은 강사 · 이희주 회원 "AI 말하기로 기록했는데 계속 미기록 알림"
- 원인(코드 확인): `NoteForm` 저장이 sid 를 `noteSid` 에서 읽는데 그 값을 넣는 곳이 없었다 -- 여기서 쓴 기록은 언제나 sid 없음 → 그 수업은 영영 미기록.
  하주은 강사가 이 화면을 썼는지는 **추정**(강사 기기 · 클라우드 백업은 대표 허락 없이 열지 않음)
- 고침: 수업 고르기 칸 · 고른 수업을 sid 로(없으면 칸 없음) · 앱을 열 때 `linkOrphanLessonNotes` 가 틀릴 수 없는 경우만 잇는다
  (한 회원 · 한 날짜에 sid 없는 기록 하나 + 출석한 미기록 수업 하나) · 진단 `hasLessonLink` · `lesson_note_relinked`
- 미리보기 record-link (11-23 만료). 실기기 미확인

## 2026-11-16 — 회원 상세 회원권 칸: N회 남음 크게 · 한 회 = 한 칸 · 회원권마다 한 줄 (#219 병합 · 강사 웹 배포됨)

- 대표: "남은 횟수 그래프가 이해하기 힘듦, 더 직관적이고 쉽게". 옛 여정 선 + 점(PassJourneyBar)을 `MemberPassProgress` 로 바꿈 (회원 상세만, 회원 카드의 PassUsageBar 는 그대로)
- 지금 회원권: "N회 남음" 크게(TYPE.display), 40회 이하는 한 회 = 한 칸, 넘으면 막대, "사용 · 전체", 미리 끊은 것은 "다음 회원권 · N회 대기"
- 등록 이력(접힘): 회원권마다 한 줄 -- 남음 / 대기 / 다 씀 / 끝남 · N회 못 씀, 최근 것이 위, 앱 이전 기록 맨 아래 (`pass-usage.js passHistoryRows`)
- #216 의 상태 세 칸 글자를 픽셀 대신 TYPE 단계로 (type-scale 테스트가 픽셀 숫자를 막는다)
- 배포 (대표 지시 "병합하고 운영배포"): 미리보기 채널 pass-progress 로 대표 확인 → 병합 main `38d644a` → deploy-main fast-forward → `npm run deploy:web`.
  배포 전 3786 통과 / 0 실패, 운영 `version.json` = `mwip9d8r-38d644a`. 실기기 미확인. 설치형 앱은 다음 빌드부터
- 주의: `.env.production` 은 **저장소에 올라가 있는 파일**이다(무시 목록 아님). 임시 폴더에서 빌드할 때 지우지 말 것

## 2026-11-16 — 회원 상세 정리 · 일정 등록 이름 잘림 · 더보기 대표용 순서 (#216 · #217 · #218, 병합 · 강사 웹 배포됨)

- **배포 (대표 지시 "병합하고 운영배포해줘")**: 먼저 세 PR 을 합친 빌드를 미리보기 채널 `pr216-218` (https://pilateacher--pr216-218-1th6nffl.web.app, 11-23 만료)에
  올려 대표가 확인 → #216 → #217 → #218 병합, main `de2babb` → `deploy-main` fast-forward(앞선 로컬 커밋 0) → `npm run deploy:web`. 배포 전 테스트 3782 통과 / 0 실패.
  운영 `version.json` = `mwiob9lm-de2babb` 확인. 보니따 웹은 member/** 변경 없어 배포 대상 아님. 규칙 · Functions 변경 없음
- 앱(설치형)은 다음 빌드부터 -- `release/1-1-53` 에는 아직 없다

- **#216 `feat/member-detail-clean`**: 체형 변화 카드를 `MEMBER_DETAIL_BODY_CARD = false` 로 끔(지우지 않음, 360° 바디뷰와 같은 방식),
  상태를 잔여 · 다음 예약 · 만료 세 칸, 이용권 카드 상자 한 겹, 센터 회원권엔 회당 금액 설명 없음, 비어 있는 변경 이력 칸 숨김
- **#218 `fix/schedule-member-name-fit`**: 듀엣 회원 두 칸이 폰에서도 나란히라 이름 칸이 ~90px. 안드로이드 글자 크기 키움(130%)에서
  4글자 이름 끝이 "…" 로 잘림(더 짧은 이름을 고르면 다시 보임 -- 제보와 같음). 폰에서는 위아래로 쌓고 640px 부터 나란히. 유형 버튼 min-h.
  헤드리스 Chrome 320~412px · 글자 100/130/160% 캡처로 확인, **실기기 미확인** -- 보통 글자 크기 · 개인 수업에서도 잘리면 다른 원인
- **#217 `feat/settings-owner-first`**: 대표 · 총괄의 더보기 = 회원·회원권 → 강사·급여 → 상품 → 업무(만료 · 공지) → 대표 설정(접힘) → 내 설정 →
  계정·앱 → 점검(접힘) → "강사 메뉴 · 강사 화면에 보이는 항목"(접힘). 강사 · FC · 개인 모드는 그대로
- 셋을 한꺼번에 합쳐도 충돌 0, 관련 테스트 452 통과(시험 병합만)
- 작업 중 #218 커밋 · PR 이 도우미 작업 폴더에서 도우미 자신의 명령보다 먼저 만들어진 일이 있었다 -- 내용은 도우미 작업과 같음(3 파일)

## 2026-11-16 — 긴급: 스스로 계정 삭제한 강사(안혜원) 회원 다시 잇기 (대표 지시)

- 원인: 강사가 앱에서 계정 삭제 → `account-deletion.js` 가 그 사람의 **소속 문서를 지운다**. 회원권 23장(사용 중, 한 지점)의
  `instructorId` 는 옛 uid 로 남아 담당이 끊김. 대표가 [강사 추가] 로 새 계정을 만들었지만 [계정 교체] 는 옛 소속 문서가 있어야 돈다
- 조치 (대표 승인 "네, 되살려"): 옛 소속 문서 `memberships/bonita_<옛 uid>` 를 **create 전용**으로 되살림 --
  role instructor · status revoked · displayName "안혜원 (삭제된 옛 계정)" · 같은 지점 · `restoredReason`. firebase CLI 인증 Firestore REST
- 대표가 앱 더보기 → 강사 관리 → 옛 계정 → [계정 교체] → 새 안혜원 → 실행. 확인(읽기): 새 계정 회원권 23장 · 담당 회원 19명 · 누적 19명,
  옛 계정 회원권 0 · 담당 0 · 누적 문서는 0 으로 내려 남김(설계), 옛 소속 status swapped, 새 소속 previousUids = [옛 uid]. 지난 수업 68건은 옛 uid 그대로
  (급여는 previousUids 로 한 사람으로 센다)
- **재발 막을 것 (후속)**: 소속된 강사가 스스로 계정을 지우면 소속 문서가 사라져 이 일이 다시 난다. 강사 계정 삭제 때 소속 문서를 지우지 않고
  `status: deleted` 로 남기거나, 회원권이 걸린 강사는 삭제 전에 대표 인계를 요구하는 쪽을 검토할 것

## 2026-11-16 — 보니따 강제 업데이트: Android 21 · iOS 26 (대표 지시 "강제 업데이트 켜줘 1.1.5로")

- **iOS 도 켬** (대표: "출시됨, 켜줘"): Remote Config 버전 2 에 `member_ios_min_build = "26"` · `member_ios_latest_build = "26"` 추가.
  아래는 버전 1(Android 만) 때의 기록

- Firebase Remote Config(프로젝트 pilateacher)에 처음으로 값을 넣었다 -- 전에는 템플릿이 비어 있었다. 버전 1:
  `member_force_update_enabled = "true"` · `member_android_min_build = "21"` · `member_android_latest_build = "21"` (1.1.5 의 Play versionCode 21)
- **iOS 는 넣지 않았다.** 대표 화면 캡처에서 iOS 빌드 26(1.1.5)이 App Store Connect "제출 준비 완료" -- 아직 심사 · 출시 전이다.
  지금 iOS 최소를 26 으로 두면 앱스토어에 1.1.4 만 있는 동안 아이폰 회원이 업데이트 화면에 갇힌다(iOS 에는 Android 의
  store_behind_minimum 같은 안전장치가 없다). **iOS 1.1.5 출시 뒤** `member_ios_min_build = "26"` · `member_ios_latest_build = "26"` 을 더한다
- 값 넣기: firebase CLI 로그인 계정으로 Remote Config REST(GET 으로 ETag → PUT If-Match). 판정 모의: Android 20 → required,
  21 → none, 스토어 확인 실패 → 권유만, iOS → 스토어에 새 버전 있을 때 권유만
- 되돌리기: Firebase 콘솔 → Remote Config → 버전 기록에서 이전(빈 템플릿)으로, 또는 `member_force_update_enabled` 를 "false"
- 운영 설정은 앱이 최소 10분 간격으로 새로 받는다. 강제 화면은 업데이트 플러그인이 들어간 설치본에서만 뜬다

## 2026-11-15 — 배포 기록: #208 ~ #214 · #207 병합 · 강사 웹 · 1.1.53 빌드 브랜치 (대표 지시 "병합 웹배포해")

- **병합**: #208 → #209 → #210 → #211 → #212 → #213 → #214 → #207 차례로. main `7a0ba08`
- **강사 웹**: `deploy-main` 로컬 main 을 origin/main 으로 fast-forward 만(앞선 로컬 커밋 0) 한 뒤 `npm run deploy:web`. 배포 전 테스트 3771 통과 / 0 실패.
  운영 `version.json` = `mwht99tq-7a0ba08` 확인. 보니따 웹은 member/** 변경이 없어 자동 배포 대상 아님
- **#213 규칙 · Functions 배포 (대표 지시 "FC 지점 확인 후 배포")** -- 21:44 KST 무렵
  - FC 지점 확인(운영 읽기만, firebase CLI 인증으로 Firestore REST): manager 소속 **5개** --
    안나리(양산점, 옛 칸만) · 안나리1(양산점 + 좌동점) · 강채련(율하점 + 대원점) · 진현령(반송점 + 토월점 + 장유점) · 황라연(삼계점).
    활성 회원권 1262장 전부 지점 있음(지점 없는 것 0). **대방점(136장)은 맡은 FC가 없다** -- 대표 · 총괄만 고친다.
    화면은 10-26 부터 같은 지점 판정이라 FC가 실제로 할 수 있던 범위는 바뀌지 않는다
  - **확인할 것(대표)**: 안나리 계정이 둘이다. "안나리"(양산점만)로 로그인하면 좌동점 회원권은 못 고친다. 대방점 담당 FC 지정 여부
  - 규칙: 배포 전 운영본 = main #213 직전 파일(차이 0) 확인 → main 7a0ba08 에서 `npm run test:rules` 432 통과 / 0 실패 →
    `npx firebase deploy --only firestore:rules --project pilateacher --config firebase.foundation.json`. 배포 뒤 운영본 = main 파일 확인
    (ruleset cfdda4f7). Storage 규칙 변경 없음
  - Functions(`--config firebase.ai-gateway.json`): sessionUpPass · handoverPass · managePassHold 갱신. 비로그인 호출 → UNAUTHENTICATED 확인
  - 실제 FC 계정으로 다른 지점 회원권 거절은 아직 못 봄
- **앱 빌드 브랜치 `release/1-1-53`** (대표: "1.1.53으로 새로운 빌드"): release/1-1-52 + main 7a0ba08 합침(충돌 0) + 버전.
  강사 1.1.53 · versionCode 76 · 허용 브랜치 추가, 보니따 1.1.5. 강사 테스트 3773 · 두 앱 빌드 통과. Codemagic 시작 · 스토어 업로드는 대표

## 2026-11-15 — FC매니저는 맡은 지점의 회원권만 (#213, 병합 · 배포 전, 규칙 배포 필요)

- 대표: "네, PR까지" (FC 권한 정리에서 찾은 구멍). 규칙 `passInManagerScope` · 서버 `passInManagerScope`(pass-admin.js) ·
  화면 `managerCanTouchPass`(location-repository.js) 세 곳이 같은 선: 회원권 `locationId` 가 FC 지점 안이어야 발급 · 잔여 줄이기 ·
  만료일 · 갓 발급 취소 · 담당 교체 · 세션업 · 양도 · 홀딩, 차감 뺀 원장 항목. 거절 코드 `pass_out_of_scope`(서버) / permission-denied(규칙)
- 예외: 대표 · 총괄 안 물음, FC 지점 비었거나 회원권 지점 비었으면 통과, **차감(−1)은 안 물음**(대타가 지점을 넘음)
- 확인: 규칙 430 통과 · Functions 376 · 앱 3746. 남은 규칙 1 실패는 무관 -- `before-after-sharing.rules.test.js` 가 `mode: all` 도
  닫혀야 한다고 기대하던 낡은 테스트(#206 이 일부러 열었음). **#214 가 고침** (테스트만, main 기준 규칙 426 통과 / 0 실패)
- **배포 순서(지시 뒤)**: 규칙 → Functions(sessionUpPass · handoverPass · managePassHold) → 웹. 배포 전 FC 4명 `locationIds` 확인 --
  틀린 FC는 자기 회원권을 못 고치게 된다

## 2026-11-15 — FC매니저 권한 정리 · 총괄매니저 연락처 버그 (#212, 병합 · 배포 전)

- 대표: "4번(출석)은 패스, FC매니저 권한 정리 -- 조사부터". 규칙 · Functions · 화면을 대조했다
- FC매니저(role `manager`)만 되는 것: 회원 등록 · 회원권 발급 · 상품 추가/종료 · 담당 변경(둘 다 맡은 지점 강사에게만,
  `instructorInManagerScope`) · 만료일 · 홀딩 · 세션업 · 양도 · 잔여 **줄이기**(사유) · 갓 발급한 회원권 취소 · 연락처 수정(전체) ·
  회원 이름 · 보관 · 지점 회원 현황 · 그룹 급여(맡은 지점). 못 하는 것: 잔여 늘리기 · 차감 보정 · 발급 내역 · 급여 집계 · 감사 로그 읽기 ·
  회원 앱 연결/설치 현황 · 강사 관리 · 퇴사 인계. 점장 · 팀장은 직함이고 권한은 강사
- **열린 구멍 (대표 결정 대기, 규칙 배포 필요)**: FC 의 회원권 쓰기(잔여 감소 · 만료일 · 취소 · 담당 변경 · 세션업 · 양도 · 홀딩)를
  규칙 · 서버가 **회원권 지점으로 묻지 않는다**. 화면이 다른 지점 회원을 안 보여 줄 뿐. 회원권 `locationId` 로 판정 가능
- **#212 `fix/area-manager-roster`**: `roster-visibility.js` 두 목록에 `area_manager` 가 빠져 총괄매니저가 연락처 뒤 4자리만 보고
  명부가 "내 회원" 으로 열렸다 → 추가. 규칙 변경 없음. build 통과, 실기기 미확인
- 빠진 화면(참고): FC 자기 판매 실적, FC 가 자기 조정 이력을 모아 보는 곳

## 2026-11-15 — 강사 개선사항 7건: 검토 + 4개 PR (#208 ~ #211, 병합 · 배포 전)

- 대표가 강사 의견 7건을 주고 "바로 진행하지 말고 제안 · 오류 검토 먼저" → 검토 보고 → "네, 진행해"(결정 필요 없는 1 · 2 · 3 · 6 · 7번)
- **#208 `fix/voice-record-edit`** -- AI 음성기록 수정 시 사라짐 · 에러. **수업일지(직접입력)와 다른 원인**:
  ① 강사가 고친 초안이 AI 출력 검사(`validateStructuredOutput`, "~고/며/서" 끝 줄 예외)를 지나 자동저장 효과에서 예외 → 화면 전체 꺼짐,
  임시저장 때문에 다시 열어도 반복. 진단 0건이라 못 찾던 것 → `normalizeEditedStructuredDraft` ② 저장된 음성기록을 다시 열면 빈 녹음 화면
  (보관함만 읽음) → `voiceNoteRestoreState` ③ AI 정리 완료가 같은 수업의 직접 쓴 일지를 덮음(`promotePendingNote`) → `voiceNoteFor`.
  Guard 에 원본 errorCode · path, 운영 오류 화면에 코드
- **#209 `feat/schedule-today-settled`** -- 오늘 미처리 0건이면 요약 칸 없음(지난 · 숨긴 항목만 있으면 36px 한 줄). 확정된 수업은 시간표에서
  회색 카드 + 초록 체크(전에는 확정이 시간표에 안 보였다)
- **#210 `feat/schedule-repeat-next-week`** -- 수업 상세에 [다음 주 같은 시간 등록]. `repeat-lesson.js`: 두 번 누름 · 잔여 0 막음, 겹침은 묻기,
  저장은 `saveSchedule`(홀딩 검사 그대로). 새 문서 칸 없음
- **#211 `feat/teacher-app-motion`** -- `src/features/ui/teacher-motion.css`: 버튼 누름(scale 속성), 공용 Sheet · 일정 시트 올라오고 내려가기,
  AppOverlay 옆에서 들어오기, 탭 전환. 전부 reduced-motion 블록 안. **눈으로는 못 봄**(미리보기 창 숨김)
- 넷을 한꺼번에 합쳐도 충돌 0 · 관련 테스트 통과(시험 병합만, main 은 안 건드림). 각 PR `npm run build` 통과. **실기기 미확인 전부**
- **대표 결정 대기 (손대지 않음)**:
  - 4번 출석: [출석]은 차감하지 않는다(확정 때 차감). 위험한 건 확인 창 없는 [수업 확정] -- 밀어서 확정 제안. 확정 뒤 되돌리기를 강사에게
    여는 것은 비권장(급여 당사자, 규칙 문 4개). 먼저 고칠 버그: 듀엣 보정 반만 성공 시 재시도 계속 실패(추정), 서버 수업 되돌림 실패 시 completed 로 남음
  - 5번 점장 = 직함(`title: branch_manager`), 권한은 강사. FC 권한을 주려면 "강사 + 점장 직함" 도우미를 규칙 약 10곳 · Functions · 앱에 -- 규칙 배포.
    역할을 manager 로 바꾸면 급여 집계에서 빠진다. 정정 · 조정 이력 지점별 · 날짜별 화면은 원장(`locationId` 필수)만으로 규칙 변경 없이 가능

## 2026-11-15 — 보니따 설치 현황 지점 · 강사별 + 비포애프터 공유 전체 켜기 스위치 (#206 병합 `101b7a1` · Functions · 강사 웹 · 회원 웹 배포됨)

- 대표: "보니따 앱 설치 현황(더보기) 지점별로 강사별로 아직 미연결된 거 정리해서 보이게" · "비포애프터 공유 스위치가 안 보이는데 모든 강사들이 다 할 수 있게 켜줘"
- 설치 현황: 처음 열면 **지점 · 강사별 + 연결 안 함** 만. 지점 칸마다 연결 안 함 · 연결됨 · 앱 사용 합계, 그 안에 강사별 접이식 목록.
  연결 안 함이 많은 지점 · 강사가 위로. 담당 강사가 둘인 회원은 두 강사 아래 다 나오고 지점 합계는 한 번만 센다. 담당 없는 회원은 "담당 강사 없음".
  [전체 목록] 으로 옛 표 그대로. 강사 이름은 `listInstructors` (`memberAppGroups` in `member-app-status.js`)
- 공유 스위치: 전에는 `runtimeConfig/beforeAfterSharing` 를 손으로만 바꿀 수 있었고 전체 공개 모드가 없었다. 이제 `mode: all` 이면
  모든 강사 · 회원에게 열린다(`before-after-sharing.js` `enabled`). 대표 화면 운영 설정에 "비포애프터 회원 공유" 카드(끄기 · 전체 두 가지만,
  `updateRuntimeConfig` 가 다른 값은 거절). 회원 동의 · 강사가 고른 사진만 나가는 규칙은 그대로
- **켜려면**: 병합 → Functions 배포(`beforeAfterSharing` · `notifyBeforeAfterShare` ·`updateRuntimeConfig`) → 웹 배포 → 운영 설정 카드에서 "전체". 배포 전에 문서만 `all` 로
  바꾸면 옛 서버는 test 가 아니라서 **꺼진다** -- 순서를 지킬 것
- 확인: 앱 3740 · functions 375 통과 / 0 실패, 강사 · 회원 빌드 통과. 린트는 이번에 안 건드린 테스트 9개(브라우저 전역 no-undef)에서 원래 실패
- **배포 (대표 지시 "병합하고 배포해")**: main `101b7a1`. Functions 3개(beforeAfterSharing · notifyBeforeAfterShare · updateRuntimeConfig,
  `--config firebase.ai-gateway.json`) 갱신, `npm run deploy:web` 완료, 회원 웹 자동 배포 성공
- **스위치는 아직 test(대표 계정만)**. 이 기기에서 Firestore 에 직접 쓰는 것은 막혀 있었다 -- 대표가 웹 더보기 → 운영 설정 →
  "비포애프터 회원 공유" 에서 [전체] 를 누르면 켜진다(변경 기록도 그 경로로 남는다)
- 앱 새 빌드는 필요 없다: 스위치는 서버 값, 설치 현황은 대표가 쓰는 웹 화면. 단, 공유 버튼 · 회원 비포애프터 탭은 각각
  강사 1.1.52 · 보니따 1.1.4 빌드(release/1-1-52) 이후 설치형에서 보인다
- 남은 일: [전체] 누르기(대표), 실제 데이터로 설치 현황 화면 확인

## 2026-11-15 — 보니따 회원권 카드에 세션업 기간 안내 (#192 병합 `feb32b7` · 회원 웹 · Functions 배포됨)

- 대표: "회원 입장에서 마감 전에 세션업 기회를 몇 회 안에 해야 하는지, 추가로 끊는 것보다 저렴하다는 의미가 있어야 함"
- **2026-10-30 결정(세션업은 관리용, 회원 화면에 없음)을 이 칸에 한해 바꿨다.** `tests/member/screens.test.js` 의 "관리용 값" 테스트는
  세션업 안내 칸만 빼고 여전히 막는다. 차수 · 상품명 · 단가는 그대로 안 나간다 -- 금액은 한 글자도 없다
- 기준은 강사 화면과 같은 `functions/shared/session-up.mjs` (서비스 제외 10회 이상 → 6회차까지, 미만 → 3회차까지). 칸: "세션업 기회 N회 남았어요"
  (N 은 지금 포함, 1 이면 "이번이 세션업 마지막 기회예요" 핑크) · "6회차 수업까지 세션업할 수 있어요 · 지금 2회 사용" · "세션업은 지금 회원권에
  횟수를 더하는 방식이라, 다 쓰고 새로 등록하는 것보다 회당 금액이 저렴해요." · "원하시면 담당 선생님이나 센터에 말씀해 주세요." 기간이 끝났거나
  만료 · 소진 · 서비스만 있는 회원권에는 칸이 없다
- 서버 투영(`member-view.js`)에 `sessionUpLimit` · `sessionUpLeft` -- serviceUsed 까지 보고 센 값. serviceUsed 자체는 여전히 안 나감. 공유 모듈과
  같은 식인지 테스트가 모든 모양으로 맞춰 본다. **Functions 배포 전에도 화면은 돈다**: 투영에 값이 없으면 회원권 숫자로 같은 모듈이 센다
  (serviceUsed 를 못 봐서 드물게 다를 수 있다 -- 배포 뒤 다음 차감 때 투영이 새로 써진다)
- 확인: functions 366 · 앱 3655 통과 / 0 실패, 타입 · 회원 빌드 통과, 가짜 회원권 3장(진행 · 마지막 · 끝남)으로 화면 확인. 실기기 미확인
- **배포 (대표 지시)**: 회원 웹은 병합 자동 배포 성공. Functions(`feb32b7`, `--config firebase.ai-gateway.json`) 9개 갱신 --
  rebuildMemberViewOnPassWrite · OnClientWrite · OnLessonNoteWrite · OnLessonWrite · verifyMemberViews · rebuildMemberViews ·
  linkMemberAccount · linkMemberAccountByOwner · unlinkMemberAccount. 이미 있는 회원 문서는 다음 차감 · 회원 수정 때 새 값이 들어간다
  (그 전에는 화면이 같은 모듈로 센다)
- 남은 일: 설치형 보니따 새 빌드, 실기기 확인

## 2026-11-15 — 비포애프터 공유 스위치: 대표 계정 두 개만 켬 (대표 지시)

- `runtimeConfig/beforeAfterSharing` 를 처음 만들었다: `mode: test`, `phase1Verified: true`, `teacherIds` = 대표 강사 계정 1개,
  `memberIds` = 대표 본인 회원 계정 1개(반송점 회원 기록에 연결된 전화번호 로그인), `note: owner test only`. 다른 강사 · 회원에게는 꺼진 그대로
- 끄는 법: 이 문서를 지우거나 `mode` 를 `off` 로. 넓히려면 `teacherIds` · `memberIds` 에 uid 를 더한다 -- 전체 공개 모드는 코드에 없다
- 화면: 회원 웹(#190 배포됨)은 다시 로그인하면 홈 칸 · 비포애프터 탭. 설치형 보니따는 새 빌드 전까지 옛 화면. 강사 앱은 비교 화면에 공유 버튼
- 회원이 먼저 "사진 공유 동의" 해야 강사가 보낼 수 있다. 실기기 확인 전

## 2026-11-15 — 보니따 앱: 선생님이 남긴 비포애프터 칸 · 목록 · 안내 문구 (`feat/member-before-after-view`, 병합 · 배포 전)

- 대표: "강사가 남긴 비포애프터 변화를 확인할 수 있는 칸 + 작은 글씨로 '어느 서버에도 저장되지 않으며 강사와 회원 본인만 확인 가능' 표시"
- **문구는 사실대로 바꿈**: 공유 카드는 Firebase Storage `beforeAfterShares/{id}/card.jpg` 에 비공개로 보관되므로 "서버에 저장되지 않는다" 는 거짓이다.
  `member/src/before-after-copy.js BEFORE_AFTER_PRIVACY` = "이 사진은 비공개로 보관되며, 담당 선생님과 회원님 본인만 볼 수 있어요. 다른 회원이나
  외부에는 공개되지 않아요." (11px). 테스트가 "저장되지 않" 문구를 막는다. 대표가 다른 사실 문구를 원하면 이 한 줄만 바꾼다
- 홈: 선생님 피드백 아래 "선생님이 남긴 비포애프터" 칸(새 기록 N개 / 최근 기록 · N일의 변화 / 아직 없음) → 비포애프터 탭. 공유 스위치가 켜진 계정에만
  (꺼져 있으면 칸 없음). 홈으로 올 때마다 memberList 로 수만 읽는다
- 비포애프터 탭 다시 그림: 머리 · 새로고침, 목록은 가벼운 줄(N일의 변화 · 날짜 · 선생님 · 새 기록) -- **목록에서 카드 이미지를 받지 않는다**(전에는 줄마다
  최대 4MB 카드를 받았다), 열면 카드 큰 이미지. 동의 카드 문구 정리. 모든 화면 아래 안내 문구
- 확인: 새 `tests/member/before-after-home.test.js` 3. 회원 268 · 앱 3649 통과 / 0 실패, 타입 · 회원 빌드 통과. 가짜 데이터로 목록 · 홈 칸 화면 확인.
  실기기 미확인. 회원 웹은 main 병합 시 자동 배포 대상(member/**), 설치형 보니따는 새 빌드 필요
- 강사 앱 APK 직접 설치는 하지 않음: 이 PC 에 릴리스 서명 키가 없어(Codemagic 서명) 로컬 APK 는 Play 설치본을 업데이트할 수 없다. 설치하려면 기존 앱을
  지워야 하고, 그러면 기기에만 있는 사진(백업 안 된 것 포함)이 지워진다 -- 대표 결정 대기

## 2026-11-14 밤 23:50 — #189 병합 · `preparePhotoAccess` 배포 · release/1-1-50 반영 (대표 지시 "네, 다 진행")

- #189 → main `035af2d`(`[skip ci]`, 시험한 트리와 같음). `preparePhotoAccess` 만 재배포(거절 로그에 hasPhotoId · hasOrganizationId · hasClientId), 비로그인 401 확인
- `release/1-1-50` 에 main 합침 → `6988439`(앱 3646 · Android 릴리스 11 통과, `npm run build` 통과). 빌드 · 업로드는 대표가
- 강사 웹은 이번에 배포하지 않음 -- 연결 안 된 사진 띠는 웹에서 강사 웹 재배포 뒤에 보인다(폰 사진은 폰 앱 새 빌드에서)
- 다음: 1.1.50 새 빌드 설치 → 대표 폰 비포애프터에 "연결되지 않은 사진" 띠가 뜨는지, 그 사진을 회원에게 옮기면 백업되는지.
  안 되면 `photo_access_rejected` 로그의 hasOrganizationId · hasClientId 로 바로 가른다

## 2026-11-14 밤 23:10~23:20 — 배포 기록: 함수 5 · 강사 웹 · 회원 웹 (대표 지시 "네, 배포해")

- 기준 main `6f7c286`(#187 · #186 · #188). 규칙 · Storage 규칙은 바뀐 것 없어 배포 안 함
- **Functions** (`--config firebase.ai-gateway.json`): `preparePhotoAccess`(거절 시 `photo_access_rejected` 경고 로그 + details 에 단계 · 사유 코드),
  `beforeAfterSharing` · `notifyBeforeAfterShare` · `eraseDeletedMemberShares` · `deleteMemberAccount`(카드 공유 · 카드 파일 삭제) 모두 update 성공.
  비로그인 호출 두 함수 모두 401
- **강사 웹** — `deploy-main` 을 origin/main 으로 fast-forward 만 → `npm run deploy:web`(테스트 3643 통과). 운영 파일 28개 전부 dist 와 일치, 진입 번들
  `assets/index-1MJHSHYE.js` 에 `6f7c286` · "TEACHER'S NOTE"
- **회원 웹** — `gh workflow run deploy-member.yml --ref main`(run 43604249782, success), 진입 번들 `assets/index-CAByrc4C.js` 에 `6f7c286`
- 공유 스위치(`runtimeConfig/beforeAfterSharing`)는 그대로 없음 = 꺼짐
- 403 원인: 배포 직후에는 폰의 재시도가 없어 아직 사유 로그 없음. 대표 폰에서 백업 [재시도]를 누르면 `photo_access_rejected` 로그에 사유가 남는다

## 2026-11-14 밤 — 병합 #187 · #186 · #188, 코덱스 작업 인계, 남은 일 (Claude)

- **대표: "코덱스는 이제 작업 안 함 -- 남은 것 이어서".** 이 파일의 코덱스 항목은 이제 Claude 가 이어받는다
- 병합(대표 지시, 모두 `[skip ci]`): #187 백업 대기열 → `07d6800`, #186 비포애프터 디자인 → `74adf48`(기록 충돌 하나 정리),
  #188 카드 공유(바탕을 main 으로 바꿔 main 합침, 충돌 없음) → main `6f7c286`. 합친 코드로 앱 3643 · 서버 363 · 규칙 425 통과 / 0 실패,
  타입 · 강사/회원 빌드 통과. main 은 시험한 트리와 같다
- `release/1-1-50` 을 main `6f7c286` 까지 합침 → `58d5eb3`(앱 3643 · Android 릴리스 11 통과, `npm run build` 통과). 빌드 · 업로드는 대표가
- **아직 운영에 안 나간 것**(규칙은 바뀐 것 없음):
  - Functions: `preparePhotoAccess`(거절 사유를 로그 · details 로 -- 403 원인 확정에 필요), `beforeAfterSharing` · `notifyBeforeAfterShare` ·
    `eraseDeletedMemberShares` · `deleteMemberAccount`(카드 공유 · 카드 파일 삭제)
  - 강사 웹(비포애프터 디자인 · 편집 잠김 · 펜/자 · 카드 · 백업 대기열), 회원 웹(카드 보기)
  - 강사 앱 1.1.50 새 빌드, 보니따 앱(카드 보기) 새 빌드
- 코덱스가 남긴 것: `.codex-worktrees/before-after-phase1` 의 커밋 안 된 변경(옛 사진 회원 연결을 백업 기록으로 다시 확인 · 삭제된 회원 거절 ·
  메타데이터 조건 쓰기 -- `photo-access.js` 등 12개 파일). 코덱스가 일부러 PR 에서 뺐고 #181 이전 바탕이라 그대로 못 합친다. 서버에 이미 있는 옛 사진에만
  해당하고 지금 403(새 사진)과는 무관 -- **보류**. 필요하면 최신 main 위에서 다시 만든다. 폴더는 지우지 않음
- 남은 일(순서): ① 함수 5개 배포 → 운영 로그로 403 사유 확인 → 원인 수정 ② 강사 · 회원 웹 배포 ③ 1.1.50 새 빌드로 실기기(사진 백업 · 펜/자 · 카드 저장 ·
  공유 미리보기) ④ 테스트 계정만 공유 켜기(`phase1Verified`) ⑤ 폰에서 사진이 "불러오지 못했습니다"로 나오는 2장 조사 ⑥ 진짜 보니따 로고 파일(받으면)
  ⑦ 열린 옛 PR 정리(#178 은 release 에만 있음 -- main 에도 필요, #142 · #121 · #120 판단, 문서 PR · #91 · #2 닫기 검토)
  ⑧ 작은 것: 카드 업로드가 끊기면 남는 "preparing" 공유 문서 정리


## 2026-11-14 — 강사 앱 1.1.50 빌드 준비 (`release/1-1-50` = `f955998` → 밤에 `58d5eb3`, 빌드 · 업로드 전)

- main `cc2f4a4` 를 `release/1-1-50` 에 합침(fast-forward 로 push). main 과 다른 것은 버전(1.1.50 · versionCode 73) · 허용 브랜치 ·
  `includePlugins` · 듀엣 출석 버튼 하나(#178, main 에는 아직 PR 로 열려 있음)뿐. `includePlugins` 에 없는
  `@capacitor-firebase/messaging` · `@capawesome/capacitor-app-update` 는 회원 앱만 쓴다(강사 src 에 import 없음)
- 확인: 앱 3628 · Android 릴리스 11 · 서버 352 통과 / 0 실패, `npm run build`(prebuild 타입 · 린트 · 테스트) 통과
- Codemagic 트리거는 모두 주석이라 push 로 빌드가 시작되지 않는다. 빌드 시작 · TestFlight · 내부 트랙 업로드는 대표 지시 때
- **원본 2건(9/26 · 10/3) 복원은 하지 않기로 함 (대표, 11-14)** -- 원본이 어느 폰에 남았는지 확인할 수 없다. 서버의 편집본 · 썸네일을
  그대로 쓰고, 원본 없는 사진으로 둔다. 원본 백업은 이 빌드로 **새 사진**을 올려 검증한다
- 1.1.50 실기기 시험 순서: 사진 클라우드 백업 켜기 → 갤러리 여러 장 등록 · 편집 → 서버에 `original.bin` · 해시 · 같은 사진 ID 연결 확인
  (서버 확인은 클로드가) → 비행기 모드에서 추가 후 재연결 시 자동 업로드 → 편집 · 일지 작성 중 앱 종료 후 복원 → 확대 · 비교 · 슬라이더
  → PC 웹에서 같은 사진 보임 → 홀딩 전 수업 차감 · 듀엣 출석 버튼 하나. 원본 백업(앞 두 항목) 통과 뒤에 `phase1Verified` 로
  테스트 계정 공유를 켤 수 있다

## 2026-11-14 밤 — 센터 회원과 연결되지 않은 사진: 표시 · 회원 지정 · 백업 제외 (`fix/unlinked-album-photos`, 병합 · 배포 전)

- **403 원인 확정**: 함수 배포 뒤 대표 폰의 [재시도] 두 번 모두 `photo_access_rejected` · `photo/scope-required`(prepare_access).
  폰이 센터 id 나 회원 id 없이 요청했다. 앨범은 센터 확인 뒤에야 회원을 보여 주고 김도형 님(센터 회원)이 보이므로 그 두 장은 아니다 →
  대기열 3장 중 나머지 1장(11:32 "이전 폰 기록 불러오기"로 옛 회원 번호 아래 되살아난 사진)으로 본다. 설치된 1.1.50(84)은 첫 실패에서
  대기열을 멈춰 나머지도 못 올라갔다(#187 이 고침, release/1-1-50 에 있음). **어느 사진인지는 추정** -- 그래서 아래 서버 로그 보강
- `album-model.js unlinkedAlbumPhotos`: photos[키] 의 키가 지금 명부의 센터 회원(orgClientId)이 아니고, 서버에 회원 범위로 올라간 적도
  없는 사진. 앨범에서도 안 보이던 사진이다
- 화면: 회원 목록 위 주황 띠 "센터 회원과 연결되지 않은 사진 N장". **대표 · 총괄만** 펼쳐서 사진(썸네일) · 날짜 · 예전 회원 이름(기기에 있으면)을
  보고 [회원 선택 → 옮기기] 또는 [백업에서 빼기]. **강사는 수 + "대표님께 문의" + [백업에서 빼기]만** -- 강사 명부엔 담당 회원만 있어 담당이
  바뀐(권한 회수된) 회원 사진도 "연결 안 됨" 으로 보이기 때문. 지우는 버튼 없음
- 옮기기 = `patchAlbumPhoto`(묶인 분석 · 세트 기록도 함께) → `savePhotos` → 대기열이 새 회원 범위로 다시 올림. 대표 · 총괄 · 명부의 센터 회원만 대상
- 백업에서 빼기 = 사진 기록에 `backupExcluded: true`, 대기열에서 제거. `savePhotos` · 백업 켜기 · 대기열 처리 모두 이 표시를 건너뛴다. 사진은 기기에 그대로
- 서버: `photo-access-diagnostics.js` 가 `hasPhotoId · hasOrganizationId · hasClientId`(있다/없다만, 값 없음)를 로그 · details 에 더한다 --
  **`preparePhotoAccess` 재배포 필요**
- 확인: 새 테스트 `tests/posture/unlinked-photos.test.js` 3 · 서버 진단 2. 앱 3646 · 서버 364 통과 / 0 실패, 타입 · 빌드 통과. 가짜 데이터로
  대표 화면(펼침 · 옮기기 · 백업에서 뺌 표시) · 강사 화면(수 · 빼기만) 확인. 실기기 미확인

## 2026-11-14 — 완성된 비교 카드 한 장 공유 (Codex, PR 전용)

- 대표 지시: 원본 사진 2장+설정 재구성 대신 Compare의 현재 카드 JPEG 한 장을 회원에게 전송. 코멘트 중복 입력 제거.
- 별도 브랜치/워크트리: codex/comparison-card-sharing / .codex-worktrees/comparison-card-sharing. #186이 아직 OPEN이라 origin/feat/before-after-design 2283041에서 시작. #186 위의 PR이며 병합 후 main 대상으로 재확인 필요.
- 백업 대기열은 별도 PR #187(2967316)로 완료. 이번 작업에 섞지 않음. App.jsx와 보안 규칙·photo-access·회원 연결·홀딩·일정·급여 변경 없음.
- 카드 검증(4MiB/JPEG/해시/1200폭/600~3000높이/120자), 비공개 Admin Storage 저장, prepare 중복 방지, 동의/권한/스위치 확인, 취소·탈퇴 파일 삭제. 원본 백업 검사 없음. 기존 photos/comparison 읽기 유지, 신규 생성 금지. 프로토콜 3, v2의 card 접근 차단.
- 카드 preview와 upload 동일 바이트. 회원은 이미지+강사+날짜만 봄. 화면을 다시 그리거나 슬라이더를 제공하지 않음. 기존 알림·다운로드 비활성 정책 유지.
- 검증: 앱 3638 통과/147 제외(일반/+30일/+365일), 서버 362, 규칙 425/1 제외, 실제 에뮬레이터 Auth callable 1, 타입·양쪽 웹 빌드 통과. 가짜 API Chrome 320/390/768px 공유→열람→취소 및 SHA-256 동일 확인. 실기기·운영 알림 미검증.
- 배포 순서(별도 승인 후): beforeAfterSharing·notifyBeforeAfterShare·eraseDeletedMemberShares·deleteMemberAccount → 강사 웹 → 회원 웹. 규칙 배포 불필요. 스위치 OFF 유지, 실제 runtimeConfig 조작 없음.
- PR 미리보기 자동 배포도 금지 범위로 보고 [skip ci] 커밋 사용. 로컬 검사만 실행. 병합·배포·스토어 업로드 하지 않음.
- 상세 파일 목록, 검사 한계, 명령 및 중단된 비공개 준비 문서 정책: docs/comparison-card-sharing.md.

## 2026-11-14 — 비포애프터 디자인을 앱의 다른 탭에 맞춤 (`feat/before-after-design`, 병합 · 배포 전)

- 대표: "코덱스가 만든 비포애프터 디자인이 별로, 앱 전체와 조화롭게" → 범위는 비포애프터만(A안). 다른 탭은 그대로
- 회원 탭의 말로 다시 그림 (`src/features/photos/album.css` 거의 전부): 머리 띠(제목 17px · 작은 [사진 추가] 버튼), 40px 회색 검색칸,
  32px 알약 필터, 회원마다 따로 선 카드(반경 14), 날짜별 3열 사진, 원형 선택 표시, 띠처럼 붙는 선택 작업 바, 편집 · 상세는 머리 띠 있는 전체 화면,
  백업 실패는 주황 띠. 색은 모두 테마 변수라 밝은 · 어두운 화면이 같이 바뀐다
- JSX 는 최소: 사진을 못 읽은 칸은 긴 문장 대신 아이콘 + "사진 없음"(전체 문장은 읽어 주는 이름에), 검색 · 필터를 한 띠로 묶음,
  [사진 추가] 글자, 편집의 "원본 복원" → "편집 처음으로"(없는 원본을 되살리는 기능으로 오해됨)
- 비교 이미지: 높이를 사진 비율로(전에는 1300 고정이라 3:4 사진 위아래에 큰 검은 띠 -- 저장 이미지에도 들어갔다). BEFORE/AFTER · 날짜는
  이미지 위 띠에만 쓰고 화면에서 두 번 더 쓰던 줄은 숨김. 슬라이더에 경계선
- 코덱스 미완료 작업(`.codex-worktrees/photo-backup-queue`, 백업 실패 줄 · 대기열)과 같은 파일이지만 다른 줄. 3-way 합치기 시험에서 충돌 0
  (줄 끝 CRLF 만 맞추면). 백업 실패 줄(143행)은 손대지 않음
- 확인: 가짜 데이터 화면으로 320 · 375 · 500px, 밝은 · 어두운, 목록 · 앨범 · 사진 못 읽음 · 선택 · 편집 · 등록 · 비교(나란히 · 슬라이더), 가로 넘침 없음.
  앱 테스트 3628 통과 / 0 실패, 타입 · 린트 · 빌드 통과. 실기기 · 실제 사진은 미확인
- 따로 남은 문제(디자인과 별개, 코덱스 작업 뒤): 대표 폰에서 테스트 회원 사진 2장이 "사진을 불러오지 못했습니다"로 나온다 -- 기기 진단에는
  사진 파일이 found 인데 화면이 못 읽는다

### 같은 브랜치 2차 — 편집 잠김 · 펜 · 자 · 비교 카드 (대표: "편집이 한 번밖에 안 됨, 펜 · 자 없어짐, 비교 결과물 고급스럽게 + 보니따 로고")

- **편집이 한 번만 되던 원인**: 편집 창의 [취소](와 Esc)가 창만 닫고 편집 초안(IndexedDB `albumDraft`)을 남겼다. 초안이 있는 동안 모든 [편집]이
  `disabled={!!draft}` 로 잠긴다 -- 슬라이더를 한 번 만지고 취소하면 그 뒤로 편집 불가, 앱을 껐다 켜도 그대로. 이제 취소가 초안을 지운다(바꾼 것이
  있으면 버릴지 묻는다). 이미 잠긴 폰을 위해 "편집 초안 버리기" 버튼도 둠
- **펜 · 자 되살림**: 예전 자세 기록의 표시 편집기(`App.jsx PostureCanvas` -- 기준선 · 자 · 펜 · 화살표 · 손메모 · 삭제)를 앨범에서 연다.
  사진 1장 선택 띠와 사진 상세에 [펜 · 자]. 저장은 사진 기록의 `marks`(편집기가 원래 쓰던 칸) -- `patchAlbum`. 편집기는 body 에 띄운다(포털)
- 표시가 있는 사진은 앨범 썸네일 · 상세 · 비교 카드에 표시까지 그린다. 표시 좌표는 편집기의 3:4 꽉 채운 틀 기준이라 같은 틀을 먼저 만든다
  (`album-render.js markedFrame`). 그래서 표시가 있는 가로 사진은 3:4 로 보인다. 앨범에서 편집 안 한 옛 자세 사진의 rot · scale · x · y 는 그 틀에서 한 번만
- **비교 카드** `src/features/photos/comparison-card.js` (화면 = 저장 이미지): 깊은 검정 + 위쪽 분홍 빛, 브랜드 · "BEFORE & AFTER", 둥근 사진 칸(꽉 채움),
  BEFORE(회색) · AFTER(분홍) 표시, 사진마다 날짜, 아래 "N일의 변화". 회원 이름은 넣지 않는다(이미지는 앱 밖으로 나간다)
- **로고**: 저장소에는 회원 앱 "BONITA VIP" 그림뿐이고 "보니따 필라테스" 로고 파일이 없다. 대표 지시로 그 그림을 참고해 카드 맨 위
  가운데에 굵은 핫핑크(#FF1493) 두 줄 "BONITA / PILATES"(아랫줄을 윗줄 폭에 맞춤)를 그린다. 다른 센터 · 개인 계정은 브랜드 없음.
  진짜 로고 파일을 받으면 `brandFor` 의 logo 에 이미지로 넣는다
- 3차(대표: "로고 더 작게, 사진 더 크게, 아래에 강사 코멘트 칸"): 로고 폭 360→220, 머리 280→206, 바깥 여백 48→26 · 사진 사이 20→12
  (사진 칸 547→581px). 비교 화면에 **강사 코멘트** 입력(120자) -- 카드 사진 아래 "TEACHER'S NOTE" 칸에 3줄까지(넘치면 …), 비어 있으면 칸 없음.
  코멘트는 저장하지 않는다(그 비교 화면에서만). 입력칸에 "회원 이름 · 연락처는 적지 않기를 권함" 안내. 사진 읽기와 카드 그리기를 나눠
  코멘트 입력 · 슬라이더가 사진을 다시 읽지 않게 함
- 확인: 가짜 데이터로 세로 · 가로 사진 나란히 · 슬라이더 · 다른 센터 카드, 표시 있는 사진, [펜 · 자] 열림, 편집 → 취소 → 다시 편집 가능.
  `tests/posture/comparison-card.test.js` 5개 추가. 앱 3633 통과 / 0 실패, 타입 통과. 실제 PostureCanvas 를 앨범에서 연 것은 미리보기 웹에서만 확인 가능

## 2026-11-14 — 사진 백업 대기열·오류 전달 (PR 전용, 병합·배포 금지)

- `origin/main cc2f4a4`에서 새 워크트리 `.codex-worktrees/photo-backup-queue`, 브랜치 `codex/photo-backup-queue-diagnostics`. 로컬 main과 release/1-1-50은 변경하지 않는다.
- 첫 실패에서 중단하던 대기열을 사진별 독립 처리로 변경. 실패 작업/원본 보존, 결정적 오류는 수동 재시도만, 일시 오류는 최대 3회 제한. 기존 localStorage 대기열과 revision 없는 항목 호환.
- SDK 원본 코드·단계·정해진 서버 사유·사진 ID 앞 8자리·조직/회원 ID 존재 여부·빌드·플랫폼을 진단과 사진별 UI에 전달. 개인정보/사진/토큰/경로 원문은 로그에 넣지 않는다.
- 삭제는 부재가 확인되면 쓰기 생략, 기존 문서는 상태만 갱신. 조회 거절을 부재로 취급하지 않고 작업을 보존하되 다른 사진 업로드를 계속한다.
- preparePhotoAccess의 **권한 판단은 그대로**이며 catch의 안전한 logger.warn/details만 추가. 규칙·CORS·회원 연결·홀딩·결제·일정 로직은 변경하지 않았다.
- 최종 웹 빌드 성공: 앱 3,633 통과/147 제외/0 실패(일반·+30일·+365일 각각), 서버 353 통과, 규칙 422 통과/1 제외. 타입·린트 통과. 실기기/실제 최초 403 원인은 미검증.
- 상세: `docs/photo-backup-queue-diagnostics.md`. 이번 작업은 PR까지만. 함수/웹 배포·스토어 업로드·release 반영·병합은 별도 지시 전 금지.

## 2026-11-14 07:30~07:40 — 배포 기록: 공유 함수 · 강사 웹 · 회원 웹 (대표 지시 "함수배포하고 웹도배포해줘")

- 기준 main `2905af4` (#183 · #182 포함). 배포 전 확인: 운영 Firestore · Storage 규칙 = main 파일(공유 차단 블록 포함, 규칙 배포
  필요 없음), 규칙 422 · 앱 3628 · 서버 352 통과 / 0 실패
- **Functions** (`--config firebase.ai-gateway.json`, asia-northeast3): `beforeAfterSharing` · `notifyBeforeAfterShare` ·
  `eraseDeletedMemberShares` 새로 만듦, `deleteMemberAccount` 갱신(공유 기록 정리). 다른 함수는 건드리지 않음.
  비로그인 호출 `beforeAfterSharing` → 401 `share/sign-in-required` 확인
- **강사 웹** — `deploy-main` 로컬 main 을 origin/main 으로 fast-forward 만 한 뒤 `npm run deploy:web`. 운영 파일 28개 전부 로컬
  dist 와 SHA-256 일치, 진입 번들 `assets/index-CMFdw_Z3.js` 에 `2905af4`. #183 의 일지 임시저장 · 원본 백업이 이것으로 나갔다
- **회원 웹** — `gh workflow run deploy-member.yml --ref main` (run 43520810678, success). 진입 번들 `assets/index-CCw6ZBaD.js` 에 `2905af4`
- **공유는 여전히 꺼짐** — `runtimeConfig/beforeAfterSharing` 은 만들지도 바꾸지도 않았다. 켜는 것은 원본 2건 복원 · 실기기 확인 뒤
  테스트 계정부터 (코덱스 계획 5단계)
- 확인 못 한 것: 실제 로그인 사용자로 공유 함수 호출, 알림 발송, 실기기

## 2026-11-14 — Codex Phase 2 백업·일지 통합 (배포 안 함)

- 새 작업 위치 `.codex-worktrees/phase2-finish`, 브랜치 `codex/phase2-finish`. 기존 before-after-phase1 작업 폴더와 미커밋 권한 작업은 그대로 보존했다.
- main `ff7140c`까지 통합. #181의 공유 구현을 유지하고 05dffbe의 일지 초안 이력을 merge로 보존했다. 백업 해시/실제 바이트 검증과 초안 동시 편집·복구 처리를 추가했다.
- Claude 담당 홀딩·사진 접근 권한 코드/보안 규칙은 main과 동일하다. 서버/웹 배포·기능 활성화·실기기 테스트를 실행하지 않았다.
- 원본 2건은 사용자가 휴대전화에서 직접 복원 예정으로, 복원 완료가 아니다. 공유 기본 OFF/AI 공유 비활성 유지.
- 상세 변경 파일·테스트 결과·제외 사유·남은 작업: `PHASE2_FINISH_REPORT.md`, `PHASE2_FINISH_SKIPPED_TESTS.md`.

## 2026-11-14 — 배포 기록: #180 병합 · Firestore 규칙 (대표 지시)

- **병합** — #180 → main `ff7140c` (`[skip ci]`, 대표 지시 범위가 병합 · 규칙이라 회원 웹 자동 배포를 건너뜀. 회원 웹에 빠진 것은
  쓰이지 않는 `holdBlocksLesson` 함수 하나뿐). #181 은 그 전에 `58ebb2a` 로 병합됨
- **규칙** 07:12 KST — main `ff7140c` 의 `firestore.foundation.rules` 를 그대로 (`npx firebase deploy --only firestore:rules --project
  pilateacher --config firebase.foundation.json`). 새 ruleset `0a44e170-e175-49f9-b3af-b0183742dabc`. 게시본을 CLI 로 다시 읽어 main
  파일과 바이트 일치 확인. 배포 직전 규칙 테스트 421 통과 / 0 실패(같은 트리)
  - 직전 게시본과 다른 것은 홀딩 두 블록뿐(사진 권한 회수 · 규칙 2차는 그대로 유지)
  - 롤백: 콘솔 규칙 기록에서 `bf5fbed0-204d-4de6-8fa6-dea0290364a3`(11-13 07:41, 코덱스 319aa80) 복원
  - Storage 규칙은 바꾸지 않아 배포하지 않음
- **강사 웹** ~07:20 KST (대표 지시) — main `ff7140c`, `.codex-worktrees/deploy-main` 의 로컬 main 을 origin/main 으로
  fast-forward 만 한 뒤 `npm run deploy:web`. 배포 전 테스트 3620 통과 / 0 실패. 운영 파일 28개 전부 로컬 dist 와 SHA-256 일치,
  진입 번들 `assets/index-C2WjucpN.js` 안에 `ff7140c` · "이 날짜는 홀딩 기간입니다" 확인. 롤백은 콘솔 Hosting 기록의 직전 버전
- **아직 안 한 것: 강사 앱(스토어) · 회원 웹.** 설치형 앱은 다음 빌드에 들어간다. 회원 웹은 쓰이지 않는 함수 하나 차이라 생략
- 배포 시점에 코덱스가 `codex/phase2-finish`(이 main 위)에서 작업 중이었고 그 규칙 파일은 main 과 같았다 -- 덮어쓴 것 없음

## 2026-11-14 — 홀딩 전에 한 수업은 홀딩 중에도 차감 (`fix/hold-pre-lesson-deduct`, #180 병합 · 규칙 배포 완료)

- 대표 지시. #175 의 홀딩은 **지금** 홀딩 중이면 수업 날짜와 상관없이 차감을 막았다. 어제 수업을 확정 안 한 채 오늘 14일 홀딩을
  걸면, 홀딩 동안은 홀딩이라 막히고 풀리면 7일 차감 기한이 지나 화면에서 영영 확정할 수 없었다.
- 기준을 **수업 시각** 하나로: `functions/shared/pass-hold.mjs` 의 `holdBlocksLesson(pass, lessonAt, now)`. 수업 시각을 못 읽으면 지금으로 본다.
  확정 선택(`planPassSelection`) · `deductPass` · 직접 차감 화면(고른 날짜로 판정, 홀딩 기간이면 "이 날짜는 홀딩 기간입니다" 문구)이 같은 함수를 쓴다.
- **규칙 변경**: 원장 deduct 는 occurredAt 만 본다(request.time 검사 삭제). 회원권 문서는 홀딩 중에도 정확히 한 회차(remainingCount -1,
  serviceUsed 만) 감소를 받는다 -- 그 수업이 홀딩 전인지는 같은 배치의 원장 항목이 가른다. 감소 조정(adjust, delta < 0)은 원장 쪽에서
  지금 시각으로 계속 막는다. **놓은 것 하나**: 원장 없이 회원권만 -1 하는 쓰기는 홀딩 중에도 통과한다(홀딩 아닌 회원권은 원래 그렇다,
  앱은 언제나 원장과 한 배치로 쓴다). 규칙 테스트 406/406.
- 배포: 규칙 → 강사 웹 · 앱. 규칙만 먼저 나가도 옛 앱은 홀딩 중 차감을 화면에서 먼저 막으므로 동작이 같다. 웹만 먼저 나가면 홀딩 전
  수업 차감이 운영 규칙에 막혀 "저장되지 않았습니다" 로 끝난다 -- **규칙 먼저**.
  **운영 규칙 = 코덱스 `319aa80` 의 `firestore.foundation.rules` 그대로** (2026-11-14 콘솔에서 읽어 SHA-256 일치 확인, 게시
  11-13 07:41 KST). 직전 게시본은 11-10(홀딩 규칙 포함). 11-13 게시로 더해진 것: 사진 권한 회수(`canAccessPhoto` ·
  `photoAccessRevoked`, 담당 교체 시 사진 권한 표시 요구) + **규칙 2차 전부**(수업 쓰기 `revision` 필수, "완료" 는 같은 배치 원장 차감
  또는 1.1.43 갈래로만). 규칙 2차는 대표 지시 없이 나갔다. 운영 웹 코드는 revision 을 싣고 저장소 규칙 테스트도 2차를 포함해 통과하므로
  지금 앱은 동작하는 것으로 보이나, 번호 없이 쓰는 옛 웹 탭 · 옛 앱의 일정 쓰기와 옛 앱의 담당 인계는 거절된다(실기기 미확인).
  되돌리려면 11-10 본 복원이 **아니라**(사진 권한 회수가 사라진다) 319aa80 에서 2차 부분만 뺀 새 파일을 내야 한다.
  **대표 결정(2026-11-14): 규칙 2차는 그대로 둔다.** 이제 운영본 = main 계열 파일이므로 "운영본에 블록만 얹기" 는 끝났다 --
  다음 규칙 배포는 #181 병합 뒤의 main 파일로 한다. 일정 저장 · 담당 인계 거절 제보가 오면 이 2차를 먼저 의심한다.
  #181 은 main `58ebb2a` 로 병합됐고(11-14), 이 브랜치를 그 위로 맞췄다. 이제 이 브랜치의 규칙 파일 = 운영본 + 홀딩 두 블록뿐이라
  **병합 뒤 main 파일을 그대로 배포하면 된다.**
- 코덱스 `integrate/phase2-server-data-stability`(로컬 main 에도 있음)가 같은 회원권 update 문의 바로 위 줄(담당 교체 시 사진 권한)을
  고쳤다. 합칠 때 그 줄과 이 변경이 붙어 있어 충돌 표시가 날 수 있다 -- 둘 다 남기면 된다.

## 2026-11-11 — 보니따 스토어 버전 1.1.3

- Apple 로그 90186/90062에서 1.1.2가 이미 승인돼 같은 버전의 새 제출이 거부됨을 확인했다. 보니따 package.json·Android versionName·iOS MARKETING_VERSION을 1.1.3으로 맞췄다. Codemagic의 빌드 번호 부여는 유지한다. 필라티쳐 버전은 변경하지 않는다.
- 기준은 main의 자동 복구·인증 대기 초 표시가 포함된 42fa126. 이 변경 자체로 스토어 업로드는 실행하지 않는다.

## 2026-11-11 — 보니따 누락 조회 자동 복구 · 인증 재시도 초 표시

- 원인: 이관 회원권 productId가 상품명인 경우 `/`를 포함하면 products.doc()가 예외를 내고 memberViews 생성 전체가 실패했다. 잘못된 경로형 상품 참조는 조회하지 않고 기존 수업 유형 판정으로 넘어간다. 원본 회원권·잔여·원장은 수정하지 않는다.
- 앱 조회 문서가 없거나 접근 거절이면 linkMemberAccount의 repairOnly 경로로 자동 복구 후 재조회한다. 이 경로는 인증 uid의 기존 서버 링크와 회원 소유를 확인하며 번호 재매칭·수동 연결 덮어쓰기를 하지 않는다. 동시 조회를 막고, 일시적 실패만 2초 뒤 한 번 더 시도한다. 계속 실패하면 준비 중으로 숨기지 않고 오류 코드가 나온다.
- 인증 재발송의 기존 60초 제한을 버튼과 별도 남은 초 문구로 표시한다. 문자 전송의 네트워크·서버·요청 제한 실패에도 최소 재시도 간격을 적용한다. Firebase 제한 해제 시각으로 오해하지 않도록 서버 제한은 더 오래 지속될 수 있다고 안내한다.
- 검사: 앱 전체 3,598개, 서버 346개, 린트·타입·회원 빌드 통과. 브라우저에서 실제 SignIn 60→42→0, 실패 후 대기, Member 누락→복구→홈 확인. 두 실제 대상의 읽기 전용 생성 검증도 잔여 9/29회 보존하며 통과했다.
- 배포 순서: 조회 생성 트리거 4개·linkMemberAccount/linkMemberAccountByOwner·rebuildMemberViews/verifyMemberViews → 회원 웹 → 기존 두 누락 조회 생성. 규칙 변경 없음. 설치형 보니따는 main 새 빌드 필요.
- 강사 iOS 업로드 로그 90186/90062: 이미 승인된 1.1.49의 새 제출 거부. 기존 브랜치를 보존하고 release/1-1-50에 MARKETING_VERSION 1.1.50, Android 기본 versionCode 73을 준비했다. Codemagic BUILD_NUMBER 부여는 기존대로다. 스토어 업로드는 수행하지 않았다.

## 2026-11-10 — FC매니저 지점 회원 현황

- 더보기 → 회원·회원권 → 지점 회원 현황. FC매니저의 관리 지점 회원을 강사별로 펼쳐 이름·전화번호·잔여를 42px 행에 표시한다. 대표·총괄도 조회 가능하며 강사에게는 메뉴가 없다. 지점 없는 FC는 전체 조회로 풀리지 않는다.
- 이름·전화번호·강사 검색, 지점 선택, 이름순/잔여 적은 순. 회원 클릭은 기존 상세로 연결한다. 휴대폰은 한 열, 넓은 화면은 여러 강사 열이다.
- 강사별 활성·미만료 잔여를 합산하고 홀딩 잔여는 별도 표시한다. 공유권은 각 회원에 같은 공유 잔여를 표시하며 전체 회원 수는 중복 제거한다. 보관·심사용 회원은 제외, 종료 회원과 담당 미지정 회원은 0회로 남긴다. 조회 실패 시 오래된 잔여를 보여주지 않는다.
- 기존 조직 회원/회원권/직원 조회 권한을 사용한다. 서버·저장소 규칙·회원 앱 변경 없음. main 웹 및 release/1-1-49 반영 대상. 설치 앱은 해당 브랜치 새 빌드 필요.
- 브라우저 가짜 회원 40명으로 320/390/1024/1440px, 전화번호·가로 넘침·검색·상세·새로고침·지점 제한·실패 화면 확인. 잔여·공유·홀딩·지점 분리 단위 검사와 화면 회귀 검사 추가.

# 이어서 작업하기 — 최근 변경과 남은 일

## 2026-11-15 — 배포 기록: #202 강사 웹 · #203 보니따 앱 움직임 (대표 지시)

- #202(아이폰 잔여 줄이기) 강사 웹: main `835c0c5`, 배포 전 테스트 3728 통과, 운영 `version.json` = `mwhdko5a-835c0c5`
- #203(보니따 앱 움직임) 병합 → main `3bd4360`. 보니따 웹 자동 배포 성공, 운영 CSS 에 `member-page-forward` 들어간 것 확인. 강사 웹 · 서버는 바뀐 것 없음
- 앱: `release/1-1-52`(05bad8c)에 #201 · #202 · #203 모두 들어 있다 -- 강사 1.1.52 · 보니따 1.1.4, 대표가 Codemagic 에서 빌드
- 움직임의 속도 · 세기는 실기기에서 아직 못 봤다

## 2026-11-15 — 보니따 앱 움직임: 넘김 · 누름 · 창 · 별점 (`feat/member-motion`, `release/1-1-52` 에도 합침 · main 병합 전)

- 대표: "보니따 앱 전체적으로 넘기거나 누를 때 부드럽게, 화면 창 열고 닫을 때 · 별점 달 때 스무스하게". 강사 웹 #202 배포도 끝남(운영 `mwhdko5a-835c0c5`)
- 새 파일 `member/src/motion.css` 하나에 모았다 (공용 `src/features/ui/motion.css` 뒤에 불러옴). **전부 `prefers-reduced-motion: no-preference` 안** -- 움직임 줄이기를 켠 기기에서는 꺼진다
  - 누름: 버튼 · 칩 · 수업 줄 · 달력 날짜 · 탭 아이콘 · 비포애프터 줄이 눌리면 살짝 줄어든다. 아이폰 웹뷰가 `:active` 를 그리도록 `main.jsx` 에 빈 touchstart 하나
  - 넘김: 탭을 옮기면 가는 방향에서 화면이 미끄러져 들어온다(`pageDirection` -- 오른쪽 탭 forward · 왼쪽 탭 back, 24px + 흐림 280ms).
    비포애프터 기록을 열면 앞으로, 목록으로 돌아오면 뒤로
  - 창: 아래 시트(수업 상세 · 업데이트 권유)는 바닥에서 올라오고(340ms) 바닥으로 내려간다(170ms). 필수 업데이트 · 카드 크게 보기는 번지듯 열리고, 크게 보기는 닫힐 때도 사라지는 움직임
  - 평가 카드: 나타날 때 떠오르고, [다음에] · [앞으로 묻지 않기] 는 **접히며 사라진 뒤** 부모에게 알린다(`useMotionClose` -- 부모가 듣는 즉시 카드를 걷기 때문)
  - 별점: 새로 켜진 별만 톡 튄다(고른 별 먼저, 앞의 별은 28ms 간격). 이미 켜져 있던 별은 다시 튀지 않는다. 고른 숫자도 따라 커진다
- 닫히는 움직임은 170ms = `use-motion-close.js` 의 기다림 180ms 안 (테스트가 고정)
- 확인: 새 `tests/member/member-motion.test.js` 5. 앱 3735 통과 / 0 실패, 타입 · 린트 · 두 앱 빌드 통과. 브라우저에서 탭 방향 · 시트 · 크게 보기 · 평가 카드 접힘 뒤 알림(185ms) ·
  별점이 새 별에만 걸리는 것을 값으로 확인. **움직임이 눈에 어떻게 보이는지는 못 봤다** -- 이 PC 의 미리보기 창이 숨겨져 있어 애니메이션 시계가 멈춰 있었다. 속도 · 세기는 폰에서 보고 조절
- 서버 · 규칙 변경 없음. 회원 웹은 main 병합 시 자동 배포, 앱은 `release/1-1-52` 빌드
## 2026-11-15 — 아이폰에서 잔여 줄이기를 못 하던 것 (`fix/pass-adjust-ios-minus`, 병합 · 배포 전)

- 대표: "아이폰에 횟수 잔여 조정하는 게 마이너스 입력칸이 없다고 함". 원인: 잔여 조정 칸이 `inputMode="numeric"` 인데 "+3 또는 -2" 처럼
  **부호를 직접 쳐야** 했다. 아이폰 숫자 자판에는 '-' 키가 없어 줄이는 조정을 아예 못 했다(안드로이드 · PC 는 됐다)
- 고침(`PassEditSheet`): 방향을 버튼 **[줄이기 −] [늘리기 +]** 로 고르고 칸에는 횟수만. 숫자만 넣고 방향을 안 고르면 "줄일지 늘릴지 위에서 골라 주세요".
  늘리기를 못 하는 사람(FC매니저 -- `mayAdjustRemaining`)은 줄이기 버튼 하나뿐이고 처음부터 골라져 있다. PC 에서 부호를 쳐도("-1") 그 부호를 따른다.
  서버 · 규칙 · 저장 값(delta) 그대로
- 확인: 새 `tests/membership/pass-adjust-direction.test.js` 2(가짜 화면에서 실제로 눌러 봄: 줄이기 −2 · 늘리기 +2 · 친 부호 우선). 앱 3724 통과 / 0 실패, 타입 통과.
  실기기 미확인. 배포: 강사 웹 · 앱 빌드

## 2026-11-15 — 배포 기록: #201 평가 끄기 · 보니따 앱 설치 현황 (대표 지시: "병합하고 배포해")

- 병합 main `2807aa7`. Functions(`deploy-main`): `memberAppStatus`(새로 만듦) · `memberPushSettings`. 서버 테스트 375 통과.
  보니따 웹 자동 배포 성공(2807aa7). 강사 웹은 같은 커밋으로 배포(결과는 아래 줄에 덧붙임)
- 앱 쪽(평가 끄기 · 켠 흔적 남기기)은 새 빌드부터. `release/1-1-52` 에는 아직 #201 이 없다


## 2026-11-15 — 배포 기록: 비포애프터 개편 #194 ~ #200 (대표 지시: "병합하고 배포해")

- **병합**: #194 → #200 차례로 main 에. 위 PR 은 병합 직전 기준을 main 으로 옮겼다. main `8c7235a`
- **Functions** (`--config firebase.ai-gateway.json`, `deploy-main` 의 main 8c7235a): `beforeAfterSharing` · `notifyBeforeAfterShare` · `eraseDeletedMemberShares`.
  지난 배포(feb32b7) 뒤 바뀐 서버 파일은 before-after-sharing.js · share-diagnostics.js 둘뿐 -- 이 둘을 쓰는 함수 셋. 서버 테스트 371 통과
- **강사 웹**: `deploy-main` 로컬 main 을 origin/main 으로 fast-forward 만 한 뒤 `npm run deploy:web`. 배포 전 테스트 3720 통과 / 0 실패.
  운영 `version.json` = `mwhbz0ei-8c7235a` 확인
- **보니따 웹**: 병합 자동 배포 성공(GitHub Actions `deploy-member.yml`, 8c7235a)
- 앱 빌드: `release/1-1-52`(강사 1.1.52 · 보니따 1.1.4) -- 대표가 Codemagic 에서

## 2026-11-15 — 보니따 수업 후 평가 끄기 · 필라티쳐 "보니따 앱 설치 현황" (`feat/member-app-status-and-rating-off`, 병합 · 배포 전)

- 대표: ① "보니따 앱에서 수업 끝나고 하는 평가를 귀찮아하는 사람이 있을 수 있으니 끄는 버튼" ② "누가 아직 안 깔았는지 깔았는지 확인하는 거 더보기에"
- **평가 끄기**: 새 스위치를 만들지 않고 이미 있던 알림 설정 `lessonRating`(memberPush/{uid}.prefs) 하나로 묶었다 -- 끄면 평가 알림(서버가 이미 prefs 를 봄)과
  **홈의 평가 카드**가 함께 멈춘다. 끄는 곳 셋: 평가 카드의 "앞으로 묻지 않기"(한 번 묻고 끔) · 마이페이지 알림 설정(앱) · 마이페이지 알림 설정(웹 -- 웹은 알림을 못 받아도 카드는 끌 수 있게 새 줄).
  다시 켜는 곳은 마이페이지. 서버 변경 없음
- **설치 현황**: 더보기 › "보니따 앱 설치 현황"(대표 · 총괄 = 회원 앱 연결과 같은 사람). 상태 셋 -- 아직 연결 안 함(명부에 userId 없음) ·
  연결됨 · 앱 확인 전 · 앱 사용 중. 근거는 서버만 쓰는 `memberPush/{uid}`: 알림을 허락한 휴대폰 토큰(ios · android) + **새로 남기는 "켠 흔적"**
  (`seen.{ios|android|web}` · `appVersion`). 회원 앱이 켜질 때 이미 부르던 `memberPushSettings get` 에 `seenPlatform` · `appVersion` 을 실어 보내고,
  서버는 **12시간에 한 번만** 적는다. 새 콜러블 `memberAppStatus`(대표 · 총괄만, 회원 id 와 "어디서 · 언제" 만 -- 이름 · 토큰 값 없음, 이름은 강사 앱이 명부에서 붙임)
- **한계(화면이 말함)**: 옛 보니따 앱(1.1.3 이하)은 켠 흔적을 남기지 않는다 -- 알림을 허락했으면 토큰으로 "앱 사용 중", 알림을 끈 채 쓰면 "연결됨 · 앱 확인 전" 으로 보인다.
  그래서 "앱 확인 전" 을 "안 깔았다" 고 말하지 않는다. 새 앱(1.1.4)을 한 번 켜면 바뀐다
- 규칙 변경 없음(memberPush 는 원래 서버만). 확인: 새 테스트 서버 4 · 회원/강사 6, 앱 3728 · 회원 292 · 서버 375 통과 / 0 실패, 타입 · 린트 · 두 앱 빌드 통과. 알림 설정 테스트 두 건은 새 동작(평가 줄 문구 · 웹의 평가 스위치)에 맞게 고침. 가짜 데이터로 설치 현황 화면(폰 폭) 확인. 실기기 미확인
- **배포 순서(지시 뒤)**: Functions `memberAppStatus`(새로) · `memberPushSettings` → 강사 웹 · 보니따 웹(병합 자동). 켠 흔적은 보니따 새 빌드부터 쌓인다(웹은 배포 즉시)

## 2026-11-15 — 보니따 비포애프터 안정화 · 카드 크게 보기 · 카드 꾸미기 · 탭 순서 (`feat/member-before-after-polish`, #199 위 · `release/1-1-51` 에도 합침)

- 대표 폰 화면(보니따 1.1.3 · 1f80d2b) 지적 여섯
- **"공유 자료를 처리하지 못했습니다 (코드 functions/internal)" 뒤 기록이 사라지고 새로고침해야 돌아옴** -- 원인: 서버(`beforeAfterSharing`)는 오류를
  늘 unavailable · failed-precondition 으로 바꿔 보내고 internal 은 만들지 않는다. internal 은 Firebase 호출 도구가 **응답을 못 받았을 때**
  (앱이 뒤에서 돌아오는 순간 · 연결 끊김) 붙인다. 그런데 화면은 한 번의 실패에 목록을 비우고 "아직 받은 기록이 없어요" + 오류를 띄웠다.
  고침: `isTransientSharingError`(internal · unavailable · deadline-exceeded · network, 서버가 이유를 말하지 않은 것만) → 보던 목록 · 동의 그대로,
  2 · 5 · 10초 뒤 다시 확인, 그래도 안 되고 보여 줄 것이 없을 때만 오류. 연결 복귀(online) · 화면 복귀(visibilitychange) 때 바로 다시 확인.
  카드 화면의 15초 확인도 잠깐 실패면 카드를 지우지 않는다. 결정된 실패(동의 철회 · 공유 취소 · 꺼짐)는 예전처럼 바로 거둔다.
  문구: internal 도 "네트워크 연결을 확인한 뒤…" + 코드. **서버 로그로는 확정 못 함** -- `functions:log` 가 일부만 돌려줬다. 코드 근거(서버에 internal 경로 없음)로 판단
- **이미 동의했는데 동의 화면이 순간 떴다 넘어감** -- 서버 답 전까지 동의 상태를 "없음" 으로 두었다. 이제 마지막 동의 상태를 기기에 기억
  (`member/src/before-after-state.js`, localStorage `pilateacher.member.beforeAfterConsent.v1` = `{ "org:client": "granted" }` 한 단어뿐)하고,
  모를 때는 "확인하고 있어요". 받은 목록은 메모리(`lastSeen`)에만 -- 탭을 옮겼다 와도 빈 화면부터 그리지 않는다. 연결이 끊기면(offline) 예전처럼 화면에서 거둔다
- **카드 크게 보기**: 카드를 누르면 `ZoomViewer`(두 손가락 · 두 번 누르기 2.5배 · 옮기기 · PC 휠, 1~5배). 같은 메모리 주소를 크게 보일 뿐 -- 저장 · 다운로드 없음.
  강사 공유 미리보기에는 없다(`zoomable` 은 회원 화면만)
- **카드 꾸미기(강사)**: 기본 **흰 바탕 + BONITA 만 핫핑크(#F0137F, 보니따 앱 분홍)**. PILATES · AFTER 표시 · 기간 숫자 · TEACHER'S NOTE 는 먹색 · 회색.
  변화 카드 화면에 "바탕(흰색 · 아이보리 · 검정)" + "로고 색(핫핑크 · 로즈 · 코랄 · 네이비 · 먹색)". 고른 값은 강사 기기에 기억(`pilateacher.beforeAfter.cardStyle.v1`).
  브랜드 없는 센터는 "포인트 색" 으로 AFTER · 기간 숫자에 쓴다. **이미 보낸 카드는 이미지라 그대로**
- **글자 균형**: 제목 20/800 · 소제목 17/800 · 본문 14 · 보조 12.5~13 · 안내 11 (다른 탭과 같은 단계). 체크 상자와 글이 한 줄에 서도록
  공용 규칙(`.private-member-sharing label` = block)을 이김. 오류는 한 칸(이유 + [다시 확인])
- **탭**: 홈 · 수업기록 · 비포애프터 · 마이페이지
- 회원 웹 자동 배포 경로(`.github/workflows/deploy-member.yml`)에 `ZoomViewer.jsx` · `zoom-view.js` 추가(테스트가 import 그래프와 맞춰 봄)
- 확인: 새 `tests/member/before-after-member-polish.test.js` 13. 앱 3722 · 서버 371 통과 / 0 실패, 타입 · 린트 · 강사 · 회원 빌드 통과.
  브라우저(폰 폭)에서: 동의 기억 뒤 첫 화면에 동의 화면 없음, 첫 요청 internal 실패 → 2초 뒤 목록, 보는 중 두 번 끊김 → 목록 유지 + 작은 안내 뒤 사라짐,
  크게 보기(두 번 누르기 2.5배 ↔ 1배, 벌리기 3배), 카드 바탕 셋이 실제 픽셀로 바뀜, 동의 화면 글자. **실기기 미확인**
- 배포: 회원 웹은 main 병합 시 자동. 설치형 보니따는 새 빌드(회원 앱 1.1.3 -- 스토어에 이미 나간 버전이면 버전 올림 필요, 확인 안 함).
  강사 앱 쪽(카드 꾸미기)은 `release/1-1-51` 빌드에 들어 있다

## 2026-11-15 — 비포애프터 앨범 화면 배치 (`feat/before-after-layout-fixes`, #198 위에 쌓음 · `release/1-1-51` 에도 합침)

- 대표 폰 화면 지적: ① "1장 선택" 띠가 사진 판 가운데에 떠서 사진을 가림 ② 상세에서 [사진 선택] 을 눌러도 아무것도 안 변해 보여 스크롤해서 찾아야 함
  ③ 상세 창 아래 [사진 선택] 버튼이 잘림 ④ "펜 · 자" 이름
- ① 선택 띠는 필터 줄 자리에 서고, 내려가면 머리 띠 바로 밑에 붙는다(`--ba-head` 는 머리 띠 높이를 재서 넘김). 버튼은 옆으로 민다
- ② [사진 선택] → 창을 닫고 그 사진을 화면 가운데로 옮긴 뒤 1초 반짝임. 이미 고른 사진이면 [선택 해제]. 앨범 판을 직접 굴리고(`scrollTo`),
  0.7초 안에 도착 못 하면 바로 옮긴다 -- 이 PC 미리보기 창에서 `scrollIntoView` 부드러운 이동이 아예 시작하지 않았다. 움직임 줄이기 설정이면 바로 이동
- ③ 원인: 사진 상세 · 편집 창이 앨범 안(.ba-root 는 isolation)에 있어 아래 탭 막대(z-40)가 창의 아랫부분을 덮었다. 이제 본문(body)에 띄운다
  (`.ba-root.ba-layer`, z 75 = 담당 변경 70 위 · 알림 80 아래). 상세는 사진이 남는 자리를 쓰고 버튼 줄은 늘 화면 안. 앨범 아래 여백 104 → 40px
- ④ "펜 · 자" → **그리기**(편집기 제목 "직접 그리기" 와 맞춤). 두 장 골랐을 때 [비포애프터 비교] → [변화 카드 만들기]. 상세의 "이 사진에 맞춰 찍기" → "맞춰 찍기"
- 함께: 잘 끝났다는 알림(사진 저장 · 삭제 등)은 4초 뒤 스스로 걷힘, 실패 문구는 남는다. "사진 저장 완료 · AI 분석은 선택 사항입니다" → "사진을 저장했습니다"
- 확인: 새 `tests/posture/before-after-layout.test.js` 5. 앱 3712 통과 / 0 실패, 타입 · 빌드 통과. 폰 폭(375) + 실제 앱처럼 아래 탭 막대를 둔 화면에서
  선택 띠 위치 · 상세 버튼이 탭 막대 위에 보이는 것 · 선택 뒤 이동과 반짝임 · 편집 창 · 변화 카드 화면(가로 넘침 없음)을 확인. 실기기 미확인

## 2026-11-15 — 비포애프터: 부위 이름 (`feat/before-after-part-names`, #197 위에 쌓음, 병합 · 배포 전)

- 대표 결정: 부위 사진에 이름을 붙인다. 전에는 부위 사진이 전부 "기타" 하나라 목 사진과 골반 사진이 섞이면 자동으로 고른 짝이 틀릴 수 있었다
- 이름 아홉(`album-model.js ALBUM_PARTS`): 목 · 어깨 · 등 · 허리 · 복부 · 골반 · 고관절 · 무릎 · 발목 · 발 · 팔 · 손목. **방향이 "기타" 인 사진에만**,
  **안 붙여도 된다**(그러면 지금까지처럼 "기타"). 사진 기록의 `albumPart` 칸 -- 없으면 예전 그대로, 방향을 정면 등으로 바꾸면 지워진다
- 붙이는 곳: 사진 등록(방향이 기타일 때 부위 선택이 뜸) · 사진 편집의 "촬영 정보". [지난 사진에 맞춰 찍기] 로 찍은 사진은 겹친 사진의 부위를 이어받는다
- 쓰이는 곳: 사진 위 이름표(`26.11.14 목`) · 방향 필터("부위 · 목" -- 있는 부위만) · [변화 카드 만들기] 와 겹쳐 찍기의 짝 고르기
  (`albumGroup` = 방향, 부위 사진이면 방향 + 부위) · 비교 화면의 "다른 방향" 경고(부위가 달라도 뜬다)
- 확인: 새 `tests/posture/before-after-part-names.test.js` 7. 앱 3707 통과 / 0 실패, 타입 · 빌드 통과. 가짜 사진 셋(목 · 골반 · 이름 없음)으로
  편집에서 이름 붙이기 → 이름표 · 필터 · 겹칠 사진 · 카드의 두 장이 목끼리로 바뀌는 것을 브라우저에서 확인. 등록 화면의 부위 선택은 코드로만 확인
- 규칙 · 서버 변경 없음. 사진 백업 기록은 사진 기록을 통째로 옮기므로 `albumPart` 도 따라간다(따로 확인하지는 않았다)
- 남은 것: 이미 찍어 둔 부위 사진은 이름이 없다 -- 강사가 편집에서 하나씩 붙여야 한다. 부위 목록이 실제 수업과 맞는지 대표 확인

## 2026-11-15 — 비포애프터: [지난 사진에 맞춰 찍기] · 부위 사진 반영 (`feat/before-after-ghost-capture`, #196 위에 쌓음, 병합 · 배포 전)

- **겹쳐 찍기(B)**: 앨범의 [지난 사진에 맞춰 찍기] 또는 사진을 열어 [이 사진에 맞춰 찍기] → 촬영 화면에 그 사진이 반투명으로 겹친다.
  회원을 윤곽에 맞춰 세우고 찍으면 나중에 맞출 일이 거의 없다. 겹침은 `연하게 → 진하게 → 끔`, 방금 찍은 사진 확인 때도 켜 둘 수 있다.
  **겹침은 화면에만 있다 -- 찍히는 사진에는 안 들어간다**
- 새 촬영 화면을 만들지 않았다. 자세 기록의 `PostureCaptureScreen` 에 `ghost` 하나를 더하고(`AlbumCaptureScreen` 이 한 방향짜리로 감싼다),
  카메라 권한 · 수평 센서 · 타이머 · 실패 진단을 그대로 쓴다. 자세 기록 쪽은 `ghost` 를 넘기지 않아 달라진 것이 없다
- 찍은 사진은 회원 · 오늘 날짜 · 겹친 사진과 같은 방향으로 **확인 칸 없이 바로 저장**. 저장에 실패하면 촬영 화면이 방금 찍은 사진을 쥔 채 남는다.
  겹칠 사진을 못 읽으면 겹침 없이 촬영을 연다
- **기기별로 어떻게 끝나나**: 안드로이드 · iOS(실시간 미리보기 빌드) = 겹침 보임. `VITE_IOS_NATIVE_CAPTURE_ENABLED=false` 로 빌드한 iOS = 미리보기가 없어
  겹칠 수 없다 → "이 빌드의 아이폰에서는 겹쳐 찍기를 쓸 수 없어요 · 찍은 뒤 [자동으로 맞추기]" 라고 말한다(**실제 스토어 빌드가 어느 쪽인지는
  Codemagic 환경값을 봐야 안다 -- 저장소에는 `.env.example` 에만 false 가 있다**). 웹 = 웹캠이 있으면 되고, 없으면 기존 "카메라를 열 수 없습니다 [다시 시도]" + [앨범]
- **부위 사진** (대표: "전신이 아니더라도 부위를 비포애프터할 수도 있음" -- 목 · 골반 · 고관절 사진 예시): 세 군데를 고쳤다.
  ① 겹칠 사진 = **가장 최근에 찍은 사진의 방향**에서 가장 오래된 것(`ghostCandidate`) -- "기타"(부위)를 뒤로 미루지 않는다
  ② [변화 카드 만들기] 의 두 장 = 방금 찍은 사진 + 같은 방향의 가장 오래된 사진(`suggestPair`, #195 의 규칙을 바꿈)
  ③ 자동 맞춤 실패 문구 = "자동 맞춤은 전신 · 상반신 사진에서 돼요. 부위 사진은 직접 맞추거나 [지난 사진에 맞춰 찍기]" (#196 의 문구를 바꿈).
  **부위 사진은 자동 맞춤이 안 된다**(어깨 · 골반이 기준이다) -- 부위 사진에서는 겹쳐 찍기가 답이다
- 확인: 새 `tests/posture/before-after-ghost-capture.test.js` 7. 앱 3700 통과 / 0 실패, 타입 · 빌드 통과. 가짜 카메라 영상으로
  겹침 표시 → 촬영 → 확인(겹침 유지 · 단계 바꾸기) → 저장 → 앨범 복귀를 브라우저에서 확인
- **확인 못 한 것**: 실제 폰 카메라. 안드로이드는 웹뷰가 카메라 위에 투명하게 얹히는 구조라 겹친 사진이 보일 것으로 보지만 **보지 못했다**.
  겹친 사진과 미리보기의 비율이 다른 사진(3:4 가 아닌 옛 사진)에서 윤곽이 얼마나 맞는지도 실기기에서 볼 것
- 남은 것: 부위 사진은 전부 "기타" 하나라 목 사진과 골반 사진이 섞이면 자동으로 고른 짝이 틀릴 수 있다(사진을 열어 [이 사진에 맞춰 찍기] ·
  직접 두 장 고르기는 된다). 부위 이름(목 · 어깨 · 골반 …)을 사진에 붙이면 풀린다 -- 대표 결정 필요

## 2026-11-15 — 비포애프터: 두 사진 [자동으로 맞추기] (`feat/before-after-auto-align`, #195 위에 쌓음, 병합 · 배포 전)

- 대표 결정: 사진 맞추기는 **자동 맞춤(A)부터**, 겹쳐 찍기(B)는 그 뒤. 강사가 두 손가락으로 일일이 맞추던 일을 버튼 하나로
- 카드 화면 "맞출 사진" 칸에 [자동으로 맞추기]. 자세 분석과 같은 기기 내 MediaPipe 인식기(`loadLandmarker`)로 두 사진의 자세 점을 찾고
  `src/features/photos/auto-align.js` 가 확대 · 위치를 정한다. **사진은 어디로도 나가지 않는다** -- 받아 오는 것은 모델 파일뿐(첫 사용 때)
- 맞추는 법: 전신이 둘 다 보이면 코 ~ 발목(키), 아니면 어깨 ~ 골반(몸통 길이). **작게 찍힌 쪽만 키운다**(1배 미만으로 줄이지 않음, 최대 3배),
  옮길 때도 칸 가장자리에 빈 띠가 생기지 않는 만큼만. 그 안에서 두 사람이 같은 자리에 오는 곳을 고른다. 구도 차이가 커서 완전히 못 맞추면
  "최대한 맞췄어요 · 조금 어긋날 수 있어요" 라고 말한다
- 실패는 종류별: `align/person-not-found`(사람 못 찾음, 어느 사진인지 말함) · `align/body-not-visible`(어깨 · 골반 안 보임) ·
  `align/model-unavailable`(인식 도구를 못 받음 = 네트워크) · 그 밖은 "(코드 …)". **실패하면 맞춰 둔 값은 그대로**, 성공하면 [되돌리기].
  진단 `album_auto_align_done` / `album_auto_align_failed`(feature `before_after_align` -- 코드 · 어느 사진(0/1) · 걸린 시간만, 회원 · 사진 식별 없음)
- 확인: 새 `tests/posture/before-after-auto-align.test.js` 8. 앱 3693 통과 / 0 실패, 타입 · 빌드 통과. 크기 · 위치가 다른 가짜 사진 두 장 +
  가짜 인식기로 버튼 → 카드가 맞춰지는 것, 실패 문구 두 종류를 브라우저에서 확인
- **확인 못 한 것(중요)**: 실제 사람 사진에서 MediaPipe 가 얼마나 잘 잡는지는 보지 못했다 -- 이 PC 에 실제 수업 사진이 없다.
  측면 · 헐렁한 옷 · 기구에 가린 사진에서 어긋날 수 있다. 병합 전 실기기에서 실제 사진 몇 쌍으로 볼 것. 첫 사용 때 모델 받는 시간도 폰에서 확인
- 규칙 · 서버 변경 없음. 배포(지시 뒤): 강사 웹 · 앱
- 다음: 겹쳐 찍기(B) -- 촬영 화면에 지난 사진을 반투명으로. 폰 카메라 화면을 새로 붙이는 일이라 웹에서 어떻게 끝나는지 먼저 정한다

## 2026-11-15 — 비포애프터: 보내기 전 동의 안내 · [변화 카드 만들기] 한 길 (`feat/before-after-easy-path`, #194 위에 쌓음, 병합 · 배포 전)

- 대표: "강사들이 편리함을 느껴야 해". 제안 넷 가운데 **동의 안내 · 한 길**만 한다. 코멘트 길이(120자)는 **빼기로 결정** -- 그대로 둔다.
  사진 맞추기는 따로, **자동 맞춤(A)부터** (겹쳐 찍기 B 는 그 뒤)
- **동의 안내**: 서버 `beforeAfterSharing` 에 `teacherConsent` 추가 -- 강사가 보내기 전에 회원 상태를 읽는다.
  `ready` · `consent_needed` · `not_linked` · `not_open`(센터 스위치의 memberIds 에 없음) 넷만 돌려주고 이름 · 계정 · 동의 시각은 안 나간다.
  물을 수 있는 사람 = 그 회원 사진을 볼 수 있는 강사(`mayAccessPhoto`) + 스위치의 teacherIds. 규칙 변경 없음(콜러블)
- 화면(`share-readiness.js`): 앨범 머리에 `앱 공유 가능` / `회원 동의 필요` / `앱 미연결` / `앱 공유 준비 중`. 카드 화면에서 막혀 있으면
  [회원에게 공유] 자리에 이유 + 다음 걸음, 동의가 필요한 경우에는 [회원에게 보낼 안내 문구 복사](복사가 막힌 기기는 문구를 펼쳐 보여 줌).
  [이미지 저장]은 늘 남는다. **못 읽으면(옛 서버 · 오류) `unknown` = 막지 않고 예전처럼** -- 진단 `teacherConsent` 단계로 남김
- **한 길**: 사진 2장 이상이면 앨범 맨 위 [변화 카드 만들기] → 두 장이 골라진 채 카드 화면. 고르는 법 `album-model.js suggestPair`:
  같은 방향끼리 가장 오래 떨어진 두 장, 없으면 가장 오래된 것 + 최근 것. 카드 화면 위 `① 사진 확인 ② 한마디 ③ 보내기(저장)`.
  [공유 기록] · [AI 분석 기록]은 [더보기] 안으로. 화면 이름 "비포애프터 비교" → "변화 카드"
- 확인: 새 테스트 앱 8(`before-after-easy-path`) · 서버 5(`teacher-consent`). 앱 3685 · 서버 371 통과 / 0 실패, 타입 · 빌드 통과.
  가짜 데이터로 앨범(표시 · 버튼) · 막힌 카드 화면(이유 · 문구 펼침) 브라우저 확인. 실기기 미확인
- **배포 순서(지시 뒤)**: Functions(`beforeAfterSharing`) → 강사 웹 · 앱. 화면이 먼저 나가도 깨지지 않는다(옛 서버는 invalid-action →
  `unknown` → 예전 흐름). 이 워크트리의 `functions/node_modules` 는 불완전했다 -- `npm ci` 뒤에 서버 테스트를 돌릴 것

## 2026-11-15 — 비포애프터 개편: 카드 색감 · 배치 · 기준선 · 자 · 손메모 (`feat/before-after-final-polish`, 병합 · 배포 전)

- 대표 지적 여섯: ① 받은 카드가 너무 핫핑크 ② 사진 배열이 왼쪽으로 쏠림 ③ 기준선이 중복 선택처럼 보이고 여러 개가 의미 없음
  ④ 확대하면 자도 커짐 ⑤ 손메모 크기를 자유롭게 ⑥ 손메모 기울기
- **카드**(`comparison-card.js`): 검정 바탕 + 형광 분홍 → 아이보리 종이(`#FBF8F5`) + 채도 낮춘 로즈(`#C8557D`) 하나. 로즈는 AFTER 표시 ·
  기간 숫자 · 코멘트 머리에만. 보니따 표시는 두 줄 분홍 로고 → 먹색 한 줄 워드마크(BONITA 굵게 + PILATES 가늘게), 머리 높이 206 → 148.
  사진 위 기준선은 분홍 → 흰 점선. **이미 공유된 카드는 그대로다**(카드는 이미지로 저장된다) -- 새로 보내는 것부터 새 색
- **앨범**: 날짜별로 줄을 끊지 않고 한 판으로 잇는다(폰 2칸, 480px~ 3칸). 날짜는 사진 위에 `26.11.13 · 정면`. 하루 한 장 찍는 회원은
  줄마다 사진 하나가 왼쪽에만 붙었다. 화면 맨 위를 가로지르던 [공유 기록] 큰 버튼은 필터 줄의 글자 버튼으로
- **비교 화면**: 카드 → [나란히 · 슬라이더] [기준선] [좌우 바꾸기] → 맞출 사진 [BEFORE · AFTER] → 코멘트 → [이미지 저장] [회원에게 공유].
  맞출 사진을 접힌 칸의 선택 상자로 고르던 것을 눌러 고르게. 숫자 조절 · 사진 바꾸기는 접어 둠
- **공유 화면**: 회원 식별번호(UUID) 안 보임 -- 연결이 안 됐을 때만 "센터 회원과 연결이 필요해요". 확인 칸 · 공유 기록 모양 정리(기록은 날짜로)
- **보니따 앱**: 카드 이미지가 곧 카드(흰 칸 안에 또 카드 X), 이미지 아래 "선생님 · 날짜" 되풀이 없음(머리에 있음), 가운데 정렬.
  회원 웹은 main 병합 시 자동 배포, 설치형은 새 빌드
- **기준선**(`PostureCanvas`): 시트 → 도구 위 띠 `어깨선 · 골반선 · 무릎선 · 발목선 · 중심선`. 누르면 그 이름의 선이 그 자리에 바로 놓이고
  (이름표 붙음), 다시 누르면 지워진다. 놓인 것만 켜진 것으로 보인다 -- 전에는 무엇을 골라도 "가로선 긋기" 였고 앞의 두 줄이 늘 칠해져
  있었다. 기준선 모드에서는 그리지 않고 선을 끌어 옮기기만(가로선은 위아래, 세로선은 좌우). 표시에 `guide` · `label` 칸 추가, 이름 없는 옛 선은 그대로
- **자**: 화면 기준 크기(확대 배율 k 로 나눔) -- 확대해도 두께 · 손잡이 · 눈금 그대로. 자 · 손잡이는 사진 위 **별도 판**(`toolLayerRef`)에
  그려 확대 중에도 선명하다(사진 판은 CSS 로 늘어나 흐려진다). 확대한 채 켜면 보이는 화면 가운데에 놓인다. 안내 문구 "두 손가락으로 옮기고"
  는 틀린 말이었다(두 손가락은 확대) → "흰 손잡이로 옮기고 분홍 손잡이로 돌려요"
- **손메모**: 고르면 점선 틀 + 손잡이 둘(아래 오른쪽 = 크기, 위 가운데 = 기울기). 고른 손메모 위에서 두 손가락 벌리기 · 돌리기도 된다
  (그 밖에서는 지금까지처럼 사진 확대). 0° · 90° 근처 3° 안에서는 딱 붙는다. 표시에 `scale`(0.4~6) · `rot`(도, 기준점 = 글자 왼쪽 위) 추가 --
  없으면 예전 그대로. 계산은 `posture-annotations.js`(`transformAnnotationText` 는 가운데를 고정), 캔버스 · SVG 두 곳이 같은 축으로 돈다
- 확인: 새 `tests/posture/before-after-final-polish.test.js` 18 + 자 확대 2. 앱 3677 통과 / 0 실패, 타입 · 강사 · 회원 빌드 통과.
  가짜 사진으로 앨범 · 비교 카드 · 공유 · 편집기(기준선 놓기 · 끌기, 3배 확대 중 자, 손메모 손잡이 · 두 손가락) · 보니따 받은 카드를 브라우저에서 확인.
  **실기기 미확인** -- 특히 두 손가락 손메모 조절과 손잡이 잡는 느낌은 폰에서 봐야 한다
- 규칙 · 서버 변경 없음. 배포(지시 뒤): 강사 웹 → 강사 앱 빌드, 회원 웹은 병합 시 자동
- 남은 것: 손메모가 사진 밖으로 커지면 크기 손잡이가 사진 틀에 가려 못 잡는다(끌어서 안으로 옮기면 됨) ·
  예전 "나란히 · 슬라이더" 사진 공유(카드 이전 방식) 화면은 손대지 않음 · `npm run lint` 의 기존 오류 33건(테스트 파일 9개)은 이 변경과 무관

## 2026-11-10 — 수강권 홀딩은 실제 사용 중지

- 기존 `holdPass`는 사유에 홀딩을 적고 만료일만 연장했다. 이제 `managePassHold` 서버 트랜잭션이 활성 소속의 대표·총괄매니저·FC매니저를 확인하고 `holdFrom`/`holdUntil`, 만료일, expiry 원장을 함께 저장한다. 잔여·급여·기존 출석은 바꾸지 않는다. 재요청은 중복 연장하지 않는다.
- 지금부터 1~365일, 종료 시각부터 자동 이용 재개. 조기 해제는 남은 홀딩 시간만큼 연장을 되돌려 실제 중지한 시간만 남긴다. 날짜 지정(일반 연장)은 별개다. 과거의 기간 연장 기록은 임의로 홀딩으로 전환하지 않는다.
- 차감 선택과 직접 차감 모두 홀딩을 제외하고, Firestore 규칙도 모든 역할의 차감과 홀딩 기간 수업의 소급 차감을 거절한다. 홀딩 칸은 클라이언트 직접 수정 불가. 서버 양도도 홀딩이면 거절하며 읽은 뒤 홀딩이 걸리는 경합은 원본 갱신 시각 조건으로 차단한다.
- 새 일정 입력은 수업일에 필요한 수강권이 홀딩이라면 거절한다. 다른 정상 수강권이 있으면 기존 선택 규칙대로 이용 가능. 기존 예약은 자동 취소하지 않으며 구버전 앱의 예약 화면 자체를 잠그는 것은 아니다. 구버전도 홀딩 수강권 차감은 규칙에서 거절한다.
- 듀엣 공유권의 홀딩은 두 회원 모두에 적용. 회원 홈·마이페이지는 보관된 잔여와 재개 시각을 표시하며 홀딩을 '잔여 없음'으로 안내하지 않는다. 일시 중지로 회원의 담당 강사 묶음이나 보유 회차를 없애지 않고, 홀딩 중 회원을 종료 보관할 수도 없다.
- 검증: 전체 앱·날짜 이동 검사 통과, 함수 343개, 저장소 규칙 404개. 운영 규칙 후보는 기존 운영본 `dd4b66e5-881b-49b1-8508-73616334ee0a`에 이번 홀딩 3개 변경만 적용, 관련 58개 통과. 보류된 수업 완료 규칙의 기존 테스트 1건은 운영 원본에서도 실패함을 대조했으며 그 변경은 배포하지 않는다. 기존 규칙 테스트의 2026-10-30 고정 날짜를 전날로 고쳐 7일 차감 제한과 충돌하지 않게 했다. 브라우저 가짜 데이터로 회원 홈/마이페이지 320·390·768px, 강사 홀딩/해제 폼 확인.
- 배포 대상: managePassHold, handoverPass, 회원 투영 트리거 4개, linkMemberAccount/linkMemberAccountByOwner, rebuildMemberViews/verifyMemberViews. 서버·홀딩 규칙 이후 두 웹, release/1-1-49 반영. 보니따 설치형은 main 새 빌드 필요.

## 2026-11-10 — 보니따 회원 경험 · 수업 후 평가 알림

- 회원 홈: 다음 수업 → 회원권 합계·회원권별 펼침 → 최근 선생님 피드백 → 달력·선택일 수업 → 최근 기록. 같은 피드백을 홈에서 반복하지 않는다. 기록 탭은 날짜별 묶음과 시각으로 구분한다. 숫자·차감·회원권 계산은 그대로다. 라이트/다크, 320/390/768px 동작 확인.
- 취소 마감(30시간 전) 알림을 서버 발송과 새 앱 설정에서 제거했다. 옛 앱의 설정값은 알림 전체 끔 선호 보존용으로만 저장하며 30시간 알림을 다시 켜지는 않는다. 수업 30분 전 알림은 유지하고, 종료 10분 뒤 평가 알림을 추가했다. 1분 주기로 확인하며 푸시 실제 도착은 기기·네트워크에 따라 늦을 수 있다.
- 평가 알림: 발송 직전 수업 시각·취소·회원 연결·출석(attended)·이미 평가함·평가 스위치·회원 설정을 확인한다. 수업/회원/종류 키로 한 번만 발송한다. 종료 시각이 없거나 발송 시점까지 출석을 표시하지 않은 수업에는 보내지 않는다. 예전 알림을 모두 껐던 회원은 평가 알림도 기본 꺼짐이다.
- 알림의 조직/회원/수업 id로 정확한 평가를 열며, 서버가 소유·출석·기간을 다시 확인한다. 종료 시각이 있는 수업은 종료+10분부터 평가 가능. 종료 시각 없는 옛 기록은 기존 기간 판정을 유지한다. 몸 컨디션 점수는 기존 집계를 보존하면서 별도 참고 지표로 표시한다.
- 운영 확인 당시 memberPush.mode=off, scheduleSync.memberRating.mode=all. 배포 순서: 서버(sendMemberLessonReminders, memberPushSettings, memberLessonRating) → 두 웹 → 알림 스위치 활성화. 시작 시 sweptUntil을 현재로 맞춰 과거 알림을 몰아 보내지 않는다. 규칙 변경 없음. 보니따 네이티브 새 UI·평가 바로 열기는 main 새 빌드 배포 필요.

## 2026-11-09 — 보니따 업데이트 버튼 · 달력 표시 간격

- 운영 Remote Config의 회원 업데이트 관련 9개 키가 모두 없는 것을 읽어 확인했다. 이제 스토어가 새 버전을 확인하면 이 설정이 없어도 `업데이트하기`를 안내한다. 강제 업데이트 조건은 기존대로이며, 나중에는 오늘만 숨긴다. 웹은 스토어 안내 대상이 아니다.
- Android는 지원 시 Play 즉시 업데이트, 그 외에는 스토어 열기. iOS는 앱스토어 열기. 이 로직이 설치된 앱에 들어가려면 보니따 네이티브 앱을 main으로 새로 빌드·배포해야 한다. 코드상 Codemagic 회원 워크플로는 push 자동 트리거가 없고, iOS는 업로드만 / Android는 프로덕션 초안 업로드다.
- 달력 날짜 원과 수업 점을 별도 행에 놓아 겹침을 없앴다. 오늘·선택 날짜·예정·완료 의미는 유지한다. 브라우저 320/390/520px에서 원과 점 간격, 가짜 플러그인으로 양 플랫폼 업데이트 버튼·나중에 동작을 확인했다. 실제 스토어 설치는 별도 검증 대상이다.
- 앞선 #172는 main `77dccfc`, release/1-1-49 `119a7e1`에 반영 완료. 강사 운영 웹 `9fe5f82a01acd5ac`, 회원 운영 웹 `59c9dee5a303066f` 배포 및 실제 제공 파일 확인 완료.

## 2026-11-09 — 듀엣 동시 출석 · 필라티쳐 / 보니따 VIP 화면 전환

- 하단 탭, 수업 상세, 저장·완료 표시에 두 앱의 공통 전환을 쓴다. 필라티쳐 일지 입력창은 저장 뒤 접히고 수업 상세는 그대로 열린다. 보니따 VIP는 수업 상세를 닫으면 열기 전의 버튼으로 초점을 돌린다.
- 기기의 동작 줄이기 설정을 따르고, 음성 기록 중에는 수업 상세를 즉시 닫는다. 두 앱의 브라우저 동작은 확인했다. 실기기 확인은 별도다.
- 듀엣은 회원 카드의 출석도 `둘 다 출석`으로 두 명을 한 번에 처리한다. 공통 출석 진입점도 일괄 저장 경로로 보내므로 다른 화면에서 한 명만 출석 처리되지 않는다. 노쇼·취소는 개별 선택을 유지한다. 기존 회차 차감·급여·확정 판정은 그대로다.
- 과거 한 명이 예약으로 남은 확정 수업은 잠긴 출석 버튼을 누르라고 미처리에 나오지 않는다. 이미 저장된 출석은 수정하지 않으며, 출석한 회원의 미작성 일지·미확인 기록은 계속 남긴다.
- 이번 변경은 규칙·서버 함수 변경 없음. `main` 병합 후 두 웹 운영 배포 및 필라티쳐 `release/1-1-49` 반영 대상이다. 보니따 앱 빌드 기준은 `main`.
- 앞선 #171 일지 저장 유지 수정은 이미 main 및 release/1-1-49에 병합했고 강사 웹에 배포했다(Hosting `5407aaabb8b76c65`). 운영 규칙은 당시 운영본에 별점 두 경로 거절 블록만 추가한 `dd4b66e5-881b-49b1-8508-73616334ee0a`이며, 보류 중인 규칙 2차는 배포하지 않았다.

## 2026-11-09 — 수업 상세에서 일지 저장 후 계속 진행

- 일정에서 연 수업 상세는 직접 입력 저장, 노코멘트, 음성 기록 완료 후에도 열어 둔다. 일지 입력만 접고 같은 화면에서 회원 피드백과 수업 확정을 이어갈 수 있다.
- 직접 입력 저장이 실패하면 입력 내용을 그대로 둔다. 운영 배포 및 실기기 확인은 아직 진행하지 않았다.

## 2026-11-09 — 병합 · 배포 #167 (대표 지시 "pr병합배포해줘")

- 병합 #167 → main `5dba6d0`. Functions 9개 배포(아래 배포 기록), 강사 웹 `npm run deploy:web`, 회원 웹은 병합으로 자동 배포(성공)
- **규칙은 배포하지 않음** -- 운영 규칙에 별점 블록이 없어도 기본 거절이라 동작이 같다. 다음 규칙 배포 때 "운영본 + 이 블록" 으로 함께
- **스위치는 꺼진 그대로.** 켜기: 대표 설정 → 앱 업데이트 · 운영 스위치 → "회원 앱 수업 후 별점" 에서 강사 한 명
- 회원 투영의 lessonId 는 그 회원의 회원권 · 수업 · 메모가 바뀔 때(트리거) 실린다. 시범 강사 회원에게 바로 띄우려면 rebuildMemberViews

## 2026-11-09 — 보니따 VIP 수업 후 별점 평가 (`feat/member-lesson-rating`, 스위치 꺼짐)

- 대표 요청: "매 수업 어땠는지 별 표시로 빠르게 · 강사님에겐 비공개 · 강사별 몇 점 받는지 누적 횟수로". 대표가 보낸 화면은 회원 앱에
  없어서 새로 만듦 (카카오 의견 보내기 링크만 있었다)
- 항목 · 문구 · 기간(3일) · 판정 · 집계는 `functions/shared/lesson-rating.mjs` **한 곳**. 항목 3개: body(대표 화면 그대로) · care · again
  (뒤 둘은 제안 -- PR 설명에 후보). id 는 저장 열쇠라 바꾸지 말고 새 id 로 추가
- 회원 앱 홈 맨 위 카드(`member/src/lesson-rating.jsx`): 기간 안 가장 최근 출석(차감) 수업 하나. 서버에 먼저 물어 꺼져 있으면 아무것도
  안 그림. "다음에 할게요" · 보낸 수업은 기기(`pilateacher.member.ratingSeen`, 수업 id 만)에 적어 다시 안 묻는다. 이를 위해 회원 투영
  history 에 `lessonId` 를 실음(차감만) -- 서버가 회원 문서를 다시 만들기 전의 옛 문서에는 없어서 카드가 안 뜬다
- 저장 · 읽기: 서버 함수 `memberLessonRating`(status · submit) · `lessonRatingStats`(대표만). `lessonRatings/{lessonId}_{clientId}` +
  `lessonRatingStats/{instructorId}` 한 트랜잭션, 두 번 눌러도 집계 한 번. 담당 강사는 수업 문서에서 읽음
- **규칙**: 두 경로 `allow read, write: if false` (대표 · 강사 · 회원 모두). 규칙 파일 · 테스트만 -- **미배포**. 운영 규칙에 이 블록이
  없어도 기본 거절이라 동작은 같다(문서화 · 테스트 고정 목적)
- 스위치 `runtimeConfig/scheduleSync.memberRating` (off · listed(강사 uid) · all), 없으면 꺼짐. 대표 설정 → 앱 업데이트 · 운영 스위치에
  "회원 앱 수업 후 별점" 카드 + "수업 후 별점 · 강사별 집계" 카드(이름 · 누적 건수 · 항목별 평균만)
- **배포 순서**: Functions(memberLessonRating · lessonRatingStats · updateRuntimeConfig) → 회원 투영 다시 만들기(또는 다음 변경 때 자연히)
  → 회원 웹 · 앱 → 대표가 강사 한 명 켜기. `deploy-member.yml` paths 에 공용 파일 추가함 -- 병합하면 회원 웹이 자동 배포된다
- 확인 못 한 것: 실기기 · 운영 서버 · 에뮬레이터 밖 실제 트랜잭션

## 2026-11-08 — #165 병합 · 배포 (대표 지시 "병합하고 배포")

- **병합** #165 → main `837a8c5`
- **Functions** manageNotice 만 갱신 (`--only functions:manageNotice`, main `837a8c5`). 규칙은 바꾸지 않음 -- 배포 안 함
- **강사 웹** `npm run deploy:web` — build `mw79jlyt-837a8c5`. 배포된 JS 에 "이사님 전달사항" · 한 문장 움직임이 있는 것을 확인
- 폰 앱에는 아직 없다 -- 다음 강사 앱 빌드에 들어간다(1.1.47 · 1.1.48 브랜치에는 없음). 옛 앱에서는 이사님 전달사항이
  같은 제목의 공지(팝업 한 번)로 보인다
- 확인 못 한 것: 운영에서 이사님이 실제로 저장해 보기, 실기기

## 2026-11-08 — 일정 탭 맨 위 정리 · 한 문장 · 이사님 전달사항 (`feat/schedule-top-compact`, #165 병합 · 배포됨)

- 대표 요청(스크린샷). 1.1.47 에 넣지 않음. 같은 날 "대표 → 이사" 로 이름을 바꿈(화면 글자만 -- 권한은 그대로 대표(owner) 계정)
- 급여 카드 한 줄: 왼쪽 "이번 달 급여 ₩X"(검정), 오른쪽 "자세히 보기 ›". "(확정된 수업 기준)" · 확정 대기 N건 · 회원권 없어 빠지지
  않는 수업은 카드에서 빼고 내 급여 화면 맨 위 요약(#164 의 세 숫자)에서 본다 -- 거기에 이미 같은 계산으로 있다
- 한 문장: "오늘의 한 문장 · 종류" 라벨 삭제. 새로 실행 · 백그라운드에서 돌아올 때마다 그날 요일 종류 안에서 새로 고르고, 직전 문장은
  기기에 적어 두어 연달아 안 나온다(`pickSentence`). 나타날 때 글자 살짝 올라오기 + 테두리 한 번 빛남 + 반짝이 아이콘(index.css
  `pt-sentence-*`, transform · opacity 만, reduced-motion 이면 없음). 펼침 · "오늘은 닫기" 그대로
- 이사님 전달사항: 저장은 **기존 공지 문서**에 `kind: "owner_message"` (규칙 변경 없음). 쓰기는 manageNotice, **대표만**(총괄매니저 거절
  `notice_owner_message_owner_only`). 팝업 · 공지 목록에서는 빠지고 일정 탭 맨 위(한 문장 위)에 한 줄. 설정은 더보기 → 대표 설정 →
  이사님 전달사항(120자, 미리보기, 지우기 확인). 강사 화면은 앱 시작 + 30초 넘게 나갔다 돌아올 때 새로 읽는다
- **배포 순서: manageNotice(Functions) 먼저 → 웹 · 앱.** 옛 서버는 제목 없는 글을 "제목을 입력해 주세요" 로 거절한다.
  kind 를 모르는 옛 앱(1.1.47 이하)에는 전달사항이 "이사님 전달사항" 제목의 일반 공지(팝업 · 목록)로 보인다
- 확인 못 한 것: 실기기(폰 복귀 시 문장 바뀜 · 애니메이션), 운영 서버에서의 저장

## 2026-11-08 — 내 급여 화면 개편 (`feat/my-pay-page`, 배포 · 병합 전)

- 대표 지시(급여 상세 UI/UX 개선). **계산 로직 · 데이터는 바꾸지 않음** -- 분석 결과는 PR 본문. 묶음은 `src/features/schedule/my-pay.js`
- 전체 화면 "내 급여": 위 고정(뒤로 · 제목 · ‹ 2026년 10월 ›, 다음 달은 이번 달까지), 달 버튼 중복 제거
- 맨 위 세 숫자: 이번 달 예상 수업료(= 확정 + 대기) · 확정 수업료 · 확정 대기(N건, 핑크는 여기만) + "수업료만 · 인센티브 · 노쇼 · 보너스 · 세금 따로"
- 급여 계산 내역: (구분 · 단가) 줄, 누르면 그 수업들, "수업 정정 · N건", 확정 수업료
- 수업 정정 내역(전 "보정"): 회원 · 원래 수업 날짜(지난달이면 표시) · 원래 +금액 · 정정 −금액 · 사유 · 처리 날짜, 누르면 회원 상세
- 수업별 상세: 주(월 시작) 접힘 기본, 주 순액, 필터 전체 / 확정 / 대기 / 정정, 줄마다 날짜 · 시간 · 회원 · 개인/듀엣 · 구분 · 건당 단가 · 판정 사유 · 상태
- 확정 대기 줄은 `upcomingPayRows`(upcomingPayPreview 가 이 줄을 더하도록 바꿈 -- 카드와 화면 합계가 같다)
- 남은 것: 지난달 수업의 정정은 원래 수업 날짜를 아직 읽지 않음("지난달 수업"으로 표시) · 강사 "금액 문의" 버튼(지금은 안내 문구) · 실기기 확인

## 2026-11-08 — 회원 카드 수강권 줄을 쉽게 (`feat/member-card-pass-bar`, 배포 · 병합 전)

- 대표: "수강권 그래프를 강사들이 이해 못함, 나도 잘 안 감, 글자가 작다". 카드(와 출석 체크)의 여정 줄(앱 이전 회색 + 1차 · 2차 … +
  점)을 **지금 회원권 하나**로 바꿈: "이번 회원권 · 5번째 등록" · "20회 중 12회 사용" · 굵은 막대 하나. 판정은
  `src/features/membership/pass-usage.js`. 여정 전체는 회원 상세(PassJourneyBar md)에 그대로
- 미리 끊은 다음 회원권은 합치지 않고 "다음 회원권 · 20회 대기"(점선 표시)로 따로. 판정: 마지막으로 쓴 회원권까지가 지금, 그 뒤 안 쓴 것이 대기
- 카드 아래 글자 13px → 15px(TYPE.body), 넘치면 줄바꿈(칸 밖으로 안 나감). "가장 빠른 만료" → "만료 12.31", 1:1 · 2:1 둘 다 있을 때만 종류별 횟수

## 2026-11-08 — 오늘의 한 문장 (`feat/daily-sentence`, #161 위에 쌓음)

- 대표 제안: 팝업 · 움직이는 문구 대신 일정 화면 주 범위 아래 고정 배너. 판정 · 문장은 `src/features/schedule/daily-sentence.js`
- 한 줄(접힘) → 누르면 "오늘의 작은 실천" + "오늘은 닫기"(그날만, 이 기기). 요일별 종류: 월 자부심 · 화/목 회원 관리 · 수 전문성 ·
  금 성장 · 토/일 주말 격려(대표 제안의 "주말은 격려" 를 함께). 미리 쓴 63 문장, 날짜만으로 고름(모든 강사가 같은 날 같은 문장),
  한 종류를 다 쓸 때까지 겹치지 않음
- 하지 않은 것(다음 단계, 서버 · 규칙 · 대표 화면이 따름): 대표가 문구 추가 · 수정 · 특정 날짜 지정, 월요일 보니따 대표 메시지,
  외부 사용자 / 보니따 소속 구분, 스크롤하면 접히기(한 줄이라 필요 없다고 봄), 영구 끄기 설정

## 2026-11-08 — 강사 앱 핫핑크 테마 (`feat/theme-hotpink`, #160 위에 쌓음, 배포 · 병합 전)

- 대표: "크게 변경하지 않으면서 부드럽게 핫핑크 그라데이션" → 예시(밝은 · 어두운) 보고 "딱좋음"
- 바꾼 것은 색 토큰(`src/design-system/tokens/colors.js`)뿐 + 그라데이션 세 곳: 일정 맨 위 띠(`--header-grad`) · 오늘 날짜 칸(`--grad`, 흰 글자) ·
  "확인할 수업" 띠(`--grad-soft`). 보라 강조 → 핫핑크(밝은 #E0136E/#C2155F, 어두운 #E8317F/#FF6FAA), 어두운 배경은 살짝 따뜻한 검정
- 의미 색(노쇼 빨강 · 출석 초록 · 경고 주황 · 토요일 빨강)은 그대로. 배치 · 글자 크기 · 기능 그대로
- 일정 카드 프리셋: 보라 → 핫핑크로 교체(8개 상한), 개인 수업 기본값 핫핑크. 보라를 골라 둔 저장값은 기본값으로 돌아간다
- 사진 촬영 화면 등 직접 적혀 있던 보라(#4C4399 · rgba(76,67,153)) 몇 곳도 핫핑크로

## 2026-11-08 — 강사 앱 아이콘 · 시작 화면 교체 (`feat/app-icon-hotpink`, 배포 · 병합 전)

- 대표 확정 아이콘(핫핑크 P + 필라테스 동작). **강사 앱만** -- 보니따 VIP(member-app/)는 손대지 않음
- 원본 `resources/icon-only.png` (1024): 받은 그림의 흰 여백 · 미리 깎은 둥근 모서리를 지우고 정사각형을 분홍으로 채움(가장자리는
  주변 그라데이션으로). 모든 크기는 `node tools/brand/instructor-icons.mjs` 한 줄로 다시 만든다 -- iOS AppIcon(알파 없음) ·
  Android mipmap(옛 런처 둥근 사각 · 원, 적응형 배경=그림 · 전경=투명) · Play 512 · 웹 icon-192/512/maskable · apple-touch ·
  네이티브 시작 화면(Android drawable · iOS Splash.imageset · resources/splash*)
- 웹 로딩 화면(App.jsx Splash): 어두운 배경 + 핫핑크 빛 · 새 아이콘 · 분홍 문구 · 분홍 진행 막대. 색은 `SPLASH_THEME` 하나 (테마와
  무관) -- 네이티브 시작 화면과 같은 색이라 열릴 때 튀지 않는다. `Logo` 는 이제 아이콘 그림(로그인 · 머리 · 로딩 셋)
- 안드로이드 `ic_launcher_background` #D9136A, PWA background_color #0E0A10
- 앱 빌드: `release/1-1-48` (1.1.47 + 이 아이콘, 버전 1.1.48 · versionCode 71). 실기기 · 스토어 표시는 대표 빌드 뒤 확인

## 2026-11-07 밤 — 회원권 발급 상품 고르기 간소화 (`feat/pass-issue-simple-picker`, 배포 · 병합 전)

- 대표: "리스트가 너무 많아서 뭘 눌러야 할지 모름". 이름 칩 40여 개를 한꺼번에 늘어놓던 것을 세 단계로:
  ① 수업 종류(1:1 · 2:1 · 디오사 · 기타) → ② 등록 구분(급여카테고리, 하나뿐이면 건너뜀) → ③ 그 상품만(회차 적은 순, 이름은 카드 아래)
- 이름을 알면 맨 위 검색 한 칸(띄어쓰기 · 대소문자 무시, 구분 이름으로도). 구분에 상품이 하나면 바로 고름
- 판정은 `product-groups.js` 의 issueChoices · issueChoiceOf · searchIssuableProducts. 상품 데이터 · 규칙 · 저장 경로는 그대로
- 상품 수 자체는 줄지 않았다 -- 행사 상품 정리(보관)는 상품 관리에서 대표가

## 2026-11-07 밤 — 병합 · 배포 (대표 지시 "남은 규칙 및 배포 다 진행해줘")

- **병합** (대표 확인 후): #155 → #152 → #153 → #156 → #154 → #151 → #148. main `6b84924`
- **규칙** 23:40 KST — 운영본 `a04695f2` + 알림함 블록(#153) + 취소 횟수 읽기 고침(#155) **만**. 규칙 2차는 여전히 미배포.
  새 운영본 `fc41b638-bde8-47ac-b112-5c21edbc4107`, **롤백 대상 `a04695f2-0894-4370-89b9-a5f67c3ceeb7`**.
  배포 전 같은 후보로 `RULES_UNDER_TEST` 391/399 (실패 8 = 규칙 2차 7 + 날짜 고정 1, 전과 같음)
- **Functions** (main `6b84924`): memberCancelLesson · grantMemberCancel · updateRuntimeConfig · handoverPass · sessionUpPass 갱신,
  teacherPushSettings 새로 만듦. 스위치(`runtimeConfig/teacherPush`)는 없음 = 꺼짐 -- 푸시는 안 나간다. 알림함은 회원 앱 취소가
  켜진 강사에게만 쌓인다
- **강사 웹** `npm run deploy:web` — build `mw6im3xh-6b84924`. 회원권 발급 "강사 기준 단가" · 알림함 · "회원 취소" 표시 · 취소 횟수 경고가
  배포된 JS 에 있는 것을 확인. 열려 있던 탭은 새 버전 안내가 뜨거나 새로고침이 필요
- **앱 빌드 브랜치** (대표가 Codemagic 에서 직접, 업로드는 대표):
  - 강사 앱: **`release/1-1-47`** (main `6b84924` 까지 합침). 1.1.47 에만 `includePlugins`(강사 앱 플러그인 고정)가 있다 --
    #148 의 `@capawesome/capacitor-app-update` · #143 의 messaging 이 강사 앱에 들어가지 않게. **1.1.45 · 1.1.46 으로 빌드하지 말 것**
    (1.1.45 에는 오늘 main 을 합쳤지만 includePlugins 가 없다). 1.1.47 이 이미 스토어에 올라갔으면 1.1.48 을 새로 따야 한다
  - 보니따 회원 앱: **`release/member-1-1-1`** (main `6b84924` + #143). 버전 1.1.1 (iOS MARKETING_VERSION · Android versionName ·
    member-app/package.json). 애플 90062 · 90186 은 1.1.0 재사용 때문 -- 1.1.1 이면 풀린다. 강제 업데이트(#148)는 Remote Config 키가
    비어 있으면 아무것도 안 뜬다

## 2026-11-07 — 보니따 VIP 앱 업데이트 안내 · 강제 업데이트 (`feat/member-force-update`)

- Firebase Remote Config 키 아홉 개 (`member_*`, member-app/README.md "업데이트 안내"). 콘솔에 아직 안 만들었다 --
  비어 있으면 아무것도 안 뜬다. 판정은 강사 앱 update-gate.js 를 그대로 쓰고, 스토어에 새 버전이 없거나 확인 못 하면
  막지 않는다. 강제는 `member_force_update_enabled = true` 일 때만
- 네이티브 플러그인 둘(`@capawesome/capacitor-app-update` 8.1.1, `@capacitor/app`) -- **회원 앱 새 빌드에만 들어간다.**
  루트 package.json 에도 넣었다 (CI 가 루트에서만 설치). 강사 앱 cap sync 도 이 플러그인을 집는다 (아래 위험)
- 위험: 루트에 있는 플러그인은 강사 앱 네이티브에도 들어간다 (#143 의 messaging 도 같다). 강사 앱 capacitor.config 에
  includePlugins 를 두면 막을 수 있다 -- 대표 결정 필요

## 2026-11-07 — 회원권 발급: 강사 기준 단가 직접 입력 · 결제 수단 필수 (`feat/pass-issue-manual-unit-price`, 병합 · 배포 전)

- 대표 결정 4건: ① "지점마다 가격이 같다" 철회 ② 직접 넣은 단가는 **기준값(baseUnitPrice)만** 바꾼다 -- 부원장 5:5 ·
  인수인계 25,000 · 20회 미만 신규 단가는 차감 때 그대로 위에 선다, 부원장은 20회 미만 판정 제외(이미 판정 1 이 맨 앞)
  ③ 입력은 대표 · 총괄매니저 · FC매니저 ④ 결제 수단은 접힌 칸 밖, 기본값 없음
- 판정 한 벌: `functions/shared/pay-rates.mjs` `resolveIssueUnitPrice` · `standardIssueUnitPrice` · `canSetUnitPrice`.
  비우면 제안값(표 · 풀방금액 · 상품 단가), 다르게 적으면 사유 필수, 0원 거부, 역할 밖이면 `Forbidden manualUnitPrice`
- 회원권 문서에 `unitPriceSource`(table · full_room_rate · product · manual) · `standardUnitPrice` · `unitPriceReason` 추가.
  누가는 createdBy. 규칙의 passes create 가 hasAll(하한)이라 **규칙 변경 없음** -- 발급 자체가 canIssuePass(대표 · 총괄 ·
  FC매니저)라 강사 · staff 는 규칙에서 이미 막힘. 새 칸의 타입 검사는 규칙에 아직 없다(후속 후보)
- `issuePass` 는 결제 수단이 비면 `Missing paymentMethod` 로 거부(전에는 카드)
- 칩 이름 "1:1 1:1 PT" 중복 정리(`productNameChips` 의 chipPrefix)
- 남은 것: 상품에 지점 달기(B안)는 하지 않았다 -- 규칙 변경 · 배포가 따른다. 직급 이벤트(점장 · 팀장 31,000)는 기준값을
  보지 않으므로 직접 입력이 그 판정에는 닿지 않는다(대표 확인 필요). 실기기 · 웹에서 아직 안 봄

## 2026-11-07 — 취소 횟수 추가 부여: 경고 · 사유 셋 · 강사 재량 1회 (`feat/member-cancel-grant-guard`, 배포 · 병합 전)

- 대표 시안("추가로 시스템에 넣으면 좋은 장치")을 지금 코드와 맞춰 본 결과: 기본 3회(설정값) · 사유 필수 · 강사별 내역은 이미 있음,
  센터 · 강사 사정 취소는 원래 차감 안 됨(회원 앱 취소만 used 를 올린다). 이번에 넣은 것:
- **재량 1회, 그 이상은 대표님 권한** (대표 결정 11-07: "관리자 승인 후 적용 = 추가 횟수는 대표님 권한, 대표님에게 직접 요청"):
  대표가 아니면(담당 강사 · **총괄매니저도**) 한 칸(월 · 회원권)에서 **누가 줬든** 추가 합계가 1을 넘으면 거절
  `grant_needs_admin` (트랜잭션 안 원장으로 판정). 화면은 1회 고정, 다 썼으면 버튼 대신 "대표님에게 직접 요청해 주세요"
- **사유 셋** (`GRANT_REASON`: health · centre_schedule · other). 기타만 내용 필수. 예전 화면(문장만)은 other 로 받음
- **부여 전 · 후** 기록: usedBefore · grantedBefore · remainingBefore · remainingAfter. **repeat**: 같은 칸 두 번째 이상
- 경고 창: "취소 횟수를 추가하시겠습니까?" · 기본 횟수는 설정값 · 남은 취소 0회 → 1회 미리보기 · [취소] [1회 부여]. "사유 복사" 없음
- 대표 카드: 강사별 "N건 · N회 · 반복 N건"
- 넣지 않은 것: 반복 부여 **알림**(알림함 #153 이 대표에게도 열리면 그때) · 앱 안의 "요청 보내기" 버튼(지금은 직접 요청) ·
  전화로 받은 취소를 강사가 대신 누른 경우(횟수 안 줄어듦)는 그대로
- 규칙 변경 없음. 배포(지시 뒤): Functions(grantMemberCancel) → 강사 웹. 서버만 먼저 나가면 예전 화면의 강사가 2회 이상을 주려다
  grant_needs_admin 을 본다 (문구는 예전 화면에 없어 "처리하지 못했어요 (코드 grant_needs_admin)")

## 2026-11-07 — 회원 취소 수업을 일정에서 다루는 법 (`feat/member-cancel-schedule-view`, #153 위에 쌓음, 배포 · 병합 전)

- 대표 결정: **지우지 않고 "회원 취소" 로 남긴다.** 판정은 `src/features/schedule/member-cancel-view.js`
- 모양: 주간 칸은 주황 점선 + 왼쪽 주황 줄(강사 취소는 회색 점선), 수업 관리 시트 위 배너 "회원이 앱에서 직접 취소했어요"
  (듀엣 한 명이면 "… 수업은 남은 회원과 그대로 진행돼요"), 출석 배지 "회원 취소"
- [확인]: 이 기기 localStorage(`pilateacher.memberCancelAcks.v1`, 300개) + 같은 수업 알림함 읽음. 알림함 읽음은 다른 기기에서도
  확인으로 친다 → 첫 화면 "회원 취소 N건" 은 **확인 안 한 것만** 센다. 확인해도 일정 · 배너는 남는다("확인함")
- 빈 시간: 출석이 전부 취소인 수업은 새 수업 등록 때 "겹쳐서 등록됩니다" 경고에서 빠진다
- **되살리기 고침**(5차 1단계의 남은 것): 회원 취소를 받은 기기에서 강사가 그 회원 출석을 다시 바꾸면 `allowRevive` --
  전에는 "다른 곳의 취소" 로 막혀 서버에 안 올라갔다. memberCancelledAt 이 없는 기기(옛 탭)는 여전히 못 되살린다
- 알림함 이름 찾기 고침(#153): 알림 clientId 를 기기 회원의 `orgClientId` 로 잇는다 (옛 기기 회원과 이어진 사람은 id 가 다름)
- 규칙 · 서버 변경 없음. 배포는 강사 웹 · 앱 빌드뿐(지시 뒤)

## 2026-11-07 — 취소 횟수 읽기 permission-denied (`fix/member-cancel-ledger-read`, #155, 배포 · 병합 전)

- 원인: `memberCancelLedger` 읽기 규칙이 `resource.data` 를 봐서 **문서가 없는 회원**(취소 · 부여가 한 번도 없음) 읽기가 거절됐다.
  대표 · 강사 모두 같은 회원에서 뜬다. 고침: `resource == null ||` 한 줄. **규칙 배포 하나로 끝**(운영본 + 3줄 후보로 시험)

## 2026-11-07 — 강사 알림함 (`feat/teacher-inbox`, #152 위에 쌓음, 배포 · 병합 전)

- 대표가 "실제 알림 기능 완성" 목록 중 **알림함 먼저**를 골랐다. 푸시 토큰(네이티브) · 대표 발송 현황 · 재시도는 뒤
- 서버: 회원 취소가 되면 `users/{강사 uid}/inbox/{recordId}` 한 건 create (`writeTeacherInbox`). 푸시 스위치 · 토큰과 무관,
  두 번 눌러도 한 건. 이름 없음(clientId 만, 강사 앱이 명단에서 이름을 찾음). 실패해도 취소 · 푸시는 그대로,
  응답 `teacherInbox`(written · duplicate · failed · skipped) + `teacherInboxCode`, 로그 `member_cancel_inbox_failed`
- 회원 완료 화면: 푸시 sent **또는** 알림함 written/duplicate 이면 "담당 강사님께 취소 알림을 전달했어요"
- 강사 앱: 회원 앱 취소가 켜진 강사만 알림함을 듣는다(onSnapshot, createdAt desc 50). 일정 탭 맨 위 "새 알림 N건" 띠 →
  시트(안 읽음 점 · 이름 · 받은 시각) → 누르면 읽음(서버 시각) + 그 수업 열기. 기기 일정에 없으면 "일정을 새로 받은 뒤"
  안내. 못 열면 띠가 코드(`permission-denied` 등)를 말함, 진단 `teacher_inbox_failed`
- **규칙 변경 있음**: `users/{uid}/inbox` 본인 읽기 · readAt 한 번(서버 시각)만, 만들기 · 지우기 거부. 운영본
  `a04695f2`(11-07 09:30Z 배포분)에 이 블록 15줄만 더한 후보로 시험. **배포 순서(지시 뒤)**: 규칙 → Functions → 강사 웹 →
  회원 앱 빌드. 규칙이 먼저 안 나가면 강사 앱 띠가 permission-denied 를 말한다(알림이 오는 강사에게만)

## 2026-11-07 — 회원 취소 → 강사 푸시 · 회원 완료 화면 (`feat/member-cancel-teacher-push`, 배포 · 병합 전)

- 서버: `memberCancelLesson`(cancel) 이 트랜잭션 성공 뒤 `cancelThenNotifyTeacher`(`functions/src/teacher-cancel-push.js`)로
  수업 강사에게 FCM 한 통. 제목 "[회원 수업 취소]", 본문 "11/8(일) 10:00 수업이 회원 요청으로 취소되었어요"(듀엣 한 명이면
  "… 듀엣 수업에서 회원 1명이 취소했어요"), 이름 없음. 푸시가 어떻게 끝나도 취소는 성공 -- 응답에 `teacherNotice`
  (sent · off · no_device · failed · skipped) + `teacherNoticeCode`(원본 코드)
- 한 번만: `notificationSends/{lessonId}_{clientId}_member_cancel_{recordId}` create. 두 번째 호출은 첫 결과를 그대로
- 스위치 `runtimeConfig/teacherPush`(off/listed/all, listed 는 강사 uid, **기본 꺼짐**). updateRuntimeConfig 키만 추가, 화면 카드 없음
- **강사 앱 토큰 저장소는 없었다.** `teacherPush/{uid}`(memberPush 와 같은 모양, 서버만 씀) + 등록 통로 `teacherPushSettings`
  를 서버에 먼저 둠. 강사 앱 쪽은 아직 아무것도 없다 -- 지금은 켜도 no_device. 필요한 것: 강사 앱 iOS `aps-environment`
  entitlement · AppDelegate FCM 전달 · App ID Push, 안드로이드 `@capacitor-firebase/messaging` cap sync(google-services.json 은 있음),
  로그인 뒤 토큰 등록 호출, 안드로이드 채널 `member_cancel`
- 회원 앱: 취소 확인 뒤 완료 화면(초록 체크 · "수업 취소가 완료되었어요"). 아래 줄은 sent 일 때만 "담당 강사님께 취소 알림을
  전달했어요", 그 밖은 "취소 내용은 담당 강사님 일정에 표시돼요"(오류 아님, 원인은 진단 message 에 `cancelled:no_device` 식)
- 규칙 변경 없음 (teacherPush 는 맨 아래 전부 거부 -- 규칙 시험에 줄 추가, 에뮬레이터로는 아직 안 돌림)
- 배포 순서(지시 뒤): Functions(memberCancelLesson · teacherPushSettings · updateRuntimeConfig) → 회원 앱 빌드. 서버만 먼저 나가도
  예전 회원 앱은 teacherNotice 를 무시한다

## 2026-11-07 — 회원 앱 수업 취소 5차 1단계 (`feat/member-cancel`, 배포 · 병합 전)

- **스위치 꺼진 채로 만든 것.** `runtimeConfig/scheduleSync.memberCancel` 칸(mode · userIds · limit · period).
  비어 있으면 꺼짐. 켜지는 조건: 설정 저장 + 그 수업 강사가 시범 목록 + **그 강사의 일정 동기화가 켜짐**.
  판정 한 벌은 `functions/shared/member-cancel.mjs` (서버 · 강사 앱 · 회원 앱 공용)
- 서버: callable `memberCancelLesson`(action status · cancel), `grantMemberCancel`. 트랜잭션 하나로 수업 변경 ·
  횟수 · 기록. 중복 클릭은 "이미 취소함" 성공. 마감은 서버 시각 24시간. 개인은 status cancelled(deletedAt 없음),
  듀엣은 그 사람만 clientIds 에서 빠짐. 둘 다 revision +1, `memberCancellations.{clientId}` 표시
- 기록: `memberCancelLedger/{clientId}`(칸 m:YYYY-MM · p:{passId} 의 used · granted), `memberCancellations`,
  `memberCancelGrants`(사유 · 누가 · 역할 · month). 월은 한국 시각. 다시 일정에 넣어도 횟수는 안 돌아감
- 회원 앱: 예정 수업 → 수업 상세 시트(마감 · 남은 횟수 · [수업 취소] → 확인). 문구 `member/src/cancel-copy.js`.
  투영 schedule 에 **lessonId 를 새로 싣는다** -- 옛 투영(다시 만들기 전)은 상세가 열리지 않는다
- 강사 앱: 동기화 받기가 회원 취소를 출석 "취소" + memberCancelledAt 으로, 일정 탭 하단 "회원 취소 N건",
  회원 상세 "취소 횟수 추가"(대표 · 총괄 · 담당), 운영 설정 카드(스위치 · 3회 안내값 · 월/회원권 · 강사별 월 부여 건수)
- 규칙: 세 컬렉션 쓰기 닫음, 읽기는 직원(부여 기록은 대표 · 총괄). **배포는 운영본 `efcaf678` + 이 블록 29줄만**
  (규칙 2차 제외). 후보 만들기: 운영본을 받아 `match /lessons/{lessonId} {` 앞에 저장소의 블록을 끼운다.
  `RULES_UNDER_TEST=<후보 파일> npm run test:rules` 로 후보 그대로 시험 -- 11-07 결과 385/393, 실패 8 = 규칙 2차 7 +
  날짜 고정 픽스처 1(occurred_at_too_old, 저장소 파일에서도 같음)
- 후속(#145 계열, 11-07): 운영 설정 저장마다 `runtimeConfigChanges/{id}`(누가 uid · 역할 · 언제 · before · after,
  서버만 씀 · 앱은 안 읽음 → 규칙 변경 없음) + 같은 내용의 `runtime_config_updated` 로그. 추가 부여는 요청 ID
  (`memberCancelGrants/{uid}_{requestId}`)로 한 번만, ID 없는 예전 호출은 그대로. 강사 앱 부여 · 설정 저장 실패는
  deviceLog(`member_cancel_grant_failed` · `member_cancel_config_save_failed`)
- **배포 순서(지시 뒤)**: 규칙 → Functions(memberCancelLesson · grantMemberCancel · 투영 트리거) → 강사 웹 →
  회원 앱 빌드(Apple 심사 끝난 뒤 별도 버전, 푸시와 다른 빌드). 켜기는 운영 설정에서 강사 한 명
- 남은 것: 강사가 다시 넣은 개인 수업은 기기의 "다른 곳의 취소" 규칙에 걸려 되살려지지 않을 수 있음(기존 동작) ·
  #143 의 30분 전 알림은 status · clientIds 로 고르므로 취소된 회원은 자동으로 빠짐(병합 시 확인) ·
  시트 화면은 실기기에서 아직 안 봄
## 2026-11-07 — 회원 수업 알림 (지시서 2차 기본, `feat/member-push-reminders`)

- 두 알림: "수업 30시간 전"(취소 마감 안내) · "수업 30분 전"(수업 리마인드). 문구는 대표 확정 그대로, 이름 없음
- 서버 `sendMemberLessonReminders` (5분마다): 지난번 훑은 끝(`notificationState/memberPush.sweptUntil`)부터
  지금까지를 한 칸으로 보고, 시작이 칸 + 30분 / + 30시간 안인 예정 수업만. 최대 15분까지만 거슬러 간다.
  보내기 직전 수업 재확인, (수업·회원·종류) 당 `notificationSends/{lessonId}_{clientId}_{kind}` create 로 한 번만
- 회원 → 계정은 `clients.userId`. 토큰 · 설정은 `memberPush/{uid}` (서버만 씀, 통로 `memberPushSettings`)
- 스위치 `runtimeConfig/memberPush` (mode off/listed/all, 기본 꺼짐) — 대표 화면 "앱 업데이트 안내" 카드
- 규칙 변경 없음 (새 컬렉션은 맨 아래 전부 거부에 걸림 -- 시험으로 고정)
- 한계: 30분 안쪽에 새로 넣은 수업, 이미 훑은 칸 안쪽으로 시각을 옮긴 수업은 놓친다. 보낸 뒤 시각이 바뀌면 다시 안 보낸다
- 네이티브: `@capacitor-firebase/messaging` (iOS 는 FCM 토큰이 필요해 이 플러그인), AppDelegate 전달 코드,
  Firebase 콘솔 APNs 키 업로드 · App ID Push 켜기 필요. 회원 앱 다음 빌드부터

## 다음 폰 빌드 메모 (2026-11-04 대표: "다음번에 넣을게")

- **`release/1-1-45` 에는 #135(회원 이름 수정 · 보관)가 없다.** 브랜치는 main `90d7110` 위 커밋 `cc2b4d8`
  (1.1.45 버전명 · 허용 브랜치). #135 는 그 뒤 `301eebc` 로 병합됐다
- 다음 폰 빌드 때: 새 main 에서 릴리스 브랜치를 다시 딴다. 1.1.45 가 이미 스토어에 올라갔으면 1.1.46 으로 —
  `android/app/build.gradle` versionName · iOS `MARKETING_VERSION` 둘 · `release/android-release-policy.json`
  의 `allowedBranchPatterns` 에 새 브랜치 (1.1.44 · 1.1.45 커밋과 같은 모양). Codemagic 은 대표가 직접
- 폰 앱에 #135 가 없어도 깨지지 않는다 -- 그 기능 버튼이 없을 뿐. 규칙은 이미 나가 있다

## 2026-11-04 배포 기록 (대표 지시) — Functions · 규칙 둘 · 강사 웹

- **Functions** `updateRuntimeConfig` 만 (13:26): 리비전 `updateruntimeconfig-00005-gon`. 롤백 `-00004-viv`(소스 `2a3e687`).
  appUpdate · settlement · scheduleSync 값과 수정 시각 배포 전과 같음, 비로그인 401, 명단 실시간 스위치 칸 없음(꺼짐)
- **규칙 #133** (13:43): `5248b4f2` = `b3708b59` + FC 담당 강사 지점 블록. 게시본 바이트 대조 일치
- **규칙 #135** (16:06): `efcaf678` = `5248b4f2` + 감사 종류 client_renamed · client_archived. 게시본 바이트 대조 일치.
  롤백 `5248b4f2`. **규칙 2차(일정 수정 번호)는 여전히 미배포** -- 다음 규칙 배포도 운영본 기준으로 만든다
- **강사 웹** (16:11): main `301eebc`, Hosting `f7f2601a717bfd78`, 빌드 `mw1s3des-301eebc`, 파일 27개 해시 일치.
  롤백 `1594f14ed3cdb11b` (규칙도 `5248b4f2` 로 함께 -- 웹만 남기면 이름 수정 · 보관이 막힌다)

## 2026-11-04 — 회원 이름 수정 · 보관 (`feat/client-rename-archive`)

- 삭제는 넣지 않았다. 원장 · 급여 회원별 보기 · 강사 폰 사진 · 회원 앱 연결 · `csv_{번호}` 재등록이 회원 문서에
  기대고 있다. clients `allow delete: if false` 그대로
- 보관: 회원 문서 `archived: true` + `archivedAt` · `archivedBy`. 쓸 수 있는 회원권(isDeductablePass, 듀엣 짝 포함)이
  남으면 막는다(`active_pass`). 회원 탭 · 검색 · 수업 등록 회원 선택(mergeRoster) · 회원권 발급 · 회원 관리 목록에서
  빠지고, 회원 관리 "보관된 회원 N명" 묶음에서 되살린다. listClients 는 거르지 않는다(급여 · 감사 · 이력의 이름)
- 이름 수정: 회원 상세(대표 · 총괄 · FC). 이름 한 칸 update + 감사 `client_renamed`(이름 없음) 한 배치
- 규칙: auditActions 에 `client_renamed` · `client_archived`, mayRecordAudit 이 canRegisterClient 로. **배포는
  규칙(운영본 + 이 블록) → 강사 웹.** 규칙이 먼저 안 나가면 두 기능이 permission-denied. Functions 배포는 필요 없음
  (회원 앱 이름은 rebuildMemberViewOnClientWrite 가 다시 만든다)

## 2026-11-04 — 화면 개선 다섯 건 병합 · 강사 웹 7ff08e0 (대표 지시)

- 병합: #125 담당 강사 고르기(지점 칩 · 검색 · 맡은 지점 밖 instructor_out_of_scope, 규칙은 그대로) ·
  #126 회원 관리 지점 → 강사 → 회원(isDeductablePass 기준) · #127 회원권 이력 월 묶음(급여 합계는 대표 · 총괄만) ·
  #128 명단 가벼운 갱신 1단계(시트 열기 · 당겨서 · 30초 복귀, 10초 간격, roster_refresh 진단) · #129 강사 급여 화면
- 강사 웹: Hosting `7bde756acc7aaca9`, 롤백 대상 `5cb5e2aa568e97eb`. 폰은 다음 빌드(대표가 Codemagic 직접)
- 남은 것: 명단 2단계(실시간) 범위 결정 — 지점 전체면 강사가 보는 범위가 담당 → 지점으로 넓어짐 ·
  수업 확정 뒤 전체 읽기(약 2,350건) 가볍게 할지 · #125 규칙 쪽 막기(승인 필요) · 이력 줄별 금액을 FC · 강사에게 숨길지 ·
  급여 화면 "센터 지원" = service_first 로 둔 가정 확인 · #120 · #121(충돌) 그대로 열려 있음

## 2026-11-04 — 배포 기록: 규칙 FC 블록 · 강사 웹 (대표 지시)

- **규칙** 11.04 10:56 — 운영본 `11518131-2e49-4c95-8d62-43f19d2f53b1` 에 #123 의 FC 블록 두 곳만 더한 파일.
  새 버전 `b3708b59-ee17-4746-ac17-822cbdaf5582`. 게시본을 다시 받아 바이트 대조 일치
  - **규칙 2차(일정 수정 번호)는 여전히 미배포** -- 운영 규칙은 main 보다 그만큼 뒤에 있다. 다음 규칙 배포도
    main 을 그대로 올리지 말고 운영본 기준으로 만들 것
  - 에뮬레이터(게시본 그대로): FC 증가 거절(원장 · 회원권 · 한 배치) · FC 감소 성공 · 대표 · 총괄 증가 성공.
    전체 379 중 실패 7 은 전부 규칙 2차 시험 -- 배포 전 운영본에서도 같은 7 (+ FC 증가 1)
  - 롤백: 콘솔 규칙 기록에서 `11518131…` 복원
- **강사 웹** 11.04 11:03 — main `5377471`, Hosting `5cb5e2aa568e97eb`, 빌드 `mw1h33yl-5377471`. 운영 파일 27개 해시 일치.
  롤백 대상 `2b4f3fab131ff12f` (10.31, `2a3e687`). 열려 있던 탭에는 5분 안에 "새 버전이 나왔어요" 가 뜬다
  (옛 빌드에도 알림 코드가 있음). 기록은 docs/web-hosting.md 이력
- 강사 폰 앱은 다음 출시까지 옛 화면 -- FC 증가는 규칙이 막고 "이 회원권을 고칠 권한이 없어요 (코드 permission-denied)"

## 2026-11-04 — 잔여 조정: FC매니저는 줄이는 것만 (`fix/adjust-increase-owner-only`)

- 대표 결정: 잔여 **증가는 대표 · 총괄매니저만**, FC매니저는 감소만. 10-26 결정(FC도 조정)의 증가 쪽을 거둔 것
- 이전 상태: 규칙 · 화면 모두 FC매니저 증가를 **허용**하고 있었다 (규칙 테스트도 FC +3 성공). 최근 14일 FC 증가 기록 0건
- 판정 한 곳: `mayAdjustRemaining(role, direction)` (pass-repository.js). `adjustPass` 가 역할을 받으면 규칙 전에
  `increase_owner_only` 로 막는다. 화면은 FC에게 안내 문구를 보이고 + 값이면 저장을 막는다
- 문구: `src/features/membership/pass-edit-failure.js` (코드 → 문구 테스트). 규칙이 막은 FC 증가(permission-denied)도
  "증가는 대표·총괄매니저만 가능해요 (코드 permission-denied)"
- 진단: `pass_edit_failed` — feature · stage(precheck/commit) · errorDomain · errorCode(원본) · role · direction · delta
- 규칙: 원장 adjust 는 FC면 delta < 0, 회원권 문서는 FC면 잔여가 줄어야. **배포는 대표 지시 뒤** -- 나가기 전까지는
  옛 폰 앱의 FC 증가가 규칙을 지나간다

## 2026-10-31 — 강사 공지 개편 · 업데이트 안내 두 버튼 (`feat/instructor-notices`, 독립 PR)

- **기존 공지사항을 고쳐 맞췄다** (대표 결정, 새로 만들지 않음). 대상의 "센터 선택" 은 **지점 선택**
- 쓰기 · 고치기 · 지우기: 서버 함수 `manageNotice` (functions/src/notice-admin.js). 대표 전부,
  총괄매니저는 자기 공지만. FC · 매니저 · 강사 · 회원 거절. 작성자 이름(소속 displayName) · 올린
  시각은 서버가 적는다. `updateRuntimeConfig` 는 그대로 대표 전용
- 규칙: 공지 문서의 앱 직접 쓰기를 닫음 (create · update · delete false). 읽기는 센터 직원만 그대로.
  옛 앱의 읽음 기록(reads) 규칙은 남김 -- 1.1.43 까지의 앱이 계속 쓴다
- 항목: 제목 · 본문(글자만, 링크 · 이미지 없음) · 대상(전체 강사 / 지점) · 중요 · 표시 종료일(중요는 필수)
- 팝업: 확인 안 한 공지를 최신 먼저 하나씩. [확인했습니다(다시 표시하지 않기)] 는 **기기에만** 적고,
  [나중에 다시보기] 는 이번 실행만. 중요 공지는 확인 전까지 못 닫음. 종료일 지나면 숨김
- **"읽음 N명" 화면은 없어졌다** (서버 읽음 기록을 쓰지 않음). 폰을 바꾸면 기간 안의 공지가 한 번 더 뜬다
- 업데이트 안내(폰, 안내용만): [확인했습니다(다시 표시하지 않기)] = 이 빌드 그만, [나중에 다시보기] = 오늘만.
  필수 업데이트는 그대로 못 닫음
- **배포 순서** (지시 뒤 한 단계씩): Functions `manageNotice` → 강사 웹 → 규칙. 규칙이 나가면 옛 폰 앱의
  공지 쓰기는 막힌다 (읽기 · 팝업은 그대로) -- 대표 · 총괄은 웹이나 새 폰 앱에서 쓴다

## 2026-10-30 — 회원 앱 개편 2단계: 홈 · 수업기록 · 마이페이지 (BONITA VIP 시안)

| 단계 | 상태 |
| --- | --- |
| 1. 버그 — 한마디가 기기 id 로 저장 · 홈 카드 회원권 불일치 | 끝 (#94, 회원 웹 · 강사 웹 배포. 강사 폰 앱은 다음 출시에) |
| 2. 회원 앱 화면 개편 | 끝 (#95, 회원 웹 · Functions 5개 배포) |
| 3. 일정을 센터 서버로 (강사 앱 → lessons → 회원 데이터) | 끝 (#96, Functions 6개 · 회원 웹 · 강사 웹 배포). **강사 폰 앱 출시는 대표가 PC 웹 흐름을 확인한 뒤** |
| 4. 강사 앱 일정 수정 · 삭제 한 번에 (확정된 수업 삭제 막기 포함) | 이 브랜치 (`feat/schedule-edit-one-step`) |

### 서버 기준 동기화 (설계, 2026-10-31)

- 목표: 같은 계정이면 PC · 폰 어디서나 같은 데이터. 설계는 [schedule-sync-design.md](schedule-sync-design.md)
- 순서 (대표 결정): **0단계 백업 안전망 → 1단계 동기화 틀 + 2단계 일정**. 옛 "5단계" 는 이것으로 바뀌었다
- 지금은 기기 → 서버 한 방향뿐이다. PC 웹에서 넣은 일정은 강사 폰 앱에 안 보인다
- 전환 스위치는 Android 프로덕션 100% + 최소 버전 강제 뒤에만. 대표 → 강사 한 명 → 전체
- **강사 폰 앱 출시 보류 -- 0단계와 일정 동기화가 끝난 뒤 한 번에.** 주말은 웹 · 서버 작업만
- 보류: 센터에 소속되지 않은 강사 계정. **사진은 동기화에서 제외** (용량, 원본은 기기에만)
- 0단계 끝 (#101, Storage 규칙 · 강사 웹 배포 2026-10-31). 다음: 1단계 틀 + 2단계 일정
- 함께 드러난 것: 확정 되돌리기가 서버 수업을 completed 로 남긴다 · 같은 계정 두 기기가 백업
  한 자리를 번갈아 덮는다 · 백업은 문서 하나라 1 MiB 한도

### 서버 기준 동기화 3단계 — 본인 전용 일정 (2026-10-31)

- 자리: `users/{uid}/scheduleItems/{itemId}` -- **그 계정 본인만** 읽고 쓴다. 대표 · FC · 다른 강사 불가
- **종류 둘 (PR 3 에서 줄임)**: 개인 일정(이름 · 날짜 · 시각만) · 그룹 수업(메모 칸 제외)
- **기기에만**: 개인 일정 메모 · 수업 메모 · 상담 메모 · 회원 목표. 보내지도 받지도 않고, 규칙이
  그 칸 · 종류를 거절한다. 화면에 "이 기기에만 저장돼요", 개인 일정 유형에 "다른 기기에도 보여요"
- 받는 기간 30일 전 ~ 60일 뒤. 그보다 오래된 일정은 입력한 기기에만
- 병합 순서 #114 → #115 → PR 3 (대표가 누른다)
- 스위치 `runtimeConfig/privateSync` (일정 스위치와 따로, **꺼진 채로 시작**). 꺼지면 웹 · 폰
  모두 서버에 아무것도 쓰지 않는다. **켜기 전에 대표가 개인정보 처리방침을 확인한다**
- PR 1(#114): 규칙 · Functions(privateSync 쓰기) · 저장소 · 테스트. PR 2: 앱 연결 (보내기 ·
  실시간 받기 · 첫 받기 전 스냅샷 · 받은 뒤 올리기 · 충돌 문구 · 대표 화면 두 번째 스위치)
- 한계: 퇴사 · 담당 변경 때 본인 메모 인계 없음 (5단계에서 정한다)
- 배포는 지시받은 뒤 한 단계씩: 규칙(라이브 1차와 diff 먼저) → Functions(updateRuntimeConfig) → 강사 웹

### 서버 기준 동기화 1 · 2단계 — 틀 + 일정 (2026-10-31, 이 브랜치)

- **보내기**: lessons 에 수정 번호(`revision`) · updatedBy · updatedDevice · deletedAt, 그리고
  다른 기기가 다시 그릴 칸(scheduleType · room · equipmentIds · careGrades). 기기 일정은
  `syncRevision` 을 든다. 서버 번호가 다르면 쓰지 않고 `conflict` -- 서버가 이긴다.
  서버의 마지막 쓰기가 이 기기면 충돌이 아니다 (지웠다가 되돌리기)
- **받기**: 앱이 열려 있는 동안 내 수업만 7일 전 ~ 60일 뒤 실시간 (`lesson-sync-repository.js`,
  색인 instructorId + startsAt). `schedule-sync.js` 가 합친다 -- 서버 기준, 메모 · 출석 ·
  확정 기록은 기기 것, 아직 못 보낸 것은 안 건드림, 출석으로 뺀 회차가 있으면 안 지움
- **충돌 문구**: [내 수정 다시 적용](내가 바꾼 칸만) · [그래도 지우기] · [다시 살리기]
- **다른 기기에서 확정됨**: 잠금 (고치기 · 지우기 · 출석 · 확정 막힘). 확정은 일정 문서에
  합쳐 쓰고(merge) 번호는 그대로. 확정 되돌리기는 서버 문서를 예정으로 (+1, 대표 · 총괄)
- **중복 의심**: id 만 다른 같은 수업 → "같은 수업이 두 번 있어요" 시트, 자동 삭제 없음
- **웹 새 버전 알림**: `dist/version.json` 을 5분마다 · 돌아올 때 견준다. 서비스 워커는 이
  파일을 캐시하지 않는다(v5). **이 코드 전의 탭에는 안 뜬다** -- 첫 배포 뒤 탭 새로고침 필요
- **받은 문서 수**: 더보기 → 진단 "일정 실시간 반영 · 받은 문서 (하루)" (계정별, 14일)
- 규칙: lessons 만들기 revision 1 (완료 제외), 고치기 revision +1, 완료로 쓰기는 번호 그대로,
  완료 → 예정은 대표 · 총괄만. **번호 없는 옛 탭 쓰기는 거절**
- **받기 스위치** (`runtimeConfig/scheduleSync`, off · listed · all): 더보기 → 앱 업데이트 안내 →
  "일정 동기화". 대표만 바꾼다(updateRuntimeConfig). **못 읽으면 꺼짐.** 보내기는 스위치와
  상관없이 늘 한다. 처음 받기 전에 0단계 스냅샷을 자동으로 남기고, 못 남기면 합치지 않는다
- **배포 순서**: 색인 → Functions(updateRuntimeConfig) → 규칙 1차(스위치 읽기만, 옛 탭 영향
  없음) → 강사 웹 → 센터 PC 탭 새로고침 → 스위치를 대표 계정에 켜고 확인 → 웹 한 번 더 배포해
  새 버전 알림 확인 → 규칙 2차(수정 번호). 폰 앱 보류
- 못 옮긴 것: 그룹(인원만) · 개인 일정 · 메모는 아직 기기에만 (3단계)

### 회원 등록 — 센터 계정은 더보기 → 센터 회원 관리 한 곳 (2026-10-31)

- 증상: 폰에서 회원을 추가하면 목록에 바로 안 보이고 껐다 켜면 보였다. 스토어 1.1.43
  (Android 73 · iOS 226, 웹 코드는 main #90 까지)과 최신 main 모두 같았다
- 원인 ① 센터 회원 관리에서 등록하면 서버에는 들어가지만 그 화면만 다시 읽었다. 회원 탭 ·
  수업 등록의 회원 선택은 앱의 명부(rosterRevision)를 그려서 앱을 열 때까지 옛 명부였다
- 원인 ② 회원 탭의 "회원 등록" 이 센터 계정에서도 **기기에만** 회원을 만들었다. 명부는
  센터에 없는 기기 회원을 빼서(hideUnlinked) 껐다 켜도 안 보였다
- 고침: 센터 계정 회원 탭에는 등록 버튼 대신 "회원 등록은 더보기 → 센터 회원 관리에서
  해요" + 바로 가기. 개인 계정(심사 · 테스트)은 그대로. 등록 뒤 앱 명부를 다시 읽는다.
  등록 직전에 서버에 같은 연락처를 묻는다(`checkServer`) -- 있으면 만들지 않고 "기존 회원
  보기". 기기에만 있는 회원은 "센터에 등록되지 않은 회원 N명" → 하나씩 올리기 · 잇기
  (`unlinked-members.js`), 자동 삭제 없음
- 폰 앱에는 1 · 2단계와 함께 나가는 빌드에 들어간다

### 서버 기준 동기화 0단계 — 백업 안전망 (2026-10-31)

- 기기별 백업 자리 `users/{uid}/backup/device_{기기 id}` (기기 id: `device-identity.js`).
  `latest` 는 옛 빌드 복원 자리라 같이 쓴다. 다른 기기가 쓴 더 큰 latest 는 줄여 덮지 않는다
- 덮어쓰기 보호는 **자기 지난 백업과** 견준다. latest 와 견주면 PC(40건) 뒤 폰(3건)이
  매번 "대량 손실" 로 막혔다 -- 규칙 테스트가 드러냈다
- 크기: 800KiB 경고, 1,000,000B 넘으면 올리지 않고 `backup/too-large`. 대표 계정 백업은
  1.8KiB (2026-10-31 측정)
- 옮기기 전 스냅샷: Storage `users/{uid}/snapshots/{id}/db.json`, **사진 원본 없이 사진
  목록만**. 더보기 → 백업 → "지금 스냅샷 남기기". 한 번 쓰면 덮기 · 지우기 없음
- 복원: 기기 자리가 둘 이상이면 "어느 기기의 기록을 불러올까요?" 로 고른다
- 코드는 `backup-repository.js` (규칙 테스트가 그대로 돌린다). Storage 규칙 · 강사 웹 배포됨
- 사진은 동기화 목표에서 제외 (대표, 용량). 원본은 기기에만

### 3단계 운영 버그 — 새 일정이 전부 permission-denied (2026-10-31)

- 일정을 서버에 쓸 때 트랜잭션 안에서 먼저 읽는데, 새 일정은 **없는 문서**다. lessons 의
  get 규칙이 `resource.data.organizationId` 를 봐서 없는 문서 읽기가 거절됐다. #96 은
  가짜 저장소로만 시험해 이것을 못 잡았다 -- 규칙 테스트에 트랜잭션 그대로 넣었다
- 고침: 센터 직원은 없는 lesson 도 get 할 수 있다 (`clients` 와 같은 꼴). **규칙 배포 필요**
- 배포 뒤 강사 앱을 열면 오늘부터의 일정이 한 번에 서버로 간다 (처음 맞추기)
- 같은 PR: 수업 등록의 회원 선택에 검색 칸 (`clientMatchesSearch`, 이름 · 연락처)

### 4단계 — 일정 고치기 · 지우기 한 번에 (2026-10-30)

- 판정은 `src/features/schedule/schedule-edit.js` 한 곳 (순수 함수, 테스트 있음)
- 앞날의 일정을 열면 고치는 칸이 바로 펼쳐진다. 오늘 · 지난 수업은 지금처럼 출석이 먼저
- 삭제: 누르면 바로 지우고 토스트에 **되돌리기** (6초). 같은 id 로 돌아가고 회원 앱에도
  다시 예정으로 나간다. 출석으로 회차를 뺀 수업(기기 모드 `deductFrom`)만 한 번 묻는다
- **확정된 수업(`orgSettledAt`)은 지우지도 시간을 바꾸지도 못한다.** 시트는 버튼 대신
  다음 할 일을 말하고(대표: 확정 되돌리기 / 강사: 대표에게 요청), `deleteSchedule` ·
  `saveSchedule` 도 막는다 -- 전에는 지우면 일정만 사라지고 차감 · 급여는 원장에 남았다

### 트리거 호출 수 보기 (3단계 첫 주)

- Firebase 콘솔 → Functions → **사용량** 탭: 함수별 호출 수 그래프.
  `rebuildMemberViewOnLessonWrite` 가 일정 저장 몫이다
- 일 단위 숫자는 로그 탐색기에서 `jsonPayload.message="member_view_rebuilt"` 와
  `jsonPayload.stage="lesson_write"` 로 거르면 막대 그래프에 나온다
- `firebase functions:log` 로 세지 않는다 -- 같은 명령이 실행마다 다른 일부만 돌려줬다
  (2026-10-30 확인)

### 3단계 — 강사 일정 → 센터 서버 → 회원 앱 (2026-10-30)

- 강사 앱 `saveDb` 가 일정이 바뀔 때마다 `lessons/{일정 id}` 에 쓴다
  (`src/features/schedule/schedule-publish.js` · `lesson-schedule-repository.js`).
  등록 · 수정 · 삭제 · 출석 취소가 모두 그 한 자리를 지난다. 확정 단계는 없다
- 싣는 것: 날짜 · 시각 · 수업 유형 · 강사 uid · 지점 · 센터 회원 id. **메모 · 상품명 ·
  차수 · 단가는 없다.** 삭제는 `status: cancelled` (규칙이 삭제를 막는다)
- **확정과 같은 문서다.** 확정이 merge 로 `completed` 를 쓰고, 일정 쪽은 트랜잭션 안에서
  완료된 문서를 건드리지 않는다. 서버와 같은 문서도 다시 쓰지 않는다
- 앱을 열 때 한 번 오늘부터의 일정을 맞춘다 (이 기능 전의 일정). 못 보낸 것은 다음
  저장 때 다시 보낸다 (기기를 껐다 켜면 그 일정을 다시 저장해야 한다)
- 서버: `rebuildMemberViewOnLessonWrite` (새 트리거). 투영에 `schedule` (예정만,
  하루 전부터 60건) -- 못 읽으면 `null` = "모름"
- 회원 앱: 달력 속 빈 점(예정) · 꽉 찬 점(받음), 오늘 수업 카드에 예정 수업, 예정이 있는
  달까지 앞으로 넘김. "예정된 수업이 없어요" 는 schedule 을 아는 문서에서만
- 대표 회원 상세의 "센터 수업 기록" 은 예정 · 취소를 거른다 (`centre-lessons.js`)
- 알림(푸시)은 만들지 않았다. 붙일 때는 수업 전날 예약 알림으로 (오입력 위험)

- 탭: 홈 / 수업기록 / 마이페이지. 예약 탭은 3단계 뒤. 로그아웃은 마이페이지(데이터가
  없는 화면에서만 머리줄)
- 홈: 달력(오늘 핑크 원 · 수업 있는 날 점 · 날짜 누르면 그날 수업) → 그날 수업 카드
  (시각 · 수업 이름 · 강사 · 지점, 그룹 표기 없음) → 남은 횟수 칩("남은 N회 · 서비스
  M회") → 최근 수업 기록 2건
- **오늘 수업 카드는 지금 "받은 수업"(차감)뿐이다.** 예정 수업은 3단계에서 투영에
  더한다. 그래서 빈 문구가 "예정된 수업이 없어요" 가 아니다
- 투영 이력 한 줄에 `lessonType` 을 더했다 → Functions 배포 + 다시 만들기 필요
- 열거나 돌아올 때 최신: 앱이 앞으로 오면(30초 넘게 떠나 있었으면) 조용히 다시 읽는다
- 내부 메모 · 체형 사진 공유는 이번엔 없음 (대표 결정) -- 한마디만 회원에게 간다
- 빠진 것: 진행 링 · 월별 막대 · 리듬 문구 · "알아 두면 좋아요". 색은 핫핑크, 제목은
  굵은 고딕

## 2026-10-30 — 회원 앱 수강권 이름: 상품명 대신 "1:1 필라테스 수업 10회"

대표 결정. 회원 화면은 상품명을 쓰지 않고 수업 유형 + 유상 횟수로 이름을 짓는다.
서비스는 따로 "서비스 2회" (0 이면 줄 없음). 상품명 · 차수는 **서버 투영에서도
뺐다** -- 회원 폰에 내려가지 않는다. 상세는 `docs/member-app-design.md` 2장.

- 유형: 1:1 · 2:1 · 디오사("디오사 프로그램 N회") · 그 밖("필라테스 수업 N회")
- 상품명 · 급여 계산 · 강사 앱 화면은 그대로다. 바뀐 것은 투영(`functions/src/
  member-view.js` · `member-view-triggers.js`)과 회원 앱 화면뿐
- **배포 순서:** Functions 배포 → 투영 재생성(`rebuildMemberViews`, 대표 메뉴) →
  회원 웹은 병합 때 자동. 재생성 전 옛 문서는 앱이 상품명을 무시하고 "필라테스
  수업 N회"(함께 쓰는 것은 2:1)로 부른다. 기기 사본은 판을 올려(2) 옛 것을 버린다
- 회원 앱에는 결제 내역 · 영수증 · 푸시가 아직 없다. 생기면 `pass-label.js` 를 쓴다

## 2026-10-27 — 상품 추가·삭제가 감사 로그에 남는다

**FC매니저도 상품을 만들고 내린다** (대표 결정). 규칙(`canManageProducts`)은
처음부터 그랬고, 발급 화면의 [상품 관리] 버튼만 대표·총괄로 좁혀져 있던 것을
같은 선으로 맞췄다.

### 없던 기록

상품 문서는 `createdBy` 로 "누가 만들었나" 를 들고 있었지만 **목록에서는
보이지 않았고**, 화면의 "삭제"(보관)는 `status` 한 칸만 바꿔서 **누가 언제
내렸는지가 어디에도 없었다.** 그 상품으로는 더 이상 발급되지 않으니 운영이
바뀌는 일이고, 팔던 조건이 조용히 사라지면 반년 뒤 "이 상품 왜 없어졌나" 에
답할 것이 없다.

| 동작 | 감사 항목 |
| --- | --- |
| 상품 추가 | `product_added` · `targetId` = productId |
| 상품 삭제 · 되살림 | `product_archived` · `enabled` 가 방향 (삭제면 true) |

**조작과 기록이 한 배치다.** `ProductStore` 가 `create`/`update` 대신 `commit`
하나를 받는다 -- 따로 나가면 기록만 실패한 조작이 생기고, 감사 로그에서
그것은 "일어나지 않은 일" 과 구별되지 않는다.

이름도 금액도 담기지 않는다 -- `auditLogs` 에는 자유 문장 칸이 하나도 없고,
무엇이었는지는 `targetId` 가 가리키는 상품 문서가 들고 있다.

### 규칙 (배포 필요)

`auditActions()` 에 둘을 더하고, `mayRecordAudit` 이 **이 둘만**
`canManageProducts` 로 넓힌다. 나머지는 그대로 대표·총괄이다.

조작할 수 있는 사람이 기록도 남겨야 한다 -- 기록을 대표에게만 열어 두면
FC매니저의 쓰기가 통째로 거부되고(한 배치라 상품까지 못 만든다), 그러면 다음
사람이 **기록을 빼는 쪽으로** 고치게 된다.

> FC매니저는 `auditLogs` 를 **읽지는 못한다.** 쓰기만 열렸다 -- 센터 전체의
> 조작 이력은 한 사람의 것이 아니다.

### 남은 일

- **규칙 배포 필요** (위 두 줄)
- 웹: 병합 후 `npm run deploy:web`
- 앱: 다음 빌드(1.1.43)


## 2026-10-27 — 발급 화면의 상품 고르기를 두 단계로

**증상.** 발급 화면은 상품을 칩 하나로 늘어놓고 **이름만** 적었다.
"1:1 PT 1차 정상가" 를 10·20·30회로 파는 센터에서는 똑같아 보이는 칩이 셋
서고, 어느 것이 몇 회짜리인지 눌러 봐야 알았다. 고른 상품이 그 회원권의
단가와 급여카테고리를 정하므로, 잘못 고르면 원장이 틀린 채로 쌓인다 --
append-only 라 되돌릴 수 없다.

### 두 단계

1. **이름 칩** -- 이름 하나당 하나. `1:1 1차 정상가 (3)` 처럼 1:1 · 2:1 과
   몇 개가 들어 있는지를 함께 적는다. 이름이 같은 1:1 과 2:1 은 따로 선다 --
   그 둘은 차감하는 회원권부터 다르다
2. **회차 · 금액 카드** -- `10회 · 100만원`, 아래에 급여카테고리 작게.
   회차가 적은 순

회차가 하나뿐인 이름은 칩을 누르는 것으로 끝난다 -- 한 번 더 누르게 하면
지금보다 손이 느려진다. 다른 이름으로 옮기면 고른 상품을 놓는다: 들고 있으면
보이지 않는 카드가 선택된 채로 남고 그 상품의 계약 금액이 그대로 발급된다.

### 같은 것을 쓴다

- 묶음과 순서: `productNameChips` (상품 화면의 `productTable` 과 같은
  `groupProducts` 위에 선다). 순서가 같은지를 테스트가 고정한다
- 카드: `ProductSessionCard` -- 상품 화면(폰)과 발급 화면이 **같은 컴포넌트**다
- "카테고리 다름" 경고: `mixedCategories` 하나로 모았다. 한쪽에만 뜨면 다른
  쪽에서 고르는 사람은 그 사실을 모른 채 고른다

**두 화면은 합치지 않았다.** 권한이 다르다 -- 상품을 만드는 것과 발급하는
것은 다른 일이고, 규칙도 다른 목록으로 묻는다.

### 발급 화면 우상단 [상품 관리]

**메뉴의 "회원권 상품" 과 같은 선이다** -- 대표 · 총괄 · FC매니저
(`showProductAdmin = showProducts`, 규칙의 `canManageProducts`).
고를 상품이 없거나 금액이 틀렸을 때 가는 길이다 -- 메뉴로 돌아 나가면 적어
둔 회원과 금액이 날아간다.

> 2026-10-27 대표 결정으로 FC매니저까지 넓혔다. 처음에는 "대표·총괄만" 으로
> 냈는데(#89), 그러면 FC매니저는 메뉴로는 들어가는데 발급 도중에는 길이
> 없었다. 문을 넓히는 대신 **누가 만들고 내렸는지를 감사 로그에 남긴다**
> (아래).

### 바뀌지 않은 것

발급 흐름(회원 → 상품 → 결제수단·금액 → 발급)과 **저장되는 데이터**는 그대로다.
`chooseProduct` 가 하던 일(기준 회차·금액 채우기)도 그대로다.

### 남은 일

- 웹: 병합 후 `npm run deploy:web`
- 앱: 다음 빌드(1.1.43). **버전은 올리지 않았다**
- Functions · 규칙: 건드리지 않았다


## 2026-10-27 — 급여 집계를 횟수 중심으로

**대표가 급여를 맞추는 단위는 "이 강사가 이 단가로 몇 회" 다.** 카테고리별·
판정별 표는 **왜 그 단가인지**를 설명하는 자리이지 맞추는 자리가 아니다 --
같은 카테고리 안에서도 회차마다 판정이 갈려 단가가 섞이기 때문이다. 설명을
기본으로 두면 맞추는 숫자가 그 아래로 밀린다.

### 화면

- 강사 줄: `N건` → **`N회`** (지점 줄·합계 줄도 같다)
- 강사를 펼치면 **단가별이 먼저**: 단가 · 횟수 · 금액, 비싼 것부터.
  단가 아래에 왜 그 금액인지가 짧게 붙는다 (`payBasisLabel`) --
  "부원장 5:5" · "신규 · 누적 20회 미만" · "재등록 이벤트" · "서비스"
- **[회원별]** 토글: 회원 · 회원권 · 횟수 · 단가 · 금액.
  **같은 회원권이라도 단가가 바뀌면 줄이 나뉜다** -- 한 줄로 합치면 그 줄의
  "횟수 × 단가" 가 금액과 맞지 않고, 대표가 손으로 검산하는 자리가 그것이다.
  회원 줄을 누르면 그 회차의 날짜·시각이 선다 (보정은 "−1회" 로)
- 카테고리별·판정별은 **[상세]** 접기 안으로

### CSV — 한 줄이 수업 한 회다

`payrollCsv` (한 줄 = 지점·강사·카테고리) 를 **`payrollClientCsv` 로
바꿨다.** 옛 모양으로는 "이 회원이 몇 회를 얼마에" 를 셀 수 없는데, 정산에서
맞추는 것이 바로 그것이다. 회차 단위로 내보내면 소계는 엑셀의 피벗이
만든다 -- 반대 방향은 불가능하다.

    월, 지점, 강사, 회원, 회원권, 날짜, 횟수, 단가, 금액

범위 셋: **강사 한 명**(펼친 묶음 안) · **지점 전체**(지점 묶음 아래) ·
**센터 전체**(합계 줄 아래). 강사 하나는 지점을 가로지른다 -- 두 지점에서
수업했어도 급여는 한 번 주고, 줄마다 그 회차의 지점이 적힌다.

### 합계가 어긋나면 테스트가 먼저 떨어진다

    단가별 합 = 회원별 합 = 카테고리별 합 = 강사 금액
    강사 금액의 합 = 지점 합 = 센터 합

셋은 같은 원장 항목을 다르게 묶은 것이라 반드시 같다. 한쪽만 고치는 날
`tests/dual-write/payroll-repository.test.js` 가 먼저 떨어져야 한다 --
화면에서는 세 숫자가 나란히 서 있어도 어느 것이 맞는지 알 수 없고, 그때는
이미 지급한 뒤다.

판정(`rule`)이 비어 있는 옛 항목은 **단가별에서는 센다.** `byRule` 은
버리는데(설명하는 표라 "판정 없음" 이라는 없는 종류를 만들지 않는다), 단가별은
합계를 맞추는 표라 한 건이라도 빠지면 강사 금액과 달라진다.

### 읽기가 둘 늘었다

회원 이름(`clients`)과 회원권 이름(`passes`). 원장 항목은 id 만 들고 있어서,
없으면 대표가 어느 줄이 누구인지 모른 채 숫자만 본다. **못 읽어도 집계는
선다** -- id 가 그대로 보이고 "이름을 불러오지 못했습니다" 줄이 그 사실을
말한다. 이름 때문에 그날 정산을 막지 않는다.

### 스모크 픽스처가 진짜 집계가 됐다

전에는 `byCategory`·`byRule` 을 손으로 적었다. 그러면 새 묶음의 칸이 비고,
무엇보다 **합계가 맞는지 화면으로 확인할 수 없다** -- 손으로 적은 숫자는
손으로 적은 대로 맞기 때문이다. 이제 원장 항목을 적고
`summarizeOrganizationPay` 를 그대로 통과시킨다.

권한은 그대로다 -- **대표·총괄매니저만** (`showPayroll`).

### 남은 일

- 웹: 병합 후 `npm run deploy:web`
- 앱: 다음 빌드(1.1.43). **버전은 올리지 않았다**
- Functions·규칙: 건드리지 않았다 (화면과 집계만)


## 2026-10-27 — 세션업 기간

**쓴 회차로 정한다. 날짜가 아니다.**

    총회차(서비스 제외) 10회 미만 → 3회차까지
    총회차(서비스 제외) 10회 이상 → 6회차까지
    사용 <= 한도면 가능

### 왜 기간을 두는가

거의 다 쓰고 나서 늘리는 것은 사실상 재등록인데, 세션업으로 하면 회당 금액이
**옛 회차까지 합쳐** 다시 나뉜다 (`sessionUpUnitPrice`). 이미 확정된 차감은
그때 단가 그대로라, 늘린 뒤의 단가만 낮아진 채로 남는다 -- 강사의 남은 회차가
전부 그 단가다. 작은 회원권은 기간도 짧다: 10회권의 6회차는 이미 절반이 넘는다.

### 사용 회차는 회원권 문서에서 센다

원장을 훑지 않는다. 화면도 규칙도 하위 컬렉션을 들고 있지 않다.

    서비스사용 = serviceUsed (없으면 총+서비스−잔여 를 서비스로 자름)
    서비스잔여 = 서비스 − 서비스사용, 잔여를 넘지 않게
    사용       = 총회차 − (잔여 − 서비스잔여)

`pass-cards.js` 의 `remainingSplit` 과 **같은 식**이다. 갈라지면 카드의
"정규 잔여" 와 여기의 "사용" 이 더해서 총회차가 안 된다.

**서비스는 세지 않는다.** 서비스 2회를 먼저 쓴 10회권이 4회차에서 막히면,
회원이 돈 주고 산 회차는 아직 2회밖에 안 썼는데 기간이 끝난 것이 된다.

### 기간이 지난 뒤

- **FC매니저** — 버튼이 **잠긴다**(사라지지 않는다). 없어진 버튼은 "이
  회원권은 세션업이 안 되는 종류" 로 읽혀서 대표를 부를 생각을 못 한다.
  잠긴 버튼 옆에 이유가 선다
- **대표 · 총괄매니저** — 사유를 적으면 연다. 사유는 **원장 항목**에
  (`reason` · `windowOverride`), 예외였다는 사실은 **감사 로그**에
  (`session_up_override`). 사유를 감사 로그에 넣지 않는 것은 일부러다 --
  거기엔 자유 문장 칸이 하나도 없고, 하나 열면 언젠가 회원 이름이 들어간다

### 화면 (강사 · FC · 대표 모두)

"세션업 가능 N회 남음" / "세션업 기간 종료". **N 은 지금을 포함한다** --
1이면 지금이 마지막이고, 그때 강조한다. 0 을 마지막으로 쓰면 "끝났다" 와 한
숫자로 겹쳐서 화면이 조건을 다시 쓰게 된다.

서는 자리: 회원권 카드(강사 화면 `PassCard`, 더보기 쪽 `ClientPassRow`),
수업 확정 화면의 단가 줄 아래, 세션업 시트.

### 규칙에는 왜 없는가 (대표 질문 3)

**세션업은 규칙을 아예 지나지 않는다.** `totalSessions` 는 어느 갈래에도 없어
클라이언트가 쓸 수 없고, 짝이 되는 원장 종류 `"sessionup"` 도 허용 목록에
없다. 유일한 길이 Admin SDK(`runSessionUp`)이고 그쪽은 규칙을 우회한다.
그래서 판정은 서버에 있고, 앱과 서버가 **같은 모듈**(`functions/shared/
session-up.mjs`)을 쓴다.

쓸 수 없어서가 아니다 -- 위 식은 회원권 문서 네 숫자뿐이라 규칙도 셀 수 있다.
그 식을 `firestore.foundation.rules` 의 passes update 머리말에 적어 뒀다.
클라이언트가 회차를 쓰는 문이 언젠가 열리면 그때 옮기면 된다. 지금 넣으면
아무 요청도 통과하지 않는 죽은 조건이 된다. **규칙은 주석만 바뀌었다 --
배포가 필요 없다.**

### 남은 일

- 웹: 병합 후 `npm run deploy:web`
- **Functions 배포 필요** — `sessionUpPass` (기간 판정이 여기 있다)
- 앱: 다음 빌드(1.1.43). **버전은 올리지 않았다**


## 2026-10-27 — 담당 변경 시트가 회원 상세 뒤에서 열리던 것

웹에서 회원 상세의 "담당 변경" 을 누르면 시트가 회원 상세 **뒤에서** 열렸다.
누른 사람에게는 아무 일도 일어나지 않은 것으로 보이고, 회원 상세를 X 로
닫아야 그제서야 나타났다 (대표 보고).

### 원인은 z-index 가 같았던 것

탭 위를 통째로 덮는 전면 오버레이 넷 -- 회원 상세 · 이달 예상 급여 · 출석
체크 · 담당 변경 -- 이 App 의 같은 자리에 **형제로** 그려지는데 모두 z-50
이었다. 값이 같으면 순서를 정하는 것은 **App.jsx 에서 누가 먼저 적혀
있느냐**뿐이고, 하필 담당 변경이 먼저 적혀 있었다.

그래서 쌓이는 순서를 JSX 순서에서 떼어 표로 옮겼다
(`src/features/ui/overlay-stack.js`).

| 층 | z | 무엇 |
| --- | --- | --- |
| PAGE | 50 | 이달 예상 급여 · 출석 체크 |
| DETAIL | 56 | 회원 상세 — 출석 체크에서도 열린다 |
| ACTION | 70 | 담당 변경 — 상세가 안에서 연 시트(60)보다도 위 |
| TOAST | 80 | 결과 문구 — 무엇 위에서 눌렀든 보여야 한다 |

넷 다 `AppOverlay` 하나로 그린다. 새 전면 오버레이를 붙일 때는 표에 한 줄을
더하고 **무엇 위에 서야 하는지** 적는다. JSX 순서는 더 이상 답이 아니다.
없는 층 이름을 쓰면 조용히 0 이 되는 대신 그 자리에서 터진다 -- 조용한 0 은
정확히 이 버그로 돌아가는 길이다.

### 같이 고친 것

출석 체크에서 회원 상세를 여는 길(`onOpenClient`)도 같은 모양이었다. 출석
체크가 뒤에 적혀 있어서 **회원 상세가 출석 체크 뒤로** 들어갔다. DETAIL 이
PAGE 위에 서면서 같이 풀렸다.

결과 문구(토스트)는 담당 변경과 같은 z-70 이었다. 지금은 TOAST 80 이다.

### 같은 문제가 아니었던 것

세션업 · 양도 · 잔여 조정 · 만료일 · 연락처 수정 · 되돌리기는 회원 상세
**안에서** `if (sessionUp) return <...>` 로 화면을 통째로 갈아끼운다 -- 겹치지
않으므로 z-index 가 아예 없다. 담당 변경만 밖에 있는 이유는 퇴사 인계와
`HandoverSheet` 를 함께 쓰기 때문이다.

담당 변경 뒤 회원 상세가 새 담당으로 갱신되는 것은 이미 되고 있었다 --
`setHistoryRevision` 이 상세의 이력 조회를 다시 돌린다.

### 테스트

- `tests/ui/overlay-stack.test.js` -- 숫자 자체를 본다. 값 하나가 다시
  같아지면 버그가 그대로 돌아오는데 화면은 멀쩡히 그려져서 렌더 테스트로는
  안 잡힌다
- `tests/ui/screen-render-smoke.test.js` 의 "버튼을 누르면 그 시트가 맨 위에
  보인다" -- 스모크 화면 "전면 오버레이 겹침" 을 **App 과 같은 JSX 순서로**
  늘어놓고, 먼저 적힌 담당 변경이 위에 서는지 본다

### 남은 일

웹은 병합 후 `npm run deploy:web`. 앱은 다음 빌드(1.1.43)에 함께 나간다 --
**버전은 올리지 않았다.**


## 2026-10-27 1.1.42 — 결제수단 정리 · 복합결제 · 부가세 기준 정정

**PR #84 병합 완료 (main `0e9a04c`).** 규칙 · Functions · 웹 모두 배포했다.
Codemagic 은 대표가 `release/1-1-42` 로 직접 시작한다.

### 부가세 기준이 뒤집혔다 — 현금만 바깥이다

2026-10-05 에는 "카드만 뺀다" 였고, 기준을 센터가 떼이는 **결제 수수료**로
잡았다. 대표가 2026-10-27 에 정정했다 -- 수수료와 부가세는 다른 돈이고,
계좌이체도 제로페이도 바우처도 매출로 잡혀 세금계산서가 나간다.

`PAYMENT_INCLUDES_VAT` 는 이제 `cash` 만 `false` 다.

**이미 발급된 회원권은 움직이지 않는다** -- 발급 시점의 공급가액이 문서에
박혀 있고 `netContractPriceOf` 가 그것을 먼저 본다.

읽기 전용 조사 결과 (`tools/payroll/audit-payment-vat.mjs`):

- 회원권 447건 = 카드 242 · 현금 189 · **계좌이체 16**
- 기준이 바뀌는 것은 계좌이체 16건, 전부 이관분(`csv_`)·활성
- **그중 담당이 부원장인 것은 0건** (부원장은 박은경 · 이현지)
- 다시 계산하면 기준금액 합계 44,725,000 → 40,659,089 (−4,065,911)
- **제로페이 · 바우처는 0건** -- 접기는 했지만 옮길 문서가 없다

박힌 값을 바로잡을지는 대표가 정한다. **아직 아무것도 고치지 않았다.**

### 결제수단

고를 수 있는 것: 카드 · 현금 · 계좌이체 · **기타결제** · **복합결제**.
제로페이 · 바우처는 `LEGACY_PAYMENT_METHOD` 로 내려갔다 -- 고를 수는 없고
읽을 수는 있다. 지우면 그 회원권의 양도와 재계산이 막힌다.

복합결제의 공급가액은 **현금분만 그대로** 둔다:

    공급가액 = 현금분 + round((계약금액 - 현금분) x 10/11)

분모가 쪼갠 합이 아니라 계약 금액인 것은 잔금도 받기로 한 돈이기 때문이다.

### 남은 0 이 이관되지 않던 것 — 고쳤다

막은 것은 회원권 문서가 아니라 **원장의 발급 항목**이었다 (`delta != 0`).
이관은 남은 횟수를 그대로 발급으로 적고, 다 쓴 회원권은 그 값이 0 이다.
발급 항목에 한해 `delta >= 0` 을 받는다. **규칙 배포 완료.**

### 남은 일

1. ~~PR #84 병합~~ · ~~`npm run deploy:web`~~ -- 둘 다 끝났다
2. Codemagic 두 워크플로를 **`release/1-1-42`** 로 시작 (대표)
3. 빌드 로그의 `Android 1.1.42 (NN)` 로 `appUpdate.minimumBuild` 확정
4. 계좌이체 16건의 `netContractPrice` 를 새 기준으로 바로잡을지 결정 (대표).
   지금은 담당이 모두 부원장이 아니라 급여가 움직이지 않는다
5. **이번 판에서 건드리지 않은 것**: `deleteMemberAccount` 확인,
   `passes/{id}/ledger` 의 `isCentreStaff` 좁히기

> `payment-vat-2026-10-27.txt` 는 회원 이름이 들어 있어 **커밋하지 않았다.**
> 다시 만들려면 위 도구를 `--out` 과 함께 돌린다.


## 2026-10-26 1.1.39 — 규칙·마이그레이션 끝, 빌드는 대표가 시작

**작업 브랜치가 `release/1-1-39` 로 옮겨졌다.** `release/1-1-38` 은 남아
있지만 더 쓰지 않는다 -- 릴리스 정책은 둘 다 허용한다 (되빌드가 막히지
않도록).

- 버전명 1.1.39. **versionCode 와 iOS 빌드 번호는 CI 가 정한다** --
  저장소의 70 은 바닥값이고 Play 최대보다 큰 값이 자동으로 잡힌다
- 규칙 **배포 완료**: memberships 에 `locationIds` 칸, locations 생성·수정을
  대표·총괄로 좁힘. 빌드 게이트는 계속 `minimumLedgerBuild() = 0` (OFF)
- 마이그레이션 **실행 완료**: FC매니저 4명(안나리·강채련·진현령·황라연)에
  `locationIds` 를 심었다. 옛 `locationId` 는 그대로 둔다

### FC매니저 지점 범위 (2026-10-26 대표 결정)

여럿을 맡는 것은 FC매니저뿐이다. 강사·팀장·점장은 한 지점 그대로, 대표·
총괄은 전 지점이다. 읽을 때는 `scopedLocationIds` 가 새 필드와 옛 필드를
함께 본다 -- 옛 앱이 깔린 폰이 아직 한 칸짜리만 쓴다.

좁히는 화면: 회원 목록·조회·등록, 회원권 발급, 강사 목록, 만료 회원.
**만료 회원만 강사도 좁힌다** (`BRANCH_SCOPED_ROLES`) -- 명부는 대타 차감
때문에 강사를 좁히지 않는다.

좁히지 않은 것: 일정, 급여 집계(대표가 취소), 발급 내역, 회원 앱 연결,
감사 로그, 담당 변경·퇴사 인계, 공지.

### 남은 일

1. Codemagic 두 워크플로를 **`release/1-1-39`** 로 시작 (대표)
2. Play 20% → 100%, App Store Connect 심사 제출 (대표)
3. 웹 배포 -- 아직 하지 않는다
4. 대표가 FC매니저 4명의 지점을 강사 관리 화면에서 확인·수정
5. `appUpdate.minimumBuild` = 빌드 로그에 찍힌 번호
6. **별도 과제**: `passes/{id}/ledger` 의 `isCentreStaff` 를 좁힐 것인가.
   지금은 강사도 남의 원장(unitPrice 포함)을 읽을 수 있다 -- 화면으로는
   닿지 않지만 규칙은 열려 있다. 강사 화면이 원장을 어디서 읽는지 목록과,
   좁혔을 때 막히는 화면을 먼저 뽑는다


## 2026-10-22 1.1.38 / 70 — 배포 준비 끝, 빌드는 대표가 누른다

`release/1-1-38` 에 #76 · #77 이 병합돼 있다. **#75(release → main)는 열려
있다** — main 병합은 대표가 누른다.

- 병합: #76 `5df79b2` · #77 `57461ff`. #77 은 release 기준으로 `src/` 변경이
  0건이라 통째로 받았다 (앱 코드는 이미 #73·#74 로 들어와 있었다)
- 규칙 **배포 완료** (2026-10-22). 빌드 게이트는 `minimumLedgerBuild() = 0`
  으로 **꺼진 채** 나갔다. 켜려면 강사 전원이 70 이상인지 먼저 본다
- Codemagic: `instructor-android-production`(프로덕션 20% 단계적 출시) ·
  `ios-testflight`(TestFlight 업로드까지만). **네 워크플로 전부 트리거 없음**
- versionCode 는 CI 가 Play API 로 정한다 — `max(70, Play최대+1)`. 그래서
  `appUpdate.minimumBuild` 는 **빌드 로그에 찍힌 번호**를 쓴다 (70이 아닐 수 있다)

### 정렬이 Timestamp 를 못 읽던 자리 (고침)

옛 `soonestExpiring` 이 `new Date(String(값))` 으로 읽어 Firestore Timestamp
가 전부 NaN → MAX_SAFE_INTEGER 로 **같은 값**이 됐다. 비교가 통째로 무력해져
정렬이 배열 순서를 돌려줬다 — 2026-10-02~10-08 의 차감은 아무 순서도 아니었다.
`expiryOf` 는 10-22 에 고쳤지만 `issuedAt` 은 남아 있었고, 빌드 70 에 그대로
나갈 뻔했다. 둘 다 고쳤고 테스트로 묶었다.

### 남은 일 (대표 몫)

1. Codemagic 두 워크플로를 `release/1-1-38` 로 시작
2. Play Console 에서 20% → 100%
3. App Store Connect 에서 심사 제출
4. 웹 배포 (`npm run deploy:web`) — 앱이 프로덕션에 올라간 뒤
5. `appUpdate.minimumBuild` = 빌드 로그의 번호
6. 잔여 정정 66장 — `reports/payroll/order-impact-*.txt` 목록대로 콘솔에서

### 읽기 전용 보고서 (기기에만 있다, .gitignore)

`reports/payroll/` — 회원·강사 이름이 그대로라 커밋하지 않는다.
`reprice-2026-10-01.txt` 는 **배포 전 기준**이라 다시 돌리거나 덮어쓰지 않는다.


## 2026-10-16 Android Codemagic 자동 업로드

- 대표 요청: `release/1-1-38` 최신 소스로 프로덕션까지 자동 제출.
- `codex/android-codemagic-production`에서 작업. main 병합은 하지 않는다.
- `instructor-android-production` 워크플로: 등록한 `google_play` 비밀 변수 그룹과
  `pilateacher-upload-v2-ci` 키스토어 사용. Play 최대 번호 조회 후 CI 버전 할당,
  기존 릴리스 가드와 AAB 서명·버전·내장 웹 자산 검증 후 제출한다.
- 첫 클라우드 빌드/업로드 성공 여부는 Codemagic 실행 기록에서 확인해야 한다.
- 실행 방법 및 보호 조건: [android-codemagic.md](android-codemagic.md).

Claude Code · Codex 가 새 세션을 열면 이 파일부터 읽는다. 작업을 끝낼 때마다
맨 위 "최근 변경"을 갱신하고, 끝난 "남은 일"은 지운다.

- 작업 위치: `.codex-worktrees/h5-ios-audio-camera`. **강사 앱 main 은 동결 중이다**
  (`47e4dcc` — Codemagic iOS 빌드가 이 해시를 쓴다). 작업은 브랜치에서 하고
  PR 까지 간다 -- 병합·배포는 대표가 지시한다 (CLAUDE.md).
- 웹: https://pilateacher.web.app — 배포는 `npm run deploy:web` (호스팅만 나간다)
  배포 전에 멈추는 조건이 둘 있다 (`tools/deploy-guard.mjs`): 브랜치가
  `main` · `docs/app-review-account` 가 아니거나, 커밋되지 않은 변경이 있으면
  (package-lock.json 만 예외) 빌드 전에 이유를 적고 멈춘다. 늘리려면 그 파일의
  `DEPLOYABLE_BRANCHES` 하나만 고친다.
- 회원 앱: https://pilateacher-member.web.app — **main 병합 시 자동 배포**
  (`.github/workflows/deploy-member.yml`). 회원 앱이 쓰는 경로가 바뀐 push 에만
  돈다 -- 강사 앱만 바뀌면 돌지 않는다. PR 에는 7일짜리 미리보기 주소가 코멘트로
  달린다. **배포가 됐는지 · 어느 번들이 나갔는지는 이 문서에 적지 않는다.**
  GitHub 의 Actions 실행 내역(Deploy member app)을 본다. 회원 앱이 member/ 밖
  파일을 새로 import 하면 워크플로의 paths 두 곳에 함께 적는다 -- 빠지면
  `tests/member/deploy-paths.test.js` 가 깨진다. 수동 배포(`npm run deploy:member`)는
  비상용으로 남아 있다.
- 규칙 배포는 따로다: `npm run test:rules` 통과 후
  `npx firebase deploy --only firestore:rules --project pilateacher --config firebase.foundation.json`

## 강사 앱 1.1.37 / 69 — main 동결 중 (2026-10-12)

**세션이 끊기면 여기부터 읽는다.** 1.1.33 부터 다섯 번의 릴리스가 여기 들어 있다.

| | |
| --- | --- |
| main | `47e4dcc5` — **동결** (Codemagic iOS 용) |
| 폰 | Android AAB `versionCode 69 / 1.1.37`, 서명 SHA1 `17:07:...:7A:09`, SHA-256 `8D9943D8...09E33E`. **업로드는 대표가 한다** |
| 웹 | 배포됨 (hosting only, 빌드 번호 674) — main 과 같은 해시 |
| 규칙 | main 과 같다 (2026-10-11 배포, 그 뒤로 안 바뀜) |
| iOS | **수동으로 올린다** — `47e4dcc` 를 골라 Start new build (아래 Codemagic 절) |

AAB 는 `release/android-1-1-37` 브랜치(= main 과 같은 커밋)에서
`npm run android:release:build` 로 만들고 `android:release:verify` 로
확인했다. 검증 기록은 `.android-release/android-69-47e4dcc5.json` 에 있다
(기기에만 있다 — `.gitignore` 에 걸려 있다).

### 1.1.36 / 68 은 버린 번호다 — 다시 쓰지 않는다

그 번호로 AAB 를 한 번 만들었지만 **스토어에 올라가지 않았고**, 그 사이에
#66 이 들어왔다. 같은 번호로 다른 내용을 내보내면 "설치된 1.1.36" 이 둘이
되어 어느 쪽인지 가릴 방법이 없다 — Play 도 같은 versionCode 를 거부한다.

**그래서 1.1.36 / 68 AAB 는 쓰지 않는다.** 혹시 그 파일이 어딘가 남아 있어도
올리지 않는다. 1.1.34 / 66 과 1.1.35 / 67 도 스토어에 올라가지 않았다 — 지금
Play 에 있는 것은 여전히 **55 / 1.1.27** 이다.

`release/android-release-policy.json` 의 `lastPublishedVersionCode` 는
그래서 **아직 55 그대로다.** 실제로 Play 에 올라간 뒤에 69 / 1.1.37 로
옮긴다 — 게시 전에 옮기면 그 다음 릴리스가 막힌다.

### 다섯 번의 릴리스에 들어간 것

| 버전 | PR | 무엇 | 스토어 |
| --- | --- | --- | --- |
| 1.1.33 / 65 | #43~#49 | 점장·팀장 이벤트 31,000 · 디오사 · 업데이트 팝업 · 계정 교체 · 2:1 이벤트 · **차수 순 차감** | 안 올라감 |
| 1.1.34 / 66 | #51 #52 | **총괄매니저** · **단독 디오사 수업** | 안 올라감 |
| 1.1.35 / 67 | #55 | **되돌아가던 강사 이름** · 폰 화면 정리 (회원권 줄 · 상품 목록 · 더보기 묶음) | 안 올라감 |
| 1.1.36 / 68 | #62 | **공지사항** · 강사 예상 급여 정렬 · 수업 알림 2주 | **번호 버림** |
| 1.1.37 / 69 | #66 | **강사 화면 네 자리** (아래) | 대기 |

#### 1.1.37 에 들어간 네 가지 (#66)

- **회원 목록의 지점 칩** — 강사에게는 자기 지점뿐이고, 지점이 하나면 칩 줄을
  세우지 않는다. 소속에 지점이 없거나 그 지점이 목록에서 사라졌으면 거르지
  않는다 (`locationsVisibleTo`)
- **급여 시트 머리줄** — 달 이름과 X 가 같은 줄, 금액은 아래 줄. 전면 오버레이
  셋에 상단 safe-area
- **이번 달 내 수업 활동** — 월간 리포트에서 금액을 뺐다 (아래 7번)
- **시작 팝업 순서** — 업데이트가 먼저, 그다음 공지 (아래 8번)

---

### 다음 사람이 모르면 사고가 나는 것들

#### 1. 총괄매니저는 지점 경계가 **없다**

`area_manager` 는 대표와 같은 권한이다. 지점으로 가르는 설계는
[branch-manager-plan.md](branch-manager-plan.md) 에 적어 두고 **보류**했다 --
그 문서는 "왜 그렇게 하지 않았나" 의 기록이다.

대표에게만 남은 것은 **다섯**이고, 공통점 하나로 묶인다: **자기 자리를 자기가
넓히는 길**이거나 되돌릴 수 없다.

1. 총괄매니저 지정·해제
2. 대표 계정 수정 (총괄매니저는 다른 총괄매니저도 못 건드린다)
3. 누구를 대표로 지정
4. 이관 초기화 (`resetMigratedData`)
5. 앱 업데이트 설정 (`updateRuntimeConfig`) — 숫자 하나가 센터 전체의 수업
   확정을 막는다

규칙 쪽은 `ownerLevel()` 과 `mayManageMembership()` 둘이 전부다. 역할을 더할
때는 **`isCentreStaff` 를 먼저 본다** -- 거기 빠뜨리면 로그인은 되는데 회원도
회원권도 한 건도 안 온다.

#### 2. 차감은 **차수 순**이다 (만료일 순이 아니다)

같은 종류 안에서 1차 → 2차 → 3차. 뒤 차수가 먼저 만료되면 그 회차는 손도 못
대 보고 사라지는데, **자동으로 피하지 않는다** -- 순서를 뒤집으면 예측이 깨지고
그것이 차수 순으로 바꾼 이유였다. 화면이 먼저 말한다 (회원권 카드의 노란 줄,
대표 웹의 "만료일 순서 확인").

#### 3. 강사 이름은 **대표가 정한 것이 이긴다**

강사 앱이 열릴 때마다 로그인 계정 이름을 덮어쓰고 있었다 ("e asy"). 고친 뒤로는
`displayNameBy: "owner"` 가 그 문을 닫고, **앱과 규칙 양쪽에서** 막는다 --
업데이트하지 않은 기기가 계속 되돌리기 때문이다.

이미 있던 소속에는 그 표시가 없어서, 한 번에 찍는 통로를 뒀다:
더보기 → 대표 설정 → **강사 이름 확정** (`confirmInstructorNames`, 대표 전용).
**아직 눌렀는지 확인되지 않았다** -- 안 눌렀으면 옛 앱을 쓰는 강사의 이름이
계속 되돌아간다.

#### 4. 규칙의 `payCategories()` 는 **차감을 막는 목록**이다

원장 항목의 category 가 이 목록을 지난다. 여기 없는 카테고리는 상품을 못 만드는
것으로 끝나지 않고 **그 회원권의 모든 차감이 거부된다.** 2026-10-10 에 셋이
빠져 있었고(2:1 이벤트 · 디오사 A · B) 앱은 그 카테고리로 차감을 보내고 있었다.
화면에는 permission-denied 한 줄로만 도착한다.

이제 `tests/rules` 가 그 목록과 `PAY_CATEGORY` 가 같은지 본다. PAY_CATEGORY 를
늘릴 때 규칙을 함께 안 고치면 거기서 깨진다.

#### 5. 공지사항 — 읽음은 **본인만** 적는다

규칙이 대상으로 거르지 않는다. `list` 는 질의가 제약하지 않은 필드를 평가할 수
없어서(이 파일 머리말의 class A/B) 거르려 들면 **질의 전체가 거부되어 공지가
통째로 안 뜬다.** 거르는 것은 화면의 몫(`pendingNotices`)이고 규칙은 "이 센터
사람인가" 까지다.

공지는 **지우지 않는다.** 읽음 기록이 가리킬 글이 사라지면 "읽음 N명" 이 무엇의
N 인지 알 수 없다 -- 끝낼 때는 `status: ended`.

#### 6. 수업 알림은 앱을 열 때만 다시 깔린다

창이 곧 "앱을 안 열어도 알림이 가는 기간" 이다. 7일이었을 때는 휴가를 한 주
다녀오면 그 뒤 수업에 알림이 한 건도 안 갔고, **안 울린 알림은 화면에 아무것도
남기지 않아** 아무도 그 사실을 몰랐다. 지금은 14일 · 50건이다 (iOS 가 앱당 64건
넘으면 나머지를 조용히 버린다).

서버 푸시가 아니다. 폰을 바꾸면 권한부터 다시다.

#### 7. "이번 달 내 수업 활동" 은 **출처가 둘**이다

월간 리포트에서 금액을 뺐다. 같은 금액이 일정 탭 카드 · 급여 시트 · 그 화면
셋에 있었고, 하나가 늦게 갱신되면 강사는 어느 쪽을 믿어야 할지 알 수 없었다.
금액은 급여 시트 하나로 모았고 그 화면에는 링크만 있다.

세는 곳이 둘이고 **섞으면 안 된다** (`features/members/instructor-month.js`):

| 출처 | 무엇 |
| --- | --- |
| 서버 원장 · 회원권 | 수업 수와 증감, 수업한 회원, 새로 맡은 회원, 챙길 회원, 종료시킨 회원권, 재등록 |
| 이 기기 | 출석·노쇼·취소, 수업 기록 작성률, 체형 사진 |

**원장으로는 출석률을 낼 수 없다.** 차감만 남고, 취소한 수업은 회원권을
건드리지 않아 서버에 적힐 것이 아예 없다. 화면이 어느 쪽인지 말하고 있다 --
말없이 섞으면 숫자가 어긋났을 때 어느 쪽을 의심할지 아무도 모른다.

**못 읽은 것을 0 으로 그리지 않는다.** 지난달을 못 읽으면 증감을 내지 않고,
이번 달 원장을 못 읽으면 회원 쪽 세 묶음을 아예 세우지 않는다. 0건은 "이번
달엔 아무 일도 없었다" 로 읽히고, 그러면 그 달 정산에서야 아니었음을 안다.

"21일 넘게 수업 없음" 은 **이번 달 + 지난달** 원장에 기댄다 -- 오늘이 며칠이든
21일을 덮는다. 지난달을 못 읽어 범위가 좁아지면 그 판정을 하지 않는다. 지난달
원장은 **그 화면을 열었을 때만** 읽는다.

#### 8. 앱을 열 때 뜨는 것은 **순서가 정해져 있다**

업데이트 안내가 먼저, 그다음 공지, 그다음 나머지다. 둘이 겹쳐 뜨면 뒤엣것이
앞엣것을 가리고, 가려진 쪽은 안 읽힌 채로 읽음이 된다.

공지의 두 버튼이 **다른 일을 한다**: `[닫기]` 는 이번만 넘기고 다음에 앱을
켜면 다시 서며, `[다시 보지 않기]` 만 읽음으로 서버에 남는다. 닫는 길이
하나뿐이면 "읽음" 이 읽었다는 뜻이 아니라 창을 치웠다는 뜻이 되고, 대표의
"읽음 N명" 이 그만큼 거짓이 된다.

업데이트에는 `[이 버전 다시 보지 않기]` 가 있다. **최소 빌드 아래면
`[업데이트]` 하나뿐이다** -- 그때는 넘길 수 있으면 안 된다.

백그라운드에서 돌아오면 **하루 한 번만** 다시 본다.

#### 9. AAB 검증은 JDK 를 PATH 에서 찾지 않는다

`npm run android:release:verify` 가 이 기기에서 한 번도 통과한 적이 없었다
(2026-10-12 에 고침, #68). `jarsigner` 와 `jar` 를 맨 이름으로 불렀는데 이
기기의 Java 는 PATH 에 없고 Android Studio 안에 있어서, **서명이 잘못된 것이
아니라 도구가 없어서** 막혔다 -- 그런데 화면에는 "서명 검증 실패" 로 보였다.

이제 `tools/java-home.mjs` 를 거친다. 빌드 쪽은 처음부터 그랬고 검증 쪽만
빠져 있었다. **Java 를 부르는 자리를 새로 만들면 그 모듈을 거친다.**

---

### 지금 비워 둔 설정 둘 — 대표가 켠다

둘 다 **빈 값이 곧 "아무것도 하지 않음"** 이다. 더보기 → 대표 설정 → 앱 업데이트
안내 한 화면에서 같이 본다. **대표만 보인다** (총괄매니저도 아니다).

- `runtimeConfig/appUpdate` — 1.1.37 이 **스토어에 올라간 뒤** 켠다
- `runtimeConfig/settlement` 최소 빌드 — 올리면 그보다 낮은 앱은 **수업 확정
  자체가 막힌다**

### 배포한 것 / 안 한 것

- **규칙**: 2026-10-05(#44) · 10-10(#51+#52) · 10-10(#55) · 10-11(#62). main 과 같다 (#66·#67·#68 은 규칙을 건드리지 않았다)
- **웹**: 2026-10-12 에 `47e4dcc` 로 배포 (빌드 번호 674). main 과 같다
- **functions**: 역할이 바뀐 callable 14개(2026-10-10) · `confirmInstructorNames`
  (10-10) · `updateRuntimeConfig`·`resetMigratedData` 는 대표 전용 그대로
- `release/android-release-policy.json` 이 아직 `lastPublishedVersionCode: 55`
  / `1.1.27` 이다. Play 에 올라간 뒤 69 / 1.1.37 로 옮긴다 (대표 지시 후)

### Codemagic — **빌드는 사람이 고른다** (2026-10-12 부터)

**자동 트리거가 없다.** 세 워크플로 모두 수동 실행만 한다 (#70). 올리려면
Codemagic 화면에서 워크플로를 고르고 **Start new build** 에서 브랜치와 커밋을
직접 고른다.

왜 껐나. 무료 플랜은 macOS 를 **한 번에 하나만** 돌리는데 **병합 한 번이 빌드
하나였다.** 2026-10-12 에 네 번 병합했더니 네 개가 줄을 섰고, 올려야 할 것은
마지막 하나뿐인데 앞에 **버린 번호(1.1.36 / 68)로 만든 빌드**가 끼어 있었다 --
그것이 먼저 끝나 올라가면 1.1.36 빌드가 1.1.37 자리에 선다. 화면에는
`queued` 한 줄뿐이라 멈춘 것인지 기다리는 것인지도 알 수 없다.

강사 앱 쪽 changeset 이 `.` 이라 **문서를 한 글자 고쳐도 돌았다.** 회원 앱
쪽은 `package.json` 과 `codemagic.yaml` 이 들어 있어 강사 앱만 건드린
커밋에도 함께 떴다.

그래서 이제 **문서 병합이 빌드를 띄우지 않는다.** main 에 무엇을 넣든 조용하다.

되살릴 모양은 `codemagic.yaml` 두 워크플로의 주석에 그대로 있다. 되살릴 때
지켜야 할 것 둘:

- `cancel_previous_builds` 는 **반드시 `true`** -- `false` 로 되돌리면 위의
  줄서기가 그대로 돌아온다
- `triggering` 만 되살리고 `when` 을 잊으면 **회원 앱 커밋이 강사 앱 빌드를
  돌린다.** 그것은 업로드 단계에서 90062 로만 보인다.
  `tests/member/member-app-shell.test.js` 가 그 조합을 막는다 (트리거가
  있으면 가르는 조건도 있어야 한다)

지금 올려야 할 커밋은 **`47e4dcc`** (1.1.37 / 69) 다.

### CI 가 죽는 모양 하나 — 다시 만들지 말 것

`functions/` 는 CommonJS 이고 `functions/shared/` 는 ESM 이다. functions 파일이
`require("firebase-admin/...")` 를 **모듈 최상위에서** 부르면 루트 테스트가 적재
단계에서 죽는다 -- CI 는 루트에서만 `npm install` 한다. 죽은 모듈은 TAP 줄조차
못 내서 `not ok` 로 검색해도 0건이 나온다.

쓰는 순간에 `await import()` 하고, 센티넬은 주입 가능하게 둔다.
`tests/meta/root-test-dependencies.test.js` 가 이것을 지킨다.

### 대표가 확인해야 끝나는 것

- **Codemagic 에서 `47e4dcc` 로 iOS 빌드를 직접 시작한다.** 줄에 남아 있는
  옛 빌드가 있으면 취소한다 -- 그중 하나가 올라가면 1.1.36 빌드가 1.1.37
  자리에 선다 (위 Codemagic 절)
- **강사 이름 확정**을 눌렀는가 (위 3번)
- **강사 계정 교체 미리보기 숫자** — 프로덕션을 읽을 수 없어 내가 채울 수 없다.
  더보기 → 강사 관리 → 해당 강사 → [계정 교체] → [무엇이 옮겨지는지 보기].
  **이름은 찍지 않는다**

---

## 회원 앱 Android 출시 준비 (2026-10-10) · PR #21 병합 → `feat/member-android-signing`

PR #21(`9891991`) 병합 · 라이브 배포 · `/delete-account` 확인. 앱 이름
"보니따필라테스", 앱 ID `com.bonitapilates.member` (iOS · Android 같게).

| 단계 | 상태 |
| --- | --- |
| 1. Capacitor 래핑 | 끝 — `member-app/`, 임시 아이콘(`member-app/resources/` → `npm run member:assets`) |
| 2. 네이티브 문자 인증 | 끝 — `google-services.json` 은 레포 밖 (`tools/member/google-services.mjs` 가 검사). 디버그 지문 · Play Integrity API 는 대표가 등록함 |
| 3. 서명 키 | 끝 — 회원 앱 **전용** 업로드 키 `~/bonita-member-key/` (SHA-1 `4B:70:…:88:CA`). 지문은 `tools/member/upload-key.mjs` |
| 4. Codemagic | 끝 — 워크플로 `member-android`, 그룹 `bonita_member_signing` (sign**ing**), 수동 실행만, AAB + APK, versionCode = 빌드 번호. 변수 다섯 개는 `member-app/README.md` |
| 5. 디버그 APK 확인 | 끝 — 로컬 디버그 APK · 서명된 AAB(versionCode 1) 확인. PR #60 (`[skip ci]` 병합) |
| 6. Play 비공개 테스트 | **대기 — 업로드 키 재설정 승인** (아래) |

**Play 업로드 키 재설정 요청함 (2026-10-10).** 첫 AAB 업로드가 "잘못된 키로
서명됨" 으로 거절됐다. Play Console 의 보니따필라테스 앱이 **2026-09-28 에 강사
앱 업로드 키(SHA-1 `17:07:22:…:7A:09`)로 이미 등록돼 있었다** -- PR #21 이
"강사 앱과 같은 업로드 키" 였던 때 한 번 올라간 것이다. 설치자 0명이라 전용
키로 바꾸기로 했다 (대표 결정). 앱 무결성 → 앱 서명 → 업로드 키 재설정 요청에
`~/bonita-member-key/upload_certificate.pem` (SHA-1 `4B:70:…:88:CA`) 을 올렸다.

- 승인(보통 1~2일) 메일에 적힌 시점 뒤에 로컬 AAB(versionCode 1)를 비공개
  테스트에 올린다. 다시 빌드할 필요 없다
- 승인되면 앱 서명 화면의 업로드 키 SHA-1 이 `4B:70:…` 로 바뀌었는지 본다
- **승인 전에는 이 앱에 아무것도 올라가지 않는다.** Codemagic `member-android`
  결과물도 같은 키라 마찬가지다
- 로컬 AAB 를 먼저 올리면 Codemagic 빌드 번호가 1 보다 커야 Play 가 받는다
- Play 앱 서명 키 SHA-1 · SHA-256 (앱 서명 화면 오른쪽 위) 을 Firebase
  `com.bonitapilates.member` 에 등록할 것 -- 업로드 키 재설정과 무관하게 그대로다

- 계정 삭제 요청 URL (Play Console 에 적는 것): https://pilateacher-member.web.app/delete-account
- **보류 — Android API 키 제한. 강사 앱 Play 서명 SHA-1 포함 필수.**
  `Android key (auto created by Firebase)` 는 **강사 앱과 회원 앱이 같이 쓰는
  키**다. 회원 앱 출시 후에 제한한다. 제한할 때 Android 앱 목록에
  `com.pilateacher.app` (업로드 SHA-1 `17:07:22:…:7a:09` + **Play 앱 서명
  SHA-1**) 과 `com.bonitapilates.member` (디버그 · 업로드 · Play 앱 서명 SHA-1)
  를 **모두** 넣는다. 강사 앱 Play 서명 SHA-1 이 빠지면 스토어로 받은 강사 앱
  로그인이 바로 막힌다. 웹 키(`AIzaSyABFq…`)는 다른 키라 상관없다.
- 회원 앱 Firebase 지문: 업로드 키 SHA-1 · SHA-256 을 대표가 등록해야 한다
  (3단계 보고). Play 앱 서명 키 지문은 첫 AAB 업로드 뒤.
- PR #21 의 옛 결정 두 개를 뒤집었다: "강사 앱과 같은 업로드 키" → 전용 키,
  "google-services.json 을 레포에" → 레포 밖. 이력은 정리하지 않는다 (대표 결정).

## 회원 앱 — 번호 인증 오류 · 안전 영역 · 로그아웃 (2026-10-10) · PR #57

회원 앱(`member/`)만 고쳤다. 강사 앱 번들은 그대로다.

- 인증 실패를 종류별로 가른다 — `member/src/auth-errors.js` (단위 테스트로 고정).
  `console.error("[member/phone_auth]", {feature, stage, errorCode …})` 로 원본 코드를
  남긴다. 번호는 남기지 않는다. unknown 은 운영에서도 코드를 보이고, 알려진 실패는
  개발 모드에서만 코드를 덧붙인다
- reCAPTCHA 는 하나만 만든다. 보안 확인 · 횟수 초과 · 네트워크 · 모르는 실패면
  `resetRecaptcha()` 로 clear 하고 다음에 새 자식 요소에 다시 만든다
- `toE164` 를 `member/src/phone.js` 로 뺐다. `+82 010-…` 이 `+82010…` 이 되던 것을 고쳤다
- `.shell` 에 safe-area 네 방향 padding, `100vh` → `100dvh` 대비 한 줄
- 머리줄 오른쪽 "로그아웃" — 확인창 → `signOut` → `pilateacher.member.*` 칸을 걷는다.
  화면 이동은 `onAuthStateChanged` 하나가 한다
- 실제 문자 수신 → confirm 은 아직 기기에서 확인하지 않았다 (테스트 번호로 볼 것)

## 회원 앱 1단계 (2026-09-27) · 브랜치 `feat/member-app-shell` · PR #21

**회원용 스토어 앱** `com.bonitapilates.member`. 강사 앱과 같은 저장소, 같은
Firebase 프로젝트, 다른 번들이다. 경계와 빌드 명령은
[member-app/README.md](../member-app/README.md) 에 있다.

### 끝난 커밋

| 커밋 | 무엇 |
| --- | --- |
| `22c00b0` | 껍데기 — 설정 · 빌드 스크립트 · 경계 테스트 |
| `95e8239` | **네이티브 폴더** — `cap add` · Firebase 설정 파일 |
| `7fce905` | **네이티브 문자 인증** — 즉시 인증 갈래를 막는다 |
| `d3f0c29` | **계정 삭제** — Firestore 먼저, Auth 나중 |
| `f6ff19d` | **오프라인 표시** — 14일까지, 나이를 함께 |
| `467340a` | 서명 · 1단계 정리 (이 표를 담은 커밋) |

### 알아 둘 것 셋

**`member-app/package.json` 은 플러그인 경계다.** Capacitor CLI 는 실행한
폴더에 package.json 이 없으면 시작하지 않는데, 그 파일은 자리 채우기가 아니다
-- CLI 가 **그 파일의 의존성만 읽어** 네이티브에 넣을 플러그인을 고른다
(`@capacitor/cli` 의 `plugin.js`). 루트의 카메라·녹음기·음성인식은 여기 적지
않았으므로 안 들어간다. `cap add` 가 찾은 플러그인은 하나였다.

**`member-app` 안에서 `npm install` 하지 않는다.** node_modules 가 생기면 같은
플러그인이 두 벌이 되고 루트의 postinstall 패치가 한쪽에만 걸린다. Node 해석이
루트로 올라가게 두고, 버전 범위가 갈라지지 않는지는 테스트가 지킨다.

**Android 즉시 인증에는 이어받을 자격이 없다.** 문자 없이 인증이 끝나면
(`smsCode == null`) 플러그인이 JS 로 넘기는 자격에는 `providerId` 만 남는다 --
`FirebaseAuthenticationHelper.createCredentialResult` 가 OAuthCredential 만
풀어 쓰기 때문이다. 그 갈래에서만 웹 reCAPTCHA 길로 되돌아간다
(`member/src/phone-auth.js`).

### 대표가 콘솔에서 할 일 — 이것 없이는 문자 인증이 reCAPTCHA 로 되돌아간다

1. ~~강사 앱과 같은 업로드 키~~ — **2026-10-10 에 전용 키로 바뀌었다** (위
   "회원 앱 Android 출시 준비" 절). 지문은 `tools/member/upload-key.mjs`
2. **APNs 인증 키 등록** (iOS). Firebase 콘솔 → 클라우드 메시징 → Apple 앱 구성
3. ~~`member-app/android/keystore.properties` 를 만든다~~ — 만들었다
   (`~/bonita-member-key/keystore.properties` 의 사본)
4. 심사용 테스트 번호는 **Firebase 콘솔에서만** 등록한다 — 코드·문서에 적지
   않는다

### 1단계에 없는 것

앱 아이콘 · 스플래시 · 푸시 알림(2단계) · 스토어 등록 정보.

---

## 빌드 62 — 2단계 완료 (2026-09-27) · 브랜치 `feat/app-version-report`

**세션이 끊기면 여기부터 읽는다.** 설계는
[instructor-scope-plan.md](instructor-scope-plan.md).

### 끝난 커밋

| 커밋 | 무엇 |
| --- | --- |
| `3de27fb` | **앱 버전 기록** — 소속 문서에 appVersion·appBuild·lastSeenAt |
| `679b962` | **센터 정보 대표 전용** — 강사에게는 바꿔도 안 바뀌는 칸이었다 |
| `ff86b0c` | **만료 칩** — 회원 탭 운영중 / 만료, 사유(소진 · 기간 만료) |
| `79fa3f3` | **내 만료 회원 현황** — 이번 달 / 지난달 / 전체, 재등록률 |
| `b7070a0` | **월간 리포트 통일** — 일정 탭이 읽은 원장 객체를 그대로 받는다 |
| `ed6396d` | **기기 청소 (A)** — 사본 먼저, 사진 안전할 때만 삭제, 나머지는 숨김 |
| (릴리스) | **빌드 62** — RULES_MINIMUM_BUILD 와 같은 번호 |

빌드 61(main `527fc0c`)에 이미 들어간 것: 쿼리 전환(`211faa9`) · 담당 없는
회원 목록(`05d91be`) · 사진 크기(`7d5c843`) · 문구(`f42d83c`).

### 남은 것 — 이 순서대로

1. **내 만료 회원 현황** — 이번 달 / 지난달 / 전체, 재등록률. 대표는 강사별 같은 표
3. **월간 리포트 통일** — 기기 일정×단가 계산을 걷어내고 원장 기준으로
4. **기기 청소 (A)** — 아래 설계대로

판정 함수는 **이미 있다**: `functions/shared/instructor-scope.mjs`
(만료 · 재등록 · 집계), `src/features/members/instructor-scope-admin.js`.
1~2 는 화면만 붙이면 된다.

### RULES_MINIMUM_BUILD = 62 인 이유

`src/App.jsx` 의 상수. **회원 범위 잠금(3단계 규칙)을 켜려면 강사 전원이 이
번호 이상이어야 한다.** 그보다 낮은 앱은 조건 없는 목록 읽기를 보내고, 규칙이
그것을 거부하면 **회원 목록이 통째로 안 온다.**

61 도 좁혀진 질의를 보내므로 기술적으로는 61 이면 충분하다. 62 로 잡은 것은
**앱 버전 기록이 61 에 없기 때문이다** -- 61 만 깔린 강사는 화면에 "확인 안 됨"
으로 남고, 그 상태로는 대표가 켜도 되는지 판단할 수 없다.

**고정됐다.** 이 빌드가 62 이고 상수도 62 다. 대표 화면이 "강사 N명 모두 62
이상입니다" 라고 말할 때만 ③ 을 누른다.

### 보류 중 — 대표 확인 대기

**담당 없는 운영중 회원 34명.** 첫 채우기에서 106명 중 34명이 회원권이 한 번도
나간 적 없어 담당이 비었다. **3단계 이후 이 34명은 강사에게 보이지 않는다.**
명단은 웹의 대표 화면(더보기 → 센터 운영 → 담당 강사)에 이미 뜬다 -- 대표가
보고 "지금 수업 중인 사람이 섞여 있는지" 를 확인해야 규칙을 켤 수 있다.

### 기기 청소 설계는 어디에

[instructor-scope-plan.md](instructor-scope-plan.md) 의 **"A. 기기 명부 청소와
백업"** 절. 요지 넷:

- 지우는 것은 **센터 clientId 와 연결됐고 내 instructorIds 밖인 회원**만.
  미연결 로컬 회원(`LOCAL_ONLY`)은 **보존**하고 대표 화면에 수를 표시
- 지우기 전에 **기록이 센터에 다 있는지 검사** -- 특히 **사진**. photos[id] 는
  기기에만 있고 클라우드 사진 백업은 선택이다. 하나라도 없으면 그 회원은
  남기고 `hiddenClientIds` 로 숨긴다 (되돌릴 수 있는 비파괴 수단)
- `allowDestructiveOverwrite` 를 쓰기 전에
  `organizations/{org}/scopeSnapshots/{uid}_{날짜}` 에 **사본을 먼저 남긴다**.
  대표만 읽고 90일 뒤 삭제. 사본이 실패하면 청소하지 않는다
- 청소 후 **그 한 번만** 백업 보호를 연다 -- 회원이 절반 미만으로 줄면
  `members_mass_decrease` 가 덮어쓰기를 막는다 (cloud-backup.js:59)

### 끝나면

RULES_MINIMUM_BUILD 고정 → PR 생성 → **대표에게 보고하고 멈춘다.**
main 병합 · 빌드 · 배포는 대표가 지시한다 (CLAUDE.md).

---

## 최근 변경 (2026-09-23, Cowork 세션)

### 0-20. 빌드 61 — 강사는 담당 회원만 본다 (2026-09-26)

main `527fc0c`. 웹 배포됨. **규칙 배포는 아직 안 했다.**

강사 조회가 `where("instructorIds", "array-contains", uid)` 로 바뀌었다.
기기에서 거르는 것이 아니라 애초에 안 내려온다. 붙인 곳은 강사가 닿는 세
곳이다 -- 로스터(회원 탭·일정·검색의 원천), 출석 체크, 급여 상세.

**그 과정에서 거짓말을 하나 찾아 고쳤다.** 기기 명부에 남아 있던 다른 강사의
회원이 `local_only` 로 떨어지면서 화면이 "센터에 등록되지 않은 회원 N명"
이라고 말하게 됐다 -- 전환 전에는 참이었고 전환 뒤에는 거짓이다. 강사에게는
"내 담당 명부에 없는 회원" 이라고 말한다.

**③ 규칙 배포의 기준은 61 이 아니다.** 앱 버전 기록이 없어서 강사 전원이
업데이트했는지 볼 방법이 없다. 62 이상이 기준이다 --
[instructor-scope-plan.md](instructor-scope-plan.md) 의 표 참고.

**main 병합은 대표가 이 턴에 지시했다.** 규칙은 CLAUDE.md 에 적혀 있다.


### 0-19. 강사가 보는 회원의 범위 — 0단계 (2026-09-26) · **미배포**

**계획은 [docs/instructor-scope-plan.md](instructor-scope-plan.md) 에 있다.**
구현 순서 · 지금 열려 있는 곳 전수 · 배포 순서 · 확인한 사실이 거기 있다.
이어서 작업하는 사람은 그 문서부터 읽는다.

0-10 이 화면에서만 좁혔던 것을 **데이터와 규칙 단계로** 옮긴다. 0단계는 기준
함수 하나뿐이고 아무것도 바꾸지 않는다 — `functions/shared/instructor-scope.mjs`
(원본) + `src/data/schema/instructor-scope.js` (재수출).

구현하면서 확인한 것 넷. 전부 계획 문서에 적혀 있다.

- **Firestore 오프라인 캐시는 없다.** `getFirestore(app)` 만 부르고
  `persistentLocalCache` 가 저장소 어디에도 없다 → 비울 것이 없다
- **클라우드 백업에 함정이 있다.** 회원이 절반 미만으로 줄면
  `members_mass_decrease` 가 덮어쓰기를 막는다. 기기 명부 청소가 백업을 조용히
  고장 낸다
- **db.members 는 센터 회원 전체 사본이 아니다.** 강사가 만진 조직 회원만 행이
  생긴다. 회원 탭의 "전체 106명" 은 mergeRoster 가 화면에서 계산한 값이고
  React state 에만 있다 -- 2단계에서 쿼리를 좁히면 저절로 사라진다
- **사진은 기기에만 있다.** photos[id] 는 별도 저장소이고 클라우드 사진 백업은
  선택이다. 청소가 지우면 어디에도 남지 않는다
- **원장에 회원 이름이 없다.** 규칙의 `hasOnly` 가 막는다 → 인수인계 뒤 이전
  강사의 급여 상세는 이름이 빈다
- **체험은 0원 "기타" 1회 발급으로 된다.** 단 "체험 1회 · 0원 · 기타" 상품을
  한 번 만들어 두어야 한다

**① 배포 완료 (2026-09-26)** — 규칙 · 트리거 · callable 2개 · 야간 스케줄
(04:00 KST) · 웹(`46b40c3`). 채우기를 대표가 웹에서 실행했다.

| | |
| --- | --- |
| 전체 회원 | 106 |
| 담당 있음 | 72 |
| 운영중 · 담당 없음 | **34** |

**34 는 회원권이 한 번도 나간 적 없는 회원이다.** 담당을 정할 근거가 없으므로
재계산해도 그대로다. 3단계 이후 이 34명은 **강사에게 보이지 않는다** -- 대표와
FC매니저만 본다. 2단계에서 이 회원들의 목록을 화면에 붙여 누구인지 볼 수 있게
한다.

강사별: 박은경 23 · 이지원 18 · 김주화 13 · 맹유빈 9 · 변서현 8 · 김강사 1
(합계 72). 듀엣 중복 없음 -- 72명 전원이 담당 한 명씩이다. 김강사 1명은 심사용
회원으로 확인됐다 (0원 기타 1회 회원권).

**규칙(3단계) 배포는 강사 전원이 2단계가 담긴 빌드 이상인 것을 확인한 뒤, 대표
지시가 있을 때만.** 그 번호는 **61 이상**이 된다 -- 60(`5be765b`)은 이미 Play
내부 테스트에 올라가 있지만 담긴 것은 시계 고침뿐이고, 담당 강사 관련은 한 줄도
없다.

57 · 59 · 60 은 규칙 배포 즉시 **강사 앱 전체가 멈춘다** (조건 없는 `getDocs` 라
쿼리 자체가 거부된다).

빌드에 커밋을 심게 했다 -- `tools/android/build-aab.mjs` 가 `VITE_BUILD_COMMIT`
을 채우므로 다음 AAB 부터 더보기의 버전 줄에 `1.1.30 (61) · a1b2c3d` 로 보인다.
iOS 는 원래 채우고 있었다.

### 0-18. 센터에 못 간 쓰기를 말하게 한다 (2026-09-25)

**규칙은 숫자로 잠갔고 배포됐다** (`b1b951f`). 값 비교(immutable)로 막으면
옛 철자를 든 기기가 회원 메모를 고칠 때 그 수정이 통째로 거부된다 -- 스토어에
나가 있는 AAB 57 이 바로 그 상태다. 숫자로 막으면 진짜 변경만 걸린다.
`String.replace` 가 RE2 를 받는다는 것을 에뮬레이터로 확인했다.

**그 과정에서 드러난 것: 재시도 큐는 재시도하지 않는다.**

`RetryMetadataStore` 는 페이로드를 담지 않고, 그 목록을 읽는 곳은 계정 삭제
정리 하나뿐이다. 다시 보내는 루프가 없다. 그러면서 코디네이터는 실패를 잡아
`secondary: "queued"` 로 **성공처럼** 돌려주었고, 화면은 "저장했습니다" 라고
말했다 -- 강사는 저장된 것으로 알았고 센터에는 안 갔다.

이름을 `PendingWriteLog` 로 바꿨다. 옛 이름은 별칭으로 남겨 두었다.

| 실패 종류 | 이제 하는 일 |
| --- | --- |
| 영구 (`permission-denied` · `invalid-argument` · `failed-precondition` · `not-found` · `unauthenticated`) | 기록에 쌓지 않고 **그 자리에서** "○○ 회원의 회원 정보가 센터에 저장되지 않았어요 — 대표님께 알려주세요 (코드 …)" |
| 일시 (나머지) | 기록에 남기고 화면 위에 **"센터에 아직 안 간 변경 N건"**. 누르면 회원·항목·코드 |

다시 보내는 코드는 여전히 없다. **사람이 그 회원을 다시 저장하는 것이 유일한
복구 수단**이고, 그때 같은 열쇠가 지워져 숫자가 준다. 그 사실을 화면이 적는다:
"그 회원을 다시 저장하면 올라갑니다."

---

## 남은 일 — 진짜 재시도 (B)

**이번에 만들지 않았다.** 지금은 실패를 **말하기만** 한다.

만들려면 **페이로드를 저장**해야 하고, 그 순간 새 위험이 생긴다: 다른 기기가
그 사이에 더 새로운 값을 썼으면 **옛 값으로 덮어쓴다.** 기기마다 명부가 따로인
이 앱에서 그것은 가정이 아니라 일어날 일이다.

만든다면 함께 있어야 하는 것:

- 저장할 페이로드와, 그것이 만들어진 시각
- 보내기 직전에 서버의 `updatedAt` 을 읽어 **더 새로우면 버린다**
- 버린 것을 조용히 두지 않는다 -- 그것도 사람에게 알려야 하는 사실이다
- 몇 번 만에 포기할 것인지. 영원히 도는 큐는 비용만 쌓인다

지금 구조(실패 기록 + 사람이 다시 누름)로도 복구는 된다. 자동화는 위 넷을
정한 뒤에 한다.

### 0-17. 연락처 수정 · 회원권 양도 — 배포됨 (2026-09-25)

한 번에 셋이 나갔다. **규칙 → Functions → 웹** 순서가 중요했다: 규칙이 먼저
나가야 앱이 `clients.phone` 을 쓰지 못하고, 앱이 먼저 나가면 [양도]·[연락처
수정] 이 보이는데 눌러도 거부된다.

| 나간 것 | 무엇 |
| --- | --- |
| 규칙 | `handover` 원장 종류 · `clients.phone`·`previousPhones` 잠금 |
| Functions | `updateClientPhone` · `listMalformedClientPhones` (둘 다 새로 생성) |
| 웹 | `index-D2kC6zKW.js` — 양도 화면 · 연락처 수정 · 감사의 연락처 변경 목록 |

**회원권 양도** (`0650486` · `18481b1`): 대표만. 부원장 회당 단가가 원본과
정확히 같아지도록 계약 금액을 2원 안에서 보정한다 -- 비례식만 쓰면 98.66% 만
맞고 나머지가 1원 어긋나는데, 회차마다 1원이고 원장은 고칠 수 없다.

**연락처 수정** (`32c4618` · `e86ea98` · `9b0d5b2` · `b491795` · `7d075c1`):
대표·FC매니저는 모든 회원, 강사는 자기 회원만 하루 10건(KST 자정 기준).
`clientId` 는 바뀌지 않는다 -- id 와 번호가 달라도 정상이다.

**기기 명부와의 충돌을 먼저 막았다** (`32c4618`): 어댑터가 수정에서 `phone` 을
아예 보내지 않는다. 안 그러면 옛 번호를 든 강사 폰이 회원 메모를 고칠 때 그
수정이 통째로 거부된다.

**남은 일 — 대표가 할 것**

1. `더보기 → 감사 로그` 에서 **연락처 변경** 목록이 보이는지 확인
2. **깨진 번호 정리**: `listMalformedClientPhones` 를 부를 화면은 아직 없다.
   지금은 Functions 콘솔이나 앱 콘솔에서 직접 부른다 -- 목록을 받아 연락처
   수정으로 하나씩 고친다
3. 그 정리가 끝나야 "같은 사람이 회원 둘" 이 몇 건인지 드러난다.
   **회원 합치기**는 설계만 있다 ([member-merge-design.md](member-merge-design.md))

**폰 앱은 새 빌드가 필요하다.** 지금 AAB(57)에는 이 둘이 없다.

### 0-16. 회원권 양도 (2026-09-25) — 배포됨 (0-17)

남은 회차 일부를 다른 회원에게 넘긴다. 대표 전용이고, 회원 상세의 회원권 줄에
**[양도]** 버튼이 생겼다.

| | |
| --- | --- |
| 판정·금액 | `src/data/schema/pass-transfer.js` (순수 함수) |
| 쓰기 | `pass-repository.js` 의 `transferPass` — 한 배치 네 문서 |
| 화면 | `App.jsx` 의 `PassTransferSheet` (대표만) |
| 규칙 | `handover` 원장 종류 추가 — **배포 필요** |
| 커밋 | `0650486` (데이터) · 화면은 그 다음 커밋 |

**0번 — 부원장 단가를 어떻게 맞추나 (대표 확정: (다))**

부원장 급여는 `round(공급가액 / 총회차 / 2)` 다. 회차를 쪼개면 분자와 분모가
각각 반올림되면서 이 값이 1원씩 어긋난다. 회차마다 1원이고 원장은 append-only
라 고칠 수 없다.

그래서 비례식으로 나눈 뒤 **부원장 단가가 원본과 정확히 같아질 때까지** 금액을
1원씩 움직인다. 폭은 2원까지(`MAX_TRANSFER_NUDGE`).

> 130만 카드 20회에서 5회 → 비례식 325,000원은 단가가 29,546원이 되어 원본의
> 29,545원과 어긋난다. **324,999원**이면 정확히 같아진다.

맞추지 못하면 **쓰지 않는다.** 비슷한 값으로 넘기면 그 차이가 원장에 박힌다.
카드·현금 × 1~40회 × 가격 구간 약 1,600조합을 훑어 2원 안에서 언제나 맞는다는
것을 테스트가 고정한다.

**`handover` 는 새 원장 종류다**

`deduct` 가 아니다 — 수업이 일어나지 않았으므로 급여가 나가지 않고, 그래서
`category` 와 `unitPrice` 에 넣을 참값이 없다. `cancel` 도 아니다 — 일부만
나가고, 돈이 사라지는 것이 아니라 옮겨 간다.

`toPassId` · `toClientId` 를 반드시 남긴다. 없으면 회차가 줄어든 사실만 남고
회원이 물을 때 답할 것이 없다. 이 두 칸은 양도에만 쓸 수 있게 따로 막았다 —
`hasOnly` 는 "있어도 된다" 만 말한다.

**대표만 한다.** 회원 사이에 돈이 오가는 일이라 차감 보정·취소와 같은 선이다.

**확정 사항 그대로**: 수수료 없음 · 서비스 회차 제외 · 듀엣 금지 · 분류 언제나
`pt_1_1_new` · `handedOver` false · 만료일 원본 그대로 · 받는 회원은 이름을
전부 입력해야 찾힌다(명부를 훑게 두지 않는다).

**배포 순서 — 규칙이 먼저다**

```
npm run test:rules
npx firebase deploy --only firestore:rules --project pilateacher --config firebase.foundation.json
npm run deploy:web
```

규칙보다 앱이 먼저 나가면 [양도]가 보이는데 누르면 거부된다. 규칙만 먼저
나가는 것은 안전하다 — 새로 여는 문이고 기존 문은 한 줄도 건드리지 않았다.

**폰 앱은 새 빌드가 필요하다.**

### 0-15. 릴리스 1.1.28 (57) — AAB 나옴 · main 병합 · 회원 앱 배포 (2026-09-24)

| 항목 | 값 |
| --- | --- |
| Android | `versionCode 57` · `versionName 1.1.28` |
| iOS | `MARKETING_VERSION 1.1.28` · `CURRENT_PROJECT_VERSION` **건드리지 않음** |
| APP_VER | `1.1.28 (57) · 2026-09-24` |
| 커밋 | `9d6ba6a` · main 병합 `59b81a6` (PR #12) |

**왜 56 이 아니라 57 인가**: 56 AAB 는 만들어 두고 Play 에 올리지 않았지만 그
뒤로 강사 앱이 바뀌었다 — 회원에게 보낼 말 칸, 확정 카드 복구. 같은
versionCode 로 내용이 다른 AAB 가 둘이 되면 어느 쪽이 올라갔는지 나중에 확인할
방법이 없다. **56 AAB 는 버린다.**

- **AAB**: `android/app/build/outputs/bundle/release/app-release.aab`
  11,784,061 bytes · `versionCode="57" versionName="1.1.28"` ·
  서명 SHA-1 `17:07:22:E5:F1:FD:F0:87:CB:D9:33:26:8B:6D:FF:4B:79:81:7A:09`
  (정책의 `requiredAndroidOAuthSha1` 에 있는 업로드 키와 같다) ·
  `android:debuggable` **없음**.
- `npm run android:aab` 로 만들었다. 정책을 보는 경로(`android:release:build`)는
  이 브랜치를 거부한다 — `allowedBranchPatterns` 가 `^codex/android-` ·
  `^release/android-` 뿐이다. 올릴 AAB 자체는 같은 Gradle 태스크의 산출물이고
  서명·버전·debuggable 을 위에서 확인했다. prebuild 가 typecheck · lint ·
  `test:node` 를 먼저 돌리므로 "옛 화면이 담긴 최신 버전 코드" 는 나올 수 없다.
- **iOS**: PR #12 를 main 에 병합했다(대표 확인 후). `codemagic.yaml` 의 트리거가
  `branch_patterns: main` 하나뿐이라, 이 병합이 곧 TestFlight 빌드의 시작이다.
  빌드 번호는 Codemagic 의 `$BUILD_NUMBER` 가 정한다 — 저장소의
  `CURRENT_PROJECT_VERSION` 은 자리표시자다.
- **회원 앱 배포됨**: `index-BlsgDgwL.js` · `index-fQ4-bEpx.css`
  (`522f163` 이름·의견 보내기 → `eac8e50` 달력·더보기·머리말).

**이 빌드에 새로 들어가는 것** (56 이후):

| 커밋 | 강사에게 보이는 변화 |
| --- | --- |
| `922e6a9` | 시작 전 수업도 **확정 카드가 선다** — 버튼만 잠긴다 |
| `40fd08b` | 일정 시트에 **"회원에게 보낼 말"** 칸 |
| `9d6ba6a` | 진단 화면의 버전이 1.1.28 (57) |

회원 앱 쪽 변화(달력·더보기)는 폰 앱과 무관하다 — 별도 호스팅이다.

### 0-13. 강사가 회원에게 보낼 말 (2026-09-24) — 배포됨 `40fd08b`

**왜 생겼나**: 대표가 수업기록을 쓰고 회원 앱을 열었는데 "첫 수업을 기다리고
있어요" 였다. 화면은 맞았다 — 회원 앱의 수업 탭은 **원장의 차감**으로
만들어지고, 그 수업은 아직 확정되지 않아 회원의 이력에 없었다. 그리고 수업기록
원문은 설계상 회원에게 가지 않는다.

**고른 길 (대표 확정)**: 원문을 내보내지 않는다. 강사가 **회원에게 보낼 말**을
따로 적고 그것만 회원 앱에 간다. 수업기록은 지금 그대로 강사의 것이다.

| | |
| --- | --- |
| 강사가 쓰는 곳 | 일정 시트 · 출석 처리 아래 "회원에게 보낼 말 (선택)" · 200자 |
| 저장되는 곳 | `organizations/{org}/lessonNotes/{lessonId}_{clientId}` 의 `memberNote` |
| 회원이 보는 곳 | 보니따 멤버십 앱 · 수업 탭의 그 수업 줄 아래 |
| 언제 보이나 | **그 수업을 확정해 차감된 뒤.** 화면이 강사에게 먼저 말한다 |

**규칙은 한 줄도 고치지 않았다.** `lessonNotes` 는 이미 규칙에 있었고 쓰는
코드만 없던 컬렉션이다 — 만들기는 센터 사람만, 고치기는 처음 쓴 사람만, 삭제는
아무도 못 한다. 쓰기 경로를 규칙 테스트 여섯 줄로 고정했다 (227개 통과).

**빠지기 쉬운 자리 하나**: 규칙의 `immutable` 은 값이 아니라 **건드린 필드**를
본다(`affectedKeys`). 두 번째 저장에 `createdAt` 을 `serverTimestamp()` 로 다시
실으면 고치기가 통째로 거부되고 강사에게는 "권한이 없습니다" 로만 보인다.
`saveMemberNote` 가 문서를 먼저 읽어 처음인지 고치는지를 가르는 이유다.

자세한 설계는 [member-app-design.md](member-app-design.md) 12장.

**배포 셋 다 나갔다 (2026-09-24). 하나라도 빠지면 조용히 안 되는 자리라 적어 둔다:**

1. Functions — `rebuildMemberViewOnLessonNoteWrite` **새로 생성됨**, 나머지 넷은 갱신
   (`OnPassWrite` · `OnClientWrite` · `rebuildMemberViews` · `verifyMemberViews` — 다섯이
   `member-view.js` 를 함께 쓴다). Eventarc 권한은 이번엔 걸리지 않았다.
   **세 번째 트리거가 필요한 이유:** 이 쓰기는 회원권도 회원 문서도 건드리지
   않아 기존 트리거 둘로는 잡히지 않는다. 없으면 강사가 저장해도 다음 차감까지
   회원 앱에 안 나타난다
2. `npm run deploy:web` — 강사가 쓰는 칸 · 번들 `index-DZw3V8bK.js`
3. `npm run deploy:member` — 회원이 읽는 줄 · 번들 `index-D8gNe6hb.js`

규칙 배포는 필요 없다.

**폰 앱은 새 빌드가 있어야 한다.** 이 칸은 웹에만 나간다.

### 0-12. 강사 앱 웹 배포 (2026-09-24) — 번들 `index-ahCfgXXG.js`

**왜 이제야 나갔나**: 차감 실패 문구를 고쳐 놓고(`36ec618`) 웹을 배포하지
않아, 대표가 같은 `Invalid occurredAt` 을 계속 봤다. 고친 것이 저장소에만
있으면 아무것도 고쳐지지 않은 것과 같다 — **앱 코드를 고쳤으면 어느 표면에
나가야 하는지까지가 그 작업이다.**

한 번에 나간 것 (마지막 웹 배포 `c221bf4` 이후 src/ 를 건드린 여덟 커밋):

| 커밋 | 강사·대표에게 보이는 변화 |
| --- | --- |
| `36ec618` | 차감 실패 사유가 한국어로. 시작 전 수업엔 **확정 버튼이 없다** |
| `ae44dad` | **차감 규칙** — 1:1 수업이 듀엣 회원권을 쓰지 않는다 |
| `618a49e` | **강사에게 연락처 뒤 4자리만.** "전체 보기" 칩 사라짐 |
| `bbb0311` | 대표 메뉴에 "회원 앱" |
| `93452b4` | 대표 메뉴에 "발급 내역" |

**강사에게 미리 알릴 것**: 연락처가 뒤 4자리로 바뀐 것과, 회원 목록에서
"전체 보기" 가 사라진 것. 대타는 **이름을 전부 입력**하면 된다.

**폰 앱**: 1.1.28(57) AAB 가 새로 나왔고(0-15) iOS 는 PR #12 를 병합해
Codemagic 이 돌고 있다. Play 업로드만 남았다 -- 그때까지 폰으로 쓰는 강사는
위 변화를 보지 못한다.



### 0-11. 회원 앱 배포 (2026-09-24) — **링크는 아직 공유하지 않는다**

**https://pilateacher-member.web.app** · 번들 `index-C9T8qkgP.js` (라이브 = 로컬 확인)

> **회원에게 링크를 공유하지 않는다.** 대표가 자기 번호로 처음부터 끝까지 한 번
> 돌려 보고, 아래 정리 단계까지 끝난 뒤에 공유한다. 지금 링크를 받은 회원이
> 로그인하면 `clients.userId` 가 채워지고 투영이 만들어진다 — 되돌리려면 대표가
> 연결을 끊어야 한다.

- 서버 함수 여덟 개 전부 배포됨. 트리거 둘도 살아 있다(`functions:list` 확인).
- **투영에 상품 이름(`displayName`)을 더했다.** 이관분은 상품 문서가 없고
  `productId` 에 상품명이 그대로 들어 있어(migration-repository.js) 두 곳을
  본다. 만들어진 id 는 이름으로 쓰지 않는다 — uuid 를 띄우면 회원이 그것을
  자기 회원권 이름으로 읽는다. 단가·카테고리·계약금액은 금지 목록 그대로이고,
  그 값들이 있는 회원권으로 투영을 만들어 아무것도 새지 않는지 테스트가 본다.
- 글꼴은 구글 폰트(고운바탕) 그대로. `display=swap` 이라 늦거나 막혀도 화면은
  시스템 글꼴로 바로 선다.
- 테스트: 회원 앱 36 · functions 179 · 에뮬레이터 22 · 앱 전체 1900.

**대표 테스트 절차는 `docs/member-app-design.md` 12장에 있다.** 마지막 정리
단계(보정 → 발급 취소 → 연결 끊기)까지 끝내야 원장에 시험 흔적이 0원으로
상쇄된 채 남는다.

### 0-10. 강사에게 보이는 명부를 좁혔다 — (가) 화면만 · **미배포**

**규칙은 바꾸지 않았다.** `clients` 의 list 는 지금도
owner·manager·instructor·staff 에게 열려 있다. 이것은 경계가 아니라 **화면이
먼저 보여 주지 않는 것**이고, 그 사실을 코드와 테스트 이름에 적어 두었다 —
다음 사람이 보안 경계로 읽으면 안 된다.

그래도 하는 이유: 노출의 대부분은 악의가 아니라 그냥 거기 있어서 일어난다.
강사가 일상적으로 120명의 연락처를 스크롤하며 지나갈 이유가 없다.

| | 강사 | 대표 · FC매니저 · 직원 |
| --- | --- | --- |
| 연락처 | **뒤 4자리** (`···5678`) | 지금과 같다 |
| 회원 목록 | 내 회원만. **"전체 보기" 칩 없음** | 내 회원 / 전체 칩 그대로 |
| 목록 검색 | 내 회원은 부분 일치 · 남의 회원은 **이름 전체** | 지금과 같다 |
| 출석 체크 | 내 회원 안에서. 대타는 **이름 전체** | 지금과 같다 |

- 판정은 `src/features/members/roster-visibility.js` 한 곳에 있다 (단위 14).
  모르는 역할·빈 역할은 **좁은 쪽**으로 간다 — 기본이 "전체 공개" 면 새 역할이
  생겼을 때 그 실수가 조용히 지나간다.
- 담당은 **회원권에서** 온다. 회원 문서에는 담당 강사가 없다. 듀엣이면 짝도
  내 회원이다 — 남으로 보면 그 사람만 화면에서 사라진다.
- **대타 경로는 막지 않았다.** 이름을 전부 입력하면 남의 회원도 나온다. 목록으로
  훑지만 못한다 — 한 글자에 스무 명이 나오면 그것은 명부를 여는 것과 같다.
  대타로 들어간 강사가 차감을 못 하면 그 회차는 아무에게도 지급되지 않는다.
- 스모크 4개 추가(회원 상세·목록 × 강사·대표). 강사 화면에 전체 번호가 없고
  대표 화면은 그대로인지 함께 본다.

**(나) 규칙 차단은 대타 경로 설계 후.** 규칙으로 막으려면 회원 문서에 담당
강사를 적어야 하고(`clients.instructorIds`, 발급·담당교체·이관 네 경로가 유지),
그 전에 **대타 강사가 어떻게 열리는지**를 정해야 한다 — 그날 일정에 있으면
열리는 규칙이든, 대표가 임시로 여는 문이든. 그 설계 없이 규칙부터 조이면
대타 수업이 차감되지 않는다. 지금은 (가)까지다.

### 0-9. 서버 배포 완료 (2026-09-24) — 함수 여덟

| 함수 | 종류 |
| --- | --- |
| `linkMemberAccount` · `linkMemberAccountByOwner` · `unlinkMemberAccount` · `listPendingMemberLinks` | callable |
| `verifyMemberViews` · `rebuildMemberViews` | callable (대표 전용) |
| `rebuildMemberViewOnPassWrite` · `rebuildMemberViewOnClientWrite` | Firestore 트리거 |

이름으로 지정해 올렸다 — `aiGateway` 외 기존 다섯은 건드리지 않았다.

**트리거 둘이 세 번 실패했다.** 이 프로젝트의 첫 2세대 Firestore 트리거라
Eventarc 서비스 에이전트가 방금 만들어졌고, 권한 전파에 시간이 걸린다.
`Permission denied while using the Eventarc Service Agent` — Firebase 가 직접
"몇 분 뒤 재시도하라"고 안내한다. **20분 뒤 한 번에 성공했다.**

재시도 스크립트에서 버그를 하나 만들었다: `if npx … | tail` 은 **파이프 끝
명령(tail)의 종료 코드**를 본다. 실패한 배포가 성공으로 읽혀 "됐다"고 보고했다.
파이프를 없애고 `$?` 를 직접 봤다. 같은 실수를 다시 하지 않으려면 배포·빌드의
성패를 파이프 뒤에서 읽지 않는다.

Firestore 위치와 트리거 리전은 둘 다 `asia-northeast3` 로 처음부터 맞았다.

### 0-8. 회원 앱 9번 — 별도 Vite 앱 · **배포됨 (2026-09-24)**

**https://pilateacher-member.web.app** · 번들 `index-40KNFPMs.js` (419KB)
배포 뒤 확인: 라이브가 방금 만든 번들과 같은 파일명 · 없는 경로가 200(SPA fallback)
· 강사 앱 번들은 그대로(`--only hosting:pilateacher-member` 라 건드리지 않았다).

- `member/` · 빌드 `dist-member/` · 사이트 **pilateacher-member.web.app**
  (`npm run build:member` · `npm run deploy:member`).
- `firebase.foundation.json` 의 hosting 을 배열로 바꾸고 `site` 둘을 달았다.
  배포는 `--only hosting:<site>` 로 사이트를 지정한다 — `--only hosting` 만 주면
  회원 앱을 고치려다 강사 앱까지 나간다.
- **번들 419KB (gzip 107KB).** 처음엔 845KB 였는데 Firestore 를 lite 빌드로
  바꿔 반이 됐다 — 한 번 읽고 끝이라 실시간 구독이 필요 없다.
- 읽는 것은 문서 **둘**이다: `memberLinks/{uid}` 로 자기 clientId 를 알고,
  `memberViews/{clientId}` 를 연다. 설계에는 "하나" 로 적혀 있었는데 규칙이
  `list` 를 닫아 뒀으므로 링크 문서가 먼저다.
- `tests/member/reads-nothing-else.test.js` 가 **다른 컬렉션을 읽지 않는다**는
  것을 소스로 지킨다. 질의 API 금지 · `doc()` 이 여는 컬렉션 둘 · 경로 문자열.
- 90일 재인증은 기기에 마지막 확인 시각을 둔다. **보안 경계가 아니다** —
  규칙은 90일을 모른다.
- 설계에 없던 상태 하나를 더했다: **"회원권 정보를 준비하고 있어요"**. 연결 직후
  트리거가 도는 몇 초 동안 투영이 없고, 그때 "조회 실패" 는 정상 상태를 고장으로
  말하는 것이다.
- 테스트 32 (단위 13 + 정적 4 + 화면 스모크 15). `tests/member` 를 `test:node`
  에 넣었다 — 공통 모듈을 함께 쓰므로 강사 앱 빌드가 회원 앱을 깨뜨릴 수 있다.
- 배포 전 콘솔 준비(사이트 생성 · 승인 도메인 · 테스트 회원)는 2026-09-24 완료.
  **남은 것은 실제 번호로 처음부터 끝까지 한 번 해 보는 것**이다 (설계 12장 절차).

### 0-7. 회원 앱 8번 — 점검·재작성 문 둘 + 대표 화면 · **배포됨(2026-09-24)**

**백필의 역할이 바뀌었다.** 트리거가 `clients.userId` 있는 회원만 투영을 만들도록
바뀌면서, 연결이 곧 트리거를 부르고 그 트리거가 전체를 다시 읽는다 — 셋이 함께
배포되면 백필이 만들 문서는 사실상 0건이다. 그래서 **"만들기"가 아니라 "확인하기"**
도구가 됐다.

- PC 스크립트를 쓰지 않는다. 그러려면 노트북에 Admin SDK 키가 있어야 하고 **그 키
  하나가 센터 전체를 여는 열쇠**다. 서버 함수 둘로 옮기고 대표가 화면에서 누른다.
- `verifyMemberViews` — 읽기 전용 전수 대조. `rebuildMemberViews` — **기본이 건조
  실행**, `dryRun: false` 를 명시해야 쓴다. 둘 다 owner 만, `locationId` 나
  `clientId` 가 반드시 있어야 한다(센터 전체를 훑지 않는다).
- 한 호출에 회원 200명 · 45초 상한. 넘으면 커서를 돌려주고 멈춘다.
- 잔여는 `buildMemberView` 를 **쓰지 않고** 따로 센다 — 다시 만든 것과만 견주면
  그 함수가 틀렸을 때 둘이 같은 답을 내고 대조가 아무것도 증명하지 못한다.
- 어긋난 회원을 만나면 거기서 멈춘다. "몇 명이 틀렸나"가 아니라 "무엇이 틀렸나"다.
- **대표 화면**: 더보기 → **회원 앱** (`showPayroll` 과 같은 조건). 연결 대기 목록 ·
  손으로 잇기 · 끊기 · 점검. 이 화면이 없으면 손으로 잇는 문은 **부를 수 없는 문**
  이었다 — 규칙이 `memberLinks` 를 본인에게만 열어 두어 대표가 대기 목록을 볼 길이
  없었다.
- 실패 구분: 권한 없음(permission-denied) / 조회 실패(코드) / 대기 없음 — 셋이 서로
  다른 문구다.
- 테스트: 서버 단위 17 + 화면 스모크 5(케이스) · 5(단언). 에뮬레이터 22 그대로 통과.
- 설계 문서 10장 표를 실제 상태로 고쳤고, 11장을 이 방식으로 다시 썼다(배포 순서 포함).

### 0-6. 릴리스 1.1.28 (56) — AAB 나옴 · iOS 는 main 병합 대기

| 항목 | 값 |
| --- | --- |
| Android | `versionCode 56` · `versionName 1.1.28` |
| iOS | `MARKETING_VERSION 1.1.28` · `CURRENT_PROJECT_VERSION` **건드리지 않음** |
| APP_VER | `1.1.28 (56) · 2026-09-23` (여덟 릴리스 뒤처져 있었다) |
| 정책 파일 | `lastPublishedVersionCode 55` / `1.1.27` (대표가 Play 콘솔에서 확인) |
| package.json | `1.0.0` → `1.1.28` |
| 커밋 | `986d852` |

- **AAB**: `android/app/build/outputs/bundle/release/app-release.aab`
  11,779,874 bytes · `versionCode="56" versionName="1.1.28"` ·
  서명 SHA-1 `17:07:22:E5:F1:FD:F0:87:CB:D9:33:26:8B:6D:FF:4B:79:81:7A:09`
  (정책의 `requiredAndroidOAuthSha1` 에 있는 업로드 키와 같다) ·
  매니페스트에 `android:debuggable` **없음**.
- `npm run android:aab` 로 만들었다. **정책을 보는 경로(`android:release:build`)는 이
  브랜치를 거부한다** — `allowedBranchPatterns` 가 `^codex/android-` · `^release/android-`
  뿐이고 지금은 `docs/app-review-account` 다. 올릴 AAB 자체는 같은 Gradle 태스크의
  산출물이고 서명·버전·debuggable 을 위에서 확인했다.
- **iOS**: `codemagic.yaml` 의 트리거는 `branch_patterns: main` 하나뿐이다. 이 브랜치를
  푸시해도 빌드가 돌지 않는다 — **`docs/app-review-account` → `main` 병합(PR)이 있어야
  TestFlight 빌드가 나간다.**
- iOS 빌드 번호는 Codemagic 의 `$BUILD_NUMBER` 가 정한다(codemagic.yaml:219). 저장소의
  `CURRENT_PROJECT_VERSION` 은 자리표시자이고, 올리면 스토어와 어긋나 보인다.
- 이 빌드에 들어가는 것: 차감 규칙(0-5) · 연결 함수와 트리거(0-4·0-3, 서버 미배포라
  앱에서는 아직 안 쓰인다) · 발급 내역(0-1).

### 0. 배포 안전장치 추가(961ef6d), 쓰레기 파일 삭제 — `tools/deploy-guard.mjs`
- 루트에 있던 `ersehgud…` 파일을 지웠다 (2026-09-04 `git branch` 출력이 잘못된
  리다이렉트로 저장된 것, 1573 bytes). 추적되지 않은 파일이라 배포 가드에 걸려
  있었다. `.gitignore` 에는 넣지 않았다 — 다시 생기면 그때도 걸려야 한다.
- 허용 브랜치가 아니거나 커밋되지 않은 변경이 있으면 **빌드 전에** 멈추고 이유를 적는다.
  배포된 화면이 어느 커밋인지 알 수 없게 되는 것을 막는 장치다 — 웹은 스토어 심사 같은
  관문이 없어서 누르는 즉시 전부에게 간다.
- 판정은 순수 함수로 떼어 두었다 (`tests/meta/deploy-guard.test.js` 16개).
- 만들면서 버그를 하나 잡았다: `capture()` 가 stdout 을 trim 해서 porcelain 첫 줄만
  한 칸 밀렸고, 그래서 `package-lock.json` 이 제외되지 않았다. 원인(부르는 쪽)과
  파서 양쪽을 고쳤고 둘 다 테스트로 고정했다.

### 0-1. 발급 내역 화면 — 대표 전용 · **미배포**
- 더보기 → 발급 내역. 조건은 `showPayroll` 과 같다 (`showIssues = showPayroll`).
  기본 이번 달, 지점 → 발급자로 묶고 CSV 한 줄 = 한 건.
- **규칙·인덱스 변경 없음.** 대표는 이미 원장 그룹 읽기가 되고, 인덱스
  `ledger organizationId > type > occurredAt` 를 급여 집계와 함께 쓴다.
- 합계에서 빼는 셋: 취소(`passes.status` 기준, 줄은 긋고 남긴다) · 이관 · 다른 달.
  지난달 발급을 이번 달에서 깎지 않고 "이전 달 발급 취소 N건" 으로만 알린다.
- 이관 판정은 `passes.contractedAt` 또는 `passId` 의 `csv_` 접두사 — 둘 다 이관만
  만든다. `unitPrice: 0` 은 쓰지 않았다 (0원 기타 상품이 정상 발급될 수 있다).
- 발급자는 `createdBy` 다. `instructorId` 로 묶으면 FC 실적이 강사에게 붙는다.
- 단가·`rule`·`baseUnitPrice` 는 화면에 없다. 발급 내역이지 급여가 아니다.
- 코드: `src/data/repositories/issue-report-repository.js` · App.jsx 의 `IssueReport`.
  테스트 19(단위) + 6(스모크).

### 0-2. 회원 앱 1단계 — 투영 함수 · 규칙 · 규칙 테스트
**규칙은 2026-09-23 먼저 배포했다. 트리거·백필은 나중.**
- `functions/src/member-view.js` (허용 목록으로 고르는 순수 함수) + 테스트 28개.
- 규칙에 블록 **둘만 추가** (43줄 추가, 0줄 삭제 — 기존 문은 손대지 않았다):
  `organizations/{org}/memberViews/{clientId}` — 본인 get 만. list·쓰기 전부 금지.
  `memberLinks/{uid}` — 본인 get 만. 쓰기 전부 금지.
  대표도 쓰기 불가다 — 쓰는 것은 서버(Admin SDK)뿐이고 규칙을 지나지 않는다.
- 규칙 테스트 15개 추가 (에뮬레이터 **220 pass**).
- **member 역할은 규칙상 센터 데이터를 못 읽는다** (2026-09-23에 규칙으로 막음).
  전에는 `passes`·`ledger`·`products` 의 read 가 `isActiveMember` 만 보고 역할을
  보지 않아서, role `member` 라도 소속 문서 하나면 센터의 회원권·원장을 전부
  읽었다 — `baseUnitPrice`·`netContractPrice`·`unitPrice`·`rule` 까지.
  투영 설계가 "회원에게 memberships 를 만들지 않는다" 는 **약속**에 기대고 있었고,
  약속은 다음 사람이 모른다. 그래서 규칙으로 옮겼다.
- 새 헬퍼 `isCentreStaff(organizationId)` = `hasRole([owner, manager, instructor, staff])`.
  아홉 곳을 이것으로 좁혔다: `organizations` · `products` · `passes` · `ledger` ·
  `lessons` · `lessons/participants` · `instructorClientTotals` · `locations` · `events`.
  네 역할을 그대로 나열하므로 **기존 사용자의 읽기는 하나도 바뀌지 않는다.**
  회원이 읽는 곳은 셋뿐: `memberViews` · `memberLinks` · 자기 `clients` 문서.
- 이 좁힘은 **2026-09-23 배포 완료**. 지금 쓰는 역할(owner·manager·instructor·staff)의
  읽기는 하나도 바뀌지 않았다 — 네 역할을 그대로 나열했다.
- `pass-journey` 는 Functions 에서 require 할 수 없다(배포에 functions/ 만 올라감).
  투영 함수가 주입으로 받게 해 뒀고, 배포 방식은 5번에서 정한다.

### 0-3. 회원 앱 5번 트리거 — **미배포**
- `functions/src/member-view-triggers.js` + 에뮬레이터 테스트 14개
  (`npm run test:member-view` — Firestore 에뮬레이터를 띄워 Admin SDK 로 진짜 읽고 쓴다).
- **공통 순수 모듈은 `functions/shared/*.mjs` 가 원본이다.** 복사하지 않는다.
  `constants.mjs` · `pass-journey.mjs` 를 옮겼고, `src/data/schema/constants.js` 는
  재수출 한 줄만 남아 스물두 군데가 그대로 돈다. 앱은 네이티브 ESM 으로,
  Functions(CJS)는 async 핸들러에서 `await import()` 로 읽는다.
- 트리거는 `passes` · `clients` **둘만**. 원장에 쓰는 다섯 함수가 전부 같은 배치에서
  passes 도 쓰므로 ledger 트리거는 같은 일을 두 번 한다.
- 순서 보호: 투영의 `sourceEventAt` 을 트랜잭션에서 견준다. 늦게 온 호출은 건너뛴다.
- 실패해도 차감·발급은 안 막힌다 (사후 처리). `retry: false`, 회원별로 따로 잡아
  한쪽 실패가 다른 쪽을 막지 않는다.
- 비용: 차감 1건당 트리거 1회, 재작성마다 읽기 ~60 · 쓰기 1 (듀엣이면 두 배).
  원장은 회원권마다 `limit(60)`. **새 색인 없음.**

### 0-5. 차감 규칙 (2026-09-23 대표 확정) — **미배포 · 폰 앱은 새 빌드 필요**

회원 A가 1:1 회원권과 듀엣(2:1) 회원권을 **동시에** 가진 상태에서, 만료 순서만 보고
고르면 1:1 수업이 짝의 회차를 가져간다. 대표가 표로 확정했고 여섯 줄을 각각 테스트로
고정했다.

| # | 상황 | 차감 |
| --- | --- | --- |
| 1 | A 혼자 출석 | **1:1 만**, 만료 빠른 것부터 |
| 2 | A+B 둘 다 출석 | **공유 2:1 에서 1회만**, 만료 빠른 것부터 |
| 3 | A+B 중 한 명 노쇼 | 공유 2:1 에서 **1회 차감** (노쇼도 차감) |
| 4 | A+B 둘 다 노쇼·취소 | 차감 없음 |
| 5 | 명단에 A 만 (B 미리 취소) | 1:1 수업으로 보고 **1:1 에서** |
| 6 | A 혼자, 1:1 잔여 0 | 차감 없이 `solo_pass_missing`. **2:1 에서 절대 빼지 않는다** |
| + | 각자 1:1 만 가진 두 사람이 한 타임 | 각자 1:1 에서 **2회** (기존 유지) |

- 가르는 기준은 수업 유형 글자가 아니라 **이 사람들이 함께 적힌 회원권이 있는가**다.
  각자 1:1을 가진 두 사람도 화면에는 듀엣으로 보이고, 그 수업은 2회가 맞다.
- 고치기 전 실제 동작(직접 돌려서 확인): 1:1 수업이 만료 이른 듀엣 회원권에서 빠졌고,
  짝은 `pass.clientId ===` 비교에 걸리지 않아 **"회원권이 없습니다"** 로 끝났으며,
  A 노쇼·B 출석인 듀엣 수업은 **한 건도 차감되지 않았다.**
- 선택은 이제 한 곳뿐이다 — `planPassSelection`(lesson-settlement.js). 확정과
  미리보기가 같은 함수를 부르고, **일곱 가지 전부 같은 passId 를 고르는지** 테스트가
  견준다. 그 테스트가 실제로 어긋남을 하나 잡았다: 미리보기가 "미리 취소"를 무시해
  규칙 5에서 공유 회원권을 가리켰다.
- 새 건너뜀 사유 둘: `solo_pass_missing` · `duet_pass_spent`. 잔여 0(`spent`)과
  고치는 방법이 달라서 나눴다 — 앞은 짝과 함께 오면 풀리고 뒤는 재등록이다.
- 공유 회원권 한 건은 두 사람의 줄에 모두 적힌다. 되돌리기는 `passId/entryId` 로
  중복을 걸러 **한 번만** 보정한다 (두 번 보정하면 잔여가 하나 늘어난 채 남는다).
- 차감할 때 `attendanceByClientId` 를 넘긴다. 전에는 안 넘겨서 노쇼도 참가자 문서에
  `attended` 로 박혔다.
- 코드: `lesson-settlement.js` · `lesson-rate-preview.js` · App.jsx(확정 루프 ·
  `SchedRateLine`). 테스트 35(확정) + 11(미리보기).
- **배포하지 않았다. 웹은 `npm run deploy:web`, 폰 앱은 스토어 새 빌드가 있어야
  반영된다** — 지금 기기에 깔린 1.1.26 은 예전 규칙으로 계속 차감한다.

### 0-4. 회원 앱 6번 연결 함수 — **미배포**
- `functions/src/member-link.js`(판정, 순수) + `member-link-store.js`(Firestore).
  Callable 넷: `linkMemberAccount`(회원 본인) · `linkMemberAccountByOwner` ·
  `unlinkMemberAccount` · `listPendingMemberLinks`(대표의 대기 목록).
  테스트 20(단위) + 7(에뮬레이터, `npm run test:member-view` 로 함께 돈다 — 22 pass).
- **버그 하나를 에뮬레이터가 잡았다.** Firebase Auth 의 `phone_number` 는 E.164
  (`+821012345678`)이고 명부는 `01012345678` 이다. 숫자만 남기면 두 값이 영영
  만나지 않아 **정상 등록된 회원 전원이 "찾지 못했습니다"** 로 끝난다. 변환을
  `functions/shared/phone.mjs` 의 `phoneFromVerifiedToken` 으로 이름 붙여 두었고,
  `normalizePhone` 도 그 파일이 원본이 되어 앱이 재수출한다 (철자가 갈리면 같은
  사람이 서로 다른 회원이 된다).
- **설계 문서에서 셋이 바뀌었다** (문서에 반영):
  `collectionGroup` 대신 센터별 질의 — 그룹 질의는 색인을 손으로 선언해야 하는데
  `fieldOverrides` 가 자동 색인을 통째로 대체하고, **에뮬레이터는 색인 없이도
  받아 줘서 프로덕션에서만 실패한다.**
  `memberLinks` 는 `organizationId`·`clientId` 단수 칸 대신 `links[]` — 확정 7번이
  여러 지점을 전부 잇기로 했으므로 단수 칸은 어차피 참이 아니다.
  상태 `taken` 이 늘었다 — 후보가 이미 다른 계정의 것이면 **덮어쓰지 않는다**
  (가족 공용 번호). 자동 연결의 핵심은 `ambiguous`(같은 지점 동명이인)를 **잇지
  않고** 대표에게 넘기는 것이다.
- 대기 목록 문이 하나 늘었다. 규칙상 `memberLinks` 는 본인만 읽으므로 대표가
  후보를 볼 길이 없었다 — 부를 수 없는 문이 될 뻔했다. `ambiguous` 만, 그리고
  **자기 센터에 후보가 있는 줄만** 돌려준다.
- 투영 트리거도 함께 고쳤다: `userId` 없는 회원의 투영은 **만들지 않고, 있으면
  지운다.** 그러지 않으면 해제가 `userId` 를 비운 그 쓰기에 트리거가 반응해
  투영을 다시 만들고, 해제가 되돌려진다.
- 감사 두 종류 추가 (`member_link_created` · `member_link_removed`). 규칙의
  `auditActions()` 에는 넣지 않았다 — 서버만 쓰고 Admin SDK 는 규칙을 지나지 않는다.

### 1. 지점별 회원 · 강사 목록 — 커밋 b655680, effc90a · 웹 배포됨
- 회원 관리 · 강사 관리 목록 위에 `전체 · 반송점 · 율하점 …` 칩(인원 수 포함).
  지점이 비었거나 목록에 없는 지점을 가리키는 사람은 "지점 없음" 칩으로 모인다.
- 강사 관리에 **지점 추가** (이름 중복 방지, 공백 무시). 이름 변경 · 삭제는 일부러 없다
  — 모든 기록이 locationId 로 지점을 가리킨다.
- 코드: `location-repository.js` 의 `createLocation · filterByLocation · countByLocation`,
  App.jsx 의 `LocationFilter · useLocationFilter`.

### 2. FC매니저 권한 — **2026-09-23 규칙·웹 배포 완료**
- 대표 결정: FC매니저(role `manager`)가 **회원권 상품 추가·종료 · 회원권 발급 · 회원 등록**을 한다.
  급여 집계 · 감사 로그 · 강사 관리 · 엑셀 이관 · 발급 취소/보정은 여전히 대표만.
- 규칙: `canIssuePass · canRegisterClient · canManageProducts` 에 manager 추가.
  앱: `FC_ROLES` 상수 하나로 메뉴를 연다. 두 쪽을 함께 바꿔야 한다.
- 강사 관리 → 추가 화면에 **권한: 강사 / FC매니저** 선택. FC매니저는 role manager 로
  들어가서 담당 강사 목록 · 급여에 섞이지 않는다 (`listInstructors` 가 instructor 만 읽음).
- 2026-09-23 규칙·웹 배포 완료. 에뮬레이터 규칙 테스트 205개 통과, 번들
  `index-CZhj55mB.js` 확인.

### 3. 급여 집계 기본 달 — 이 커밋
- 대표 결정: 처음 열면 **이번 달**. 정산 때 ‹ 로 지난달. `payroll-repository.js` 의 `currentMonth`.

## 남은 일

- [ ] FC매니저 실제 계정으로 발급 1건 확인
- [ ] 회원 앱 1단계 구현 — 10장 **1·2·3·4번 끝남** (2026-09-23).
      **규칙은 2026-09-23 배포했다** (좁힘 + memberViews·memberLinks 두 블록).
      두 블록은 쓰기가 전부 닫혀 있고 그 경로에 문서가 아직 없어서, 먼저 나가도
      아무에게도 아무 일도 하지 않는다.
      **트리거(5번)·백필(8번)은 나중이다** — 그 둘이 끝나야 회원 화면이 채워진다.
      **5번 트리거(0-3)와 6번 연결 함수(0-4)도 끝났다. 다음은 8번 백필, 그다음 회원 앱.**
      패키징은 정해졌다: 공통 순수 모듈은 `functions/shared/*.mjs` 가 원본이고
      앱이 재수출로 가져다 쓴다 (복사 안 한다).
      **트리거·연결 함수는 아직 배포하지 않았다** — 백필과 함께 나간다.
      순서는 `docs/member-app-design.md` 10장: 투영 함수(끝) → 규칙(배포됨) →
      트리거(끝) → 연결 함수(끝) → 백필 → 회원 앱.
- [ ] 회원 앱 2단계 선행: `memberships.locationIds`(목록) + 강사 관리에서 담당 지점 다중 선택.
      위의 "매니저 지점 고정" 과 같은 일이다 — 한 번에 한다.
- [x] 역할 변경 문 — **2026-10-10 에 냈다.** 단, 오가는 것은 `area_manager` 와
      그 아래 사이뿐이고 대표만 쓴다. 강사 ↔ FC매니저로 바로 바꾸는 길은 여전히
      없다 (그 문을 넓히면 규칙이 지금까지 받지 않던 승격이 조용히 하나 생긴다).
- [ ] 지점 경계 — **보류.** 총괄매니저는 지점 없이 대표와 같은 권한으로 갔다
      (2026-10-10 대표 결정). 지점으로 가르려면 그때 적어 둔
      [branch-manager-plan.md](branch-manager-plan.md) 부터 읽는다 -- 역할 하나를
      더하는 일이 아니라 **없는 경계를 새로 만드는** 일이고, 그 문서의 0번
      (지점 점검 callable)부터 시작해야 크기를 알 수 있다.
- [x] 출석 차감 순서 — **규칙 자체가 바뀌었다** (2026-10-09). 만료일 순이 아니라
      **차수 순**이다. 만료일이 차수와 어긋난 회원은 대표 웹 "만료일 순서 확인"
      목록에 선다.
- [ ] (옛 메모) 같은 회원이 수강권 2개일 때 만료 빠른 것부터 빠지는지
      (`pass-repository.test.js` "the pass that expires soonest is spent first" 가 이미 고정) —
      실제 데이터(반송점 김수현, 100회권 날짜 2026-11-28 오입력 의심)로 한 번 확인.
- [ ] APP_VER 는 안 올렸다 (스토어 빌드 번호와 묶여 있음).
- [ ] pilateacher.com 도메인 연결은 선택 — `docs/web-hosting.md`. MX · SPF 레코드는 건드리지 말 것 (메일).
