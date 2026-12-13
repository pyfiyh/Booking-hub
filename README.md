# Booking Hub v2

Booking, virtual queue, QR tickets and walk-ins for any institution (clinics, salons, offices, restaurants).
Static front end (HTML/CSS/JS) + Supabase (Postgres, Auth, Realtime, Edge Functions). Light/dark theme and a low-data mode.

## 1. Run it locally
Open a terminal in this folder and run:

    python3 -m http.server 8000

Then open http://localhost:8000 (or use VS Code "Live Server"). Opening index.html directly may work but a server is safer.

## 2. Supabase setup (in order)
1. Create a project at supabase.com.
2. SQL Editor: paste and run `database/schema.sql` (safe to re-run).
3. Edit `config.js`: set SUPABASE_URL and SUPABASE_ANON_KEY (Project Settings > API). Never put the service-role key here.
4. In SQL: `update app_settings set value='https://YOUR-SITE-URL' where key='site_url';` (used in emails/links).
5. Authentication > Providers: enable Email. Add your site URL under URL Configuration.
6. Make yourself platform admin: `insert into platform_admins values ('you@email.com');` then open `#/super`.
7. Optional: require approval of new institutions: `update app_settings set value='true' where key='require_approval';`

## 3. Notifications, reminders, missed-booking rebooking
Deploy the Edge Function and set secrets:

    supabase functions deploy send-notifications --no-verify-jwt
    supabase secrets set RESEND_API_KEY=... MAIL_FROM="Booking Hub <no-reply@yourdomain>"
    # optional SMS: ARKESEL_API_KEY, ARKESEL_SENDER
    # optional WhatsApp: WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_TEMPLATE, WHATSAPP_TEMPLATE_LANG

Then edit `database/cron.sql` (YOUR_PROJECT_REF, YOUR_SERVICE_ROLE_KEY) and run it in the SQL editor. Needs pg_cron and pg_net enabled (Database > Extensions). It runs every 5 minutes: expires unpaid holds, marks missed bookings and emails a rebook link, queues reminders, sends the outbox.

## 4. Payments (optional, Paystack: cards + Mobile Money)
    supabase functions deploy paystack --no-verify-jwt
    supabase functions deploy paystack-webhook --no-verify-jwt
    supabase secrets set PAYSTACK_SECRET_KEY=sk_...
Set the webhook URL in the Paystack dashboard to `https://<ref>.supabase.co/functions/v1/paystack-webhook`, then set `PAYMENTS: true` in `config.js`. Refunds are done manually in Paystack.

## 5. AI assistant (optional)
    supabase functions deploy assistant --no-verify-jwt
    supabase secrets set ANTHROPIC_API_KEY=...   # optional: ASSISTANT_MODEL, ASSISTANT_DAILY_CAP
Set `ASSISTANT: true` in `config.js`. It only suggests service/provider/date; it never books and never gives medical advice.

## 5b. Monitoring (Super Admin + institution logs)
Run `database/monitoring.sql` once in the Supabase SQL Editor (already included in schema.sql for new installs). Then:
- `#/super` has Live activity (visitors and sign-ins), Users (everyone with an account and last sign-in), Audit log (all institutions), All bookings, plus the earlier tabs.
- Each institution admin sees Team sign-ins, Visits and the Activity log under Activity.
- No IP addresses are stored. Events are kept 90 days.

## 5c. Modules by institution type (run database/modules.sql once)
Each institution gets features based on its type, and admins can switch them under **Page & features**:
- Clinics, hospitals, offices: appointments, live queue, walk-ins.
- Hotels and guest houses: room types, nightly rates, check-in and check-out, no double booking, stay management.
- Restaurants: tables with seats and a party-size question, plus events.
- Salons, barbers, gyms: stylists or trainers, packages and memberships (staff sell and use visits), classes with limited places.
- Every institution can add a cover image, about text, opening hours, WhatsApp and social links, a gallery and its own button wording.
Payments for rooms, events and packages are taken at the venue (staff mark them paid). Online Paystack payment still works for appointments.

## 5d. Look and feel

Update 5 adds a bolder look: deep-green and sun-gold palette, Bricolage Grotesque headlines with Figtree body text (Google Fonts), a built-in SVG icon set (`ICONS` and `ic()` in `js/core.js`), a new home page with type tiles, coloured organisation cards, a richer dashboard header and an Overview tab. Colours still come from tokens, so Light and Dark both follow.

### Appearance (Premium Light / Premium Dark)

Two separately designed themes, chosen from the sun/moon button in the top bar: **Light**, **Dark** or **System** (follows your device and switches live). The choice is saved in the browser (`bh_theme`) and applied before first paint, so there is no flash.

All colours live in `css/app.css` as semantic tokens (`--color-surface`, `--color-text`, `--accent`, `--success-*`, `--danger-*`, `--chart-1..6` and so on). Light tokens are in `:root`, dark tokens in `:root[data-theme="dark"]`. Components never use raw colours, so a new component only needs tokens. Institution brand colours are adjusted automatically (`setBrand` in `js/core.js`) so text stays readable on both themes. No database changes are needed.

## 6. Roles
- Admin (org owner or invited): everything for their institution.
- Receptionist: queue, walk-ins, check-in, bookings.
- Provider: only their own queue and bookings.
- Customer: own bookings via the account page.
- Platform super-admin: approve/suspend/verify institutions, plans, reports, reviews.

## 7. Features
Branches and departments, custom booking questions, double-booking prevention in the database, unified online + walk-in queue with live ticket page, wait estimates, waiting-room board, QR check-in (type, paste or camera), waitlist, reschedule/cancel, reviews (completed visits only), reports, favorites, audit log, CSV export, printable QR poster.

## 8. Honest notes
Tested: database logic (60 checks on local Postgres) and every screen with a mocked Supabase (73 checks). NOT tested against live services: real Supabase, Paystack, Resend, SMS, WhatsApp, the AI assistant, camera scanning, push-style alerts. Test each with a sandbox/test key first.
Not built: USSD, offline receptionist mode, automated subscription billing, WhatsApp template approval. Queue order is strictly arrival order.
Privacy: do not store clinical details in notes or custom questions; keep to what is needed to book.
