/* ===== platform super-admin: approve / verify organisations, reports, reviews, subscriptions ===== */
var P = null;

async function renderSuper() {
  var user = await getUser();
  if (!user) return authScreen('super');
  renderNav('<button class="btn sm ghost" data-act="signout">Sign out</button>');
  $('#brandName').textContent = 'Platform admin'; document.title = 'Platform admin';
  $('#app').innerHTML = '<div class="empty">Loading…</div>';
  var st = await sb.rpc('platform_stats');
  if (st.error) { $('#app').innerHTML = '<div class="card stack" style="max-width:560px;margin:30px auto"><h2>Not authorised</h2><p class="muted">' + esc(user.email) + ' is not a platform administrator. To make yourself one, run this in the Supabase SQL Editor:</p><code style="display:block;padding:10px;background:var(--bg);border-radius:10px;overflow-x:auto">insert into platform_admins values (\'' + esc(user.email) + '\');</code></div>'; return; }
  P = { stats: st.data, tab: (P && P.tab) || 'overview' };
  await loadSuper(); drawSuper();
}
async function loadSuper() {
  var r = await Promise.all([
    sb.rpc('platform_orgs'),
    sb.from('reports').select('*, organizations(name,slug)').order('created_at', { ascending: false }).limit(100),
    sb.from('reviews').select('*, organizations(name)').order('created_at', { ascending: false }).limit(100)
  ]);
  P.orgs = r[0].data || []; P.reports = r[1].data || []; P.reviews = r[2].data || [];
  var s = await sb.rpc('platform_stats'); if (!s.error) P.stats = s.data;
}
function drawSuper() {
  var st = P.stats, tabs = [['overview', 'Overview'], ['live', 'Live activity'], ['users', 'Users'], ['audit', 'Audit log'], ['allbk', 'All bookings'], ['orgs', 'Institutions (' + P.orgs.length + ')'], ['reports', 'Reports (' + st.open_reports + ')'], ['reviews', 'Reviews']];
  TAB_ICON = Object.assign({}, TAB_ICON, { overview: '📈', live: '🟢', users: '👥', audit: '🕑', allbk: '📅', orgs: '🏢', reports: '🚩', reviews: '⭐' });
  var icons = { overview: '📈', live: '🟢', users: '👥', audit: '🕑', allbk: '📅', orgs: '🏢', reports: '🚩', reviews: '⭐' };
  var side = bottomNav(tabs, P.tab, 'pTab') + '<aside class="side glass"><nav class="sidenav">' + tabs.map(function (t) { return '<button class="sidebtn ' + (P.tab === t[0] ? 'on' : '') + '" data-act="pTab" data-k="' + t[0] + '"><span class="ico">' + icons[t[0]] + '</span><span>' + t[1] + '</span></button>'; }).join('') + '</nav></aside>';
  $('#app').innerHTML = '<div class="dash">' + side + '<section class="dmain"><div style="margin-bottom:16px"><h1 style="font-size:26px">Platform admin</h1></div><div id="pane"></div></section></div>';
  ({ overview: superOverview, live: superLive, users: superUsers, audit: superAudit, allbk: superBookings, orgs: superOrgs, reports: superReports, reviews: superReviews })[P.tab]();
}
acts.pTab = function (el) { closeModal(); P.tab = el.dataset.k; drawSuper(); window.scrollTo(0, 0); };
function superOverview() {
  var st = P.stats, days = st.per_day || [], max = Math.max.apply(null, [1].concat(days.map(function (d) { return d.n; })));
  var pending = P.orgs.filter(function (o) { return o.status === 'pending'; });
  $('#pane').innerHTML = '<div class="stats">' + [['Institutions', st.orgs], ['Awaiting approval', st.orgs_pending], ['Verified', st.orgs_verified], ['Bookings (30d)', st.bookings_30d], ['Bookings (all)', st.bookings_total], ['Customers', st.customers], ['Open reports', st.open_reports]]
      .map(function (x) { return '<div class="card stat"><span class="muted small">' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('') + '</div>' +
    '<div class="card"><h3 style="margin-bottom:10px">New bookings per day (30 days)</h3><div class="bars" role="img" aria-label="Bookings per day">' + (days.map(function (d) { return '<i style="height:' + Math.max(3, d.n / max * 100) + '%" title="' + esc(d.day) + ': ' + d.n + '"></i>'; }).join('') || '<span class="muted">No bookings yet</span>') + '</div></div>' +
    (pending.length ? '<div class="card" style="margin-top:14px"><h3>Waiting for approval</h3>' + pending.map(function (o) { return '<div class="li"><div><b>' + esc(o.name) + '</b><div class="muted small">' + esc(o.type) + ' · ' + esc(o.owner_email || '') + '</div></div><div class="row"><button class="btn sm ok" data-act="orgStatus" data-id="' + o.id + '" data-s="approved">Approve</button><button class="btn sm danger" data-act="orgStatus" data-id="' + o.id + '" data-s="suspended">Reject</button></div></div>'; }).join('') + '</div>' : '');
}
function superOrgs() {
  $('#pane').innerHTML = '<div class="card tblwrap"><table class="tbl"><thead><tr><th>Institution</th><th>Status</th><th>Plan</th><th>30d</th><th>Rating</th><th>Reports</th><th></th></tr></thead><tbody>' +
    P.orgs.map(function (o) {
      return '<tr><td><b>' + esc(o.name) + '</b>' + (o.verified ? ' <span class="verified">✓</span>' : '') + '<div class="muted tiny">' + esc(o.type) + ' · ' + esc(o.owner_email || '') + '</div><a class="tiny" href="?org=' + esc(o.slug) + '" target="_blank">open page ↗</a></td>' +
        '<td>' + badge(o.status) + '</td>' +
        '<td><select data-change="orgPlan" data-id="' + o.id + '" style="min-height:34px;padding:4px 8px;width:auto">' + ['free', 'pro', 'business'].map(function (p) { return '<option ' + (o.plan === p ? 'selected' : '') + '>' + p + '</option>'; }).join('') + '</select>' +
        '<div class="tiny muted" style="margin-top:4px">until <input type="date" data-change="orgPlanEnd" data-id="' + o.id + '" value="' + (o.plan_expires_at ? esc(o.plan_expires_at.slice(0, 10)) : '') + '" style="min-height:30px;padding:2px 6px;width:auto"></div></td>' +
        '<td>' + o.bookings_30d + '<div class="tiny muted">' + o.bookings_total + ' total</div></td><td>' + (o.avg_rating ? o.avg_rating : '-') + '</td><td>' + (o.open_reports || 0) + '</td>' +
        '<td><div class="row nowrap">' + (o.status !== 'approved' ? '<button class="btn sm ok" data-act="orgStatus" data-id="' + o.id + '" data-s="approved">Approve</button>' : '<button class="btn sm danger" data-act="orgStatus" data-id="' + o.id + '" data-s="suspended">Suspend</button>') +
        '<button class="btn sm" data-act="orgVerify" data-id="' + o.id + '" data-v="' + (!o.verified) + '">' + (o.verified ? 'Unverify' : 'Verify') + '</button></div></td></tr>';
    }).join('') + '</tbody></table></div>';
}
acts.orgStatus = async function (el) { var r = await sb.from('organizations').update({ status: el.dataset.s }).eq('id', el.dataset.id); if (r.error) return toast(r.error.message); toast('Updated'); await loadSuper(); drawSuper(); };
acts.orgVerify = async function (el) { var r = await sb.from('organizations').update({ verified: el.dataset.v === 'true' }).eq('id', el.dataset.id); if (r.error) return toast(r.error.message); toast('Updated'); await loadSuper(); drawSuper(); };
changes.orgPlan = async function (el) { var r = await sb.from('organizations').update({ plan: el.value }).eq('id', el.dataset.id); toast(r.error ? r.error.message : 'Plan updated'); };
changes.orgPlanEnd = async function (el) { var r = await sb.from('organizations').update({ plan_expires_at: el.value ? new Date(el.value + 'T23:59:59Z').toISOString() : null }).eq('id', el.dataset.id); toast(r.error ? r.error.message : 'Saved'); };
function superReports() {
  $('#pane').innerHTML = '<div class="card">' + (P.reports.map(function (r) {
    return '<div class="li"><div><b>' + esc(r.reason) + '</b> ' + badge(r.status) + '<div class="small">' + esc(r.organizations ? r.organizations.name : '') + ' · <a href="?org=' + esc(r.organizations ? r.organizations.slug : '') + '" target="_blank">open ↗</a></div>' + (r.details ? '<div class="small muted">' + esc(r.details) + '</div>' : '') + '<div class="tiny muted">' + esc(new Date(r.created_at).toLocaleString()) + (r.reporter_email ? ' · ' + esc(r.reporter_email) : '') + '</div></div>' +
      '<div class="row">' + (r.status === 'open' ? '<button class="btn sm ok" data-act="repResolve" data-id="' + r.id + '">Resolve</button>' : '') + (r.organizations ? '<button class="btn sm danger" data-act="orgStatus" data-id="' + r.org_id + '" data-s="suspended">Suspend org</button>' : '') + '</div></div>';
  }).join('') || '<div class="empty">No reports. 🎉</div>') + '</div>';
}
acts.repResolve = async function (el) { await sb.from('reports').update({ status: 'resolved' }).eq('id', el.dataset.id); await loadSuper(); drawSuper(); };
function superReviews() {
  $('#pane').innerHTML = '<div class="card">' + (P.reviews.map(function (r) {
    return '<div class="li"><div>' + starsHtml(r.rating) + ' <b>' + esc(r.author_name || '') + '</b> <span class="muted small">on ' + esc(r.organizations ? r.organizations.name : '') + '</span> ' + (r.hidden ? badge('cancelled', 'hidden') : '') + '<div class="small">' + esc(r.comment || '') + '</div></div><button class="btn sm" data-act="revHide" data-id="' + r.id + '" data-h="' + (!r.hidden) + '">' + (r.hidden ? 'Show' : 'Hide') + '</button></div>';
  }).join('') || '<div class="empty">No reviews yet.</div>') + '</div>';
}
acts.revHide = async function (el) { await sb.from('reviews').update({ hidden: el.dataset.h === 'true' }).eq('id', el.dataset.id); await loadSuper(); drawSuper(); };


/* ---------- monitoring tabs (live data via security-definer functions) ---------- */
function myTz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } }
function when(iso) { return iso ? fmtDT(iso, validTz(myTz())) : 'never'; }
function ago(iso) { if (!iso) return 'never'; var m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; }
async function monitorLoad(name, args, render) {
  $('#pane').innerHTML = '<div class="empty">Loading…</div>';
  var r = await sb.rpc(name, args || {});
  if (P.tab === undefined) return;
  if (r.error) { $('#pane').innerHTML = '<div class="card stack"><h3>Monitoring not installed yet</h3><p class="muted small">' + esc(r.error.message) + '</p><p class="small">Open <b>database/monitoring.sql</b> from your project, paste it into the Supabase SQL Editor and run it once. Then refresh.</p></div>'; return; }
  render(r.data || []);
}
function superLive() {
  monitorLoad('platform_events', { p_limit: 200 }, async function (ev) {
    var h = await sb.rpc('platform_notification_health'), hd = h.data || [], cnt = function (s) { var x = hd.filter(function (r) { return r.status === s; })[0]; return x ? x.n : 0; };
    var logins = ev.filter(function (e) { return e.kind === 'login'; }).length, visits = ev.filter(function (e) { return e.kind === 'visit'; }).length;
    var today = ev.filter(function (e) { return Date.now() - new Date(e.created_at) < 864e5; });
    $('#pane').innerHTML = '<div class="stats">' + [['Visits (last 200 events)', visits], ['Sign-ins', logins], ['Events in 24h', today.length], ['Emails/SMS sent (7d)', cnt('sent')], ['Waiting to send', cnt('waiting')], ['Failed to send', cnt('failed')]]
      .map(function (x) { return '<div class="card stat"><span class="muted small">' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('') + '</div>' +
      '<div class="card"><div class="row between"><h3>Who is on the site</h3><button class="btn sm" data-act="pRefresh">↻ Refresh</button></div><p class="muted small">Newest first. No IP addresses are stored.</p>' +
      (ev.map(function (e) { return '<div class="li"><div>' + badge(e.kind === 'login' ? 'confirmed' : 'online', e.kind) + ' <b>' + esc(e.user_email || 'Visitor') + '</b> <span class="muted small">' + esc(e.path || '') + (e.org_name ? ' · ' + esc(e.org_name) : '') + ' · ' + esc(e.device || '') + '</span></div><span class="small muted">' + ago(e.created_at) + '</span></div>'; }).join('') || '<div class="empty">No activity yet. Open the site in another tab and refresh.</div>') + '</div>';
  });
}
acts.pRefresh = function () { drawSuper(); };
function superUsers() {
  monitorLoad('platform_users', {}, function (us) {
    $('#pane').innerHTML = '<div class="card tblwrap"><div class="row between"><h3>Everyone who has an account (' + us.length + ')</h3></div><table class="tbl"><thead><tr><th>Email</th><th>Role</th><th>Last sign-in</th><th>Joined</th><th>Verified</th></tr></thead><tbody>' +
      us.map(function (u) { return '<tr><td><b>' + esc(u.email || '') + '</b></td><td class="small">' + esc(u.roles || 'customer') + '</td><td class="small">' + ago(u.last_sign_in_at) + '<div class="tiny muted">' + (u.last_sign_in_at ? esc(when(u.last_sign_in_at)) : '') + '</div></td><td class="small">' + esc(when(u.created_at)) + '</td><td>' + (u.confirmed ? '✓' : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  });
}
function superAudit() {
  monitorLoad('platform_audit', { p_limit: 300 }, function (rows) {
    $('#pane').innerHTML = '<div class="card"><h3>Audit log, all institutions</h3><p class="muted small">Every change to services, providers, bookings, team and settings.</p>' +
      (rows.map(function (a) { return '<div class="li"><div><b>' + esc(a.action) + '</b> ' + esc(a.table_name) + ' <span class="muted small">by ' + esc(a.actor || 'system') + (a.org_name ? ' · ' + esc(a.org_name) : '') + '</span><div class="small muted">' + esc(a.summary || '') + '</div></div><span class="small muted">' + esc(when(a.created_at)) + '</span></div>'; }).join('') || '<div class="empty">Nothing logged yet.</div>') + '</div>';
  });
}
function superBookings() {
  monitorLoad('platform_bookings', { p_limit: 150 }, function (rows) {
    $('#pane').innerHTML = '<div class="card tblwrap"><h3>Latest bookings, all institutions</h3><table class="tbl"><thead><tr><th>Ref</th><th>Institution</th><th>Service</th><th>Status</th><th>Source</th><th>Slot</th><th>Created</th></tr></thead><tbody>' +
      rows.map(function (b) { return '<tr><td><b>' + esc(b.ref_code) + '</b></td><td>' + esc(b.org_name) + '</td><td>' + esc(b.service || '') + '</td><td>' + badge(b.status) + '</td><td>' + badge(b.source === 'walk_in' ? 'walk_in' : 'online', b.source === 'walk_in' ? 'walk-in' : 'online') + '</td><td class="small">' + esc(when(b.start_at)) + '</td><td class="small">' + ago(b.created_at) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  });
}
