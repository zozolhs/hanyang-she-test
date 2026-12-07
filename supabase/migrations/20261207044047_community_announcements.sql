alter table public.she_v24_community_posts drop constraint she_v24_community_posts_board_check, drop constraint she_v24_community_posts_check;
alter table public.she_v24_community_posts add constraint she_v24_community_posts_board_check check(board in ('suggestions','communication','announcements')), add constraint she_v24_community_posts_check check((board='suggestions' and category in ('안전·보건 개선','업무 개선','시스템 개선','기타')) or (board='communication' and category in ('정보 공유','질문','업무 소통','기타')) or (board='announcements' and category='공지사항'));
create function public.she_v24_announcement_topics(p_actor uuid,p_post uuid) returns table(topic text) language sql stable security invoker set search_path='' as $$
select distinct she_realtime_private.topic_for_hash(s.refresh_hash) from public.she_v24_sessions s join public.she_v24_accounts a on a.id=s.account_id
where a.status='approved' and a.id<>p_actor and s.revoked_at is null and s.expires_at>now() and s.last_activity_at>now()-interval '1 hour' and s.last_presence_at>now()-interval '4 minutes'
and exists(select 1 from public.she_v24_community_posts p join public.she_v24_accounts actor on actor.id=p.author_id where p.id=p_post and p.board='announcements' and p.author_id=p_actor and p.deleted_at is null and actor.status='approved' and actor.role in ('admin','super_admin'));
$$;
revoke all on function public.she_v24_announcement_topics(uuid,uuid) from public,anon,authenticated;
grant execute on function public.she_v24_announcement_topics(uuid,uuid) to service_role;
