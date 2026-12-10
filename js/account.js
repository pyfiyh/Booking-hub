/* ===== customer account: tickets, history, saved places ===== */
var ACC = null;

async function renderAccount() {
  var user = await getUser();
  if (!user) return authScreen('customer');
  renderNav('<button class="btn sm ghost" data-act="signout">Sign out</button>');
  $('#app').innerHTML = '<div class="empty">Loading your bookings…</div>';
  var r = await Promise.all([
    sb.rpc('my_bookings'),
    sb.from('favorites').select('org_id, organizations(slug,name,type,tagline,verified,logo_url)')
  ]);
  ACC = { user: user, bookings: r[0].data || [], favs: r[1].data || [], tab: (ACC && ACC.tab) || 'upcoming' };
  drawAccount();
}
function drawAccount() {
  var now = Date.now(), u = ACC.user, name = (u.user_metadata && u.user_metadata.full_name) || u.email;
  var live = function (b) { return ['pending', 'confirmed', 'in_service'].indexOf(b.status) >= 0 && +new Date(b.end_at) > now - 3600e3; };
  var upcoming = ACC.bookings.filter(live).sort(function (a, b) { return new Date(a.start_at) - new Date(b.start_at); });
  var history = ACC.bookings.filter(function (b) { return !live(b); });
  var tabs = [['upcoming', 'Upcoming (' + upcoming.length + ')'], ['history', 'History'], ['saved', 'Saved places (' + ACC.favs.length + ')']];
  var card = function (b) {
    var tz = validTz(b.org_timezone || 'UTC');
    return '<div class="card"><div class="row between"><div><h3>' + esc(b.service_name) + '</h3><div class="muted small">' + esc(b.org_name) + ' · ' + esc(b.provider_name) + '</div></div>' + badge(b.status) + '</div>' +
      '<div style="margin:10px 0"><b>' + esc(fmtDT(b.start_at, tz)) + '</b>' + (b.queue_no ? ' <span class="pill">Ticket #' + b.queue_no + '</span>' : '') + (b.amount_due > 0 ? ' ' + badge(b.payment_status) : '') + '</div>' +
      '<div class="row"><a class="btn sm primary" href="' + esc(ticketUrl(b.org_slug, b.ref_code, b.customer_email)) + '">🎟 Ticket</a>' +
      (live(b) ? '<button class="btn sm" data-act="accManage" data-ref="' + esc(b.ref_code) + '" data-email="' + esc(b.customer_email) + '">Reschedule / cancel</button>' : '') +
      (b.payment_status === 'unpaid' && CFG.PAYMENTS && live(b) ? '<button class="btn sm ok" data-act="accPay" data-ref="' + esc(b.ref_code) + '" data-email="' + esc(b.customer_email) + '">Pay now</button>' : '') +
      (b.status === 'completed' && !b.reviewed ? '<button class="btn sm" data-act="accManage" data-ref="' + esc(b.ref_code) + '" data-email="' + esc(b.customer_email) + '">★ Review</button>' : '') +
      (!live(b) ? '<a class="btn sm" href="?org=' + esc(b.org_slug) + '">Book again</a>' : '') + '</div></div>';
  };
  var body = ACC.tab === 'upcoming' ? (upcoming.map(card).join('') || '<div class="card empty">Nothing coming up. <a href="./">Find a place to book →</a></div>')
    : ACC.tab === 'history' ? (history.map(card).join('') || '<div class="card empty">Your past bookings will show here.</div>')
    : (ACC.favs.map(function (f) { var o = f.organizations; return o ? '<a class="card opt" href="?org=' + esc(o.slug) + '"><div class="row nowrap">' + orgLogo(o, 'avatar') + '<div><h3>' + esc(o.name) + (o.verified ? ' <span class="verified">✓</span>' : '') + '</h3><div class="muted small">' + esc(o.tagline || o.type) + '</div></div></div></a>' : ''; }).join('') || '<div class="card empty">Tap ♡ Save on any organisation page to keep it here.</div>');
  $('#app').innerHTML = '<section class="hero"><h1 style="font-size:30px">Hi, ' + esc(name) + '</h1><p>Your tickets, bookings and saved places.</p></section>' +
    '<div class="tabs">' + tabs.map(function (t) { return '<button class="tab ' + (ACC.tab === t[0] ? 'on' : '') + '" data-act="accTab" data-k="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
    '<div class="grid g2">' + body + '</div>';
}
acts.accTab = function (el) { ACC.tab = el.dataset.k; drawAccount(); };
acts.accManage = function (el) { S = null; openManage(el.dataset.ref, el.dataset.email); };
acts.accPay = async function (el) { try { await startPayment(el.dataset.ref, el.dataset.email); } catch (e) { toast(errMsg(e)); } };
