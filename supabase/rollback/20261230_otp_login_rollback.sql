-- Undo 20261230_otp_login.sql. Redeploy the previous she-v24-auth first: the new one refuses logins when these functions are missing.
-- Removes every OTP registration. Accounts, passwords and business data are untouched. OTP rows in the security log are kept, so the
-- event type list keeps the otp_* names.
begin;
do $$declare f text;begin
 for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'she\_v24\_otp\_%' loop execute 'drop function '||f;end loop;
end$$;
drop table if exists public.she_v24_otp_devices, public.she_v24_otp_backup, public.she_v24_otp, public.she_v24_otp_policy;
commit;
