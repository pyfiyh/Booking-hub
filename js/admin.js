/* ===== staff dashboard (admin / receptionist / provider) ===== */
var A = null;

var ROLE_TABS = {
  admin: [['bookings', 'Bookings'], ['queue', 'Queue'], ['services', 'Services'], ['providers', 'Providers & hours'], ['branches', 'Branches'], ['team', 'Team'], ['payments', 'Payments'], ['reports', 'Reports'], ['notifications', 'Notifications'], ['activity', 'Activity'], ['settings', 'Settings']],
  receptionist: [['queue', 'Queue'], ['bookings', 'Bookings']],
  provider: [['queue', 'My queue'], ['bookings', 'My bookings']]
};
var BOOKING_STATUSES = ['pending', 'confirmed', 'in_service', 'completed', 'no_show', 'cancelled'];

async function renderAdmin() {
  var user = await getUser();
  if (!user) return authScreen('staff');
  renderNav('<button class="btn sm ghost" data-act="signout">Sign out</button>');
  $('#app').innerHTML = '<div class="empty">Loading…</div>';
  var m = await sb.rpc('my_membership'), mem = m.data || [];
  if (!mem.length) return orgCreateScreen();
  var pick = (A && A.orgId && mem.filter(function (x) { return x.org_id === A.orgId; })[0]) || mem[0];
  var o = await sb.from('organizations').select('*').eq('id', pick.org_id).single();
  var prevTab = A && A.tab, prevFilter = A && A.filter;
  A = { user: user, orgId: pick.org_id, role: pick.role, provider_id: pick.provider_id, org: o.data, tab: prevTab, filter: prevFilter || 'upcoming',
        services: [], providers: [], branches: [], departments: [], avail: [], bookings: [], staff: [], notifs: [], audit: [], payments: [], reviews: [], waiting: [] };
  var tabs = tabsFor(A.role, A.org);
  if (!A.tab || !tabs.some(function (t) { return t[0] === A.tab; })) A.tab = tabs[0][0];
  setBrand(A.org.accent);
  $('#brandName').textContent = A.org.name; $('#brandLogo').innerHTML = A.org.logo_url ? '<img src="' + esc(A.org.logo_url) + '" alt="">' : esc(initials(A.org.name));
  document.title = 'Dashboard · ' + A.org.name;
  await loadAll(); drawAdmin(); subscribe();
}
var atz = function () { return tzOf(A.org); };
var acur = function () { return A.org.currency || CFG.CURRENCY; };
var pubLink = function () { return orgUrl(A.org.slug); };

async function loadBookings() {
  var since = new Date(Date.now() - 60 * 864e5).toISOString();
  var r = await sb.from('bookings').select('*, services(name,duration_min,price), providers(name)').eq('org_id', A.orgId).gte('start_at', since).order('start_at').limit(1500);
  A.bookings = r.data || [];
  var w = await sb.from('waitlist').select('id').eq('org_id', A.orgId).is('notified_at', null); A.waiting = w.data || [];
}
async function loadAll() {
  var o = A.orgId, admin = A.role === 'admin';
  var qs = [sb.from('services').select('*').eq('org_id', o).order('name'), sb.from('providers').select('*').eq('org_id', o).order('name'),
    sb.from('branches').select('*').eq('org_id', o).order('name'), sb.from('departments').select('*').eq('org_id', o).order('name')];
  if (admin) qs.push(sb.from('staff').select('*').eq('org_id', o).order('created_at'), sb.from('notifications').select('*').eq('org_id', o).order('created_at', { ascending: false }).limit(60),
    sb.from('audit_log').select('*').eq('org_id', o).order('created_at', { ascending: false }).limit(80), sb.from('payments').select('*').eq('org_id', o).order('created_at', { ascending: false }).limit(100),
    sb.from('reviews').select('rating,created_at').eq('org_id', o).eq('hidden', false));
  var r = await Promise.all(qs.concat([loadBookings()]));
  A.services = r[0].data || []; A.providers = r[1].data || []; A.branches = r[2].data || []; A.departments = r[3].data || [];
  if (admin) { A.staff = r[4].data || []; A.notifs = r[5].data || []; A.audit = r[6].data || []; A.payments = r[7].data || []; A.reviews = r[8].data || []; }
  var ids = A.providers.map(function (p) { return p.id; });
  A.avail = ids.length ? (await sb.from('availability').select('*').in('provider_id', ids)).data || [] : [];
}
var channel = null;
function subscribe() {
  if (channel) sb.removeChannel(channel);
  channel = sb.channel('bk-' + A.orgId).on('postgres_changes', { event: '*', schema: 'public', table: 'bookings', filter: 'org_id=eq.' + A.orgId }, async function () {
    if (!A) return; await loadBookings();
    if (!$('.overlay') && ['bookings', 'queue', 'payments', 'reports'].indexOf(A.tab) >= 0) drawTab();
  }).subscribe();
}
var PANES = {};
var TAB_ICON = {}; Object.keys(ICONS).forEach(function (k) { TAB_ICON[k] = ic(k, 20); });
function bottomNav(tabs, cur, act) {
  var main = tabs.slice(0, 4), rest = tabs.slice(4), inRest = rest.some(function (t) { return t[0] === cur; });
  return '<nav class="bnav glass" aria-label="Dashboard">' + main.map(function (t) {
    return '<button class="bbtn ' + (cur === t[0] ? 'on' : '') + '" data-act="' + act + '" data-k="' + t[0] + '"><span class="ico">' + (TAB_ICON[t[0]] || ic('overview', 20)) + '</span><span>' + esc(t[1].replace(/ \(\d+\)$/, '').split(' & ')[0]) + '</span></button>';
  }).join('') + (rest.length ? '<button class="bbtn ' + (inRest ? 'on' : '') + '" data-act="moreTabs" data-tabs=\'' + esc(JSON.stringify(rest)) + '\' data-cur="' + esc(cur) + '" data-tab-act="' + act + '"><span class="ico">' + ic('menu', 20) + '</span><span>More</span></button>' : '') + '</nav>';
}
acts.moreTabs = function (el) {
  var rest = JSON.parse(el.dataset.tabs), act = el.dataset.tabAct;
  modal('<h3 style="margin-bottom:12px">More</h3><div class="stack-sm">' + rest.map(function (t) {
    return '<button class="sidebtn ' + (el.dataset.cur === t[0] ? 'on' : '') + '" data-act="' + act + '" data-k="' + t[0] + '"><span class="ico">' + (TAB_ICON[t[0]] || ic('overview', 20)) + '</span><span>' + esc(t[1]) + '</span></button>';
  }).join('') + '</div>');
};
function sidebar(tabs, cur, act, user, extra) {
  return bottomNav(tabs, cur, act) + '<aside class="side glass"><nav class="sidenav" role="tablist">' + tabs.map(function (t) {
    return '<button class="sidebtn ' + (cur === t[0] ? 'on' : '') + '" data-act="' + act + '" data-k="' + t[0] + '"><span class="ico">' + (TAB_ICON[t[0]] || ic('overview', 20)) + '</span><span>' + t[1] + '</span></button>';
  }).join('') + '</nav>' + (extra || '') + '</aside>';
}
function drawAdmin() {
  var tabs = tabsFor(A.role, A.org), o = A.org;
  if (!tabs.some(function (t) { return t[0] === A.tab; })) A.tab = tabs[0][0];
  var extra = '<div class="sidefoot"><div class="small muted" style="word-break:break-all">' + esc(A.user.email) + '</div>' + badge(A.role === 'admin' ? 'confirmed' : 'pending', A.role) +
    '<a class="btn sm block" style="margin-top:10px" href="' + esc(pubLink()) + '" target="_blank">Public page ↗</a></div>';
  $('#app').innerHTML = '<div class="dash">' + sidebar(tabs, A.tab, 'tab', A.user, extra) + '<section class="dmain">' +
    '<header class="dhead" style="--t:' + typeStyle(o.type).c + '"><div class="dlogo">' + orgLogo(o, 'logo') + '<i class="livedot' + (o.status === 'approved' || !o.status ? ' on' : '') + '" title="' + (o.status === 'pending' ? 'Waiting for approval' : o.status === 'suspended' ? 'Suspended' : 'Live') + '"></i></div><div class="dinfo"><div class="dmeta"><span class="dtype">' + ic(typeStyle(o.type).ic, 15) + ' ' + esc(o.type || 'Organisation') + '</span><span class="dstat">' + (o.status === 'pending' ? 'Waiting for approval' : o.status === 'suspended' ? 'Suspended' : 'Live') + '</span></div><h1>' + esc(o.name) + (o.verified ? ' <span class="verified" title="Verified">✓</span>' : '') + '</h1><div class="dcrumb">' + esc((tabs.filter(function (t) { return t[0] === A.tab; })[0] || [0, ''])[1]) + '</div></div></header>' +
    (o.status === 'pending' ? '<div class="banner warn" style="margin-bottom:14px"><b>Waiting for approval.</b> Your page is not visible to the public until the platform team approves it.</div>' : '') +
    (o.status === 'suspended' ? '<div class="banner bad" style="margin-bottom:14px"><b>This organisation is suspended.</b> Contact the platform team.</div>' : '') +
    '<div id="pane"></div></section></div>';
  drawTab();
}
var qTimer = null;
function drawTab() {
  if (qTimer) { clearInterval(qTimer); qTimer = null; }
  (PANES[A.tab] || PANES.bookings)();
  if (A.tab === 'queue') qTimer = every(30000, function () { if (A && A.tab === 'queue' && $('#pane') && !$('.overlay')) PANES.queue(); });
}
acts.tab = function (el) { closeModal(); A.tab = el.dataset.k; drawAdmin(); window.scrollTo(0, 0); };
var providerName = function (id) { var p = A.providers.filter(function (x) { return x.id === id; })[0]; return p ? p.name : ''; };
function answersHtml(b) {
  var f = A.org.custom_fields || [], a = b.answers || {}, out = [];
  f.forEach(function (x) { var v = a[x.key]; if (v && v !== 'false') out.push(esc(x.label) + ': <b>' + esc(v === 'true' ? 'Yes' : v) + '</b>'); });
  return out.length ? '<div class="small muted" style="margin-top:3px">' + out.join(' · ') + '</div>' : '';
}

/* ================================================================ BOOKINGS */
PANES.bookings = function () {
  var tz = atz(), now = Date.now(), today = todayIn(tz), all = A.bookings, cur = acur();
  var active = function (b) { return ['pending', 'confirmed', 'in_service'].indexOf(b.status) >= 0; };
  var isToday = function (b) { return dateIn(b.start_at, tz) === today; };
  var missCount = {}; all.forEach(function (b) { if (b.status === 'no_show') missCount[b.customer_email] = (missCount[b.customer_email] || 0) + 1; });
  var stats = [['Today', all.filter(function (b) { return isToday(b) && b.status !== 'cancelled'; }).length], ['Upcoming', all.filter(function (b) { return active(b) && +new Date(b.start_at) > now; }).length],
    ['Need confirming', all.filter(function (b) { return b.status === 'pending' && b.payment_status !== 'unpaid'; }).length], ['Missed (60d)', all.filter(function (b) { return b.status === 'no_show'; }).length], ['On waitlist', A.waiting.length]];
  var F = { upcoming: function (b) { return active(b) && +new Date(b.end_at) > now - 3600e3; }, today: isToday, pending: function (b) { return b.status === 'pending'; }, unpaid: function (b) { return b.payment_status === 'unpaid'; }, missed: function (b) { return b.status === 'no_show'; }, all: function () { return true; } };
  var list = all.filter(F[A.filter] || F.upcoming); if (['missed', 'all'].indexOf(A.filter) >= 0) list = list.slice().reverse();
  $('#pane').innerHTML = '<div class="stats">' + stats.map(function (s) { return '<div class="card stat"><span class="muted small">' + s[0] + '</span><b>' + s[1] + '</b></div>'; }).join('') + '</div>' +
    '<div class="card"><div class="row between" style="margin-bottom:8px"><div class="chips">' + [['upcoming', 'Upcoming'], ['today', 'Today'], ['pending', 'Pending'], ['unpaid', 'Unpaid'], ['missed', 'Missed'], ['all', 'All']].map(function (c) { return '<button class="chip ' + (A.filter === c[0] ? 'on' : '') + '" data-act="filter" data-k="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div><button class="btn sm" data-act="exportCsv">⬇ Export CSV</button></div>' +
    '<p class="muted small" style="margin:0 0 6px">Set a visit to <b>Completed</b> when done. Bookings left open an hour after they end become <b>No-show</b> automatically and the customer is emailed a rebook link.</p>' +
    (list.map(function (b) {
      return '<div class="bk ' + (b.status === 'no_show' ? 'missed' : '') + '"><div><b>' + esc(fmt(b.start_at, tz, { weekday: 'short', day: 'numeric', month: 'short' })) + '</b><div class="muted small">' + (b.source === 'walk_in' ? 'Walk-in' : esc(fmtTime(b.start_at, tz) + ' – ' + fmtTime(b.end_at, tz))) + '</div></div>' +
        '<div><b>' + esc(b.customer_name) + '</b> ' + (b.queue_no ? '<span class="pill">#' + b.queue_no + '</span> ' : '') + (b.checked_in_at ? badge('completed', '✓ arrived ' + fmtTime(b.checked_in_at, tz)) : '') + (b.source === 'walk_in' ? ' ' + badge('walk_in', 'walk-in') : '') +
        ((missCount[b.customer_email] || 0) >= 2 ? ' <span class="badge b-no_show" title="Missed appointments in 60 days">⚠ missed ' + missCount[b.customer_email] + '×</span>' : '') +
        ' <span class="muted small">· ' + esc((b.services && b.services.name) || '') + ' with ' + esc((b.providers && b.providers.name) || '') + '</span>' +
        '<div class="muted small">' + esc(b.customer_email) + (b.customer_phone ? ' · ' + esc(b.customer_phone) : '') + ' · ref ' + esc(b.ref_code) + '</div>' + answersHtml(b) + (b.notes ? '<div class="small" style="margin-top:3px">“' + esc(b.notes) + '”</div>' : '') +
        (b.amount_due > 0 ? '<div class="small" style="margin-top:3px">' + money(b.amount_paid, cur) + ' / ' + money(b.amount_due, cur) + ' ' + badge(b.payment_status) + '</div>' : '') + '</div>' +
        '<div class="row"><select data-change="status" data-id="' + b.id + '" aria-label="Status" style="width:auto;min-height:36px;padding:6px 10px">' + BOOKING_STATUSES.map(function (s) { return '<option value="' + s + '" ' + (b.status === s ? 'selected' : '') + '>' + s.replace('_', ' ') + '</option>'; }).join('') + '</select>' +
        (b.amount_due > 0 && b.payment_status === 'unpaid' ? '<button class="btn sm ok" data-act="markPaid" data-id="' + b.id + '">Mark paid</button>' : '') +
        (b.source === 'online' ? '<button class="btn sm" data-act="staffResched" data-id="' + b.id + '">Reschedule</button>' : '') + '</div></div>';
    }).join('') || '<div class="empty">Nothing here yet.</div>') + '</div>';
};
acts.filter = function (el) { A.filter = el.dataset.k; PANES.bookings(); };
changes.status = async function (el) {
  var r = await sb.from('bookings').update({ status: el.value }).eq('id', el.dataset.id);
  if (r.error) toast(errMsg(r.error)); else if (el.value === 'no_show') toast('Marked missed. The customer is emailed a rebook link.');
  await loadBookings(); drawTab();
};
acts.markPaid = async function (el) {
  var b = A.bookings.filter(function (x) { return x.id === el.dataset.id; })[0];
  var r = await sb.from('bookings').update({ payment_status: 'paid', amount_paid: b.amount_due, pay_by: null, status: b.status === 'pending' ? 'confirmed' : b.status }).eq('id', b.id);
  if (r.error) return toast(errMsg(r.error)); toast('Marked as paid'); await loadBookings(); drawTab();
};
acts.exportCsv = function () {
  var tz = atz(), rows = [['Reference', 'Date', 'Time', 'Status', 'Source', 'Customer', 'Email', 'Phone', 'Service', 'Provider', 'Queue no', 'Amount due', 'Amount paid', 'Payment', 'Answers']];
  A.bookings.forEach(function (b) { rows.push([b.ref_code, dateIn(b.start_at, tz), fmtTime(b.start_at, tz), b.status, b.source, b.customer_name, b.customer_email, b.customer_phone, b.services && b.services.name, b.providers && b.providers.name, b.queue_no, b.amount_due, b.amount_paid, b.payment_status, JSON.stringify(b.answers || {})]); });
  downloadFile('bookings-' + A.org.slug + '.csv', csvOf(rows), 'text/csv');
};
acts.staffResched = function (el) {
  var b = A.bookings.filter(function (x) { return x.id === el.dataset.id; })[0], tz = atz();
  modal('<div class="row between" style="margin-bottom:6px"><h2>Reschedule</h2><button class="btn ghost sm" data-act="closeModal" aria-label="Close">✕</button></div><p class="muted small">' + esc(b.customer_name) + ' · ' + esc((b.services && b.services.name) || '') + ' with ' + esc((b.providers && b.providers.name) || '') + '<br>Currently ' + esc(fmtDT(b.start_at, tz)) + '. The customer is emailed the new time.</p><div id="spk"></div><div id="sbtn"></div>', true);
  picker($('#spk'), { tz: tz, avail: A.avail.filter(function (a) { return a.provider_id === b.provider_id; }), duration: (b.services && b.services.duration_min) || 30, providerId: b.provider_id, onPick: function (d) {
    $('#sbtn').innerHTML = '<button class="btn primary block" style="margin-top:12px" data-act="sConfirm">Move to ' + esc(fmtDT(d, tz)) + '</button>';
    acts.sConfirm = async function () {
      var dur = (b.services && b.services.duration_min) || 30, upd = { start_at: d.toISOString(), end_at: new Date(d.getTime() + dur * 60000).toISOString(), checked_in_at: null, queue_no: null, queue_date: null, called_at: null };
      if (['no_show', 'cancelled'].indexOf(b.status) >= 0) upd.status = 'pending';
      var r = await sb.from('bookings').update(upd).eq('id', b.id);
      if (r.error) return toast(errMsg(r.error)); closeModal(); toast('Rescheduled'); await loadBookings(); drawTab();
    };
  } });
};

/* ================================================================== QUEUE */
function parseCode(v) { v = String(v || '').trim(); try { var u = new URL(v); return (u.searchParams.get('ticket') || u.searchParams.get('manage') || '').toUpperCase(); } catch (e) { return v.toUpperCase(); } }
PANES.queue = function () {
  var tz = atz(), today = todayIn(tz), canWalkin = A.role !== 'provider';
  var provs = A.providers.filter(function (p) { return p.active && (A.role !== 'provider' || p.id === A.provider_id); });
  var live = A.bookings.filter(function (b) { return b.queue_date === today; });
  var expected = A.bookings.filter(function (b) { return b.source === 'online' && !b.checked_in_at && ['pending', 'confirmed'].indexOf(b.status) >= 0 && b.payment_status !== 'unpaid' && dateIn(b.start_at, tz) === today; });
  var cols = provs.map(function (p) {
    var serving = live.filter(function (b) { return b.provider_id === p.id && b.status === 'in_service'; })[0];
    var waiting = live.filter(function (b) { return b.provider_id === p.id && ['pending', 'confirmed'].indexOf(b.status) >= 0 && !b.called_at; }).sort(function (a, b) { return a.queue_no - b.queue_no; });
    var exp = expected.filter(function (b) { return b.provider_id === p.id; });
    return '<div class="card qcol"><div class="row between"><div class="row nowrap"><div class="avatar">' + esc(initials(p.name)) + '</div><div><h3>' + esc(p.name) + '</h3><div class="muted small">' + esc(p.title || '') + '</div></div></div><span class="pill">' + waiting.length + ' waiting</span></div>' +
      (serving ? '<div class="serving"><div class="small muted">Now serving</div><div class="row between"><div><b style="font-size:22px">#' + serving.queue_no + '</b> ' + esc(serving.customer_name) + '<div class="small muted">' + esc((serving.services && serving.services.name) || '') + ' · since ' + minsAgo(serving.called_at) + '</div></div>' +
        '<div class="row"><button class="btn sm ok" data-act="qFinish" data-id="' + serving.id + '">Complete</button><button class="btn sm danger" data-act="qAbsent" data-id="' + serving.id + '">No-show</button></div></div></div>' : '<div class="serving" style="border-style:dashed"><span class="muted">Nobody being served</span></div>') +
      '<button class="btn primary lg block" data-act="callNext" data-id="' + p.id + '" ' + (!waiting.length && !serving ? 'disabled' : '') + '>' + (waiting.length ? 'Call next · #' + waiting[0].queue_no : 'Finish current') + '</button>' +
      '<div>' + (waiting.map(function (b) {
        return '<div class="qitem"><div class="qno">#' + b.queue_no + '</div><div><b>' + esc(b.customer_name) + '</b> ' + (b.source === 'walk_in' ? badge('walk_in', 'walk-in') : '') + '<div class="small muted">' + esc((b.services && b.services.name) || '') + ' · waiting ' + minsAgo(b.checked_in_at) + '</div></div><button class="btn sm ghost danger" data-act="qAbsent" data-id="' + b.id + '" title="Remove from queue">✕</button></div>';
      }).join('') || '<div class="muted small" style="padding:8px 0">Queue is empty.</div>') + '</div>' +
      (exp.length ? '<details><summary class="small muted" style="cursor:pointer">Expected today, not arrived (' + exp.length + ')</summary>' + exp.map(function (b) { return '<div class="li"><div><b>' + esc(b.customer_name) + '</b><div class="small muted">' + esc(fmtTime(b.start_at, tz)) + ' · ' + esc((b.services && b.services.name) || '') + '</div></div><button class="btn sm" data-act="qArrive" data-id="' + b.id + '">Check in</button></div>'; }).join('') + '</details>' : '') + '</div>';
  }).join('');
  $('#pane').innerHTML = '<div class="cols" style="margin-bottom:14px"><div class="card"><h3 style="margin-bottom:10px">Check in a ticket</h3><form data-form="scan" class="row nowrap"><input name="code" placeholder="Type or scan the reference / paste the ticket link" autocomplete="off" aria-label="Ticket code"><button class="btn primary" type="submit">Check in</button><button class="btn" type="button" data-act="scanCam" title="Scan QR with camera">📷</button></form></div>' +
    (canWalkin ? '<div class="card"><h3 style="margin-bottom:10px">Register a walk-in</h3><form data-form="walkin" class="stack-sm"><div class="two"><input name="name" placeholder="Name" required aria-label="Name"><input name="phone" type="tel" placeholder="Phone (optional)" aria-label="Phone"></div>' +
      '<div class="two"><select name="service" required aria-label="Service">' + A.services.filter(function (s) { return s.active; }).map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('') + '</select><select name="provider" required aria-label="Provider">' + provs.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + '</option>'; }).join('') + '</select></div><button class="btn primary" type="submit">Add to queue &amp; print ticket</button></form></div>' : '') + '</div>' +
    '<div class="row between" style="margin-bottom:10px"><span class="muted small">Online bookings and walk-ins share one queue, in order of arrival.</span><a class="btn sm" href="' + esc(pubLink() + '&board=1') + '" target="_blank">📺 Open waiting-room display ↗</a></div>' +
    '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(310px,1fr));align-items:start">' + (cols || '<div class="card empty">Add a provider first (Providers &amp; hours).</div>') + '</div>';
};
acts.callNext = async function (el) {
  el.disabled = true; var r = await sb.rpc('call_next', { p_provider: el.dataset.id });
  if (r.error) toast(r.error.message); else toast(r.data ? 'Calling #' + r.data : 'Nobody is waiting');
  await loadBookings(); PANES.queue();
};
acts.qFinish = async function (el) { await sb.from('bookings').update({ status: 'completed' }).eq('id', el.dataset.id); await loadBookings(); PANES.queue(); };
acts.qAbsent = async function (el) { await sb.from('bookings').update({ status: 'no_show' }).eq('id', el.dataset.id); await loadBookings(); PANES.queue(); };
acts.qArrive = function (el) { var b = A.bookings.filter(function (x) { return x.id === el.dataset.id; })[0]; return handleCode(b.ref_code); };
forms.scan = async function (f) { var c = f.code.value; f.code.value = ''; await handleCode(c); };
async function handleCode(raw) {
  var code = parseCode(raw); if (!code) return;
  var b = A.bookings.filter(function (x) { return x.ref_code === code; })[0];
  if (!b) { await loadBookings(); b = A.bookings.filter(function (x) { return x.ref_code === code; })[0]; }
  if (!b) return toast('No booking found for ' + code);
  if (['pending', 'confirmed'].indexOf(b.status) < 0) return toast('This ticket is ' + b.status.replace('_', ' '));
  if (b.checked_in_at) return toast('Already checked in as #' + b.queue_no);
  if (b.payment_status === 'unpaid') return toast('Payment is still outstanding for this booking');
  if (b.source === 'online' && dateIn(b.start_at, atz()) !== todayIn(atz()) && !confirm('This booking is on ' + dateIn(b.start_at, atz()) + '. Check in anyway?')) return;
  var r = await sb.from('bookings').update({ checked_in_at: new Date().toISOString() }).eq('id', b.id);
  if (r.error) return toast(errMsg(r.error));
  await loadBookings(); var nb = A.bookings.filter(function (x) { return x.id === b.id; })[0];
  toast('Checked in: #' + (nb && nb.queue_no) + ' ' + b.customer_name); if (A.tab === 'queue' || A.tab === 'bookings') drawTab();
}
acts.scanCam = async function () {
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices) return toast('Camera scanning is not supported in this browser. Type the code instead.');
  var stream; try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch (e) { return toast('Camera permission was denied'); }
  modal('<div class="row between"><h2>Scan ticket</h2><button class="btn ghost sm" data-act="closeModal" aria-label="Close">✕</button></div><video id="cam" playsinline muted style="width:100%;border-radius:14px;margin-top:10px;background:#000"></video><p class="small muted">Point the camera at the ticket QR code.</p>');
  var v = $('#cam'); v.srcObject = stream; try { await v.play(); } catch (e) {}
  var det = new BarcodeDetector({ formats: ['qr_code'] }), alive = true;
  onModalClose = function () { alive = false; stream.getTracks().forEach(function (t) { t.stop(); }); };
  (async function loop() { while (alive) { try { var c = await det.detect(v); if (c.length) { var code = c[0].rawValue; closeModal(); handleCode(code); return; } } catch (e) {} await new Promise(function (r) { setTimeout(r, 300); }); } })();
};
forms.walkin = async function (f) {
  var r = await sb.rpc('register_walkin', { p_provider: f.provider.value, p_service: f.service.value, p_name: f.name.value, p_phone: f.phone.value || null, p_email: null });
  if (r.error) return toast(r.error.message);
  await loadBookings(); var b = A.bookings.filter(function (x) { return x.ref_code === r.data; })[0] || {};
  modal('<div class="printable center stack"><h2>' + esc(A.org.name) + '</h2><div style="font-size:84px;font-weight:800;letter-spacing:-.04em;line-height:1">#' + esc(b.queue_no) + '</div><div><b>' + esc(f.name.value) + '</b><div class="muted">' + esc((b.services && b.services.name) || '') + ' · ' + esc(providerName(b.provider_id)) + '</div></div>' +
    '<div>' + qrBox(ticketUrl(A.org.slug, r.data)) + '</div><div class="codebig">' + esc(r.data) + '</div><div class="small muted">Scan to follow your place in the queue from your phone</div></div>' +
    '<div class="row noprint" style="justify-content:center;margin-top:14px"><button class="btn primary" onclick="window.print()">Print ticket</button><button class="btn" data-act="closeModal">Done</button></div>');
  f.reset(); if (A.tab === 'queue') PANES.queue();
};

/* =============================================================== SERVICES */
PANES.services = function () {
  var cur = acur();
  $('#pane').innerHTML = '<div class="cols"><div class="card"><h3 style="margin-bottom:12px">Your services</h3>' + (A.services.map(function (s) {
    var dep = A.departments.filter(function (d) { return d.id === s.department_id; })[0];
    return '<div class="li"><div><b>' + esc(s.name) + '</b> ' + (s.active ? '' : badge('cancelled', 'paused')) + '<div class="muted small">' + s.duration_min + ' min' + (s.price != null ? ' · ' + money(s.price, cur) : '') + (dep ? ' · ' + esc(dep.name) : '') + (s.payment_mode !== 'none' ? ' · ' + (s.payment_mode === 'full' ? 'pay in full' : 'deposit ' + money(s.deposit_amount, cur)) : '') + (s.description ? ' · ' + esc(s.description) : '') + '</div></div>' +
      '<div class="row"><button class="btn sm" data-act="togSvc" data-id="' + s.id + '">' + (s.active ? 'Pause' : 'Resume') + '</button><button class="btn sm danger" data-act="delSvc" data-id="' + s.id + '">Delete</button></div></div>';
  }).join('') || '<div class="empty">Add your first service →</div>') + '</div>' +
    '<div class="card"><h3 style="margin-bottom:12px">Add a service</h3><form data-form="svc" class="stack-sm"><div class="field"><label>Name</label><input name="name" required placeholder="General consultation / Table for 2 / Haircut"></div>' +
    '<div class="two"><div class="field"><label>Duration (min)</label><input name="duration_min" type="number" min="5" max="480" step="5" value="30" required></div><div class="field"><label>Price (optional)</label><input name="price" type="number" min="0" step="0.01"></div></div>' +
    (A.departments.length ? '<div class="field"><label>Department</label><select name="department_id"><option value="">Any</option>' + A.departments.map(function (d) { return '<option value="' + d.id + '">' + esc(d.name) + '</option>'; }).join('') + '</select></div>' : '') +
    (CFG.PAYMENTS ? '<div class="two"><div class="field"><label>Online payment</label><select name="payment_mode"><option value="none">None (pay at venue)</option><option value="deposit">Deposit</option><option value="full">Full amount</option></select></div><div class="field"><label>Deposit amount</label><input name="deposit_amount" type="number" min="0" step="0.01"></div></div>' : '<p class="tiny muted">Online payments are off. Set <code>PAYMENTS: true</code> in config.js after deploying the Paystack functions.</p>') +
    '<div class="field"><label>Description (optional)</label><input name="description"></div><button class="btn primary" type="submit">Add service</button></form></div></div>';
};
forms.svc = async function (f) {
  var v = Object.fromEntries(new FormData(f)), mode = v.payment_mode || 'none';
  if (mode === 'deposit' && !(+v.deposit_amount > 0)) return toast('Enter a deposit amount');
  if (mode === 'full' && !(+v.price > 0)) return toast('Set a price to charge in full');
  var r = await sb.from('services').insert({ org_id: A.orgId, name: v.name.trim(), duration_min: +v.duration_min, price: v.price === '' ? null : +v.price, description: v.description || null, department_id: v.department_id || null, payment_mode: mode, deposit_amount: mode === 'deposit' ? +v.deposit_amount : null });
  if (r.error) return toast(r.error.message); await loadAll(); PANES.services();
};
acts.togSvc = async function (el) { var s = A.services.filter(function (x) { return x.id === el.dataset.id; })[0]; await sb.from('services').update({ active: !s.active }).eq('id', s.id); await loadAll(); PANES.services(); };
acts.delSvc = async function (el) { if (!confirm('Delete this service?')) return; var r = await sb.from('services').delete().eq('id', el.dataset.id); if (r.error) toast('This service has bookings. Pause it instead.'); await loadAll(); PANES.services(); };

/* ========================================================= PROVIDERS & HOURS */
function hoursSummary(pid) {
  var rows = A.avail.filter(function (a) { return a.provider_id === pid; }); if (!rows.length) return '<span class="hours">No hours set: not bookable yet</span>';
  return ORDER.map(function (d) { var r = rows.filter(function (a) { return a.weekday === d; }).sort(function (a, b) { return a.start_time.localeCompare(b.start_time); }); return r.length ? '<div class="hours"><b>' + DAYS[d] + '</b> ' + r.map(function (x) { return hhmm(x.start_time) + '–' + hhmm(x.end_time); }).join(', ') + '</div>' : ''; }).join('');
}
var optList = function (arr, sel, blank) { return '<option value="">' + blank + '</option>' + arr.map(function (x) { return '<option value="' + x.id + '" ' + (x.id === sel ? 'selected' : '') + '>' + esc(x.name) + '</option>'; }).join(''); };
PANES.providers = function () {
  $('#pane').innerHTML = '<div class="grid">' + A.providers.map(function (p) {
    return '<div class="card"><div class="row between"><div class="row nowrap"><div class="avatar">' + esc(initials(p.name)) + '</div><div><h3>' + esc(p.name) + ' ' + (p.active ? '' : badge('cancelled', 'paused')) + '</h3><div class="muted small">' + esc(p.title || '') + ' · ' + (p.service_ids && p.service_ids.length ? p.service_ids.map(function (id) { var s = A.services.filter(function (x) { return x.id === id; })[0]; return esc(s ? s.name : ''); }).join(', ') : 'all services') + '</div></div></div>' +
      '<div class="row"><button class="btn sm" data-act="togProv" data-id="' + p.id + '">' + (p.active ? 'Pause' : 'Resume') + '</button><button class="btn sm danger" data-act="delProv" data-id="' + p.id + '">Delete</button></div></div>' +
      (A.branches.length || A.departments.length ? '<div class="two" style="margin-top:12px">' + (A.branches.length ? '<select data-change="provBranch" data-id="' + p.id + '" aria-label="Branch">' + optList(A.branches, p.branch_id, 'All branches') + '</select>' : '') + (A.departments.length ? '<select data-change="provDept" data-id="' + p.id + '" aria-label="Department">' + optList(A.departments, p.department_id, 'No department') + '</select>' : '') + '</div>' : '') + '<hr>' +
      '<div class="cols"><div>' + hoursSummary(p.id) + '<button class="btn sm ghost danger" data-act="clearHours" data-id="' + p.id + '" style="margin-top:6px">Clear hours</button></div>' +
      '<form data-form="hours" data-id="' + p.id + '" class="stack-sm"><label>Set weekly hours</label><div class="days">' + ORDER.map(function (d) { return '<label><input type="checkbox" name="day" value="' + d + '" ' + (d >= 1 && d <= 5 ? 'checked' : '') + '>' + DAYS[d] + '</label>'; }).join('') + '</div>' +
      '<div class="two"><input name="start" type="time" value="09:00" required aria-label="Start"><input name="end" type="time" value="17:00" required aria-label="End"></div><label class="check"><input type="checkbox" name="extra"> <span>Add as extra block (e.g. after a lunch break) instead of replacing</span></label><button class="btn sm primary" type="submit">Apply hours</button></form></div></div>';
  }).join('') + '<div class="card"><h3 style="margin-bottom:6px">Add a provider</h3><p class="muted small" style="margin-bottom:10px">A doctor, lecturer, stylist, table, room: anything people can book.</p><form data-form="prov" class="stack-sm">' +
    '<div class="two"><div class="field"><label>Name</label><input name="name" required placeholder="Dr. Mensah / Table 4"></div><div class="field"><label>Title / detail</label><input name="title" placeholder="Cardiologist / Seats 4"></div></div>' +
    (orgFeatures(A.org).tables ? '<div class="field"><label>Seats (for tables)</label><input name="capacity" type="number" min="1" max="50" placeholder="4"></div>' : '') +
    (A.branches.length || A.departments.length ? '<div class="two">' + (A.branches.length ? '<select name="branch_id" aria-label="Branch">' + optList(A.branches, null, 'All branches') + '</select>' : '') + (A.departments.length ? '<select name="department_id" aria-label="Department">' + optList(A.departments, null, 'No department') + '</select>' : '') + '</div>' : '') +
    '<div class="field"><label>Offers (leave empty for all services)</label><div class="days">' + (A.services.map(function (s) { return '<label><input type="checkbox" name="svc" value="' + s.id + '">' + esc(s.name) + '</label>'; }).join('') || '<span class="muted small">Add services first</span>') + '</div></div><button class="btn primary" type="submit">Add provider</button></form></div></div>';
};
forms.prov = async function (f) {
  var fd = new FormData(f);
  var r = await sb.from('providers').insert({ org_id: A.orgId, name: fd.get('name').trim(), title: fd.get('title') || null, service_ids: fd.getAll('svc'), branch_id: fd.get('branch_id') || null, department_id: fd.get('department_id') || null, capacity: fd.get('capacity') ? +fd.get('capacity') : null });
  if (r.error) return toast(r.error.message); await loadAll(); PANES.providers();
};
changes.provBranch = async function (el) { await sb.from('providers').update({ branch_id: el.value || null }).eq('id', el.dataset.id); await loadAll(); };
changes.provDept = async function (el) { await sb.from('providers').update({ department_id: el.value || null }).eq('id', el.dataset.id); await loadAll(); };
forms.hours = async function (f) {
  var pid = f.dataset.id, days = Array.from(f.querySelectorAll('[name=day]:checked')).map(function (x) { return +x.value; }), s = f.start.value, e = f.end.value;
  if (!days.length || s >= e) return toast('Pick at least one day and a valid time range');
  if (!f.extra.checked) await sb.from('availability').delete().eq('provider_id', pid).in('weekday', days);
  var r = await sb.from('availability').insert(days.map(function (w) { return { provider_id: pid, weekday: w, start_time: s, end_time: e }; }));
  if (r.error) return toast(r.error.message); toast('Hours saved'); await loadAll(); PANES.providers();
};
acts.clearHours = async function (el) { await sb.from('availability').delete().eq('provider_id', el.dataset.id); await loadAll(); PANES.providers(); };
acts.togProv = async function (el) { var p = A.providers.filter(function (x) { return x.id === el.dataset.id; })[0]; await sb.from('providers').update({ active: !p.active }).eq('id', p.id); await loadAll(); PANES.providers(); };
acts.delProv = async function (el) { if (!confirm('Delete this provider AND all of their bookings? Pausing is safer.')) return; await sb.from('providers').delete().eq('id', el.dataset.id); await loadAll(); PANES.providers(); };

/* ============================================== BRANCHES & DEPARTMENTS */
PANES.branches = function () {
  $('#pane').innerHTML = '<div class="cols"><div class="card"><h3 style="margin-bottom:6px">Branches</h3><p class="muted small" style="margin-bottom:8px">Several locations under one account. With two or more, customers choose a branch first.</p>' +
    (A.branches.map(function (b) { return '<div class="li"><div><b>' + esc(b.name) + '</b><div class="muted small">' + esc(b.address || '') + (b.phone ? ' · ' + esc(b.phone) : '') + '</div></div><button class="btn sm danger" data-act="delBranch" data-id="' + b.id + '">Delete</button></div>'; }).join('') || '<div class="muted small">No branches yet. A single location needs none.</div>') +
    '<form data-form="branch" class="stack-sm" style="margin-top:14px"><div class="two"><input name="name" placeholder="Branch name" required aria-label="Branch name"><input name="phone" placeholder="Phone" aria-label="Phone"></div><input name="address" placeholder="Address" aria-label="Address"><button class="btn primary" type="submit">Add branch</button></form></div>' +
    '<div class="card"><h3 style="margin-bottom:6px">Departments</h3><p class="muted small" style="margin-bottom:8px">e.g. Cardiology, Dental, Admissions. Used to group services and providers.</p>' +
    (A.departments.map(function (d) { var br = A.branches.filter(function (b) { return b.id === d.branch_id; })[0]; return '<div class="li"><div><b>' + esc(d.name) + '</b><div class="muted small">' + esc(br ? br.name : 'All branches') + '</div></div><button class="btn sm danger" data-act="delDept" data-id="' + d.id + '">Delete</button></div>'; }).join('') || '<div class="muted small">No departments yet.</div>') +
    '<form data-form="dept" class="stack-sm" style="margin-top:14px"><div class="two"><input name="name" placeholder="Department name" required aria-label="Department name">' + (A.branches.length ? '<select name="branch_id" aria-label="Branch">' + optList(A.branches, null, 'All branches') + '</select>' : '<span></span>') + '</div><button class="btn primary" type="submit">Add department</button></form></div></div>';
};
forms.branch = async function (f) { var r = await sb.from('branches').insert({ org_id: A.orgId, name: f.name.value.trim(), address: f.address.value || null, phone: f.phone.value || null }); if (r.error) return toast(r.error.message); await loadAll(); PANES.branches(); };
forms.dept = async function (f) { var r = await sb.from('departments').insert({ org_id: A.orgId, name: f.name.value.trim(), branch_id: (f.branch_id && f.branch_id.value) || null }); if (r.error) return toast(r.error.message); await loadAll(); PANES.branches(); };
acts.delBranch = async function (el) { if (!confirm('Delete this branch? Providers keep working and become available at all branches.')) return; await sb.from('branches').delete().eq('id', el.dataset.id); await loadAll(); PANES.branches(); };
acts.delDept = async function (el) { await sb.from('departments').delete().eq('id', el.dataset.id); await loadAll(); PANES.branches(); };

/* ==================================================================== TEAM */
PANES.team = function () {
  var help = { admin: 'Everything, including settings and money', receptionist: 'Bookings, check-in, walk-ins and the queue', provider: 'Only their own bookings and queue' };
  $('#pane').innerHTML = '<div class="cols"><div class="card"><h3 style="margin-bottom:8px">Your team</h3><div class="li"><div><b>' + esc(A.user.email) + '</b><div class="muted small">You (owner)</div></div>' + badge('confirmed', 'admin') + '</div>' +
    (A.staff.map(function (s) { var p = A.providers.filter(function (x) { return x.id === s.provider_id; })[0]; return '<div class="li"><div><b>' + esc(s.email) + '</b><div class="muted small">' + esc(s.role) + (p ? ' · ' + esc(p.name) : '') + ' · ' + esc(help[s.role]) + '</div></div><button class="btn sm danger" data-act="delStaff" data-id="' + s.id + '">Remove</button></div>'; }).join('')) + '</div>' +
    '<div class="card"><h3 style="margin-bottom:8px">Invite someone</h3><p class="muted small" style="margin-bottom:10px">They sign in at <b>Staff</b> with this email (creating an account if needed) and see only what their role allows.</p>' +
    '<form data-form="staff" class="stack-sm"><input name="email" type="email" placeholder="Email" required aria-label="Email"><select name="role" data-change="staffRole" aria-label="Role"><option value="receptionist">Receptionist: ' + help.receptionist + '</option><option value="provider">Provider / doctor: ' + help.provider + '</option><option value="admin">Admin: ' + help.admin + '</option></select>' +
    '<select name="provider_id" id="staffProv" class="hidden" aria-label="Which provider"><option value="">Which provider are they?</option>' + A.providers.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + '</option>'; }).join('') + '</select><button class="btn primary" type="submit">Add to team</button></form></div></div>';
};
changes.staffRole = function (el) { $('#staffProv').classList.toggle('hidden', el.value !== 'provider'); };
forms.staff = async function (f) {
  if (f.role.value === 'provider' && !f.provider_id.value) return toast('Choose which provider this person is');
  var r = await sb.from('staff').insert({ org_id: A.orgId, email: f.email.value.trim().toLowerCase(), role: f.role.value, provider_id: f.role.value === 'provider' ? f.provider_id.value : null });
  if (r.error) return toast(r.error.code === '23505' ? 'That email is already on the team' : r.error.message); toast('Added'); await loadAll(); PANES.team();
};
acts.delStaff = async function (el) { if (!confirm('Remove this person?')) return; await sb.from('staff').delete().eq('id', el.dataset.id); await loadAll(); PANES.team(); };

/* ================================================================ PAYMENTS */
PANES.payments = function () {
  var cur = acur(), bs = A.bookings.filter(function (b) { return b.amount_due > 0; });
  var collected = bs.reduce(function (a, b) { return a + Number(b.amount_paid); }, 0);
  var owed = bs.filter(function (b) { return b.payment_status === 'unpaid' && ['pending', 'confirmed', 'in_service'].indexOf(b.status) >= 0; }).reduce(function (a, b) { return a + Number(b.amount_due) - Number(b.amount_paid); }, 0);
  var refunds = A.payments.filter(function (p) { return p.status === 'needs_refund' || p.status === 'mismatch'; });
  $('#pane').innerHTML = (CFG.PAYMENTS ? '' : '<div class="banner warn" style="margin-bottom:14px">Online payments are switched off. Deploy the Paystack functions and set <code>PAYMENTS: true</code> in config.js (see README). Manual "Mark paid" still works.</div>') +
    '<div class="stats">' + [['Collected (60d)', money(collected, cur)], ['Outstanding', money(owed, cur)], ['Paid bookings', bs.filter(function (b) { return b.payment_status === 'paid'; }).length], ['Needs attention', refunds.length]].map(function (s) { return '<div class="card stat"><span class="muted small">' + s[0] + '</span><b style="font-size:24px">' + s[1] + '</b></div>'; }).join('') + '</div>' +
    (refunds.length ? '<div class="banner bad" style="margin-bottom:14px"><b>Refund or review needed:</b> ' + refunds.map(function (p) { return esc(p.reference) + ' (' + esc(p.status.replace('_', ' ')) + ')'; }).join(', ') + '. Refund these in your Paystack dashboard.</div>' : '') +
    '<div class="card tblwrap"><h3 style="margin-bottom:8px">Payments</h3><table class="tbl"><thead><tr><th>Date</th><th>Customer</th><th>Service</th><th>Due</th><th>Paid</th><th>Status</th></tr></thead><tbody>' +
    (bs.slice().reverse().map(function (b) { return '<tr><td>' + esc(dateIn(b.created_at, atz())) + '</td><td>' + esc(b.customer_name) + '</td><td>' + esc((b.services && b.services.name) || '') + '</td><td>' + money(b.amount_due, cur) + '</td><td>' + money(b.amount_paid, cur) + '</td><td>' + badge(b.payment_status) + '</td></tr>'; }).join('') || '<tr><td colspan="6" class="muted">No paid services yet.</td></tr>') + '</tbody></table></div>';
};

/* ================================================================= REPORTS */
function hbars(rows) {
  var max = Math.max.apply(null, [1].concat(rows.map(function (r) { return r[1]; })));
  return rows.map(function (r) { return '<div class="hbar"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(r[0]) + '</span><span class="track"><i style="width:' + (r[1] / max * 100) + '%"></i></span><b>' + r[1] + '</b></div>'; }).join('') || '<p class="muted small">No data yet.</p>';
}
PANES.reports = function () {
  var tz = atz(), cur = acur(), all = A.bookings.filter(function (b) { return b.status !== 'cancelled'; });
  var done = all.filter(function (b) { return b.status === 'completed'; }).length, miss = all.filter(function (b) { return b.status === 'no_show'; }).length;
  var rate = done + miss ? Math.round(miss / (done + miss) * 100) : 0;
  var waits = all.filter(function (b) { return b.checked_in_at && b.called_at; }).map(function (b) { return (new Date(b.called_at) - new Date(b.checked_in_at)) / 60000; });
  var svc = all.filter(function (b) { return b.called_at && b.finished_at; }).map(function (b) { return (new Date(b.finished_at) - new Date(b.called_at)) / 60000; });
  var avg = function (a) { return a.length ? Math.round(a.reduce(function (x, y) { return x + y; }, 0) / a.length) : null; };
  var revenue = A.bookings.reduce(function (a, b) { return a + Number(b.amount_paid || 0); }, 0);
  var rv = A.reviews, rvAvg = rv.length ? rv.reduce(function (a, b) { return a + b.rating; }, 0) / rv.length : 0;
  var today = todayIn(tz), days = Array.from({ length: 30 }, function (_, i) { return addDays(today, i - 29); }), perDay = {};
  all.forEach(function (b) { var d = dateIn(b.start_at, tz); perDay[d] = (perDay[d] || 0) + 1; });
  var dmax = Math.max.apply(null, [1].concat(days.map(function (d) { return perDay[d] || 0; })));
  var count = function (fn) { var m = {}; all.forEach(function (b) { var k = fn(b); if (k) m[k] = (m[k] || 0) + 1; }); return Object.keys(m).map(function (k) { return [k, m[k]]; }).sort(function (a, b) { return b[1] - a[1]; }); };
  var wd = [0, 0, 0, 0, 0, 0, 0], hr = {}; all.forEach(function (b) { wd[dayDate(dateIn(b.start_at, tz)).getUTCDay()]++; var h = localHour(b.start_at, tz); hr[h] = (hr[h] || 0) + 1; });
  var peak = Object.keys(hr).sort(function (a, b) { return hr[b] - hr[a]; })[0];
  var tiles = [['Bookings (60d)', all.length], ['Completed', done], ['No-show rate', rate + '%'], ['Walk-ins', all.filter(function (b) { return b.source === 'walk_in'; }).length], ['Avg wait', avg(waits) != null ? avg(waits) + ' min' : '-'], ['Avg visit', avg(svc) != null ? avg(svc) + ' min' : '-'], ['Revenue', money(revenue, cur)], ['Rating', rv.length ? rvAvg.toFixed(1) + ' ★ (' + rv.length + ')' : '-']];
  $('#pane').innerHTML = '<div class="stats">' + tiles.map(function (t) { return '<div class="card stat"><span class="muted small">' + t[0] + '</span><b style="font-size:24px">' + t[1] + '</b></div>'; }).join('') + '</div>' +
    '<div class="card"><h3 style="margin-bottom:10px">Bookings per day (last 30 days)</h3><div class="bars" role="img" aria-label="Bookings per day">' + days.map(function (d) { var n = perDay[d] || 0; return '<i style="height:' + Math.max(2, n / dmax * 100) + '%" title="' + esc(d) + ': ' + n + '"></i>'; }).join('') + '</div></div>' +
    '<div class="cols" style="margin-top:14px"><div class="card"><h3>Top services</h3>' + hbars(count(function (b) { return b.services && b.services.name; }).slice(0, 6)) + '</div><div class="card"><h3>By provider</h3>' + hbars(count(function (b) { return b.providers && b.providers.name; }).slice(0, 6)) + '</div>' +
    '<div class="card"><h3>Busiest weekday</h3>' + hbars(ORDER.map(function (d) { return [DAYS[d], wd[d]]; })) + (peak != null ? '<p class="small muted" style="margin-top:8px">Peak hour: <b>' + peak + ':00</b></p>' : '') + '</div></div>' +
    '<div class="row" style="margin-top:14px"><button class="btn" data-act="exportCsv">⬇ Export bookings (CSV)</button></div>';
};

/* ============================================================ NOTIFICATIONS */
PANES.notifications = function () {
  var tz = atz(), st = function (n) { return n.sent_at ? badge('sent') : n.attempts >= 5 ? badge('failed') : badge('queued'); };
  $('#pane').innerHTML = '<div class="card"><h3>Notifications</h3><p class="muted small">Sent automatically: booking received, confirmed, 24h and 2h reminders, rescheduled, cancelled, a rebook link when someone misses their slot, and waitlist alerts. You also get an email for each new booking. Text/WhatsApp go out only for customers who opted in.</p>' +
    (A.notifs.map(function (n) { return '<div class="li"><div><b>' + esc(n.subject) + '</b><div class="muted small">' + esc(fmt(n.created_at, tz, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) + ' · ' + esc(n.kind.replace('_', ' ')) + ' → ' + esc(n.to_email) + (n.to_phone ? ' / ' + esc(n.to_phone) : '') + ((n.channels_sent || []).length ? ' · via ' + esc(n.channels_sent.join(', ')) : '') + (n.error ? ' · ' + esc(n.error.slice(0, 80)) : '') + '</div></div>' + st(n) + '</div>'; }).join('') || '<div class="empty">No notifications yet. They appear here as bookings come in.</div>') + '</div>';
};

/* ================================================================ ACTIVITY */
PANES.activity = function () {
  var tz = atz();
  $('#pane').innerHTML = '<div class="cols"><div class="card"><h3>Team sign-ins</h3><p class="muted small">When each staff member last signed in.</p><div id="staffAct" class="muted small">Loading…</div></div>' +
    '<div class="card"><h3>Visits and sign-ins</h3><p class="muted small">Visitors to your public page and people who signed in. No IP addresses are stored.</p><div id="visitAct" class="muted small">Loading…</div></div></div>' +
    '<div class="card" style="margin-top:14px"><h3>Activity log</h3><p class="muted small">Who changed what. Kept for accountability and data-protection audits.</p>' +
    (A.audit.map(function (a) { return '<div class="li"><div><b>' + esc(a.action) + '</b> ' + esc(a.table_name) + ' <span class="muted small">by ' + esc(a.actor) + '</span><div class="small muted">' + esc(a.summary || '') + '</div></div><span class="small muted">' + esc(fmtDT(a.created_at, tz)) + '</span></div>'; }).join('') || '<div class="empty">Nothing yet.</div>') + '</div>';
  var ago = function (iso) { if (!iso) return 'never'; var m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  sb.rpc('org_staff_activity', { p_org: A.orgId }).then(function (r) {
    var el = $('#staffAct'); if (!el) return;
    el.innerHTML = r.error ? 'Run database/monitoring.sql in Supabase to turn this on.' : ((r.data || []).map(function (s) { return '<div class="li"><div><b>' + esc(s.email) + '</b> ' + badge('confirmed', s.role) + '</div><span class="small muted">' + ago(s.last_sign_in_at) + '</span></div>'; }).join('') || 'No team yet.');
  });
  sb.rpc('org_events', { p_org: A.orgId, p_limit: 60 }).then(function (r) {
    var el = $('#visitAct'); if (!el) return;
    el.innerHTML = r.error ? 'Run database/monitoring.sql in Supabase to turn this on.' : ((r.data || []).map(function (e) { return '<div class="li"><div>' + badge(e.kind === 'login' ? 'confirmed' : 'online', e.kind) + ' <b>' + esc(e.user_email || 'Visitor') + '</b> <span class="muted tiny">' + esc(e.path || '') + ' · ' + esc(e.device || '') + '</span></div><span class="small muted">' + ago(e.created_at) + '</span></div>'; }).join('') || 'No visits recorded yet.');
  });
};

/* ================================================================ SETTINGS */
var CF_TEMPLATES = {
  'Hospital / clinic': [{ label: 'Type of visit', type: 'select', options: ['Consultation', 'Follow-up', 'Review of results', 'Vaccination'], required: true }, { label: 'Insurance number', type: 'text' }, { label: 'Reason for visit', type: 'textarea' }],
  'Restaurant': [{ label: 'Number of guests', type: 'number', required: true }, { label: 'Occasion', type: 'select', options: ['None', 'Birthday', 'Anniversary', 'Business'] }, { label: 'Seating', type: 'select', options: ['Indoor', 'Outdoor', 'No preference'] }],
  'University': [{ label: 'Student ID', type: 'text', required: true }, { label: 'Faculty / department', type: 'text' }, { label: 'Topic to discuss', type: 'textarea', required: true }],
  'Salon / barber': [{ label: 'Preferred style', type: 'text' }, { label: 'First visit?', type: 'checkbox' }],
  'Government office': [{ label: 'Service reference or case number', type: 'text' }, { label: 'Documents you will bring', type: 'textarea', required: true }]
};
PANES.settings = function () {
  var o = A.org, fields = o.custom_fields || [];
  $('#pane').innerHTML = '<div class="cols"><div class="card"><h3 style="margin-bottom:12px">Organisation profile</h3><form data-form="settings" class="stack-sm">' +
    '<div class="field"><label>Name</label><input name="name" value="' + esc(o.name) + '" required></div>' +
    '<div class="two"><div class="field"><label>Type</label><input name="type" value="' + esc(o.type) + '"></div><div class="field"><label>Time zone</label><input name="timezone" value="' + esc(o.timezone) + '" required></div></div>' +
    '<div class="two"><div class="field"><label>Phone</label><input name="phone" value="' + esc(o.phone || '') + '"></div><div class="field"><label>Currency</label><input name="currency" value="' + esc(o.currency || 'GHS') + '" maxlength="3" style="text-transform:uppercase"></div></div>' +
    '<div class="field"><label>Address</label><input name="address" value="' + esc(o.address || '') + '"></div><div class="field"><label>Tagline</label><input name="tagline" value="' + esc(o.tagline || '') + '"></div>' +
    '<div class="field"><label>About</label><textarea name="about">' + esc(o.about || '') + '</textarea></div>' +
    '<div class="field"><label>FAQ <span class="muted">(the assistant uses this to answer questions)</span></label><textarea name="faq" placeholder="Opening hours, what to bring, parking, insurance accepted…">' + esc(o.faq || '') + '</textarea></div>' +
    '<div class="two"><div class="field"><label>Logo image URL</label><input name="logo_url" type="url" value="' + esc(o.logo_url || '') + '" placeholder="https://…"></div><div class="field"><label>Brand colour</label><input name="accent" type="color" value="' + esc(o.accent) + '"></div></div>' +
    (CFG.PAYMENTS ? '<div class="field"><label>Paystack subaccount code <span class="muted">(optional, to receive payments directly)</span></label><input name="paystack_subaccount" value="' + esc(o.paystack_subaccount || '') + '" placeholder="ACCT_xxxxxxxx"></div>' : '') +
    '<button class="btn primary" type="submit">Save</button></form></div>' +
    '<div class="stack"><div class="card stack-sm"><h3>Share &amp; display</h3><label>Booking link</label><input readonly value="' + esc(pubLink()) + '" onclick="this.select()"><div class="row"><button class="btn" data-act="copyLink">Copy link</button><button class="btn" data-act="poster">🖨 Print QR poster</button></div>' +
    '<label style="margin-top:8px">Waiting-room display (for a TV)</label><input readonly value="' + esc(pubLink() + '&board=1') + '" onclick="this.select()"></div>' +
    '<div class="card stack-sm"><h3>Verification &amp; plan</h3><div class="row">' + badge(o.status) + (o.verified ? badge('verified', '✓ verified') : badge('none', 'not verified')) + '<span class="pill">' + esc(o.plan) + ' plan</span></div><p class="small muted">Verified badges and plans are set by the platform team after checking your organisation.</p></div></div></div>' +
    '<div class="card" style="margin-top:14px"><h3>Booking form questions</h3><p class="muted small" style="margin:6px 0 10px">Ask customers extra questions when they book. Pick a template, then edit.</p>' +
    '<div class="chips" style="margin-bottom:10px">' + Object.keys(CF_TEMPLATES).map(function (k) { return '<button class="chip" data-act="cfTemplate" data-k="' + esc(k) + '">' + esc(k) + '</button>'; }).join('') + '</div>' +
    (fields.map(function (f, i) { return '<div class="li"><div><b>' + esc(f.label) + '</b> <span class="pill">' + esc(f.type) + '</span> ' + (f.required ? badge('pending', 'required') : '') + (f.options ? '<div class="small muted">' + esc(f.options.join(', ')) + '</div>' : '') + '</div><button class="btn sm danger" data-act="cfDel" data-i="' + i + '">Remove</button></div>'; }).join('') || '<div class="muted small">No extra questions yet.</div>') +
    '<form data-form="cf" class="stack-sm" style="margin-top:12px"><div class="two"><input name="label" placeholder="Question, e.g. Insurance number" required aria-label="Question"><select name="type" aria-label="Answer type"><option value="text">Short text</option><option value="textarea">Long text</option><option value="number">Number</option><option value="select">Choose one</option><option value="checkbox">Tick box</option></select></div>' +
    '<input name="options" placeholder="Options, comma separated (for Choose one)" aria-label="Options"><label class="check"><input type="checkbox" name="required"> <span>Required</span></label><button class="btn" type="submit">Add question</button></form></div>';
};
forms.settings = async function (f) {
  var v = Object.fromEntries(new FormData(f)), upd = { name: v.name.trim(), type: v.type, timezone: validTz(v.timezone.trim()), tagline: v.tagline || null, accent: v.accent, phone: v.phone || null, address: v.address || null, about: v.about || null, faq: v.faq || null, logo_url: v.logo_url || null, currency: (v.currency || 'GHS').toUpperCase() };
  if (CFG.PAYMENTS) upd.paystack_subaccount = v.paystack_subaccount || null;
  var r = await sb.from('organizations').update(upd).eq('id', A.orgId);
  if (r.error) return toast(r.error.message);
  Object.assign(A.org, upd); setBrand(upd.accent); toast('Saved'); drawAdmin();
};
async function saveFields(fields) { var r = await sb.from('organizations').update({ custom_fields: fields }).eq('id', A.orgId); if (r.error) return toast(r.error.message); A.org.custom_fields = fields; PANES.settings(); }
var cfKey = function (label, taken) { var base = slugify(label).replace(/-/g, '_') || 'q', k = base, n = 2; while (taken.indexOf(k) >= 0) k = base + '_' + n++; return k; };
acts.cfTemplate = function (el) {
  var cur = (A.org.custom_fields || []).slice(), keys = cur.map(function (x) { return x.key; });
  CF_TEMPLATES[el.dataset.k].forEach(function (t) { var k = cfKey(t.label, keys); keys.push(k); cur.push(Object.assign({ key: k, required: false }, t)); });
  saveFields(cur);
};
acts.cfDel = function (el) { var cur = (A.org.custom_fields || []).slice(); cur.splice(+el.dataset.i, 1); saveFields(cur); };
forms.cf = function (f) {
  var cur = (A.org.custom_fields || []).slice(), keys = cur.map(function (x) { return x.key; }), fld = { key: cfKey(f.label.value, keys), label: f.label.value.trim(), type: f.type.value, required: f.required.checked };
  if (fld.type === 'select') { fld.options = f.options.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean); if (fld.options.length < 2) return toast('Add at least two options, separated by commas'); }
  cur.push(fld); return saveFields(cur);
};
acts.copyLink = async function () { try { await navigator.clipboard.writeText(pubLink()); toast('Link copied'); } catch (e) { toast('Select the link and copy it'); } };
acts.poster = function () {
  modal('<div class="printable center stack"><div class="logo" style="width:70px;height:70px;font-size:26px;margin:0 auto;border-radius:22px">' + (A.org.logo_url ? '<img src="' + esc(A.org.logo_url) + '" alt="">' : esc(initials(A.org.name))) + '</div><h1>' + esc(A.org.name) + '</h1><div style="font-size:26px;font-weight:700">Scan to book</div><div style="width:280px;margin:0 auto">' + qrBox(pubLink()) + '</div><div class="muted">' + esc(pubLink()) + '</div></div>' +
    '<div class="row noprint" style="justify-content:center;margin-top:14px"><button class="btn primary" onclick="window.print()">Print poster</button><button class="btn" data-act="closeModal">Close</button></div>');
  var q = $('.qrbox'); if (q) { q.style.width = '280px'; q.style.height = '280px'; }
};

/* ============================================================ CREATE ORG */
function orgCreateScreen() {
  renderNav('<button class="btn sm ghost" data-act="signout">Sign out</button>');
  $('#app').innerHTML = '<div class="card stack" style="max-width:540px;margin:30px auto"><h2>Set up your organisation</h2><p class="muted small">This creates your public booking page. You can change everything later.</p>' +
    '<form data-form="orgCreate" class="stack"><div class="field"><label>Name</label><input name="name" required placeholder="e.g. Sunrise Medical Centre"></div>' +
    '<div class="two"><div class="field"><label>Type</label><select name="type">' + ['clinic', 'hospital', 'doctor', 'dentist', 'university', 'government office', 'salon', 'barber', 'spa', 'restaurant', 'gym', 'hotel', 'guest house', 'other'].map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>Time zone</label><input name="timezone" value="' + esc(browserTz()) + '" required></div></div>' +
    '<div class="field"><label>Tagline (optional)</label><input name="tagline" placeholder="Care you can book in a minute"></div><div class="field"><label>Brand colour</label><input name="accent" type="color" value="#4a78a8"></div>' +
    '<button class="btn primary block" type="submit">Create booking page</button></form></div>';
}
forms.orgCreate = async function (f) {
  var v = Object.fromEntries(new FormData(f)); v.timezone = validTz(v.timezone.trim());
  var r = await sb.from('organizations').insert({ name: v.name.trim(), slug: slugify(v.name) || 'org-' + Date.now().toString(36), type: v.type, tagline: v.tagline || null, accent: v.accent, timezone: v.timezone });
  if (r.error) return toast(r.error.code === '23505' ? 'That name is taken. Try a slightly different one.' : r.error.message);
  A = null; renderAdmin();
};
