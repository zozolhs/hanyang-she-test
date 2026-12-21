# 개발자 도구 자동 차단 · IP/국가 제한 (2026-12-21, 12~16단계)

## 구조
- 화면(`she-v24-index.js`): 지정 단축키 9종(F12, Ctrl+Shift+I/J/C, Ctrl+U, ⌘⌥I/J/C/U, ⌘⇧C)의 keydown만 감지.
  기본 동작을 막고 `auth/devtools_signal {signal, module}`을 한 번 보낸다. 계정 ID는 보내지 않는다.
  예외 여부는 `auth/devtools_policy`(10분 캐시)로 받아 예외 계정이면 막지 않는다. 폴링·debugger 루프 없음.
- 서버(`she-v24-auth`): 토큰으로 계정·세션 확인 → `she_v24_report_devtools`가 결정
  (예외 / 정책 꺼짐 / 기록만 / approved→blocked + 모든 세션 종료). 차단 시 Realtime `session_revoked`.
- 업무 API(`_shared/gateway.ts`) · `me` · `session_check` · 로그인: `she_v24_gateway_auth_net` /
  `she_v24_auth_context_net` / `she_v24_network_denial`로 IP 차단 목록과 국가 허용 목록 검사.
  IP는 `cf-connecting-ip`(Cloudflare가 덮어씀), 국가는 `cf-ipcountry`. 예외 계정은 항상 통과.
- 관리(최고관리자): 설정 → 🚫 보안 차단 관리. 정책, IP 차단, 이력, 복구/유지.

## 표
- `she_v24_security_policy`(1행), `she_v24_security_exempt`(계정 ID), `she_v24_security_incidents`, `she_v24_ip_blocks`.
- 모두 service_role 전용. 이벤트는 기존 `she_v24_security_events`에도 남는다.

## 적용 범위 밖
- she-v24-kosha-resources, she-v24-special-form, she-v24-data는 자체 인증을 쓰며 계정 차단은 적용되지만 IP/국가 검사는 없다.
- onepage-integrated.html은 `she-v24-index.js`를 쓰지 않아 단축키 감지가 없다(서버 차단은 적용).

## 시험
- `P="psql ..." bash qa/security-guard-setup.sh` → `qa/security-guard-db.sql`(43) → `qa/security-guard-edge.mjs`(48).
- 브라우저: `qa/devtools-guard-browser.mjs`, `qa/security-guard-admin-browser.mjs`.

## 긴급 복구
`UPDATE public.she_v24_security_policy SET devtools_guard=false, ip_guard=false WHERE singleton;`
되돌리기는 마이그레이션 파일 끝 주석 참고 (Edge 함수를 먼저 이전 버전으로).
