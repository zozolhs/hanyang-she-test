# 2차 구조적 최적화 진행 기록

지시: 2026-12-27 02:52 KST. 순서는 1순위(연명부·교육일정 분할 조회), 2순위(2만 명 저장 제한 구조), 3순위(위험성평가 코드 정리).
2026-12-27 07:46 KST 운영 반영 완료: DB 이관 3개, Edge `she-v24-store` v39와 `she-v24-extension-v2` v11, 화면 PR 71(10da0da).
반영 전후 명단 592명과 교육일정 25건의 내용이 같음을 확인했습니다. 로그인한 운영 화면과 실제 휴대폰은 확인하지 못했습니다.

## 설계

- 원본은 그대로 `she_v24_roster_workers`(1명 1행)입니다. 옆에 검색용 표 `she_v24_roster_list`를 두고 트리거로 동기화합니다. 원본 구조는 삭제하지 않습니다.
- 서버 기능: `roster_query`(검색·정렬·필터·묶음 집계), `roster_rows`(지정 인원), `roster_match`(번호·성명 대조), `roster_commit_rows`(바뀐 사람만 저장, 사람별 버전 확인), `roster_stage_rows`(큰 저장 분할).
- 화면: `roster-paged.js`가 보이는 구간만 불러오고, 고친 사람만 따로 보관합니다. 서버가 새 기능을 모르면 기존 방식으로 동작합니다.
- 부분 조회 상태에서 전체 목록을 쓰는 코드가 실행되면 오류가 나도록 `rosterView.records`를 막아 두었습니다.
- 예전 화면은 기존 저장 경로를 그대로 쓰며, 같은 표를 거치므로 새 화면과 섞여도 됩니다.

## 상태

| 항목 | 상태 | 근거 |
|---|---|---|
| 검색·정렬·필터 규칙 (화면 코드 대 SQL) | 통과 | `roster-list-parity.mjs`, `education-rules-parity.mjs` 차이 0 |
| 연명부 화면 기존·신규 대조 | 통과 | `roster-browser-parity.mjs` 1,503건. 표 높이 추정 차이로 스크롤 뒤 한 줄이 다르게 보인 1건, 자료 차이 없음 |
| 교육일정 화면 기존·신규 대조 | 통과 | `education-browser-parity.mjs` 차이 0, `education-browser-multi.mjs` 30건 |
| 바뀐 사람만 저장, 동시 저장, 답 유실, 중간 정지 | 통과 | `roster-rows-integrity.mjs` 3,505건, `roster-bulk-browser.mjs` 11건 |
| 저장 한도 구조 (592~50,000, 20,001 포함) | 통과 | `roster-capacity.mjs` 177건 |
| 위험성평가 정리 전후 동일 | 통과 | `qa/risk-full-flow-browser.mjs`, `../architecture/RISK_ARCHITECTURE.md` Phase 5 |
| 권한 | 통과 | `permission-matrix.mjs`: 기존 조회와 같거나 더 엄격 |
| 되돌리기 후 원래 구조·자료 일치, 재적용 | 통과 | `qa/roster-split-lab.sh` (CI) |
| 규모별 화면·동시접속 | 측정 완료 | `structure-measurements.json` |

측정은 모두 격리 환경(4 CPU 컨테이너, PostgreSQL 16)이며 운영 서버 실측이 아닙니다.

## 인원 한도

- `she_v24_internal.roster_max_workers()` 한 곳이 총인원 한도입니다. 현재 50,000은 시험한 값이며, 바꾸기 전에 `roster-capacity.mjs`를 그 인원으로 다시 통과시켜야 합니다.
- 요청 하나의 크기 한도(2,000건 또는 1.4 MB, 64조각, 24 MB, 40,000건)는 그대로입니다. 화면은 3,000건씩 나누어 저장합니다.
- 전체 명단을 한 번에 보내는 예전 화면의 경로는 20,000명 한도를 유지합니다.
- 50,000명에서 전체 검색은 1명당 DB 약 105 ms입니다. 그 이상은 검색 색인(예: 3글자 색인)과 서버 사양을 먼저 검토합니다.

## 적용 순서

DB(`20261227_roster_capacity`, `roster_list`, `roster_list_education`), Edge(`she-v24-store`, `she-v24-extension-v2`), 화면 순서. 각 단계는 앞뒤 버전과 함께 동작합니다.

## 되돌리기

화면, Edge, DB 순서로 되돌립니다. Edge는 커밋 b91bd2d의 코드로 다시 배포합니다. DB는 `20261227_roster_list_rollback.sql` 다음에 `20261227_roster_capacity_rollback.sql`입니다. 원본 표는 바꾸지 않으므로 자료는 그대로 남습니다.
인원이 20,000명을 넘은 뒤 되돌리면 예전 화면은 저장할 수 없으므로 그 경우에는 앞으로 고칩니다.
