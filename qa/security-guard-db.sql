-- Local PG test for 20261221_security_guard.sql. Run against a lab DB with prod schema
-- and three accounts: 0..1 owner(super_admin, exempt), 0..2 admin, 0..3 worker, one session each.
\set ON_ERROR_STOP 1
\set o '\'00000000-0000-0000-0000-000000000001\''
\set a '\'00000000-0000-0000-0000-000000000002\''
\set w '\'00000000-0000-0000-0000-000000000003\''
CREATE TEMP TABLE r(name text, ok boolean);
-- 1 owner exempt
INSERT INTO r SELECT 'owner exempt', she_v24_report_devtools(:o,'10000000-0000-0000-0000-000000000001','f12','high','index.html','1.2.3.4','KR')->>'status'='exempt';
-- 2 forged session (worker's session with admin id) refused
INSERT INTO r SELECT 'forged session refused', she_v24_report_devtools(:a,'10000000-0000-0000-0000-000000000003','f12','high','index.html','1.2.3.4','KR')->>'status'='invalid_session';
-- 3 low confidence only records, twice -> one row count 2
INSERT INTO r SELECT 'low records', she_v24_report_devtools(:a,'10000000-0000-0000-0000-000000000002','size_gap','low','roster.html','1.2.3.4','KR')->>'status'='recorded';
SELECT she_v24_report_devtools(:a,'10000000-0000-0000-0000-000000000002','size_gap','low','roster.html','1.2.3.4','KR');
INSERT INTO r SELECT 'low dedup', (SELECT detect_count FROM she_v24_security_incidents WHERE kind='devtools_suspect' AND account_id=:a)=2;
INSERT INTO r SELECT 'still approved after low', (SELECT status FROM she_v24_accounts WHERE id=:a)='approved';
-- 4 high blocks, perms untouched, sessions revoked, gateway 403
CREATE TEMP TABLE before AS SELECT role,permissions FROM she_v24_accounts WHERE id=:a;
INSERT INTO r SELECT 'high blocks', she_v24_report_devtools(:a,'10000000-0000-0000-0000-000000000002','ctrl_shift_i','high','roster.html','1.2.3.4','KR')->>'status'='blocked';
INSERT INTO r SELECT 'status blocked', (SELECT status FROM she_v24_accounts WHERE id=:a)='blocked';
INSERT INTO r SELECT 'sessions revoked', NOT EXISTS(SELECT 1 FROM she_v24_sessions WHERE account_id=:a AND revoked_at IS NULL);
INSERT INTO r SELECT 'old token rejected', (she_v24_gateway_auth_net('h2','1.2.3.4','KR')->>'code')::int=401;
INSERT INTO r SELECT 'repeat no new row', she_v24_report_devtools(:a,'10000000-0000-0000-0000-000000000002','f12','high','roster.html','1.2.3.4','KR')->>'status'='forbidden';
INSERT INTO r SELECT 'one block row', (SELECT count(*) FROM she_v24_security_incidents WHERE kind='devtools_block')=1;
INSERT INTO r SELECT 'event logged', EXISTS(SELECT 1 FROM she_v24_security_events WHERE event_type='devtools_auto_block' AND target_id=:a);
-- 5 review: non-super cannot, keep then restore, perms preserved
INSERT INTO r SELECT 'worker cannot review', (she_v24_security_review(:w,(SELECT id FROM she_v24_security_incidents WHERE kind='devtools_block'),'restore')->>'code')::int=403;
INSERT INTO r SELECT 'keep', (she_v24_security_review(:o,(SELECT id FROM she_v24_security_incidents WHERE kind='devtools_block'),'keep')->>'code')::int=200;
INSERT INTO r SELECT 'kept blocked', (SELECT status FROM she_v24_accounts WHERE id=:a)='blocked';
INSERT INTO r SELECT 'restore', (she_v24_security_review(:o,(SELECT id FROM she_v24_security_incidents WHERE kind='devtools_block'),'restore')->>'code')::int=200;
INSERT INTO r SELECT 'restored approved', (SELECT status FROM she_v24_accounts WHERE id=:a)='approved';
INSERT INTO r SELECT 'perms preserved', (SELECT row(role,permissions)::text FROM she_v24_accounts WHERE id=:a)=(SELECT row(role,permissions)::text FROM before);
INSERT INTO r SELECT 'restore twice 409', (she_v24_security_review(:o,(SELECT id FROM she_v24_security_incidents WHERE kind='devtools_block'),'restore')->>'code')::int=409;
-- 6 policy record mode / disabled
SELECT she_v24_set_security_policy(:o,true,'record',true,'{}','KR');
INSERT INTO r SELECT 'record mode no block', she_v24_report_devtools(:w,'10000000-0000-0000-0000-000000000003','f12','high','index.html',NULL,NULL)->>'status'='recorded' AND (SELECT status FROM she_v24_accounts WHERE id=:w)='approved';
SELECT she_v24_set_security_policy(:o,false,'block',true,'{}','KR');
INSERT INTO r SELECT 'disabled', she_v24_report_devtools(:w,'10000000-0000-0000-0000-000000000003','f12','high','index.html',NULL,NULL)->>'status'='disabled';
INSERT INTO r SELECT 'non-super policy 403', (she_v24_set_security_policy(:w,true,'block',true,'{}','KR')->>'code')::int=403;
SELECT she_v24_set_security_policy(:o,true,'block',true,'{}','KR');
-- 7 IP blocks
INSERT INTO r SELECT 'too broad', she_v24_ip_block_add(:o,'10.0.0.0/8','x',NULL,'1.1.1.1')->>'reason'='too_broad';
INSERT INTO r SELECT 'self ip', she_v24_ip_block_add(:o,'1.1.1.0/24','x',NULL,'1.1.1.1')->>'reason'='self_ip';
INSERT INTO r SELECT 'garbage', (she_v24_ip_block_add(:o,'1.2.3.4; drop','x',NULL,'1.1.1.1')->>'code')::int=400;
INSERT INTO r SELECT 'add', (she_v24_ip_block_add(:o,'5.6.7.0/24','test',60,'1.1.1.1')->>'code')::int=200;
INSERT INTO r SELECT 'blocked ip 403', she_v24_gateway_auth_net('h3','5.6.7.8','KR')->>'network'='true';
INSERT INTO r SELECT 'other ip ok', (she_v24_gateway_auth_net('h3','5.6.8.8','KR')->>'code')::int=200;
INSERT INTO r SELECT 'owner bypass ip', (she_v24_gateway_auth_net('h1','5.6.7.8','KR')->>'code')::int=200;
INSERT INTO r SELECT 'auth ctx ip 403', she_v24_auth_context_net('h3','5.6.7.8','KR')->>'network'='true';
INSERT INTO r SELECT 'bad ip string tolerated', (she_v24_gateway_auth_net('h3','not-an-ip','KR')->>'code')::int=200;
INSERT INTO r SELECT 'remove', (she_v24_ip_block_remove(:o,(SELECT max(id) FROM she_v24_ip_blocks))->>'code')::int=200;
INSERT INTO r SELECT 'after remove ok', (she_v24_gateway_auth_net('h3','5.6.7.8','KR')->>'code')::int=200;
-- 8 country
INSERT INTO r SELECT 'self country refused', she_v24_set_security_policy(:w,true,'block',true,'{KR}','US')->>'code'='403';
SELECT she_v24_set_security_policy(:o,true,'block',true,'{KR}','US');
INSERT INTO r SELECT 'US denied', she_v24_gateway_auth_net('h3','8.8.8.8','US')->>'network'='true';
INSERT INTO r SELECT 'KR ok', (she_v24_gateway_auth_net('h3','8.8.8.8','KR')->>'code')::int=200;
INSERT INTO r SELECT 'unknown XX ok', (she_v24_gateway_auth_net('h3','8.8.8.8','XX')->>'code')::int=200;
INSERT INTO r SELECT 'owner abroad ok', (she_v24_gateway_auth_net('h1','8.8.8.8','US')->>'code')::int=200;
INSERT INTO r SELECT 'no token still 401', (she_v24_gateway_auth_net('nope','8.8.8.8','US')->>'code')::int=401;
SELECT she_v24_record_network_denial(:w,'8.8.8.8','US','country_blocked','index.html');
SELECT she_v24_record_network_denial(:w,'8.8.8.8','US','country_blocked','index.html');
INSERT INTO r SELECT 'denial dedup', (SELECT detect_count FROM she_v24_security_incidents WHERE kind='network_denied')=2;
SELECT she_v24_set_security_policy(:o,true,'block',true,'{}','KR');
-- 9 overview + grants
INSERT INTO r SELECT 'overview', jsonb_array_length(she_v24_security_overview()->'incidents')>=3;
INSERT INTO r SELECT 'anon no exec', NOT has_function_privilege('anon','public.she_v24_report_devtools(uuid,uuid,text,text,text,text,text)','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.she_v24_security_overview()','EXECUTE')
  AND has_function_privilege('service_role','public.she_v24_gateway_auth_net(text,text,text)','EXECUTE');
INSERT INTO r SELECT 'anon no table', NOT has_table_privilege('authenticated','public.she_v24_security_incidents','SELECT');
SELECT name, ok FROM r WHERE NOT ok;
SELECT count(*) FILTER (WHERE ok) passed, count(*) total FROM r;
