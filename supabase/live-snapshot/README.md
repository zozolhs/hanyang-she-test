# live-snapshot (운영 스냅샷, 2026-12-16)

운영 Supabase 프로젝트 `ahmqthuympannqsrszvv`에서 **읽기 전용**(SELECT / `get_edge_function`)으로 가져온 코드 사본입니다.
운영 DB나 배포에는 아무것도 변경하지 않았습니다.

**마이그레이션이 아닙니다.** 운영 상태를 기록해 둔 것이므로 그대로 실행하지 마세요. 실행하면 대상 DB의 함수 정의와 권한을 덮어씁니다.

## 내용

| 파일 | 설명 |
| --- | --- |
| `20261216_functions_missing_from_repo.sql` | 운영에는 있지만 저장소 어디에도 정의가 없던 `public.she_v24_*` 함수 34개. `pg_get_functiondef()` 출력을 바이트 단위로 그대로 옮겼고, proname 순서로 정렬했습니다. 함수마다 `revoke`/`grant` 문이 붙어 있습니다. |
| `edge/she-v24-store.v28.ts` | Edge Function `she-v24-store` 운영 v28 `index.ts` 원문 |
| `edge/she-v24-auth.v28.ts` | Edge Function `she-v24-auth` 운영 v28 `index.ts` 원문 |
| `.gitattributes` | `* -text`: 줄바꿈 변환을 막습니다. `she_v24_record_failed_login` 본문에는 CRLF가 들어 있고, 이 CRLF도 md5 대상이라 그대로 둡니다. |
| `../../scripts/verify-live-snapshot.py` | SQL 파일의 md5 검증 스크립트 |

## 검증 결과 (2026-12-16)

### DB 함수 34개

- 함수마다 `-- BEGIN <regprocedure> md5=<운영 md5>` / `-- END <regprocedure>` 마커가 있습니다. 정의 본문은 BEGIN 줄 다음부터 `;`만 있는 줄 직전까지입니다.
- `python3 scripts/verify-live-snapshot.py` 실행 결과 **34/34 일치**. 비교 대상은 운영의 `md5(pg_get_functiondef(oid))` 값입니다.
- 운영과 직접 비교하는 방법:
  ```sql
  select p.oid::regprocedure::text, md5(pg_get_functiondef(p.oid))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'she_v24_%' order by 1;
  ```
  이 결과를 TSV(`sig<TAB>md5`)로 저장한 뒤 `python3 scripts/verify-live-snapshot.py --expected prod.tsv`로 실행합니다.
- 권한: 34개 모두 운영 `proacl = {postgres=X/postgres,service_role=X/postgres}`(소유자 postgres)입니다. 함수마다 `revoke all ... from public, anon, authenticated;` + `grant execute ... to service_role;`를 붙였습니다(총 68문). 이 조합이 운영 ACL을 그대로 재현합니다.
- 로컬 PostgreSQL 16에서 확인한 내용:
  - `check_function_bodies=on`: 구문 오류는 0건입니다. 오류는 21건의 `relation ... does not exist`와 그에 딸린 grant 실패 42건뿐입니다. 테이블이 없는 빈 DB에서 SQL 함수와 `%ROWTYPE` 선언을 검사하다 생긴 것입니다.
  - `check_function_bodies=off`: 오류 0건으로 34개가 모두 생성됐습니다. 이렇게 생성한 로컬 함수의 `md5(pg_get_functiondef())`도 34개 모두 운영 값과 같고, `proacl`도 34개 모두 운영 값과 같습니다.

### Edge Function v28

- `get_edge_function`(she-v24-store v28, she-v24-auth v28)의 `index.ts` 내용을 그대로 저장했습니다.
- TypeScript 5.9 `ts.createSourceFile` 구문 파싱 결과 parseDiagnostics는 두 파일 모두 0건입니다.
- 저장소의 `supabase/functions/<name>/index.ts`와 비교한 결과 **두 파일 모두 바이트 단위로 동일**합니다(`git diff --no-index` 차이 없음).
  - store: 51,008 bytes, sha256 `e09b130a65e3b3fd701297a277a84df26bd65e22fcd88d1a92dc6d5579a76515`
  - auth: 41,289 bytes, sha256 `0e178026645bf5f27623768f38bfb20700b9ae4c11cc5e5634ec955c1712fcda`
  - 따라서 이 두 함수는 저장소가 운영보다 뒤처져 있지 않습니다. 사본은 v28 기준점으로 남겨 둡니다.

## 관련 문서

각 Edge Function 버전 목록은 다른 브랜치에 있는 `supabase/live-manifest/20261216.md`에 정리되어 있습니다.
