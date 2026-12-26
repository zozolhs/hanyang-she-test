# 격리 실험실 (컨테이너 전용)

PostgreSQL 16 + PostgREST + Deno 함수 + 정적 서버를 한 컨테이너에 띄워 화면과 서버를 함께 잰다. 운영 서버에는 접속하지 않는다.

- `/opt/lab`에 두고 쓴다. `db.sh`(DB 시작) → `mkdb.sh`(가짜 명단으로 DB 생성) → `up.sh DB 소스폴더 번호`.
- 측정 전 `fresh.sh DB`(1시간 지나면 세션이 만료됨).
- 브라우저는 반드시 `labbrowser.mjs`로 연다(바깥 주소를 모두 막음).
- `pages.mjs` 화면 속도, `flow.mjs` 호출 수, `prof.mjs` CPU, `load.mjs` 동시 접속 부하(12개 시나리오, 저장 유실 검사 포함).
- 여기서 나온 숫자는 운영 실측이 아니다. 같은 컨테이너에서 전/후를 비교하는 용도다.
