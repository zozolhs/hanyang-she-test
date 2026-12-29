# 로그인 2단계 확인 (구글 OTP)

비밀번호를 맞힌 다음 휴대폰의 Google OTP 앱 번호 6자리를 한 번 더 확인한다. 켜고 끄기, 필수 대상, 기기 기억 기간은
최고관리자가 **설정 > 권한 > OTP 관리**에서 바꾼다. 처음에는 꺼져 있다. 업체 계정(신규자 신청)은 별도 계정이라 대상이 아니다.

| 부분 | 위치 |
|---|---|
| 화면 | `ehs-otp.js`, `ehs-otp.css` (필요할 때만 불러옴), 연결은 `she-v24-index.js`, `portal-master.js` |
| 서버 | `supabase/functions/she-v24-auth/index.ts` (`otpLoginStep`, `otpSettings`, `otpAdmin`), 계산은 `otp.ts` |
| DB | `supabase/migrations/20261230_otp_login.sql`, `20261230_otp_policy_safe_update.sql` |
| 시험 | `qa/otp-login.mjs` (먼저 `qa/security-guard-setup.sh`로 시험 DB 준비) |

## 운영 반영 순서

1. Edge Function 비밀값 `SHE_V24_OTP_KEY`를 만든다. `openssl rand -hex 32`. 저장소에 넣지 않는다.
   이 값을 잃거나 바꾸면 모든 사람이 OTP를 다시 등록해야 한다.
2. `20261230_otp_login.sql`과 `20261230_otp_policy_safe_update.sql`을 차례로 적용한다. 정책이 꺼진 상태라 로그인은 그대로다.
3. `she-v24-auth`를 `index.ts`와 `otp.ts` 두 파일로 배포한다. DB보다 먼저 배포하면 로그인이 안 된다.
4. PR을 병합해 화면을 올린다.
5. 최고관리자가 OTP 관리에서 켜고, 본인부터 다시 로그인해 등록한다.

## 못 들어올 때

- 휴대폰 분실·변경: 비상 코드로 로그인한 뒤 **내 OTP > 새 휴대폰에 다시 등록**. 비상 코드도 없으면 최고관리자가 **OTP 초기화**.
- 최고관리자가 휴대폰과 비상 코드를 모두 잃은 경우: Supabase SQL 편집기에서 한 명만 초기화한다.
  `DELETE FROM public.she_v24_otp WHERE account_id=(SELECT id FROM public.she_v24_accounts WHERE login_id='아이디');`
- 전체 끄기: `UPDATE public.she_v24_otp_policy SET enabled=false WHERE singleton;`

## 되돌리기

이전 `she-v24-auth`를 먼저 배포한 다음 `supabase/rollback/20261230_otp_login_rollback.sql`을 실행한다. 순서를 바꾸면 로그인이 안 된다.
