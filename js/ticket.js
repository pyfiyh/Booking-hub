/* ===== digital ticket (QR + live queue position) and waiting-room board ===== */
var T = null;

async function renderTicket() {
  var ref = params.get('ticket').toUpperCase(), email = params.get('email') || '', slug = params.get('org');
  $('#app').innerHTML = '<div class="empty">Loading your ticket…</div>';
  var o = await sb.from('organizations').select('name,accent,timezone,verified,logo_url,slug').eq('slug', slug).maybeSingle();
  if (!o.data) { $('#app').innerHTML = '<div class="card empty">Ticket not found. <a href="./">Back</a></div>'; return; }
  document.documentElement.style.setProperty('--accent', (o.data.accent && o.data.accent !== '#4f46e5' ? o.data.accent : '#4a78a8'));
  $('#brandName').textContent = o.data.name; $('#brandLogo').innerHTML = o.data.logo_url ? '<img src="' + esc(o.data.logo_url) + '" alt="">' : esc(initials(o.data.name));
  document.title = 'Your ticket · ' + o.data.name;
  T = { ref: ref, email: email, org: o.data, tz: tzOf(o.data), last: null, alerted: {}, alertsOn: false };
  await refreshTicket();
  every(isLite() ? 30000 : 10000, refreshTicket);
}
async function refreshTicket() {
  var r = await sb.rpc('queue_status', { p_ref: T.ref });
  if (r.error || !r.data || !r.data.length) { $('#app').innerHTML = '<div class="card empty">Ticket not found. Check the link or ask reception. <a href="./">Back</a></div>'; return; }
  var q = r.data[0], prev = T.last; T.last = q; drawTicket(q); maybeAlert(q, prev);
}
function drawTicket(q) {
  var inService = q.status === 'in_service', done = ['completed', 'cancelled', 'no_show'].indexOf(q.status) >= 0;
  var waiting = q.checked_in && q.status !== 'in_service' && !done && q.people_ahead != null;
  var canCheckin = T.email && !q.checked_in && ['pending', 'confirmed'].indexOf(q.status) >= 0;
  var head = inService ? '🔔 It is your turn' : done ? (q.status === 'completed' ? 'Visit complete' : q.status === 'cancelled' ? 'Cancelled' : 'Missed') : q.checked_in ? 'You are in the queue' : (q.source === 'walk_in' ? 'Walk-in ticket' : 'Appointment ticket');
  $('#app').innerHTML = '<div class="card ticket printable' + (inService ? ' turn' : '') + '"><div class="tophalf"><div class="row between"><b>' + esc(q.org_name) + '</b>' + badge(q.status).replace('class="badge', 'style="background:#fff3;color:#fff" class="badge') + '</div>' +
    '<div style="margin-top:14px;opacity:.9">' + esc(head) + '</div>' +
    (q.queue_no ? '<div class="num">#' + q.queue_no + '</div>' : '<div class="num" style="font-size:34px;margin:8px 0">No number yet</div><div class="muted small">Check in when you arrive to get your queue number.</div>') +
    '<div style="margin-top:12px">' + esc(q.service_name) + ' · ' + esc(q.provider_name) + '</div><div class="muted small">' + (q.source === 'walk_in' ? 'Walk-in' : esc(fmtDT(q.start_at, T.tz))) + '</div></div>' +
    '<div class="bottomhalf stack">' +
    (inService ? '<div class="banner ok"><b>Please go to ' + esc(q.provider_name) + ' now.</b></div>' : '') +
    (waiting ? '<div><div class="pos">' + (q.people_ahead === 0 ? 'You are next' : q.people_ahead + (q.people_ahead === 1 ? ' person' : ' people') + ' ahead') + '</div><div class="muted">' + (q.est_wait_min != null && q.people_ahead > 0 ? 'Estimated wait about <b>' + q.est_wait_min + ' min</b>' : 'Please stay close to the desk') + '</div></div>' +
      '<div class="progress" aria-hidden="true"><i style="width:' + Math.max(8, 100 - q.people_ahead * 18) + '%"></i></div>' : '') +
    (q.now_serving != null && !done ? '<div class="small muted">Now serving <b>#' + q.now_serving + '</b></div>' : '') +
    (q.status === 'completed' ? '<p class="muted">Thank you for visiting. We hope it went well.</p>' + (T.email ? '<button class="btn primary" data-act="tReview">Leave a review</button>' : '') : '') +
    (q.status === 'no_show' && T.email ? '<a class="btn primary" href="' + esc(orgUrl(q.org_slug) + '&manage=' + q.ref_code + '&email=' + encodeURIComponent(T.email)) + '">Rebook</a>' : '') +
    (!done ? '<div>' + qrBox(ticketUrl(q.org_slug, q.ref_code)) + '<div class="codebig" style="margin-top:10px">' + esc(q.ref_code) + '</div><div class="tiny muted">Show this QR code or the reference at reception</div></div>' : '') +
    '<div class="row noprint" style="justify-content:center">' + (canCheckin ? '<button class="btn primary" data-act="tCheckin">📍 I am here: check me in</button>' : '') +
    (!done ? '<button class="btn" data-act="tAlerts">' + (T.alertsOn ? '🔔 Alerts on' : '🔔 Alert me when it is my turn') + '</button>' : '') +
    '<button class="btn ghost" onclick="window.print()">Print</button></div>' +
    (T.email ? '<div class="noprint"><button class="linkbtn small" data-act="tManage">Reschedule or cancel</button></div>' : '') +
    '<div class="tiny muted noprint">This page refreshes by itself every ' + (isLite() ? '30' : '10') + ' seconds.</div></div></div>';
}
acts.tCheckin = async function () {
  var r = await sb.rpc('checkin_booking', { p_ref: T.ref, p_email: T.email });
  if (r.error || !r.data) return toast((r.error && r.error.message) || 'Check-in opens 2 hours before your appointment');
  toast('Checked in!'); refreshTicket();
};
acts.tManage = function () { S = null; openManage(T.ref, T.email); };
acts.tReview = function () { S = null; openManage(T.ref, T.email); };
acts.tAlerts = async function () {
  T.alertsOn = true;
  try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); } catch (e) {}
  toast('We will buzz this page when you are close or called'); drawTicket(T.last);
};
function maybeAlert(q, prev) {
  if (!T.alertsOn) return;
  if (q.status === 'in_service' && !T.alerted.called) { T.alerted.called = true; alertUser('It is your turn. Please go to ' + q.provider_name + '.'); }
  else if (q.people_ahead != null && q.people_ahead <= 2 && q.people_ahead > 0 && !T.alerted.soon) { T.alerted.soon = true; alertUser('Almost your turn: ' + q.people_ahead + ' ahead of you.'); }
}
function alertUser(msg) {
  try { if (navigator.vibrate) navigator.vibrate([250, 120, 250, 120, 400]); } catch (e) {}
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification('Booking Hub', { body: msg }); } catch (e) {}
  toast(msg);
  var t = document.title; document.title = '🔔 ' + msg; setTimeout(function () { document.title = t; }, 8000);
}

/* ------------------------------------------------------ WAITING-ROOM BOARD */
async function renderBoard() {
  var slug = params.get('org');
  var o = await sb.from('organizations').select('name,accent,logo_url').eq('slug', slug).maybeSingle();
  if (!o.data) { $('#app').innerHTML = '<div class="card empty">Not found</div>'; return; }
  document.documentElement.style.setProperty('--accent', (o.data.accent && o.data.accent !== '#4f46e5' ? o.data.accent : '#4a78a8'));
  $('#brandName').textContent = o.data.name; document.title = 'Queue board · ' + o.data.name;
  renderNav('<button class="btn sm" data-act="fullscreen">⛶ Full screen</button>');
  var prev = {};
  async function tick() {
    var r = await sb.rpc('queue_board', { p_slug: slug });
    if (r.error) return;
    var rows = r.data || [];
    $('#app').innerHTML = '<div class="row between" style="margin-bottom:14px"><h1>' + esc(o.data.name) + '</h1><div class="muted" id="clk" style="font-size:22px;font-weight:700"></div></div>' +
      '<div class="board">' + (rows.map(function (x) {
        var changed = prev[x.provider_name] !== undefined && prev[x.provider_name] !== x.now_serving;
        return '<div class="card bcard' + (changed ? ' flash' : '') + '"><div class="muted">' + esc(x.provider_title || '') + '</div><h2>' + esc(x.provider_name) + '</h2><div class="muted" style="margin-top:10px">Now serving</div><div class="big">' + (x.now_serving != null ? '#' + x.now_serving : '-') + '</div><div class="muted" style="margin-top:8px">' + x.waiting + ' waiting</div></div>';
      }).join('') || '<div class="card empty">No one is on duty yet.</div>') + '</div>';
    rows.forEach(function (x) { prev[x.provider_name] = x.now_serving; });
    clock();
  }
  function clock() { var c = $('#clk'); if (c) c.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
  await tick(); every(isLite() ? 20000 : 5000, tick); every(20000, clock);
}
acts.fullscreen = function () { try { document.documentElement.requestFullscreen(); } catch (e) { toast('Full screen is not available here'); } };
