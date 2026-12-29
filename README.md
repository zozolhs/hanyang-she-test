# 한양 EHS 통합 플랫폼

안전, 보건, 근로자 연명부, 교육, 실적, 통계, 자료실을 한곳에서 관리하는 사내 웹사이트. 화면은 GitHub Pages가 파일 그대로 제공하고, 로그인과 데이터는 Supabase가 맡는다. 빌드 단계는 없다.

> 이 저장소는 공개 상태다. 실제 근로자 정보, 비밀번호, 서비스 키를 커밋하지 않는다. 시험은 가상 데이터로만 한다.

## 어디에 무엇이 있나

| 위치 | 내용 |
|---|---|
| `*.html` | 화면 하나에 파일 하나 (아래 표) |
| `*.js`, `*.css` | 화면 코드와 모양. `*.bundle.css`는 자동 생성물이라 직접 고치지 않는다 |
| `supabase/functions/` | 서버 함수. 권한은 여기서 최종 확인한다 |
| `supabase/migrations/`, `supabase/rollback/` | DB 변경과 되돌리기 |
| `tests/`, `qa/` | 빠른 검사, 브라우저·DB 시험 |
| `perf-lab/` | 가상 데이터로 하는 성능 시험 |
| `docs/architecture/` | 모듈별 구조 |
| `docs/operations/` | 백업과 복원 절차 |
| `docs/optimization/`, `docs/history/` | 최적화 기록, 지난 작업 기록 |

| 화면 | 파일 | 주 코드 | 서버 함수 |
|---|---|---|---|
| 로그인, 메인, 설정 | `index.html` | `she-v24-index.js`, `portal-master.js`, `drive-backup.js`, `ehs-otp.js` ([구글 OTP](docs/operations/OTP_LOGIN.md)) | `she-v24-auth`, `she-v24-statistics`, `she-v24-backup` |
| 위험성평가 | `risk.html` | `risk-core.js` 외 `risk-*.js` | `she-v24-store`, `she-v24-data` |
| 부적합, 재발방지 | `nonconformity.html`, `recurrence.html` | 같은 이름 `.js` | `she-v24-nonconformity-v2`, `she-v24-recurrence-v2` |
| 보건 | `health_menu.html`, `health_check.html`, `health_followup.html` | `health_*-secure.js`, `health-check-core.js` | `she-v24-extension-v2` |
| 근로자 연명부 | `roster.html` | `roster-dashboard-core.js`, `roster-paged.js`, `roster-smart-view.js` | `she-v24-store`, `she-v24-extension-v2` |
| 신규자 신청 · 퇴사 요청 (업체용, 업체 계정으로 로그인 / 담당자용) | `newcomer-apply.html`, `newcomer-review.html` | 같은 이름 `.js`, `newcomer-rules.js` | `she-v24-newcomer` ([끄기와 지우기](docs/operations/NEWCOMER_REMOVE.md)) |
| 교육 | `dashboard.html` | `education-dashboard-core.js`, `education-paged.js` | `she-v24-extension-v2` |
| 실적, 일일테마점검 | `performance.html`, `performance-detail.html`, `theme-check.html` | `performance.js`, `theme-check.js` | `she-v24-performance`, `she-v24-theme` |
| 통계 | `statistics.html` | `statistics.js` | `she-v24-statistics` |
| 자료실, 커뮤니티 | `ehs-preview.html` 외 | `ehs-preview.js`, `community.js` 외 | `she-v24-site-standards` 외 |

`she-v24-index.js`는 모든 화면이 쓰는 로그인·권한·서버 호출 모듈(`window.SHESEC`)이다.

## 고치고 시험하기

```bash
npm run qa:deps        # 처음 한 번, 시험용 패키지
npm test               # 전체 시험
npm run test:static    # 몇 초 걸리는 빠른 검사
node scripts/run-tests.mjs roster   # 이름에 roster가 든 시험만
```

1. CSS를 고쳤으면 `node scripts/build-css.mjs`를 실행한다.
2. 고친 `.js`, `.css`는 HTML의 `?v=` 값을 함께 올린다. 올리지 않으면 이전 파일이 남아 보일 수 있다.
3. DB를 바꿀 때는 `supabase/migrations/`와 `supabase/rollback/`에 짝으로 넣는다.
4. Pull Request를 만들면 전체 시험이 자동으로 돈다.
5. 운영 반영 순서는 DB, 서버 함수, 화면이다. 되돌릴 때는 반대다.

## 화면 기준

- 사내 사이트라 검색에 나오지 않게 모든 HTML에 `<meta name="robots" content="noindex,nofollow,noarchive">`를 넣는다 (`tests/search-noindex.mjs`). `robots.txt`로 막으면 검색엔진이 이 표시를 읽지 못하니 쓰지 않는다.
- 머리글 56px, 왼쪽 메뉴 244px, 제목 26px, 남색 `#16286e`, 화면 문구에 이모지 없음 (`tests/module-header.mjs`, `tests/code-hygiene.mjs`).
- 글자 대비와 화면 읽기 표식은 WCAG 2.1 AA, 휴대폰에서 누르는 곳은 40px 이상 (`qa/access-browser.mjs`).
