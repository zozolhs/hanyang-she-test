#!/usr/bin/env bash
# Builds an isolated test database for the 20261221 security guard: prod schema snapshot,
# auth context functions, three test accounts (owner super_admin, admin, worker), then the migration.
# Usage: P="psql -h HOST -U USER -d DB" bash qa/security-guard-setup.sh
set -euo pipefail
P=${P:?set P to a psql command}
$P -q -c "do \$\$begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
  if not exists(select 1 from pg_roles where rolname='authenticator') then create role authenticator; end if;
end\$\$; create schema if not exists extensions; create extension if not exists pgcrypto schema extensions;"
# The snapshot has a few statements that need Supabase-only schemas (auth, realtime); they are skipped.
$P -q -f perf-lab/prod-schema-20261217.sql >/dev/null 2>&1 || true
$P -q -v ON_ERROR_STOP=1 -f supabase/migrations/20261218_auth_context.sql >/dev/null
$P -q -v ON_ERROR_STOP=1 <<'SQL'
insert into she_settings(singleton) values(true) on conflict do nothing;
insert into she_v24_accounts(id,login_id,display_name,pwd_salt,pwd_hash,role,status,permissions) values
('00000000-0000-0000-0000-000000000001','owner','본인','s','h','super_admin','approved','{}'),
('00000000-0000-0000-0000-000000000002','user1','관리자','s','h','admin','approved','{"safety":true,"safety_write":true,"health":false,"health_write":false,"roster":true,"roster_write":false,"education":false,"education_write":false}'),
('00000000-0000-0000-0000-000000000003','user2','근로자','s','h','worker','approved','{"safety":false,"safety_write":false,"health":false,"health_write":false,"roster":false,"roster_write":false,"education":false,"education_write":false}')
on conflict do nothing;
insert into she_v24_sessions(id,account_id,refresh_hash,expires_at,last_activity_at) values
('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','h1',now()+interval '8h',now()),
('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','h2',now()+interval '8h',now()),
('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000003','h3',now()+interval '8h',now())
on conflict do nothing;
SQL
$P -q -v ON_ERROR_STOP=1 -f supabase/migrations/20261221_security_guard.sql
# The login handler reads the OTP policy (off by default) before it issues a session.
$P -q -v ON_ERROR_STOP=1 -f supabase/migrations/20261230_otp_login.sql
$P -q -v ON_ERROR_STOP=1 -f supabase/migrations/20261230_otp_policy_safe_update.sql
echo "security guard test database ready"
