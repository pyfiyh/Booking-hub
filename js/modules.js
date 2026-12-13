/* ===== modules: feature switches, page settings, rooms & stays, events & classes, packages ===== */

var FEATURE_DEFS = [
  ['appointments', 'Appointments and tables', 'Time slots with a person or a table (use party size for restaurants)'],
  ['queue', 'Live queue and walk-ins', 'QR tickets, waiting-room board, walk-in desk'],
  ['rooms', 'Rooms and nights', 'Hotels and guest houses: room types, check-in and check-out'],
  ['events', 'Events and classes', 'Limited places, tickets, door check-in'],
  ['packages', 'Packages and memberships', 'Sell bundles of visits or passes; staff redeem visits'],
  ['tables', 'Ask for party size', 'Ask how many people and match a table by seats'],
  ['reviews', 'Reviews', 'Show customer reviews on your page']
];
var TYPE_PRESETS = {
  clinic: ['appointments', 'queue', 'reviews'], hospital: ['appointments', 'queue', 'reviews'], doctor: ['appointments', 'queue', 'reviews'], dentist: ['appointments', 'queue', 'reviews'],
  university: ['appointments', 'queue', 'reviews'], 'government office': ['appointments', 'queue', 'reviews'],
  salon: ['appointments', 'packages', 'reviews'], barber: ['appointments', 'packages', 'reviews'], spa: ['appointments', 'packages', 'reviews'],
  restaurant: ['appointments', 'tables', 'events', 'reviews'], gym: ['events', 'packages', 'appointments', 'reviews'],
  hotel: ['rooms', 'events', 'reviews'], 'guest house': ['rooms', 'reviews'], other: ['appointments', 'queue', 'reviews']
};
function orgFeatures(o) {
  var base = TYPE_PRESETS[String((o && o.type) || '').toLowerCase()] || TYPE_PRESETS.other, f = {};
  FEATURE_DEFS.forEach(function (d) { f[d[0]] = false; });
  base.forEach(function (k) { f[k] = true; });
  var ov = (o && o.features) || {};
  Object.keys(ov).forEach(function (k) { if (k in f) f[k] = !!ov[k]; });
  return f;
}
function defaultMode(o) {
  var f = orgFeatures(o), base = TYPE_PRESETS[String((o && o.type) || '').toLowerCase()] || TYPE_PRESETS.other;
  var order = base.filter(function (k) { return ['appointments', 'rooms', 'events', 'packages'].indexOf(k) >= 0; }).concat(['appointments', 'rooms', 'events', 'packages']);
  for (var i = 0; i < order.length; i++) if (f[order[i]]) return order[i];
  return 'appointments';
}
function providerWord(o) {
  var t = String((o && o.type) || '').toLowerCase(), f = orgFeatures(o);
  if (f.tables) return 'Table';
  if (['clinic', 'hospital', 'doctor', 'dentist'].indexOf(t) >= 0) return 'Doctor';
  if (['salon', 'barber', 'spa'].indexOf(t) >= 0) return 'Stylist';
  if (t === 'gym') return 'Trainer';
  return 'Staff member';
}
function toLocalInput(ts, tz) {
  var p = {}; new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ts)).forEach(function (x) { p[x.type] = x.value; });
  return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute;
}
function fromLocalInput(v, tz) { var a = v.split('T'), t = a[1].split(':'); return zoned(a[0], +t[0] * 60 + +t[1], tz).toISOString(); }
function refFrom(text) {
  text = String(text || '').trim(); var m = text.match(/[?&](?:event|stay|package|ticket|manage)=([A-Za-z0-9]+)/);
  return (m ? m[1] : text).toUpperCase();
}
function nightsBetween(a, b) { return Math.round((dayDate(b) - dayDate(a)) / 864e5); }

/* ================================================================ ADMIN: tabs */
function tabsFor(role, org) {
  if (role === 'provider') return ROLE_TABS.provider;
  var f = orgFeatures(org), T = [], add = function (k, l) { T.push([k, l]); };
  if (role === 'admin') {
    add('overview', 'Overview');
    if (f.appointments || f.queue) add('bookings', 'Bookings');
    if (f.queue) add('queue', 'Queue');
    if (f.rooms) add('rooms', 'Rooms & stays');
    if (f.events) add('events', 'Events & classes');
    if (f.packages) add('packages', 'Packages');
    if (f.appointments) add('services', 'Services');
    if (f.appointments || f.tables) add('providers', providerWord(org) + 's & hours');
    add('branches', 'Branches'); add('team', 'Team'); add('payments', 'Payments'); add('reports', 'Reports'); add('notifications', 'Notifications'); add('activity', 'Activity');
    add('page', 'Page & features'); add('settings', 'Settings');
  } else {
    if (f.queue) add('queue', 'Queue');
    if (f.appointments || f.queue) add('bookings', 'Bookings');
    if (f.rooms) add('rooms', 'Rooms & stays');
    if (f.events) add('events', 'Events & classes');
    if (f.packages) add('packages', 'Packages');
  }
  if (!T.length) add('bookings', 'Bookings');
  return T;
}

/* ================================================================ ADMIN: page & features */
PANES.page = function () {
  var o = A.org, f = orgFeatures(o), pg = o.page || {};
  $('#pane').innerHTML = '<div class="cols"><div class="card"><h3>What this institution offers</h3><p class="muted small" style="margin:4px 0 12px">Defaults come from the type (' + esc(o.type) + '). Switch things on or off. Your page and dashboard change straight away.</p>' +
    '<form data-form="features" class="stack-sm">' + FEATURE_DEFS.map(function (d) {
      return '<label class="check" style="padding:8px 0;border-top:1px solid var(--glass-edge)"><input type="checkbox" name="ft_' + d[0] + '" ' + (f[d[0]] ? 'checked' : '') + '> <span><b>' + esc(d[1]) + '</b><div class="muted small" style="font-weight:400">' + esc(d[2]) + '</div></span></label>';
    }).join('') + '<button class="btn primary" type="submit">Save features</button></form></div>' +
    '<div class="card"><h3>Public page</h3><p class="muted small" style="margin:4px 0 12px">What customers see at your link.</p><form data-form="pageSettings" class="stack-sm">' +
    '<div class="field"><label>Cover image URL</label><input name="cover_url" type="url" value="' + esc(pg.cover_url || '') + '" placeholder="https://…"></div>' +
    '<div class="field"><label>About us</label><textarea name="about">' + esc(o.about || '') + '</textarea></div>' +
    '<div class="field"><label>Opening hours (shown on the page)</label><textarea name="hours_text" placeholder="Mon–Fri 8am–6pm&#10;Sat 9am–2pm">' + esc(pg.hours_text || '') + '</textarea></div>' +
    '<div class="field"><label>Main button wording</label><input name="cta_label" value="' + esc(pg.cta_label || '') + '" placeholder="Book appointment"></div>' +
    '<div class="two"><div class="field"><label>WhatsApp number</label><input name="whatsapp" value="' + esc(pg.whatsapp || '') + '" placeholder="233241234567"></div><div class="field"><label>Website</label><input name="website" type="url" value="' + esc(pg.website || '') + '"></div></div>' +
    '<div class="two"><div class="field"><label>Instagram link</label><input name="instagram" type="url" value="' + esc(pg.instagram || '') + '"></div><div class="field"><label>Facebook link</label><input name="facebook" type="url" value="' + esc(pg.facebook || '') + '"></div></div>' +
    '<div class="field"><label>Gallery image URLs (one per line)</label><textarea name="gallery" placeholder="https://…">' + esc((pg.gallery || []).join('\n')) + '</textarea></div>' +
    '<button class="btn primary" type="submit">Save page</button></form></div></div>';
};
forms.features = async function (f) {
  var feats = {}; FEATURE_DEFS.forEach(function (d) { feats[d[0]] = f.elements['ft_' + d[0]].checked; });
  var r = await sb.from('organizations').update({ features: feats }).eq('id', A.orgId); if (r.error) return toast(r.error.message);
  A.org.features = feats; toast('Saved'); drawAdmin();
};
forms.pageSettings = async function (f) {
  var v = Object.fromEntries(new FormData(f)), url = function (s) { s = String(s || '').trim(); return /^https?:\/\//i.test(s) ? s : ''; };
  var pg = { cover_url: url(v.cover_url), hours_text: String(v.hours_text || '').trim().slice(0, 600), cta_label: String(v.cta_label || '').trim().slice(0, 40), whatsapp: String(v.whatsapp || '').replace(/\D/g, '').slice(0, 15),
    website: url(v.website), instagram: url(v.instagram), facebook: url(v.facebook), gallery: String(v.gallery || '').split('\n').map(url).filter(Boolean).slice(0, 12) };
  var r = await sb.from('organizations').update({ page: pg, about: String(v.about || '').trim() || null }).eq('id', A.orgId); if (r.error) return toast(r.error.message);
  A.org.page = pg; A.org.about = String(v.about || '').trim() || null; toast('Page saved');
};

/* ================================================================ ADMIN: rooms & stays */
PANES.rooms = async function () {
  $('#pane').innerHTML = '<div class="empty">Loading…</div>';
  var r = await Promise.all([sb.from('room_types').select('*').eq('org_id', A.orgId).order('price'), sb.from('stays').select('*, room_types(name)').eq('org_id', A.orgId).order('check_in', { ascending: false }).limit(300)]);
  if (A.tab !== 'rooms') return;
  A.rooms = r[0].data || []; A.stays = r[1].data || []; drawRooms();
};
function drawRooms() {
  var cur = acur(), today = todayIn(atz()), filt = A.stayFilter || 'upcoming';
  var list = A.stays.filter(function (s) { return filt === 'all' ? true : filt === 'upcoming' ? (s.check_out >= today && s.status !== 'cancelled' && s.status !== 'checked_out') : s.check_out < today || s.status === 'checked_out' || s.status === 'cancelled'; });
  $('#pane').innerHTML = '<div class="card"><div class="row between"><h3>Room types</h3><button class="btn sm primary" data-act="roomEdit" data-id="">+ Room type</button></div>' +
    (A.rooms.map(function (r) {
      return '<div class="li"><div class="row nowrap">' + (r.photo_url ? '<img src="' + esc(r.photo_url) + '" alt="" style="width:64px;height:48px;object-fit:cover;border-radius:10px">' : '<span class="avatar">🛏</span>') +
        '<div><b>' + esc(r.name) + '</b> ' + (r.active ? '' : badge('cancelled', 'hidden')) + '<div class="small muted">' + money(r.price, cur) + ' / night · sleeps ' + r.capacity + ' · ' + r.quantity + ' room' + (r.quantity > 1 ? 's' : '') + '</div></div></div>' +
        '<button class="btn sm" data-act="roomEdit" data-id="' + r.id + '">Edit</button></div>';
    }).join('') || '<div class="empty">Add your first room type, for example Standard, Deluxe or Suite.</div>') + '</div>' +
    '<div class="card" style="margin-top:14px"><div class="row between"><h3>Stays</h3><div class="row"><div class="chips">' + [['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All']].map(function (c) { return '<button class="chip ' + (filt === c[0] ? 'on' : '') + '" data-act="stayFilter" data-k="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
    (A.rooms.length ? '<button class="btn sm primary" data-act="stayNew">+ New stay</button>' : '') + '</div></div>' +
    (list.length ? '<div class="tblwrap"><table class="tbl"><thead><tr><th>Guest</th><th>Room</th><th>Dates</th><th>Guests</th><th>Status</th><th>Payment</th></tr></thead><tbody>' + list.map(function (s) {
      return '<tr><td><b>' + esc(s.guest_name) + '</b><div class="tiny muted">' + esc(s.guest_email) + (s.guest_phone ? ' · ' + esc(s.guest_phone) : '') + '<br>' + esc(s.ref_code) + '</div></td><td>' + esc(s.room_types ? s.room_types.name : '') + '</td>' +
        '<td class="small">' + esc(s.check_in) + ' → ' + esc(s.check_out) + '<div class="tiny muted">' + nightsBetween(s.check_in, s.check_out) + ' night(s)</div></td><td>' + s.guests + '</td>' +
        '<td><select data-change="stayStatus" data-id="' + s.id + '" style="min-height:34px;padding:4px 8px;width:auto">' + ['confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show'].map(function (x) { return '<option value="' + x + '" ' + (s.status === x ? 'selected' : '') + '>' + x.replace('_', ' ') + '</option>'; }).join('') + '</select></td>' +
        '<td>' + (s.payment_status === 'paid' ? badge('paid') : '<button class="btn sm ok" data-act="stayPaid" data-id="' + s.id + '">Mark paid · ' + money(s.total, cur) + '</button>') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<div class="empty">No stays here.</div>') + '</div>';
}
acts.stayFilter = function (el) { A.stayFilter = el.dataset.k; drawRooms(); };
changes.stayStatus = async function (el) { var r = await sb.from('stays').update({ status: el.value }).eq('id', el.dataset.id); toast(r.error ? r.error.message : 'Updated'); if (!r.error) { var s = A.stays.filter(function (x) { return x.id === el.dataset.id; })[0]; if (s) s.status = el.value; } };
acts.stayPaid = async function (el) { var r = await sb.from('stays').update({ payment_status: 'paid' }).eq('id', el.dataset.id); if (r.error) return toast(r.error.message); var s = A.stays.filter(function (x) { return x.id === el.dataset.id; })[0]; if (s) s.payment_status = 'paid'; drawRooms(); };
acts.roomEdit = function (el) {
  var r = A.rooms.filter(function (x) { return x.id === el.dataset.id; })[0] || { active: true, capacity: 2, quantity: 1, price: 0, amenities: [] };
  modal('<h2 style="margin-bottom:12px">' + (r.id ? 'Edit room type' : 'New room type') + '</h2><form data-form="roomSave" class="stack-sm"><input type="hidden" name="id" value="' + esc(r.id || '') + '">' +
    '<div class="field"><label>Name</label><input name="name" value="' + esc(r.name || '') + '" required placeholder="Deluxe double"></div>' +
    '<div class="field"><label>Description</label><textarea name="description">' + esc(r.description || '') + '</textarea></div>' +
    '<div class="field"><label>Photo URL</label><input name="photo_url" type="url" value="' + esc(r.photo_url || '') + '"></div>' +
    '<div class="three"><div class="field"><label>Price / night</label><input name="price" type="number" min="0" step="0.01" value="' + r.price + '" required></div><div class="field"><label>Sleeps</label><input name="capacity" type="number" min="1" value="' + r.capacity + '" required></div><div class="field"><label>How many rooms</label><input name="quantity" type="number" min="1" value="' + r.quantity + '" required></div></div>' +
    '<div class="field"><label>Amenities (comma separated)</label><input name="amenities" value="' + esc((r.amenities || []).join(', ')) + '" placeholder="Wi-Fi, Air conditioning, Breakfast"></div>' +
    '<label class="check"><input type="checkbox" name="active" ' + (r.active ? 'checked' : '') + '> Visible and bookable</label><button class="btn primary block" type="submit">Save</button></form>');
};
forms.roomSave = async function (f) {
  var d = { org_id: A.orgId, name: f.name.value.trim(), description: f.description.value.trim() || null, photo_url: f.photo_url.value.trim() || null, price: +f.price.value, capacity: +f.capacity.value, quantity: +f.quantity.value,
    amenities: f.amenities.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean), active: f.active.checked };
  var id = f.id.value, r = id ? await sb.from('room_types').update(d).eq('id', id) : await sb.from('room_types').insert(d);
  if (r.error) return toast(r.error.message); closeModal(); toast('Saved'); PANES.rooms();
};
acts.stayNew = function () {
  var today = todayIn(atz());
  modal('<h2 style="margin-bottom:12px">New stay</h2><form data-form="stayCreate" class="stack-sm"><div class="field"><label>Room</label><select name="room">' + A.rooms.filter(function (r) { return r.active; }).map(function (r) { return '<option value="' + r.id + '">' + esc(r.name) + '</option>'; }).join('') + '</select></div>' +
    '<div class="three"><div class="field"><label>Check-in</label><input name="in" type="date" min="' + today + '" value="' + today + '" required></div><div class="field"><label>Check-out</label><input name="out" type="date" min="' + today + '" value="' + addDays(today, 1) + '" required></div><div class="field"><label>Guests</label><input name="guests" type="number" min="1" value="1"></div></div>' +
    '<div class="two"><div class="field"><label>Guest name</label><input name="name" required></div><div class="field"><label>Email</label><input name="email" type="email" required></div></div><div class="field"><label>Phone</label><input name="phone"></div>' +
    '<button class="btn primary block" type="submit">Create stay</button></form>');
};
forms.stayCreate = async function (f) {
  var r = await sb.rpc('create_stay', { p_room: f.room.value, p_in: f.in.value, p_out: f.out.value, p_guests: +f.guests.value || 1, p_name: f.name.value, p_email: f.email.value, p_phone: f.phone.value || null, p_notes: 'Created by staff' });
  if (r.error) return toast(r.error.message); closeModal(); toast('Stay ' + r.data.ref + ' created'); PANES.rooms();
};

/* ================================================================ ADMIN: events & classes */
PANES.events = async function () {
  $('#pane').innerHTML = '<div class="empty">Loading…</div>';
  var r = await Promise.all([sb.from('events').select('*').eq('org_id', A.orgId).order('starts_at', { ascending: false }).limit(100), sb.from('tickets').select('*').eq('org_id', A.orgId).order('created_at', { ascending: false }).limit(500)]);
  if (A.tab !== 'events') return;
  A.events = r[0].data || []; A.tickets = r[1].data || []; drawEvents();
};
function evSold(id) { return A.tickets.filter(function (t) { return t.event_id === id && t.status !== 'cancelled'; }).reduce(function (n, t) { return n + t.qty; }, 0); }
function drawEvents() {
  var tz = atz(), cur = acur();
  $('#pane').innerHTML = '<div class="card"><h3>Check someone in</h3><form data-form="ticketCheckin" class="row nowrap" style="margin-top:8px"><input name="ref" placeholder="Type, scan or paste the reference" required><button class="btn primary" type="submit">Check in</button></form></div>' +
    '<div class="card" style="margin-top:14px"><div class="row between"><h3>Events and classes</h3><button class="btn sm primary" data-act="evEdit" data-id="">+ New</button></div>' +
    (A.events.map(function (e) {
      var sold = evSold(e.id);
      return '<div class="li"><div><b>' + esc(e.title) + '</b> ' + badge(e.kind === 'class' ? 'confirmed' : 'online', e.kind) + (e.active ? '' : ' ' + badge('cancelled', 'hidden')) +
        '<div class="small muted">' + esc(fmtDT(e.starts_at, tz)) + (e.location ? ' · ' + esc(e.location) : '') + ' · ' + (e.price > 0 ? money(e.price, cur) : 'Free') + '</div>' +
        '<div class="small">' + sold + ' / ' + e.capacity + ' places taken</div><div class="progress" style="max-width:240px;margin-top:4px"><i style="width:' + Math.min(100, sold / e.capacity * 100) + '%"></i></div></div>' +
        '<div class="row"><button class="btn sm" data-act="evPeople" data-id="' + e.id + '">People (' + A.tickets.filter(function (t) { return t.event_id === e.id && t.status !== 'cancelled'; }).length + ')</button><button class="btn sm" data-act="evEdit" data-id="' + e.id + '">Edit</button></div></div>';
    }).join('') || '<div class="empty">Create your first event or class.</div>') + '</div>';
}
forms.ticketCheckin = async function (f) {
  var r = await sb.rpc('checkin_ticket', { p_ref: refFrom(f.ref.value) }); if (r.error) return toast(r.error.message);
  toast((r.data.already ? 'Already checked in: ' : 'Welcome ') + r.data.name + ' · ' + r.data.qty + ' place(s) · ' + r.data.title); f.ref.value = ''; PANES.events();
};
acts.evEdit = function (el) {
  var tz = atz(), e = A.events.filter(function (x) { return x.id === el.dataset.id; })[0] || { kind: 'event', capacity: 20, price: 0, active: true, starts_at: new Date(Date.now() + 864e5 * 3).toISOString() };
  modal('<h2 style="margin-bottom:12px">' + (e.id ? 'Edit' : 'New') + ' event or class</h2><form data-form="evSave" class="stack-sm"><input type="hidden" name="id" value="' + esc(e.id || '') + '">' +
    '<div class="two"><div class="field"><label>Type</label><select name="kind"><option value="event" ' + (e.kind === 'event' ? 'selected' : '') + '>Event</option><option value="class" ' + (e.kind === 'class' ? 'selected' : '') + '>Class</option></select></div><div class="field"><label>Title</label><input name="title" value="' + esc(e.title || '') + '" required></div></div>' +
    '<div class="field"><label>Description</label><textarea name="description">' + esc(e.description || '') + '</textarea></div>' +
    '<div class="two"><div class="field"><label>Starts (' + esc(tz) + ')</label><input name="starts" type="datetime-local" value="' + toLocalInput(e.starts_at, tz) + '" required></div><div class="field"><label>Ends (optional)</label><input name="ends" type="datetime-local" value="' + (e.ends_at ? toLocalInput(e.ends_at, tz) : '') + '"></div></div>' +
    '<div class="two"><div class="field"><label>Location</label><input name="location" value="' + esc(e.location || '') + '"></div><div class="field"><label>Photo URL</label><input name="photo_url" type="url" value="' + esc(e.photo_url || '') + '"></div></div>' +
    '<div class="two"><div class="field"><label>Price per place (0 = free)</label><input name="price" type="number" min="0" step="0.01" value="' + e.price + '" required></div><div class="field"><label>Places available</label><input name="capacity" type="number" min="1" value="' + e.capacity + '" required></div></div>' +
    '<label class="check"><input type="checkbox" name="active" ' + (e.active ? 'checked' : '') + '> Visible and bookable</label><button class="btn primary block" type="submit">Save</button></form>');
};
forms.evSave = async function (f) {
  var tz = atz(), d = { org_id: A.orgId, kind: f.kind.value, title: f.title.value.trim(), description: f.description.value.trim() || null, location: f.location.value.trim() || null, photo_url: f.photo_url.value.trim() || null,
    starts_at: fromLocalInput(f.starts.value, tz), ends_at: f.ends.value ? fromLocalInput(f.ends.value, tz) : null, price: +f.price.value, capacity: +f.capacity.value, active: f.active.checked };
  var id = f.id.value, r = id ? await sb.from('events').update(d).eq('id', id) : await sb.from('events').insert(d);
  if (r.error) return toast(r.error.message); closeModal(); toast('Saved'); PANES.events();
};
acts.evPeople = function (el) {
  var e = A.events.filter(function (x) { return x.id === el.dataset.id; })[0], cur = acur();
  var ts = A.tickets.filter(function (t) { return t.event_id === e.id; });
  modal('<div class="row between" style="margin-bottom:10px"><h2>' + esc(e.title) + '</h2><button class="btn ghost sm" data-act="closeModal">✕</button></div>' +
    (ts.map(function (t) {
      return '<div class="li"><div><b>' + esc(t.name) + '</b> · ' + t.qty + ' place(s) ' + badge(t.status === 'attended' ? 'completed' : t.status) + '<div class="tiny muted">' + esc(t.email) + (t.phone ? ' · ' + esc(t.phone) : '') + ' · ' + esc(t.ref_code) + '</div></div>' +
        '<div class="row">' + (t.status === 'confirmed' ? '<button class="btn sm primary" data-act="tkIn" data-ref="' + t.ref_code + '" data-ev="' + e.id + '">Check in</button>' : '') + (t.payment_status !== 'paid' && t.total > 0 && t.status !== 'cancelled' ? '<button class="btn sm ok" data-act="tkPaid" data-id="' + t.id + '" data-ev="' + e.id + '">Paid ' + money(t.total, cur) + '</button>' : '') + '</div></div>';
    }).join('') || '<div class="empty">Nobody has booked yet.</div>'), true);
};
acts.tkIn = async function (el) { var r = await sb.rpc('checkin_ticket', { p_ref: el.dataset.ref }); if (r.error) return toast(r.error.message); toast('Checked in'); await PANES.events(); acts.evPeople({ dataset: { id: el.dataset.ev } }); };
acts.tkPaid = async function (el) { var r = await sb.from('tickets').update({ payment_status: 'paid' }).eq('id', el.dataset.id); if (r.error) return toast(r.error.message); await PANES.events(); acts.evPeople({ dataset: { id: el.dataset.ev } }); };

/* ================================================================ ADMIN: packages */
PANES.packages = async function () {
  $('#pane').innerHTML = '<div class="empty">Loading…</div>';
  var r = await Promise.all([sb.from('packages').select('*').eq('org_id', A.orgId).order('price'), sb.from('customer_packages').select('*, packages(name,visits)').eq('org_id', A.orgId).order('created_at', { ascending: false }).limit(300)]);
  if (A.tab !== 'packages') return;
  A.packs = r[0].data || []; A.cpacks = r[1].data || []; drawPackages();
};
function drawPackages() {
  var cur = acur(), tz = atz(), live = A.packs.filter(function (p) { return p.active; });
  $('#pane').innerHTML = '<div class="cols"><div class="card"><div class="row between"><h3>Packages and memberships</h3><button class="btn sm primary" data-act="pkEdit" data-id="">+ New</button></div>' +
    (A.packs.map(function (p) { return '<div class="li"><div><b>' + esc(p.name) + '</b> ' + (p.active ? '' : badge('cancelled', 'hidden')) + '<div class="small muted">' + (p.visits ? p.visits + ' visits' : 'Unlimited visits') + (p.valid_days ? ' · valid ' + p.valid_days + ' days' : '') + ' · ' + money(p.price, cur) + '</div></div><button class="btn sm" data-act="pkEdit" data-id="' + p.id + '">Edit</button></div>'; }).join('') || '<div class="empty">Create a package, for example "10 haircuts" or "Monthly gym pass".</div>') + '</div>' +
    '<div class="card"><h3>Sell a package</h3>' + (live.length ? '<form data-form="pkSell" class="stack-sm" style="margin-top:8px"><div class="field"><label>Package</label><select name="pk">' + live.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + ' · ' + money(p.price, cur) + '</option>'; }).join('') + '</select></div>' +
      '<div class="two"><div class="field"><label>Customer name</label><input name="name" required></div><div class="field"><label>Email</label><input name="email" type="email" required></div></div><div class="field"><label>Phone</label><input name="phone"></div>' +
      '<label class="check"><input type="checkbox" name="paid" checked> Payment received</label><button class="btn primary block" type="submit">Sell</button></form>' : '<p class="muted small">Add a package first.</p>') + '</div></div>' +
    '<div class="card" style="margin-top:14px"><div class="row between"><h3>Customers</h3><form data-form="pkRedeem" class="row nowrap"><input name="ref" placeholder="Reference" style="max-width:170px" required><button class="btn sm primary" type="submit">Use a visit</button></form></div>' +
    (A.cpacks.length ? '<div class="tblwrap"><table class="tbl"><thead><tr><th>Customer</th><th>Package</th><th>Visits left</th><th>Expires</th><th>Status</th><th></th></tr></thead><tbody>' + A.cpacks.map(function (c) {
      return '<tr><td><b>' + esc(c.name) + '</b><div class="tiny muted">' + esc(c.email) + '<br>' + esc(c.ref_code) + '</div></td><td>' + esc(c.packages ? c.packages.name : '') + '</td><td>' + (c.visits_left == null ? '∞' : c.visits_left) + '</td><td class="small">' + esc(c.expires_at || 'never') + '</td><td>' + badge(c.status === 'used_up' ? 'completed' : c.status === 'active' ? 'confirmed' : 'cancelled', c.status.replace('_', ' ')) + '</td>' +
        '<td>' + (c.status === 'active' ? '<button class="btn sm primary" data-act="pkUse" data-ref="' + c.ref_code + '">Use a visit</button>' : '') + (c.payment_status !== 'paid' ? ' <button class="btn sm ok" data-act="pkPaid" data-id="' + c.id + '">Mark paid</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<div class="empty">No packages sold yet.</div>') + '</div>';
}
acts.pkEdit = function (el) {
  var p = A.packs.filter(function (x) { return x.id === el.dataset.id; })[0] || { active: true, price: 0 };
  modal('<h2 style="margin-bottom:12px">' + (p.id ? 'Edit' : 'New') + ' package</h2><form data-form="pkSave" class="stack-sm"><input type="hidden" name="id" value="' + esc(p.id || '') + '"><div class="field"><label>Name</label><input name="name" value="' + esc(p.name || '') + '" required placeholder="10 haircuts"></div>' +
    '<div class="field"><label>Description</label><textarea name="description">' + esc(p.description || '') + '</textarea></div>' +
    '<div class="three"><div class="field"><label>Visits (empty = unlimited)</label><input name="visits" type="number" min="1" value="' + (p.visits || '') + '"></div><div class="field"><label>Valid days (empty = never)</label><input name="valid_days" type="number" min="1" value="' + (p.valid_days || '') + '"></div><div class="field"><label>Price</label><input name="price" type="number" min="0" step="0.01" value="' + p.price + '" required></div></div>' +
    '<label class="check"><input type="checkbox" name="active" ' + (p.active ? 'checked' : '') + '> Available to sell</label><button class="btn primary block" type="submit">Save</button></form>');
};
forms.pkSave = async function (f) {
  var d = { org_id: A.orgId, name: f.name.value.trim(), description: f.description.value.trim() || null, visits: f.visits.value ? +f.visits.value : null, valid_days: f.valid_days.value ? +f.valid_days.value : null, price: +f.price.value, active: f.active.checked };
  var id = f.id.value, r = id ? await sb.from('packages').update(d).eq('id', id) : await sb.from('packages').insert(d);
  if (r.error) return toast(r.error.message); closeModal(); toast('Saved'); PANES.packages();
};
forms.pkSell = async function (f) {
  var r = await sb.rpc('sell_package', { p_package: f.pk.value, p_name: f.name.value, p_email: f.email.value, p_phone: f.phone.value || null, p_paid: f.paid.checked });
  if (r.error) return toast(r.error.message); toast('Sold. Reference ' + r.data.ref); PANES.packages();
};
async function redeemRef(ref) { var r = await sb.rpc('redeem_package', { p_ref: refFrom(ref) }); if (r.error) return toast(r.error.message); toast(r.data.name + ': ' + (r.data.visits_left == null ? 'visit recorded' : r.data.visits_left + ' visit(s) left')); PANES.packages(); }
forms.pkRedeem = function (f) { return redeemRef(f.ref.value); };
acts.pkUse = function (el) { return redeemRef(el.dataset.ref); };
acts.pkPaid = async function (el) { var r = await sb.from('customer_packages').update({ payment_status: 'paid' }).eq('id', el.dataset.id); if (r.error) return toast(r.error.message); PANES.packages(); };

/* ================================================================ PUBLIC PAGE */
function coverHtml() { var pg = (S.org.page || {}); return pg.cover_url ? '<div class="cover"><img src="' + esc(pg.cover_url) + '" alt="" loading="lazy"></div>' : ''; }
function orgExtras() {
  var o = S.org, pg = o.page || {}, out = '', links = [];
  if (pg.hours_text) out += '<div class="small" style="margin-top:12px;white-space:pre-line"><b>Opening hours</b><br><span class="muted">' + esc(pg.hours_text) + '</span></div>';
  if (pg.whatsapp) links.push('<a class="btn sm" href="https://wa.me/' + esc(pg.whatsapp) + '" target="_blank" rel="noopener">💬 WhatsApp</a>');
  if (pg.website) links.push('<a class="btn sm" href="' + esc(pg.website) + '" target="_blank" rel="noopener">🌐 Website</a>');
  if (pg.instagram) links.push('<a class="btn sm" href="' + esc(pg.instagram) + '" target="_blank" rel="noopener">Instagram</a>');
  if (pg.facebook) links.push('<a class="btn sm" href="' + esc(pg.facebook) + '" target="_blank" rel="noopener">Facebook</a>');
  if (links.length) out += '<div class="row" style="margin-top:12px">' + links.join('') + '</div>';
  if ((pg.gallery || []).length) out += '<div class="gallery">' + pg.gallery.map(function (u) { return '<img src="' + esc(u) + '" alt="" loading="lazy">'; }).join('') + '</div>';
  return out;
}
function modeBar() {
  var f = orgFeatures(S.org), pg = S.org.page || {}, items = [];
  if (f.appointments) items.push(['appointments', pg.cta_label || (f.tables ? '🍽 Book a table' : '📅 Book appointment')]);
  if (f.rooms) items.push(['rooms', '🛏 Rooms']);
  if (f.events) items.push(['events', '🎫 Events & classes']);
  if (f.packages) items.push(['packages', '🎁 Packages']);
  if (items.length < 2) return '';
  return '<div class="chips modebar">' + items.map(function (i) { return '<button class="chip ' + (S.mode === i[0] ? 'on' : '') + '" data-act="mode" data-k="' + i[0] + '">' + esc(i[1]) + '</button>'; }).join('') + '</div>';
}
acts.mode = function (el) { S.mode = el.dataset.k; S.stack = []; S.step = S.branches.length > 1 ? 'branch' : 'service'; drawBooking(); window.scrollTo(0, 0); };
function drawModule() {
  var f = orgFeatures(S.org);
  $('#app').innerHTML = orgHeader() + '<div id="modbody"></div>' + (f.reviews ? reviewsHtml() : '');
  ({ rooms: viewRooms, events: viewEvents, packages: viewPackages })[S.mode]();
}
function doneModal(title, lines, link) {
  modal('<div class="center stack"><div style="font-size:42px">✅</div><h2>' + esc(title) + '</h2>' + lines.map(function (l) { return '<div>' + l + '</div>'; }).join('') + (link ? qrBox(link) + '<div class="small muted">Show this QR code or the reference at the door.</div>' : '') +
    '<button class="btn primary block" data-act="closeModal">Done</button></div>');
}

/* ---- rooms ---- */
function viewRooms() {
  var tz = S.tz, today = todayIn(tz), st = S.stay = S.stay || { inn: today, out: addDays(today, 1), guests: 2, res: null };
  $('#modbody').innerHTML = '<h2 style="margin-bottom:12px">Find a room</h2><div class="card"><form data-form="roomSearch" class="row" style="align-items:flex-end">' +
    '<div class="field" style="flex:1;min-width:140px"><label>Check-in</label><input name="in" type="date" min="' + today + '" value="' + st.inn + '" required></div>' +
    '<div class="field" style="flex:1;min-width:140px"><label>Check-out</label><input name="out" type="date" min="' + today + '" value="' + st.out + '" required></div>' +
    '<div class="field" style="width:100px"><label>Guests</label><input name="guests" type="number" min="1" max="12" value="' + st.guests + '"></div><button class="btn primary" type="submit" style="margin-bottom:0">Search</button></form></div><div id="roomres" style="margin-top:14px"></div>';
  if (st.res) drawRoomRes();
}
forms.roomSearch = async function (f) {
  var st = S.stay; st.inn = f.in.value; st.out = f.out.value; st.guests = +f.guests.value || 1;
  if (st.out <= st.inn) return toast('Check-out must be after check-in');
  var r = await sb.rpc('room_availability', { p_org: S.org.id, p_in: st.inn, p_out: st.out, p_guests: st.guests });
  if (r.error) return toast(r.error.message); st.res = r.data || []; drawRoomRes();
};
function drawRoomRes() {
  var st = S.stay, cur = S.org.currency, n = nightsBetween(st.inn, st.out), box = $('#roomres'); if (!box) return;
  box.innerHTML = st.res.length ? '<div class="grid g2">' + st.res.map(function (r) {
    return '<div class="card">' + (r.photo_url ? '<img src="' + esc(r.photo_url) + '" alt="" class="roomimg">' : '') + '<h3>' + esc(r.name) + '</h3><div class="small muted" style="margin:4px 0 8px">' + esc(r.description || '') + '</div>' +
      '<div class="chips" style="margin-bottom:10px"><span class="pill">Sleeps ' + r.capacity + '</span>' + (r.amenities || []).map(function (a) { return '<span class="pill">' + esc(a) + '</span>'; }).join('') + '</div>' +
      '<div class="row between"><div><b style="font-size:20px">' + money(r.total, cur) + '</b><div class="small muted">' + n + ' night' + (n > 1 ? 's' : '') + ' · ' + money(r.price, cur) + ' / night</div></div>' +
      (r.rooms_left > 0 ? '<button class="btn primary" data-act="roomBook" data-id="' + r.room_type_id + '">Book' + (r.rooms_left <= 2 ? ' · ' + r.rooms_left + ' left' : '') + '</button>' : '<span class="badge b-cancelled">Fully booked</span>') + '</div></div>';
  }).join('') + '</div>' : '<div class="card empty">No rooms for those dates and guests. Try different dates.</div>';
}
acts.roomBook = function (el) {
  var st = S.stay, r = st.res.filter(function (x) { return x.room_type_id === el.dataset.id; })[0], u = S.user;
  modal('<h2 style="margin-bottom:4px">' + esc(r.name) + '</h2><div class="muted small" style="margin-bottom:12px">' + esc(st.inn) + ' → ' + esc(st.out) + ' · ' + st.guests + ' guest(s) · ' + money(r.total, S.org.currency) + ' (pay at the property)</div>' +
    '<form data-form="roomConfirm" class="stack-sm"><input type="hidden" name="room" value="' + r.room_type_id + '"><div class="field"><label>Your name</label><input name="name" required value="' + esc(u && u.user_metadata && u.user_metadata.full_name || '') + '"></div>' +
    '<div class="two"><div class="field"><label>Email</label><input name="email" type="email" required value="' + esc(u ? u.email : '') + '"></div><div class="field"><label>Phone</label><input name="phone"></div></div>' +
    '<div class="field"><label>Notes (optional)</label><textarea name="notes" placeholder="Arrival time, requests"></textarea></div><button class="btn primary block" type="submit">Confirm booking</button></form>');
};
forms.roomConfirm = async function (f) {
  var st = S.stay, r = await sb.rpc('create_stay', { p_room: f.room.value, p_in: st.inn, p_out: st.out, p_guests: st.guests, p_name: f.name.value, p_email: f.email.value, p_phone: f.phone.value || null, p_notes: f.notes.value || null });
  if (r.error) { toast(r.error.message); return; }
  closeModal(); st.res = null;
  doneModal('Stay confirmed', ['Reference <b>' + esc(r.data.ref) + '</b>', esc(st.inn) + ' → ' + esc(st.out) + ' · ' + r.data.nights + ' night(s)', 'Total ' + money(r.data.total, r.data.currency) + ', pay at the property', 'A confirmation was sent to ' + esc(f.email.value)], orgUrl(S.org.slug) + '&stay=' + r.data.ref + '&email=' + encodeURIComponent(f.email.value));
  viewRooms();
};

/* ---- events and classes ---- */
async function viewEvents() {
  $('#modbody').innerHTML = '<h2 style="margin-bottom:12px">Events and classes</h2><div class="empty">Loading…</div>';
  var r = await sb.rpc('public_events', { p_org: S.org.id }); if (!$('#modbody')) return;
  S.events = r.data || [];
  $('#modbody').innerHTML = '<h2 style="margin-bottom:12px">Events and classes</h2>' + (r.error ? '<div class="card empty">' + esc(r.error.message) + '</div>' : S.events.length ? '<div class="grid g2">' + S.events.map(function (e) {
    return '<div class="card">' + (e.photo_url ? '<img src="' + esc(e.photo_url) + '" alt="" class="roomimg">' : '') + '<div class="row between"><h3>' + esc(e.title) + '</h3>' + badge(e.kind === 'class' ? 'confirmed' : 'online', e.kind) + '</div>' +
      '<div class="small" style="margin:6px 0"><b>' + esc(fmtDT(e.starts_at, S.tz)) + '</b>' + (e.location ? ' · ' + esc(e.location) : '') + '</div><div class="small muted">' + esc(e.description || '') + '</div>' +
      '<div class="row between" style="margin-top:12px"><div><b>' + (e.price > 0 ? money(e.price, S.org.currency) : 'Free') + '</b><div class="small ' + (e.spots_left < 1 ? '' : 'muted') + '">' + (e.spots_left < 1 ? 'Sold out' : e.spots_left + ' place(s) left') + '</div></div>' +
      (e.spots_left > 0 ? '<button class="btn primary" data-act="evBook" data-id="' + e.id + '">Book</button>' : '<span class="badge b-cancelled">Full</span>') + '</div></div>';
  }).join('') + '</div>' : '<div class="card empty">No upcoming events or classes yet.</div>');
}
acts.evBook = function (el) {
  var e = S.events.filter(function (x) { return x.id === el.dataset.id; })[0], u = S.user, max = Math.min(10, e.spots_left);
  modal('<h2 style="margin-bottom:4px">' + esc(e.title) + '</h2><div class="muted small" style="margin-bottom:12px">' + esc(fmtDT(e.starts_at, S.tz)) + (e.price > 0 ? ' · ' + money(e.price, S.org.currency) + ' per place (pay at the door)' : ' · Free') + '</div>' +
    '<form data-form="evConfirm" class="stack-sm"><input type="hidden" name="ev" value="' + e.id + '"><div class="field"><label>Your name</label><input name="name" required value="' + esc(u && u.user_metadata && u.user_metadata.full_name || '') + '"></div>' +
    '<div class="two"><div class="field"><label>Email</label><input name="email" type="email" required value="' + esc(u ? u.email : '') + '"></div><div class="field"><label>Phone</label><input name="phone"></div></div>' +
    '<div class="field"><label>Places</label><select name="qty">' + Array.from({ length: max }, function (_, i) { return '<option>' + (i + 1) + '</option>'; }).join('') + '</select></div><button class="btn primary block" type="submit">Book my place</button></form>');
};
forms.evConfirm = async function (f) {
  var r = await sb.rpc('buy_tickets', { p_event: f.ev.value, p_name: f.name.value, p_email: f.email.value, p_phone: f.phone.value || null, p_qty: +f.qty.value });
  if (r.error) return toast(r.error.message); closeModal();
  doneModal('You are booked', ['<b>' + esc(r.data.title) + '</b>', r.data.qty + ' place(s) · ' + (r.data.total > 0 ? money(r.data.total, r.data.currency) + ' at the door' : 'Free'), 'Reference <b>' + esc(r.data.ref) + '</b>'], orgUrl(S.org.slug) + '&event=' + r.data.ref + '&email=' + encodeURIComponent(f.email.value));
  viewEvents();
};

/* ---- packages ---- */
async function viewPackages() {
  var r = await sb.from('packages').select('*').eq('org_id', S.org.id).eq('active', true).order('price'), pg = S.org.page || {}, cur = S.org.currency;
  if (!$('#modbody')) return;
  $('#modbody').innerHTML = '<h2 style="margin-bottom:12px">Packages and memberships</h2>' + ((r.data || []).length ? '<div class="grid g2">' + r.data.map(function (p) {
    return '<div class="card"><h3>' + esc(p.name) + '</h3><div class="small muted" style="margin:4px 0 10px">' + esc(p.description || '') + '</div><div class="chips"><span class="pill">' + (p.visits ? p.visits + ' visits' : 'Unlimited') + '</span>' + (p.valid_days ? '<span class="pill">' + p.valid_days + ' days</span>' : '') + '</div>' +
      '<div class="row between" style="margin-top:12px"><b style="font-size:20px">' + money(p.price, cur) + '</b><span class="small muted">Buy at the front desk</span></div></div>';
  }).join('') + '</div>' + ((S.org.phone || pg.whatsapp) ? '<p class="small muted" style="margin-top:10px">To buy, call ' + esc(S.org.phone || '') + (pg.whatsapp ? ' or <a href="https://wa.me/' + esc(pg.whatsapp) + '" target="_blank" rel="noopener">message us on WhatsApp</a>' : '') + '.</p>' : '') : '<div class="card empty">No packages yet.</div>') +
    '<div class="card" style="margin-top:18px"><h3>Check my package</h3><form data-form="pkLookup" class="row nowrap" style="margin-top:8px"><input name="ref" placeholder="Reference" required><input name="email" type="email" placeholder="Email" required><button class="btn primary" type="submit">Check</button></form><div id="pkres" style="margin-top:10px"></div></div>';
}
forms.pkLookup = async function (f) {
  var r = await sb.rpc('lookup_package', { p_ref: refFrom(f.ref.value), p_email: f.email.value }), box = $('#pkres'); if (!box) return;
  box.innerHTML = r.data ? pkHtml(r.data) : '<div class="muted">No package found. Check the reference and email.</div>';
};
function pkHtml(p) { return '<div class="card flat"><b>' + esc(p.package) + '</b> · ' + esc(p.org_name) + '<div class="small" style="margin-top:6px">' + (p.visits_left == null ? 'Unlimited visits' : '<b>' + p.visits_left + '</b> of ' + p.visits_total + ' visits left') + ' · ' + badge(p.status === 'active' ? 'confirmed' : p.status === 'used_up' ? 'completed' : 'cancelled', p.status.replace('_', ' ')) + (p.expires_at ? ' · expires ' + esc(p.expires_at) : '') + '</div></div>'; }

/* ---- manage: also finds stays, tickets and packages by reference + email ---- */
var _lookupBooking = forms.lookup;
forms.lookup = async function (f) {
  var ref = refFrom(f.ref.value), email = f.email.value.trim(), box = $('#mres');
  var b = await sb.rpc('lookup_booking', { p_ref: ref, p_email: email });
  if (b.data && b.data.length) return _lookupBooking(f);
  var s = await sb.rpc('lookup_stay', { p_ref: ref, p_email: email });
  if (s.data) { var x = s.data; box.innerHTML = '<div class="card flat stack-sm"><div class="row between"><h3>' + esc(x.room) + '</h3>' + badge(x.status) + '</div><div>' + esc(x.org_name) + '</div><div><b>' + esc(x.check_in) + ' → ' + esc(x.check_out) + '</b> · ' + x.guests + ' guest(s)</div><div class="muted small">Total ' + money(x.total, x.currency) + ' · ' + esc(x.payment_status) + '</div>' + (x.status === 'confirmed' ? '<button class="btn danger sm" data-act="stayCancel" data-ref="' + esc(x.ref) + '" data-email="' + esc(email) + '">Cancel stay</button>' : '') + '</div>'; return; }
  var t = await sb.rpc('lookup_ticket', { p_ref: ref, p_email: email });
  if (t.data) { var y = t.data; box.innerHTML = '<div class="card flat stack-sm"><div class="row between"><h3>' + esc(y.title) + '</h3>' + badge(y.status === 'attended' ? 'completed' : y.status) + '</div><div>' + esc(y.org_name) + '</div><div><b>' + esc(fmtDT(y.starts_at, validTz(y.timezone || 'UTC'))) + '</b>' + (y.location ? ' · ' + esc(y.location) : '') + '</div><div class="muted small">' + y.qty + ' place(s) · ' + (y.total > 0 ? money(y.total, y.currency) : 'Free') + '</div>' + qrBox(orgUrl(location.search.indexOf('org=') >= 0 ? params.get('org') : '') + '&event=' + y.ref + '&email=' + encodeURIComponent(email)) + (y.status === 'confirmed' ? '<button class="btn danger sm" data-act="ticketCancel" data-ref="' + esc(y.ref) + '" data-email="' + esc(email) + '">Cancel booking</button>' : '') + '</div>'; return; }
  var p = await sb.rpc('lookup_package', { p_ref: ref, p_email: email });
  if (p.data) { box.innerHTML = pkHtml(p.data); return; }
  return _lookupBooking(f);
};
acts.stayCancel = async function (el) { if (!confirm('Cancel this stay?')) return; var r = await sb.rpc('cancel_stay', { p_ref: el.dataset.ref, p_email: el.dataset.email }); if (r.error) return toast(r.error.message); toast('Stay cancelled'); forms.lookup($('[data-form=lookup]')); };
acts.ticketCancel = async function (el) { if (!confirm('Cancel this booking?')) return; var r = await sb.rpc('cancel_ticket', { p_ref: el.dataset.ref, p_email: el.dataset.email }); if (r.error) return toast(r.error.message); toast('Booking cancelled'); forms.lookup($('[data-form=lookup]')); };


/* ================================================================ ADMIN: overview */
PANES.overview = function () {
  var tz = atz(), cur = acur(), now = Date.now(), today = todayIn(tz), all = A.bookings || [];
  var live = all.filter(function (b) { return b.status !== 'cancelled'; });
  var active = function (b) { return ['pending', 'confirmed', 'in_service'].indexOf(b.status) >= 0; };
  var todayN = live.filter(function (b) { return dateIn(b.start_at, tz) === today; }).length;
  var upcoming = all.filter(function (b) { return active(b) && +new Date(b.start_at) > now; }).sort(function (a, b) { return new Date(a.start_at) - new Date(b.start_at); });
  var revenue = all.reduce(function (a, b) { return a + Number(b.amount_paid || 0); }, 0);
  var waiting = (A.waiting || []).length, rv = A.reviews || [], rvAvg = rv.length ? rv.reduce(function (a, b) { return a + b.rating; }, 0) / rv.length : 0;
  var days = Array.from({ length: 14 }, function (_, i) { return addDays(today, i - 13); }), per = {};
  live.forEach(function (b) { var d = dateIn(b.start_at, tz); per[d] = (per[d] || 0) + 1; });
  var mx = Math.max.apply(null, [1].concat(days.map(function (d) { return per[d] || 0; })));
  var total14 = days.reduce(function (a, d) { return a + (per[d] || 0); }, 0);
  var kpis = [['bookings', 'Bookings today', todayN, 'var(--chart-1)'], ['queue', 'Waiting in queue', waiting, 'var(--chart-3)'], ['payments', 'Paid so far', money(revenue, cur), 'var(--chart-6)'], ['events', 'Average rating', rv.length ? rvAvg.toFixed(1) + ' / 5' : '–', 'var(--chart-4)']];
  var hour = new Date().getHours(), hi = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  $('#pane').innerHTML = '<div class="ovhead"><h2>' + hi + '</h2><p class="muted">' + (todayN ? 'You have <b>' + todayN + '</b> booking' + (todayN === 1 ? '' : 's') + ' today.' : 'No bookings today yet.') + '</p></div>' +
    '<div class="kpis">' + kpis.map(function (k) { return '<div class="kpi" style="--k:' + k[3] + '"><span class="kico">' + ic(k[0], 20) + '</span><span class="klab">' + k[1] + '</span><b>' + k[2] + '</b></div>'; }).join('') + '</div>' +
    '<div class="cols"><div class="card"><div class="row between"><h3>Bookings, last 14 days</h3><span class="muted small">' + total14 + ' total</span></div>' +
    '<div class="bars tall" role="img" aria-label="Bookings per day for the last 14 days">' + days.map(function (d) { var n = per[d] || 0; return '<i class="' + (d === today ? 'now' : '') + '" style="height:' + Math.max(4, Math.round(n / mx * 100)) + '%" title="' + esc(d) + ': ' + n + '"></i>'; }).join('') + '</div></div>' +
    '<div class="card"><div class="row between"><h3>Coming up</h3><button class="linkbtn small" data-act="tab" data-k="bookings">See all</button></div>' +
    (upcoming.slice(0, 5).map(function (b) { return '<div class="nextrow"><span class="when"><b>' + esc(fmtTime(b.start_at, tz)) + '</b><small>' + esc(fmt(b.start_at, tz, { weekday: 'short', day: 'numeric', month: 'short' })) + '</small></span><span class="who"><b>' + esc(b.customer_name) + '</b><small class="muted">' + esc((b.services && b.services.name) || '') + '</small></span>' + badge(b.status) + '</div>'; }).join('') || '<div class="empty">Nothing booked yet. Share your page link to get your first booking.</div>') + '</div></div>' +
    '<div class="row" style="margin-top:14px"><a class="btn primary" href="' + esc(pubLink()) + '" target="_blank" rel="noopener">View public page ' + ic('arrow', 16) + '</a><button class="btn" data-act="tab" data-k="reports">Full reports</button></div>';
};
