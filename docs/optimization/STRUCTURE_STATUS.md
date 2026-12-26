# 2차 구조적 최적화 진행 기록

지시: 2026-12-27 02:52 KST. 순서는 1순위(연명부·교육일정 분할 조회), 2순위(2만 명 저장 제한 구조), 3순위(위험성평가 코드 정리).
작업 브랜치: `claude/project-thread-fgf5xu`. 운영 반영 전까지 운영 DB·Edge·화면은 바뀌지 않습니다.

## 설계

- 원본은 그대로 `she_v24_roster_workers`(1명 1행)입니다. 옆에 검색용 표 `she_v24_roster_list`를 두고 트리거로 동기화합니다. 원본 구조는 삭제하지 않습니다.
- 서버 기능: `roster_query`(검색·정렬·필터·묶음 집계), `roster_rows`(지정 인원), `roster_match`(번호·성명 대조), `roster_commit_rows`(바뀐 사람만 저장, 사람별 버전 확인), `roster_stage_rows`(큰 저장 분할).
- 화면: `roster-paged.js`가 보이는 구간만 불러오고, 고친 사람만 따로 보관합니다. 서버가 새 기능을 모르면 기존 방식으로 동작합니다.
- 부분 조회 상태에서 전체 목록을 쓰는 코드가 실행되면 오류가 나도록 `rosterView.records`를 막아 두었습니다.
- 예전 화면은 기존 저장 경로를 그대로 쓰며, 같은 표를 거치므로 새 화면과 섞여도 됩니다.

## 상태

| 항목 | 상태 | 근거 |
|---|---|---|
| 검색·정렬·필터 규칙 (화면 코드 대 SQL) | 통과 | `perf-lab/local-stack/roster-list-parity.mjs`, 약 320만 건 대조 차이 0 |
| 바뀐 사람만 저장, 동시 저장 | 통과 | `roster-rows-integrity.mjs`, 3,505건 확인 실패 0 |
| 연명부 화면 기존·신규 대조 | 진행 중 | `roster-browser-parity.mjs` |
| 교육일정 분할 조회 | 예정 | |
| 2만 명 제한 구조 | 예정 | |
| 위험성평가 정리 | 예정 | |
| 전체 회귀·부하·모바일 | 예정 | |
| 운영 반영 | 예정 | DB, Edge, 화면 순서 |

## 되돌리기

`supabase/rollback/20261227_roster_list_rollback.sql` (화면과 Edge를 먼저 되돌린 뒤 실행).
