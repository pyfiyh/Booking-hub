-- =====================================================================
-- MONITORING: visitor/login log, super-admin overview of users + audit,
-- and per-institution staff sign-in view.
-- Run once in the Supabase SQL Editor (safe to re-run). Also appended to schema.sql.
-- Privacy: stores no IP addresses. Visitor rows carry only a random session id,
-- the page path, a device type and (if signed in) the email. Kept 90 days.
-- =====================================================================

create table if not exists site_events (
  id         bigserial primary key,
  created_at timestamptz not null default now(),
  kind       text not null,           -- visit | login | signup
  org_id     uuid,
  user_email text,
  sid        text,
  path       text,
  device     text
);
create index if not exists site_events_time_idx on site_events (created_at desc);
create index if not exists site_events_org_idx  on site_events (org_id, created_at desc);
alter table site_events enable row level security;   -- no policies = private; read only via the functions below

create or replace function log_event(p_kind text, p_org_slug text, p_path text, p_sid text, p_device text)
returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_email text := nullif(jwt_email(), '');
begin
  if p_kind not in ('visit', 'login', 'signup') then return; end if;
  p_sid := left(coalesce(p_sid, ''), 40); p_path := left(coalesce(p_path, ''), 200);
  if p_org_slug is not null then select id into v_org from organizations where slug = left(p_org_slug, 80); end if;
  if exists (select 1 from site_events where sid = p_sid and kind = p_kind and coalesce(path, '') = p_path
             and coalesce(user_email, '') = coalesce(v_email, '') and created_at > now() - interval '20 minutes') then return; end if;
  insert into site_events (kind, org_id, user_email, sid, path, device)
  values (p_kind, v_org, v_email, p_sid, p_path, left(coalesce(p_device, ''), 20));
  if random() < 0.01 then delete from site_events where created_at < now() - interval '90 days'; end if;
end $$;

-- ---- platform (super-admin) ----
create or replace function platform_users()
returns table (email text, created_at timestamptz, last_sign_in_at timestamptz, confirmed boolean, roles text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_superadmin() then raise exception 'Not allowed'; end if;
  return query
  select u.email::text, u.created_at, u.last_sign_in_at, (u.email_confirmed_at is not null),
         nullif(concat_ws(', ',
           (select string_agg('owner of ' || o.name, ', ') from organizations o where o.owner_id = u.id),
           (select string_agg(s.role || ' at ' || o2.name, ', ') from staff s join organizations o2 on o2.id = s.org_id where lower(s.email) = lower(u.email)),
           case when exists (select 1 from platform_admins p where lower(p.email) = lower(u.email)) then 'platform admin' end), '')
  from auth.users u order by coalesce(u.last_sign_in_at, u.created_at) desc limit 500;
end $$;

create or replace function platform_events(p_limit int default 200)
returns table (created_at timestamptz, kind text, org_name text, user_email text, path text, device text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_superadmin() then raise exception 'Not allowed'; end if;
  return query
  select e.created_at, e.kind, o.name::text, e.user_email, e.path, e.device
  from site_events e left join organizations o on o.id = e.org_id
  order by e.created_at desc limit least(greatest(p_limit, 1), 500);
end $$;

create or replace function platform_audit(p_limit int default 200)
returns table (created_at timestamptz, org_name text, actor text, table_name text, action text, summary text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_superadmin() then raise exception 'Not allowed'; end if;
  return query
  select a.created_at, o.name::text, a.actor, a.table_name, a.action, a.summary
  from audit_log a left join organizations o on o.id = a.org_id
  order by a.created_at desc limit least(greatest(p_limit, 1), 500);
end $$;

-- latest bookings across every institution (no customer contact details)
create or replace function platform_bookings(p_limit int default 100)
returns table (created_at timestamptz, ref_code text, org_name text, service text, status text, source text, start_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_superadmin() then raise exception 'Not allowed'; end if;
  return query
  select b.created_at, b.ref_code::text, o.name::text, s.name::text, b.status::text, b.source::text, b.start_at
  from bookings b join organizations o on o.id = b.org_id left join services s on s.id = b.service_id
  order by b.created_at desc limit least(greatest(p_limit, 1), 300);
end $$;

-- notification delivery problems across the platform
create or replace function platform_notification_health()
returns table (status text, n bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_superadmin() then raise exception 'Not allowed'; end if;
  return query
  select case when x.sent_at is not null then 'sent' when x.error is not null and x.attempts >= 3 then 'failed' else 'waiting' end, count(*)
  from notifications x where x.created_at > now() - interval '7 days' group by 1;
end $$;

-- ---- institution admins ----
create or replace function org_staff_activity(p_org uuid)
returns table (email text, role text, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_org_owner(p_org) or is_superadmin()) then raise exception 'Not allowed'; end if;
  return query
  select u.email::text, 'admin'::text, u.last_sign_in_at from organizations o join auth.users u on u.id = o.owner_id where o.id = p_org
  union all
  select s.email, s.role, (select u.last_sign_in_at from auth.users u where lower(u.email) = lower(s.email) limit 1)
  from staff s where s.org_id = p_org
  order by 3 desc nulls last;
end $$;

create or replace function org_events(p_org uuid, p_limit int default 100)
returns table (created_at timestamptz, kind text, user_email text, path text, device text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_org_owner(p_org) or is_superadmin()) then raise exception 'Not allowed'; end if;
  return query
  select e.created_at, e.kind, e.user_email, e.path, e.device from site_events e
  where e.org_id = p_org order by e.created_at desc limit least(greatest(p_limit, 1), 300);
end $$;

grant execute on function log_event(text, text, text, text, text)  to anon, authenticated;
grant execute on function platform_users()                         to authenticated;
grant execute on function platform_events(int)                     to authenticated;
grant execute on function platform_audit(int)                      to authenticated;
grant execute on function platform_bookings(int)                   to authenticated;
grant execute on function platform_notification_health()           to authenticated;
grant execute on function org_staff_activity(uuid)                 to authenticated;
grant execute on function org_events(uuid, int)                    to authenticated;
