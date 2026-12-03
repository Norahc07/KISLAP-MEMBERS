-- Monthly volunteer leaderboard (admin-awarded points).
-- Run once in the Supabase SQL Editor AFTER supabase/staff-page-access.sql
-- (and after supabase/youth-profiling.sql, because this file re-defines save_staff_page_access
--  with the leaderboard keys included).
--
-- Grantable keys added here:
--   leaderboard_award        (add points)
--   leaderboard_edit_delete  (edit / delete entries)
-- Viewing the leaderboard is open to every signed-in user.

create table if not exists public.volunteer_points (
  id uuid primary key default gen_random_uuid(),
  member_no int not null references public.membership_tracker(member_no) on delete cascade,
  points int not null,
  category text not null default 'Other',
  reason text not null default '',
  awarded_on date not null default current_date,
  awarded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint volunteer_points_nonzero check (points <> 0 and points between -1000 and 1000),
  constraint volunteer_points_category check (category in ('Outreach', 'Event', 'Meeting', 'Service', 'Bonus', 'Other'))
);

create index if not exists volunteer_points_awarded_on_idx on public.volunteer_points (awarded_on desc);
create index if not exists volunteer_points_member_idx on public.volunteer_points (member_no);

alter table public.volunteer_points enable row level security;

drop policy if exists "Read volunteer points" on public.volunteer_points;
create policy "Read volunteer points" on public.volunteer_points
  for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Award volunteer points" on public.volunteer_points;
create policy "Award volunteer points" on public.volunteer_points
  for insert to authenticated
  with check (public.has_page_access('leaderboard_award'));

drop policy if exists "Edit volunteer points" on public.volunteer_points;
create policy "Edit volunteer points" on public.volunteer_points
  for update to authenticated
  using (public.has_page_access('leaderboard_edit_delete'))
  with check (public.has_page_access('leaderboard_edit_delete'));

drop policy if exists "Delete volunteer points" on public.volunteer_points;
create policy "Delete volunteer points" on public.volunteer_points
  for delete to authenticated
  using (public.has_page_access('leaderboard_edit_delete'));

revoke all on public.volunteer_points from anon;
grant select, insert, update, delete on public.volunteer_points to authenticated;

-- Stamp who awarded the entry.
create or replace function public.volunteer_points_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.awarded_by := auth.uid();
  end if;
  new.reason := btrim(coalesce(new.reason, ''));
  return new;
end;
$$;

drop trigger if exists volunteer_points_stamp on public.volunteer_points;
create trigger volunteer_points_stamp
  before insert or update on public.volunteer_points
  for each row execute function public.volunteer_points_stamp();

-- Monthly ranking. Ties share a rank.
create or replace function public.leaderboard_for_month(p_year int, p_month int)
returns table (
  rank int,
  member_no int,
  full_name text,
  total_points bigint,
  entries bigint,
  top_category text
)
language sql
stable
security definer
set search_path = public
as $$
  with scored as (
    select
      v.member_no,
      sum(v.points)::bigint as total_points,
      count(*)::bigint as entries,
      mode() within group (order by v.category) as top_category
    from public.volunteer_points v
    where auth.uid() is not null
      and v.awarded_on >= make_date(p_year, p_month, 1)
      and v.awarded_on < (make_date(p_year, p_month, 1) + interval '1 month')::date
    group by v.member_no
  )
  select
    (dense_rank() over (order by s.total_points desc))::int as rank,
    s.member_no,
    coalesce(nullif(btrim(t.full_name), ''), 'KISLAP-26-' || lpad(s.member_no::text, 3, '0')) as full_name,
    s.total_points,
    s.entries,
    s.top_category
  from scored s
  left join public.membership_tracker t on t.member_no = s.member_no
  order by s.total_points desc, s.member_no;
$$;

create or replace function public.leaderboard_all_time()
returns table (
  rank int,
  member_no int,
  full_name text,
  total_points bigint,
  entries bigint,
  top_category text
)
language sql
stable
security definer
set search_path = public
as $$
  with scored as (
    select
      v.member_no,
      sum(v.points)::bigint as total_points,
      count(*)::bigint as entries,
      mode() within group (order by v.category) as top_category
    from public.volunteer_points v
    where auth.uid() is not null
    group by v.member_no
  )
  select
    (dense_rank() over (order by s.total_points desc))::int as rank,
    s.member_no,
    coalesce(nullif(btrim(t.full_name), ''), 'KISLAP-26-' || lpad(s.member_no::text, 3, '0')) as full_name,
    s.total_points,
    s.entries,
    s.top_category
  from scored s
  left join public.membership_tracker t on t.member_no = s.member_no
  order by s.total_points desc, s.member_no;
$$;

grant execute on function public.leaderboard_for_month(int, int) to authenticated;
grant execute on function public.leaderboard_all_time() to authenticated;
revoke all on function public.leaderboard_for_month(int, int) from anon;
revoke all on function public.leaderboard_all_time() from anon;

-- Extend allowed staff permission keys with the leaderboard actions.
create or replace function public.save_staff_page_access(p_member_no int, p_pages text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pages text[] := coalesce(p_pages, '{}');
  v_allowed text[] := array[
    'documents', 'documents_create', 'documents_update', 'documents_delete',
    'registrations', 'registrations_edit', 'registrations_review',
    'members', 'members_create', 'members_update', 'members_delete',
    'assign', 'assign_write',
    'tracker', 'tracker_write',
    'users', 'audit',
    'youth_profiling', 'youth_profiling_create', 'youth_profiling_update', 'youth_profiling_delete',
    'leaderboard', 'leaderboard_award', 'leaderboard_edit_delete',
    'agents', 'agents_run'
  ];
  v_name text;
begin
  if not public.is_admin() then
    raise exception 'Only the admin can change page access.';
  end if;
  if p_member_no is null or p_member_no < 1 then
    raise exception 'Choose a member.';
  end if;
  if not exists (select 1 from public.membership_tracker where member_no = p_member_no) then
    raise exception 'That membership ID was not found.';
  end if;
  if exists (
    select 1 from unnest(v_pages) page where page is null or page <> all(v_allowed)
  ) then
    raise exception 'Choose only allowed admin pages and actions.';
  end if;

  select full_name into v_name from public.membership_tracker where member_no = p_member_no;

  if cardinality(v_pages) = 0 then
    delete from public.staff_page_access where member_no = p_member_no;
    update public.app_settings
    set tracker_member_nos = array_remove(tracker_member_nos, p_member_no),
        updated_at = now()
    where id = 1;
    perform public.log_audit(
      'staff_page_access',
      'Removed admin page access for ' || coalesce(nullif(btrim(v_name), ''), 'member ' || p_member_no::text),
      jsonb_build_object('member_no', p_member_no, 'pages', '[]'::jsonb)
    );
    return;
  end if;

  insert into public.staff_page_access (member_no, pages, updated_at, updated_by)
  values (p_member_no, v_pages, now(), auth.uid())
  on conflict (member_no) do update
  set pages = excluded.pages,
      updated_at = now(),
      updated_by = auth.uid();

  if 'tracker' = any(v_pages) then
    update public.app_settings
    set tracker_member_nos = (
          select array_agg(distinct n order by n)
          from unnest(tracker_member_nos || p_member_no) as n
        ),
        updated_at = now()
    where id = 1;
  else
    update public.app_settings
    set tracker_member_nos = array_remove(tracker_member_nos, p_member_no),
        updated_at = now()
    where id = 1;
  end if;

  perform public.log_audit(
    'staff_page_access',
    'Updated admin page access for ' || coalesce(nullif(btrim(v_name), ''), 'member ' || p_member_no::text),
    jsonb_build_object('member_no', p_member_no, 'pages', to_jsonb(v_pages))
  );
end;
$$;

grant execute on function public.save_staff_page_access(int, text[]) to authenticated;
