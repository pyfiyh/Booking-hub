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
