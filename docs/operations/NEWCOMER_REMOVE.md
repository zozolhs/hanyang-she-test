# 신규자 신청 · 퇴사 요청 끄기와 지우기

이 기능은 새 파일, 새 표, 새 서버 함수로만 되어 있다. 기존 화면에 닿는 것은 연명부의 **신규자 신청** 버튼 하나(`roster.html`, 보이기는 `roster-dashboard-core.js` 한 줄)뿐이고, PR을 되돌리면 함께 없어진다. `tests/newcomer.mjs`가 이 구조를, `qa/newcomer-lab.sh`가 DB를 지운 뒤 처음과 똑같은지를 확인한다.

## 바로 멈추기

담당자 화면(`newcomer-review.html`) > **업체 계정 · 주소** > **신청 그만 받기**. 모든 업체의 로그인, 신규자 신청, 퇴사 요청이 함께 닫힌다. 업체 계정, 들어온 신청, 연명부는 그대로다. 한 업체만 막으려면 그 업체의 **사용 중지**를 누른다.

## 완전히 지우기

1. 위의 **신청 그만 받기**를 누르고, 남은 신청을 등록하거나 반려한다. 지우면 업체 계정, 처리하지 않은 신청과 재입사여부 기록도 함께 없어진다.
2. 화면: 이 기능을 넣은 PR을 되돌리는 PR을 병합한다.
3. 서버 함수: Supabase에서 `she-v24-newcomer`를 삭제한다.
4. DB: `supabase/rollback/20261229_newcomer_requests_rollback.sql`을 실행한다.

이미 연명부에 등록된 사람과 승인한 퇴사일자는 남는다. 이 화면으로 등록된 사람만 찾으려면 uid가 `nc-`로 시작하는 사람을 보면 된다.

```sql
select item->>'company' 업체, count(*) from public.she_v24_roster_workers where uid like 'nc-%' group by 1;
```
