/* ===== core: helpers, theme, routing, shared widgets ===== */
var CFG = window.BH;
var configured = !/YOUR-PROJECT/.test(CFG.SUPABASE_URL);
var sb = null;

var $ = function (s, r) { return (r || document).querySelector(s); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };
var money = function (n, cur) {
  if (n == null || n === '') return '';
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || CFG.CURRENCY }).format(n); }
  catch (e) { return (cur || '') + ' ' + n; }
};
var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var ORDER = [1, 2, 3, 4, 5, 6, 0];
var slugify = function (s) { return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); };
var initials = function (s) { return (s || '?').split(/\s+/).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase(); };
var browserTz = function () { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; };
var validTz = function (tz) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch (e) { return 'UTC'; } };
var tzOf = function (org) { return validTz((org && org.timezone) || 'UTC'); };
var store = {
  get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
};
var isLite = function () { return document.documentElement.classList.contains('lite'); };
var starsHtml = function (avg) { var n = Math.round(avg || 0); return '<span class="stars" aria-label="' + n + ' of 5">' + '★'.repeat(n) + '<span style="opacity:.3">' + '★'.repeat(5 - n) + '</span></span>'; };
var badge = function (s, label) { return '<span class="badge b-' + esc(s) + '">' + esc((label || s).replace(/_/g, ' ')) + '</span>'; };

/* ---------- time zones ---------- */
function tzOffset(ts, tz) {
  var p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ts)).forEach(function (x) { p[x.type] = x.value; });
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ts / 1000) * 1000;
}
function zoned(d, min, tz) {            // wall-clock minutes of date d in tz -> UTC Date
  var a = d.split('-').map(Number), g = Date.UTC(a[0], a[1] - 1, a[2], 0, min);
  var t = g - tzOffset(g, tz); t = g - tzOffset(t, tz); return new Date(t);
}
var todayIn = function (tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date()); };
var dateIn = function (ts, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(ts)); };
var addDays = function (d, n) { var a = d.split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2] + n)).toISOString().slice(0, 10); };
var dayDate = function (d) { var a = d.split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2])); };
var fmt = function (ts, tz, o) { return new Intl.DateTimeFormat(undefined, Object.assign({ timeZone: tz }, o)).format(new Date(ts)); };
var fmtDT = function (ts, tz) { return fmt(ts, tz, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
var fmtTime = function (ts, tz) { return fmt(ts, tz, { hour: 'numeric', minute: '2-digit' }); };
var toMin = function (t) { var a = t.split(':'); return +a[0] * 60 + +a[1]; };
var hhmm = function (t) { return t.slice(0, 5); };
var localHour = function (ts, tz) { return parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(ts)), 10); };
var minsAgo = function (ts) { var m = Math.max(0, Math.round((Date.now() - new Date(ts)) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; };

/* ---------- UI primitives ---------- */
function toast(msg) { var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3400); }
var onModalClose = null;
function modal(html, wide) {
  $('#layer').innerHTML = '<div class="overlay" data-act="closeModal"><div class="modal ' + (wide ? 'wide' : '') + '" role="dialog" aria-modal="true">' + html + '</div></div>';
}
function closeModal() { if (onModalClose) { try { onModalClose(); } catch (e) {} onModalClose = null; } $('#layer').innerHTML = ''; }
var isClash = function (e) { return e && (e.code === '23P01' || /no_double_booking|conflicting key/i.test(e.message || '')); };
var errMsg = function (e) { return isClash(e) ? 'That time was just taken. Please pick another.' : ((e && e.message) || 'Something went wrong'); };
function qrBox(text) { try { return '<div class="qrbox">' + qrSvg(text, { margin: 2 }) + '</div>'; } catch (e) { return ''; } }
var baseUrl = function () { return location.origin === 'null' || location.protocol === 'file:' ? location.href.split(/[?#]/)[0] : location.origin + location.pathname; };
var orgUrl = function (slug) { return baseUrl() + '?org=' + encodeURIComponent(slug); };
var ticketUrl = function (slug, ref, email) { return orgUrl(slug) + '&ticket=' + encodeURIComponent(ref) + (email ? '&email=' + encodeURIComponent(email) : ''); };
function downloadFile(name, text, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' })); a.download = name; a.click(); }
function csvOf(rows) { return rows.map(function (r) { return r.map(function (c) { c = String(c == null ? '' : c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\n'); }

/* ---------- icon set (inline SVG, stroke follows text colour) ---------- */
var ICONS = {
  overview: '<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>',
  bookings: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  queue: '<path d="M3 9a2 2 0 0 0 0 6v3a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-3a2 2 0 0 1 0-6V6a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z"/><path d="M14 5v14" stroke-dasharray="2 3"/>',
  services: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  providers: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  branches: '<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M2 21h20M8 7h4M8 11h4M8 15h4"/>',
  team: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M18 20a6 6 0 0 0-3-5.2"/>',
  payments: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h4"/>',
  reports: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V7M18 17v-9"/>',
  notifications: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  page: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/>',
  settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  rooms: '<path d="M3 18V6M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="2"/>',
  events: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>',
  packages: '<path d="M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8"/>',
  live: '<circle cx="12" cy="12" r="2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/>',
  audit: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  flag: '<path d="M5 21V4M5 4h12l-2 4 2 4H5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  pin: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  heart: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  clinic: '<path d="M10 3H6v5a5 5 0 0 0 10 0V3h-4M11 13v3a4 4 0 0 0 8 0v-2"/><circle cx="19" cy="12" r="2"/>',
  hospital: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 8v6M9 11h6M10 21v-4h4v4"/>',
  restaurant: '<path d="M6 3v7a2 2 0 0 0 4 0V3M8 3v18M17 21V3c-2.5 1.5-3 5-3 8h3"/>',
  salon: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 8L20 19M8.5 16L20 5"/>',
  gym: '<path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/>',
  university: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/>',
  office: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
  all: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>'
};
function ic(name, size) { size = size || 20; return '<svg class="i" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICONS[name] || ICONS.overview) + '</svg>'; }
/* institution type -> icon + colour (colours are mid-tones that work on both themes) */
var TYPE_STYLE = [
  [/hospital/i, 'hospital', '#e0405a'], [/clinic|dental|pharm|doctor|health/i, 'clinic', '#12a06b'],
  [/hotel|guest|lodge|inn|stay/i, 'rooms', '#e0a100'], [/restaurant|cafe|food|bar|eat/i, 'restaurant', '#f0583a'],
  [/salon|barber|spa|beauty/i, 'salon', '#8a5be8'], [/gym|fitness|yoga|class/i, 'gym', '#2f7bf0'],
  [/universit|school|college|campus/i, 'university', '#1d8fcf'], [/office|bank|agency/i, 'office', '#5b6b82']
];
function typeStyle(t) { t = String(t || ''); for (var i = 0; i < TYPE_STYLE.length; i++) if (TYPE_STYLE[i][0].test(t)) return { ic: TYPE_STYLE[i][1], c: TYPE_STYLE[i][2] }; return { ic: 'branches', c: '#5b6b82' }; }

function orgLogo(o, cls) { return '<span class="' + (cls || 'logo') + '">' + (o && o.logo_url ? '<img src="' + esc(o.logo_url) + '" alt="" loading="lazy">' : esc(initials(o ? o.name : 'B'))) + '</span>'; }

/* ---------- phone layout: label table cells so rows can render as cards ---------- */
function labelTables() {
  document.querySelectorAll('table.tbl').forEach(function (t) {
    if (t.dataset.lbl) return; t.dataset.lbl = '1';
    var hs = [].map.call(t.querySelectorAll('thead th'), function (h) { return h.textContent.trim(); });
    t.querySelectorAll('tbody tr').forEach(function (tr) { [].forEach.call(tr.children, function (td, i) { if (hs[i]) td.setAttribute('data-label', hs[i]); }); });
  });
}
try { new MutationObserver(function () { labelTables(); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}

/* ---------- appearance: Light / Dark / System ---------- */
var THEME_OPTS = [['light', 'Light', 'Always use the light theme'], ['dark', 'Dark', 'Always use the dark theme'], ['system', 'System', 'Match your device setting']];
var THEME_SVG = {
  light: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dark: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  system: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>'
};
var _mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null, _themeMenu = false, _brand = null;
function themePref() { var t = store.get('bh_theme'); return t === 'light' || t === 'dark' ? t : 'system'; }
function themeResolved(pref) { pref = pref || themePref(); return pref === 'system' ? (_mq && _mq.matches ? 'dark' : 'light') : pref; }
function applyTheme() {
  var pref = themePref(), res = themeResolved(pref), r = document.documentElement;
  r.setAttribute('data-theme', res); r.setAttribute('data-theme-pref', pref);
  var m = document.querySelector('meta[name=theme-color]'), c = getComputedStyle(r).getPropertyValue('--color-canvas').trim(); if (m && c) m.setAttribute('content', c);
  applyBrand();
}
function setThemePref(p) { store.set('bh_theme', p); _themeMenu = false; applyTheme(); renderNav(); }
if (_mq) { var _onMq = function () { if (themePref() === 'system') { applyTheme(); renderNav(); } }; if (_mq.addEventListener) _mq.addEventListener('change', _onMq); else if (_mq.addListener) _mq.addListener(_onMq); }

/* institution brand colour: keeps text on it readable and keeps it visible on both themes */
function _rgb(h) { h = h.replace('#', ''); return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
function _hex(c) { return '#' + c.map(function (v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'); }).join(''); }
function _lum(h) { var c = _rgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
function _contrast(a, b) { var x = _lum(a), y = _lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
function _mix(a, b, t) { var x = _rgb(a), y = _rgb(b); return _hex([0, 1, 2].map(function (i) { return x[i] + (y[i] - x[i]) * t; })); }
function _ensure(h, bg, min, toward) { var t = 0, c = h; while (_contrast(c, bg) < min && t < 1) { t += 0.05; c = _mix(h, toward, t); } return c; }
function setBrand(hex) { _brand = hex && /^#[0-9a-f]{6}$/i.test(hex) && hex.toLowerCase() !== '#4f46e5' && hex.toLowerCase() !== '#4a78a8' ? hex : null; applyBrand(); }
function applyBrand() {
  var st = document.documentElement.style, dark = document.documentElement.getAttribute('data-theme') === 'dark';
  if (!_brand) { ['--accent', '--accent-ink', '--accent-text'].forEach(function (p) { st.removeProperty(p); }); return; }
  var surface = dark ? '#1b2438' : '#eceff5', fill = _ensure(_brand, surface, 3, dark ? '#ffffff' : '#000000');
  var ink = _contrast(fill, '#ffffff') >= _contrast(fill, '#0a1220') ? '#ffffff' : '#0a1220';
  st.setProperty('--accent', fill); st.setProperty('--accent-ink', ink); st.setProperty('--accent-text', _ensure(fill, surface, 5.2, dark ? '#ffffff' : '#000000'));
}
function themeBtn() {
  var pref = themePref(), res = themeResolved(pref), cur = THEME_OPTS.filter(function (o) { return o[0] === pref; })[0];
  var menu = _themeMenu ? '<div class="menu" role="menu" aria-label="Appearance" id="themeMenu"><div class="menutitle">Appearance</div>' + THEME_OPTS.map(function (o) {
    return '<button class="menuitem" role="menuitemradio" aria-checked="' + (o[0] === pref) + '" data-act="setTheme" data-v="' + o[0] + '"><span class="ico">' + THEME_SVG[o[0]] + '</span><span><span>' + o[1] + '</span><small>' + (o[0] === 'system' ? 'Match your device (' + (_mq && _mq.matches ? 'dark' : 'light') + ' now)' : o[2]) + '</small></span><span class="tick" aria-hidden="true">✓</span></button>';
  }).join('') + '</div>' : '';
  return '<div class="menuwrap"><button class="iconbtn" id="themeBtn" data-act="themeMenu" aria-haspopup="menu" aria-expanded="' + _themeMenu + '" aria-controls="themeMenu" aria-label="Appearance: ' + cur[1] + (pref === 'system' ? ', following your device (' + res + ')' : '') + '" title="Appearance: ' + cur[1] + '">' + THEME_SVG[pref === 'system' ? res : pref] + '</button>' + menu + '</div>';
}
var NAV_EXTRA = '';
function liteBtn() { var on = isLite(); return '<button class="iconbtn' + (on ? ' on' : '') + '" data-act="toggleLite" id="liteBtn" title="Low-data mode: ' + (on ? 'on' : 'off') + '" aria-label="Low-data mode ' + (on ? 'on' : 'off') + '">⚡</button>'; }
function navLinks() {
  var h = location.hash || '', q = location.search || '';
  var cur = /^#\/account/.test(h) ? 'account' : /^#\/(admin|super)/.test(h) ? 'staff' : (q ? 'org' : 'home');
  return '<a class="navlink' + (cur === 'home' ? ' on' : '') + '" href="./">Home</a>' +
    '<a class="navlink' + (cur === 'account' ? ' on' : '') + '" href="#/account">My bookings</a>' +
    '<a class="navlink' + (cur === 'staff' ? ' on' : '') + '" href="#/admin">Staff</a>';
}
function renderNav(extra) {
  if (extra !== undefined) NAV_EXTRA = extra;
  $('#nav').innerHTML = '<div class="navlinks">' + navLinks() + '</div><div class="navtools">' + NAV_EXTRA + liteBtn() + themeBtn() + '</div>';
}

/* ---------- event delegation ---------- */
var acts = {}, forms = {}, changes = {}, inputs = {};
document.addEventListener('click', function (e) {
  var el = e.target.closest('[data-act]'); if (!el) return;
  if (el.classList.contains('overlay') && e.target !== el) return;       // click inside modal: ignore backdrop handler
  if (acts[el.dataset.act]) { if (el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault(); acts[el.dataset.act](el, e); }
});
document.addEventListener('submit', function (e) {
  var f = e.target.closest('[data-form]'); if (!f || !forms[f.dataset.form]) return;
  e.preventDefault();
  var b = f.querySelector('[type=submit]'); if (b) b.disabled = true;
  Promise.resolve(forms[f.dataset.form](f, e)).catch(function (err) { toast(errMsg(err)); }).finally(function () { if (b) b.disabled = false; });
});
document.addEventListener('change', function (e) { var el = e.target.closest('[data-change]'); if (el && changes[el.dataset.change]) changes[el.dataset.change](el, e); });
document.addEventListener('input', function (e) { var el = e.target.closest('[data-input]'); if (el && inputs[el.dataset.input]) inputs[el.dataset.input](el, e); });
acts.closeModal = function () { closeModal(); };
acts.themeMenu = function () { _themeMenu = !_themeMenu; renderNav(); if (_themeMenu) setTimeout(function () { var el = $('#themeMenu [aria-checked=true]'); if (el) el.focus(); }, 0); };
acts.setTheme = function (el) { setThemePref(el.dataset.v); setTimeout(function () { var b = $('#themeBtn'); if (b) b.focus(); }, 0); };
function closeThemeMenu(focusBtn) { if (!_themeMenu) return; _themeMenu = false; renderNav(); if (focusBtn) { var b = $('#themeBtn'); if (b) b.focus(); } }
document.addEventListener('click', function (e) { if (_themeMenu && !e.target.closest('.menuwrap')) closeThemeMenu(false); });
document.addEventListener('keydown', function (e) {
  if (!_themeMenu) return;
  if (e.key === 'Escape') { e.preventDefault(); closeThemeMenu(true); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { var items = [].slice.call(document.querySelectorAll('#themeMenu .menuitem')), i = items.indexOf(document.activeElement); e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
  if (e.key === 'Tab' && !e.target.closest('.menuwrap')) closeThemeMenu(false);
});
acts.toggleLite = function () { var on = !isLite(); document.documentElement.classList.toggle('lite', on); store.set('bh_lite', on ? '1' : '0'); liteLabel(); toast(on ? 'Low-data mode on: lighter pages, slower refresh' : 'Low-data mode off'); };
function liteLabel() { renderNav(); }
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('.overlay')) closeModal(); });

/* ---------- auth ---------- */
var _user;
async function getUser(force) {
  if (_user !== undefined && !force) return _user;
  var r = await sb.auth.getSession(); _user = (r.data && r.data.session && r.data.session.user) || null; return _user;
}
function authScreen(kind, mode) {
  mode = mode || 'in';
  var title = kind === 'staff' ? 'Staff sign in' : kind === 'super' ? 'Platform admin sign in' : 'Sign in to your account';
  var sub = kind === 'staff' ? 'Manage bookings, queue, services and your team.' : kind === 'super' ? 'Platform administration.' : 'See your tickets, history and saved places in one place.';
  renderNav('');
  $('#app').innerHTML = '<div class="card stack" style="max-width:420px;margin:30px auto"><h2>' + (mode === 'in' ? title : 'Create an account') + '</h2><p class="muted small">' + sub + '</p>' +
    '<form data-form="auth" data-kind="' + kind + '" data-mode="' + mode + '" class="stack">' +
    (mode === 'up' ? '<div class="field"><label for="au_n">Full name</label><input id="au_n" name="name" autocomplete="name"></div>' : '') +
    '<div class="field"><label for="au_e">Email</label><input id="au_e" name="email" type="email" required autocomplete="email"></div>' +
    '<div class="field"><label for="au_p">Password</label><input id="au_p" name="password" type="password" required minlength="6" autocomplete="' + (mode === 'in' ? 'current-password' : 'new-password') + '"></div>' +
    '<button class="btn primary block" type="submit">' + (mode === 'in' ? 'Sign in' : 'Create account') + '</button></form>' +
    '<button class="btn ghost sm" data-act="authMode" data-kind="' + kind + '" data-mode="' + (mode === 'in' ? 'up' : 'in') + '">' + (mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in') + '</button></div>';
}
acts.authMode = function (el) { authScreen(el.dataset.kind, el.dataset.mode); };
forms.auth = async function (f) {
  var email = f.email.value.trim(), password = f.password.value, r;
  if (f.dataset.mode === 'in') r = await sb.auth.signInWithPassword({ email: email, password: password });
  else r = await sb.auth.signUp({ email: email, password: password, options: { data: { full_name: f.name ? f.name.value : '' } } });
  if (r.error) return toast(r.error.message);
  if (!r.data.session) return toast('Check your email to confirm your account, then sign in.');
  await getUser(true); route();
};
acts.signout = async function () { await sb.auth.signOut(); _user = null; if (typeof A !== 'undefined') A = null; location.hash = ''; route(); };

/* ---------- slot picker (booking, rescheduling, staff) ---------- */
function genSlots(d, tz, avail, duration, busy) {
  var wd = dayDate(d).getUTCDay(), now = Date.now() + 15 * 60000, out = new Map();
  avail.filter(function (a) { return a.weekday === wd; }).forEach(function (a) {
    for (var t = toMin(a.start_time); t + duration <= toMin(a.end_time); t += duration) {
      var s = zoned(d, t, tz), e = s.getTime() + duration * 60000;
      if (s.getTime() > now && !busy.some(function (b) { return s.getTime() < b.end && e > b.start; })) out.set(s.getTime(), s);
    }
  });
  return Array.from(out.values()).sort(function (a, b) { return a - b; });
}
var PARTS = { any: 'Any time', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };
var partOk = function (h, p) { return p === 'any' || !p || (p === 'morning' && h < 12) || (p === 'afternoon' && h >= 12 && h < 17) || (p === 'evening' && h >= 17); };
async function picker(el, o) {
  var tz = o.tz, start = todayIn(tz), days = Array.from({ length: 28 }, function (_, i) { return addDays(start, i); });
  var open = new Set(o.avail.map(function (a) { return a.weekday; }));
  var date = (o.date && days.indexOf(o.date) >= 0) ? o.date : (days.find(function (d) { return open.has(dayDate(d).getUTCDay()); }) || start);
  var part = o.part || 'any', token = 0;
  async function draw() {
    var my = ++token;
    el.innerHTML = '<div class="strip" role="tablist">' + days.map(function (d) {
      var isOpen = open.has(dayDate(d).getUTCDay());
      return '<button type="button" class="day ' + (d === date ? 'on' : '') + ' ' + (isOpen ? '' : 'closed') + '" data-d="' + d + '"><small>' + fmt(dayDate(d), 'UTC', { weekday: 'short' }) + '</small><b>' + dayDate(d).getUTCDate() + '</b><small>' + fmt(dayDate(d), 'UTC', { month: 'short' }) + '</small></button>';
    }).join('') + '</div>' +
      '<div class="chips" style="margin:6px 0">' + Object.keys(PARTS).map(function (k) { return '<button type="button" class="chip ' + (k === part ? 'on' : '') + '" data-p="' + k + '">' + PARTS[k] + '</button>'; }).join('') + '</div>' +
      '<div class="slots"><div class="muted small">Loading times…</div></div>';
    el.querySelectorAll('.day').forEach(function (b) { b.onclick = function () { date = b.dataset.d; draw(); }; });
    el.querySelectorAll('.chip').forEach(function (b) { b.onclick = function () { part = b.dataset.p; draw(); }; });
    var r = await sb.rpc('get_busy', { p_provider: o.providerId, p_from: zoned(date, 0, tz).toISOString(), p_to: zoned(addDays(date, 1), 0, tz).toISOString() });
    if (my !== token) return;
    var box = el.querySelector('.slots');
    if (r.error) { box.innerHTML = '<div class="muted">' + esc(r.error.message) + '</div>'; return; }
    var busy = (r.data || []).map(function (b) { return { start: +new Date(b.start_at), end: +new Date(b.end_at) }; });
    var all = genSlots(date, tz, o.avail, o.duration, busy), slots = all.filter(function (s) { return partOk(localHour(s, tz), part); });
    if (!slots.length) {
      var wl = o.onWaitlist && !all.length && open.has(dayDate(date).getUTCDay());
      box.innerHTML = '<div style="grid-column:1/-1"><div class="muted">' + (wl ? 'Fully booked on this day.' : all.length ? 'No ' + PARTS[part].toLowerCase() + ' times left. Try another part of the day.' : 'No free times on this day. Try another date.') + '</div>' +
        (wl ? '<button type="button" class="btn sm primary" style="margin-top:10px" id="wlbtn">🔔 Notify me if a time opens up</button>' : '') + '</div>';
      if (wl) $('#wlbtn').onclick = function () { o.onWaitlist(date); };
      return;
    }
    box.innerHTML = slots.map(function (s) { return '<button type="button" class="slot" data-t="' + s.getTime() + '">' + fmtTime(s, tz) + '</button>'; }).join('');
    box.querySelectorAll('.slot').forEach(function (b) { b.onclick = function () { box.querySelectorAll('.slot').forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on'); o.onPick(new Date(+b.dataset.t)); }; });
  }
  draw();
}

/* ---------- functions (payments / assistant) ---------- */
async function callFn(name, body) {
  var r = await sb.functions.invoke(name, { body: body });
  if (r.error) {
    var msg = r.error.message;
    try { var j = await r.error.context.json(); if (j && j.error) msg = j.error; } catch (e) {}
    throw new Error(msg);
  }
  return r.data;
}
async function startPayment(ref, email) {
  var d = await callFn('paystack', { action: 'init', ref: ref, email: email });
  if (!d.authorization_url) throw new Error('Could not start payment');
  location.href = d.authorization_url;
}

/* ---------- polling + routing ---------- */
var timers = [];
function every(ms, fn) { var id = setInterval(fn, ms); timers.push(id); return id; }
function clearTimers() { timers.forEach(clearInterval); timers = []; }
var params = new URLSearchParams(location.search);

function logEvent(kind, slug, label) {
  try {
    if (!configured || !sb) return;
    var sid = sessionStorage.getItem('bh_sid');
    if (!sid) { sid = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('bh_sid', sid); }
    sb.rpc('log_event', { p_kind: kind, p_org_slug: slug || null, p_path: label || '', p_sid: sid, p_device: window.innerWidth < 700 ? 'mobile' : 'desktop' }).then(function () {}, function () {});
  } catch (e) {}
}
async function route() {
  clearTimers(); closeModal();
  setBrand(null);
  $('#brandName').textContent = 'Booking Hub'; $('#brandLogo').textContent = 'B'; document.title = 'Booking Hub';
  renderNav('');
  if (!configured) return setupScreen();
  var h = location.hash, org = params.get('org');
  logEvent('visit', org, h.indexOf('#/admin') === 0 ? 'staff dashboard' : h.indexOf('#/super') === 0 ? 'platform admin' : h.indexOf('#/account') === 0 ? 'my bookings' :
    org && params.get('board') ? 'waiting-room board' : org && params.get('ticket') ? 'ticket page' : org ? 'booking page' : 'home');
  if (h.indexOf('#/admin') === 0) return renderAdmin();
  if (h.indexOf('#/super') === 0) return renderSuper();
  if (h.indexOf('#/account') === 0) return renderAccount();
  if (org && params.get('board')) return renderBoard();
  if (org && params.get('ticket')) return renderTicket();
  if (org) return renderBooking();
  return renderHome();
}
function setupScreen() {
  $('#app').innerHTML = '<div class="card stack" style="max-width:640px;margin:40px auto"><h2>Connect Supabase</h2>' +
    '<p class="muted">Open <code>config.js</code>, set <code>SUPABASE_URL</code> and <code>SUPABASE_ANON_KEY</code> (Supabase → Project Settings → API), then reload. Full steps are in README.md.</p></div>';
}
function boot() {
  liteLabel();
  if (configured) {
    sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
    sb.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') _user = null; if (ev === 'SIGNED_IN') setTimeout(function () { logEvent('login', params.get('org'), 'signed in'); }, 300); });
  }
  if (!isLite()) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap'; document.head.appendChild(l); }
  window.addEventListener('hashchange', route);
  route();
}
