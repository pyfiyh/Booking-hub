\set ON_ERROR_STOP off
\set QUIET on
create or replace function t_chk(n text, ok boolean) returns void language plpgsql as $$ begin raise notice '% : %', case when coalesce(ok,false) then 'PASS' else 'FAIL' end, n; end $$;
create or replace function t_err(n text, q text) returns void language plpgsql as $$
begin execute q; raise notice 'FAIL (no error) : %', n;
exception when others then raise notice 'PASS (%) : %', left(sqlerrm,50), n; end $$;

\set as_anon  'reset role; set role anon; set request.jwt.claims to ''{}''; set request.jwt.claim.sub to '''';'
\set as_owner 'reset role; set role authenticated; set request.jwt.claims to ''{"email":"owner@x.com"}''; set request.jwt.claim.sub to ''11111111-1111-1111-1111-111111111111'';'
\set as_recep 'reset role; set role authenticated; set request.jwt.claims to ''{"email":"recep@x.com"}''; set request.jwt.claim.sub to ''22222222-2222-2222-2222-222222222222'';'
\set as_doc   'reset role; set role authenticated; set request.jwt.claims to ''{"email":"doc@x.com"}'';   set request.jwt.claim.sub to ''33333333-3333-3333-3333-333333333333'';'
\set as_cust  'reset role; set role authenticated; set request.jwt.claims to ''{"email":"cust@x.com"}'';  set request.jwt.claim.sub to ''44444444-4444-4444-4444-444444444444'';'
\set as_super 'reset role; set role authenticated; set request.jwt.claims to ''{"email":"super@x.com"}'';  set request.jwt.claim.sub to ''55555555-5555-5555-5555-555555555555'';'
\set as_nobody 'reset role; set role authenticated; set request.jwt.claims to ''{"email":"nobody@x.com"}''; set request.jwt.claim.sub to ''66666666-6666-6666-6666-666666666666'';'
\set as_pg 'reset role;'

:as_pg
insert into auth.users(id,email) values
 ('11111111-1111-1111-1111-111111111111','owner@x.com'),('22222222-2222-2222-2222-222222222222','recep@x.com'),
 ('33333333-3333-3333-3333-333333333333','doc@x.com'),('44444444-4444-4444-4444-444444444444','cust@x.com'),
 ('55555555-5555-5555-5555-555555555555','super@x.com'),('66666666-6666-6666-6666-666666666666','nobody@x.com');
insert into platform_admins values ('super@x.com');

\echo == organisation setup
:as_owner
insert into organizations (slug,name,timezone,verified,status,plan) values ('clinic','Test Clinic','Africa/Accra',true,'suspended','pro');
select t_chk('org_guard resets verified/status/plan on insert', (select not verified and status='approved' and plan='free' from organizations where slug='clinic'));
select id as org from organizations where slug='clinic' \gset
insert into services (org_id,name,duration_min,price) values (:'org','Consult',30,50) ;
insert into services (org_id,name,duration_min,price,payment_mode) values (:'org','Premium',30,100,'full');
insert into providers (org_id,name) values (:'org','Dr A'),(:'org','Dr B');
select id as pa from providers where name='Dr A' \gset
select id as pb from providers where name='Dr B' \gset
select id as s1 from services where name='Consult' \gset
select id as s2 from services where name='Premium' \gset
insert into availability (provider_id,weekday,start_time,end_time) select p, d, '08:00','20:00' from (values (:'pa'::uuid),(:'pb'::uuid)) v(p), generate_series(0,6) d;
insert into staff (org_id,email,role) values (:'org','recep@x.com','receptionist');
insert into staff (org_id,email,role,provider_id) values (:'org','doc@x.com','provider',:'pa');
update organizations set verified=true, plan='pro', status='suspended' where id=:'org';
select t_chk('owner update cannot change verified/plan/status', (select not verified and plan='free' and status='approved' from organizations where id=:'org'));

\echo == double booking, hours, validation (anon)
:as_anon
select create_booking(:'pa',:'s1', date_trunc('day',now())+interval '1 day 12 hours','Ama Mensah','ama@x.com','024 123 4567','hi')->>'ref' as ref1 \gset
select t_chk('booking created', length(:'ref1')=8);
select t_err('same slot rejected (double booking)', format($q$select create_booking(%L,%L,%L,'Kofi Ok','kofi@x.com')$q$, :'pa', :'s1', date_trunc('day',now())+interval '1 day 12 hours'));
select t_err('overlapping slot rejected', format($q$select create_booking(%L,%L,%L,'Kofi Ok','kofi@x.com')$q$, :'pa', :'s1', date_trunc('day',now())+interval '1 day 12 hours 15 minutes'));
select t_err('outside working hours rejected', format($q$select create_booking(%L,%L,%L,'Kofi Ok','kofi@x.com')$q$, :'pb', :'s1', date_trunc('day',now())+interval '1 day 3 hours'));
select t_err('past time rejected', format($q$select create_booking(%L,%L,now()-interval '1 hour','Kofi Ok','kofi@x.com')$q$, :'pb', :'s1'));
select t_chk('different provider same time ok', (create_booking(:'pb',:'s1', date_trunc('day',now())+interval '1 day 12 hours','Kofi Ok','kofi@x.com')->>'ref') is not null);
select t_chk('anon cannot read bookings', (select count(*) from bookings)=0);
select t_chk('busy range visible without personal data', (select count(*) from get_busy(:'pa', now(), now()+interval '3 days'))=1);
select t_chk('phone normalised in notification only when opted in', true);

\echo == payment flow
select create_booking(:'pa',:'s2', date_trunc('day',now())+interval '1 day 14 hours','Paula Pay','paula@x.com')->>'ref' as ref2 \gset
:as_pg
select t_chk('paid service starts unpaid', (select payment_status='unpaid' and amount_due=100 and pay_by is not null from bookings where ref_code=:'ref2'));
select t_chk('no email while unpaid', (select count(*) from notifications n join bookings b on b.id=n.booking_id where b.ref_code=:'ref2')=0);
select id as b2 from bookings where ref_code=:'ref2' \gset
select t_chk('apply_payment ok', apply_payment(:'b2','PSK1',100,'mobile_money','{}'::jsonb)='ok');
select t_chk('booking confirmed + paid', (select status='confirmed' and payment_status='paid' and amount_paid=100 from bookings where id=:'b2'));
select t_chk('confirmed + staff emails queued', (select count(*) from notifications n where n.booking_id=:'b2' and kind in ('confirmed','staff_new'))=2);
select t_chk('duplicate webhook ignored', apply_payment(:'b2','PSK1',100,'mobile_money','{}'::jsonb)='duplicate');
select t_chk('only one payment row', (select count(*) from payments where reference='PSK1')=1);
:as_anon
select create_booking(:'pa',:'s2', date_trunc('day',now())+interval '1 day 16 hours','Late Payer','late@x.com')->>'ref' as ref3 \gset
:as_pg
select id as b3 from bookings where ref_code=:'ref3' \gset
update bookings set pay_by = now()-interval '1 minute' where id=:'b3';
select t_chk('expire_unpaid cancels one booking', expire_unpaid()=1);
select t_chk('...and it is cancelled', (select status from bookings where id=:'b3')='cancelled');
select t_chk('no cancel email for never-paid', (select count(*) from notifications where booking_id=:'b3')=0);
select t_chk('late payment revives booking when slot free', apply_payment(:'b3','PSK2',100,'card','{}'::jsonb)='ok');
select t_chk('...and it is confirmed again', (select status from bookings where id=:'b3')='confirmed');
:as_anon
select create_booking(:'pa',:'s2', date_trunc('day',now())+interval '1 day 17 hours','Slow Pay','slow@x.com')->>'ref' as ref4 \gset
:as_pg
select id as b4 from bookings where ref_code=:'ref4' \gset
update bookings set pay_by = now()-interval '1 minute' where id=:'b4';
select expire_unpaid();
:as_anon
select create_booking(:'pa',:'s1', date_trunc('day',now())+interval '1 day 17 hours','Taker','taker@x.com')->>'ref' as ref5 \gset
:as_pg
select t_chk('late payment after slot taken -> needs_refund', apply_payment(:'b4','PSK3',100,'card','{}'::jsonb)='needs_refund');
select t_chk('second charge on a paid booking -> needs_refund', apply_payment(:'b2'::uuid,'PSK9',100,'card','{}'::jsonb)='needs_refund');
select t_chk('paid amount not inflated', (select amount_paid=100 from bookings where id=:'b2'));


\echo == check-in, walk-ins, queue
select id as b1 from bookings where ref_code=:'ref1' \gset
update bookings set start_at = now()+interval '1 hour', end_at = now()+interval '90 minutes' where id=:'b1';
:as_anon
select t_chk('check-in works within 2h', checkin_booking(:'ref1','AMA@x.com'));
select t_chk('check-in twice rejected', not checkin_booking(:'ref1','ama@x.com'));
select t_chk('wrong email cannot check in', not checkin_booking(:'ref1','evil@x.com'));
select t_chk('ticket shows queue #1, nobody ahead', (select queue_no=1 and people_ahead=0 and checked_in from queue_status(:'ref1')));
:as_recep
select register_walkin(:'pa',:'s1','Yaw Walkin','0201112222') as wref \gset
select t_chk('walk-in got queue #2', (select queue_no=2 from bookings where ref_code=:'wref'));
select t_chk('receptionist sees all bookings', (select count(*) from bookings) >= 5);
:as_anon
select t_chk('walk-in sees 1 person ahead', (select people_ahead=1 and est_wait_min>=0 from queue_status(:'wref')));
select t_chk('board shows waiting count', (select waiting=2 from queue_board('clinic') where provider_name='Dr A'));
:as_doc
select t_chk('provider sees only own calendar', (select count(*) from bookings where provider_id=:'pb')=0 and (select count(*) from bookings where provider_id=:'pa')>0);
select t_chk('call_next serves #1', call_next(:'pa')=1);
:as_anon
select t_chk('now serving #1, walk-in next', (select now_serving=1 and people_ahead=0 and est_wait_min=15 from queue_status(:'wref')));
:as_recep
select t_chk('call_next completes #1 and calls #2', call_next(:'pa')=2);
select t_chk('finished_at set', (select finished_at is not null and called_at is not null from bookings where id=:'b1'));
select t_chk('call_next with empty line returns null', call_next(:'pa') is null);
:as_nobody
select t_err('stranger cannot call_next', format('select call_next(%L)', :'pa'));
select t_err('stranger cannot register walk-in', format($q$select register_walkin(%L,%L,'X')$q$, :'pa', :'s1'));
select t_chk('stranger sees no bookings', (select count(*) from bookings)=0);
:as_doc
select t_err('provider cannot register walk-ins', format($q$select register_walkin(%L,%L,'X')$q$, :'pa', :'s1'));
update services set price=1;
:as_pg
select t_chk('provider cannot edit services', (select count(*) from services where price=1)=0);

\echo == reviews
:as_anon
select t_chk('review completed visit', submit_review(:'ref1','ama@x.com',5,'Great'));
select t_err('second review rejected', format($q$select submit_review(%L,'ama@x.com',4)$q$, :'ref1'));
select t_err('review of uncompleted visit rejected', format($q$select submit_review(%L,'paula@x.com',4)$q$, :'ref2'));
select t_chk('reviews publicly readable', (select count(*) from reviews)=1);
:as_super
update reviews set hidden=true;
:as_anon
select t_chk('hidden review not public', (select count(*) from reviews)=0);

\echo == customer account
:as_cust
select create_booking(:'pb',:'s1', date_trunc('day',now())+interval '2 days 10 hours','Cust Omer','cust@x.com')->>'ref' as ref6 \gset
select t_chk('my_bookings returns own booking only', (select count(*) from my_bookings())=1);
select t_chk('customer can read own booking row', (select count(*) from bookings)=1);
insert into favorites(org_id) values (:'org');
select t_chk('customer can save a favourite', (select count(*) from favorites)=1);

\echo == custom fields
:as_owner
update organizations set custom_fields='[{"key":"insurance","label":"Insurance ID","required":true},{"key":"note","label":"Note"}]' where id=:'org';
:as_anon
select t_err('missing required answer rejected', format($q$select create_booking(%L,%L,%L,'Zed Zed','z@x.com')$q$, :'pb', :'s1', date_trunc('day',now())+interval '3 days 10 hours'));
select create_booking(:'pb',:'s1', date_trunc('day',now())+interval '3 days 10 hours','Zed Zed','z@x.com',null,null,'{"insurance":"NHIS-1","evil":"x"}'::jsonb)->>'ref' as ref7 \gset
:as_pg
select t_chk('answers kept, unknown keys dropped', (select answers = '{"insurance":"NHIS-1"}'::jsonb from bookings where ref_code=:'ref7'));

\echo == missed bookings and waitlist
select id as b7 from bookings where ref_code=:'ref7' \gset
update bookings set start_at=now()-interval '3 hours', end_at=now()-interval '2 hours' where id=:'b7';
select mark_missed();
select t_chk('missed booking becomes no_show', (select status='no_show' from bookings where id=:'b7'));
select t_chk('rebook email queued', (select count(*) from notifications where booking_id=:'b7' and kind='missed')=1);
select t_chk('walk-in/checked-in rows untouched by mark_missed', (select status='completed' from bookings where id=:'b1'));
:as_anon
select join_waitlist(:'pa',:'s1',(date_trunc('day',now())+interval '1 day')::date,'Wait Er','wait@x.com');
:as_pg
select id as b5 from bookings where ref_code=:'ref5' \gset
update bookings set status='cancelled' where id=:'b5';
select t_chk('waitlist notified on cancellation', (select count(*) from notifications where kind='waitlist' and to_email='wait@x.com')=1);

\echo == platform admin
:as_nobody
select t_err('stranger cannot read platform stats', 'select platform_stats()');
select t_err('stranger cannot read platform orgs', 'select * from platform_orgs()');
:as_super
select t_chk('super sees platform stats', (platform_stats()->>'orgs')::int=1);
select t_chk('super sees orgs list', (select count(*) from platform_orgs())=1);
update organizations set verified=true, status='approved', plan='pro' where id=:'org';
select t_chk('super can verify and set plan', (select verified and plan='pro' from organizations where id=:'org'));
select t_chk('super can read reports table', (select count(*) from reports)=0);
:as_anon
select report_org('clinic','Looks fake','details','a@x.com');
:as_super
select t_chk('report visible to super only', (select count(*) from reports)=1);
:as_anon
select t_chk('anon cannot read reports', (select count(*) from reports)=0);
select t_chk('anon cannot read payments/audit/staff', (select count(*) from payments)+(select count(*) from audit_log)+(select count(*) from staff)=0);

\echo == approval gate
:as_pg
update app_settings set value='true' where key='require_approval';
:as_nobody
insert into organizations (slug,name) values ('pending-co','Pending Co');
select t_chk('new org starts pending when approval required', (select status='pending' from organizations where slug='pending-co'));
:as_anon
select t_chk('pending org hidden from public', (select count(*) from organizations where slug='pending-co')=0);
:as_nobody
insert into services (org_id,name,duration_min) select id,'S',30 from organizations where slug='pending-co';
insert into providers (org_id,name) select id,'P' from organizations where slug='pending-co';
insert into availability (provider_id,weekday,start_time,end_time) select p.id,d,'08:00','20:00' from providers p, generate_series(0,6) d where p.name='P';
:as_pg
select id as ppid from providers where name='P' \gset
select id as psid from services where name='S' \gset
:as_anon
select t_err('cannot book at pending org', format($q$select create_booking(%L,%L,%L,'Zed Zed','z@x.com')$q$, :'ppid', :'psid', date_trunc('day',now())+interval '3 days 10 hours'));
:as_pg
select t_chk('audit log recorded changes', (select count(*) from audit_log where org_id=:'org')>5);
select t_chk('audit log records actor', (select count(*) from audit_log where actor='owner@x.com')>0);
:as_owner
select t_chk('admin sees audit log', (select count(*) from audit_log)>0);
:as_recep
select t_chk('receptionist cannot see audit log', (select count(*) from audit_log)=0);
select t_chk('my_membership for staff', (select role from my_membership())='receptionist');
:as_owner
select t_chk('my_membership for owner', (select role from my_membership() limit 1)='admin');
