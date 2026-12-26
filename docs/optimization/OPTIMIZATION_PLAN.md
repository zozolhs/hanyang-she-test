# 전사 최적화 계획 (2026-12-26 시작)

우선순위: 운영 데이터 보호 > 저장 정합성 > 기존 업무 기능 > 보안·권한 > 안정성 > 속도 > 서버 자원 > 유지보수성.
업무 규칙, 계산 결과, 정렬·중복 기준, 엑셀·보고서 결과, 권한은 바꾸지 않는다.

## 구조

GitHub Pages(정적 HTML/JS) → Supabase Edge Function(인증·권한 확인) → PostgREST rpc → PostgreSQL 17.
Realtime은 "바뀌었다"는 신호로만 쓰고 데이터는 항상 서버에서 다시 확인해서 읽는다.

| 화면 | 주요 파일 | 서버 함수 | 주요 데이터 |
|---|---|---|---|
| 로그인·메인·관리자 | index.html, she-v24-index.js, portal-master.js, permission-v2-ui.js, ehs-home-dashboard.js | auth, permission-v2, statistics(home), notices | accounts, sessions, security_*, home_summary_cache |
| 위험성평가 | risk.html, risk-core/server-compat/search/excel/import/v24-ui.js | store, special-form | hanyang_safety_store_base (risk 조각), safety_import_parts |
| 원페이지 | onepage-integrated.html, onepage-dashboard-core.js | extension-v2 | onepage_state/history/photos |
| 연명부 | roster.html, roster-dashboard-core.js, roster-smart-view.js, roster-person-popup.js | store | roster_workers, roster_revisions, roster_worker_versions |
| 교육일정 | dashboard.html, education-*.js | store | edu_schedule 문서, 연명부 |
| 보건 | health_menu/health_check/health_followup.html | store, extension-v2 | health_followup_*, 연명부 |
| 부적합 | nonconformity.html/js | nonconformity-v2 | nonconformities, nc_month_counter, nc_change_log |
| 재발방지 | recurrence.html/js | recurrence-v2 | recurrence_documents |
| 실적(사고·패널티) | performance*.html/js | performance | accidents, penalties, penalty_audit/holds |
| 일일 테마점검 | theme-check.html/js, theme-check-pptx.js | theme, theme-sync(1시간) | theme_* |
| 통계 | statistics.html/js | statistics | 위 데이터 집계 |
| 자료실·현장기준·KOSHA(MSDS 포함) | safety-library, site-standards, kosha-resources | safety-library, site-standards, kosha-resources | safety_library, site_standards |
| 법령 | law.html, national-law.html | law, national-law | 외부 법령 API |
| 기상 | weather.html/js, 메인 | statistics(home) | 기상청 API |
| 커뮤니티(공지) | community.html/js, notices.js | community, notices | community_posts, library_notices |
| 엑셀/PDF/PPTX | ehs-xlsx-worker.js, ehs-adaptive-worker.js, *-renderer.js | 없음(브라우저) | - |
| 안드로이드 앱 | WebView로 같은 사이트 사용 | 동일 | - |

공통 의존: she-v24-index.js(SHESEC: 세션·권한·요청·Realtime·캐시), ehs-workspace.js(상단 메뉴), sw.js(`?v=` 파일 캐시).

## 단계

1. 기준값 측정 2. 원인 분석 3. 구현 4. 격리 검증 5. 부작용 수정 6. 추가 최적화 7. 전체 회귀 8. 운영 반영 9. 반영 후 점검 10. 보고.
