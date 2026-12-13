/* ===== public side: directory, booking flow, manage booking, reviews, assistant ===== */
var S = null;   // booking state
var M = null;   // manage-booking state
var H = null;   // home state

/* ---------------------------------------------------------------- HOME */
async function renderHome() {
  H = { orgs: [], rate: {}, q: '', type: 'all' }; $('#app').innerHTML = heroHtml() + '<div class="empty">Loading…</div>';
  var r = await Promise.all([
    sb.from('organizations').select('id,slug,name,type,tagline,accent,verified,logo_url,address').order('name'),
    sb.from('reviews').select('org_id,rating').limit(3000)
  ]);
  var rate = {};
  (r[1].data || []).forEach(function (x) { var a = rate[x.org_id] || (rate[x.org_id] = { n: 0, s: 0 }); a.n++; a.s += x.rating; });
  H = { orgs: r[0].data || [], rate: rate, q: '', type: 'all' };
  drawHome();
}
function heroHtml() {
  return '<section class="hero2"><div class="hero2-copy"><h1>Skip the queue.<br>Book in seconds.</h1>' +
    '<p>Clinics, hotels, restaurants, salons and campus offices. Pick a place, pick a time, and get a QR ticket on your phone.</p>' +
    '<label class="herosearch">' + ic('search', 20) + '<input id="homeQ" data-input="homeSearch" type="search" placeholder="Search by name or place" value="' + esc(H.q) + '" aria-label="Search places"></label></div>' +
    '<div class="hero2-art" aria-hidden="true"><div class="mock"><div class="mock-top"><span>Now serving</span><b>A-014</b></div><div class="mock-mid"><span class="mock-no">#3</span><div><b>You are next</b><small>About 12 minutes</small></div></div>' +
    '<div class="mock-cut"></div><div class="mock-bot"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div><div class="mock2">' + ic('bookings', 18) + '<span>Booked for 4:30 pm</span></div></div></section>';
}
function drawHome() {
  var types = ['all'].concat(Array.from(new Set(H.orgs.map(function (o) { return o.type; }))));
  var list = H.orgs.filter(function (o) { return (H.type === 'all' || o.type === H.type) && (!H.q || (o.name + ' ' + (o.tagline || '') + ' ' + (o.address || '')).toLowerCase().indexOf(H.q) >= 0); });
  $('#app').innerHTML = heroHtml() +
    '<div class="tiles" role="group" aria-label="Filter by type">' + types.map(function (t) {
      var st = t === 'all' ? { ic: 'all', c: '#5b6b82' } : typeStyle(t), n = t === 'all' ? H.orgs.length : H.orgs.filter(function (o) { return o.type === t; }).length;
      return '<button class="chip tile ' + (H.type === t ? 'on' : '') + '" style="--t:' + st.c + '" data-act="homeType" data-t="' + esc(t) + '" aria-pressed="' + (H.type === t) + '"><span class="tico">' + ic(st.ic, 22) + '</span><span class="tname">' + (t === 'all' ? 'All places' : esc(t)) + '</span><span class="tn">' + n + '</span></button>';
    }).join('') + '</div>' +
    '<div class="grid g2 orgs">' + (list.map(function (o) {
      var a = H.rate[o.id], st = typeStyle(o.type);
      return '<a class="card opt orgcard" style="--t:' + st.c + '" href="?org=' + esc(o.slug) + '"><div class="oband"><span class="obico">' + ic(st.ic, 22) + '</span><span class="obtype">' + esc(o.type) + '</span></div><div class="obody"><div class="row nowrap">' + orgLogo(o, 'avatar') + '<div style="min-width:0"><h3>' + esc(o.name) + (o.verified ? ' <span class="verified" title="Verified organisation">✓</span>' : '') + '</h3><div class="muted small">' + esc(o.tagline || o.type) + '</div>' +
        (a ? '<div class="small">' + starsHtml(a.s / a.n) + ' <span class="muted">(' + a.n + ')</span></div>' : '') + '</div></div></div></a>';
    }).join('') || '<div class="card empty" style="grid-column:1/-1">No organisations found. <a href="#/admin">Create your organisation</a></div>') + '</div>';
  var q = $('#homeQ'); if (q && H.focus) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}
inputs.homeSearch = function (el) { H.q = el.value.trim().toLowerCase(); H.focus = true; drawHome(); };
acts.homeType = function (el) { H.type = el.dataset.t; H.focus = false; drawHome(); };

/* ------------------------------------------------------- BOOKING FLOW */
async function renderBooking() {
  $('#app').innerHTML = '<div class="empty">Loading…</div>';
  var slug = params.get('org');
  var q = await sb.from('organizations').select('*').eq('slug', slug).maybeSingle();
  var org = q.data;
  if (!org) { $('#app').innerHTML = '<div class="card empty">Organisation not found. <a href="./">Back</a></div>'; return; }
  var r = await Promise.all([
    sb.from('services').select('*').eq('org_id', org.id).eq('active', true).order('name'),
    sb.from('providers').select('*').eq('org_id', org.id).eq('active', true).order('name'),
    sb.from('branches').select('*').eq('org_id', org.id).eq('active', true).order('name'),
    sb.from('departments').select('*').eq('org_id', org.id).order('name'),
    sb.from('reviews').select('*').eq('org_id', org.id).eq('hidden', false).order('created_at', { ascending: false }).limit(50)
  ]);
  var provs = r[1].data || [], ids = provs.map(function (p) { return p.id; });
  var av = ids.length ? await sb.from('availability').select('*').in('provider_id', ids) : { data: [] };
  var user = await getUser(), fav = false;
  if (user) { var f = await sb.from('favorites').select('org_id').eq('org_id', org.id).maybeSingle(); fav = !!f.data; }
  S = { org: org, services: r[0].data || [], providers: provs, branches: r[2].data || [], departments: r[3].data || [], avail: av.data || [], reviews: r[4].data || [],
        user: user, fav: fav, tz: tzOf(org), stack: [], branch: null, dept: null, svc: null, prov: null, slot: null, pickDate: null, pickPart: 'any', prefProv: null, chat: [] };
  S.step = S.branches.length > 1 ? 'branch' : 'service';
  S.mode = defaultMode(org); S.feat = orgFeatures(org); S.party = S.feat.tables ? 2 : null;
  setBrand(org.accent);
  $('#brandName').textContent = org.name; $('#brandLogo').innerHTML = org.logo_url ? '<img src="' + esc(org.logo_url) + '" alt="">' : esc(initials(org.name));
  document.title = org.name + ' · Book online';
  renderNav('<button class="btn sm" data-act="manage">Manage booking</button>');
  drawBooking();
  if (params.get('paid')) handlePaidReturn();
  else if (params.get('manage') || params.get('stay') || params.get('event') || params.get('package')) openManage(params.get('manage') || params.get('stay') || params.get('event') || params.get('package'), params.get('email') || '');
}
function avgRating() { var rs = S.reviews; return rs.length ? rs.reduce(function (a, b) { return a + b.rating; }, 0) / rs.length : 0; }
function stepBar() {
  var b = S.branches.length > 1 ? 1 : 0, total = 3 + b, idx = { branch: 1, service: 1 + b, who: 2 + b, details: 3 + b }[S.step] || total;
  return '<div class="steps" aria-hidden="true">' + Array.from({ length: total }, function (_, i) { return '<i class="' + (i < idx ? 'on' : '') + '"></i>'; }).join('') + '</div>';
}
function orgHeader() {
  var o = S.org, a = avgRating();
  return coverHtml() + '<section class="hero orghero" style="--t:' + typeStyle(o.type).c + '"><div class="orghead">' + orgLogo(o, 'logo') + '<div style="min-width:0"><div class="row"><span class="pill">' + esc(o.type) + '</span>' +
    (o.verified ? '<span class="badge b-verified" title="Identity checked by the platform">✓ Verified</span>' : '') + '</div>' +
    '<h1 style="margin-top:8px">' + esc(o.name) + '</h1>' +
    (S.reviews.length ? '<div class="small" style="margin-top:4px">' + starsHtml(a) + ' <b>' + a.toFixed(1) + '</b> <span class="muted">(' + S.reviews.length + ' reviews)</span></div>' : '') + '</div></div>' +
    (o.tagline ? '<p>' + esc(o.tagline) + '</p>' : '') +
    '<div class="row small muted" style="margin-top:10px">' + (o.address ? '<span class="meta">' + ic('pin', 16) + ' ' + esc(o.address) + '</span>' : '') + (o.phone ? '<a class="meta" href="tel:' + esc(o.phone) + '">' + ic('phone', 16) + ' ' + esc(o.phone) + '</a>' : '') +
    '<button class="linkbtn" data-act="fav">' + ic('heart', 16) + (S.fav ? ' Saved' : ' Save') + '</button></div>' +
    (o.about ? '<p class="small muted" style="margin-top:10px;max-width:640px">' + esc(o.about) + '</p>' : '') + orgExtras() + modeBar() + '</section>';
}
function payNote(s) {
  if (!CFG.PAYMENTS || !s || s.payment_mode === 'none') return '';
  var amt = s.payment_mode === 'full' ? s.price : s.deposit_amount;
  return amt > 0 ? '<span class="pill">' + (s.payment_mode === 'full' ? 'Pay ' : 'Deposit ') + money(amt, S.org.currency) + '</span>' : '';
}
function providersFor(svc) {
  return S.providers.filter(function (p) {
    return (!p.service_ids || !p.service_ids.length || p.service_ids.indexOf(svc.id) >= 0) &&
      S.avail.some(function (a) { return a.provider_id === p.id; }) &&
      (!S.branch || !p.branch_id || p.branch_id === S.branch.id) &&
      (!S.party || !p.capacity || p.capacity >= S.party);
  });
}
function customFieldHtml(f) {
  var id = 'cf_' + f.key, req = f.required ? ' required' : '', lab = '<label for="' + id + '">' + esc(f.label) + (f.required ? '' : ' <span class="muted">(optional)</span>') + '</label>';
  if (f.type === 'textarea') return '<div class="field">' + lab + '<textarea id="' + id + '" name="' + id + '"' + req + '></textarea></div>';
  if (f.type === 'number') return '<div class="field">' + lab + '<input id="' + id + '" name="' + id + '" type="number" min="0"' + req + '></div>';
  if (f.type === 'select') return '<div class="field">' + lab + '<select id="' + id + '" name="' + id + '"' + req + '><option value="">Choose…</option>' + (f.options || []).map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('') + '</select></div>';
  if (f.type === 'checkbox') return '<div class="field"><label class="check"><input type="checkbox" id="' + id + '" name="' + id + '"> <span>' + esc(f.label) + '</span></label></div>';
  return '<div class="field">' + lab + '<input id="' + id + '" name="' + id + '"' + req + '></div>';
}
function drawBooking() {
  if (S.mode && S.mode !== 'appointments') return drawModule();
  var el = $('#app'), o = S.org, step = S.step;
  if (step === 'branch') {
    el.innerHTML = orgHeader() + stepBar() + '<h2 style="margin-bottom:12px">Which branch?</h2><div class="grid g2">' +
      S.branches.map(function (b) { return '<button class="card opt" data-act="pickBranch" data-id="' + b.id + '"><h3>' + esc(b.name) + '</h3><div class="muted small">' + esc(b.address || '') + (b.phone ? ' · ' + esc(b.phone) : '') + '</div></button>'; }).join('') + '</div>' + reviewsHtml();
  } else if (step === 'service') {
    var svcs = S.services.filter(function (s) { return !S.dept || !s.department_id || s.department_id === S.dept; });
    el.innerHTML = (S.stack.length ? '' : orgHeader()) + stepBar() + (S.stack.length ? '<button class="btn ghost sm" data-act="back">← Back</button>' : '') +
      '<h2 style="margin:6px 0 12px">What would you like to book?</h2>' +
      (S.departments.length ? '<div class="chips" style="margin-bottom:12px"><button class="chip ' + (!S.dept ? 'on' : '') + '" data-act="pickDept" data-id="">All departments</button>' + S.departments.map(function (d) { return '<button class="chip ' + (S.dept === d.id ? 'on' : '') + '" data-act="pickDept" data-id="' + d.id + '">' + esc(d.name) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="grid g2">' + (svcs.map(function (s) {
        return '<button class="card opt" data-act="pickSvc" data-id="' + s.id + '"><h3>' + esc(s.name) + '</h3><div class="muted small" style="margin:4px 0 10px">' + esc(s.description || '') + '</div><div class="row between"><span class="row"><span class="pill">' + s.duration_min + ' min</span>' + payNote(s) + '</span><b>' + money(s.price, o.currency) + '</b></div></button>';
      }).join('') || '<div class="card empty" style="grid-column:1/-1">No services are available yet.</div>') + '</div>' + (S.stack.length ? '' : reviewsHtml());
  } else if (step === 'who') {
    var provs = providersFor(S.svc);
    el.innerHTML = stepBar() + '<button class="btn ghost sm" data-act="back">← Back</button>' +
      '<h2 style="margin:10px 0 12px">Choose ' + (S.feat && S.feat.tables ? 'a table' : 'who') + ' and when <span class="muted" style="font-weight:500">· ' + esc(S.svc.name) + '</span></h2>' +
      (S.feat && S.feat.tables ? '<div class="card flat" style="margin-bottom:14px"><label style="font-weight:650">How many people?</label><div class="chips" style="margin-top:8px">' + [1, 2, 3, 4, 5, 6, 8, 10, 12].map(function (n) { return '<button class="chip ' + (S.party === n ? 'on' : '') + '" data-act="party" data-n="' + n + '">' + n + '</button>'; }).join('') + '</div></div>' : '') +
      '<div class="grid g2" style="margin-bottom:18px">' + (provs.map(function (p) {
        var dep = S.departments.filter(function (d) { return d.id === p.department_id; })[0];
        return '<button class="card opt ' + (S.prov && S.prov.id === p.id ? 'sel' : '') + '" data-act="pickProv" data-id="' + p.id + '"><div class="row nowrap"><div class="avatar">' + esc(initials(p.name)) + '</div><div><h3>' + esc(p.name) + '</h3><div class="muted small">' + esc([p.title, dep && dep.name].filter(Boolean).join(' · ')) + '</div></div></div></button>';
      }).join('') || '<div class="card empty" style="grid-column:1/-1">Nobody is taking bookings for this service right now.</div>') + '</div><div id="pk"></div>';
    if (S.prov && provs.some(function (p) { return p.id === S.prov.id; })) mountPicker();
    else { S.prov = null; if (provs.length === 1) { S.prov = provs[0]; drawBooking(); } }
  } else if (step === 'details') {
    var u = S.user, due = payAmount(S.svc), nm = (u && u.user_metadata && u.user_metadata.full_name) || '';
    el.innerHTML = stepBar() + '<button class="btn ghost sm" data-act="back">← Back</button>' +
      '<div class="cols" style="margin-top:10px"><div class="card"><h2 style="margin-bottom:14px">Your details</h2><form data-form="book" class="stack">' +
      '<div class="field"><label for="f_n">Full name</label><input id="f_n" name="name" required minlength="2" autocomplete="name" value="' + esc(nm) + '"></div>' +
      '<div class="field"><label for="f_e">Email <span class="muted">(your ticket and reminders go here)</span></label><input id="f_e" name="email" type="email" required autocomplete="email" value="' + esc(u ? u.email : '') + '"></div>' +
      '<div class="field"><label for="f_p">Phone ' + '<span class="muted">(optional, e.g. 024 123 4567)</span></label><input id="f_p" name="phone" type="tel" autocomplete="tel" inputmode="tel"></div>' +
      '<label class="check"><input type="checkbox" name="notify_phone"> <span>Also text / WhatsApp me updates about this booking</span></label>' +
      (o.custom_fields || []).map(customFieldHtml).join('') +
      '<div class="field"><label for="f_o">Notes <span class="muted">(optional)</span></label><textarea id="f_o" name="notes" placeholder="Anything we should know?"></textarea></div>' +
      (due > 0 && CFG.PAYMENTS ? '<div class="banner">You will pay <b>' + money(due, o.currency) + '</b> next with Mobile Money or card to confirm this booking.</div>' : '') +
      '<button class="btn primary block lg" type="submit">' + (due > 0 && CFG.PAYMENTS ? 'Continue to payment' : 'Confirm booking') + '</button></form></div>' +
      '<div class="card"><h3 style="margin-bottom:12px">Summary</h3><dl class="kv"><dt>Service</dt><dd>' + esc(S.svc.name) + '</dd><dt>With</dt><dd>' + esc(S.prov.name) + '</dd>' +
      '<dt>When</dt><dd>' + esc(fmt(S.slot, S.tz, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) + '<br>' + esc(fmtTime(S.slot, S.tz)) + ' · ' + S.svc.duration_min + ' min</dd>' +
      (S.svc.price != null ? '<dt>Price</dt><dd>' + money(S.svc.price, o.currency) + '</dd>' : '') + '<dt>Where</dt><dd>' + esc(o.name) + (S.branch ? '<br><span class="muted">' + esc(S.branch.name) + '</span>' : '') + '</dd></dl></div></div>';
  } else {
    var d = S.done;
    el.innerHTML = '<div class="card stack center" style="max-width:520px;margin:10px auto"><div style="font-size:44px">' + (d.unpaid ? '⏳' : '✅') + '</div><h1 style="font-size:28px">' + (d.unpaid ? 'Almost there' : "You're booked!") + '</h1>' +
      (d.unpaid ? '<div class="banner warn">Payment is needed to hold this slot. It is reserved for a short time only.</div>' : '<p class="muted">We emailed your ticket to <b>' + esc(d.email) + '</b>.</p>') +
      '<div>' + qrBox(ticketUrl(o.slug, d.ref)) + '</div><div><div class="muted small">Reference</div><div class="codebig">' + esc(d.ref) + '</div></div>' +
      '<p><b>' + esc(S.svc.name) + '</b> with ' + esc(S.prov.name) + '<br>' + esc(fmtDT(S.slot, S.tz)) + '</p>' +
      '<p class="small muted">On the day, show this QR code at reception or open your live ticket to join the queue and see your position.</p>' +
      '<div class="row" style="justify-content:center"><a class="btn primary" href="' + esc(ticketUrl(o.slug, d.ref, d.email)) + '">Open live ticket</a><button class="btn" data-act="ics">Add to calendar</button><button class="btn" data-act="manage">Reschedule / cancel</button><button class="btn ghost" data-act="again">Book another</button></div></div>';
  }
  if (CFG.ASSISTANT && step !== 'done') el.insertAdjacentHTML('beforeend', '<button class="btn primary fab noprint" data-act="openAssistant">✨ Ask assistant</button>');
  scrollTo({ top: 0 });
}
function payAmount(s) { return s.payment_mode === 'full' ? Number(s.price || 0) : s.payment_mode === 'deposit' ? Number(s.deposit_amount || 0) : 0; }
function reviewsHtml() {
  var rs = S.reviews.slice(0, 5);
  return '<section style="margin-top:30px"><div class="row between"><h2>Reviews</h2><button class="linkbtn small" data-act="reportOrg">Report this listing</button></div>' +
    (rs.length ? rs.map(function (r) { return '<div class="card flat" style="margin-top:10px"><div class="row between"><b>' + esc(r.author_name || 'Customer') + '</b>' + starsHtml(r.rating) + '</div>' + (r.comment ? '<p class="small" style="margin-top:6px">' + esc(r.comment) + '</p>' : '') + '<div class="tiny muted" style="margin-top:6px">' + esc(fmt(r.created_at, S.tz, { day: 'numeric', month: 'short', year: 'numeric' })) + '</div></div>'; }).join('') : '<p class="muted small" style="margin-top:8px">No reviews yet. Reviews come only from people who completed a visit.</p>') + '</section>';
}
function mountPicker() {
  picker($('#pk'), { tz: S.tz, avail: S.avail.filter(function (a) { return a.provider_id === S.prov.id; }), duration: S.svc.duration_min, providerId: S.prov.id,
    date: S.pickDate, part: S.pickPart, onPick: function (d) { S.slot = d; go('details'); }, onWaitlist: openWaitlist });
}
function go(step) { S.stack.push(S.step); S.step = step; drawBooking(); }
acts.back = function () {
  S.step = S.stack.pop() || 'service';
  if (S.step === 'service') { S.prov = null; S.slot = null; } if (S.step === 'who') S.slot = null;
  drawBooking();
};
acts.pickBranch = function (el) { S.branch = S.branches.filter(function (b) { return b.id === el.dataset.id; })[0]; go('service'); };
acts.pickDept = function (el) { S.dept = el.dataset.id || null; drawBooking(); };
acts.pickSvc = function (el) {
  S.svc = S.services.filter(function (s) { return s.id === el.dataset.id; })[0]; S.prov = null;
  var pref = S.prefProv && providersFor(S.svc).filter(function (p) { return p.id === S.prefProv; })[0]; if (pref) S.prov = pref;
  go('who');
};
acts.pickProv = function (el) { S.prov = S.providers.filter(function (p) { return p.id === el.dataset.id; })[0]; S.slot = null; drawBooking(); };
acts.again = function () { S.step = S.branches.length > 1 ? 'branch' : 'service'; S.stack = []; S.svc = S.prov = S.slot = S.branch = null; drawBooking(); };
forms.book = async function (f) {
  var v = Object.fromEntries(new FormData(f)), answers = {};
  (S.org.custom_fields || []).forEach(function (cf) {
    var val = v['cf_' + cf.key]; answers[cf.key] = cf.type === 'checkbox' ? (val ? 'true' : 'false') : (val || '');
  });
  var r = await sb.rpc('create_booking', { p_provider: S.prov.id, p_service: S.svc.id, p_start: S.slot.toISOString(), p_name: v.name, p_email: v.email, p_phone: v.phone || null, p_notes: ((S.feat && S.feat.tables && S.party) ? 'Party of ' + S.party + (v.notes ? '. ' : '') : '') + (v.notes || '') || null, p_answers: answers, p_notify_phone: !!v.notify_phone });
  if (r.error) { toast(errMsg(r.error)); if (isClash(r.error)) { S.step = 'who'; S.slot = null; drawBooking(); } return; }
  var res = r.data, unpaid = res.payment_status === 'unpaid';
  S.done = { ref: res.ref, email: v.email.toLowerCase().trim(), unpaid: unpaid };
  if (unpaid && CFG.PAYMENTS) { toast('Taking you to secure payment…'); try { await startPayment(res.ref, S.done.email); return; } catch (e) { toast(errMsg(e)); } }
  S.step = 'done'; drawBooking();
};
acts.ics = function () {
  var z = function (d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''); };
  var end = new Date(S.slot.getTime() + S.svc.duration_min * 60000);
  downloadFile('booking.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Booking Hub//EN', 'BEGIN:VEVENT', 'UID:' + S.done.ref + '@bookinghub', 'DTSTAMP:' + z(new Date()), 'DTSTART:' + z(S.slot), 'DTEND:' + z(end),
    'SUMMARY:' + S.svc.name + ' - ' + S.org.name, 'DESCRIPTION:With ' + S.prov.name + '. Ref ' + S.done.ref, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'), 'text/calendar');
};
acts.fav = async function () {
  if (!S.user) { toast('Sign in to save places'); location.hash = '#/account'; return; }
  if (S.fav) await sb.from('favorites').delete().eq('org_id', S.org.id).eq('user_id', S.user.id);
  else await sb.from('favorites').insert({ org_id: S.org.id });
  S.fav = !S.fav; drawBooking();
};

/* waitlist */
function openWaitlist(date) {
  S.wlDate = date;
  modal('<div class="row between" style="margin-bottom:8px"><h2>Join the waitlist</h2><button class="btn ghost sm" data-act="closeModal" aria-label="Close">✕</button></div>' +
    '<p class="muted small">We will email you the moment a time opens on <b>' + esc(fmt(dayDate(date), 'UTC', { weekday: 'long', day: 'numeric', month: 'long' })) + '</b> with ' + esc(S.prov.name) + ' (a cancellation or change). First come, first served.</p>' +
    '<form data-form="waitlist" class="stack"><div class="field"><label>Full name</label><input name="name" required minlength="2"></div><div class="field"><label>Email</label><input name="email" type="email" required></div><button class="btn primary block" type="submit">Notify me</button></form>');
}
forms.waitlist = async function (f) {
  var v = Object.fromEntries(new FormData(f));
  var r = await sb.rpc('join_waitlist', { p_provider: S.prov.id, p_service: S.svc.id, p_date: S.wlDate, p_name: v.name, p_email: v.email });
  if (r.error) return toast(r.error.message);
  closeModal(); toast("You're on the waitlist 🔔 We'll email you if a time opens.");
};

/* report a listing */
acts.reportOrg = function () {
  modal('<div class="row between" style="margin-bottom:8px"><h2>Report this listing</h2><button class="btn ghost sm" data-act="closeModal" aria-label="Close">✕</button></div>' +
    '<form data-form="report" class="stack"><div class="field"><label>Reason</label><select name="reason" required><option value="">Choose…</option><option>Fake or misleading</option><option>Not a real business</option><option>Wrong contact details</option><option>Unsafe or abusive</option><option>Other</option></select></div>' +
    '<div class="field"><label>Details (optional)</label><textarea name="details"></textarea></div><div class="field"><label>Your email (optional)</label><input name="email" type="email"></div>' +
    '<button class="btn primary block" type="submit">Send report</button></form>');
};
forms.report = async function (f) {
  var r = await sb.rpc('report_org', { p_slug: S.org.slug, p_reason: f.reason.value, p_details: f.details.value, p_email: f.email.value });
  if (r.error) return toast(r.error.message);
  closeModal(); toast('Thanks. Our team will review this listing.');
};

/* --------------------------------------------- MANAGE BOOKING (customer) */
acts.manage = function () { openManage(S && S.done ? S.done.ref : '', S && S.done ? S.done.email : (S && S.user ? S.user.email : '')); };
function openManage(ref, email) {
  M = null;
  modal('<div class="row between" style="margin-bottom:14px"><h2>Manage your booking</h2><button class="btn ghost sm" data-act="closeModal" aria-label="Close">✕</button></div>' +
    '<form data-form="lookup" class="stack"><div class="field"><label for="m_r">Reference code</label><input id="m_r" name="ref" value="' + esc(ref) + '" required style="text-transform:uppercase" placeholder="e.g. 7F3A91BC"></div>' +
    '<div class="field"><label for="m_e">Email used to book</label><input id="m_e" name="email" type="email" value="' + esc(email) + '" required></div>' +
    '<button class="btn primary block" type="submit">Find booking</button></form><div id="mres" style="margin-top:16px"></div>', true);
  if (ref && email) forms.lookup($('[data-form=lookup]'));
}
forms.lookup = async function (f) {
  var ref = f.ref.value.trim(), email = f.email.value.trim();
  var r = await sb.rpc('lookup_booking', { p_ref: ref, p_email: email }), box = $('#mres'); if (!box) return;
  if (r.error || !r.data || !r.data.length) { box.innerHTML = '<div class="muted">' + esc((r.error && r.error.message) || 'No booking found. Check the code and email.') + '</div>'; return; }
  M = { b: r.data[0], ref: ref.toUpperCase(), email: email.toLowerCase() };
  if (S && S.org.slug === M.b.org_slug) M.tz = S.tz; else { var o = await sb.from('organizations').select('timezone').eq('slug', M.b.org_slug).maybeSingle(); M.tz = tzOf(o.data); }
  drawManage();
};
function drawManage() {
  var b = M.b, box = $('#mres'), now = Date.now(), future = new Date(b.start_at) > now, missed = b.status === 'no_show';
  var canCheckin = !b.checked_in_at && ['pending', 'confirmed'].indexOf(b.status) >= 0 && b.payment_status !== 'unpaid' && now > +new Date(b.start_at) - 2 * 3600e3 && now < +new Date(b.end_at) + 3600e3;
  box.innerHTML = '<div class="card flat stack-sm">' +
    (missed ? '<div class="banner warn"><b>We missed you.</b> No problem. Pick a new time below.</div>' : '') +
    (b.checked_in_at ? '<div class="banner ok"><b>✓ You are checked in</b>' + (b.queue_no ? ' · ticket #' + b.queue_no : '') + '</div>' : '') +
    (b.payment_status === 'unpaid' && CFG.PAYMENTS && ['pending', 'confirmed'].indexOf(b.status) >= 0 ? '<div class="banner warn">Payment of <b>' + money(b.amount_due, b.currency) + '</b> is needed to confirm this booking.</div>' : '') +
    '<div class="row between"><h3>' + esc(b.service_name) + '</h3>' + badge(b.status) + '</div>' +
    '<dl class="kv"><dt>With</dt><dd>' + esc(b.provider_name) + '</dd><dt>When</dt><dd>' + esc(fmtDT(b.start_at, M.tz)) + '</dd><dt>At</dt><dd>' + esc(b.org_name) + '</dd>' +
    (b.amount_due > 0 ? '<dt>Payment</dt><dd>' + money(b.amount_due, b.currency) + ' ' + badge(b.payment_status) + '</dd>' : '') + '</dl>' +
    '<div class="row" style="margin-top:6px">' +
    (b.payment_status === 'unpaid' && CFG.PAYMENTS && ['pending', 'confirmed'].indexOf(b.status) >= 0 ? '<button class="btn ok" data-act="mPay">Pay now</button>' : '') +
    '<a class="btn" href="' + esc(ticketUrl(b.org_slug, M.ref, M.email)) + '">🎟 Open ticket</a>' +
    (canCheckin ? '<button class="btn primary" data-act="mCheckin">📍 I am here: check me in</button>' : '') +
    (['pending', 'confirmed', 'no_show', 'cancelled'].indexOf(b.status) >= 0 ? '<button class="btn ' + (missed ? 'primary' : '') + '" data-act="mReschedule">' + (missed || b.status === 'cancelled' ? 'Choose a new time' : 'Reschedule') + '</button>' : '') +
    (future && ['pending', 'confirmed'].indexOf(b.status) >= 0 ? '<button class="btn danger" data-act="mCancel">Cancel booking</button>' : '') + '</div>' +
    (b.status === 'completed' && !b.reviewed ? reviewForm() : '') + (b.reviewed ? '<p class="small muted">Thanks for your review.</p>' : '') +
    '<div id="rs" style="margin-top:14px"></div></div>';
  if (missed) acts.mReschedule();
}
function reviewForm() {
  return '<hr><form data-form="review" class="stack-sm"><h3>How was your visit?</h3><div class="field"><select name="rating" required aria-label="Rating"><option value="">Choose a rating…</option><option value="5">★★★★★ Excellent</option><option value="4">★★★★ Good</option><option value="3">★★★ OK</option><option value="2">★★ Poor</option><option value="1">★ Terrible</option></select></div>' +
    '<div class="field"><textarea name="comment" placeholder="Tell others about your visit (optional)"></textarea></div><button class="btn primary" type="submit">Submit review</button></form>';
}
forms.review = async function (f) {
  var r = await sb.rpc('submit_review', { p_ref: M.ref, p_email: M.email, p_rating: +f.rating.value, p_comment: f.comment.value });
  if (r.error) return toast(r.error.message);
  toast('Thank you for your review!'); forms.lookup($('[data-form=lookup]'));
};
acts.mReschedule = async function () {
  var b = M.b, a = await sb.from('availability').select('*').eq('provider_id', b.provider_id);
  $('#rs').innerHTML = '<hr><div id="rpk"></div><div id="rbtn"></div>';
  picker($('#rpk'), { tz: M.tz, avail: a.data || [], duration: b.duration_min, providerId: b.provider_id, onPick: function (d) {
    $('#rbtn').innerHTML = '<button class="btn primary block" style="margin-top:12px" data-act="mConfirm">Move booking to ' + esc(fmtDT(d, M.tz)) + '</button>';
    acts.mConfirm = async function () {
      var r = await sb.rpc('reschedule_booking', { p_ref: M.ref, p_email: M.email, p_start: d.toISOString() });
      if (r.error) return toast(errMsg(r.error));
      toast('Booking rescheduled. Check your email.'); forms.lookup($('[data-form=lookup]'));
    };
  } });
};
acts.mCancel = async function () {
  if (!confirm('Cancel this booking?')) return;
  var r = await sb.rpc('cancel_booking', { p_ref: M.ref, p_email: M.email });
  if (r.error || !r.data) return toast((r.error && r.error.message) || 'Could not cancel');
  toast('Booking cancelled'); forms.lookup($('[data-form=lookup]'));
};
acts.mCheckin = async function () {
  var r = await sb.rpc('checkin_booking', { p_ref: M.ref, p_email: M.email });
  if (r.error || !r.data) return toast((r.error && r.error.message) || 'Check-in opens 2 hours before your time');
  toast('Checked in. See you shortly!'); forms.lookup($('[data-form=lookup]'));
};
acts.mPay = async function () { try { await startPayment(M.ref, M.email); } catch (e) { toast(errMsg(e)); } };
async function handlePaidReturn() {
  var ref = params.get('paid'), email = params.get('email') || '', reference = params.get('reference') || params.get('trxref');
  toast('Confirming your payment…');
  try { if (reference) await callFn('paystack', { action: 'verify', reference: reference }); } catch (e) { /* the webhook may still confirm it */ }
  openManage(ref, email);
}

/* ------------------------------------------------------------ ASSISTANT */
acts.openAssistant = function () {
  modal('<div class="row between" style="margin-bottom:8px"><h2>✨ Booking assistant</h2><button class="btn ghost sm" data-act="closeModal" aria-label="Close">✕</button></div>' +
    '<p class="muted small" style="margin-bottom:10px">Tell me what you need, for example <i>"I want to see a doctor tomorrow afternoon"</i>. I help with booking and questions about ' + esc(S.org.name) + '. I cannot give medical advice.</p>' +
    '<div class="chat" id="chat" aria-live="polite"></div><form data-form="ask" class="row nowrap" style="margin-top:12px"><input name="q" placeholder="Type your request…" maxlength="500" required autocomplete="off"><button class="btn primary" type="submit">Send</button></form>');
  S.chat.forEach(function (m) { addMsg(m.role, m.text); });
  if (!S.chat.length) addMsg('assistant', 'Hi! How can I help you book today?');
};
function addMsg(role, text, intent) {
  var c = $('#chat'); if (!c) return;
  var d = document.createElement('div'); d.className = 'msg ' + (role === 'user' ? 'me' : 'bot'); d.textContent = text; c.appendChild(d);
  if (intent && (intent.service_id || intent.provider_id || intent.date)) {
    var b = document.createElement('button'); b.className = 'btn sm primary'; b.style.marginTop = '8px'; b.textContent = 'Show me times →'; b.onclick = function () { applyIntent(intent); }; d.appendChild(document.createElement('br')); d.appendChild(b);
  }
  c.scrollTop = c.scrollHeight;
}
forms.ask = async function (f) {
  var q = f.q.value.trim(); if (!q) return; f.q.value = '';
  addMsg('user', q); S.chat.push({ role: 'user', text: q });
  try {
    var d = await callFn('assistant', { org_slug: S.org.slug, message: q, history: S.chat.slice(-7, -1) });
    S.chat.push({ role: 'assistant', text: d.reply }); addMsg('assistant', d.reply, d.intent);
  } catch (e) { addMsg('assistant', e.message || 'The assistant is unavailable right now. You can still book using the steps on the page.'); }
};
function applyIntent(i) {
  var svc = S.services.filter(function (s) { return s.id === i.service_id; })[0], prov = S.providers.filter(function (p) { return p.id === i.provider_id; })[0];
  S.pickDate = i.date || null; S.pickPart = i.part_of_day || 'any'; S.prefProv = prov ? prov.id : null;
  if (prov && prov.branch_id && !S.branch) S.branch = S.branches.filter(function (b) { return b.id === prov.branch_id; })[0] || null;
  if (S.branches.length > 1 && !S.branch) { S.stack = []; S.step = 'branch'; closeModal(); drawBooking(); toast('Pick a branch first'); return; }
  S.stack = S.branches.length > 1 ? ['branch'] : [];
  if (svc) { S.svc = svc; S.prov = prov && providersFor(svc).some(function (p) { return p.id === prov.id; }) ? prov : null; S.step = 'who'; S.stack.push('service'); }
  else { S.step = 'service'; }
  closeModal(); drawBooking();
}

acts.party = function (el) { S.party = +el.dataset.n; if (S.prov && S.prov.capacity && S.prov.capacity < S.party) { S.prov = null; S.slot = null; } drawBooking(); };
