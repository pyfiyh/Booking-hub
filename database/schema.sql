-- =====================================================================
-- Booking Hub v2 - Supabase schema.  Safe to re-run (idempotent).
-- Run this whole file in: Supabase Dashboard > SQL Editor > New query
-- =====================================================================

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------
-- 1. CORE TABLES
-- ---------------------------------------------------------------------

create table if not exists organizations (
  id         uuid primary key default gen_random_uuid(),
  slug       text unique not null,
  name       text not null,
  type       text not null default 'clinic',
  tagline    text,
  accent     text not null default '#4f46e5',
  timezone   text not null default 'UTC',
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists services (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  name         text not null,
  description  text,
  duration_min int  not null default 30 check (duration_min between 5 and 480),
  price        numeric(10,2),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists providers (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  name        text not null,
  title       text,
  service_ids uuid[] not null default '{}',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists availability (
  id          uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  weekday     smallint not null check (weekday between 0 and 6),
  start_time  time not null,
  end_time    time not null check (end_time > start_time)
);

create table if not exists bookings (
  id             uuid primary key default gen_random_uuid(),
  ref_code       text unique not null default upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8)),
  org_id         uuid not null references organizations(id) on delete cascade,
  provider_id    uuid not null references providers(id) on delete cascade,
  service_id     uuid not null references services(id) on delete restrict,
  start_at       timestamptz not null,
  end_at         timestamptz not null check (end_at > start_at),
  customer_name  text not null,
  customer_email text not null,
  customer_phone text,
  notes          text,
  status         text not null default 'pending'
                 check (status in ('pending','confirmed','in_service','completed','cancelled','no_show')),
  created_at     timestamptz not null default now()
);

create table if not exists waitlist (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  provider_id    uuid not null references providers(id) on delete cascade,
  service_id     uuid not null references services(id) on delete cascade,
  want_date      date not null,
  customer_name  text not null,
  customer_email text not null,
  notified_at    timestamptz,
  created_at     timestamptz not null default now()
);

create table if not exists app_settings (key text primary key, value text);

-- ---------------------------------------------------------------------
-- 2. v2 COLUMNS AND NEW TABLES
-- ---------------------------------------------------------------------

alter table organizations
  add column if not exists status text not null default 'approved' check (status in ('pending','approved','suspended')),
  add column if not exists verified boolean not null default false,
  add column if not exists plan text not null default 'free',
  add column if not exists plan_expires_at timestamptz,
  add column if not exists logo_url text,
  add column if not exists about text,
  add column if not exists faq text,
  add column if not exists phone text,
  add column if not exists address text,
  add column if not exists custom_fields jsonb not null default '[]'::jsonb,
  add column if not exists paystack_subaccount text,
  add column if not exists currency text not null default 'GHS';

create table if not exists branches (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations(id) on delete cascade,
  name       text not null,
  address    text,
  phone      text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists departments (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations(id) on delete cascade,
  branch_id  uuid references branches(id) on delete set null,
  name       text not null,
  created_at timestamptz not null default now()
);

alter table providers
  add column if not exists branch_id     uuid references branches(id)     on delete set null,
  add column if not exists department_id uuid references departments(id) on delete set null;

alter table services
  add column if not exists department_id  uuid references departments(id) on delete set null,
  add column if not exists payment_mode   text not null default 'none' check (payment_mode in ('none','deposit','full')),
  add column if not exists deposit_amount numeric(10,2);

alter table bookings
  add column if not exists source           text not null default 'online' check (source in ('online','walk_in')),
  add column if not exists checked_in_at    timestamptz,
  add column if not exists queue_no         int,
  add column if not exists queue_date       date,
  add column if not exists called_at        timestamptz,
  add column if not exists finished_at      timestamptz,
  add column if not exists answers          jsonb not null default '{}'::jsonb,
  add column if not exists customer_user_id uuid references auth.users(id) on delete set null,
  add column if not exists amount_due       numeric(10,2) not null default 0,
  add column if not exists amount_paid      numeric(10,2) not null default 0,
  add column if not exists payment_status   text not null default 'none' check (payment_status in ('none','unpaid','paid','refunded')),
  add column if not exists pay_by           timestamptz,
  add column if not exists notify_phone     boolean not null default false;

-- status list now includes 'in_service'; online bookings can never overlap per provider
alter table bookings drop constraint if exists bookings_status_check;
alter table bookings add  constraint bookings_status_check
  check (status in ('pending','confirmed','in_service','completed','cancelled','no_show'));

alter table bookings drop constraint if exists no_double_booking;
alter table bookings add  constraint no_double_booking exclude using gist (
  provider_id with =,
  tstzrange(start_at, end_at) with &&
) where (status in ('pending','confirmed','in_service') and source = 'online');

create index if not exists bookings_org_start_idx on bookings (org_id, start_at);
create index if not exists bookings_queue_idx     on bookings (provider_id, queue_date, queue_no);
create index if not exists bookings_user_idx      on bookings (customer_user_id);
create index if not exists services_org_idx       on services (org_id);
create index if not exists providers_org_idx      on providers (org_id);
create unique index if not exists waitlist_once on waitlist (provider_id, want_date, customer_email) where notified_at is null;

create table if not exists staff (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  email       text not null,
  role        text not null check (role in ('admin','receptionist','provider')),
  provider_id uuid references providers(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (org_id, email)
);

create table if not exists platform_admins (email text primary key);

create table if not exists reviews (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  booking_id  uuid unique references bookings(id) on delete set null,
  rating      smallint not null check (rating between 1 and 5),
  comment     text,
  author_name text,
  hidden      boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists reports (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  reason         text not null,
  details        text,
  reporter_email text,
  status         text not null default 'open' check (status in ('open','resolved')),
  created_at     timestamptz not null default now()
);

create table if not exists favorites (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  org_id     uuid not null references organizations(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, org_id)
);

create table if not exists payments (
  id         uuid primary key default gen_random_uuid(),
  booking_id uuid references bookings(id) on delete set null,
  org_id     uuid not null references organizations(id) on delete cascade,
  reference  text unique not null,
  amount     numeric(10,2) not null,
  currency   text not null default 'GHS',
  status     text not null,                -- success | needs_refund | mismatch
  channel    text,
  raw        jsonb,
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id            uuid primary key default gen_random_uuid(),
  booking_id    uuid references bookings(id) on delete cascade,
  org_id        uuid not null references organizations(id) on delete cascade,
  kind          text not null,
  to_email      text not null,
  to_phone      text,
  subject       text not null,
  body          text not null,
  short_body    text,
  channels_sent text[] not null default '{}',
  send_after    timestamptz not null default now(),
  sent_at       timestamptz,
  attempts      int not null default 0,
  error         text,
  created_at    timestamptz not null default now()
);
alter table notifications add column if not exists to_phone text;
alter table notifications add column if not exists short_body text;
alter table notifications add column if not exists channels_sent text[] not null default '{}';
create unique index if not exists notif_reminder_once on notifications (booking_id, kind) where kind like 'reminder%';
create index if not exists notif_pending_idx on notifications (send_after) where sent_at is null;

create table if not exists audit_log (
  id         bigserial primary key,
  org_id     uuid,
  actor      text,
  table_name text,
  action     text,
  row_id     text,
  summary    text,
  created_at timestamptz not null default now()
);
create index if not exists audit_org_idx on audit_log (org_id, created_at desc);

create table if not exists assistant_usage (
  org_id uuid not null references organizations(id) on delete cascade,
  day    date not null default current_date,
  count  int  not null default 0,
  primary key (org_id, day)
);

insert into app_settings values
  ('site_url', 'https://YOUR-SITE-URL'),   -- << change to where you host index.html
  ('missed_grace_minutes', '60'),
  ('unpaid_hold_minutes', '15'),
  ('require_approval', 'false')            -- 'true' = new organisations wait for super-admin approval
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- 3. HELPER FUNCTIONS (used by security rules)
-- ---------------------------------------------------------------------

create or replace function jwt_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function is_superadmin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where lower(email) = jwt_email());
$$;

-- 'admin' (owner or invited admin), 'receptionist', 'provider' or null
create or replace function staff_role(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from organizations where id = p_org and owner_id = auth.uid()) then 'admin'
    else (select s.role from staff s where s.org_id = p_org and lower(s.email) = jwt_email() limit 1)
  end;
$$;

-- kept under the old name: "is an admin of this organisation"
create or replace function is_org_owner(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(staff_role(p_org) = 'admin', false);
$$;

create or replace function can_see_booking(p_org uuid, p_provider uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case staff_role(p_org)
    when 'admin' then true
    when 'receptionist' then true
    when 'provider' then exists (
      select 1 from staff s
      where s.org_id = p_org and lower(s.email) = jwt_email() and s.provider_id = p_provider)
    else false end;
$$;

create or replace function org_today(p_org uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce(
    (select o.timezone from organizations o
      where o.id = p_org and exists (select 1 from pg_timezone_names n where n.name = o.timezone)),
    'UTC'))::date;
$$;

create or replace function norm_phone(p text) returns text
language sql immutable as $$
  select nullif(case
    when d ~ '^233[0-9]{9}$' then d
    when d ~ '^0[0-9]{9}$'   then '233' || substr(d, 2)
    else d end, '')
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x;
$$;

-- what organisations does the signed-in user work for, and as what?
create or replace function my_membership()
returns table (org_id uuid, role text, provider_id uuid)
language sql stable security definer set search_path = public as $$
  select o.id, 'admin'::text, null::uuid from organizations o where o.owner_id = auth.uid()
  union all
  select s.org_id, s.role, s.provider_id from staff s where lower(s.email) = jwt_email();
$$;

-- ---------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------

alter table organizations    enable row level security;
alter table services         enable row level security;
alter table providers        enable row level security;
alter table availability     enable row level security;
alter table bookings         enable row level security;
alter table waitlist         enable row level security;
alter table branches         enable row level security;
alter table departments      enable row level security;
alter table staff            enable row level security;
alter table platform_admins  enable row level security;   -- no policies = private
alter table reviews          enable row level security;
alter table reports          enable row level security;
alter table favorites        enable row level security;
alter table payments         enable row level security;
alter table notifications    enable row level security;
alter table audit_log        enable row level security;
alter table app_settings     enable row level security;   -- no policies = private
alter table assistant_usage  enable row level security;   -- no policies = private

-- organizations: public sees approved ones; staff and super-admin see theirs
drop policy if exists org_read on organizations;
drop policy if exists org_insert on organizations;
drop policy if exists org_update on organizations;
drop policy if exists org_delete on organizations;
drop policy if exists org_super_update on organizations;
create policy org_read   on organizations for select
  using (status = 'approved' or staff_role(id) is not null or is_superadmin());
create policy org_insert on organizations for insert to authenticated with check (owner_id = auth.uid());
create policy org_update on organizations for update to authenticated using (is_org_owner(id));
create policy org_super_update on organizations for update to authenticated using (is_superadmin());
create policy org_delete on organizations for delete to authenticated using (owner_id = auth.uid());

-- services / providers / availability / branches / departments: public read, admin write
drop policy if exists services_read  on services;
drop policy if exists services_write on services;
create policy services_read  on services for select using (true);
create policy services_write on services for all to authenticated
  using (is_org_owner(org_id)) with check (is_org_owner(org_id));

drop policy if exists providers_read  on providers;
drop policy if exists providers_write on providers;
create policy providers_read  on providers for select using (true);
create policy providers_write on providers for all to authenticated
  using (is_org_owner(org_id)) with check (is_org_owner(org_id));

drop policy if exists avail_read  on availability;
drop policy if exists avail_write on availability;
create policy avail_read  on availability for select using (true);
create policy avail_write on availability for all to authenticated
  using (exists (select 1 from providers p where p.id = provider_id and is_org_owner(p.org_id)))
  with check (exists (select 1 from providers p where p.id = provider_id and is_org_owner(p.org_id)));

drop policy if exists branches_read  on branches;
drop policy if exists branches_write on branches;
create policy branches_read  on branches for select using (true);
create policy branches_write on branches for all to authenticated
  using (is_org_owner(org_id)) with check (is_org_owner(org_id));

drop policy if exists departments_read  on departments;
drop policy if exists departments_write on departments;
create policy departments_read  on departments for select using (true);
create policy departments_write on departments for all to authenticated
  using (is_org_owner(org_id)) with check (is_org_owner(org_id));

-- staff: admins manage
drop policy if exists staff_admin on staff;
create policy staff_admin on staff for all to authenticated
  using (is_org_owner(org_id)) with check (is_org_owner(org_id));

-- bookings: admin + receptionist see all; a provider sees only their own; customers see their own
drop policy if exists bookings_owner_read   on bookings;
drop policy if exists bookings_owner_update on bookings;
drop policy if exists bookings_owner_delete on bookings;
drop policy if exists bookings_staff_read   on bookings;
drop policy if exists bookings_staff_update on bookings;
drop policy if exists bookings_admin_delete on bookings;
drop policy if exists bookings_customer_read on bookings;
create policy bookings_staff_read   on bookings for select to authenticated using (can_see_booking(org_id, provider_id));
create policy bookings_customer_read on bookings for select to authenticated using (customer_user_id = auth.uid());
create policy bookings_staff_update on bookings for update to authenticated
  using (can_see_booking(org_id, provider_id)) with check (can_see_booking(org_id, provider_id));
create policy bookings_admin_delete on bookings for delete to authenticated using (is_org_owner(org_id));

-- waitlist, notifications, audit, payments: admins read
drop policy if exists waitlist_owner_read   on waitlist;
drop policy if exists waitlist_owner_delete on waitlist;
create policy waitlist_owner_read   on waitlist for select to authenticated using (staff_role(org_id) in ('admin','receptionist'));
create policy waitlist_owner_delete on waitlist for delete to authenticated using (staff_role(org_id) in ('admin','receptionist'));

drop policy if exists notif_owner_read on notifications;
create policy notif_owner_read on notifications for select to authenticated using (is_org_owner(org_id));

drop policy if exists audit_admin_read on audit_log;
create policy audit_admin_read on audit_log for select to authenticated using (is_org_owner(org_id));

drop policy if exists payments_admin_read on payments;
create policy payments_admin_read on payments for select to authenticated using (is_org_owner(org_id));

-- reviews: public reads visible ones; only the platform moderates
drop policy if exists reviews_read   on reviews;
drop policy if exists reviews_super  on reviews;
create policy reviews_read  on reviews for select using (not hidden or is_org_owner(org_id) or is_superadmin());
create policy reviews_super on reviews for update to authenticated using (is_superadmin()) with check (is_superadmin());

-- reports: only the platform reads
drop policy if exists reports_super_read   on reports;
drop policy if exists reports_super_update on reports;
create policy reports_super_read   on reports for select to authenticated using (is_superadmin());
create policy reports_super_update on reports for update to authenticated using (is_superadmin());

-- favorites: your own
drop policy if exists favorites_own on favorites;
create policy favorites_own on favorites for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- 5. TRIGGERS THAT PROTECT DATA
-- ---------------------------------------------------------------------

-- Owners can't verify / approve / upgrade themselves; only the platform can.
create or replace function org_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.verified := false;
    new.plan := 'free';
    new.plan_expires_at := null;
    new.status := case when coalesce((select value from app_settings where key = 'require_approval'), 'false') = 'true'
                       then 'pending' else 'approved' end;
  elsif not is_superadmin() then
    new.verified := old.verified;
    new.status := old.status;
    new.plan := old.plan;
    new.plan_expires_at := old.plan_expires_at;
    new.owner_id := old.owner_id;
  end if;
  return new;
end $$;
drop trigger if exists org_guard_trg on organizations;
create trigger org_guard_trg before insert or update on organizations
  for each row execute function org_guard();

-- Queue numbers (per organisation, per local day, in order of arrival) + finish time
create or replace function bookings_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.checked_in_at is not null and new.queue_no is null then
    perform pg_advisory_xact_lock(hashtext('queue:' || new.org_id::text));
    new.queue_date := org_today(new.org_id);
    select coalesce(max(x.queue_no), 0) + 1 into new.queue_no
      from bookings x where x.org_id = new.org_id and x.queue_date = new.queue_date;
  end if;
  if tg_op = 'UPDATE' and old.status = 'in_service' and new.status <> 'in_service' and new.finished_at is null then
    new.finished_at := now();
  end if;
  return new;
end $$;
drop trigger if exists bookings_before_trg on bookings;
create trigger bookings_before_trg before insert or update on bookings
  for each row execute function bookings_before();

-- Audit log: who changed what
create or replace function audit_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_row jsonb; v_org uuid; v_sum text; v_actor text;
begin
  begin
    v_row := case tg_op when 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
    v_org := coalesce((v_row ->> 'org_id')::uuid, case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid end);
    v_actor := case when jwt_email() <> '' then jwt_email() else 'customer/system' end;
    if tg_op = 'UPDATE' then
      select string_agg(n.key || ': ' || coalesce(o.value #>> '{}', '-') || ' -> ' || coalesce(n.value #>> '{}', '-'), ', ')
        into v_sum
        from jsonb_each(to_jsonb(new)) n
        left join jsonb_each(to_jsonb(old)) o on o.key = n.key
       where n.value is distinct from o.value;
      if v_sum is null then return new; end if;
    else
      v_sum := coalesce(v_row ->> 'name', v_row ->> 'customer_name', v_row ->> 'email', '');
    end if;
    insert into audit_log (org_id, actor, table_name, action, row_id, summary)
    values (v_org, v_actor, tg_table_name, lower(tg_op), v_row ->> 'id', left(v_sum, 400));
  exception when others then null;
  end;
  return case tg_op when 'DELETE' then old else new end;
end $$;

do $$ declare t text; begin
  foreach t in array array['bookings','services','providers','staff','organizations','branches','departments'] loop
    execute format('drop trigger if exists audit_%1$s_trg on %1$s', t);
    execute format('create trigger audit_%1$s_trg after insert or update or delete on %1$s for each row execute function audit_trg()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 6. NOTIFICATIONS (email outbox; the Edge Function also sends SMS/WhatsApp)
-- ---------------------------------------------------------------------

create or replace function queue_notification(b bookings, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_site text; o organizations; v_svc text; v_prov text; v_base text; v_link text; v_ticket text;
  v_when text; v_subj text; v_body text; v_to text; v_tz text; v_phone text; v_short text; v_em text;
begin
  select value into v_site from app_settings where key = 'site_url';
  select * into o from organizations where id = b.org_id;
  select name into v_svc  from services  where id = b.service_id;
  select name into v_prov from providers where id = b.provider_id;
  v_tz := case when exists (select 1 from pg_timezone_names where name = o.timezone) then o.timezone else 'UTC' end;
  v_when := to_char(b.start_at at time zone v_tz, 'Dy DD Mon YYYY "at" HH24:MI') || ' (' || v_tz || ')';
  v_em := replace(b.customer_email, '+', '%2B');
  v_base := rtrim(coalesce(v_site, ''), '/') || '/?org=' || o.slug;
  v_link := v_base || '&manage=' || b.ref_code || '&email=' || v_em;
  v_ticket := v_base || '&ticket=' || b.ref_code || '&email=' || v_em;
  v_to := b.customer_email;
  v_phone := case when b.notify_phone and p_kind <> 'staff_new' then norm_phone(b.customer_phone) end;

  if p_kind = 'confirmation' then
    v_subj := 'Booking received: ' || v_svc || ' (' || b.ref_code || ')';
    v_body := 'Hi ' || b.customer_name || E',\n\nWe received your booking at ' || o.name || E'.\n\n' ||
              v_svc || ' with ' || v_prov || E'\n' || v_when || E'\nReference: ' || b.ref_code ||
              E'\n\nYour digital ticket (QR code and live queue position):\n' || v_ticket ||
              E'\n\nNeed to change it? Reschedule or cancel here:\n' || v_link;
  elsif p_kind = 'confirmed' then
    v_subj := 'Confirmed: ' || v_svc || ' on ' || v_when;
    v_body := 'Hi ' || b.customer_name || E',\n\nYour booking at ' || o.name || ' is confirmed.' ||
              E'\n\n' || v_svc || ' with ' || v_prov || E'\n' || v_when ||
              E'\n\nDigital ticket: ' || v_ticket || E'\nManage it: ' || v_link;
  elsif p_kind in ('reminder_24h', 'reminder_2h') then
    v_subj := 'Reminder: ' || v_svc || ' ' || case when p_kind = 'reminder_24h' then 'tomorrow' else 'soon' end;
    v_body := 'Hi ' || b.customer_name || E',\n\nA reminder of your booking at ' || o.name || E'.\n\n' ||
              v_svc || ' with ' || v_prov || E'\n' || v_when ||
              E'\n\nOn arrival, tap "I''m here" on your ticket to join the queue:\n' || v_ticket ||
              E'\n\nCan''t make it? Pick a new time here:\n' || v_link;
  elsif p_kind = 'missed' then
    v_subj := 'We missed you at ' || o.name || ' - rebook in one tap';
    v_body := 'Hi ' || b.customer_name || E',\n\nIt looks like you could not make your ' || v_svc ||
              ' appointment on ' || v_when || E'.\n\nNo problem. Choose a new time here:\n' || v_link;
  elsif p_kind = 'rescheduled' then
    v_subj := 'Your booking has moved: ' || v_when;
    v_body := 'Hi ' || b.customer_name || E',\n\nYour ' || v_svc || ' booking at ' || o.name ||
              ' is now:' || E'\n\n' || v_when || ' with ' || v_prov || E'\n\nManage it: ' || v_link;
  elsif p_kind = 'cancelled' then
    v_subj := 'Booking cancelled (' || b.ref_code || ')';
    v_body := 'Hi ' || b.customer_name || E',\n\nYour ' || v_svc || ' booking on ' || v_when ||
              E' was cancelled.\n\nWant another time? ' || v_link;
  elsif p_kind = 'staff_new' then
    select email into v_to from auth.users where id = o.owner_id;
    v_subj := 'New booking: ' || b.customer_name || ' - ' || v_svc;
    v_body := b.customer_name || ' (' || b.customer_email || coalesce(', ' || b.customer_phone, '') ||
              E') booked ' || v_svc || ' with ' || v_prov || E'\n' || v_when || E'\nRef: ' || b.ref_code;
  else
    return;
  end if;

  v_short := case when p_kind = 'staff_new' then null else v_subj || ' - ' || v_ticket end;

  if nullif(v_to, '') is not null then
    insert into notifications (booking_id, org_id, kind, to_email, to_phone, subject, body, short_body)
    values (b.id, b.org_id, p_kind, v_to, v_phone, v_subj, v_body, v_short)
    on conflict do nothing;
  end if;
end $$;

create or replace function bookings_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.source = 'walk_in' then return new; end if;
  begin   -- never let a notification problem block a booking
    if tg_op = 'INSERT' then
      if new.payment_status <> 'unpaid' then      -- unpaid bookings are announced once paid
        perform queue_notification(new, 'confirmation');
        perform queue_notification(new, 'staff_new');
      end if;
    else
      if old.payment_status = 'unpaid' and new.payment_status = 'paid' then
        perform queue_notification(new, 'staff_new');
      end if;
      if new.start_at <> old.start_at then
        delete from notifications where booking_id = new.id and kind like 'reminder%';
        perform queue_notification(new, 'rescheduled');
        perform queue_notification(new, 'staff_new');
        perform notify_waitlist(old.provider_id, old.start_at);
      elsif new.status <> old.status then
        if new.status = 'no_show' then
          perform queue_notification(new, 'missed');
        elsif new.status = 'cancelled' then
          if new.payment_status <> 'unpaid' then perform queue_notification(new, 'cancelled'); end if;
          perform notify_waitlist(new.provider_id, new.start_at);
        elsif new.status = 'confirmed' and old.status in ('pending', 'cancelled') then
          perform queue_notification(new, 'confirmed');
        end if;
      end if;
    end if;
  exception when others then null;
  end;
  return new;
end $$;

drop trigger if exists bookings_notify_trg on bookings;
create trigger bookings_notify_trg after insert or update on bookings
  for each row execute function bookings_notify();

-- ---------------------------------------------------------------------
-- 7. PUBLIC FUNCTIONS (what customers' browsers may call)
-- ---------------------------------------------------------------------

-- Only busy time ranges, no personal data
create or replace function get_busy(p_provider uuid, p_from timestamptz, p_to timestamptz)
returns table (start_at timestamptz, end_at timestamptz)
language sql security definer stable set search_path = public as $$
  select b.start_at, b.end_at from bookings b
  where b.provider_id = p_provider
    and b.status in ('pending','confirmed','in_service')
    and b.source = 'online'
    and b.start_at < p_to and b.end_at > p_from;
$$;

drop function if exists create_booking(uuid, uuid, timestamptz, text, text, text, text);
create or replace function create_booking(
  p_provider uuid, p_service uuid, p_start timestamptz,
  p_name text, p_email text, p_phone text default null, p_notes text default null,
  p_answers jsonb default '{}'::jsonb, p_notify_phone boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o organizations; v_dur int; v_price numeric; v_pm text; v_dep numeric; v_due numeric := 0;
  v_hold int; v_ref text; v_tz text; v_local timestamp; v_ans jsonb; f jsonb; v_status text;
begin
  if p_start < now() then raise exception 'Cannot book a time in the past'; end if;
  if length(trim(coalesce(p_name,''))) < 2 or position('@' in coalesce(p_email,'')) < 2 then
    raise exception 'Name and a valid email are required';
  end if;

  select og.* into o from providers p join organizations og on og.id = p.org_id where p.id = p_provider and p.active;
  if o.id is null then raise exception 'Provider not found'; end if;
  if o.status <> 'approved' then raise exception 'This organisation is not accepting bookings right now'; end if;

  select duration_min, price, payment_mode, deposit_amount into v_dur, v_price, v_pm, v_dep
    from services where id = p_service and org_id = o.id and active;
  if v_dur is null then raise exception 'Service not found'; end if;

  if exists (select 1 from providers where id = p_provider and cardinality(service_ids) > 0 and not (p_service = any(service_ids))) then
    raise exception 'This provider does not offer that service';
  end if;

  -- the slot must sit inside the provider's working hours (organisation time zone)
  v_tz := case when exists (select 1 from pg_timezone_names where name = o.timezone) then o.timezone else 'UTC' end;
  v_local := p_start at time zone v_tz;
  if not exists (
    select 1 from availability a
     where a.provider_id = p_provider
       and a.weekday = extract(dow from v_local)::int
       and v_local::time >= a.start_time
       and (v_local + make_interval(mins => v_dur))::time <= a.end_time
  ) then raise exception 'That time is outside working hours'; end if;

  if (select count(*) from bookings where org_id = o.id and customer_email = lower(trim(p_email))
        and status in ('pending','confirmed') and end_at > now()) >= 5 then
    raise exception 'You already have several upcoming bookings here. Please attend or cancel some first.';
  end if;

  -- custom questions: keep only known keys, enforce required ones
  select coalesce(jsonb_object_agg(fld ->> 'key', p_answers -> (fld ->> 'key')), '{}'::jsonb) into v_ans
    from jsonb_array_elements(o.custom_fields) fld where p_answers ? (fld ->> 'key');
  for f in select * from jsonb_array_elements(o.custom_fields) loop
    if coalesce(f ->> 'required', 'false') = 'true'
       and coalesce(nullif(trim(v_ans ->> (f ->> 'key')), ''), 'false') = 'false' then
      raise exception 'Please answer: %', f ->> 'label';
    end if;
  end loop;
  if length(v_ans::text) > 4000 then raise exception 'Answers are too long'; end if;

  v_due := case v_pm when 'full' then coalesce(v_price, 0) when 'deposit' then coalesce(v_dep, 0) else 0 end;
  select coalesce(nullif(value, '')::int, 15) into v_hold from app_settings where key = 'unpaid_hold_minutes';

  insert into bookings (org_id, provider_id, service_id, start_at, end_at,
                        customer_name, customer_email, customer_phone, notes, answers,
                        customer_user_id, notify_phone, amount_due, payment_status, pay_by)
  values (o.id, p_provider, p_service, p_start, p_start + make_interval(mins => v_dur),
          trim(p_name), lower(trim(p_email)), nullif(trim(p_phone), ''), nullif(trim(p_notes), ''), v_ans,
          auth.uid(), coalesce(p_notify_phone, false) and nullif(trim(p_phone), '') is not null, v_due,
          case when v_due > 0 then 'unpaid' else 'none' end,
          case when v_due > 0 then now() + make_interval(mins => coalesce(v_hold, 15)) end)
  returning ref_code, payment_status into v_ref, v_status;

  return jsonb_build_object('ref', v_ref, 'amount_due', v_due, 'payment_status', v_status, 'currency', o.currency);
end $$;

drop function if exists lookup_booking(text, text);
create or replace function lookup_booking(p_ref text, p_email text)
returns table (ref_code text, status text, start_at timestamptz, end_at timestamptz,
               service_name text, provider_name text, org_name text,
               provider_id uuid, service_id uuid, org_slug text, duration_min int,
               checked_in_at timestamptz, queue_no int, payment_status text, amount_due numeric,
               currency text, reviewed boolean)
language sql security definer stable set search_path = public as $$
  select b.ref_code, b.status, b.start_at, b.end_at, s.name, p.name, o.name,
         b.provider_id, b.service_id, o.slug, s.duration_min, b.checked_in_at, b.queue_no,
         b.payment_status, b.amount_due, o.currency,
         exists (select 1 from reviews r where r.booking_id = b.id)
  from bookings b
  join services s on s.id = b.service_id
  join providers p on p.id = b.provider_id
  join organizations o on o.id = b.org_id
  where b.ref_code = upper(trim(p_ref)) and b.customer_email = lower(trim(p_email));
$$;

create or replace function cancel_booking(p_ref text, p_email text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update bookings set status = 'cancelled'
  where ref_code = upper(trim(p_ref)) and customer_email = lower(trim(p_email))
    and status in ('pending','confirmed') and start_at > now();
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function reschedule_booking(p_ref text, p_email text, p_start timestamptz)
returns boolean language plpgsql security definer set search_path = public as $$
declare b bookings; v_dur int; o organizations; v_tz text; v_local timestamp; v_hold int;
begin
  if p_start < now() then raise exception 'Cannot book a time in the past'; end if;
  select * into b from bookings
   where ref_code = upper(trim(p_ref)) and customer_email = lower(trim(p_email))
     and source = 'online' and status in ('pending','confirmed','no_show','cancelled');
  if not found then return false; end if;
  select * into o from organizations where id = b.org_id;
  if o.status <> 'approved' then raise exception 'This organisation is not accepting bookings right now'; end if;
  select duration_min into v_dur from services where id = b.service_id;

  v_tz := case when exists (select 1 from pg_timezone_names where name = o.timezone) then o.timezone else 'UTC' end;
  v_local := p_start at time zone v_tz;
  if not exists (
    select 1 from availability a
     where a.provider_id = b.provider_id and a.weekday = extract(dow from v_local)::int
       and v_local::time >= a.start_time and (v_local + make_interval(mins => v_dur))::time <= a.end_time
  ) then raise exception 'That time is outside working hours'; end if;

  select coalesce(nullif(value, '')::int, 15) into v_hold from app_settings where key = 'unpaid_hold_minutes';
  update bookings
     set start_at = p_start,
         end_at   = p_start + make_interval(mins => v_dur),
         status   = case when status in ('no_show','cancelled') then 'pending' else status end,
         checked_in_at = null, queue_no = null, queue_date = null, called_at = null,
         pay_by   = case when payment_status = 'unpaid' and amount_due > 0 then now() + make_interval(mins => coalesce(v_hold, 15)) else pay_by end
   where id = b.id;
  return true;
end $$;

create or replace function checkin_booking(p_ref text, p_email text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update bookings set checked_in_at = now()
   where ref_code = upper(trim(p_ref)) and customer_email = lower(trim(p_email))
     and status in ('pending','confirmed') and checked_in_at is null and payment_status <> 'unpaid'
     and now() between start_at - interval '2 hours' and end_at + interval '1 hour';
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function join_waitlist(p_provider uuid, p_service uuid, p_date date, p_name text, p_email text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  if length(trim(coalesce(p_name,''))) < 2 or position('@' in coalesce(p_email,'')) < 2 then
    raise exception 'Name and a valid email are required';
  end if;
  if p_date < current_date - 1 then raise exception 'Pick a future date'; end if;
  select org_id into v_org from providers where id = p_provider and active;
  if v_org is null then raise exception 'Provider not found'; end if;
  insert into waitlist (org_id, provider_id, service_id, want_date, customer_name, customer_email)
  values (v_org, p_provider, p_service, p_date, trim(p_name), lower(trim(p_email)))
  on conflict do nothing;
  return true;
end $$;

create or replace function notify_waitlist(p_provider uuid, p_start timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  w waitlist; o organizations; v_org uuid; v_prov text; v_svc text; v_site text; v_tz text; v_when text;
begin
  if p_start < now() then return; end if;
  select org_id, name into v_org, v_prov from providers where id = p_provider;
  select * into o from organizations where id = v_org;
  select value into v_site from app_settings where key = 'site_url';
  v_tz := case when exists (select 1 from pg_timezone_names where name = o.timezone) then o.timezone else 'UTC' end;
  v_when := to_char(p_start at time zone v_tz, 'Dy DD Mon "at" HH24:MI');
  for w in select * from waitlist
           where provider_id = p_provider and notified_at is null
             and want_date = (p_start at time zone v_tz)::date loop
    select name into v_svc from services where id = w.service_id;
    insert into notifications (booking_id, org_id, kind, to_email, subject, body)
    values (null, v_org, 'waitlist', w.customer_email,
      'A time just opened at ' || o.name,
      'Hi ' || w.customer_name || E',\n\nGood news - a ' || v_svc || ' slot with ' || v_prov ||
      ' just opened on ' || v_when || ' (' || v_tz || E').\n\nSlots go fast, grab it here:\n' ||
      rtrim(coalesce(v_site, ''), '/') || '/?org=' || o.slug);
    update waitlist set notified_at = now() where id = w.id;
  end loop;
end $$;

-- Live ticket: position, people ahead, estimated wait. No personal data returned.
create or replace function queue_status(p_ref text)
returns table (ref_code text, status text, queue_no int, checked_in boolean, people_ahead int,
               est_wait_min int, now_serving int, org_name text, org_slug text, service_name text,
               provider_name text, start_at timestamptz, source text, called_at timestamptz)
language plpgsql security definer stable set search_path = public as $$
#variable_conflict use_column
declare
  b bookings; o organizations; v_svc text; v_prov text; v_dur int; v_avg numeric; v_n int;
  v_ahead int := null; v_busy int := 0; v_est int := null; v_now int;
begin
  select * into b from bookings x where x.ref_code = upper(trim(p_ref));
  if not found then return; end if;
  select * into o from organizations where id = b.org_id;
  select s.name, s.duration_min into v_svc, v_dur from services s where s.id = b.service_id;
  select p.name into v_prov from providers p where p.id = b.provider_id;

  select avg(extract(epoch from (x.finished_at - x.called_at)) / 60), count(*) into v_avg, v_n
    from bookings x
   where x.provider_id = b.provider_id and x.called_at is not null and x.finished_at is not null
     and x.finished_at > x.called_at and x.finished_at > now() - interval '30 days';
  if v_n < 3 or v_avg is null then v_avg := v_dur; end if;
  v_avg := greatest(3, least(v_avg, 120));

  select x.queue_no into v_now from bookings x
   where x.provider_id = b.provider_id and x.queue_date = org_today(b.org_id) and x.called_at is not null
   order by x.called_at desc limit 1;

  if b.checked_in_at is not null and b.called_at is null and b.status in ('pending','confirmed') then
    select count(*) into v_ahead from bookings x
     where x.provider_id = b.provider_id and x.queue_date = b.queue_date
       and x.status in ('pending','confirmed') and x.checked_in_at is not null
       and x.called_at is null and x.queue_no < b.queue_no;
    select count(*) into v_busy from bookings x
     where x.provider_id = b.provider_id and x.status = 'in_service';
    v_est := (round(((v_ahead + 0.5 * least(v_busy, 1)) * v_avg) / 5) * 5)::int;
  end if;

  return query select b.ref_code, b.status, b.queue_no, (b.checked_in_at is not null), v_ahead,
                      v_est, v_now, o.name, o.slug, v_svc, v_prov, b.start_at, b.source, b.called_at;
end $$;

-- Waiting-room display board: who is being served, how many waiting. No personal data.
create or replace function queue_board(p_slug text)
returns table (provider_name text, provider_title text, now_serving int, waiting int)
language sql security definer stable set search_path = public as $$
  select p.name, p.title,
    (select b.queue_no from bookings b
      where b.provider_id = p.id and b.queue_date = org_today(o.id) and b.called_at is not null
      order by b.called_at desc limit 1),
    (select count(*)::int from bookings b
      where b.provider_id = p.id and b.queue_date = org_today(o.id)
        and b.status in ('pending','confirmed') and b.checked_in_at is not null and b.called_at is null)
  from organizations o
  join providers p on p.org_id = o.id and p.active
  where o.slug = p_slug and o.status = 'approved'
  order by p.name;
$$;

create or replace function submit_review(p_ref text, p_email text, p_rating int, p_comment text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Rating must be 1 to 5'; end if;
  select * into b from bookings
   where ref_code = upper(trim(p_ref)) and customer_email = lower(trim(p_email)) and status = 'completed';
  if not found then raise exception 'You can review a visit after it is completed'; end if;
  if exists (select 1 from reviews where booking_id = b.id) then raise exception 'You already reviewed this visit'; end if;
  insert into reviews (org_id, booking_id, rating, comment, author_name)
  values (b.org_id, b.id, p_rating, nullif(left(trim(coalesce(p_comment, '')), 1000), ''),
          split_part(b.customer_name, ' ', 1));
  return true;
end $$;

create or replace function report_org(p_slug text, p_reason text, p_details text default null, p_email text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select id into v_org from organizations where slug = p_slug;
  if v_org is null then raise exception 'Organisation not found'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Please choose a reason'; end if;
  insert into reports (org_id, reason, details, reporter_email)
  values (v_org, left(p_reason, 100), left(p_details, 1000), lower(nullif(trim(p_email), '')));
  return true;
end $$;

drop function if exists my_bookings();
create or replace function my_bookings()
returns table (ref_code text, customer_email text, status text, start_at timestamptz, end_at timestamptz,
               service_name text, provider_name text, org_name text, org_slug text, provider_id uuid,
               duration_min int, queue_no int, payment_status text, amount_due numeric, currency text,
               checked_in_at timestamptz, reviewed boolean, org_timezone text)
language sql stable security definer set search_path = public as $$
  select b.ref_code, b.customer_email, b.status, b.start_at, b.end_at, s.name, p.name, o.name, o.slug,
         b.provider_id, s.duration_min, b.queue_no, b.payment_status, b.amount_due, o.currency,
         b.checked_in_at, exists (select 1 from reviews r where r.booking_id = b.id), o.timezone
  from bookings b
  join services s on s.id = b.service_id
  join providers p on p.id = b.provider_id
  join organizations o on o.id = b.org_id
  where b.customer_user_id = auth.uid() and auth.uid() is not null
  order by b.start_at desc limit 200;
$$;

-- ---------------------------------------------------------------------
-- 8. STAFF FUNCTIONS (walk-ins and the live queue)
-- ---------------------------------------------------------------------

create or replace function register_walkin(p_provider uuid, p_service uuid, p_name text,
                                           p_phone text default null, p_email text default null)
returns text language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_dur int; v_price numeric; v_ref text;
begin
  select org_id into v_org from providers where id = p_provider and active;
  if v_org is null or staff_role(v_org) not in ('admin', 'receptionist') then raise exception 'Not allowed'; end if;
  select duration_min, price into v_dur, v_price from services where id = p_service and org_id = v_org;
  if v_dur is null then raise exception 'Service not found'; end if;
  if length(trim(coalesce(p_name, ''))) < 1 then raise exception 'Name is required'; end if;
  insert into bookings (org_id, provider_id, service_id, start_at, end_at, customer_name, customer_email,
                        customer_phone, status, source, checked_in_at, amount_due, payment_status)
  values (v_org, p_provider, p_service, now(), now() + make_interval(mins => v_dur), trim(p_name),
          lower(trim(coalesce(p_email, ''))), nullif(trim(p_phone), ''), 'confirmed', 'walk_in', now(),
          coalesce(v_price, 0), case when coalesce(v_price, 0) > 0 then 'unpaid' else 'none' end)
  returning ref_code into v_ref;
  return v_ref;
end $$;

-- Finishes whoever is being served by this provider, then calls the next person in line.
create or replace function call_next(p_provider uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_org uuid; b bookings;
begin
  select org_id into v_org from providers where id = p_provider;
  if v_org is null or not can_see_booking(v_org, p_provider) then raise exception 'Not allowed'; end if;
  update bookings set status = 'completed' where provider_id = p_provider and status = 'in_service';
  select * into b from bookings x
   where x.provider_id = p_provider and x.queue_date = org_today(v_org)
     and x.status in ('pending', 'confirmed') and x.checked_in_at is not null and x.called_at is null
   order by x.queue_no limit 1 for update skip locked;
  if not found then return null; end if;
  update bookings set status = 'in_service', called_at = now() where id = b.id;
  return b.queue_no;
end $$;

-- ---------------------------------------------------------------------
-- 9. PLATFORM (super-admin) FUNCTIONS
-- ---------------------------------------------------------------------

create or replace function platform_orgs()
returns table (id uuid, name text, slug text, type text, status text, verified boolean, plan text,
               plan_expires_at timestamptz, owner_email text, created_at timestamptz,
               bookings_30d bigint, bookings_total bigint, avg_rating numeric, open_reports bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_superadmin() then raise exception 'Not allowed'; end if;
  return query
  select o.id, o.name, o.slug, o.type, o.status, o.verified, o.plan, o.plan_expires_at,
         (select u.email::text from auth.users u where u.id = o.owner_id), o.created_at,
         (select count(*) from bookings b where b.org_id = o.id and b.created_at > now() - interval '30 days'),
         (select count(*) from bookings b where b.org_id = o.id),
         (select round(avg(r.rating), 1) from reviews r where r.org_id = o.id and not r.hidden),
         (select count(*) from reports r where r.org_id = o.id and r.status = 'open')
  from organizations o order by o.created_at desc;
end $$;

create or replace function platform_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not is_superadmin() then raise exception 'Not allowed'; end if;
  select jsonb_build_object(
    'orgs', (select count(*) from organizations),
    'orgs_pending', (select count(*) from organizations where status = 'pending'),
    'orgs_verified', (select count(*) from organizations where verified),
    'bookings_total', (select count(*) from bookings),
    'bookings_30d', (select count(*) from bookings where created_at > now() - interval '30 days'),
    'customers', (select count(distinct customer_email) from bookings where customer_email <> ''),
    'open_reports', (select count(*) from reports where status = 'open'),
    'reviews', (select count(*) from reviews),
    'per_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'n', n) order by d)
        from (select (created_at)::date d, count(*) n from bookings
               where created_at > now() - interval '30 days' group by 1) s), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- 10. PAYMENTS, REMINDERS, MISSED-BOOKING JOBS (run by cron / Edge Functions)
-- ---------------------------------------------------------------------

-- Called by the paystack Edge Functions with the service-role key only.
create or replace function apply_payment(p_booking uuid, p_reference text, p_amount numeric,
                                         p_channel text, p_raw jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking for update;
  if not found then return 'no_booking'; end if;
  if exists (select 1 from payments where reference = p_reference and status = 'success') then return 'duplicate'; end if;
  if p_amount < (b.amount_due - b.amount_paid) then
    insert into payments (booking_id, org_id, reference, amount, status, channel, raw)
    values (b.id, b.org_id, p_reference, p_amount, 'mismatch', p_channel, p_raw) on conflict (reference) do nothing;
    return 'amount_mismatch';
  end if;
  begin
    update bookings
       set amount_paid = b.amount_paid + p_amount, payment_status = 'paid', pay_by = null,
           status = case when status in ('pending', 'cancelled') then 'confirmed' else status end
     where id = b.id;
  exception when exclusion_violation then
    update bookings set amount_paid = b.amount_paid + p_amount, payment_status = 'paid', pay_by = null where id = b.id;
    insert into payments (booking_id, org_id, reference, amount, status, channel, raw)
    values (b.id, b.org_id, p_reference, p_amount, 'needs_refund', p_channel, p_raw) on conflict (reference) do nothing;
    return 'needs_refund';
  end;
  insert into payments (booking_id, org_id, reference, amount, status, channel, raw)
  values (b.id, b.org_id, p_reference, p_amount, 'success', p_channel, p_raw) on conflict (reference) do nothing;
  return 'ok';
end $$;

create or replace function expire_unpaid() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update bookings set status = 'cancelled'
   where payment_status = 'unpaid' and pay_by is not null and pay_by < now()
     and status in ('pending', 'confirmed') and source = 'online';
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function enqueue_reminders() returns void
language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  for b in select * from bookings
           where status in ('pending','confirmed') and source = 'online' and payment_status <> 'unpaid'
             and checked_in_at is null and start_at > now() and start_at <= now() + interval '24 hours' loop
    if b.start_at > now() + interval '3 hours' then perform queue_notification(b, 'reminder_24h'); end if;
    if b.start_at <= now() + interval '2 hours' and b.start_at > now() + interval '15 minutes' then
      perform queue_notification(b, 'reminder_2h');
    end if;
  end loop;
end $$;

-- People who never showed up become 'no_show' (customer gets a rebook link).
-- Anyone who checked in but was never closed by staff is tidied away after 12 hours.
create or replace function mark_missed() returns integer
language plpgsql security definer set search_path = public as $$
declare v_grace int; n int;
begin
  select coalesce(nullif(value, '')::int, 60) into v_grace from app_settings where key = 'missed_grace_minutes';
  update bookings set status = 'completed'
   where status = 'in_service' and called_at < now() - interval '12 hours';
  update bookings set status = case when source = 'walk_in' then 'no_show' else 'completed' end
   where status in ('pending','confirmed') and checked_in_at is not null
     and checked_in_at < now() - interval '12 hours';
  update bookings set status = 'no_show'
   where status in ('pending','confirmed') and source = 'online' and checked_in_at is null
     and payment_status <> 'unpaid'
     and end_at < now() - make_interval(mins => coalesce(v_grace, 60));
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 11. PERMISSIONS
-- ---------------------------------------------------------------------

grant execute on function get_busy(uuid, timestamptz, timestamptz)                                              to anon, authenticated;
grant execute on function create_booking(uuid, uuid, timestamptz, text, text, text, text, jsonb, boolean)        to anon, authenticated;
grant execute on function lookup_booking(text, text)                                                            to anon, authenticated;
grant execute on function cancel_booking(text, text)                                                            to anon, authenticated;
grant execute on function reschedule_booking(text, text, timestamptz)                                           to anon, authenticated;
grant execute on function checkin_booking(text, text)                                                           to anon, authenticated;
grant execute on function join_waitlist(uuid, uuid, date, text, text)                                           to anon, authenticated;
grant execute on function queue_status(text)                                                                    to anon, authenticated;
grant execute on function queue_board(text)                                                                     to anon, authenticated;
grant execute on function submit_review(text, text, int, text)                                                  to anon, authenticated;
grant execute on function report_org(text, text, text, text)                                                    to anon, authenticated;
grant execute on function my_bookings()                                                                         to authenticated;
grant execute on function my_membership()                                                                       to authenticated;
grant execute on function register_walkin(uuid, uuid, text, text, text)                                         to authenticated;
grant execute on function call_next(uuid)                                                                       to authenticated;
grant execute on function platform_orgs()                                                                       to authenticated;
grant execute on function platform_stats()                                                                      to authenticated;

revoke execute on function queue_notification(bookings, text)                       from public, anon, authenticated;
revoke execute on function notify_waitlist(uuid, timestamptz)                        from public, anon, authenticated;
revoke execute on function enqueue_reminders()                                       from public, anon, authenticated;
revoke execute on function mark_missed()                                             from public, anon, authenticated;
revoke execute on function expire_unpaid()                                           from public, anon, authenticated;
revoke execute on function apply_payment(uuid, text, numeric, text, jsonb)           from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 12. REALTIME (live dashboard)
-- ---------------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table bookings;
exception when duplicate_object then null; end $$;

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
-- =====================================================================
-- MODULES: feature switches + page customisation, hotel rooms and nights,
-- events and classes, table capacity, packages and memberships.
-- Run once in the Supabase SQL Editor (safe to re-run). Also appended to schema.sql.
-- Payments for these modules are taken at the venue (staff mark paid).
-- =====================================================================

-- ---- 1. feature switches + public page settings --------------------
alter table organizations add column if not exists features jsonb not null default '{}'::jsonb;
alter table organizations add column if not exists page     jsonb not null default '{}'::jsonb;
alter table providers     add column if not exists capacity int;          -- seats, when a provider is a table

-- ---- 2. hotels: rooms and nights -----------------------------------
create table if not exists room_types (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  name        text not null,
  description text,
  photo_url   text,
  price       numeric(10,2) not null default 0 check (price >= 0),
  capacity    int not null default 2 check (capacity > 0),
  quantity    int not null default 1 check (quantity > 0),
  amenities   text[] not null default '{}',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists room_types_org_idx on room_types (org_id);

create table if not exists stays (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  room_type_id     uuid not null references room_types(id) on delete restrict,
  ref_code         text not null unique default upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8)),
  guest_name       text not null,
  guest_email      text not null,
  guest_phone      text,
  check_in         date not null,
  check_out        date not null,
  guests           int not null default 1 check (guests > 0),
  notes            text,
  status           text not null default 'confirmed' check (status in ('confirmed','checked_in','checked_out','cancelled','no_show')),
  total            numeric(10,2) not null default 0,
  payment_status   text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded')),
  customer_user_id uuid,
  created_at       timestamptz not null default now(),
  check (check_out > check_in)
);
create index if not exists stays_room_idx on stays (room_type_id, check_in, check_out);
create index if not exists stays_org_idx  on stays (org_id, check_in desc);

-- ---- 3. events and classes -----------------------------------------
create table if not exists events (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  kind        text not null default 'event' check (kind in ('event','class')),
  title       text not null,
  name        text generated always as (title) stored,
  description text,
  photo_url   text,
  location    text,
  starts_at   timestamptz not null,
  ends_at     timestamptz,
  price       numeric(10,2) not null default 0 check (price >= 0),
  capacity    int not null default 20 check (capacity > 0),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists events_org_idx on events (org_id, starts_at);

create table if not exists tickets (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  event_id         uuid not null references events(id) on delete cascade,
  ref_code         text not null unique default upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8)),
  name             text not null,
  email            text not null,
  phone            text,
  qty              int not null default 1 check (qty between 1 and 10),
  status           text not null default 'confirmed' check (status in ('confirmed','attended','cancelled')),
  total            numeric(10,2) not null default 0,
  payment_status   text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded')),
  customer_user_id uuid,
  created_at       timestamptz not null default now()
);
create index if not exists tickets_event_idx on tickets (event_id);
create index if not exists tickets_org_idx   on tickets (org_id, created_at desc);

-- ---- 4. packages and memberships -----------------------------------
create table if not exists packages (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  name        text not null,
  description text,
  visits      int check (visits is null or visits > 0),          -- null = unlimited
  price       numeric(10,2) not null default 0 check (price >= 0),
  valid_days  int check (valid_days is null or valid_days > 0),  -- null = never expires
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists packages_org_idx on packages (org_id);

create table if not exists customer_packages (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  package_id     uuid not null references packages(id) on delete restrict,
  ref_code       text not null unique default upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8)),
  name           text not null,
  email          text not null,
  phone          text,
  visits_left    int,
  expires_at     date,
  status         text not null default 'active' check (status in ('active','used_up','expired','cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded')),
  sold_by        text,
  created_at     timestamptz not null default now()
);
create index if not exists cpk_org_idx   on customer_packages (org_id, created_at desc);
create index if not exists cpk_email_idx on customer_packages (lower(email));

create table if not exists package_uses (
  id                  bigserial primary key,
  customer_package_id uuid not null references customer_packages(id) on delete cascade,
  org_id              uuid not null,
  used_at             timestamptz not null default now(),
  used_by             text
);

-- ---- 5. row level security ------------------------------------------
do $$ declare t text; begin
  foreach t in array array['room_types','stays','events','tickets','packages','customer_packages','package_uses'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- public catalogues (like services): anyone can read, only org admins write
do $$ declare t text; begin
  foreach t in array array['room_types','events','packages'] loop
    execute format('drop policy if exists %1$s_read on %1$s', t);
    execute format('drop policy if exists %1$s_write on %1$s', t);
    execute format('create policy %1$s_read on %1$s for select using (true)', t);
    execute format('create policy %1$s_write on %1$s for all to authenticated using (is_org_owner(org_id)) with check (is_org_owner(org_id))', t);
  end loop;
end $$;

-- private records: admins + receptionists read and update; customers read their own
drop policy if exists stays_staff on stays;
drop policy if exists stays_own   on stays;
create policy stays_staff on stays for all to authenticated
  using (staff_role(org_id) in ('admin','receptionist')) with check (staff_role(org_id) in ('admin','receptionist'));
create policy stays_own on stays for select to authenticated using (customer_user_id = auth.uid() or lower(guest_email) = jwt_email());

drop policy if exists tickets_staff on tickets;
drop policy if exists tickets_own   on tickets;
create policy tickets_staff on tickets for all to authenticated
  using (staff_role(org_id) in ('admin','receptionist')) with check (staff_role(org_id) in ('admin','receptionist'));
create policy tickets_own on tickets for select to authenticated using (customer_user_id = auth.uid() or lower(email) = jwt_email());

drop policy if exists cpk_staff on customer_packages;
drop policy if exists cpk_own   on customer_packages;
create policy cpk_staff on customer_packages for all to authenticated
  using (staff_role(org_id) in ('admin','receptionist')) with check (staff_role(org_id) in ('admin','receptionist'));
create policy cpk_own on customer_packages for select to authenticated using (lower(email) = jwt_email());

drop policy if exists puse_staff on package_uses;
create policy puse_staff on package_uses for select to authenticated using (staff_role(org_id) in ('admin','receptionist'));

-- audit trail for the new tables
do $$ declare t text; begin
  foreach t in array array['room_types','stays','events','tickets','packages','customer_packages'] loop
    execute format('drop trigger if exists audit_%1$s_trg on %1$s', t);
    execute format('create trigger audit_%1$s_trg after insert or update or delete on %1$s for each row execute function audit_trg()', t);
  end loop;
end $$;

-- ---- 6. helpers -------------------------------------------------------
create or replace function mod_notify(p_org uuid, p_kind text, p_to text, p_phone text, p_subject text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (org_id, kind, to_email, to_phone, subject, body)
  values (p_org, p_kind, lower(trim(p_to)), p_phone, p_subject, p_body);
exception when others then null;     -- a notification problem must never block a booking
end $$;

create or replace function mod_check_person(p_name text, p_email text) returns void
language plpgsql immutable as $$
begin
  if length(trim(coalesce(p_name, ''))) < 2 or position('@' in coalesce(p_email, '')) < 2 then
    raise exception 'Name and a valid email are required';
  end if;
end $$;

-- ---- 7. hotels: availability, book, look up, cancel ----------------------
create or replace function room_availability(p_org uuid, p_in date, p_out date, p_guests int default 1)
returns table (room_type_id uuid, name text, description text, photo_url text, price numeric, capacity int,
               amenities text[], rooms_left int, nights int, total numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_in is null or p_out is null or p_out <= p_in then raise exception 'Choose valid dates'; end if;
  if p_out - p_in > 60 then raise exception 'Stays are limited to 60 nights'; end if;
  return query
  select r.id, r.name::text, r.description::text, r.photo_url::text, r.price, r.capacity, r.amenities,
         greatest(r.quantity - coalesce((
           select max(c) from (
             select count(*)::int c from generate_series(p_in, p_out - 1, interval '1 day') d
             join stays s on s.room_type_id = r.id and s.status in ('confirmed','checked_in')
                         and s.check_in <= d::date and s.check_out > d::date
             group by d) x), 0), 0),
         (p_out - p_in), r.price * (p_out - p_in)
  from room_types r
  where r.org_id = p_org and r.active and r.capacity >= greatest(coalesce(p_guests, 1), 1)
  order by r.price;
end $$;

create or replace function create_stay(p_room uuid, p_in date, p_out date, p_guests int,
  p_name text, p_email text, p_phone text default null, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r room_types; o organizations; v_left int; v_total numeric; v_ref text; v_site text; v_tz text;
begin
  perform mod_check_person(p_name, p_email);
  select * into r from room_types where id = p_room and active for update;
  if not found then raise exception 'Room not available'; end if;
  select * into o from organizations where id = r.org_id and status = 'approved';
  if not found then raise exception 'This organisation is not accepting bookings'; end if;
  v_tz := case when exists (select 1 from pg_timezone_names where name = o.timezone) then o.timezone else 'UTC' end;
  if p_in is null or p_out is null or p_out <= p_in then raise exception 'Choose valid dates'; end if;
  if p_in < (now() at time zone v_tz)::date then raise exception 'Check-in cannot be in the past'; end if;
  if p_out - p_in > 60 then raise exception 'Stays are limited to 60 nights'; end if;
  if coalesce(p_guests, 1) > r.capacity then raise exception 'This room sleeps up to % guests', r.capacity; end if;
  if (select count(*) from stays where org_id = o.id and lower(guest_email) = lower(trim(p_email))
        and status = 'confirmed' and check_out >= current_date) >= 5 then
    raise exception 'Too many upcoming stays for this email';
  end if;
  select a.rooms_left into v_left from room_availability(o.id, p_in, p_out, p_guests) a where a.room_type_id = r.id;
  if coalesce(v_left, 0) < 1 then raise exception 'Sorry, that room is fully booked for those dates'; end if;
  v_total := r.price * (p_out - p_in);
  insert into stays (org_id, room_type_id, guest_name, guest_email, guest_phone, check_in, check_out, guests, notes, total, customer_user_id)
  values (o.id, r.id, trim(p_name), lower(trim(p_email)), norm_phone(p_phone), p_in, p_out, greatest(coalesce(p_guests, 1), 1), left(p_notes, 500), v_total, auth.uid())
  returning ref_code into v_ref;
  select value into v_site from app_settings where key = 'site_url';
  perform mod_notify(o.id, 'stay_confirmed', p_email, norm_phone(p_phone),
    'Stay confirmed at ' || o.name || ' (' || v_ref || ')',
    'Hi ' || trim(p_name) || E',\n\nYour stay is confirmed.\n' || r.name || E'\nCheck-in: ' || p_in || E'\nCheck-out: ' || p_out ||
    E'\nTotal: ' || o.currency || ' ' || v_total || E' (pay at the property)\nReference: ' || v_ref ||
    E'\n\nManage: ' || coalesce(v_site, '') || '/?org=' || o.slug || '&stay=' || v_ref || '&email=' || lower(trim(p_email)));
  return jsonb_build_object('ref', v_ref, 'total', v_total, 'nights', p_out - p_in, 'currency', o.currency);
end $$;

create or replace function lookup_stay(p_ref text, p_email text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s stays; r room_types; o organizations;
begin
  select * into s from stays where ref_code = upper(trim(p_ref)) and lower(guest_email) = lower(trim(p_email));
  if not found then return null; end if;
  select * into r from room_types where id = s.room_type_id;
  select * into o from organizations where id = s.org_id;
  return jsonb_build_object('ref', s.ref_code, 'org_name', o.name, 'org_slug', o.slug, 'room', r.name, 'check_in', s.check_in, 'check_out', s.check_out,
    'guests', s.guests, 'status', s.status, 'total', s.total, 'currency', o.currency, 'payment_status', s.payment_status, 'guest_name', s.guest_name);
end $$;

create or replace function cancel_stay(p_ref text, p_email text) returns boolean
language plpgsql security definer set search_path = public as $$
declare s stays; o organizations;
begin
  select * into s from stays where ref_code = upper(trim(p_ref)) and lower(guest_email) = lower(trim(p_email)) for update;
  if not found then raise exception 'Booking not found'; end if;
  if s.status <> 'confirmed' then raise exception 'This stay can no longer be cancelled'; end if;
  if s.check_in <= current_date then raise exception 'Please contact the property to cancel on or after the check-in date'; end if;
  update stays set status = 'cancelled' where id = s.id;
  select * into o from organizations where id = s.org_id;
  perform mod_notify(s.org_id, 'stay_cancelled', s.guest_email, s.guest_phone, 'Stay cancelled (' || s.ref_code || ')',
    'Your stay at ' || o.name || ' (' || s.check_in || ' to ' || s.check_out || ') has been cancelled.');
  return true;
end $$;

-- ---- 8. events and classes ------------------------------------------------
create or replace function public_events(p_org uuid)
returns table (id uuid, kind text, title text, description text, photo_url text, location text,
               starts_at timestamptz, ends_at timestamptz, price numeric, capacity int, spots_left int)
language sql stable security definer set search_path = public as $$
  select e.id, e.kind, e.title, e.description, e.photo_url, e.location, e.starts_at, e.ends_at, e.price, e.capacity,
         greatest(e.capacity - coalesce((select sum(t.qty) from tickets t where t.event_id = e.id and t.status in ('confirmed','attended')), 0), 0)::int
  from events e where e.org_id = p_org and e.active and e.starts_at > now() - interval '2 hours'
  order by e.starts_at limit 60;
$$;

create or replace function buy_tickets(p_event uuid, p_name text, p_email text, p_phone text default null, p_qty int default 1)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e events; o organizations; v_sold int; v_ref text; v_total numeric; v_site text;
begin
  perform mod_check_person(p_name, p_email);
  if coalesce(p_qty, 1) < 1 or coalesce(p_qty, 1) > 10 then raise exception 'Choose 1 to 10 places'; end if;
  select * into e from events where id = p_event and active for update;
  if not found then raise exception 'Event not found'; end if;
  select * into o from organizations where id = e.org_id and status = 'approved';
  if not found then raise exception 'This organisation is not accepting bookings'; end if;
  if e.starts_at < now() then raise exception 'This event has already started'; end if;
  select coalesce(sum(qty), 0) into v_sold from tickets where event_id = e.id and status in ('confirmed','attended');
  if v_sold + p_qty > e.capacity then raise exception 'Only % place(s) left', greatest(e.capacity - v_sold, 0); end if;
  if (select count(*) from tickets where org_id = o.id and lower(email) = lower(trim(p_email)) and status = 'confirmed' and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Too many bookings for this email today';
  end if;
  v_total := e.price * p_qty;
  insert into tickets (org_id, event_id, name, email, phone, qty, total, customer_user_id)
  values (o.id, e.id, trim(p_name), lower(trim(p_email)), norm_phone(p_phone), p_qty, v_total, auth.uid())
  returning ref_code into v_ref;
  select value into v_site from app_settings where key = 'site_url';
  perform mod_notify(o.id, 'ticket_confirmed', p_email, norm_phone(p_phone), 'Your place is booked: ' || e.title || ' (' || v_ref || ')',
    'Hi ' || trim(p_name) || E',\n\nYou are booked for ' || e.title || ' at ' || o.name || E'.\nPlaces: ' || p_qty ||
    E'\nTotal: ' || o.currency || ' ' || v_total || E' (pay at the venue)\nReference: ' || v_ref ||
    E'\n\nShow this reference at the door: ' || coalesce(v_site, '') || '/?org=' || o.slug || '&event=' || v_ref || '&email=' || lower(trim(p_email)));
  return jsonb_build_object('ref', v_ref, 'total', v_total, 'qty', p_qty, 'currency', o.currency, 'title', e.title);
end $$;

create or replace function lookup_ticket(p_ref text, p_email text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t tickets; e events; o organizations;
begin
  select * into t from tickets where ref_code = upper(trim(p_ref)) and lower(email) = lower(trim(p_email));
  if not found then return null; end if;
  select * into e from events where id = t.event_id; select * into o from organizations where id = t.org_id;
  return jsonb_build_object('ref', t.ref_code, 'org_name', o.name, 'title', e.title, 'starts_at', e.starts_at, 'location', e.location, 'qty', t.qty,
    'status', t.status, 'total', t.total, 'currency', o.currency, 'payment_status', t.payment_status, 'name', t.name, 'timezone', o.timezone);
end $$;

create or replace function cancel_ticket(p_ref text, p_email text) returns boolean
language plpgsql security definer set search_path = public as $$
declare t tickets; e events;
begin
  select * into t from tickets where ref_code = upper(trim(p_ref)) and lower(email) = lower(trim(p_email)) for update;
  if not found then raise exception 'Booking not found'; end if;
  if t.status <> 'confirmed' then raise exception 'This booking can no longer be cancelled'; end if;
  select * into e from events where id = t.event_id;
  if e.starts_at < now() + interval '2 hours' then raise exception 'Too late to cancel online. Please contact the venue.'; end if;
  update tickets set status = 'cancelled' where id = t.id;
  return true;
end $$;

create or replace function checkin_ticket(p_ref text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t tickets; e events;
begin
  select * into t from tickets where ref_code = upper(trim(p_ref)) for update;
  if not found then raise exception 'Ticket not found'; end if;
  if coalesce(staff_role(t.org_id), '') not in ('admin','receptionist') then raise exception 'Not allowed'; end if;
  if t.status = 'cancelled' then raise exception 'This ticket was cancelled'; end if;
  select * into e from events where id = t.event_id;
  update tickets set status = 'attended' where id = t.id;
  return jsonb_build_object('name', t.name, 'qty', t.qty, 'title', e.title, 'already', t.status = 'attended');
end $$;

-- ---- 9. packages and memberships -------------------------------------------
create or replace function sell_package(p_package uuid, p_name text, p_email text, p_phone text default null, p_paid boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k packages; o organizations; v_ref text; v_exp date;
begin
  perform mod_check_person(p_name, p_email);
  select * into k from packages where id = p_package and active;
  if not found then raise exception 'Package not found'; end if;
  if coalesce(staff_role(k.org_id), '') not in ('admin','receptionist') then raise exception 'Not allowed'; end if;
  select * into o from organizations where id = k.org_id;
  v_exp := case when k.valid_days is null then null else current_date + k.valid_days end;
  insert into customer_packages (org_id, package_id, name, email, phone, visits_left, expires_at, payment_status, sold_by)
  values (k.org_id, k.id, trim(p_name), lower(trim(p_email)), norm_phone(p_phone), k.visits, v_exp, case when p_paid then 'paid' else 'unpaid' end, jwt_email())
  returning ref_code into v_ref;
  perform mod_notify(k.org_id, 'package_sold', p_email, norm_phone(p_phone), 'Your ' || k.name || ' at ' || o.name || ' (' || v_ref || ')',
    'Hi ' || trim(p_name) || E',\n\nThank you. Your ' || k.name || ' is active.\n' ||
    case when k.visits is null then E'Visits: unlimited\n' else 'Visits: ' || k.visits || E'\n' end ||
    case when v_exp is null then '' else 'Valid until: ' || v_exp || E'\n' end || 'Reference: ' || v_ref);
  return jsonb_build_object('ref', v_ref, 'visits_left', k.visits, 'expires_at', v_exp);
end $$;

create or replace function redeem_package(p_ref text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c customer_packages;
begin
  select * into c from customer_packages where ref_code = upper(trim(p_ref)) for update;
  if not found then raise exception 'Package not found'; end if;
  if coalesce(staff_role(c.org_id), '') not in ('admin','receptionist') then raise exception 'Not allowed'; end if;
  if c.status <> 'active' then raise exception 'This package is %', replace(c.status, '_', ' '); end if;
  if c.expires_at is not null and c.expires_at < current_date then
    update customer_packages set status = 'expired' where id = c.id; raise exception 'This package has expired';
  end if;
  if c.visits_left is not null then
    if c.visits_left < 1 then raise exception 'No visits left'; end if;
    update customer_packages set visits_left = visits_left - 1, status = case when visits_left - 1 = 0 then 'used_up' else status end where id = c.id;
  end if;
  insert into package_uses (customer_package_id, org_id, used_by) values (c.id, c.org_id, jwt_email());
  return jsonb_build_object('name', c.name, 'visits_left', case when c.visits_left is null then null else c.visits_left - 1 end);
end $$;

create or replace function lookup_package(p_ref text, p_email text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c customer_packages; k packages; o organizations;
begin
  select * into c from customer_packages where ref_code = upper(trim(p_ref)) and lower(email) = lower(trim(p_email));
  if not found then return null; end if;
  select * into k from packages where id = c.package_id; select * into o from organizations where id = c.org_id;
  return jsonb_build_object('ref', c.ref_code, 'org_name', o.name, 'package', k.name, 'visits_left', c.visits_left, 'visits_total', k.visits,
    'expires_at', c.expires_at, 'status', c.status, 'name', c.name,
    'uses', (select count(*) from package_uses u where u.customer_package_id = c.id));
end $$;

grant execute on function room_availability(uuid, date, date, int)                  to anon, authenticated;
grant execute on function create_stay(uuid, date, date, int, text, text, text, text) to anon, authenticated;
grant execute on function lookup_stay(text, text)                                   to anon, authenticated;
grant execute on function cancel_stay(text, text)                                   to anon, authenticated;
grant execute on function public_events(uuid)                                       to anon, authenticated;
grant execute on function buy_tickets(uuid, text, text, text, int)                  to anon, authenticated;
grant execute on function lookup_ticket(text, text)                                 to anon, authenticated;
grant execute on function cancel_ticket(text, text)                                 to anon, authenticated;
grant execute on function checkin_ticket(text)                                      to authenticated;
grant execute on function sell_package(uuid, text, text, text, boolean)             to authenticated;
grant execute on function redeem_package(text, text)                                to authenticated;
grant execute on function lookup_package(text, text)                                to anon, authenticated;
revoke execute on function mod_notify(uuid, text, text, text, text, text)           from public, anon, authenticated;
